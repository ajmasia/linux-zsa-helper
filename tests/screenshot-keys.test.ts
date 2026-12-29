import { describe, expect, it } from 'vitest';
import type { Action, Key, Layout } from '../src/core/layout/model.js';
import { heldModifiers, pressesShortcut, shortcutSet } from '../src/core/layout/screenshot-keys.js';

const OFF = { ctrl: false, shift: false, alt: false, altGr: false, gui: false };
const GNOME = shortcutSet(['Print', '<Shift>Print', '<Alt>Print', '<Shift><Super>c']);

const layoutWith = (...layers: Key[]): Layout => ({
    layoutId: 'test1',
    revisionId: 'rev1',
    title: 'Test',
    layers: layers.map((key, index) => ({ index, title: '', keys: [key] })),
    navigators: [],
});
const presses = (key: Key, held: Parameters<typeof pressesShortcut>[4] = [], shortcuts = GNOME) => pressesShortcut(layoutWith(key), 0, 0, 0, held, shortcuts);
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

describe('pressesShortcut', () => {
    it('finds the key, tapped or held, with its modifiers', () => {
        expect(presses({ tap: print })).toBe(true);
        expect(presses({ tap: { code: 'KC_A' }, hold: print })).toBe(true);
        expect(presses({ tap: { ...print, modifiers: { ...OFF, shift: true } } })).toBe(true);
        expect(presses({ tap: { code: 'KC_C', modifiers: { ...OFF, shift: true, gui: true } } })).toBe(true);
    });

    it('leaves the other keys alone', () => {
        expect(presses({ tap: { code: 'KC_C' } })).toBe(false);
        expect(presses({ tap: { ...print, modifiers: { ...OFF, ctrl: true } } })).toBe(false);
        expect(presses({ tap: { ...print, modifiers: { ...OFF, altGr: true } } })).toBe(false);
        expect(presses({ doubleTap: print })).toBe(false);
        expect(presses({})).toBe(false);
        expect(presses({ tap: { code: 'constructor' } })).toBe(false);
        expect(presses({ tap: print }, [], new Set())).toBe(false);
    });

    it('counts the modifiers of the other keys that are down', () => {
        expect(presses({ tap: { code: 'KC_C' } }, ['gui', 'shift'])).toBe(true);
        expect(presses({ tap: { code: 'KC_C' } }, ['gui'])).toBe(false);
        expect(presses({ tap: print }, ['ctrl'])).toBe(false);
    });

    it('looks under a transparent key', () => {
        expect(pressesShortcut(layoutWith({ tap: print }, {}), 1, 0, 0, [], GNOME)).toBe(true);
        expect(pressesShortcut(layoutWith({ tap: print }, { tap: { code: 'KC_NO' } }), 1, 0, 0, [], GNOME)).toBe(false);
    });
});

describe('heldModifiers', () => {
    const held = (key: Key) => heldModifiers(layoutWith(key), 0, 0, 0);

    it('tells the ones of a modifier, of a letter that is one when held, and of several at once', () => {
        expect(held({ tap: { code: 'KC_LEFT_SHIFT' } })).toEqual(['shift']);
        expect(held({ tap: { code: 'KC_A' }, hold: { code: 'KC_LEFT_GUI' } })).toEqual(['gui']);
        expect(held({ hold: { code: 'MEH_T' } })).toEqual(['ctrl', 'shift', 'alt']);
        expect(held({ tap: { code: 'KC_LSFT', modifiers: { ...OFF, gui: true } } })).toEqual(['shift', 'gui']);
    });

    it('tells none for the rest', () => {
        expect(held({ tap: { code: 'KC_C', modifiers: { ...OFF, shift: true } } })).toEqual([]);
        expect(held({ tap: { code: 'KC_RIGHT_ALT' } })).toEqual([]);
        expect(held({})).toEqual([]);
    });
});
