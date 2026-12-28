import { describe, expect, it } from 'vitest';
import { describeOverlay, describeShortcut, describeStatus, INITIAL_STATUS, isVoyager, type KeyboardStatus, type LayoutStatus } from '../src/core/status.js';
import { realLayout } from './helpers.js';

const connected: KeyboardStatus = {
    ...INITIAL_STATUS,
    device: 'connected',
    deviceName: 'ZSA Technology Labs Voyager',
    devicePath: '/dev/hidraw4',
    protocol: 5,
    firmware: 'aOa9o/nlzDl9',
    oryxFirmware: true,
};

const levels = (status: KeyboardStatus) => Object.fromEntries(describeStatus(status).map(r => [r.title, r.level]));

describe('describeStatus', () => {
    it('reports a healthy keyboard', () => {
        expect(levels(connected)).toEqual({ Keyboard: 'ok', 'Oryx protocol': 'ok', Firmware: 'ok' });
    });

    it('explains how to fix missing permissions', () => {
        const rows = describeStatus({ ...INITIAL_STATUS, device: 'permission-denied', devicePath: '/dev/hidraw4' });
        expect(rows.find(r => r.title === 'Permissions')).toMatchObject({ level: 'error', value: expect.stringContaining('50-zsa.rules') });
    });

    it('explains that only the Voyager is supported', () => {
        const rows = describeStatus({ ...INITIAL_STATUS, device: 'unsupported', deviceName: 'ZSA Moonlander Mark I' });
        expect(rows).toEqual([{ title: 'Keyboard', value: expect.stringContaining('only the ZSA Voyager'), level: 'error' }]);
    });

    it('explains what to do with firmware that does not talk to apps', () => {
        const rows = describeStatus({ ...INITIAL_STATUS, device: 'no-oryx', deviceName: 'ZSA Technology Labs Voyager' });
        expect(rows).toEqual([
            { title: 'Keyboard', value: 'ZSA Technology Labs Voyager', level: 'ok' },
            { title: 'Firmware', value: expect.stringContaining('Oryx'), level: 'error' },
        ]);
    });

    it('warns while the keyboard is missing', () => {
        expect(levels({ ...INITIAL_STATUS, device: 'searching' })).toEqual({ Keyboard: 'warning' });
    });

    it.each([4, 5, 6])('accepts version %i of the protocol', protocol => {
        expect(levels({ ...connected, protocol })['Oryx protocol']).toBe('ok');
    });

    it('flags untested protocols and firmware not built by Oryx', () => {
        expect(levels({ ...connected, protocol: 9 })['Oryx protocol']).toBe('warning');
        expect(levels({ ...connected, firmware: 'my-qmk', oryxFirmware: false }).Firmware).toBe('error');
    });

    it('shows pending steps while the keyboard answers', () => {
        expect(levels({ ...connected, protocol: null, firmware: null })).toMatchObject({ 'Oryx protocol': 'pending', Firmware: 'pending' });
    });

    it('adds the last problem when there is one', () => {
        expect(describeStatus({ ...connected, lastError: 'boom' }).at(-1)).toEqual({ title: 'Last problem', value: 'boom', level: 'warning' });
    });
});

