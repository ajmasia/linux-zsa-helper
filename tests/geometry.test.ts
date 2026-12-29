import { describe, expect, it } from 'vitest';
import { boardSize, navigatorRect, type UnitRect } from '../src/core/geometry/navigator.js';
import { keyPlaceName, matrixToOryxIndex, VOYAGER_HEIGHT, VOYAGER_KEYS, VOYAGER_WIDTH } from '../src/core/geometry/voyager.js';
import { readFixture, readJsonFixture, realLayout } from './helpers.js';

/** Index in QMK's `LAYOUT` (rows interleave both halves) for an Oryx key index. */
function oryxToQmkIndex(oryx: number): number {
    if (oryx < 24) return Math.floor(oryx / 6) * 12 + (oryx % 6);
    if (oryx < 26) return 48 + (oryx - 24);
    if (oryx < 50) return Math.floor((oryx - 26) / 6) * 12 + 6 + ((oryx - 26) % 6);
    return oryx;
}

/** Splits the arguments of each `LAYOUT_voyager(...)` in a compiled keymap.c. */
function parseKeymap(source: string): string[][] {
    return [...source.matchAll(/LAYOUT_voyager\(([\s\S]*?)\n {2}\)/g)].map(match => {
        const keys: string[] = [];
        let depth = 0;
        let current = '';
        for (const char of match[1]!) {
            if (char === '(') depth++;
            if (char === ')') depth--;
            if (char === ',' && depth === 0) {
                keys.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }
        keys.push(current.trim());
        return keys.filter(Boolean);
    });
}

describe('VOYAGER_KEYS', () => {
    it('has 52 keys with unique matrix positions', () => {
        expect(VOYAGER_KEYS).toHaveLength(52);
        expect(new Set(VOYAGER_KEYS.map(k => `${k.row},${k.col}`)).size).toBe(52);
    });

    it('matches QMK keyboard.json reordered from QMK LAYOUT order to Oryx order', () => {
        const qmk = (readJsonFixture('qmk-voyager-keyboard.json') as {
            layouts: { LAYOUT: { layout: { matrix: [number, number]; x: number; y: number }[] } };
        }).layouts.LAYOUT.layout;
        VOYAGER_KEYS.forEach((key, oryx) => {
            const expected = qmk[oryxToQmkIndex(oryx)]!;
            expect(key, `oryx ${oryx}`).toEqual({ row: expected.matrix[0], col: expected.matrix[1], x: expected.x, y: expected.y });
        });
    });

    it('uses the same key order as the compiled firmware of the real layout', () => {
        const compiled = parseKeymap(readFixture('qmk-keymap-aOa9o-nlzDl9.c'));
        const layout = realLayout();
        expect(compiled).toHaveLength(layout.layers.length);
        layout.layers.forEach((layer, l) => {
            layer.keys.forEach((key, oryx) => {
                const code = key.tap?.code ?? 'KC_TRANSPARENT';
                const firmware = compiled[l]![oryxToQmkIndex(oryx)]!;
                const aliases: Record<string, RegExp> = { RGB: /^HSV_/, OSM: /^OSM\(/ };
                expect(aliases[code]?.test(firmware) || firmware.includes(code), `${layer.title}[${oryx}]`).toBe(true);
            });
        });
    });

    it('spans 16 by 5.75 key units', () => {
        expect(VOYAGER_WIDTH).toBe(16);
        expect(VOYAGER_HEIGHT).toBe(5.75);
    });
});

describe('matrixToOryxIndex', () => {
    it('maps matrix positions to Oryx indices', () => {
        expect(matrixToOryxIndex(0, 1)).toBe(0); // Esc
        expect(matrixToOryxIndex(1, 2)).toBe(7); // Q
        expect(matrixToOryxIndex(5, 0)).toBe(24); // Space (left thumb)
        expect(matrixToOryxIndex(7, 0)).toBe(32); // Y
        expect(matrixToOryxIndex(11, 6)).toBe(51); // Enter (right thumb)
    });

    it('returns undefined for positions without a key', () => {
        expect(matrixToOryxIndex(0, 0)).toBeUndefined();
        expect(matrixToOryxIndex(12, 0)).toBeUndefined();
    });
});

describe('Navigator geometry', () => {
    const overlaps = (a: UnitRect, b: UnitRect) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const keyRects = VOYAGER_KEYS.map(k => ({ x: k.x, y: k.y, width: 1, height: 1 }));

    it('places every module next to its half without covering a key', () => {
        for (const side of ['left', 'right'] as const) {
            expect(keyRects.some(k => overlaps(navigatorRect(side), k))).toBe(false);
        }
        const right = navigatorRect('right');
        expect(right.x).toBeGreaterThan(7);
        expect(right.x + right.width).toBeLessThanOrEqual(10);
    });

    it('mirrors the left module from the right one', () => {
        const right = navigatorRect('right');
        const left = navigatorRect('left');
        expect(left.y).toBe(right.y);
        expect(left.x).toBeCloseTo(VOYAGER_WIDTH - right.x - right.width);
    });

    it('keeps the board size when nothing sticks out', () => {
        expect(boardSize([])).toEqual({ width: VOYAGER_WIDTH, height: VOYAGER_HEIGHT });
        expect(boardSize([{ side: 'right', kind: 'trackpad', automouseLayer: 6 }])).toEqual({
            width: VOYAGER_WIDTH,
            height: VOYAGER_HEIGHT,
        });
    });
});

describe('keyPlaceName', () => {
    it('tells where a key is, in both halves and the thumbs', () => {
        expect([0, 6, 23, 24, 25].map(keyPlaceName)).toEqual([
            'Left half, row 1, column 1', 'Left half, row 2, column 1', 'Left half, row 4, column 6', 'Left thumb, key 1', 'Left thumb, key 2',
        ]);
        expect([26, 49, 50, 51].map(keyPlaceName)).toEqual(['Right half, row 1, column 1', 'Right half, row 4, column 6', 'Right thumb, key 1', 'Right thumb, key 2']);
        expect([52, -1].map(keyPlaceName)).toEqual([null, null]);
    });
});
