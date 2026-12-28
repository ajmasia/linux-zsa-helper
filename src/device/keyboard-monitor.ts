import { Emitter } from '../core/emitter.js';
import type { KeyEvent } from '../core/overlay/model.js';
import { LAYER_ON_PAIRING_PROTOCOL } from '../core/oryx/commands.js';
import { INITIAL_STATUS, isVoyager, type KeyboardStatus } from '../core/status.js';
import { VoyagerDevice, type DeviceState, type VoyagerDeviceOptions } from './voyager-device.js';

/** Follows the keyboard and keeps its status up to date, for the window to show. */
export class KeyboardMonitor extends Emitter<{ status: KeyboardStatus; press: KeyEvent; resume: null; 'pair-again': null }> {
    private readonly device: VoyagerDevice;
    private current = INITIAL_STATUS;

    constructor(options: VoyagerDeviceOptions = {}) {
        super(options.onListenerError);
        this.device = new VoyagerDevice(options);
        this.device.on('state', state => this.onState(state));
        this.device.on('protocol', protocol => this.update({ protocol }));
        this.device.on('firmware', ({ raw, layoutId }) => this.update({ firmware: raw, oryxFirmware: layoutId !== null }));
        this.device.on('layer', layer => this.update({ layer }));
        this.device.on('keydown', place => this.onPress({ ...place, down: true }));
        this.device.on('keyup', place => this.onPress({ ...place, down: false }));
        this.device.on('resume', () => this.emit('resume', null));
        this.device.on('pair-again', () => {
            this.emit('pair-again', null);
            if ((this.current.protocol ?? 0) >= LAYER_ON_PAIRING_PROTOCOL) {
                // It says its layer again, which is another one if it lost its power.
                this.update({ layer: null });
            }
        });
        this.device.on('warning', lastError => {
            console.warn(`[zsa-helper] ${lastError}`);
            this.update({ lastError });
        });
    }

    get status(): KeyboardStatus {
        return this.current;
    }

    start(): void {
        this.device.start();
    }

    stop(): void {
        this.device.stop();
    }

    moveToLayer(layer: number): void {
        this.device.moveToLayer(layer);
    }

    private onPress(event: KeyEvent): void {
        if (this.current.device === 'connected') {
            this.emit('press', event);
        }
    }

    private onState(state: DeviceState): void {
        // A connection that works leaves earlier problems behind.
        const lastError = state.status === 'connected' ? null : this.current.lastError;
        this.current = { ...INITIAL_STATUS, lastError };
        if (state.status === 'connected' || state.status === 'error') {
            const voyager = state.status === 'connected' ? 'connected' : state.reason === 'no-oryx' ? 'no-oryx' : 'permission-denied';
            this.update({
                device: isVoyager(state.productId) ? voyager : 'unsupported',
                deviceName: state.name,
                devicePath: state.path,
            });
        } else {
            this.update({ device: state.status });
        }
    }

    private update(change: Partial<KeyboardStatus>): void {
        // Another ZSA keyboard answers too, but nothing of it is used.
        if (this.current.device === 'unsupported') {
            return;
        }
        this.current = { ...this.current, ...change };
        this.emit('status', this.current);
    }
}
