import { describe, expect, it } from 'vitest';
import { isQuiet, withQuietLayer } from '../src/core/overlay/quiet-layers.js';

describe('quiet layers', () => {
    it('are kept for each layout', () => {
        const quiet = withQuietLayer(withQuietLayer({ other: [1] }, 'mine', 7, true), 'mine', 3, true);
        expect(quiet).toEqual({ other: [1], mine: [3, 7] });
        expect([isQuiet(quiet, 'mine', 7), isQuiet(quiet, 'other', 7), isQuiet(quiet, 'unknown', 7)]).toEqual([true, false, false]);
    });

    it('go away when they are not quiet any more', () => {
        expect(withQuietLayer({ other: [1], mine: [3, 7] }, 'mine', 3, false)).toEqual({ other: [1], mine: [7] });
        expect(withQuietLayer({ mine: [3] }, 'mine', 3, false)).toEqual({});
    });

    it('do not take the name of an object property for a layout', () => {
        expect(isQuiet({}, 'constructor', 1)).toBe(false);
        expect(withQuietLayer({}, 'constructor', 1, true)).toEqual({ constructor: [1] });
    });
});
