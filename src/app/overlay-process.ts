import GLib from 'gi://GLib';
import { Emitter } from '../core/emitter.js';
import type { OverlayMessage } from '../core/overlay/scene.js';
import type { OverlayStatus } from '../core/status.js';
import { errorMessage } from '../lib/errors.js';
import Gio from '../lib/gio.js';
import { NO_DISPLAY_EXIT, READY_LINE, type Drop } from '../overlay/protocol.js';

const SCRIPT = GLib.build_filenamev([GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), '..', 'overlay', 'main.js']);

/** It should never fail: enough to get over a one-off problem, and not to try for ever. */
const MAX_RESTARTS = 3;

export interface OverlayTimings {
    restartDelayMs: number;
    /** A process that ran this long was well: how it ends is a new problem. */
    healthyMs: number;
}

const DEFAULT_TIMINGS: OverlayTimings = { restartDelayMs: 1000, healthyMs: 60_000 };

/** Runs the process that draws the overlay, and tells it what to show. */
export class OverlayProcess extends Emitter<{ status: OverlayStatus; drop: Drop }> {
    private current: OverlayStatus = 'starting';
    private process: Gio.Subprocess | null = null;
    private state: OverlayMessage | null = null;
    /** Whether `state` still has to be written. */
    private pending = false;
    private writing = false;
    private restarts = 0;
    private timer = 0;

    constructor(
        private readonly command: readonly string[] = ['gjs', '-m', SCRIPT],
        private readonly timings = DEFAULT_TIMINGS,
    ) {
        super();
    }

    get status(): OverlayStatus {
        return this.current;
    }

    start(): void {
        const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE });
        launcher.setenv('GDK_BACKEND', 'x11', true);
        // The overlay is small and seldom changes: it needs no graphics card.
        launcher.setenv('GSK_RENDERER', 'cairo', true);
        this.setStatus('starting');
        try {
            this.process = launcher.spawnv([...this.command]);
        } catch (e) {
            console.warn(`[zsa-helper] the overlay could not start: ${errorMessage(e)}`);
            this.setStatus('failed');
            return;
        }
        void this.follow(this.process);
    }

    /** Only the last state matters: one that could not be written yet is replaced. */
    show(state: OverlayMessage): void {
        this.state = state;
        this.pending = true;
        void this.write();
    }

    /** The process would also end by itself, without its input, if the app crashed. */
    stop(): void {
        if (this.timer) {
            GLib.Source.remove(this.timer);
            this.timer = 0;
        }
        const { process } = this;
        this.process = null;
        process?.force_exit();
    }

    private async follow(process: Gio.Subprocess): Promise<void> {
        const output = new Gio.DataInputStream({ baseStream: process.get_stdout_pipe()! });
        let readyAt = Infinity;
        const [line] = await output.read_line_async(GLib.PRIORITY_DEFAULT, null);
        if (process === this.process && line && new TextDecoder().decode(line) === READY_LINE) {
            readyAt = GLib.get_monotonic_time();
            this.setStatus('ready');
            this.pending = this.state !== null;
            void this.write();
            await this.followDrops(process, output);
        }

        await process.wait_async(null);
        if (process !== this.process) {
            return;
        }
        this.process = null;
        if (GLib.get_monotonic_time() - readyAt >= this.timings.healthyMs * 1000) {
            this.restarts = 0;
        }
        if (process.get_if_exited() && process.get_exit_status() === NO_DISPLAY_EXIT) {
            this.setStatus('no-display');
        } else if (this.restarts < MAX_RESTARTS) {
            this.restarts++;
            this.setStatus('starting');
            this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this.timings.restartDelayMs, () => {
                this.timer = 0;
                this.start();
                return GLib.SOURCE_REMOVE;
            });
        } else {
            this.setStatus('failed');
        }
    }

    private async followDrops(process: Gio.Subprocess, output: Gio.DataInputStream): Promise<void> {
        for (;;) {
            const [line] = await output.read_line_async(GLib.PRIORITY_DEFAULT, null);
            if (!line || process !== this.process) {
                return;
            }
            const text = new TextDecoder().decode(line);
            let drop: Drop;
            try {
                drop = JSON.parse(text) as Drop;
            } catch {
                // Something else that a library printed.
                console.warn(`[zsa-helper] the overlay said: ${text}`);
                continue;
            }
            this.emit('drop', drop);
        }
    }

    private async write(): Promise<void> {
        const { process } = this;
        if (this.writing || !process || this.current !== 'ready') {
            return;
        }
        this.writing = true;
        try {
            while (this.pending && process === this.process) {
                this.pending = false;
                let bytes = new TextEncoder().encode(`${JSON.stringify(this.state)}\n`);
                while (bytes.length > 0) {
                    const written = await process.get_stdin_pipe()!.write_bytes_async(new GLib.Bytes(bytes), GLib.PRIORITY_DEFAULT, null);
                    bytes = bytes.slice(written);
                }
            }
        } catch {
            // It ended: `follow()` starts another, which gets the last state.
        } finally {
            this.writing = false;
        }
        if (this.pending && process !== this.process) {
            void this.write();
        }
    }

    private setStatus(status: OverlayStatus): void {
        if (status !== this.current) {
            this.current = status;
            this.emit('status', status);
        }
    }
}
