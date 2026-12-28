import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Key, Layout, Navigator } from '../src/core/layout/model.js';
import { OverlayModel } from '../src/core/overlay/model.js';
import type { OverlayState } from '../src/core/overlay/scene.js';
import type { Scheduler } from '../src/core/scheduler.js';
import { INITIAL_STATUS, type KeyboardStatus } from '../src/core/status.js';

const scheduler: Scheduler = {
    schedule: (callback, delayMs) => setTimeout(callback, delayMs),
    cancel: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Matrix places: a thumb key that turns layers on, and a letter. */
const LAYER_KEY = { row: 5, col: 0 };
const LETTER = { row: 1, col: 1 };
const LETTER_INDEX = 6;

/** Three layers to rest on, like one per system, and one more to hold. */
function makeLayout(keys: Record<number, Record<number, Key>> = {}, navigators: Navigator[] = []): Layout {
    return {
        layoutId: 'test1',
        revisionId: 'rev1',
        title: 'Test',
        layers: ['Linux', 'macOS', 'Practice', 'Symbols'].map((title, index) => ({
            index,
            title,
            keys: Array.from({ length: 52 }, (_key, i) => keys[index]?.[i] ?? {}),
        })),
        navigators,
    };
}

function setup(layout = makeLayout()) {
    const states: OverlayState[] = [];
    const model = new OverlayModel(scheduler, state => states.push(state));
    const status = (change: Partial<KeyboardStatus>) =>
        model.setStatus(
            { ...INITIAL_STATUS, device: 'connected', ...change },
            { state: 'loaded', layout, source: 'cache', refreshError: null, notSaved: null },
        );
    const report = (layer: number) => status({ layer });
    const press = (place = LETTER) => model.handleKey({ ...place, down: true });
    const release = (place = LETTER) => model.handleKey({ ...place, down: false });
    const rest = (layer: number) => {
        report(layer);
        vi.advanceTimersByTime(1000);
    };
    const hold = (layer: number) => {
        press(LAYER_KEY);
        report(layer);
    };
    const letGo = (layer: number) => {
        release(LAYER_KEY);
        vi.advanceTimersByTime(5);
        report(layer);
    };
    /** What was told since the last time: the layer when it shows or changes, `null` when it hides. */
    const seen = () => states.splice(0).map(({ visible, scene }) => (visible ? scene!.title : null));
    return { model, states, status, report, press, release, rest, hold, letGo, seen };
}

describe('OverlayModel', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('shows a held layer after 150 ms and hides 300 ms after letting go', () => {
        const { rest, hold, letGo, seen } = setup();
        rest(0);
        hold(3);
        vi.advanceTimersByTime(149);
        expect(seen()).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(seen()).toEqual(['Symbols']);
        letGo(0);
        vi.advanceTimersByTime(299);
        expect(seen()).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(seen()).toEqual([null]);
    });

    it('ignores quick taps of a layer key', () => {
        const { rest, hold, letGo, seen } = setup();
        rest(0);
        hold(3);
        vi.advanceTimersByTime(100);
        letGo(0);
        vi.advanceTimersByTime(1000);
        expect(seen()).toEqual([]);
    });

    it('keeps the layer in sight while it hides, without flashing the base one', () => {
        const { states, rest, hold, letGo } = setup();
        rest(0);
        hold(3);
        vi.advanceTimersByTime(200);
        letGo(0);
        vi.advanceTimersByTime(1000);
        expect(states.map(({ visible, scene }) => [visible, scene?.title])).toEqual([[true, 'Symbols'], [false, 'Symbols']]);
    });

    it('stays when a layer comes back before it hides', () => {
        const { rest, hold, letGo, seen } = setup();
        rest(0);
        hold(3);
        vi.advanceTimersByTime(200);
        letGo(0);
        vi.advanceTimersByTime(200);
        hold(3);
        vi.advanceTimersByTime(1000);
        expect(seen()).toEqual(['Symbols']);
    });

    it('ignores a quick touch of the Navigator', () => {
        const { rest, report, seen } = setup(makeLayout({}, [{ side: 'right', kind: 'trackpad', automouseLayer: 3 }]));
        rest(0);
        report(3);
        vi.advanceTimersByTime(100);
        report(0);
        vi.advanceTimersByTime(1000);
        expect(seen()).toEqual([]);
    });

    it('follows from one layer to another', () => {
        const { rest, hold, report, seen } = setup();
        rest(0);
        hold(3);
        vi.advanceTimersByTime(200);
        report(2);
        expect(seen()).toEqual(['Symbols', 'Practice']);
    });

    it.each([0, 1, 2])('rests on whatever layer the keyboard starts on (%i)', layer => {
        const { rest, hold, seen } = setup();
        rest(layer);
        expect(seen()).toEqual([]);
        hold(3);
        vi.advanceTimersByTime(200);
        expect(seen()).toEqual(['Symbols']);
    });

    it.each([80, 115, 145])('takes a layer turned on to stay as the new base, without flashing (%i ms)', ms => {
        const { rest, hold, release, seen } = setup();
        rest(0);
        hold(1);
        vi.advanceTimersByTime(ms);
        release(LAYER_KEY);
        vi.advanceTimersByTime(1000);
        expect(seen()).toEqual([]);
        hold(0);
        vi.advanceTimersByTime(200);
        expect(seen()).toEqual(['Linux']);
    });

    it('never takes a held layer as the base, whatever is typed on it', () => {
        const { rest, hold, press, release, seen } = setup();
        rest(0);
        hold(3);
        for (let i = 0; i < 5; i++) {
            press();
            vi.advanceTimersByTime(100);
            release();
            vi.advanceTimersByTime(100);
        }
        expect(seen()).toEqual(['Symbols']);
    });

    it('never takes the layer of the Navigator as the base', () => {
        const { rest, report, seen } = setup(makeLayout({}, [{ side: 'right', kind: 'trackpad', automouseLayer: 3 }]));
        rest(0);
        report(3);
        vi.advanceTimersByTime(5000);
        expect(seen()).toEqual(['Symbols']);
        report(0);
        vi.advanceTimersByTime(300);
        expect(seen()).toEqual([null]);
    });

    describe('with a layer for the next key', () => {
        const oneShot = (onIt: Key = {}) => makeLayout({ 0: { 24: { tap: { code: 'OSL', layer: 3 } } }, 3: { [LETTER_INDEX]: onIt } });

        it('shows it until that key', () => {
            const { rest, hold, press, release, report, seen } = setup(oneShot());
            rest(0);
            hold(3);
            release(LAYER_KEY);
            vi.advanceTimersByTime(5000);
            expect(seen()).toEqual(['Symbols']);
            press();
            vi.advanceTimersByTime(50);
            release();
            report(0);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([null]);
        });

        it('is not the base, even if the layout was not known yet', () => {
            const layout = oneShot();
            const { model, rest, press, release, seen } = setup(layout);
            const keyboard = (layer: number): KeyboardStatus => ({ ...INITIAL_STATUS, device: 'connected', layer });
            model.setStatus(keyboard(0), { state: 'loading', layout: null });
            press(LAYER_KEY);
            model.setStatus(keyboard(3), { state: 'loading', layout: null });
            release(LAYER_KEY);
            press();
            release();
            vi.advanceTimersByTime(1000);
            rest(3);
            expect(seen()).toEqual(['Symbols']);
        });

        it.each<Key>([
            { tap: { code: 'KC_LEFT_SHIFT' } },
            { tap: { code: 'KC_LEFT_SHIFT' }, customLabel: 'Shift' },
            { hold: { code: 'KC_LEFT_SHIFT' } },
            { tap: { code: 'KC_NO' }, hold: { code: 'KC_LEFT_SHIFT' } },
        ])(
            'does not count a modifier as that key',
            modifier => {
                const { rest, hold, press, release, seen } = setup(oneShot(modifier));
                rest(0);
                hold(3);
                release(LAYER_KEY);
                press();
                release();
                vi.advanceTimersByTime(5000);
                expect(seen()).toEqual(['Symbols']);
            },
        );

        it('takes it as the base when it outlives that key', () => {
            const { rest, hold, press, release, seen } = setup(oneShot());
            rest(0);
            hold(3);
            vi.advanceTimersByTime(80);
            release(LAYER_KEY);
            press();
            release();
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([]);
        });
    });

    it('hides when the keyboard goes away, and starts from scratch when it returns', () => {
        const { rest, hold, status, seen } = setup();
        rest(1);
        hold(3);
        vi.advanceTimersByTime(200);
        status({ device: 'searching', layer: null });
        vi.advanceTimersByTime(1000);
        expect(seen()).toEqual(['Symbols', null]);
        // The key held when it left never came up, and it starts on another layer.
        rest(0);
        expect(seen()).toEqual([]);
    });

    it('shows nothing without a layout', () => {
        const states: OverlayState[] = [];
        const model = new OverlayModel(scheduler, state => states.push(state));
        model.setStatus({ ...INITIAL_STATUS, device: 'connected', layer: 3 }, { state: 'failed', reasons: [] });
        vi.advanceTimersByTime(1000);
        expect(states).toEqual([]);
    });

    it('dims what comes from the base layer in use, not from the first one', () => {
        const letter = (code: string) => ({ [LETTER_INDEX]: { tap: { code } }, 0: { tap: { code: 'KC_ESCAPE' } } });
        const { states, rest, hold } = setup(makeLayout({ 0: letter('KC_A'), 1: { [LETTER_INDEX]: { tap: { code: 'KC_B' } } } }));
        rest(1);
        hold(3);
        vi.advanceTimersByTime(200);
        const { labels } = states.at(-1)!.scene!;
        expect(labels[LETTER_INDEX]).toMatchObject({ main: 'B', inherited: true });
        expect(labels[0]).toMatchObject({ main: 'Esc', inherited: true });
    });
});
