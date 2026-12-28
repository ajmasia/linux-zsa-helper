import GLib from 'gi://GLib';
import { Emitter } from '../core/emitter.js';
import type { ShortcutStatus } from '../core/status.js';
import { errorMessage } from '../lib/errors.js';
import Gio from '../lib/gio.js';

const PORTAL = 'org.freedesktop.portal.Desktop';
/** The process behind the portal in GNOME, which holds the keys. */
const BACKEND = 'org.freedesktop.impl.portal.desktop.gnome';
/** The one that asks the user. It goes on for a while after the answer. */
const DIALOG = 'org.gnome.Settings.GlobalShortcutsProvider';
const PORTAL_PATH = '/org/freedesktop/portal/desktop';
const SHORTCUTS = 'org.freedesktop.portal.GlobalShortcuts';
const REGISTRY = 'org.freedesktop.host.portal.Registry';
const SESSION = 'org.freedesktop.portal.Session';
const REQUEST = 'org.freedesktop.portal.Request';

export interface Shortcut {
    /** Without its number, which changes with the keys. */
    id: string;
    description: string;
    /** In the format of the portal, e.g. `LOGO+ALT+k`. The user can choose another. */
    trigger: string;
}

type Shortcuts = [id: string, details: { trigger_description?: string }][];

/**
 * A shortcut that works in any app. Wayland lets no app read the keys of others, so the desktop
 * takes care of it through its portal: it asks the user once, remembers the answer, and says when
 * the keys are pressed.
 */
export class GlobalShortcut extends Emitter<{ status: ShortcutStatus; activated: null; number: number }> {
    private current: ShortcutStatus = { state: 'asking' };
    private bus: Gio.DBusConnection | null = null;
    private watches: number[] = [];
    /** The question lost the process that asked it, so its answer is not the one of the user. */
    private interrupted = false;
    private session: string | null = null;
    /** The id of the shortcut in that session. */
    private bound = '';
    /** Changes when the portal comes or goes: what was asked before no longer matters. */
    private round = 0;
    private requests = 0;
    private number = 1;
    private registered = false;
    /** Not after a refusal, until the user wants to be asked again. */
    private mayAsk = true;

    constructor(
        private readonly appId: string,
        private readonly shortcut: Shortcut,
        private readonly connect = connectToSession,
    ) {
        super();
    }

    get status(): ShortcutStatus {
        return this.current;
    }

