import { SUPPORTED_PROTOCOL_VERSIONS } from './oryx/commands.js';

/** What the app knows about the keyboard, for the window to show. */
export interface KeyboardStatus {
    device: 'stopped' | 'searching' | 'connected' | 'permission-denied' | 'no-oryx' | 'unsupported';
    deviceName: string | null;
    devicePath: string | null;
    protocol: number | null;
    /** Raw firmware id, e.g. `aOa9o/nlzDl9`; null until the keyboard answers. */
    firmware: string | null;
    /** Whether the firmware id is an Oryx layout/revision pair. */
    oryxFirmware: boolean;
    /** Last unexpected problem, for troubleshooting. */
    lastError: string | null;
}

export const INITIAL_STATUS: KeyboardStatus = {
    device: 'stopped',
    deviceName: null,
    devicePath: null,
    protocol: null,
    firmware: null,
    oryxFirmware: false,
    lastError: null,
};

export type StatusLevel = 'ok' | 'warning' | 'error' | 'pending';

export interface StatusRow {
    title: string;
    value: string;
    level: StatusLevel;
}

/** USB product id of the ZSA Voyager; other ZSA keyboards use the same vendor id. */
export const VOYAGER_PRODUCT_ID = 0x1977;

export function isVoyager(productId: number | null): boolean {
    return productId === VOYAGER_PRODUCT_ID;
}

/** The rows of the window, from the cable to the firmware. */
export function describeStatus(status: KeyboardStatus): StatusRow[] {
    const rows: StatusRow[] = [];

    switch (status.device) {
        case 'connected':
            rows.push({ title: 'Keyboard', value: `${status.deviceName ?? 'ZSA keyboard'} (${status.devicePath})`, level: 'ok' });
            break;
        case 'permission-denied':
            rows.push({ title: 'Keyboard', value: status.deviceName ?? 'Found', level: 'ok' });
            rows.push({
                title: 'Permissions',
                value: `No access to ${status.devicePath ?? 'the keyboard'}. Install ZSA's udev rule (50-zsa.rules) and plug the keyboard in again`,
                level: 'error',
            });
            break;
        case 'no-oryx':
            rows.push({ title: 'Keyboard', value: status.deviceName ?? 'Found', level: 'ok' });
            rows.push({ title: 'Firmware', value: 'It does not talk to apps. Flash a layout built with Oryx', level: 'error' });
            break;
        case 'unsupported':
            rows.push({ title: 'Keyboard', value: `${status.deviceName ?? 'This keyboard'} is not supported; only the ZSA Voyager is`, level: 'error' });
            break;
        case 'searching':
            rows.push({ title: 'Keyboard', value: 'Not connected; waiting for it', level: 'warning' });
            break;
        case 'stopped':
            rows.push({ title: 'Keyboard', value: 'Not running', level: 'pending' });
            break;
    }

    if (status.device === 'connected') {
        rows.push(describeProtocol(status.protocol), describeFirmware(status));
    }
    if (status.lastError) {
        rows.push({ title: 'Last problem', value: status.lastError, level: 'warning' });
    }
    return rows;
}

function describeProtocol(protocol: number | null): StatusRow {
    const title = 'Oryx protocol';
    if (protocol === null) {
        return { title, value: 'Waiting for the keyboard', level: 'pending' };
    }
    if (SUPPORTED_PROTOCOL_VERSIONS.includes(protocol)) {
        return { title, value: `Version ${protocol}`, level: 'ok' };
    }
    return { title, value: `Version ${protocol} has not been tested; it may not work`, level: 'warning' };
}

function describeFirmware({ firmware, oryxFirmware }: KeyboardStatus): StatusRow {
    const title = 'Firmware';
    if (firmware === null) {
        return { title, value: 'Waiting for the keyboard', level: 'pending' };
    }
    return oryxFirmware
        ? { title, value: firmware, level: 'ok' }
        : { title, value: `"${firmware}" is not an Oryx layout`, level: 'error' };
}
