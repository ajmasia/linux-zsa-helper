import { matrixToOryxIndex } from '../geometry/voyager.js';
import { isLayerKey, isMouseButton, waitsForNextKey } from '../labels/resolve.js';
import type { Layout } from '../layout/model.js';
import { modifiersOf, shortcutUse, type HeldModifiers, type Modifier } from '../layout/screenshot-keys.js';
import { Timer, type Scheduler } from '../scheduler.js';
import type { KeyboardStatus, LayoutStatus } from '../status.js';
import { BaseLayerTracker } from './base-layer.js';
import { NO_LOCKS, sceneFor, type LockState, type OverlayState, type Scene } from './scene.js';
import { isQuiet, type QuietLayers } from './quiet-layers.js';
import { DEFAULT_DELAYS, LayerVisibility, type Delays } from './visibility.js';

/** The keyboard does what a key has for being held after 200 ms, unless Oryx says otherwise. A tap is mostly over by now. */
export const HELD_MS = 150;

/** A key of the keyboard going down or up, by its place in the matrix. */
export interface KeyEvent {
    row: number;
    col: number;
    down: boolean;
}

interface ActiveLayer {
    layout: Layout;
    layer: number;
    /** On which the overlay hides. */
    base: number;
    /** The one that the keyboard uses for transparent keys, whatever is chosen. */
    resting: number;
}

/** When a layer shows the overlay on its own. Pinned, it shows them all. */
export interface Rules {
    showOnHold: boolean;
    delays: Delays;
    quietLayers: QuietLayers;
    /** The layers chosen as the base ones, by the id of their Oryx layout. Without one, it is where the keyboard rests. */
    baseLayers: Readonly<Record<string, number>>;
    /** The keys that show for a moment a layer that does not on its own, by the id of their Oryx layout, as places in `VOYAGER_KEYS`. */
    peekKeys: Readonly<Record<string, number>>;
    peekMs: number;
}

