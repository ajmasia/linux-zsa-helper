import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import type { RememberedLayer, RememberedLayers } from '../core/overlay/base-layer-memory.js';
import type { Rules } from '../core/overlay/model.js';
import { connectorFor, type ChosenScreen, type ConnectedScreen, type Screen } from '../core/overlay/screens.js';
import type { Place, Position, Spot } from '../core/overlay/placement.js';
import type { QuietLayers } from '../core/overlay/quiet-layers.js';
import type { Look } from '../core/overlay/scene.js';

export const SCHEMA_ID = 'dev.ajmasia.ZsaHelper';

/** Next to the code when it runs without being installed. */
const LOCAL_SCHEMAS = GLib.build_filenamev([GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), '..', 'schemas']);

/** What the user can change. It is kept with the settings of the desktop. */
export function openSettings(backend: Gio.SettingsBackend | null = null): Gio.Settings {
    const installed = Gio.SettingsSchemaSource.get_default();
    const source = GLib.file_test(`${LOCAL_SCHEMAS}/gschemas.compiled`, GLib.FileTest.EXISTS)
        ? Gio.SettingsSchemaSource.new_from_directory(LOCAL_SCHEMAS, installed, false)
        : installed;
    const schema = source?.lookup(SCHEMA_ID, true);
    if (!schema) {
        throw new Error(`The settings schema ${SCHEMA_ID} is not installed`);
    }
    return Gio.Settings.new_full(schema, backend, null);
}

export function rulesOf(settings: Gio.Settings): Rules {
    return {
        showOnHold: settings.get_boolean('show-on-hold'),
        delays: { showMs: settings.get_int('show-delay'), hideMs: settings.get_int('hide-delay') },
        quietLayers: quietLayersOf(settings),
        baseLayers: baseLayersOf(settings),
        peekKeys: peekKeysOf(settings),
        peekMs: settings.get_int('peek-time') * 1000,
    };
}

export function lookOf(settings: Gio.Settings): Look {
    return { opacity: settings.get_double('opacity'), scale: settings.get_double('scale'), keysOnly: settings.get_boolean('keys-only') };
}

export function placeOf(settings: Gio.Settings, connected: readonly ConnectedScreen[]): Place {
    const chosen = chosenScreen(settings);
    const [x, y] = settings.get_value('dragged-place').deepUnpack() as [number, number];
    return { position: settings.get_string('position') as Position, spot: { x, y }, inUse: chosen === 'in-use', connector: connectorFor(chosen, connected) };
}

/** Where the user dropped it. Its screen changes only if it was dropped on another. */
export function saveDrop(settings: Gio.Settings, { x, y }: Spot, screen: ConnectedScreen | null): void {
    settings.set_value('dragged-place', new GLib.Variant('(dd)', [x, y]));
    settings.set_string('position', 'custom');
    if (screen) {
        const { primary: _primary, ...chosen } = screen;
        chooseScreen(settings, chosen);
    }
}

const PLACE_KEYS = ['position', 'screen'];

export function hasDefaultPlace(settings: Gio.Settings): boolean {
    return PLACE_KEYS.every(key => settings.get_value(key).equal(settings.get_default_value(key)!));
}

export function resetPlace(settings: Gio.Settings): void {
    PLACE_KEYS.forEach(key => settings.reset(key));
}

/** What the top bar shows, in the order of its list. */
export const TOP_BAR_STYLES = ['icon', 'layer', 'icon-and-layer', 'hidden'] as const;
export type TopBarStyle = (typeof TOP_BAR_STYLES)[number];

export function topBarOf(settings: Gio.Settings): TopBarStyle {
    return settings.get_string('top-bar') as TopBarStyle;
}

/** In the place of a connector, which has no spaces, for the main screen, whichever it is. */
const MAIN = 'main screen';

export function chosenScreen(settings: Gio.Settings): ChosenScreen {
    const { connector = '', vendor = '', product = '', serial = '', name = connector } = settings.get_value('screen').deepUnpack() as Partial<Screen>;
    if (connector === MAIN) {
        return 'main';
    }
    return connector ? { connector, vendor, product, serial, name } : 'in-use';
}

export function chooseScreen(settings: Gio.Settings, screen: ChosenScreen): void {
    const value: Partial<Screen> = screen === 'in-use' ? {} : screen === 'main' ? { connector: MAIN } : { ...screen };
    settings.set_value('screen', new GLib.Variant('a{ss}', value));
}

export function quietLayersOf(settings: Gio.Settings): QuietLayers {
    return settings.get_value('quiet-layers').deepUnpack() as QuietLayers;
}

export function setQuietLayers(settings: Gio.Settings, quiet: Record<string, number[]>): void {
    settings.set_value('quiet-layers', new GLib.Variant('a{sau}', quiet));
}

/** The layers chosen as the base ones, for the overlay. */
export function baseLayersOf(settings: Gio.Settings): Rules['baseLayers'] {
    return settings.get_value('base-layers').deepUnpack() as Rules['baseLayers'];
}

/** `null` for the one the keyboard rests on. */
export function chooseBaseLayer(settings: Gio.Settings, layoutId: string, layer: number | null): void {
    setForLayout(settings, 'base-layers', baseLayersOf(settings), layoutId, layer);
}

/** The keys that show for a moment a layer that does not on its own. */
export function peekKeysOf(settings: Gio.Settings): Rules['peekKeys'] {
    return settings.get_value('peek-keys').deepUnpack() as Rules['peekKeys'];
}

/** `null` for none. */
export function choosePeekKey(settings: Gio.Settings, layoutId: string, index: number | null): void {
    setForLayout(settings, 'peek-keys', peekKeysOf(settings), layoutId, index);
}

function setForLayout(settings: Gio.Settings, name: string, current: Readonly<Record<string, number>>, layoutId: string, value: number | null): void {
    const others = Object.entries(current).filter(([id]) => id !== layoutId);
    settings.set_value(name, new GLib.Variant('a{su}', Object.fromEntries(value === null ? others : [...others, [layoutId, value]])));
}

export function restingLayersOf(settings: Gio.Settings): RememberedLayers {
    const saved = settings.get_value('resting-layers').deepUnpack() as Record<string, [number, string]>;
    return Object.fromEntries(Object.entries(saved).map(([id, [index, title]]): [string, RememberedLayer] => [id, { index, title }]));
}

export function setRestingLayers(settings: Gio.Settings, layers: RememberedLayers): void {
    const value = Object.fromEntries(Object.entries(layers).map(([id, { index, title }]): [string, [number, string]] => [id, [index, title]]));
    settings.set_value('resting-layers', new GLib.Variant('a{s(us)}', value));
}
