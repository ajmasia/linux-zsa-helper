import type { Navigator, NavigatorSide } from '../layout/model.js';
import { VOYAGER_HEIGHT, VOYAGER_WIDTH } from './voyager.js';

/** A box in key units, like the key coordinates in `voyager.ts`. */
export interface UnitRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/*
 * Where the Navigator sits, in key units, for a module on the right half, measured on Oryx's
 * render: it is about as big as a key, one key gap away from the inner column (x = 10), and
 * centred on the line between that column's second and third keys. The left half is the mirror
 * image.
 */
const SIZE = 1;
/** Extra space between the module and the inner column, on top of the usual key gap. */
const INNER_GAP = 0;
/** Vertical centre of the module: just above the gap between the inner column's keys at y 1.5 and 2.5. */
const CENTER_Y = 2.425;
/** x of the inner edge of the right half's main keys. */
const RIGHT_INNER_EDGE = 10;

/** Box of a Navigator module in key units; trackpads and trackballs look the same. */
export function navigatorRect(side: NavigatorSide): UnitRect {
    const right: UnitRect = { x: RIGHT_INNER_EDGE - INNER_GAP - SIZE, y: CENTER_Y - SIZE / 2, width: SIZE, height: SIZE };
    return side === 'right' ? right : { ...right, x: VOYAGER_WIDTH - right.x - SIZE };
}

/** Board size in key units, grown only if a module sticks out of the keys' bounding box. */
export function boardSize(navigators: readonly Navigator[]): { width: number; height: number } {
    let width = VOYAGER_WIDTH;
    let height = VOYAGER_HEIGHT;
    for (const { side } of navigators) {
        const rect = navigatorRect(side);
        width = Math.max(width, rect.x + rect.width);
        height = Math.max(height, rect.y + rect.height);
    }
    return { width, height };
}
