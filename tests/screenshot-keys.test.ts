import { describe, expect, it } from 'vitest';
import type { Action, Key, Layout } from '../src/core/layout/model.js';
import { modifiersOf, shortcutSet, shortcutUse } from '../src/core/layout/screenshot-keys.js';

const OFF = { ctrl: false, shift: false, alt: false, altGr: false, gui: false };
const GNOME = shortcutSet(['Print', '<Shift>Print', '<Alt>Print', '<Shift><Super>c']);

const layoutWith = (...layers: Key[]): Layout => ({
    layoutId: 'test1',
    revisionId: 'rev1',
    title: 'Test',
    layers: layers.map((key, index) => ({ index, title: '', keys: [key] })),
    navigators: [],
});
const presses = (key: Key, held: Parameters<typeof shortcutUse>[4] = [], shortcuts = GNOME) => shortcutUse(layoutWith(key), 0, 0, 0, held, shortcuts);
const print: Action = { code: 'KC_PSCR' };

describe('shortcutSet', () => {
    it('writes the same shortcut in one way', () => {
        expect(shortcutSet(['<Super><Shift>S', '<shift><super>s', '<Mod4><Shift>s'])).toEqual(new Set(['shift+gui+s']));
        expect(shortcutSet(['<Primary>Print', '<Control>Print'])).toEqual(new Set(['ctrl+print']));
    });

    it('leaves out what it does not understand', () => {
        expect(shortcutSet(['', '<Shift>', '<Hyper>s', '<constructor>s'])).toEqual(new Set());
    });
});

describe('shortcutUse', () => {
    it('finds the key, tapped or held, with its modifiers', () => {
        expect(presses({ tap: print })).toBe('press');
        expect(presses({ tap: { code: 'KC_A' }, hold: print })).toBe('hold');
        expect(presses({ tap: print, hold: { code: 'MO', layer: 3 } })).toBe('press');
        expect(presses({ hold: print })).toBe('press');
        expect(presses({ tap: { ...print, modifiers: { ...OFF, shift: true } } })).toBe('press');
        expect(presses({ tap: { code: 'KC_C', modifiers: { ...OFF, shift: true, gui: true } } })).toBe('press');
        expect(presses({ tap: { ...print, modifiers: { ...OFF, altGr: true } } })).toBe('press');
    });

    it('leaves the other keys alone', () => {
        expect(presses({ tap: { code: 'KC_C' } })).toBe(null);
        expect(presses({ tap: { ...print, modifiers: { ...OFF, ctrl: true } } })).toBe(null);
        expect(presses({ doubleTap: print })).toBe(null);
        expect(presses({})).toBe(null);
        expect(presses({ tap: { code: 'constructor' } })).toBe(null);
        expect(presses({ tap: print }, [], new Set())).toBe(null);
    });

    it('counts the modifiers of the other keys that are down', () => {
        expect(presses({ tap: { code: 'KC_C' } }, ['gui', 'shift'])).toBe('press');
        expect(presses({ tap: { code: 'KC_C' } }, ['gui'])).toBe(null);
        expect(presses({ tap: print }, ['ctrl'])).toBe(null);
    });

    it('knows the keys by the names of the desktop', () => {
        const shortcuts = shortcutSet(['<Super>Tab', '<Super>comma', '<Super>Home', 'XF86Tools', 'F12']);
        const gui = { ...OFF, gui: true };
        for (const tap of [{ code: 'KC_TAB', modifiers: gui }, { code: 'KC_COMMA', modifiers: gui }, { code: 'KC_HOME', modifiers: gui }, { code: 'KC_F13' }, { code: 'KC_F12' }]) {
            expect(presses({ tap }, [], shortcuts)).toBe('press');
        }
        expect(presses({ tap: { code: 'KC_F13' } }, [], shortcutSet(['F13']))).toBe(null);
    });

    it('looks under a transparent key', () => {
        expect(shortcutUse(layoutWith({ tap: print }, {}), 1, 0, 0, [], GNOME)).toBe('press');
        expect(shortcutUse(layoutWith({ tap: print }, { tap: { code: 'KC_NO' } }), 1, 0, 0, [], GNOME)).toBe(null);
    });
});

describe('modifiersOf', () => {
    const held = (key: Key) => modifiersOf(layoutWith(key), 0, 0, 0).held;

    it('tells the ones of a modifier, of a letter that is one when held, and of several at once', () => {
        expect(held({ tap: { code: 'KC_LEFT_SHIFT' } })).toEqual(['shift']);
        expect(held({ tap: { code: 'KC_A' }, hold: { code: 'KC_LEFT_GUI' } })).toEqual(['gui']);
        expect(held({ hold: { code: 'MEH_T' } })).toEqual(['ctrl', 'shift', 'alt']);
        expect(held({ tap: { code: 'KC_LSFT', modifiers: { ...OFF, gui: true } } })).toEqual(['shift', 'gui']);
    });

    it('tells none for the rest', () => {
        expect(held({ tap: { code: 'KC_C', modifiers: { ...OFF, shift: true } } })).toEqual([]);
        expect(held({})).toEqual([]);
    });

    it('tells when they need the key to be held', () => {
        const whenHeld = (key: Key) => modifiersOf(layoutWith(key), 0, 0, 0).whenHeld;
        expect(whenHeld({ tap: { code: 'KC_A' }, hold: { code: 'KC_LSFT' } })).toBe(true);
        expect(whenHeld({ hold: { code: 'KC_LSFT' } })).toBe(false);
        expect(whenHeld({ tap: { code: 'KC_LSFT' } })).toBe(false);
    });

    it('tells the one-shot ones, which are also for the next key', () => {
        const oneShot = (modifier?: string) => modifiersOf(layoutWith({ tap: { code: 'OSM', ...(modifier && { modifier }) } }), 0, 0, 0);
        expect(oneShot('MOD_LCTL | MOD_LSFT')).toEqual({ held: ['ctrl', 'shift'], whenHeld: false, oneShot: true });
        expect(oneShot('MOD_RALT').held).toEqual(['alt']);
        expect(oneShot().held).toEqual([]);
        expect(modifiersOf(layoutWith({ tap: { code: 'KC_LSFT' } }), 0, 0, 0).oneShot).toBe(false);
    });
});
