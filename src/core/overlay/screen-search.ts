import { Timer, type Scheduler } from '../scheduler.js';

/** It usually takes less than 30 ms. */
const TIMEOUT_MS = 200;

/** Waits for the desktop to tell the screen in use, but not for ever: then, nobody knows which one it is. */
export class ScreenSearch {
    private readonly timer: Timer;
    private onFound: ((connector: string | null) => void) | null = null;

    constructor(
        scheduler: Scheduler,
        /** Starts and stops asking the desktop. */
        private readonly ask: (asking: boolean) => void,
    ) {
        this.timer = new Timer(scheduler);
    }

    get searching(): boolean {
        return this.onFound !== null;
    }

    /** Tells the connector of the screen, or null if it cannot be known. */
    start(onFound: (connector: string | null) => void): void {
        this.cancel();
        this.onFound = onFound;
        this.timer.start(() => this.answer(null), TIMEOUT_MS);
        this.ask(true);
    }

    answer(connector: string | null): void {
        const { onFound } = this;
        if (onFound) {
            this.cancel();
            onFound(connector);
        }
    }

    cancel(): void {
        if (this.onFound) {
            this.onFound = null;
            this.timer.cancel();
            this.ask(false);
        }
    }
}
