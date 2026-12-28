export type TrayAction = { type: 'pin' | 'show-on-hold' | 'look' | 'preferences' | 'refresh' | 'quit' };

export interface MenuItem {
    /** Tells it from the rest of the menu, also after its label changes. */
    id: string;
    /** Null for a line between groups. */
    label: string | null;
    enabled: boolean;
    hidden?: boolean;
    /** Whether it is on, for the ones that can be. */
    on?: boolean;
    action?: TrayAction;
}

export interface MenuState {
    /** How the keyboard is. */
    lines: readonly string[];
    pinned: boolean;
    /** The keys that pin it, or nothing. */
    shortcut: string;
    showOnHold: boolean;
    canRefresh: boolean;
}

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
            on: state.pinned,
            action: { type: 'pin' },
        },
        {
            id: 'show-on-hold',
            label: 'Show while a layer is active',
            enabled: true,
            on: state.showOnHold,
            action: { type: 'show-on-hold' },
        },
        // In a window, as the menu cannot have sliders.
        { id: 'look', label: 'Opacity and size…', enabled: true, action: { type: 'look' } },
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
