import { matrixToOryxIndex } from '../geometry/voyager.js';
import { waitsForNextKey } from '../labels/resolve.js';
import type { Layout } from '../layout/model.js';
import { Timer, type Scheduler } from '../scheduler.js';
import type { KeyboardStatus, LayoutStatus } from '../status.js';
import { BaseLayerTracker } from './base-layer.js';
import { NO_LOCKS, sceneFor, type LockState, type OverlayState, type Scene } from './scene.js';
import { isQuiet, type QuietLayers } from './quiet-layers.js';
import { DEFAULT_DELAYS, LayerVisibility, type Delays } from './visibility.js';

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

/** When a layer shows the overlay on its own. Pinned, it shows them all. */
export interface Rules {
    showOnHold: boolean;
    delays: Delays;
    quietLayers: QuietLayers;
}

export const DEFAULT_RULES: Rules = { showOnHold: true, delays: DEFAULT_DELAYS, quietLayers: {} };

/** How long the overlay shows to see a change of its look. */
const PREVIEW_MS = 1500;

/** What the overlay shows and when, from what the keyboard reports. */
export class OverlayModel {
    private readonly baseLayer: BaseLayerTracker;
    private readonly visibility: LayerVisibility;
    private layout: Layout | null = null;
    private layer: number | null = null;
    private shown: ActiveLayer | null = null;
    private scene: Scene | null = null;
    private visible = false;
    /** Pinned by the user: it shows every layer, the base one included. */
    private pinnedByUser = false;
    private readonly previewTimer: Timer;
    private previewHeld = false;
    private rules = DEFAULT_RULES;
    private screenLocked = false;
    private lightKeys = true;
    private locks = NO_LOCKS;
    /** The lights told last, to tell only what changes. */
    private lights = '';

    constructor(
        scheduler: Scheduler,
        private readonly onChange: (state: OverlayState) => void,
        /** The keyboard has come to rest on another layer. */
        onBase: () => void = () => {},
    ) {
        this.previewTimer = new Timer(scheduler);
        this.baseLayer = new BaseLayerTracker(scheduler, () => {
            this.update();
            onBase();
        });
        this.visibility = new LayerVisibility(scheduler, () => this.refresh());
    }

    get pinned(): boolean {
        return this.pinnedByUser;
    }

    /** The layer the keyboard rests on, or null without a layout. */
    get base(): number | null {
        return this.activeLayer()?.base ?? null;
    }

    /** The same, but null until the keyboard has rested on a layer. */
    get detectedBase(): number | null {
        return this.layout && this.baseLayer.base;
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

    setRules(rules: Rules): void {
        this.rules = rules;
        this.visibility.delays = rules.delays;
        this.update();
    }

    togglePin(): void {
        this.pinnedByUser = !this.pinnedByUser;
        this.refresh();
    }

    /** Shows the overlay for a moment, whatever the active layer is. */
    preview(): void {
        this.previewTimer.start(() => this.refresh(), PREVIEW_MS);
        this.refresh();
    }

    /** Shows the overlay, whatever the active layer is, until told otherwise. */
    holdPreview(held: boolean): void {
        this.previewHeld = held;
        this.refresh();
    }

    /** The password that unlocks the screen must not light up keys, which other X11 apps can see. */
    setScreenLocked(locked: boolean): void {
        this.screenLocked = locked;
        this.refresh();
    }

    /** Whether pressed keys light up. */
    setLightKeys(lightKeys: boolean): void {
        this.lightKeys = lightKeys;
        this.refresh();
    }

    setLocks(locks: LockState): void {
        this.locks = locks;
        this.refresh();
    }

    /** Only the keys held right now are known: they tell when the keyboard rests, and light up. */
    handleKey({ row, col, down }: KeyEvent): void {
        const id = `${row},${col}`;
        if (down) {
            this.baseLayer.keyDown(id, this.endsOneShot(row, col));
        } else {
            this.baseLayer.keyUp(id);
        }
        this.update();
    }

    /** After suspending, as the keys let go meanwhile would stay lit. */
    forgetKeys(): void {
        this.baseLayer.forgetKeys();
        this.update();
    }

    stop(): void {
        this.baseLayer.reset();
        this.visibility.stop();
        this.previewTimer.cancel();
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

    /** The places of the keys held right now, in the order of `VOYAGER_KEYS`. */
    private pressedKeys(): number[] {
        return [...this.baseLayer.pressed].flatMap(id => {
            const [row, col] = id.split(',').map(Number);
            return matrixToOryxIndex(row!, col!) ?? [];
        });
    }

    private update(): void {
        const active = this.activeLayer();
        if (!active || active.layer === active.base || !this.showsOnHold(active)) {
            this.visibility.setLayerActive(false);
        } else if (this.baseLayer.settling) {
            this.visibility.layerSettling();
        } else {
            this.visibility.setLayerActive(true);
        }
        this.refresh();
    }

    private showsOnHold({ layout, layer }: ActiveLayer): boolean {
        return this.rules.showOnHold && !isQuiet(this.rules.quietLayers, layout.layoutId, layer);
    }

    private refresh(): void {
        const active = this.activeLayer();
        const pinned = (this.pinnedByUser || this.previewHeld || this.previewTimer.running) && active !== null;
        const visible = !this.screenLocked && (pinned || this.visibility.visible);
        const leaving = !pinned && this.visibility.leaving;
        const { shown } = this;
        const changed = active !== null && (active.layout !== shown?.layout || active.layer !== shown.layer || active.base !== shown.base);
        // While hidden or about to hide it keeps the last layer, so the base one never flashes.
        const redraw = visible && !leaving && changed;
        if (redraw) {
            this.shown = active;
            this.scene = sceneFor(active.layout, active.layer, active.base);
        }
        // While hidden there is nothing to light up, and nothing to tell.
        const pressed = visible && this.lightKeys ? this.pressedKeys() : [];
        const lights = visible ? JSON.stringify([pressed, this.locks]) : '';
        if (!redraw && visible === this.visible && lights === this.lights) {
            return;
        }
        this.visible = visible;
        this.lights = lights;
        this.onChange({ visible, scene: this.scene, pressed, locks: this.locks });
    }
}

function autoMouseLayers(layout: Layout | null): Set<number> {
    return new Set((layout?.navigators ?? []).flatMap(({ automouseLayer }) => automouseLayer ?? []));
}

function oneShotLayers(layout: Layout | null): Set<number> {
    const actions = (layout?.layers ?? []).flatMap(({ keys }) => keys.flatMap(({ tap, hold, doubleTap, tapHold }) => [tap, hold, doubleTap, tapHold]));
    return new Set(actions.flatMap(action => (action?.code === 'OSL' && action.layer !== undefined ? action.layer : [])));
}
