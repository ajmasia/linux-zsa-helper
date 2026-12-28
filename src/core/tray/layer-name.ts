import { isQuiet, type QuietLayers } from '../overlay/quiet-layers.js';
import { Timer, type Scheduler } from '../scheduler.js';
import { layerName, type KeyboardStatus, type LayoutStatus } from '../status.js';

const DELAY_MS = 150;
const MAX_LENGTH = 12;

/** The layer to name in the top bar, or null without one. `base` is named while a quiet layer is active. */
export function layerToName(keyboard: KeyboardStatus, status: LayoutStatus, base: number | null, quiet: QuietLayers): string | null {
    const layout = status.state === 'loaded' || status.state === 'loading' ? status.layout : null;
    if (keyboard.device !== 'connected' || keyboard.layer === null || !layout) {
        return null;
    }
    const layer = isQuiet(quiet, layout.layoutId, keyboard.layer) ? (base ?? keyboard.layer) : keyboard.layer;
    const name = [...layerName(layout, layer)];
    return name.length > MAX_LENGTH ? `${name.slice(0, MAX_LENGTH - 1).join('').trimEnd()}…` : name.join('');
}

/** Holds back the names of layers that last an instant, as each change moves the icons next to it. */
export class SteadyName {
    current: string | null = null;
    private next: string | null = null;
    private readonly timer: Timer;

    constructor(
        scheduler: Scheduler,
        private readonly onChange: () => void,
    ) {
        this.timer = new Timer(scheduler);
    }

    set(name: string | null): void {
        if (name === this.next) {
            return;
        }
        this.next = name;
        this.timer.cancel();
        if (name === null || this.current === null) {
            this.change(name);
        } else {
            this.timer.start(() => this.change(name), DELAY_MS);
        }
    }

    stop(): void {
        this.timer.cancel();
    }

    private change(name: string | null): void {
        if (name !== this.current) {
            this.current = name;
            this.onChange();
        }
    }
}
