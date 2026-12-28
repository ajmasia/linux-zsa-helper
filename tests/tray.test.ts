import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scheduler } from '../src/core/scheduler.js';
import { connectionOf, INITIAL_STATUS, shortcutKeys, statusLines, type KeyboardStatus, type LayoutStatus } from '../src/core/status.js';
import { layerToName, SteadyName } from '../src/core/tray/layer-name.js';
import { trayMenu, type MenuItem, type MenuState } from '../src/core/tray/menu.js';
import { realLayout } from './helpers.js';

const scheduler: Scheduler = {
    schedule: (callback, delayMs) => setTimeout(callback, delayMs),
    cancel: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
const layout = realLayout();
const loaded: LayoutStatus = { state: 'loaded', layout, source: 'cache', refreshError: null, notSaved: null };
const connected: KeyboardStatus = { ...INITIAL_STATUS, device: 'connected', deviceName: 'ZSA Voyager', firmware: 'aOa9o/nlzDl9', oryxFirmware: true, layer: 0 };
const named = (title: string): LayoutStatus => ({ ...loaded, layout: { ...layout, layers: [{ ...layout.layers[0]!, title }, ...layout.layers.slice(1)] } });

describe('layerToName', () => {
    it('names the active layer', () => {
        expect(layerToName({ ...connected, layer: 1 }, loaded, 0, {})).toBe(layout.layers[1]!.title);
    });

    it('names the base layer while a quiet one is active', () => {
        const quiet = { [layout.layoutId]: [1] };
        expect(layerToName({ ...connected, layer: 1 }, loaded, 0, quiet)).toBe(layout.layers[0]!.title);
        expect(layerToName({ ...connected, layer: 1 }, loaded, null, quiet)).toBe(layout.layers[1]!.title);
    });

    it('has no name without a keyboard, a layer or a layout', () => {
        expect(layerToName({ ...connected, device: 'searching' }, loaded, 0, {})).toBeNull();
        expect(layerToName({ ...connected, layer: null }, loaded, 0, {})).toBeNull();
        expect(layerToName(connected, { state: 'failed', reasons: [] }, 0, {})).toBeNull();
    });

    it('cuts long names, by characters', () => {
        expect(layerToName(connected, named('Twelve chars'), 0, {})).toBe('Twelve chars');
        expect(layerToName(connected, named('Navigation and symbols'), 0, {})).toBe('Navigation…');
        expect(layerToName(connected, named('🎹'.repeat(13)), 0, {})).toBe(`${'🎹'.repeat(11)}…`);
    });
});

describe('SteadyName', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    const setup = () => {
        const seen: (string | null)[] = [];
        const name = new SteadyName(scheduler, () => seen.push(name.current));
        return { name, seen };
    };

    it('shows the first name, and its end, at once', () => {
        const { name, seen } = setup();
        name.set('Base');
        name.set(null);
        expect(seen).toEqual(['Base', null]);
    });

    it('does not show a layer that lasts an instant', () => {
        const { name, seen } = setup();
        name.set('Base');
        name.set('Nav');
        vi.advanceTimersByTime(149);
        name.set('Base');
        vi.advanceTimersByTime(1000);
        expect(seen).toEqual(['Base']);
    });

    it('shows a layer that lasts, counting from when it changed', () => {
        const { name, seen } = setup();
        name.set('Base');
        name.set('Nav');
        vi.advanceTimersByTime(100);
        // Told again, as when something else changes on it.
        name.set('Nav');
        vi.advanceTimersByTime(50);
        expect(seen).toEqual(['Base', 'Nav']);
    });
});

