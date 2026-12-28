import GdkPixbuf from 'gi://GdkPixbuf';
import GLib from 'gi://GLib';
import type { Connection } from '../core/status.js';
import type { MenuItem } from '../core/tray/menu.js';
import Gio from '../lib/gio.js';

const INTERFACE = `<node><interface name="com.canonical.dbusmenu">
  <property name="Version" type="u" access="read"/>
  <property name="TextDirection" type="s" access="read"/>
  <property name="Status" type="s" access="read"/>
  <property name="IconThemePath" type="as" access="read"/>
  <method name="GetLayout">
    <arg type="i" name="parentId" direction="in"/><arg type="i" name="recursionDepth" direction="in"/><arg type="as" name="propertyNames" direction="in"/>
    <arg type="u" name="revision" direction="out"/><arg type="(ia{sv}av)" name="layout" direction="out"/>
  </method>
  <method name="GetGroupProperties">
    <arg type="ai" name="ids" direction="in"/><arg type="as" name="propertyNames" direction="in"/>
    <arg type="a(ia{sv})" name="properties" direction="out"/>
  </method>
  <method name="GetProperty">
    <arg type="i" name="id" direction="in"/><arg type="s" name="name" direction="in"/><arg type="v" name="value" direction="out"/>
  </method>
  <method name="Event">
    <arg type="i" name="id" direction="in"/><arg type="s" name="eventId" direction="in"/><arg type="v" name="data" direction="in"/><arg type="u" name="timestamp" direction="in"/>
  </method>
  <method name="EventGroup"><arg type="a(isvu)" name="events" direction="in"/><arg type="ai" name="idErrors" direction="out"/></method>
  <method name="AboutToShow"><arg type="i" name="id" direction="in"/><arg type="b" name="needUpdate" direction="out"/></method>
  <method name="AboutToShowGroup">
    <arg type="ai" name="ids" direction="in"/><arg type="ai" name="updatesNeeded" direction="out"/><arg type="ai" name="idErrors" direction="out"/>
  </method>
  <signal name="ItemsPropertiesUpdated"><arg type="a(ia{sv})" name="updatedProps"/><arg type="a(ias)" name="removedProps"/></signal>
  <signal name="LayoutUpdated"><arg type="u" name="revision"/><arg type="i" name="parent"/></signal>
</interface></node>`;

type Properties = Record<string, GLib.Variant>;
type Node = [id: number, properties: Properties, children: GLib.Variant[]];

/** The number of the menu itself, whose children are its items. */
const ROOT = 0;

/** A menu that the desktop draws, in the format of the icons of the top bar (`com.canonical.dbusmenu`). */
export class DBusMenu {
    private readonly exported = Gio.DBusExportedObject.wrapJSObject(INTERFACE, this);
    private items: readonly MenuItem[] = [];
    private shape = '';
    private revision = 0;
    /** The number of each item stays the same, as the desktop only asks for what changes. */
    private readonly numbers = new Map<string, number>();
    private readonly byNumber = new Map<number, MenuItem>();

    constructor(private readonly onChoose: (item: MenuItem) => void) {}

    export(bus: Gio.DBusConnection, path: string): void {
        this.exported.export(bus, path);
    }

    show(items: readonly MenuItem[]): void {
        const before = new Map([...this.byNumber].map(([number, item]) => [number, signature(item)]));
        this.items = items;
        this.byNumber.clear();
        for (const item of items) {
            this.byNumber.set(this.numberOf(item), item);
        }
        const changed = [...this.byNumber].filter(([number, item]) => before.has(number) && before.get(number) !== signature(item));
        if (changed.length > 0) {
            this.exported.emit_signal('ItemsPropertiesUpdated',
                new GLib.Variant('(a(ia{sv})a(ias))', [changed.map(([number, item]): [number, Properties] => [number, properties(item)]), []]));
        }
        const shape = JSON.stringify(items.map(({ id }) => id));
        if (shape !== this.shape) {
            this.shape = shape;
            this.revision++;
            this.exported.emit_signal('LayoutUpdated', new GLib.Variant('(ui)', [this.revision, ROOT]));
        }
    }

    // What the desktop calls, by its name in the interface.

    get Version(): number {
        return 3;
    }

    get TextDirection(): string {
        return 'ltr';
    }

    get Status(): string {
        return 'normal';
    }

    get IconThemePath(): string[] {
        return [];
    }

