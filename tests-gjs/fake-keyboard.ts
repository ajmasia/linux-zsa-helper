import Gio from 'gi://Gio';
import { PermissionDeniedError, type DeviceEnvironment, type HidConnection } from '../src/device/transport.js';
import type { RawHidDevice } from '../src/device/discovery.js';

export const VOYAGER: RawHidDevice = { path: '/dev/hidraw4', name: 'ZSA Technology Labs Voyager', productId: 0x1977, rawHid: true };

export function report(...bytes: number[]): Uint8Array {
    const buffer = new Uint8Array(32);
    buffer.set(bytes);
    return buffer;
}

const cancelledError = () => new Gio.IOErrorEnum({ code: Gio.IOErrorEnum.CANCELLED, message: 'Operation was cancelled' });

/** A keyboard connection whose reports are pushed by the test. */
export class FakeConnection implements HidConnection {
    written: Uint8Array[] = [];
    closed = false;
    /** Makes writing fail, like a USB bus that is not back yet. */
    failWrites = false;
    /** A report was written before the one before was: the stream of a real keyboard refuses it. */
    overlapped = false;
    private writing = false;
    private queue: Uint8Array[] = [];
    private pending: { resolve: (data: Uint8Array) => void; reject: (e: unknown) => void } | null = null;

    /** Whether every report was read. */
    get idle(): boolean {
        return this.queue.length === 0 && this.pending !== null;
    }

    push(data: Uint8Array): void {
        if (this.pending) {
            this.pending.resolve(data);
            this.pending = null;
        } else {
            this.queue.push(data);
        }
    }

    /** Makes the pending read fail, like an unplugged device. */
    unplug(): void {
        this.pending?.reject(new Error('No such device'));
        this.pending = null;
    }

    read(_size: number, cancellable: Gio.Cancellable | null): Promise<Uint8Array> {
        const queued = this.queue.shift();
        if (queued) {
            return Promise.resolve(queued);
        }
        return new Promise((resolve, reject) => {
            this.pending = { resolve, reject };
            cancellable?.connect(() => reject(cancelledError()));
        });
    }

    async write(data: Uint8Array): Promise<number> {
        if (this.failWrites) {
            throw new Error('Broken pipe');
        }
        this.overlapped ||= this.writing;
        this.writing = true;
        await new Promise(resolve => setTimeout(resolve, 1));
        this.writing = false;
        this.written.push(data);
        return data.length;
    }

    close(): void {
        this.closed = true;
    }
}

export class FakeEnvironment implements DeviceEnvironment {
    device: RawHidDevice | null = VOYAGER;
    denyPermission = false;
    /** Makes the first writes of this many new connections fail. */
    brokenConnections = 0;
    /** When set, open() waits for this promise before returning. */
    openGate: Promise<void> | null = null;
    connections: FakeConnection[] = [];
    hotplug: (() => void) | null = null;
    resume: (() => void) | null = null;

    get last(): FakeConnection {
        return this.connections[this.connections.length - 1]!;
    }

    async find(): Promise<RawHidDevice | null> {
        return this.device;
    }

    async open(path: string): Promise<HidConnection> {
        if (this.openGate) {
            await this.openGate;
        }
        if (this.denyPermission) {
            throw new PermissionDeniedError(path);
        }
        const connection = new FakeConnection();
        connection.failWrites = this.brokenConnections-- > 0;
        this.connections.push(connection);
        return connection;
    }

    watchHotplug(onAdded: () => void): () => void {
        this.hotplug = onAdded;
        return () => (this.hotplug = null);
    }

    watchResume(onResume: () => void): () => void {
        this.resume = onResume;
        return () => (this.resume = null);
    }
}
