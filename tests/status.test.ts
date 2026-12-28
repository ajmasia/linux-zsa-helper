import { describe, expect, it } from 'vitest';
import { describeStatus, INITIAL_STATUS, isVoyager, type KeyboardStatus } from '../src/core/status.js';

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

describe('isVoyager', () => {
    it('recognises the Voyager product id only', () => {
        expect(isVoyager(0x1977)).toBe(true);
        expect(isVoyager(0x1969)).toBe(false);
        expect(isVoyager(null)).toBe(false);
    });
});
