export const POSITIONS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
export type Position = (typeof POSITIONS)[number];

/** Where the user wants the overlay. */
export interface Place {
    position: Position;
    /** On the screen in use when it appears. */
    inUse: boolean;
    /** The connector of the screen, such as `DP-1`, also for when the one in use is not known; null for the main one. */
    connector: string | null;
}

export const DEFAULT_PLACE: Place = { position: 'bottom-center', inUse: true, connector: null };

interface Size {
    width: number;
    height: number;
}

export interface Rect extends Size {
    x: number;
    y: number;
}

/** Distance to the edges of the screen, in logical pixels. */
const MARGIN = 48;

/** The free area of the screen whose corner is at a point: the nearest one, as a panel may be at its edge. */
export function areaAt(areas: readonly Rect[], x: number, y: number): Rect | null {
    const distance = (area: Rect) => Math.hypot(area.x - x, area.y - y);
    return areas.reduce<Rect | null>((best, area) => (best && distance(best) <= distance(area) ? best : area), null);
}

/** The place of the overlay in the free area of a screen, smaller if it does not fit. */
export function placeOverlay(area: Rect, size: Size, position: Position): Rect {
    const fit = Math.min(1, (area.width - MARGIN) / size.width, (area.height - MARGIN) / size.height);
    const width = Math.round(size.width * fit);
    const height = Math.round(size.height * fit);
    const free = { x: area.width - width, y: area.height - height };
    const [vertical, horizontal] = position.split('-');
    const x = horizontal === 'center' ? free.x / 2 : horizontal === 'left' ? Math.min(MARGIN, free.x) : Math.max(0, free.x - MARGIN);
    const y = vertical === 'top' ? Math.min(MARGIN, free.y) : Math.max(0, free.y - MARGIN);
    return { x: area.x + x, y: area.y + y, width, height };
}
