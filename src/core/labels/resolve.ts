import type { Action, Key, Layout, Modifiers } from '../layout/model.js';
import { MODIFIER_KEYCODES, US_KEYCODE_LABELS } from './us-keycodes.js';

export type KeyLabelKind = 'char' | 'action' | 'layer' | 'modifier' | 'empty';

export interface KeyLabel {
    /** Main text shown on the key. */
    main: string;
    /** Secondary behaviour, e.g. the modifier of a home-row mod or the layer of a layer-tap. */
    sub?: string;
    kind: KeyLabelKind;
    /** True when the key is transparent and the label comes from the base layer. */
    inherited: boolean;
    /** Keycodes with no known label, so the caller can report them. */
    unknownCodes: string[];
    /** Colour the key sets (`RGB` keys), shown as a swatch. */
    color?: string;
    /** Host lock this key toggles, so the overlay can show whether it is on. */
    lock?: LockKind;
}

export type LockKind = 'caps' | 'num';

const BASE_LAYER = 0;

const TRANSPARENT_CODES = new Set(['KC_TRANSPARENT', 'KC_TRNS', '_______']);

const LOCK_CODES: Readonly<Record<string, LockKind>> = {
    KC_CAPS: 'caps',
    KC_CAPS_LOCK: 'caps',
    KC_CAPSLOCK: 'caps',
    KC_NUM: 'num',
    KC_NUM_LOCK: 'num',
    KC_NUMLOCK: 'num',
};
const NO_CODES = new Set(['KC_NO', 'XXXXXXX']);

const LAYER_ACTION_PREFIX: Readonly<Record<string, string>> = {
    MO: '▸',
    LT: '▸',
    TG: '⇄',
    TO: '→',
    TT: '⇥',
    OSL: '1×',
    DF: '⌂',
};

const ACTION_LABELS: Readonly<Record<string, string>> = {
    CW_TOGG: 'CapsW',
    QK_BOOT: 'Flash',
    QK_BOOTLOADER: 'Flash',
    TOGGLE_LAYER_COLOR: 'Layer Color',
    RGB: 'Color',
    RGB_TOG: 'RGB ⏻',
    RGB_MODE_FORWARD: 'RGB ▷',
    RGB_MOD: 'RGB ▷',
    RGB_MODE_REVERSE: 'RGB ◁',
    RGB_RMOD: 'RGB ◁',
    RGB_SLD: 'RGB ■',
    RGB_VAI: 'RGB +',
    RGB_VAD: 'RGB −',
    RGB_HUI: 'Hue +',
    RGB_HUD: 'Hue −',
    RGB_SAI: 'Sat +',
    RGB_SAD: 'Sat −',
    RGB_SPI: 'Speed +',
    RGB_SPD: 'Speed −',
    // Mouse buttons, with the older KC_BTN* and newer MS_BTN* QMK names
    ...mouseButtons(['Click', 'Right', 'Middle', 'Back', 'Fwd']),
    ...mouseMoves(),
    // Mod-taps with several modifiers
    ALL_T: 'Hyper',
    HYPR_T: 'Hyper',
    MEH_T: 'Meh',
};

