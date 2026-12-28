import Cairo from 'cairo';
import GLib from 'gi://GLib';
import PangoCairo from 'gi://PangoCairo';
import { VOYAGER_KEYS } from '../src/core/geometry/voyager.js';
import type { KeyLabel } from '../src/core/labels/resolve.js';
import { NO_LOCKS } from '../src/core/overlay/scene.js';
import { drawScene, OVERLAY_SIZE, type Options } from '../src/overlay/draw.js';
import { describe, expect, it } from './harness.js';

/** The last key of the first row, with nothing on its right. */
const KEY = 5;
const UNIT = 56;
const SIZE = 50;

/** The overlay with a label on one key, and that key painted over when `hidden`. */
function draw(label: Partial<KeyLabel>, hidden: boolean, lights: Partial<Options> = {}): string {
    const empty: KeyLabel = { main: '', kind: 'empty', inherited: false, unknownCodes: [] };
    const labels = VOYAGER_KEYS.map((_position, i) => (i === KEY ? { ...empty, main: 'B', kind: 'char' as const, ...label } : empty));
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, OVERLAY_SIZE.width, OVERLAY_SIZE.height);
    const cr = new Cairo.Context(surface);
    drawScene(cr, { title: 'Test', color: null, labels, navigators: [] }, { pressed: [], locks: NO_LOCKS, keysOnly: false, ...lights }, text => {
        const layout = PangoCairo.create_layout(cr);
        layout.set_text(text, -1);
        return layout;
    });
    if (hidden) {
        // `drawScene()` leaves the origin at the first key.
        const { x, y } = VOYAGER_KEYS[KEY]!;
        cr.setSourceRGBA(0, 0, 0, 1);
        cr.rectangle(x * UNIT, y * UNIT, SIZE, SIZE);
        cr.fill();
    }
    return png(cr, surface);
}

function png(cr: Cairo.Context, surface: Cairo.ImageSurface): string {
    cr.$dispose();
    const file = `${GLib.dir_make_tmp('zsa-helper-draw-XXXXXX')}/key.png`;
    surface.writeToPNG(file);
    return GLib.base64_encode(GLib.file_get_contents(file)[1]);
}

describe('drawScene', () => {
    it('keeps every label inside its key', () => {
        const without = draw({}, true);
        for (const text of ['▸Symbols and Numbers', '▸InternationalSymbols', '▸A layer with a really long name for its size']) {
            expect(draw({ sub: text }, false) !== draw({}, false)).toBe(true);
            expect(draw({ sub: text }, true) === without).toBe(true);
            expect(draw({ main: text }, true) === without).toBe(true);
        }
    });

    it('lights up a pressed key and no other', () => {
        expect(draw({}, false, { pressed: [KEY] }) !== draw({}, false)).toBe(true);
        expect(draw({}, true, { pressed: [KEY] }) === draw({}, true)).toBe(true);
    });

    it('shows a light on the key of a lock that is on', () => {
        const caps = { caps: true, num: false };
        expect(draw({ lock: 'caps' }, false, { locks: caps }) !== draw({ lock: 'caps' }, false)).toBe(true);
        expect(draw({ lock: 'caps' }, true, { locks: caps }) === draw({}, true)).toBe(true);
        expect(draw({ lock: 'num' }, false, { locks: caps }) === draw({ lock: 'num' }, false)).toBe(true);
    });

    it('draws only the keys and the name of the layer, also a long one', () => {
        const cover = (title: string, x: number, y: number, width: number, height: number) => {
            const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, OVERLAY_SIZE.width, OVERLAY_SIZE.height);
            const cr = new Cairo.Context(surface);
            drawScene(cr, { title, color: '#ff0000', labels: [], navigators: [] }, { pressed: [], locks: NO_LOCKS, keysOnly: true }, text => {
                const layout = PangoCairo.create_layout(cr);
                layout.set_text(text, -1);
                return layout;
            });
            cr.identityMatrix();
            cr.setSourceRGBA(0, 0, 0, 1);
            cr.rectangle(x, y, width, height);
            cr.fill();
            return png(cr, surface);
        };
        // Between the halves: from the sixth column to the eleventh, less the gap.
        const middle = [18 + 6 * UNIT, 0, 4 * UNIT - 6, OVERLAY_SIZE.height] as const;
        expect(cover('A name of a layer that never seems to end', ...middle) === cover('', ...middle)).toBe(true);
        expect(cover('Nav', 0, 0, 1, 1) !== cover('Sym', 0, 0, 1, 1)).toBe(true);
    });
});