    /** `ask`: the desktop may ask the user. Without it, it counts as refused. `number`: the last one told. */
    start(ask: boolean, number: number): void {
        this.number = number;
        this.mayAsk = ask;
        try {
            // A connection of its own: the portal takes the name of the app before anything else is asked.
            this.bus = this.connect();
        } catch (e) {
            this.fail(e);
            return;
        }
        this.bus.signal_subscribe(PORTAL, SHORTCUTS, null, PORTAL_PATH, null, Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _interface, name, details) =>
            this.onSignal(name, details.recursiveUnpack() as unknown[]),
        );
        const { bus } = this;
        const watchEnd = (name: string, onEnd: () => void) => {
            // It is also told at the start, when the process is not running yet.
            let seen = false;
            return Gio.bus_watch_name_on_connection(bus, name, Gio.BusNameWatcherFlags.NONE, () => (seen = true), () => {
                if (seen) {
                    seen = false;
                    onEnd();
                }
            });
        };
        let portalSeen = false;
        const watchPortal = Gio.bus_watch_name_on_connection(
            bus,
            PORTAL,
            Gio.BusNameWatcherFlags.AUTO_START,
            () => {
                portalSeen = true;
                if (this.mayAsk) {
                    this.ask();
                } else {
                    this.setStatus({ state: 'refused' });
                }
            },
            () => {
                this.round++;
                const { session } = this;
                this.session = null;
                this.setStatus({ state: 'unavailable' });
                if (portalSeen) {
                    portalSeen = false;
                    void restartPortal(bus, session);
                }
            },
        );
        this.watches = [watchEnd(BACKEND, () => this.onBackendGone()), watchEnd(DIALOG, () => (this.interrupted = true)), watchPortal];
    }

    /** Asks for the shortcut, again if it was refused. */
    ask(): void {
        this.follow(bus => this.bind(bus, this.number));
    }

    /**
     * Lets the user choose other keys. The desktop only asks about shortcuts that it does not know,
     * so it gets a new number, which takes the place of the one before. If the user cancels, that one stays.
     */
    change(): void {
        this.follow(async bus => {
            const status = await this.bind(bus, this.number + 1);
            if (status.state !== 'ready') {
                return this.bind(bus, this.number);
            }
            this.emit('number', ++this.number);
            return status;
        });
    }

    /** The portal does not say it, and the keys are lost with it. */
    private onBackendGone(): void {
        this.interrupted = true;
        if (this.current.state === 'ready') {
            // Asking the portal starts it again, and it remembers what the user said.
            this.ask();
        }
    }

    private follow(work: (bus: Gio.DBusConnection) => Promise<ShortcutStatus>): void {
        const { bus } = this;
        if (!bus) {
            return;
        }
        const round = ++this.round;
        this.interrupted = false;
        this.setStatus({ state: 'asking' });
        work(bus)
            .then(status => {
                if (round === this.round) {
                    this.setStatus(status);
                }
            })
            .catch(e => {
                if (round === this.round) {
                    this.fail(e);
                }
            });
    }

    stop(): void {
        this.round++;
        this.watches.splice(0).forEach(watch => Gio.bus_unwatch_name(watch));
        this.bus?.close(null, null);
        this.bus = null;
    }

    private async bind(bus: Gio.DBusConnection, number: number): Promise<ShortcutStatus> {
        const registered = await this.register(bus);
        await this.closeSession(bus);
        const created = await this.request(bus, 'CreateSession', token =>
            new GLib.Variant('(a{sv})', [{ handle_token: new GLib.Variant('s', token), session_handle_token: new GLib.Variant('s', token) }]),
        );
        const session = created.session_handle;
        if (typeof session !== 'string') {
            throw new Error('the portal gave no session');
        }
        this.session = session;
        const { description, trigger } = this.shortcut;
        const id = `${this.shortcut.id}-${number}`;
        this.bound = id;
        const details = { description: new GLib.Variant('s', description), preferred_trigger: new GLib.Variant('s', trigger) };
        const bound = await this.request(bus, 'BindShortcuts', token =>
            new GLib.Variant('(oa(sa{sv})sa{sv})', [session, [[id, details]], '', { handle_token: new GLib.Variant('s', token) }]),
        );
        // GNOME 48 answers with an error code also when the user accepts: what counts is the shortcut.
        const status = this.find(bound.shortcuts as Shortcuts | undefined);
        return status ?? { state: !registered ? 'not-installed' : this.interrupted ? 'unanswered' : 'refused' };
    }

    private async closeSession(bus: Gio.DBusConnection): Promise<void> {
        const { session } = this;
        this.session = null;
        if (session) {
            // It may be gone already.
            await bus.call(PORTAL, session, SESSION, 'Close', null, null, Gio.DBusCallFlags.NONE, -1, null).catch(() => {});
        }
    }

    /** Tells the portal which app this is. It only knows the ones with a desktop file. */
    private async register(bus: Gio.DBusConnection): Promise<boolean> {
        try {
            await bus.call(PORTAL, PORTAL_PATH, REGISTRY, 'Register', new GLib.Variant('(sa{sv})', [this.appId, {}]), null, Gio.DBusCallFlags.NONE, -1, null);
            this.registered = true;
        } catch {
            // Also when it already knows it, or in portals that find it out by themselves.
        }
        return this.registered;
    }

    /** The portal answers with a signal, once the user has decided. */
    private async request(bus: Gio.DBusConnection, method: string, parameters: (token: string) => GLib.Variant): Promise<Record<string, unknown>> {
        const token = `zsa_helper_${++this.requests}`;
        const sender = bus.get_unique_name()!.slice(1).replaceAll('.', '_');
        const path = `${PORTAL_PATH}/request/${sender}/${token}`;
        let subscription = 0;
        const answer = new Promise<Record<string, unknown>>(resolve => {
            subscription = bus.signal_subscribe(PORTAL, REQUEST, 'Response', path, null, Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _interface, _name, details) => {
                bus.signal_unsubscribe(subscription);
                resolve((details.recursiveUnpack() as [number, Record<string, unknown>])[1]);
            });
        });
        try {
            await bus.call(PORTAL, PORTAL_PATH, SHORTCUTS, method, parameters(token), null, Gio.DBusCallFlags.NONE, -1, null);
        } catch (e) {
            bus.signal_unsubscribe(subscription);
            throw e;
        }
        return answer;
    }

    private onSignal(name: string, [session, details]: unknown[]): void {
        if (session !== this.session) {
            return;
        }
        if (name === 'Activated' && details === this.bound) {
            if (this.current.state === 'ready' && this.current.stale) {
                this.setStatus({ ...this.current, stale: false });
            }
            this.emit('activated', null);
        } else if (name === 'ShortcutsChanged' && this.current.state === 'ready') {
            // Changed in the settings of the desktop. GNOME 48 then loses the new keys until it starts again.
            const trigger = this.find(details as Shortcuts)?.trigger ?? '';
            this.setStatus({ state: 'ready', trigger, stale: trigger !== '' });
        }
    }

    private find(shortcuts: Shortcuts = []): (ShortcutStatus & { state: 'ready' }) | null {
        const found = shortcuts.find(([id]) => id === this.bound);
        return found ? { state: 'ready', trigger: found[1].trigger_description ?? '', stale: false } : null;
    }

    private fail(e: unknown): void {
        console.warn(`[zsa-helper] no global shortcut: ${errorMessage(e)}`);
        this.setStatus({ state: 'unavailable' });
    }

    private setStatus(status: ShortcutStatus): void {
        this.current = status;
        if (status.state === 'ready' || status.state === 'refused') {
            this.mayAsk = status.state === 'ready';
        }
        this.emit('status', status);
    }
}

/**
 * Nothing else may start the portal again; once it is back, it is asked. The process behind it does
 * not notice that the portal ended: it would keep the keys for the old session, and not give them to a new one.
 */
async function restartPortal(bus: Gio.DBusConnection, session: string | null): Promise<void> {
    if (session) {
        await bus.call(BACKEND, session, 'org.freedesktop.impl.portal.Session', 'Close', null, null, Gio.DBusCallFlags.NO_AUTO_START, -1, null).catch(() => {});
    }
    try {
        await bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'StartServiceByName',
            new GLib.Variant('(su)', [PORTAL, 0]), null, Gio.DBusCallFlags.NONE, -1, null);
    } catch (e) {
        console.warn(`[zsa-helper] the portal did not start again: ${errorMessage(e)}`);
    }
}

function connectToSession(): Gio.DBusConnection {
    return Gio.DBusConnection.new_for_address_sync(
        Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, null),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
        null,
        null,
    );
}