    GetLayout(parent: number, depth: number, names: string[]): [number, Node] {
        const node = (item: MenuItem): Node => [this.numberOf(item), pick(properties(item), names), []];
        if (parent !== ROOT) {
            return [this.revision, node(this.item(parent))];
        }
        const children = depth === 0 ? [] : this.items.map(item => new GLib.Variant('(ia{sv}av)', node(item)));
        return [this.revision, [ROOT, pick({ 'children-display': new GLib.Variant('s', 'submenu') }, names), children]];
    }

    GetGroupProperties(numbers: number[], names: string[]): [number, Properties][] {
        // Without numbers, all of them.
        return (numbers.length > 0 ? numbers : [...this.byNumber.keys()]).flatMap((number): [number, Properties][] => {
            const item = this.byNumber.get(number);
            return item ? [[number, pick(properties(item), names)]] : [];
        });
    }

    GetProperty(number: number, name: string): GLib.Variant {
        const value = properties(this.item(number))[name];
        if (!value) {
            throw new Error(`The item ${number} has no ${name}`);
        }
        return value;
    }

    Event(number: number, event: string): void {
        const item = this.byNumber.get(number);
        if (event === 'clicked' && item?.enabled) {
            this.onChoose(item);
        }
    }

    EventGroup(events: [number, string][]): number[] {
        events.forEach(([number, event]) => this.Event(number, event));
        return events.map(([number]) => number).filter(number => number !== ROOT && !this.byNumber.has(number));
    }

    /** The menu is always up to date. */
    AboutToShow(): boolean {
        return false;
    }

    AboutToShowGroup(): [number[], number[]] {
        return [[], []];
    }

    private numberOf({ id }: MenuItem): number {
        const number = this.numbers.get(id) ?? this.numbers.size + 1;
        this.numbers.set(id, number);
        return number;
    }

    private item(number: number): MenuItem {
        const item = this.byNumber.get(number);
        if (!item) {
            throw new Error(`There is no item ${number}`);
        }
        return item;
    }
}

/** The ones of GNOME that are seen on a light and on a dark menu. */
const DOT_COLORS: Record<Connection, [red: number, green: number, blue: number]> = { connected: [0x2e, 0xc2, 0x7e], missing: [0xe0, 0x1b, 0x24], problem: [0xff, 0x78, 0x00] };
const DOT_SIDE = 64;
const DOT_RADIUS = 18;

/** A picture, as the text of the menu has no colours. In PNG, which every desktop can read. */
function dotIcon(connection: Connection): Uint8Array {
    const pixels = new Uint8Array(DOT_SIDE * DOT_SIDE * 4);
    const centre = (DOT_SIDE - 1) / 2;
    for (let y = 0; y < DOT_SIDE; y++) {
        for (let x = 0; x < DOT_SIDE; x++) {
            const inside = DOT_RADIUS + 0.5 - Math.hypot(x - centre, y - centre);
            pixels.set([...DOT_COLORS[connection], Math.round(255 * Math.min(1, Math.max(0, inside)))], (y * DOT_SIDE + x) * 4);
        }
    }
    const picture = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels), GdkPixbuf.Colorspace.RGB, true, 8, DOT_SIDE, DOT_SIDE, DOT_SIDE * 4);
    return picture.save_to_bufferv('png', [], [])[1];
}

const DOTS: Record<Connection, Uint8Array> = { connected: dotIcon('connected'), missing: dotIcon('missing'), problem: dotIcon('problem') };

function properties({ label, enabled, hidden = false, on, dot }: MenuItem): Properties {
    if (label === null) {
        return { type: new GLib.Variant('s', 'separator') };
    }
    return {
        // One alone would mark the letter that chooses the item.
        label: new GLib.Variant('s', label.replaceAll('_', '__')),
        enabled: new GLib.Variant('b', enabled),
        visible: new GLib.Variant('b', !hidden),
        ...(on !== undefined && { 'toggle-type': new GLib.Variant('s', 'checkmark'), 'toggle-state': new GLib.Variant('i', on ? 1 : 0) }),
        ...(dot && { 'icon-data': new GLib.Variant('ay', DOTS[dot]) }),
    };
}

/** Without names, all of them. */
function pick(all: Properties, names: readonly string[]): Properties {
    return names.length === 0 ? all : Object.fromEntries(Object.entries(all).filter(([name]) => names.includes(name)));
}

/** Changes when what the desktop shows of the item does. */
function signature({ label, enabled, hidden, on, dot }: MenuItem): string {
    return JSON.stringify([label, enabled, hidden, on, dot]);
}
