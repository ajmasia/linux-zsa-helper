import GLib from 'gi://GLib';
import { Emitter } from '../core/emitter.js';
import { Timer } from '../core/scheduler.js';
import type { TrayStatus } from '../core/status.js';
import type { MenuItem, TrayAction } from '../core/tray/menu.js';
import { errorMessage } from '../lib/errors.js';
import Gio from '../lib/gio.js';
import { glibScheduler } from '../lib/scheduler.js';
import { connectToSession } from '../lib/session-bus.js';
import { DBusMenu } from './dbus-menu.js';
import { LayerChips } from './layer-chip.js';

const WATCHER = 'org.kde.StatusNotifierWatcher';
const ITEM = 'org.kde.StatusNotifierItem';
/** The usual one: some desktops look only there. */
const ITEM_PATH = '/StatusNotifierItem';
const MENU_PATH = '/MenuBar';

const INTERFACE = `<node><interface name="${ITEM}">
  <property name="Category" type="s" access="read"/>
  <property name="Id" type="s" access="read"/>
  <property name="Title" type="s" access="read"/>
  <property name="Status" type="s" access="read"/>
  <property name="WindowId" type="i" access="read"/>
  <property name="IconThemePath" type="s" access="read"/>
  <property name="IconName" type="s" access="read"/>
  <property name="IconAccessibleDesc" type="s" access="read"/>
  <property name="Menu" type="o" access="read"/>
  <property name="ItemIsMenu" type="b" access="read"/>
  <method name="Activate"><arg name="x" type="i" direction="in"/><arg name="y" type="i" direction="in"/></method>
  <signal name="NewIcon"/>
</interface></node>`;

/**
 * After the last change, each one from the one before. The first is longer than the extension takes to read an icon, and the
 * others are for a desktop that is busy, as at login: it gets the change and the first one together, and may lose both.
 */
const REPEATS_MS = [500, 2000, 5000];

/** Next to the code when it runs without being installed. Installed, the desktop finds them by their name. */
const LOCAL_ICONS = GLib.build_filenamev([GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), '..', 'icons']);

/** What it shows. Without a layer to name, the icon in any case. */
export type TrayStyle = 'icon' | 'layer' | 'icon-and-layer';

export interface TrayView {
    connected: boolean;
    /** Why it is not, for who cannot see that the icon is dimmed. */
    problem: string;
    style: TrayStyle;
    /** The name of the active layer, for the styles that show it, or null without one. */
    layer: string | null;
    menu: readonly MenuItem[];
}

/**
 * The icon in the top bar. The desktop draws it, and its menu, from what the app says over D-Bus
 * (StatusNotifierItem). GNOME needs the AppIndicator extension for it.
 */
export class TrayIcon extends Emitter<{ status: TrayStatus; action: TrayAction }> {
    private current: TrayStatus = 'hidden';
    private bus: Gio.DBusConnection | null = null;
    private item: Gio.DBusExportedObject | null = null;
    private menu: DBusMenu | null = null;
    private watch = 0;
    private view: TrayView = { connected: false, problem: '', style: 'icon', layer: null, menu: [] };
    /** The file of the picture, while it shows the layer. */
    private picture: string | null = null;
    private readonly repeat = new Timer(glibScheduler);

    constructor(
        private readonly appId: string,
        private readonly connect = connectToSession,
        private readonly chips = new LayerChips(),
    ) {
        super();
    }

    get status(): TrayStatus {
        return this.current;
    }

    show(view: TrayView): void {
        if ((view.style === 'icon') !== (this.view.style === 'icon')) {
            // The extension keeps the width of a picture for the icon that comes after it: a new one starts afresh.
            this.hide();
        }
        const { view: before, IconName: icon, IconAccessibleDesc: description } = this;
        this.view = view;
        const changed = view.connected !== before.connected || view.layer !== before.layer || view.style !== before.style;
        if (view.style !== 'icon' && (changed || this.picture === null)) {
            this.draw();
        }
        if (this.current === 'hidden') {
            this.start();
        }
        if (!this.item || !this.menu) {
            return;
        }
        this.menu.show(view.menu);
        if (this.IconName !== icon || this.IconAccessibleDesc !== description) {
            // The extension loses a change that comes while it reads the one before, and would keep the old icon.
            this.tellIcon(REPEATS_MS);
        }
    }

