import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { LayerChips } from '../src/app/layer-chip.js';
import { TrayIcon, type TrayView } from '../src/app/tray-icon.js';
import type { TrayStatus } from '../src/core/status.js';
import { trayMenu, type MenuState, type TrayAction } from '../src/core/tray/menu.js';
import { describe, expect, it, waitFor } from './harness.js';
import { TestBus } from './test-bus.js';

const WATCHER = 'org.kde.StatusNotifierWatcher';
const ITEM = 'org.kde.StatusNotifierItem';
const MENU = 'com.canonical.dbusmenu';
const WATCHER_INTERFACE = `<node><interface name="${WATCHER}"><method name="RegisterStatusNotifierItem"><arg type="s" direction="in"/></method></interface></node>`;

const STATE: MenuState = { lines: ['ZSA Voyager connected'], connection: 'connected', pinned: false, shortcut: '', showOnHold: true, canRefresh: true };
const view = (change: Partial<TrayView> = {}, state: Partial<MenuState> = {}): TrayView => ({ connected: true, problem: '', style: 'icon', layer: null, menu: trayMenu({ ...STATE, ...state }), ...change });

/** Where the pictures go, instead of the folder of the session. */
const FOLDER = GLib.dir_make_tmp('zsa-helper-chips-XXXXXX');
const exists = (file: string) => GLib.file_test(file, GLib.FileTest.EXISTS);
const sizeOf = (file: string) => {
    const [, width, height] = /<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(new TextDecoder().decode(GLib.file_get_contents(file)[1]))!;
    return [Number(width), Number(height)] as const;
};

type Layout = [id: number, properties: Record<string, unknown>, children: Layout[]];

/** A desktop that shows icons, or not yet, on a bus of its own. */
class FakeDesktop {
    readonly bus = new TestBus();
    readonly registered: string[] = [];
    readonly gone: string[] = [];
    readonly signals: [name: string, details: unknown][] = [];
    refuses = false;
    private readonly connection = this.bus.connect();
    private name = 0;

    constructor() {
        const info = Gio.DBusNodeInfo.new_for_xml(WATCHER_INTERFACE).lookup_interface(WATCHER);
        this.connection.register_object('/StatusNotifierWatcher', info!, (_bus, _sender, _path, _interface, _method, parameters, invocation) => {
            if (this.refuses) {
                invocation.return_dbus_error('org.example.No', 'no');
                return;
            }
            const [name] = parameters.recursiveUnpack() as [string];
            this.registered.push(name);
            Gio.bus_watch_name_on_connection(this.connection, name, Gio.BusNameWatcherFlags.NONE, null, () => this.gone.push(name));
            invocation.return_value(null);
        }, null, null);
        for (const path of ['/StatusNotifierItem', '/MenuBar']) {
            this.connection.signal_subscribe(null, null, null, path, null, Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _interface, name, details) =>
                this.signals.push([name, details.recursiveUnpack()]));
        }
    }

    appear(): void {
        this.name = Gio.bus_own_name_on_connection(this.connection, WATCHER, Gio.BusNameOwnerFlags.NONE, null, null);
    }

    disappear(): void {
        Gio.bus_unown_name(this.name);
    }

    call(path: string, name: string, method: string, parameters: GLib.Variant | null): Promise<unknown> {
        return new Promise((resolve, reject) =>
            this.connection.call(this.registered.at(-1)!, path, name, method, parameters, null, Gio.DBusCallFlags.NONE, 1000, null, (_bus, result) => {
                try {
                    resolve(this.connection.call_finish(result).recursiveUnpack());
                } catch (e) {
                    reject(e);
                }
            }));
    }

    async read(): Promise<Record<string, unknown>> {
        return ((await this.call('/StatusNotifierItem', 'org.freedesktop.DBus.Properties', 'GetAll', new GLib.Variant('(s)', [ITEM]))) as [Record<string, unknown>])[0];
    }

    async layout(depth = -1, names: string[] = []): Promise<Layout> {
        return ((await this.call('/MenuBar', MENU, 'GetLayout', new GLib.Variant('(iias)', [0, depth, names]))) as [number, Layout])[1];
    }

    choose(id: number): Promise<unknown> {
        return this.call('/MenuBar', MENU, 'Event', new GLib.Variant('(isvu)', [id, 'clicked', new GLib.Variant('i', 0), 0]));
    }

    down(): void {
        this.connection.close_sync(null);
        this.bus.down();
    }
}