export const DEFAULT_RULES: Rules = { showOnHold: true, delays: DEFAULT_DELAYS, quietLayers: {}, baseLayers: {}, peekKeys: {}, peekMs: 3000 };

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
    private previewed = false;
    private rules = DEFAULT_RULES;
    private screenLocked = false;
    private lightKeys = true;
    private locks = NO_LOCKS;
    /** The lights told last, to tell only what changes. */
    private lights = '';
    /** The layer shown for a moment, until it changes. */
    private peeked: number | null = null;
    private screenshots: ReadonlySet<string> = new Set();
    /** What each key held right now does as a modifier, on the layer where it was pressed. */
    private readonly modifiers = new Map<string, HeldModifiers & { since: number }>();
    /** The last key that went down. */
    private lastKey = '';
    /** Tapped, they go with the next key. */
    private oneShotModifiers: readonly Modifier[] = [];
    /** The key that takes a screenshot if it is held a bit more. */
    private undecidedKey: string | null = null;
    private readonly undecidedTimer: Timer;
    /** The next state is for a screenshot, also when the overlay was already fading out. */
    private atOnce = false;

    constructor(
        scheduler: Scheduler,
        private readonly onChange: (state: OverlayState) => void,
        /** The keyboard has come to rest on another layer. */
        onBase: () => void = () => {},
    ) {
        this.baseLayer = new BaseLayerTracker(scheduler, () => {
            this.update();
            onBase();
        });
        this.visibility = new LayerVisibility(scheduler, () => this.refresh());
        this.undecidedTimer = new Timer(scheduler);
    }

    get pinned(): boolean {
        return this.pinnedByUser;
    }

    /** The base layer: the chosen one, or the one the keyboard rests on. Null without a layout. */
    get base(): number | null {
        return this.activeLayer()?.base ?? null;
    }

    /** The same, but null until it is known: chosen, or the keyboard has rested on a layer. */
    get knownBase(): number | null {
        return this.layout && (this.chosenBase(this.layout) ?? this.baseLayer.base);
    }

    /** The layer the keyboard was last seen resting on, whatever is chosen. Null until it does. */
    get resting(): number | null {
        return this.baseLayer.base;
    }

    setStatus(keyboard: KeyboardStatus, layout: LayoutStatus): void {
        const connected = keyboard.device === 'connected';
        const current = connected && (layout.state === 'loaded' || layout.state === 'loading') ? layout.layout : null;
        if (current !== this.layout) {
            this.layout = current;
            this.baseLayer.setTemporaryLayers(autoMouseLayers(current), oneShotLayers(current));
        }
        const layer = connected ? keyboard.layer : null;
        if (layer !== this.layer) {
            this.layer = layer;
            this.visibility.layerChanged();
        }
        if (connected) {
            this.baseLayer.setLayer(this.layer);
        } else {
            this.baseLayer.reset();
            this.forgetModifiers();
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
        // Otherwise unpinning would not hide it.
        this.visibility.stopPeeking();
        this.refresh();
    }

    /** Shows the overlay, whatever the active layer is, until told otherwise. */
    setPreview(previewed: boolean): void {
        this.previewed = previewed;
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

    /** The shortcuts that hide the overlay when the keyboard presses them, as `shortcutSet()` gives them. */
    setScreenshotShortcuts(shortcuts: ReadonlySet<string>): void {
        this.screenshots = shortcuts;
    }

    /** Only the keys held right now are known: they tell when the keyboard rests, and light up. */
    handleKey({ row, col, down }: KeyEvent): void {
        const id = `${row},${col}`;
        if (down) {
            if (!this.lookForScreenshot(id, row, col)) {
                this.peek(row, col);
            }
            this.baseLayer.keyDown(id, this.endsOneShot(row, col));
        } else {
            this.baseLayer.keyUp(id);
            this.letGoModifiers(id);
            if (id === this.undecidedKey) {
                this.undecidedTimer.cancel();
            }
        }
        this.update();
    }

    /** After suspending, as the keys let go meanwhile would stay lit. */
    forgetKeys(): void {
        this.baseLayer.forgetKeys();
        this.forgetModifiers();
        this.update();
    }

    stop(): void {
        this.baseLayer.reset();
        this.visibility.stop();
        this.undecidedTimer.cancel();
    }

    /** Whether a key clicks, on the active layer. */
    clicks({ row, col }: KeyEvent): boolean {
        const index = matrixToOryxIndex(row, col);
        const active = this.activeLayer();
        return active !== null && index !== undefined && isMouseButton(active.layout, active.layer, index, active.resting);
    }

    private peek(row: number, col: number): void {
        const active = this.activeLayer();
        if (!active || this.layer === null) {
            return;
        }
        const { peekKeys, peekMs, quietLayers, showOnHold } = this.rules;
        const { layoutId } = active.layout;
        // One that is turned on to stay becomes the base one.
        if (!isQuiet(quietLayers, layoutId, active.layer) && (showOnHold || active.layer === active.base)) {
            return;
        }
        const index = matrixToOryxIndex(row, col);
        if (index !== undefined && Object.hasOwn(peekKeys, layoutId) && peekKeys[layoutId] === index) {
            this.peeked = active.layer;
            this.visibility.peek(peekMs);
        }
    }

    /** Before anything else: the desktop may be about to take it. Whether the key is one for it as soon as it goes down. */
    private lookForScreenshot(id: string, row: number, col: number): boolean {
        const index = matrixToOryxIndex(row, col);
        const active = this.activeLayer();
        if (!active || index === undefined) {
            return false;
        }
        const { layout, layer, resting } = active;
        const useWith = (modifiers: readonly Modifier[]) => shortcutUse(layout, layer, index, resting, modifiers, this.screenshots);
        // A letter pressed just before may still end up as a modifier, if it stays down.
        const use = useWith(this.heldModifiers(HELD_MS)) ?? (useWith(this.heldModifiers(0)) && 'hold');
        if (use === 'press') {
            this.hideForScreenshot();
        } else if (use === 'hold') {
            this.undecidedKey = id;
            this.undecidedTimer.start(() => this.hideForScreenshot(), HELD_MS);
        }
        this.modifiers.set(id, { ...modifiersOf(layout, layer, index, resting), since: Date.now() });
        this.lastKey = id;
        if (this.endsOneShot(row, col) && !isLayerKey(layout, layer, index, resting)) {
            this.oneShotModifiers = [];
        }
        return use === 'press';
    }

    /** `heldMs`: how long a key that does something else when tapped has to be down. */
    private heldModifiers(heldMs: number): Modifier[] {
        const now = Date.now();
        const held = [...this.modifiers.values()].filter(({ whenHeld, since }) => !whenHeld || now - since >= heldMs);
        return [...held.flatMap(modifiers => modifiers.held), ...this.oneShotModifiers];
    }

    /** One-shot modifiers stay for the next key when they are tapped. */
    private letGoModifiers(id: string): void {
        const modifiers = this.modifiers.get(id);
        this.modifiers.delete(id);
        if (modifiers?.oneShot && id === this.lastKey && Date.now() - modifiers.since < HELD_MS) {
            this.oneShotModifiers = [...this.oneShotModifiers, ...modifiers.held];
        }
    }

    /** `durationMs`: how long a pinned overlay stays hidden, if `endScreenshot()` does not come before. */
    hideForScreenshot(durationMs?: number): void {
        this.visibility.hideForScreenshot(durationMs);
        this.atOnce = true;
        this.refresh();
    }

    endScreenshot(): void {
        this.visibility.endScreenshot();
    }

    private forgetModifiers(): void {
        this.modifiers.clear();
        this.oneShotModifiers = [];
        this.undecidedTimer.cancel();
    }

    private endsOneShot(row: number, col: number): boolean {
        const index = matrixToOryxIndex(row, col);
        const active = this.activeLayer();
        if (!active) {
            // What the key does is not known yet.
            return false;
        }
        return index === undefined || !waitsForNextKey(active.layout, active.layer, index, active.resting);
    }

    private activeLayer(): ActiveLayer | null {
        const first = this.layout?.layers[0];
        if (!this.layout || !first) {
            return null;
        }
        const resting = this.baseLayer.base ?? first.index;
        const base = this.chosenBase(this.layout) ?? resting;
        return { layout: this.layout, layer: this.layer ?? resting, base, resting };
    }

    /** Another revision of the layout may not have that layer. */
    private chosenBase({ layoutId, layers }: Layout): number | null {
        const { baseLayers } = this.rules;
        return Object.hasOwn(baseLayers, layoutId) && layers.some(({ index }) => index === baseLayers[layoutId]) ? baseLayers[layoutId]! : null;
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
        if (this.visibility.peeking && (this.layer === null || active?.layer !== this.peeked)) {
            this.visibility.stopPeeking();
        }
        // Without a layer told, the one it rests on is a guess.
        if (!active || this.layer === null || active.layer === active.base || !this.showsOnHold(active)) {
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
        const asked = (this.pinnedByUser || this.previewed) && !this.visibility.takingScreenshot;
        const pinned = active !== null && (asked || this.visibility.peeking);
        const visible = !this.screenLocked && (pinned || this.visibility.visible);
        const atOnce = this.atOnce && !visible;
        this.atOnce = false;
        const leaving = !pinned && this.visibility.leaving;
        const { shown } = this;
        const changed = active !== null && (active.layout !== shown?.layout || active.layer !== shown.layer || active.resting !== shown.resting);
        // While hidden or about to hide it keeps the last layer, so the base one never flashes.
        const redraw = visible && !leaving && changed;
        if (redraw) {
            this.shown = active;
            this.scene = sceneFor(active.layout, active.layer, active.resting);
        }
        // While hidden there is nothing to light up, and nothing to tell.
        const pressed = visible && this.lightKeys ? this.pressedKeys() : [];
        const lights = visible ? JSON.stringify([pressed, this.locks]) : '';
        if (!redraw && !atOnce && visible === this.visible && lights === this.lights) {
            return;
        }
        this.visible = visible;
        this.lights = lights;
        this.onChange({ visible, atOnce, scene: this.scene, pressed, locks: this.locks });
    }
}

function autoMouseLayers(layout: Layout | null): Set<number> {
    return new Set((layout?.navigators ?? []).flatMap(({ automouseLayer }) => automouseLayer ?? []));
}

function oneShotLayers(layout: Layout | null): Set<number> {
    const actions = (layout?.layers ?? []).flatMap(({ keys }) => keys.flatMap(({ tap, hold, doubleTap, tapHold }) => [tap, hold, doubleTap, tapHold]));
    return new Set(actions.flatMap(action => (action?.code === 'OSL' && action.layer !== undefined ? action.layer : [])));
}
