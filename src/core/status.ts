import type { Layout, Navigator } from './layout/model.js';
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
    /** Index of the active layer; null until the keyboard says it. */
    layer: number | null;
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
    layer: null,
    lastError: null,
};

/** Where a layout came from. `stale-cache`: an older saved revision, as the flashed one could not be loaded. */
export type LayoutSource = 'cache' | 'oryx-api' | 'keymapp' | 'stale-cache';

/** What the app knows about the layout flashed on the keyboard. */
export type LayoutStatus =
    | { state: 'none' }
    | { state: 'loading'; layout: Layout | null }
    /** `refreshError`: why it could not be downloaded again; the copy at hand is still in use. `notSaved`: why it was not. */
    | { state: 'loaded'; layout: Layout; source: LayoutSource; refreshError: string | null; notSaved: string | null }
    | { state: 'failed'; reasons: string[] };

/** How the overlay is. `no-display`: there is no X11 display to show it on. */
export type OverlayStatus = 'starting' | 'ready' | 'no-display' | 'failed';

/**
 * How the shortcut that works in any app is. `refused`: the user said no, now or before.
 * `unanswered`: the question ended before the user answered it.
 * `not-installed`: the desktop only takes shortcuts of apps it knows. `unavailable`: it has none.
 */
export type ShortcutStatus =
    | { state: 'asking' | 'refused' | 'unanswered' | 'not-installed' | 'unavailable' }
    /**
     * `trigger`: the keys, as the desktop says them, or nothing if the user took them away.
     * `stale`: changed outside the app, and not known to work yet.
     */
    | { state: 'ready'; trigger: string; stale: boolean };

/** How the icon of the top bar is. `unavailable`: the desktop shows no icons of apps. */
export type TrayStatus = 'starting' | 'shown' | 'hidden' | 'unavailable';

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