describe('statusLines', () => {
    it('tells the keyboard, its layout and the active layer', () => {
        expect(statusLines({ ...connected, layer: 1 }, loaded)).toEqual([
            'ZSA Voyager connected',
            `${layout.title}, revision nlzDl9`,
            `Active layer: ${layout.layers[1]!.title}`,
        ]);
    });

    it('tells what is wrong', () => {
        const lines = (change: Partial<KeyboardStatus>, status: LayoutStatus = { state: 'none' }) => statusLines({ ...connected, ...change }, status);
        expect(lines({ device: 'searching' })).toEqual(['Looking for your ZSA keyboard…']);
        expect(lines({ device: 'permission-denied' })).toEqual(['No permission to read the ZSA Voyager']);
        expect(lines({ device: 'unsupported', deviceName: 'ZSA Moonlander' })).toEqual(['ZSA Moonlander is not supported, only the Voyager is']);
        expect(lines({ firmware: null })[1]).toBe('Reading the firmware…');
        expect(lines({ oryxFirmware: false })[1]).toBe('This firmware is not an Oryx layout');
        expect(lines({})[1]).toBe('Loading the layout…');
        expect(lines({}, { state: 'failed', reasons: ['no network'] })[1]).toBe('The layout could not be loaded');
        expect(lines({}, { state: 'loaded', layout, source: 'stale-cache', refreshError: null, notSaved: null })[1]).toMatch(/out of date$/);
    });
});

describe('shortcutKeys', () => {
    const label = (accelerator: string) => (accelerator === '<Alt><Super>k' ? 'Alt+Super+K' : '');

    it('has the keys only while they work', () => {
        expect(shortcutKeys({ state: 'ready', trigger: 'Press <Alt><Super>k', stale: false }, label)).toBe('Alt+Super+K');
        expect(shortcutKeys({ state: 'ready', trigger: '', stale: false }, label)).toBe('');
        expect(shortcutKeys({ state: 'refused' }, label)).toBe('');
    });
});

describe('trayMenu', () => {
    const state: MenuState = { lines: ['A', 'B'], connection: 'connected', pinned: true, shortcut: 'Alt+Super+K', showOnHold: false, canRefresh: true };
    const find = (items: MenuItem[], wanted: string) => items.find(({ id }) => id === wanted)!;

    it('has the content and the order of the panel of macOS', () => {
        expect(trayMenu(state).filter(({ hidden }) => !hidden).map(({ label }) => label)).toEqual([
            'A', 'B', null,
            'Pin overlay (Alt+Super+K)', 'Show while a layer is active', null,
            'Preferences…', 'Refresh Layout', null,
            'Quit ZSA Helper',
        ]);
    });

    it('tells what is on, and what can be chosen', () => {
        const menu = trayMenu({ ...state, shortcut: '', canRefresh: false });
        expect(find(menu, 'pin')).toMatchObject({ label: 'Pin overlay', on: true });
        expect(find(menu, 'show-on-hold').on).toBe(false);
        expect(find(menu, 'refresh').enabled).toBe(false);
        expect(find(menu, 'line-0').enabled).toBe(false);
    });

    it('keeps the same items whatever there is to tell', () => {
        const ids = (lines: string[]) => trayMenu({ ...state, lines }).map(({ id }) => id);
        expect(ids(['A'])).toEqual(ids(['A', 'B', 'C']));
        for (const [status, now] of [[connected, loaded], [INITIAL_STATUS, { state: 'none' }]] as const) {
            const lines = statusLines(status, now);
            expect(trayMenu({ ...state, lines }).filter(({ id, hidden }) => id.startsWith('line') && !hidden)).toHaveLength(lines.length);
        }
    });

    it('has a dot in the first line, which tells how the keyboard is', () => {
        const of = (device: KeyboardStatus['device']) => connectionOf({ ...INITIAL_STATUS, device });
        expect([of('connected'), of('searching'), of('stopped')]).toEqual(['connected', 'missing', 'missing']);
        expect([of('permission-denied'), of('no-oryx'), of('unsupported')]).toEqual(['problem', 'problem', 'problem']);
        expect(connectionOf({ ...connected, firmware: null, oryxFirmware: false })).toBe('connected');
        expect(connectionOf({ ...connected, firmware: 'default', oryxFirmware: false })).toBe('problem');
        expect(trayMenu({ ...state, connection: 'problem' }).flatMap(({ id, dot }) => (dot ? [[id, dot]] : []))).toEqual([['line-0', 'problem']]);
    });

    it('gives every item an id of its own', () => {
        const ids = trayMenu(state).map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
    });
});
