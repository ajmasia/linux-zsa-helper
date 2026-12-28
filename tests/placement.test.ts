import { describe, expect, it } from 'vitest';
import { areaAt, placeOverlay } from '../src/core/overlay/placement.js';

const area = { x: 1920, y: 32, width: 1920, height: 1048 };
const size = { width: 900, height: 400 };

describe('areaAt', () => {
    it('finds the area of a screen, with panels or without them', () => {
        // The laptop at the left, lower, and the desk with a panel at the top.
        const laptop = { x: 0, y: 280, width: 3296, height: 2060 };
        const desk = { x: 3296, y: 64, width: 5120, height: 2816 };
        expect(areaAt([laptop, desk], 3296, 0)).toBe(desk);
        expect(areaAt([laptop, desk], 0, 280)).toBe(laptop);
        expect(areaAt([], 0, 0)).toBe(null);
    });
});

describe('placeOverlay', () => {
    it('goes to the six positions, away from the edges', () => {
        const at = (position: Parameters<typeof placeOverlay>[2]) => {
            const { x, y } = placeOverlay(area, size, position);
            return [x - area.x, y - area.y];
        };
        expect(at('top-left')).toEqual([48, 48]);
        expect(at('top-center')).toEqual([510, 48]);
        expect(at('top-right')).toEqual([972, 48]);
        expect(at('bottom-left')).toEqual([48, 600]);
        expect(at('bottom-center')).toEqual([510, 600]);
        expect(at('bottom-right')).toEqual([972, 600]);
    });

    it('gets smaller if it does not fit, and stays inside', () => {
        const small = { x: 100, y: 50, width: 498, height: 1000 };
        for (const position of ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'bottom-center'] as const) {
            const { x, y, width, height } = placeOverlay(small, size, position);
            expect([width, height]).toEqual([450, 200]);
            expect(x).toBeGreaterThanOrEqual(100);
            expect(x + width).toBeLessThanOrEqual(598);
            expect(y).toBeGreaterThanOrEqual(50);
            expect(y + height).toBeLessThanOrEqual(1050);
        }
    });

    it('stays inside a low screen', () => {
        const low = { x: 0, y: 0, width: 1920, height: 448 };
        expect(placeOverlay(low, size, 'top-center')).toMatchObject({ y: 48, height: 400 });
        expect(placeOverlay({ ...low, height: 440 }, size, 'top-center').y).toBe(440 - 392);
        expect(placeOverlay({ ...low, height: 440 }, size, 'bottom-center').y).toBe(0);
    });
});