/** The rows of the window, from the cable to the firmware. `base`: the layer the keyboard rests on, if it is known. */
export function describeStatus(status: KeyboardStatus, layout: LayoutStatus = { state: 'none' }, base: number | null = null): StatusRow[] {
    const rows: StatusRow[] = [];

    switch (status.device) {
        case 'connected':
            rows.push({ title: 'Keyboard', value: `${status.deviceName ?? 'ZSA keyboard'} (${status.devicePath})`, level: 'ok' });
            break;
        case 'permission-denied':
            rows.push({ title: 'Keyboard', value: status.deviceName ?? 'Found', level: 'ok' });
            rows.push({
                title: 'Permissions',
                value: `No access to ${status.devicePath ?? 'the keyboard'}. Plug the keyboard in again. If ZSA Helper is not installed as a package, add ZSA's udev rule (50-zsa.rules) first`,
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
        rows.push(describeProtocol(status.protocol), describeFirmware(status), ...describeLayout(status, layout, base));
    }
    if (status.lastError) {
        rows.push({ title: 'Last problem', value: status.lastError, level: 'warning' });
    }
    return rows;
}

export function describeOverlay(status: OverlayStatus): StatusRow {
    const title = 'Overlay';
    switch (status) {
        case 'ready':
            return { title, value: 'Ready', level: 'ok' };
        case 'starting':
            return { title, value: 'Starting', level: 'pending' };
        case 'no-display':
            return { title, value: 'It cannot be shown: it needs XWayland, which is not available', level: 'error' };
        case 'failed':
            return { title, value: 'It stopped working. Quit ZSA Helper and open it again', level: 'error' };
    }
}

/** At a glance. `problem`: it is plugged in, but it cannot be read. */
export type Connection = 'connected' | 'missing' | 'problem';

export function connectionOf({ device, firmware, oryxFirmware }: KeyboardStatus): Connection {
    if (device === 'connected') {
        return firmware !== null && !oryxFirmware ? 'problem' : 'connected';
    }
    return device === 'searching' || device === 'stopped' ? 'missing' : 'problem';
}

/** The same as the rows of the window, in a few words for the menu of the top bar. */
export function statusLines(status: KeyboardStatus, layout: LayoutStatus): string[] {
    const name = status.deviceName ?? 'ZSA keyboard';
    switch (status.device) {
        case 'stopped':
            return ['Not running'];
        case 'searching':
            return ['Looking for your ZSA keyboard…'];
        case 'permission-denied':
            return [`No permission to read the ${name}`];
        case 'unsupported':
            return [`${name} is not supported, only the Voyager is`];
        case 'no-oryx':
            return [`${name} connected`, 'This firmware is not an Oryx layout'];
        case 'connected':
            return [`${name} connected`, ...layoutLines(status, layout)];
    }
}

function layoutLines({ firmware, oryxFirmware, layer }: KeyboardStatus, status: LayoutStatus): string[] {
    if (firmware === null) {
        return ['Reading the firmware…'];
    }
    if (!oryxFirmware) {
        return ['This firmware is not an Oryx layout'];
    }
    if (status.state === 'failed') {
        return ['The layout could not be loaded'];
    }
    const layout = status.state === 'none' ? null : status.layout;
    if (!layout) {
        return ['Loading the layout…'];
    }
    const outdated = status.state === 'loaded' && status.source === 'stale-cache';
    return [
        `${layout.title}, revision ${layout.revisionId}${outdated ? ', out of date' : ''}`,
        `Active layer: ${layer === null ? 'unknown until it changes' : layerName(layout, layer)}`,
    ];
}

/** The keys alone, or nothing without a shortcut that works. `label` is as in `describeShortcut`. */
export function shortcutKeys(status: ShortcutStatus, label: (accelerator: string) => string): string {
    if (status.state !== 'ready' || !status.trigger) {
        return '';
    }
    const accelerator = /(?:<\w+>)*[^\s<>]+$/.exec(status.trigger)?.[0];
    return (accelerator && label(accelerator)) || status.trigger;
}

/** The keys come as `Press <Alt><Super>k`; `label` turns the accelerator into what the user reads. */
export function describeShortcut(status: ShortcutStatus, label: (accelerator: string) => string): string {
    switch (status.state) {
        case 'ready': {
            if (!status.trigger) {
                return 'It has no keys';
            }
            const keys = shortcutKeys(status, label);
            return status.stale ? `${keys}. If it does not work, log out and in again` : keys;
        }
        case 'asking':
            return 'Waiting for the desktop to allow it';
        case 'refused':
            return 'The desktop did not allow the shortcut';
        case 'unanswered':
            return 'The desktop asked about the shortcut and got no answer';
        case 'not-installed':
            return 'The desktop refuses the shortcut because ZSA Helper is not installed';
        case 'unavailable':
            return 'This desktop does not offer shortcuts to apps';
    }
}

function describeLayout({ firmware, layer }: KeyboardStatus, status: LayoutStatus, base: number | null): StatusRow[] {
    const title = 'Layout';
    if (status.state === 'none') {
        return [];
    }
    if (status.state === 'failed') {
        return [{ title, value: `It could not be loaded: ${status.reasons.join('; ')}`, level: 'error' }];
    }

    const { layout } = status;
    const rows: StatusRow[] = [];
    if (status.state === 'loading') {
        rows.push({ title, value: 'Loading', level: 'pending' });
    } else {
        const name = `${status.layout.title} (${status.layout.layoutId}/${status.layout.revisionId})`;
        if (status.source === 'stale-cache') {
            const flashed = firmware?.split('/')[1] ?? 'on the keyboard';
            rows.push({ title, value: `${name}, out of date: revision ${flashed} could not be downloaded`, level: 'warning' });
        } else if (status.refreshError !== null) {
            rows.push({ title, value: `${name}, from ${SOURCES[status.source]}. It could not be downloaded again: ${status.refreshError}`, level: 'warning' });
        } else if (status.notSaved !== null) {
            rows.push({ title, value: `${name}, from ${SOURCES[status.source]}. It could not be saved: ${status.notSaved}`, level: 'warning' });
        } else {
            rows.push({ title, value: `${name}, from ${SOURCES[status.source]}`, level: 'ok' });
        }
    }
    if (layout) {
        rows.push(
            layer === null
                ? { title: 'Active layer', value: 'Waiting for the keyboard', level: 'pending' }
                : { title: 'Active layer', value: layerName(layout, layer), level: 'ok' },
            ...(base === null ? [] : [{ title: 'Base layer', value: layerName(layout, base), level: 'ok' } as const]),
            { title: 'Navigator', value: describeNavigators(layout), level: 'ok' },
        );
    }
    return rows;
}

const SOURCES: Record<Exclude<LayoutSource, 'stale-cache'>, string> = {
    cache: 'the saved copy',
    'oryx-api': 'Oryx',
    keymapp: "Keymapp's copy",
};

export function layerName(layout: Layout, index: number): string {
    return layout.layers.find(layer => layer.index === index)?.title ?? `Layer ${index}`;
}

/** E.g. `Trackpad (right), auto-mouse: Mouse`, or `None`. */
function describeNavigators(layout: Layout): string {
    const describe = ({ side, kind, automouseLayer }: Navigator): string => {
        const name = kind === 'unknown' ? 'Navigator' : kind[0]!.toUpperCase() + kind.slice(1);
        return automouseLayer === undefined ? `${name} (${side})` : `${name} (${side}), auto-mouse: ${layerName(layout, automouseLayer)}`;
    };
    return layout.navigators.map(describe).join('; ') || 'None';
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
