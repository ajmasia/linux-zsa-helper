import { matrixToOryxIndex } from '../geometry/voyager.js';
import { waitsForNextKey } from '../labels/resolve.js';
import type { Layout } from '../layout/model.js';
import type { Scheduler } from '../scheduler.js';
import type { KeyboardStatus, LayoutStatus } from '../status.js';
import { BaseLayerTracker } from './base-layer.js';
import { sceneFor, type OverlayState } from './scene.js';
import { LayerVisibility } from './visibility.js';

/** A key of the keyboard going down or up, by its place in the matrix. */
export interface KeyEvent {
    row: number;
    col: number;
    down: boolean;
}

interface ActiveLayer {
    layout: Layout;
    layer: number;
    base: number;
}

/** What the overlay shows and when, from what the keyboard reports. */
export class OverlayModel {
    private readonly baseLayer: BaseLayerTracker;
    private readonly visibility: LayerVisibility;
    private layout: Layout | null = null;
    private layer: number | null = null;
    private shown: ActiveLayer | null = null;
    private visible = false;

    constructor(
        scheduler: Scheduler,
        private readonly onChange: (state: OverlayState) => void,
    ) {
        this.baseLayer = new BaseLayerTracker(scheduler, () => this.update());
        this.visibility = new LayerVisibility(scheduler, () => this.refresh());
    }

    setStatus(keyboard: KeyboardStatus, layout: LayoutStatus): void {
        const connected = keyboard.device === 'connected';
        const current = connected && (layout.state === 'loaded' || layout.state === 'loading') ? layout.layout : null;
        if (current !== this.layout) {
            this.layout = current;
            this.baseLayer.setTemporaryLayers(autoMouseLayers(current), oneShotLayers(current));
        }
        this.layer = connected ? keyboard.layer : null;
        if (connected) {
            this.baseLayer.setLayer(this.layer);
        } else {
            this.baseLayer.reset();
        }
        this.update();
    }

    /** Key presses only tell when the keyboard rests: they are not kept. */
    handleKey({ row, col, down }: KeyEvent): void {
        const id = `${row},${col}`;
        if (down) {
            this.baseLayer.keyDown(id, this.endsOneShot(row, col));
        } else {
            this.baseLayer.keyUp(id);
        }
        this.update();
    }

    stop(): void {
        this.baseLayer.reset();
        this.visibility.stop();
    }

    private endsOneShot(row: number, col: number): boolean {
        const index = matrixToOryxIndex(row, col);
        const active = this.activeLayer();
        if (!active) {
            // What the key does is not known yet.
            return false;
        }
        return index === undefined || !waitsForNextKey(active.layout, active.layer, index, active.base);
    }

    private activeLayer(): ActiveLayer | null {
        const first = this.layout?.layers[0];
        if (!this.layout || !first) {
            return null;
        }
        const base = this.baseLayer.base ?? first.index;
        return { layout: this.layout, layer: this.layer ?? base, base };
    }

    private update(): void {
        const active = this.activeLayer();
        if (!active || active.layer === active.base) {
            this.visibility.setLayerActive(false);
        } else if (this.baseLayer.settling) {
            this.visibility.layerSettling();
        } else {
            this.visibility.setLayerActive(true);
        }
        this.refresh();
    }

    private refresh(): void {
        const { visible, leaving } = this.visibility;
        const active = this.activeLayer();
        const { shown } = this;
        const changed = active !== null && (active.layout !== shown?.layout || active.layer !== shown.layer || active.base !== shown.base);
        // While hidden or about to hide it keeps the last layer, so the base one never flashes.
        const redraw = visible && !leaving && changed;
        if (!redraw && visible === this.visible) {
            return;
        }
        if (redraw) {
            this.shown = active;
        }
        this.visible = visible;
        this.onChange({ visible, scene: this.shown && sceneFor(this.shown.layout, this.shown.layer, this.shown.base) });
    }
}

function autoMouseLayers(layout: Layout | null): Set<number> {
    return new Set((layout?.navigators ?? []).flatMap(({ automouseLayer }) => automouseLayer ?? []));
}

function oneShotLayers(layout: Layout | null): Set<number> {
    const actions = (layout?.layers ?? []).flatMap(({ keys }) => keys.flatMap(({ tap, hold, doubleTap, tapHold }) => [tap, hold, doubleTap, tapHold]));
    return new Set(actions.flatMap(action => (action?.code === 'OSL' && action.layer !== undefined ? action.layer : [])));
}