describe('describeStatus with a layout', () => {
    const layout = realLayout();
    const loaded: LayoutStatus = { state: 'loaded', layout, source: 'oryx-api', refreshError: null, notSaved: null };
    const row = (title: string, status: LayoutStatus, keyboard = connected) => describeStatus(keyboard, status).find(r => r.title === title);

    it('names the layout, its revision, its source and the active layer', () => {
        expect(row('Layout', loaded)).toMatchObject({ value: 'Personal Settings (aOa9o/nlzDl9), from Oryx', level: 'ok' });
        expect(row('Active layer', loaded, { ...connected, layer: 1 })).toMatchObject({ value: 'Nav', level: 'ok' });
        expect(row('Active layer', loaded, { ...connected, layer: 9 })?.value).toBe('Layer 9');
        expect(row('Active layer', loaded)?.level).toBe('pending');
    });

    it('names the base layer after the active one, once it is known', () => {
        const titles = describeStatus(connected, loaded, 1).map(({ title }) => title);
        expect(titles.indexOf('Base layer')).toBe(titles.indexOf('Active layer') + 1);
        expect(describeStatus(connected, loaded, 1).find(({ title }) => title === 'Base layer')).toMatchObject({ value: 'Nav', level: 'ok' });
        expect(row('Base layer', loaded)).toBeUndefined();
    });

    it('says when the layout is out of date', () => {
        const status = row('Layout', { ...loaded, source: 'stale-cache' }, { ...connected, firmware: 'aOa9o/newRev2' });
        expect(status).toMatchObject({ value: expect.stringMatching(/out of date.*newRev2/), level: 'warning' });
    });

    it('says when it could not be downloaded again', () => {
        const status = row('Layout', { ...loaded, source: 'cache', refreshError: 'Oryx responded with HTTP 503' });
        expect(status).toMatchObject({ value: expect.stringMatching(/saved copy.*HTTP 503/), level: 'warning' });
    });

    it('says when it could not be saved', () => {
        const status = row('Layout', { ...loaded, notSaved: 'disk full' });
        expect(status).toMatchObject({ value: expect.stringContaining('disk full'), level: 'warning' });
    });

    it('explains why there is no layout, and shows nothing of it without a keyboard', () => {
        const failed: LayoutStatus = { state: 'failed', reasons: ['oryx-api: no network'] };
        expect(row('Layout', failed)).toMatchObject({ value: expect.stringContaining('no network'), level: 'error' });
        expect(row('Active layer', failed)).toBeUndefined();
        expect(describeStatus({ ...INITIAL_STATUS, device: 'searching' }, loaded)).toHaveLength(1);
    });

    it('describes the Navigator', () => {
        const navigators = [{ side: 'right', kind: 'trackpad', automouseLayer: 1 }, { side: 'left', kind: 'unknown' }] as const;
        expect(row('Navigator', { ...loaded, layout: { ...layout, navigators: [...navigators] } })?.value).toBe('Trackpad (right), auto-mouse: Nav; Navigator (left)');
        expect(row('Navigator', loaded)?.value).toBe('None');
    });
});

describe('describeOverlay', () => {
    it('says why the overlay cannot be shown', () => {
        expect(describeOverlay('ready').level).toBe('ok');
        expect(describeOverlay('no-display')).toMatchObject({ value: expect.stringContaining('XWayland'), level: 'error' });
        expect(describeOverlay('failed').level).toBe('error');
    });
});

describe('isVoyager', () => {
    it('recognises the Voyager product id only', () => {
        expect(isVoyager(0x1977)).toBe(true);
        expect(isVoyager(0x1969)).toBe(false);
        expect(isVoyager(null)).toBe(false);
    });
});

describe('describeShortcut', () => {
    const label = (accelerator: string) => `[${accelerator}]`;

    it('shows the keys in use', () => {
        expect(describeShortcut({ state: 'ready', trigger: 'Press <Alt><Super>k', stale: false }, label)).toBe('[<Alt><Super>k]');
        expect(describeShortcut({ state: 'ready', trigger: 'Press F9', stale: false }, label)).toBe('[F9]');
    });

    it('shows what the desktop says when it cannot be read', () => {
        expect(describeShortcut({ state: 'ready', trigger: 'Meta+Alt+K', stale: false }, () => '')).toBe('Meta+Alt+K');
        expect(describeShortcut({ state: 'ready', trigger: '', stale: false }, label)).toContain('no keys');
    });

    it('warns about keys changed outside the app', () => {
        expect(describeShortcut({ state: 'ready', trigger: 'Press F9', stale: true }, label)).toMatch(/^\[F9\]\. .*log out/);
    });

    it('says why there is none', () => {
        const states = ['asking', 'refused', 'unanswered', 'not-installed', 'unavailable'] as const;
        const texts = states.map(state => describeShortcut({ state }, label));
        expect(new Set(texts).size).toBe(states.length);
        expect(texts[1]).toContain('did not allow');
    });
});
