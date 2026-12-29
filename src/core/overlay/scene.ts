import { VOYAGER_KEYS } from '../geometry/voyager.js';
import { resolveKeyLabel, type KeyLabel, type LockKind } from '../labels/resolve.js';
import type { Layout, NavigatorSide } from '../layout/model.js';
import { layerName } from '../status.js';
import type { Place } from './placement.js';

/** Everything the overlay draws, ready to be sent to its process. */
export interface Scene {
    title: string;
    /** Colour of the layer in Oryx, e.g. `#ffffff`. */
    color: string | null;
    /** In the order of `VOYAGER_KEYS`. */
    labels: KeyLabel[];
    /** `active`: its auto-mouse layer is on. */
    navigators: { side: NavigatorSide; active: boolean }[];
}

/** Which locks of the desktop are on. */
export type LockState = Readonly<Record<LockKind, boolean>>;

export const NO_LOCKS: LockState = { caps: false, num: false };

/** How the user wants the overlay to look. */
export interface Look {
    opacity: number;
    /** 1 is the size of the design. */
    scale: number;
    /** Without the panel behind the keys. */
    keysOnly: boolean;
}

export const DEFAULT_LOOK: Look = { opacity: 0.92, scale: 1, keysOnly: false };

/** Each line that the overlay process reads. */
export type OverlayMessage = OverlayState & {
    look: Look;
    place: Place;
    /** The user moves it with the mouse: it takes the clicks. */
    draggable: boolean;
};

/** What the overlay process is told. The scene stays while it hides, so it fades out as it was. */
export interface OverlayState {
    visible: boolean;
    /** Hidden with no fading, to be out of a screenshot. */
    atOnce: boolean;
    scene: Scene | null;
    /** The keys to light up, as places in `labels`. */
    pressed: number[];
    locks: LockState;
}

export function sceneFor(layout: Layout, layer: number, base: number): Scene {
    return {
        title: layerName(layout, layer),
        color: layout.layers.find(({ index }) => index === layer)?.color ?? null,
        labels: VOYAGER_KEYS.map((_position, i) => resolveKeyLabel(layout, layer, i, base)),
        navigators: layout.navigators.map(({ side, automouseLayer }) => ({ side, active: automouseLayer === layer })),
    };
}