async function withDesktop(body: (desktop: FakeDesktop, tray: TrayIcon, actions: TrayAction[], statuses: TrayStatus[]) => Promise<void>): Promise<void> {
    const desktop = new FakeDesktop();
    const tray = new TrayIcon('dev.test', desktop.bus.connect, new LayerChips(FOLDER));
    const actions: TrayAction[] = [];
    const statuses: TrayStatus[] = [];
    tray.on('action', action => actions.push(action));
    tray.on('status', status => statuses.push(status));
    try {
        await body(desktop, tray, actions, statuses);
    } finally {
        tray.hide();
        desktop.down();
    }
}

const shown = async (desktop: FakeDesktop, tray: TrayIcon, first = view()) => {
    desktop.appear();
    tray.show(first);
    await waitFor(() => tray.status === 'shown', 'the icon');
};
const labelled = (layout: Layout, label: string) => layout[2].find(([, properties]) => properties.label === label)!;

describe('TrayIcon', () => {
    it('shows the icon, dimmed without the keyboard', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray, view({ connected: false, problem: 'Looking for your ZSA keyboard…' }));
            const before = await desktop.read();
            expect(before.Status).toBe('Active');
            expect(before.IconName).toBe('dev.test-disconnected-symbolic');
            expect(before.IconAccessibleDesc).toBe('ZSA Helper. Looking for your ZSA keyboard…');
            tray.show(view({ connected: false, problem: 'No permission to read the ZSA Voyager' }));
            await waitFor(() => desktop.signals.some(([name]) => name === 'NewIcon'), 'the other problem');
            expect((await desktop.read()).IconAccessibleDesc).toBe('ZSA Helper. No permission to read the ZSA Voyager');
            desktop.signals.length = 0;
            tray.show(view());
            await waitFor(() => desktop.signals.some(([name]) => name === 'NewIcon'), 'the change');
            expect((await desktop.read()).IconName).toBe('dev.test-symbolic');
        }));

    it('tells a change again a moment later, as the desktop may have lost it', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray, view({ connected: false }));
            const told = () => desktop.signals.filter(([name]) => name === 'NewIcon').length;
            desktop.signals.length = 0;
            tray.show(view());
            tray.show(view());
            await waitFor(() => told() === 1, 'the change');
            await waitFor(() => told() === 2, 'the same again');
            // A desktop that is busy, as at login, may lose both.
            await waitFor(() => told() === 3, 'the same once more', 4000);
        }));

    it('tells nothing of an icon that went away in the one that comes after it', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray, view({ connected: false }));
            const told = () => desktop.signals.filter(([name]) => name === 'NewIcon').length;
            tray.show(view());
            await waitFor(() => told() === 1, 'the change');
            tray.hide();
            desktop.signals.length = 0;
            await shown(desktop, tray);
            await new Promise(resolve => setTimeout(resolve, 700));
            expect(told()).toBe(0);
        }));

    it('shows the icon next to the layer, only when there is one to name', () =>
        withDesktop(async (desktop, tray) => {
            const width = async () => sizeOf((await desktop.read()).IconName as string)[0];
            await shown(desktop, tray, view({ style: 'icon-and-layer' }));
            expect(await width()).toBe(24);
            tray.show(view({ style: 'icon-and-layer', layer: 'Nav' }));
            await waitFor(() => desktop.signals.some(([name]) => name === 'NewIcon'), 'the name');
            const both = await width();
            tray.show(view({ style: 'layer', layer: 'Nav' }));
            // The icon, and the gap between them.
            expect(both - (await width())).toBe(20);
        }));

    it('shows the layer alone as a picture as wide as its name', () =>
        withDesktop(async (desktop, tray) => {
            const picture = async () => (await desktop.read()).IconName as string;
            await shown(desktop, tray, view({ style: 'layer', layer: 'Navigation' }));
            const long = await picture();
            expect((await desktop.read()).IconAccessibleDesc).toBe('ZSA Helper, layer Navigation');
            expect(sizeOf(long)[1]).toBe(16);
            // Fonts whose strokes overlap would have specks.
            expect(/evenodd/.test(new TextDecoder().decode(GLib.file_get_contents(long)[1]))).toBe(false);
            tray.show(view({ style: 'layer', layer: 'Nav' }));
            const short = await picture();
            expect(short === long).toBe(false);
            expect(sizeOf(long)[0]).toBeGreaterThan(sizeOf(short)[0]);
            // Narrower ones would be drawn as a square icon.
            tray.show(view({ style: 'layer', layer: 'A' }));
            expect(sizeOf(await picture())[0]).toBe(24);
            expect(exists(long)).toBe(false);
            // Nothing new to draw.
            const last = await picture();
            tray.show(view({ style: 'layer', layer: 'A' }, { pinned: true }));
            expect(await picture()).toBe(last);
            // The icon, in the same shape.
            tray.show(view({ style: 'layer', connected: false }));
            expect(sizeOf(await picture())[0]).toBe(24);
        }));

    it('tells the desktop when a picture could not be drawn, and when it can again', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray, view({ style: 'layer', layer: 'Nav' }));
            // A file in the place of the folder. Not its permissions, which root does not need.
            const folder = `${FOLDER}/zsa-helper`;
            GLib.rename(folder, `${folder}-away`);
            GLib.file_set_contents(folder, '');
            tray.show(view({ style: 'layer', layer: 'Sym' }));
            expect((await desktop.read()).IconName).toBe('dev.test-symbolic');
            GLib.unlink(folder);
            GLib.rename(`${folder}-away`, folder);
            desktop.signals.length = 0;
            tray.show(view({ style: 'layer', layer: 'Sym' }));
            await waitFor(() => desktop.signals.some(([name]) => name === 'NewIcon'), 'the picture');
            expect(((await desktop.read()).IconName as string).endsWith('.svg')).toBe(true);
        }));

    it('starts afresh between the picture and the icon, and leaves no files', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray, view({ style: 'layer', layer: 'Nav' }));
            const file = (await desktop.read()).IconName as string;
            tray.show(view());
            await waitFor(() => desktop.gone.length === 1 && tray.status === 'shown', 'the other icon');
            expect((await desktop.read()).IconName).toBe('dev.test-symbolic');
            expect(exists(file)).toBe(false);
        }));

    it('waits for a desktop that shows icons, and tells it again if it starts again', () =>
        withDesktop(async (desktop, tray, _actions, statuses) => {
            tray.show(view());
            await waitFor(() => tray.status === 'unavailable', 'no icons');
            desktop.appear();
            await waitFor(() => tray.status === 'shown', 'the icon');
            desktop.disappear();
            await waitFor(() => tray.status === 'unavailable', 'no icons again');
            desktop.appear();
            await waitFor(() => tray.status === 'shown', 'the icon again');
            expect(desktop.registered.length).toBe(2);
            expect(statuses).toEqual(['starting', 'unavailable', 'shown', 'unavailable', 'shown']);
        }));

    it('says when the desktop does not take it', () =>
        withDesktop(async (desktop, tray) => {
            desktop.refuses = true;
            desktop.appear();
            tray.show(view());
            await waitFor(() => tray.status === 'unavailable', 'the refusal');
        }));

    it('goes away when it is hidden, and can come back', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray);
            tray.hide();
            expect(tray.status).toBe('hidden');
            await waitFor(() => desktop.gone.length === 1, 'the icon to go');
            tray.show(view());
            await waitFor(() => tray.status === 'shown', 'the icon');
            expect(desktop.registered.length).toBe(2);
        }));

    it('opens the preferences when it is activated', () =>
        withDesktop(async (desktop, tray, actions) => {
            await shown(desktop, tray);
            await desktop.call('/StatusNotifierItem', ITEM, 'Activate', new GLib.Variant('(ii)', [0, 0]));
            expect(actions).toEqual([{ type: 'preferences' }]);
        }));

    it('offers the menu, and tells what is chosen', () =>
        withDesktop(async (desktop, tray, actions) => {
            await shown(desktop, tray, view({}, { lines: ['my_layout'] }));
            const layout = await desktop.layout();
            expect(layout[2].filter(([, { visible }]) => visible !== false).map(([, { label, type }]) => label ?? type)).toEqual([
                'my__layout', 'separator', 'Pin overlay', 'Show while a layer is active', 'separator',
                'Preferences…', 'Refresh Layout', 'separator', 'Quit ZSA Helper',
            ]);
            await desktop.choose(labelled(layout, 'Show while a layer is active')[0]);
            await desktop.choose(labelled(layout, 'Pin overlay')[0]);
            expect(actions).toEqual([{ type: 'show-on-hold' }, { type: 'pin' }]);
        }));

    it('draws the dot of the keyboard, and only sends it again when it changes', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray);
            const draw = (data: unknown) => {
                const stream = Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(Uint8Array.from(data as number[])));
                const picture = GdkPixbuf.Pixbuf.new_from_stream(stream, null)!;
                const at = (picture.height / 2) * picture.rowstride + (picture.width / 2) * picture.nChannels;
                return Array.from(picture.get_pixels().slice(at, at + 3));
            };
            const [line, { 'icon-data': green }] = labelled(await desktop.layout(), 'ZSA Voyager connected');
            expect(draw(green)).toEqual([0x2e, 0xc2, 0x7e]);
            desktop.signals.length = 0;
            tray.show(view());
            tray.show(view({}, { connection: 'missing' }));
            await waitFor(() => desktop.signals.length > 0, 'the change');
            await desktop.read();
            expect(desktop.signals.length).toBe(1);
            const [[[changed, { 'icon-data': red }]]] = desktop.signals[0]![1] as [[[number, Record<string, unknown>]]];
            expect(changed).toBe(line);
            expect(draw(red)).toEqual([0xe0, 0x1b, 0x24]);
        }));

    it('does nothing with an item that is off, or gone', () =>
        withDesktop(async (desktop, tray, actions) => {
            await shown(desktop, tray, view({}, { canRefresh: false }));
            await desktop.choose(labelled(await desktop.layout(), 'Refresh Layout')[0]);
            await desktop.choose(999);
            expect(actions).toEqual([]);
        }));

    it('tells only what changes in the menu', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray);
            const [pin] = labelled(await desktop.layout(), 'Pin overlay');
            desktop.signals.length = 0;
            tray.show(view());
            tray.show(view({}, { pinned: true }));
            await waitFor(() => desktop.signals.length > 0, 'the change');
            await desktop.read();
            expect(desktop.signals).toEqual([
                ['ItemsPropertiesUpdated', [[[pin, { label: 'Pin overlay', enabled: true, visible: true, 'toggle-type': 'checkmark', 'toggle-state': 1 }]], []]],
            ]);
        }));

    it('answers with as much of the menu as it is asked for', () =>
        withDesktop(async (desktop, tray) => {
            await shown(desktop, tray);
            expect((await desktop.layout(0))[2]).toEqual([]);
            const [, , items] = await desktop.layout(1, ['type']);
            expect(items.length).toBe(11);
            expect(items.every(([, properties, children]) => children.length === 0 && Object.keys(properties).every(name => name === 'type'))).toBe(true);
            await expect(desktop.call('/MenuBar', MENU, 'GetLayout', new GLib.Variant('(iias)', [999, -1, []]))).toReject();
        }));
});
