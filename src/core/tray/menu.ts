export type TrayAction =
    | { type: 'pin' | 'show-on-hold' | 'preferences' | 'refresh' | 'quit' }
    | { type: 'opacity' | 'scale'; value: number };

export interface MenuItem {
    /** Tells it from the rest of the menu, also after its label changes. */
    id: string;
    /** Null for a line between groups. */
    label: string | null;
    enabled: boolean;
    hidden?: boolean;
    /** Whether it is on, for the ones that can be. `radio`: one of a list. */
    toggle?: { type: 'checkmark' | 'radio'; on: boolean };
    action?: TrayAction;
    children?: MenuItem[];
}

export interface MenuState {
    /** How the keyboard is. */
    lines: readonly string[];
    pinned: boolean;
    /** The keys that pin it, or nothing. */
    shortcut: string;
    showOnHold: boolean;
    opacity: number;
    scale: number;
    canRefresh: boolean;
}

const OPACITIES = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const SCALES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** The most that `statusLines` tells. */
const MAX_LINES = 3;

/** With the content and the order of the panel of the macOS app. */
export function trayMenu(state: MenuState): MenuItem[] {
    return [
        // Always the same ones: GNOME adds the new ones late, once the menu is open.
        ...Array.from({ length: MAX_LINES }, (_, i): MenuItem => ({ id: `line-${i}`, label: state.lines[i] ?? '', enabled: false, hidden: i >= state.lines.length })),
        separator('after-lines'),
        {
            id: 'pin',
            label: state.shortcut ? `Pin overlay (${state.shortcut})` : 'Pin overlay',
            enabled: true,
            toggle: { type: 'checkmark', on: state.pinned },
            action: { type: 'pin' },
        },
        {
            id: 'show-on-hold',
            label: 'Show while a layer is active',
            enabled: true,
            toggle: { type: 'checkmark', on: state.showOnHold },
            action: { type: 'show-on-hold' },
        },
        values('opacity', 'Opacity', OPACITIES, state.opacity),
        values('scale', 'Size', SCALES, state.scale),
        separator('after-overlay'),
        { id: 'preferences', label: 'Preferences…', enabled: true, action: { type: 'preferences' } },
        { id: 'refresh', label: 'Refresh Layout', enabled: state.canRefresh, action: { type: 'refresh' } },
        separator('after-actions'),
        { id: 'quit', label: 'Quit ZSA Helper', enabled: true, action: { type: 'quit' } },
    ];
}

function separator(id: string): MenuItem {
    return { id, label: null, enabled: true };
}

/** One that is not in the list was chosen in the preferences, and is added to it. */
function values(type: 'opacity' | 'scale', title: string, list: readonly number[], current: number): MenuItem {
    const percent = (value: number) => Math.round(value * 100);
    const now = percent(current);
    const all = list.some(value => percent(value) === now) ? list : [...list, current].sort((a, b) => a - b);
    return {
        id: type,
        label: `${title}: ${now} %`,
        enabled: true,
        children: all.map(value => ({
            id: `${type}-${percent(value)}`,
            label: `${percent(value)} %`,
            enabled: true,
            toggle: { type: 'radio', on: percent(value) === now },
            action: { type, value },
        })),
    };
}
