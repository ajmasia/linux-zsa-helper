import { Timer, type Scheduler } from '../scheduler.js';

export interface Delays {
    /** How long a layer must stay active before the overlay shows, so that quick taps do not flash it. */
    showMs: number;
    /** How long the overlay stays after returning to the base layer. */
    hideMs: number;
}

export const DEFAULT_DELAYS: Delays = { showMs: 150, hideMs: 300 };

/** Shows the overlay while a layer other than the base one is active. */
export class LayerVisibility {
    visible = false;
    /** A change counts from the next time that the overlay shows or hides. */
    delays = DEFAULT_DELAYS;
    private readonly showTimer: Timer;
    private readonly hideTimer: Timer;

    constructor(
        scheduler: Scheduler,
        private readonly onChange: () => void,
    ) {
        this.showTimer = new Timer(scheduler);
        this.hideTimer = new Timer(scheduler);
    }

    /** Back on the base layer and about to hide: the overlay keeps what it shows until then. */
    get leaving(): boolean {
        return this.hideTimer.running;
    }

    /** The active layer may be about to become the base one: too soon to show it. */
    layerSettling(): void {
        this.showTimer.cancel();
    }

    /** Whether a layer other than the base one is active. */
    setLayerActive(active: boolean): void {
        const [stop, start] = active ? [this.hideTimer, this.showTimer] : [this.showTimer, this.hideTimer];
        stop.cancel();
        if (this.visible !== active && !start.running) {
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
    }
}
