import type { Spot } from '../core/overlay/placement.js';

/** What the overlay process prints once it can show the overlay. */
export const READY_LINE = 'ready';

/** Its exit code when there is no X11 display, as in a Wayland session without XWayland. */
export const NO_DISPLAY_EXIT = 3;

/** Each line that the overlay process prints after that: where the user has dropped it. */
export interface Drop {
    spot: Spot;
    /** The screen, when it is not the one where it was. */
    connector: string | null;
}
