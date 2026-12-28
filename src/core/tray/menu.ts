import type { Connection } from '../status.js';

export type TrayAction = { type: 'pin' | 'show-on-hold' | 'preferences' | 'refresh' | 'quit' };

export interface MenuItem {
    /** Tells it from the rest of the menu, also after its label changes. */
    id: string;
    /** Null for a line between groups. */
    label: string | null;
    enabled: boolean;
    hidden?: boolean;
    /** Whether it is on, for the ones that can be. */
    on?: boolean;
    /** Has a dot with the colour of how the keyboard is. */
    dot?: Connection;
    action?: TrayAction;
}

export interface MenuState {
    /** How the keyboard is. */
    lines: readonly string[];
    connection: Connection;
    pinned: boolean;
    /** The keys that pin it, or nothing. */
    shortcut: string;
    showOnHold: boolean;
    canRefresh: boolean;
}

/** The most that `statusLines` tells. */
const MAX_LINES = 3;

/** With the content and the order of the panel of the macOS app, but for its sliders, which a menu cannot have. */
export function trayMenu(state: MenuState): MenuItem[] {
    return [
        // Always the same ones: GNOME adds the new ones late, once the menu is open.
        ...Array.from({ length: MAX_LINES }, (_, i): MenuItem => ({ id: `line-${i}`, label: state.lines[i] ?? '', enabled: false, hidden: i >= state.lines.length, ...(i === 0 && { dot: state.connection }) })),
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