/** Mouse movement, wheel and speed, with the older `KC_MS_*` and newer `MS_*` QMK names. */
function mouseMoves(): Record<string, string> {
    const arrows = Object.entries({ UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' });
    return Object.fromEntries([
        ...arrows.flatMap(([name, arrow]) => [`KC_MS_${name}`, `MS_${name}`].map(code => [code, `Mouse ${arrow}`])),
        ...arrows.flatMap(([name, arrow]) => [`KC_MS_WH_${name}`, `MS_WH_${name}`].map(code => [code, `Scroll ${arrow}`])),
        ...[0, 1, 2].flatMap(speed => [`KC_MS_ACCEL${speed}`, `MS_ACL${speed}`].map(code => [code, `Speed ${speed}`])),
    ]);
}

function mouseButtons(labels: readonly string[]): Record<string, string> {
    return Object.fromEntries(
        labels.flatMap((text, i) => [`KC_MS_BTN${i + 1}`, `KC_BTN${i + 1}`, `MS_BTN${i + 1}`].map(code => [code, text])),
    );
}

const MOD_BIT_LABELS: Readonly<Record<string, string>> = {
    MOD_LSFT: '⇧',
    MOD_RSFT: '⇧',
    MOD_LCTL: 'Ctrl',
    MOD_RCTL: 'Ctrl',
    MOD_LALT: 'Alt',
    MOD_RALT: 'AltGr',
    MOD_LGUI: 'Super',
    MOD_RGUI: 'Super',
    MOD_MEH: 'Meh',
    MOD_HYPR: 'Hyper',
};

interface ActionLabel {
    text: string;
    kind: KeyLabelKind;
    unknown?: string;
}

/**
 * Resolves what a key shows on a layer. Transparent keys, including keys without any action
 * (Oryx compiles those to `KC_TRANSPARENT`), show what the base layer does, and then the first
 * one: the firmware only reports the highest active layer, so others in between are unknown. They
 * count as inherited except on the base layer, which may be little more than a few changes over
 * the first one.
 */
export function resolveKeyLabel(layout: Layout, layer: number, keyIndex: number, base = BASE_LAYER): KeyLabel {
    const found = effectiveKey(layout, layer, keyIndex, base);
    if (!found) {
        return empty();
    }
    const label = resolveKey(layout, found.action);
    return found.layer !== layer && layer !== base && label.kind !== 'empty' ? { ...label, inherited: true } : label;
}

/**
 * Whether a one-shot layer stays on after this key: a modifier goes with another key, and the
 * layer's own key turns it on again.
 */
export function waitsForNextKey(layout: Layout, layer: number, keyIndex: number, base: number): boolean {
    const key = effectiveKey(layout, layer, keyIndex, base)?.action;
    const code = (key && (workingTap(key) ?? key.hold))?.code;
    return code !== undefined && (code === 'OSL' || code === 'OSM' || MODIFIER_KEYCODES.has(code));
}

/** Whether a key only changes the layer, and types nothing. */
export function isLayerKey(layout: Layout, layer: number, keyIndex: number, base: number): boolean {
    const key = effectiveKey(layout, layer, keyIndex, base)?.action;
    const code = key && (workingTap(key) ?? key.hold)?.code;
    return code !== undefined && Object.hasOwn(LAYER_ACTION_PREFIX, code);
}

/** Whether a key is a button of the mouse. */
export function isMouseButton(layout: Layout, layer: number, keyIndex: number, base: number): boolean {
    return /^(KC_|MS_|KC_MS_)BTN\d$/.test(effectiveKey(layout, layer, keyIndex, base)?.action.tap?.code ?? '');
}

/** The first of the layers below where the key does something of its own. */
export function effectiveKey(layout: Layout, layer: number, keyIndex: number, base: number): { action: Key; layer: number } | null {
    for (const candidate of [layer, base, layout.layers[0]?.index ?? BASE_LAYER]) {
        const action = layout.layers.find(({ index }) => index === candidate)?.keys[keyIndex];
        if (action && !isTransparent(action)) {
            return { action, layer: candidate };
        }
    }
    return null;
}

function resolveKey(layout: Layout, key: Key): KeyLabel {
    const unknownCodes: string[] = [];
    const describe = (action: Action | undefined): ActionLabel | undefined => {
        if (!action) {
            return undefined;
        }
        const label = labelAction(layout, action);
        if (label.unknown) {
            unknownCodes.push(label.unknown);
        }
        return label;
    };

    const tap = workingTap(key);
    const primary = describe(tap ?? key.hold ?? key.tapHold ?? key.doubleTap);
    const secondaryAction = tap ? (key.hold ?? key.tapHold) : undefined;
    const secondary = describe(secondaryAction);

    const main = key.customLabel ?? primary?.text ?? '';
    const kind = key.customLabel ? customLabelKind(key.customLabel) : (primary?.kind ?? 'empty');
    const label: KeyLabel = { main, kind, inherited: false, unknownCodes };
    const color = key.tap?.code === 'RGB' ? key.tap.color : undefined;
    if (color) {
        label.color = color;
    }
    // Only a plain tap toggles the lock; with modifiers it is a different shortcut.
    const lock = key.tap && !key.tap.modifiers ? labelIn(LOCK_CODES, key.tap.code) : undefined;
    if (lock) {
        label.lock = lock;
    }

    if (secondary && secondary.text !== '' && secondary.text !== main) {
        label.sub = secondary.text;
    }
    return label;
}

function labelAction(layout: Layout, action: Action): ActionLabel {
    const { code } = action;

    if (doesNothing(action)) {
        return { text: '', kind: 'empty' };
    }

    const layerPrefix = labelIn(LAYER_ACTION_PREFIX, code);
    if (layerPrefix !== undefined && action.layer !== undefined) {
        const title = layout.layers.find(l => l.index === action.layer)?.title ?? `L${action.layer}`;
        return { text: `${layerPrefix}${title}`, kind: 'layer' };
    }

    if (code === 'OSM') {
        return { text: `1×${modifierBitsLabel(action.modifier)}`, kind: 'modifier' };
    }

    const actionLabel = labelIn(ACTION_LABELS, code);
    if (actionLabel !== undefined) {
        return { text: actionLabel, kind: 'action' };
    }

    const base = labelIn(US_KEYCODE_LABELS, code);
    if (base === undefined) {
        const text = code.replace(/^KC_/, '');
        return { text: withModifiers(text, action.modifiers), kind: 'action', unknown: code };
    }

    if (MODIFIER_KEYCODES.has(code)) {
        return { text: withModifiers(base, action.modifiers, '+'), kind: 'modifier' };
    }

    const isChar = /^[\x21-\x7e]$/.test(base) && !action.modifiers;
    return { text: withModifiers(base, action.modifiers), kind: isChar ? 'char' : 'action' };
}

/** Prefixes a label with its modifiers, e.g. `Ctrl+⇧ ⇥` for Ctrl+Shift+Tab. */
function withModifiers(text: string, modifiers: Modifiers | undefined, separator = ' '): string {
    if (!modifiers) {
        return text;
    }
    const parts = [
        modifiers.ctrl && 'Ctrl',
        modifiers.alt && 'Alt',
        modifiers.altGr && 'AltGr',
        modifiers.shift && '⇧',
        modifiers.gui && 'Super',
    ].filter((part): part is string => typeof part === 'string');
    return parts.length > 0 ? `${parts.join('+')}${separator}${text}` : text;
}

/** Labels a QMK mod-bit expression such as `MOD_RALT` or `MOD_LCTL | MOD_LSFT`. */
function modifierBitsLabel(modifier: string | undefined): string {
    const bits = modifier?.match(/MOD_[A-Z]+/g) ?? [];
    const labels = bits.map(bit => MOD_BIT_LABELS[bit] ?? bit.replace(/^MOD_/, ''));
    return labels.length > 0 ? labels.join('+') : 'Mod';
}

/** The codes come from Oryx: one could be the name of a property that every object has. */
function labelIn<T>(labels: Readonly<Record<string, T>>, code: string): T | undefined {
    return Object.hasOwn(labels, code) ? labels[code] : undefined;
}

function doesNothing({ code }: Action): boolean {
    return NO_CODES.has(code) || TRANSPARENT_CODES.has(code);
}

/** A tap that does nothing leaves the key to what it does otherwise. */
function workingTap({ tap }: Key): Action | undefined {
    return tap && !doesNothing(tap) ? tap : undefined;
}

function customLabelKind(label: string): KeyLabelKind {
    return [...label].length <= 2 ? 'char' : 'action';
}

function isTransparent(key: Key): boolean {
    const hasOtherActions = key.hold ?? key.doubleTap ?? key.tapHold;
    if (key.customLabel || hasOtherActions) {
        return false;
    }
    return !key.tap || TRANSPARENT_CODES.has(key.tap.code);
}

function empty(): KeyLabel {
    return { main: '', kind: 'empty', inherited: false, unknownCodes: [] };
}
