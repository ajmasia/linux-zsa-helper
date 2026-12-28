import { Timer, type Scheduler } from '../scheduler.js';

/** The firmware reports a released key just before turning off the layer it held. */
const SETTLE_DELAY_MS = 40;

/**
 * Finds the layer the keyboard rests on. The keyboard only reports its highest layer, not whether
 * it was turned on to stay, so the base layer is the one that is still active with no key pressed.
 */
export class BaseLayerTracker {
    /** Null until the keyboard rests on a layer. */
    base: number | null = null;
    private readonly timer: Timer;
    private layer: number | null = null;
    /** A key that ends a one-shot layer has been pressed since the layer was turned on. */
    private layerUsed = false;
    /** Only the ones held right now, to know when there are none. */
    readonly pressed = new Set<string>();
    private autoMouse: ReadonlySet<number> = new Set();
    private oneShot: ReadonlySet<number> = new Set();

    constructor(
        scheduler: Scheduler,
        private readonly onChange: () => void,
    ) {
        this.timer = new Timer(scheduler);
    }

    /** With no key pressed, the active layer is about to be the base, or about to be turned off. */
    get settling(): boolean {
        return this.timer.running;
    }

    /** Layers that a Navigator or a one-shot key turns on: they stay without being held, but are not the base. */
    setTemporaryLayers(autoMouse: ReadonlySet<number>, oneShot: ReadonlySet<number>): void {
        this.autoMouse = autoMouse;
        this.oneShot = oneShot;
        // It may have been taken as the base before knowing the layout.
        if (this.base !== null && (autoMouse.has(this.base) || oneShot.has(this.base))) {
            this.base = null;
        }
        this.settle();
    }

    /** Without a layer, the keyboard is starting to report again and old key presses may be lost. */
    setLayer(layer: number | null): void {
        if (layer === this.layer) {
            return;
        }
        this.layer = layer;
        this.layerUsed = false;
        if (layer === null) {
            this.pressed.clear();
        }
        this.settle();
    }

    keyDown(id: string, endsOneShot: boolean): void {
        this.pressed.add(id);
        this.layerUsed ||= endsOneShot;
        this.settle();
    }

    keyUp(id: string): void {
        this.pressed.delete(id);
        this.settle();
    }

    /**
     * For when releases may have been lost: otherwise those keys would count as held for ever. The
     * key of the layer may still be held, so only what the keyboard reports next can change the base.
     */
    forgetKeys(): void {
        this.pressed.clear();
    }

    /** Another keyboard, or the same one after losing its power, starts from scratch. */
    reset(): void {
        this.layer = null;
        this.base = null;
        this.pressed.clear();
        this.timer.cancel();
    }

    private settle(): void {
        this.timer.cancel();
        const { layer } = this;
        if (layer === null || layer === this.base || this.pressed.size > 0 || this.autoMouse.has(layer)) {
            return;
        }
        if (this.oneShot.has(layer) && !this.layerUsed) {
            return;
        }
        this.timer.start(() => {
            this.base = layer;
            this.onChange();
        }, SETTLE_DELAY_MS);
    }
}
