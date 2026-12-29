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

/** The names of GTK for the keys that Oryx calls otherwise. Letters, digits and F1 to F12 have the same one. */
const KEY_NAMES: Readonly<Record<string, string>> = {
    ...sameName('print', 'PSCR', 'PRINT_SCREEN'),
    ...sameName('space', 'SPC', 'SPACE'),
    ...sameName('return', 'ENT', 'ENTER'),
    ...sameName('tab', 'TAB'),
    ...sameName('escape', 'ESC', 'ESCAPE'),
    ...sameName('backspace', 'BSPC', 'BSPACE', 'BACKSPACE'),
    ...sameName('delete', 'DEL', 'DELETE'),
    ...sameName('insert', 'INS', 'INSERT'),
    ...sameName('home', 'HOME'),
    ...sameName('end', 'END'),
    ...sameName('page_up', 'PGUP', 'PAGE_UP'),
    ...sameName('page_down', 'PGDN', 'PAGE_DOWN'),
    ...sameName('left', 'LEFT'),
    ...sameName('right', 'RIGHT', 'RGHT'),
    ...sameName('up', 'UP'),
    ...sameName('down', 'DOWN'),
    ...sameName('pause', 'PAUS', 'PAUSE'),
    ...sameName('scroll_lock', 'SCRL', 'SCROLL_LOCK'),
    ...sameName('minus', 'MINS', 'MINUS'),
    ...sameName('equal', 'EQL', 'EQUAL'),
    ...sameName('bracketleft', 'LBRC', 'LEFT_BRACKET'),
    ...sameName('bracketright', 'RBRC', 'RIGHT_BRACKET'),
    ...sameName('backslash', 'BSLS', 'BACKSLASH'),
    ...sameName('semicolon', 'SCLN', 'SEMICOLON'),
    ...sameName('apostrophe', 'QUOT', 'QUOTE'),
    ...sameName('grave', 'GRV', 'GRAVE'),
    ...sameName('comma', 'COMM', 'COMMA'),
    ...sameName('period', 'DOT'),
    ...sameName('slash', 'SLSH', 'SLASH'),
    // What the keyboard maps of Linux make of them.
    ...sameName('xf86tools', 'F13'),
    ...sameName('xf86launch5', 'F14'),
    ...sameName('xf86launch6', 'F15'),
    ...sameName('xf86launch7', 'F16'),
    ...sameName('xf86launch8', 'F17'),
    ...sameName('xf86launch9', 'F18'),
};

function sameName(name: string, ...oryx: string[]): Record<string, string> {
    return Object.fromEntries(oryx.map(code => [code, name]));
}

/** What an action holds down as a modifier. The right Alt is only AltGr with some keymaps: with the one of the US it is Alt too. */
const MODIFIER_CODES: Readonly<Record<string, readonly Modifier[]>> = {
    ...codes('shift', 'KC_LEFT_SHIFT', 'KC_LSFT', 'KC_RIGHT_SHIFT', 'KC_RSFT'),
    ...codes('ctrl', 'KC_LEFT_CTRL', 'KC_LCTL', 'KC_RIGHT_CTRL', 'KC_RCTL'),
    ...codes('alt', 'KC_LEFT_ALT', 'KC_LALT', 'KC_RIGHT_ALT', 'KC_RALT'),
    ...codes('gui', 'KC_LEFT_GUI', 'KC_LGUI', 'KC_RIGHT_GUI', 'KC_RGUI'),
    MEH_T: ['ctrl', 'shift', 'alt'],
    ALL_T: MODIFIERS,
    HYPR_T: MODIFIERS,
};

/** The ones of a one-shot modifier, such as `MOD_LCTL | MOD_LSFT`. */
const MODIFIER_BITS: Readonly<Record<string, readonly Modifier[]>> = {
    ...codes('shift', 'MOD_LSFT', 'MOD_RSFT'),
    ...codes('ctrl', 'MOD_LCTL', 'MOD_RCTL'),
    ...codes('alt', 'MOD_LALT', 'MOD_RALT'),
    ...codes('gui', 'MOD_LGUI', 'MOD_RGUI'),
    MOD_MEH: ['ctrl', 'shift', 'alt'],
    MOD_HYPR: MODIFIERS,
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

export interface HeldModifiers {
    held: readonly Modifier[];
    /** The key does something else when tapped, so they only count once it is held. */
    whenHeld: boolean;
    /** Tapped, it leaves them for the next key. */
    oneShot: boolean;
}

/** The modifiers that a key holds while it is down. */
export function modifiersOf(layout: Layout, layer: number, keyIndex: number, resting: number): HeldModifiers {
    const found = effectiveKey(layout, layer, keyIndex, resting)?.action;
    const modifiersIn = (action: Action | undefined): readonly Modifier[] => {
        if (action?.code === 'OSM') {
            return (action.modifier?.match(/MOD_[A-Z]+/g) ?? []).flatMap(bit => (Object.hasOwn(MODIFIER_BITS, bit) ? MODIFIER_BITS[bit]! : []));
        }
        return action && Object.hasOwn(MODIFIER_CODES, action.code) ? [...MODIFIER_CODES[action.code]!, ...around(action)] : [];
    };
    const tapped = modifiersIn(found?.tap);
    return tapped.length > 0
        ? { held: tapped, whenHeld: false, oneShot: found?.tap?.code === 'OSM' }
        : { held: modifiersIn(found?.hold), whenHeld: found?.tap !== undefined, oneShot: false };
}

/**
 * Whether a key presses one of the shortcuts, with the modifiers of the others that are down. `hold`: only if it is held,
 * as it does something else when tapped. The other way round it is `press`: the desktop would be faster than knowing it.
 */
export function shortcutUse(
    layout: Layout,
    layer: number,
    keyIndex: number,
    resting: number,
    held: readonly Modifier[],
    shortcuts: ReadonlySet<string>,
): 'press' | 'hold' | null {
    const found = effectiveKey(layout, layer, keyIndex, resting)?.action;
    const presses = (action: Action | undefined) => {
        const name = action ? nameOf(action.code) : null;
        return name !== null && shortcuts.has(combination([...held, ...around(action!)], name));
    };
    if (presses(found?.tap)) {
        return 'press';
    }
    if (!presses(found?.hold)) {
        return null;
    }
    return found?.tap ? 'hold' : 'press';
}

function around({ modifiers }: Action): Modifier[] {
    return MODIFIERS.filter(modifier => modifiers?.[modifier] || (modifier === 'alt' && modifiers?.altGr));
}

function nameOf(code: string): string | null {
    const name = code.replace(/^KC_/, '');
    if (Object.hasOwn(KEY_NAMES, name)) {
        return KEY_NAMES[name]!;
    }
    return /^([A-Z0-9]|F[1-9]|F1[0-2])$/.test(name) ? name.toLowerCase() : null;
}
