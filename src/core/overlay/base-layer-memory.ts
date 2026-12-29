import type { Layout } from '../layout/model.js';
import { LAYER_ON_PAIRING_PROTOCOL } from '../oryx/commands.js';
import type { KeyboardStatus, LayoutStatus } from '../status.js';

/** With its name, because another revision of the layout may have it in another place. */
export interface RememberedLayer {
    index: number;
    title: string;
}

/** The layers the keyboard rested on last, by the id of their Oryx layout. */
export type RememberedLayers = Readonly<Record<string, RememberedLayer>>;

export interface RememberedLayersStore {
    read(): RememberedLayers;
    write(layers: RememberedLayers): void;
}

/**
 * Remembers the layer the keyboard rests on, by layout, and turns it on again when the keyboard returns:
 * without power, the keyboard forgets it and starts on its first layer.
 */
export class BaseLayerMemory {
    /** It remembers the layer anyway. */
    enabled = true;
    /** The keyboard has already been brought back to its layer, or did not need it. */
    private returned = false;
    /** Layers it rested on before its layout was known. */
    private early = new Set<number>();
    /** The layer asked for, until the keyboard goes to it, or the user to another one. */
    private asked: number | null = null;
    /** The computer woke up, and the last layer that is known may no longer be the active one. */
    private outdated = false;

    constructor(
        private readonly store: RememberedLayersStore,
        /** Called with the layer to turn on. */
        private readonly onReturn: (layer: number) => void,
    ) {}

    /** `resting`: the layer the keyboard was seen resting on, or null until it does. */
    update(keyboard: KeyboardStatus, status: LayoutStatus, resting: number | null): void {
        if (keyboard.device !== 'connected') {
            this.forgetConnection();
            return;
        }
        const { protocol, layer: active } = keyboard;
        if (protocol === null || protocol < LAYER_ON_PAIRING_PROTOCOL || active === null || this.outdated) {
            return;
        }
        const layout = flashedLayout(keyboard, status);
        const first = layout?.layers[0]?.index;
        if (!layout || first === undefined) {
            // Just after suspending, it may be the one from before.
            if (resting !== null && resting === active) {
                this.early.add(resting);
            }
            return;
        }
        const temporary = temporaryLayers(layout);
        // The keyboard does not tell about keys pressed since before connecting, so one may be holding a layer.
        const chosen = resting === active && !temporary.has(active) ? resting : null;
        if (active === this.asked || (chosen !== null && chosen !== first)) {
            this.asked = null;
        }
        const layer = this.returned ? null : this.layerToBringBack(layout, first, active, chosen, temporary);
        if (layer !== null) {
            this.asked = layer;
            // It may fail at once and call this again: nothing here is up to date after it.
            this.onReturn(layer);
        } else if (this.asked === null && chosen !== null) {
            // While asked, it rests on its first layer, which is not what the user chose.
            this.remember(layout, chosen);
        }
    }

    /** After suspending, the keyboard may have lost its power, even when its connection goes on. */
    resumed(): void {
        this.forgetConnection();
        this.outdated = true;
    }

    /** The keyboard says its layer, which comes in the next update. */
    layerTold(): void {
        this.outdated = false;
    }

    private forgetConnection(): void {
        this.returned = false;
        this.early.clear();
        this.asked = null;
        this.outdated = false;
    }

    private layerToBringBack(layout: Layout, first: number, active: number, chosen: number | null, temporary: ReadonlySet<number>): number | null {
        // Moved to a layer to stay, it is in use. Otherwise that layer ends, and then it is on its first one.
        const used = [...this.early].some(layer => layer !== first && !temporary.has(layer));
        if (used || (chosen !== null && chosen !== first)) {
            this.returned = true;
            return null;
        }
        if (active !== first) {
            return null;
        }
        this.returned = true;
        const remembered = this.store.read();
        if (!this.enabled || !Object.hasOwn(remembered, layout.layoutId)) {
            return null;
        }
        const layer = findLayer(layout, remembered[layout.layoutId]!);
        return layer === null || layer === first || temporary.has(layer) ? null : layer;
    }

    private remember({ layoutId, layers }: Layout, index: number): void {
        const title = layers.find(layer => layer.index === index)?.title;
        if (title === undefined) {
            return;
        }
        const remembered = this.store.read();
        const last = Object.hasOwn(remembered, layoutId) ? remembered[layoutId] : undefined;
        if (last?.index !== index || last.title !== title) {
            this.store.write({ ...remembered, [layoutId]: { index, title } });
        }
    }
}

/**
 * Without its layout, or with another revision, there is no telling which layer is which. The layout of
 * the last keyboard stays until this one says which it runs.
 */
function flashedLayout({ firmware }: KeyboardStatus, status: LayoutStatus): Layout | null {
    const layout = status.state === 'loaded' || status.state === 'loading' ? status.layout : null;
    return layout && firmware === `${layout.layoutId}/${layout.revisionId}` ? layout : null;
}

/** Null if there is no telling which one it is now: it is better not to turn on a wrong layer. */
function findLayer({ layers }: Layout, { index, title }: RememberedLayer): number | null {
    const named = layers.filter(layer => layer.title === title);
    return named.find(layer => layer.index === index)?.index ?? (named.length === 1 ? named[0]!.index : null);
}

/** What keys do to turn a layer on to stay. `TT` does after some taps. */
const STAYING: ReadonlySet<string> = new Set(['TG', 'TO', 'TT', 'DF', 'PDF']);

/** Layers that keys, or a Navigator, only turn on for a while. */
function temporaryLayers({ layers, navigators }: Layout): Set<number> {
    const actions = layers.flatMap(({ keys }) => keys.flatMap(({ tap, hold, doubleTap, tapHold }) => [tap, hold, doubleTap, tapHold]));
    const targets = (staying: boolean) => actions.flatMap(action => (action && STAYING.has(action.code) === staying ? (action.layer ?? []) : []));
    const stay = new Set(targets(true));
    return new Set([...navigators.flatMap(({ automouseLayer }) => automouseLayer ?? []), ...targets(false).filter(layer => !stay.has(layer))]);
}
