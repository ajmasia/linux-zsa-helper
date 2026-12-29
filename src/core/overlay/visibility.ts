import { Timer, type Scheduler } from '../scheduler.js';

export interface Delays {
    /** How long a layer must stay active before the overlay shows, so that quick taps do not flash it. */
    showMs: number;
    /** How long the overlay stays after returning to the base layer. */
    hideMs: number;
}

export const DEFAULT_DELAYS: Delays = { showMs: 150, hideMs: 300 };

/** The desktop does not tell when a screenshot is over. Time for a tool that has to start first, and to choose the area. */
export const SCREENSHOT_MS = 3000;

/** Shows the overlay while a layer other than the base one is active. */
export class LayerVisibility {
    visible = false;
    /** A change counts from the next time that the overlay shows or hides. */
    delays = DEFAULT_DELAYS;
    private readonly showTimer: Timer;
    private readonly hideTimer: Timer;
    private readonly screenshotTimer: Timer;
    /** Hidden for a screenshot: the active layer does not show again until it changes. */
    private dismissed = false;
    private readonly peekTimer: Timer;

    constructor(
        scheduler: Scheduler,
        private readonly onChange: () => void,
    ) {
        this.showTimer = new Timer(scheduler);
        this.hideTimer = new Timer(scheduler);
        this.screenshotTimer = new Timer(scheduler);
        this.peekTimer = new Timer(scheduler);
    }

    /** Back on the base layer and about to hide: the overlay keeps what it shows until then. */
    get leaving(): boolean {
        return this.hideTimer.running;
    }

    /** A pinned overlay does not show meanwhile. */
    get takingScreenshot(): boolean {
        return this.screenshotTimer.running;
    }

    /** Shown for a moment, whatever the active layer is. */
    get peeking(): boolean {
        return this.peekTimer.running;
    }

    /** Counted again from now if it was already. It calls `onChange` when it is over, not now. */
    peek(durationMs: number): void {
        this.peekTimer.start(this.onChange, durationMs);
    }

    stopPeeking(): void {
        this.peekTimer.cancel();
    }

    /** Counted again from now if there was another. It calls `onChange` when it is over, not now. */
    hideForScreenshot(durationMs = SCREENSHOT_MS): void {
        this.showTimer.cancel();
        this.hideTimer.cancel();
        this.peekTimer.cancel();
        this.visible = false;
        this.dismissed = true;
        this.screenshotTimer.start(this.onChange, durationMs);
    }

    /** The screenshot is over before its time. */
    endScreenshot(): void {
        if (this.screenshotTimer.running) {
            this.screenshotTimer.cancel();
            this.onChange();
        }
    }

    layerChanged(): void {
        this.dismissed = false;
    }

    /** The active layer may be about to become the base one: too soon to show it. */
    layerSettling(): void {
        this.showTimer.cancel();
    }

    /** Whether a layer other than the base one is active. */
    setLayerActive(active: boolean): void {
        const [stop, start] = active ? [this.hideTimer, this.showTimer] : [this.showTimer, this.hideTimer];
        stop.cancel();
        if (this.visible !== active && !start.running && !(active && this.dismissed)) {
            start.start(
                () => {
                    this.visible = active;
                    this.onChange();
                },
                active ? this.delays.showMs : this.delays.hideMs,
            );
        }
    }

    stop(): void {
        this.showTimer.cancel();
        this.hideTimer.cancel();
        this.screenshotTimer.cancel();
        this.peekTimer.cancel();
    }
}