    /** It goes away with its connection: the desktop takes away the icons of programs that end. */
    hide(): void {
        this.repeat.cancel();
        if (this.watch) {
            Gio.bus_unwatch_name(this.watch);
            this.watch = 0;
        }
        this.item?.unexport();
        this.bus?.close(null, null);
        this.bus = null;
        this.item = null;
        this.menu = null;
        this.picture = null;
        this.chips.clear();
        this.setStatus('hidden');
    }

    private tellIcon([next, ...rest]: readonly number[]): void {
        this.item?.emit_signal('NewIcon', new GLib.Variant('()', []));
        this.repeat.cancel();
        if (next !== undefined) {
            this.repeat.start(() => this.tellIcon(rest), next);
        }
    }

    private draw(): void {
        try {
            const { style, layer, connected } = this.view;
            this.picture = this.chips.draw(layer, { withIcon: style === 'icon-and-layer', connected });
        } catch (e) {
            console.warn(`[zsa-helper] the layer could not be drawn for the top bar: ${errorMessage(e)}`);
            this.picture = null;
        }
    }

    private start(): void {
        this.setStatus('starting');
        try {
            this.bus = this.connect();
        } catch (e) {
            console.warn(`[zsa-helper] no icon in the top bar: ${errorMessage(e)}`);
            this.setStatus('unavailable');
            return;
        }
        const { bus } = this;
        this.menu = new DBusMenu(({ action }) => action && this.emit('action', action));
        this.menu.export(bus, MENU_PATH);
        this.item = Gio.DBusExportedObject.wrapJSObject(INTERFACE, this);
        this.item.export(bus, ITEM_PATH);
        // The desktop may start to show icons at any time, and has to be told again whenever it does.
        this.watch = Gio.bus_watch_name_on_connection(bus, WATCHER, Gio.BusNameWatcherFlags.NONE,
            () => void this.register(bus),
            () => this.setStatus('unavailable'));
    }

    private async register(bus: Gio.DBusConnection): Promise<void> {
        let status: TrayStatus = 'shown';
        try {
            await bus.call(WATCHER, '/StatusNotifierWatcher', WATCHER, 'RegisterStatusNotifierItem',
                new GLib.Variant('(s)', [bus.get_unique_name()!]), null, Gio.DBusCallFlags.NONE, -1, null);
        } catch (e) {
            console.warn(`[zsa-helper] the desktop did not take the icon of the top bar: ${errorMessage(e)}`);
            status = 'unavailable';
        }
        if (bus === this.bus) {
            this.setStatus(status);
        }
    }

    private setStatus(status: TrayStatus): void {
        if (status !== this.current) {
            this.current = status;
            this.emit('status', status);
        }
    }

    // What the desktop reads and calls, by its name in the interface.

    get Category(): string {
        return 'Hardware';
    }

    get Id(): string {
        return this.appId;
    }

    get Title(): string {
        return 'ZSA Helper';
    }

    get Status(): string {
        return 'Active';
    }

    get WindowId(): number {
        return 0;
    }

    get IconThemePath(): string {
        return GLib.file_test(LOCAL_ICONS, GLib.FileTest.IS_DIR) ? GLib.canonicalize_filename(LOCAL_ICONS, null) : '';
    }

    get IconName(): string {
        return this.picture ?? `${this.appId}${this.view.connected ? '' : '-disconnected'}-symbolic`;
    }

    get IconAccessibleDesc(): string {
        const { connected, problem, layer } = this.view;
        return `ZSA Helper${!connected ? `. ${problem}` : layer !== null ? `, layer ${layer}` : ''}`;
    }

    get Menu(): string {
        return MENU_PATH;
    }

    get ItemIsMenu(): boolean {
        return false;
    }

    /** GNOME calls it with a double click, as one click opens the menu. */
    Activate(): void {
        this.emit('action', { type: 'preferences' });
    }
}
