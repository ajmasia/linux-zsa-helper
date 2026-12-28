import { VOYAGER_KEYS } from '../geometry/voyager.js';
import { resolveKeyLabel, type KeyLabel } from '../labels/resolve.js';
import type { Layout, NavigatorSide } from '../layout/model.js';
import { layerName } from '../status.js';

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

/** What the overlay process is told. The scene stays while it hides, so it fades out as it was. */
export interface OverlayState {
    visible: boolean;
    scene: Scene | null;
}

export function sceneFor(layout: Layout, layer: number, base: number): Scene {
    return {
        title: layerName(layout, layer),
        color: layout.layers.find(({ index }) => index === layer)?.color ?? null,
        labels: VOYAGER_KEYS.map((_position, i) => resolveKeyLabel(layout, layer, i, base)),
        navigators: layout.navigators.map(({ side, automouseLayer }) => ({ side, active: automouseLayer === layer })),
    };
}
