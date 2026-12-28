/** Minimal timer API, so the logic runs on GLib in the app and on fake timers in tests. */
export interface Scheduler {
    schedule(callback: () => void, delayMs: number): unknown;
    cancel(handle: unknown): void;
}

/** One timer that is replaced, or cancelled, before it fires. */
export class Timer {
    private handle: unknown = null;

    constructor(private readonly scheduler: Scheduler) {}

    get running(): boolean {
        return this.handle !== null;
    }

    start(callback: () => void, delayMs: number): void {
        this.cancel();
        this.handle = this.scheduler.schedule(() => {
            this.handle = null;
            callback();
        }, delayMs);
    }

    cancel(): void {
        if (this.handle !== null) {
            this.scheduler.cancel(this.handle);
            this.handle = null;
        }
    }
}
