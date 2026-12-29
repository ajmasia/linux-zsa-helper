import { effectiveKey } from '../labels/resolve.js';
import type { Action, Layout } from './model.js';

const MODIFIERS = ['ctrl', 'shift', 'alt', 'gui'] as const;
export type Modifier = (typeof MODIFIERS)[number];

/** The names of GTK. */
const NAMED_MODIFIERS: Readonly<Record<string, Modifier>> = {
    shift: 'shift',
    control: 'ctrl',
    ctrl: 'ctrl',
    ctl: 'ctrl',
    primary: 'ctrl',
    alt: 'alt',
    mod1: 'alt',
    super: 'gui',
    mod4: 'gui',
};

/** The names of GTK for the keys that Oryx calls otherwise. Letters, digits and F1 to F24 have the same one. */
const KEY_NAMES: Readonly<Record<string, string>> = {
    PSCR: 'print',
    PRINT_SCREEN: 'print',
    SPC: 'space',
    SPACE: 'space',
    ENT: 'return',
    ENTER: 'return',
    INS: 'insert',
    INSERT: 'insert',
    PAUS: 'pause',
    PAUSE: 'pause',
    SCRL: 'scroll_lock',
    SCROLL_LOCK: 'scroll_lock',
};

/** What an action holds down as a modifier. The right Alt is AltGr, which these shortcuts do not have. */
const MODIFIER_CODES: Readonly<Record<string, readonly Modifier[]>> = {
    ...codes('shift', 'KC_LEFT_SHIFT', 'KC_LSFT', 'KC_RIGHT_SHIFT', 'KC_RSFT'),
    ...codes('ctrl', 'KC_LEFT_CTRL', 'KC_LCTL', 'KC_RIGHT_CTRL', 'KC_RCTL'),
    ...codes('alt', 'KC_LEFT_ALT', 'KC_LALT'),
    ...codes('gui', 'KC_LEFT_GUI', 'KC_LGUI', 'KC_RIGHT_GUI', 'KC_RGUI'),
    MEH_T: ['ctrl', 'shift', 'alt'],
    ALL_T: MODIFIERS,
    HYPR_T: MODIFIERS,
};

function codes(modifier: Modifier, ...names: string[]): Record<string, readonly Modifier[]> {
    return Object.fromEntries(names.map(name => [name, [modifier]]));
}

/** Shortcuts as GTK writes them, such as `<Shift>Print`, in one way only, to compare them. */
export function shortcutSet(accelerators: readonly string[]): ReadonlySet<string> {
    return new Set(accelerators.flatMap(accelerator => normalized(accelerator) ?? []));
}

function normalized(accelerator: string): string | null {
    const names = [...accelerator.matchAll(/<([^>]*)>/g)].map(([, name]) => name!.toLowerCase());
    const name = accelerator.replace(/<[^>]*>/g, '').toLowerCase();
    if (name === '' || !names.every(modifier => Object.hasOwn(NAMED_MODIFIERS, modifier))) {
        return null;
    }
    return combination(names.map(modifier => NAMED_MODIFIERS[modifier]!), name);
}

function combination(modifiers: readonly Modifier[], name: string): string {
    return [...MODIFIERS.filter(modifier => modifiers.includes(modifier)), name].join('+');
}

/** The modifiers that a key holds while it is down, also when it does something else if tapped. */
export function heldModifiers(layout: Layout, layer: number, keyIndex: number, resting: number): readonly Modifier[] {
    const found = effectiveKey(layout, layer, keyIndex, resting)?.action;
    return [found?.tap, found?.hold].flatMap(action =>
        action && Object.hasOwn(MODIFIER_CODES, action.code) ? [...MODIFIER_CODES[action.code]!, ...modifiersOf(action)] : [],
    );
}

/** Whether a key presses one of the shortcuts, tapped or held, with the modifiers of the others that are down. */
export function pressesShortcut(
    layout: Layout,
    layer: number,
    keyIndex: number,
    resting: number,
    held: readonly Modifier[],
    shortcuts: ReadonlySet<string>,
): boolean {
    const found = effectiveKey(layout, layer, keyIndex, resting)?.action;
    return [found?.tap, found?.hold].some(action => {
        const name = action && !action.modifiers?.altGr ? nameOf(action.code) : null;
        return name !== null && shortcuts.has(combination([...held, ...modifiersOf(action!)], name));
    });
}

function modifiersOf({ modifiers }: Action): Modifier[] {
    return MODIFIERS.filter(modifier => modifiers?.[modifier]);
}

function nameOf(code: string): string | null {
    const name = code.replace(/^KC_/, '');
    if (Object.hasOwn(KEY_NAMES, name)) {
        return KEY_NAMES[name]!;
    }
    return /^([A-Z0-9]|F\d{1,2})$/.test(name) ? name.toLowerCase() : null;
}
