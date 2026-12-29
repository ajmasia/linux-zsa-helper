export const POSITIONS = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
/** `custom`: where the user dragged it. */
export type Position = (typeof POSITIONS)[number] | 'custom';

/** Parts of the free space of a screen, from its top left corner. They keep the overlay in the same relative place when the screen or its size change. */
export interface Spot {
    x: number;
    y: number;
}

/** Where the user wants the overlay. */
export interface Place {
    position: Position;
    /** Only for a custom position. */
    spot: Spot;
    /** On the screen in use when it appears. */
    inUse: boolean;
    /** The connector of the screen, such as `DP-1`, also for when the one in use is not known; null for the main one. */
    connector: string | null;
}

export const DEFAULT_PLACE: Place = { position: 'bottom-center', spot: { x: 0.5, y: 1 }, inUse: true, connector: null };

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
export function placeOverlay(area: Rect, size: Size, position: Position, spot: Spot = DEFAULT_PLACE.spot): Rect {
    const fit = Math.min(1, (area.width - MARGIN) / size.width, (area.height - MARGIN) / size.height);
    const width = Math.round(size.width * fit);
    const height = Math.round(size.height * fit);
    const free = { x: area.width - width, y: area.height - height };
    if (position === 'custom') {
        return { x: area.x + spot.x * free.x, y: area.y + spot.y * free.y, width, height };
    }
    const [vertical, horizontal] = position.split('-');
    const x = horizontal === 'center' ? free.x / 2 : horizontal === 'left' ? Math.min(MARGIN, free.x) : Math.max(0, free.x - MARGIN);
    const y = vertical === 'top' ? Math.min(MARGIN, free.y) : Math.max(0, free.y - MARGIN);
    return { x: area.x + x, y: area.y + y, width, height };
}

/** The free area of a screen. */
export interface ScreenArea {
    connector: string | null;
    area: Rect;
}

/** The screen that has most of the overlay; null when it is out of all of them. */
export function screenUnder(frame: Rect, screens: readonly ScreenArea[]): ScreenArea | null {
    const overlap = (from: number, length: number, otherFrom: number, otherLength: number) =>
        Math.max(0, Math.min(from + length, otherFrom + otherLength) - Math.max(from, otherFrom));
    const covered = ({ area }: ScreenArea) => overlap(frame.x, frame.width, area.x, area.width) * overlap(frame.y, frame.height, area.y, area.height);
    return screens.reduce<ScreenArea | null>((best, screen) => (covered(screen) > (best ? covered(best) : 0) ? screen : best), null);
}

/** Where an overlay was dropped, brought back inside the area if part of it was out. */
export function spotOf(frame: Rect, area: Rect): Spot {
    const part = (offset: number, free: number) => (free > 0 ? Math.min(1, Math.max(0, offset / free)) : 0.5);
    return { x: part(frame.x - area.x, area.width - frame.width), y: part(frame.y - area.y, area.height - frame.height) };
}
