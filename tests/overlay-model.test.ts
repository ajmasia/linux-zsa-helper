import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Key, Layout, Navigator } from '../src/core/layout/model.js';
import { shortcutSet } from '../src/core/layout/screenshot-keys.js';
import { SCREENSHOT_MS } from '../src/core/overlay/visibility.js';
import { DEFAULT_RULES, HELD_MS, OverlayModel } from '../src/core/overlay/model.js';
import type { OverlayState } from '../src/core/overlay/scene.js';
import type { Scheduler } from '../src/core/scheduler.js';
import { INITIAL_STATUS, type KeyboardStatus, type LayoutStatus } from '../src/core/status.js';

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
    /** Without the ones that only change the lights. */
    const layers: OverlayState[] = [];
    const model = new OverlayModel(scheduler, state => {
        const last = states.at(-1);
        if (state.visible !== last?.visible || state.scene !== last.scene) {
            layers.push(state);
        }
        states.push(state);
    });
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
    const seen = () => layers.splice(0).map(({ visible, scene }) => (visible ? scene!.title : null));
    return { model, states, layers, status, report, press, release, rest, hold, letGo, seen };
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
        const { layers, rest, hold, letGo } = setup();
        rest(0);
        hold(3);
        vi.advanceTimersByTime(200);
        letGo(0);
        vi.advanceTimersByTime(1000);
        expect(layers.map(({ visible, scene }) => [visible, scene?.title])).toEqual([[true, 'Symbols'], [false, 'Symbols']]);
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

    describe('lights', () => {
        const LAYER_KEY_INDEX = 24;

        /** The overlay showing the layer 3, held. */
        function showing(layout = makeLayout()) {
            const all = setup(layout);
            all.rest(0);
            all.hold(3);
            vi.advanceTimersByTime(1000);
            const pressed = () => all.states.at(-1)?.pressed;
            return { ...all, pressed };
        }

        it('lights up the keys that are down', () => {
            const { press, release, pressed } = showing();
            expect(pressed()).toEqual([LAYER_KEY_INDEX]);
            press();
            expect(pressed()).toEqual([LAYER_KEY_INDEX, LETTER_INDEX]);
            release();
            expect(pressed()).toEqual([LAYER_KEY_INDEX]);
        });

        it('tells nothing of the keys while it is hidden', () => {
            const { states, press, release, letGo } = showing();
            press();
            letGo(0);
            vi.advanceTimersByTime(1000);
            expect(states.at(-1)).toMatchObject({ visible: false, pressed: [] });
            const count = states.length;
            release();
            press();
            expect(states.length).toBe(count);
        });

        it('tells nothing of the keys when it is switched off', () => {
            const { model, states, press, pressed } = showing();
            model.setLightKeys(false);
            expect(pressed()).toEqual([]);
            const count = states.length;
            press();
            expect(states.length).toBe(count);
            model.setLightKeys(true);
            expect(pressed()).toEqual([LAYER_KEY_INDEX, LETTER_INDEX]);
        });

        it('forgets the keys when the keyboard goes away', () => {
            const { status, press, hold, rest, pressed } = showing();
            press();
            status({ device: 'searching', layer: null });
            rest(0);
            vi.advanceTimersByTime(1000);
            hold(3);
            vi.advanceTimersByTime(1000);
            expect(pressed()).toEqual([LAYER_KEY_INDEX]);
        });

        it('forgets the keys after suspending, as their release may be lost', () => {
            const { model, press, letGo, rest, hold, pressed, seen } = showing();
            press();
            letGo(0);
            vi.advanceTimersByTime(1000);
            model.forgetKeys();
            hold(3);
            vi.advanceTimersByTime(1000);
            expect(pressed()).toEqual([LAYER_KEY_INDEX]);
            letGo(0);
            vi.advanceTimersByTime(1000);
            seen();
            // The base changes again: no key counts as held for ever.
            rest(2);
            expect(seen()).toEqual([]);
        });

        it('goes on showing a layer that is held while the computer wakes up', () => {
            const { model, letGo, seen } = showing();
            seen();
            model.forgetKeys();
            vi.advanceTimersByTime(5000);
            expect(seen()).toEqual([]);
            letGo(0);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([null]);
        });

        it('tells the locks only when they change', () => {
            const { model, states } = showing();
            const count = states.length;
            model.setLocks({ caps: true, num: false });
            model.setLocks({ caps: true, num: false });
            expect(states.length).toBe(count + 1);
            expect(states.at(-1)!.locks).toEqual({ caps: true, num: false });
        });

        it('lights up a Navigator while its layer is on', () => {
            const navigators: Navigator[] = [{ side: 'right', kind: 'trackpad', automouseLayer: 3 }];
            const { states, rest, report } = setup(makeLayout({}, navigators));
            rest(0);
            report(3);
            vi.advanceTimersByTime(1000);
            expect(states.at(-1)!.scene!.navigators).toEqual([{ side: 'right', active: true }]);
            report(2);
            expect(states.at(-1)!.scene!.navigators).toEqual([{ side: 'right', active: false }]);
        });
    });

    describe('pinned', () => {
        it('shows the base layer, and every other at once', () => {
            const { model, rest, hold, letGo, seen } = setup();
            rest(0);
            model.togglePin();
            expect(seen()).toEqual(['Linux']);
            hold(3);
            expect(seen()).toEqual(['Symbols']);
            letGo(0);
            expect(seen()).toEqual(['Linux']);
            vi.advanceTimersByTime(5000);
            expect(seen()).toEqual([]);
            model.togglePin();
            expect(seen()).toEqual([null]);
        });

        it('leaves a held layer in sight when it is unpinned', () => {
            const { model, rest, hold, letGo, seen } = setup();
            rest(0);
            model.togglePin();
            hold(3);
            vi.advanceTimersByTime(1000);
            seen();
            model.togglePin();
            expect(seen()).toEqual([]);
            letGo(0);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([null]);
        });

        it('hides without the keyboard, and shows again when it is back', () => {
            const { model, status, rest, seen } = setup();
            rest(0);
            model.togglePin();
            seen();
            status({ device: 'searching', layer: null });
            expect(seen()).toEqual([null]);
            rest(1);
            expect(seen()).toContain('macOS');
        });

        it('shows and tells nothing while the screen is locked', () => {
            const { model, states, rest, press, release, hold, letGo, seen } = setup();
            rest(0);
            model.togglePin();
            seen();
            model.setScreenLocked(true);
            expect(seen()).toEqual([null]);
            const count = states.length;
            press();
            release();
            hold(3);
            vi.advanceTimersByTime(1000);
            letGo(0);
            vi.advanceTimersByTime(1000);
            expect(states.length).toBe(count);
            model.setScreenLocked(false);
            expect(seen()).toEqual(['Linux']);
        });

        it('lights up the keys', () => {
            const { model, states, rest, press } = setup();
            rest(0);
            model.togglePin();
            press();
            expect(states.at(-1)!.pressed).toEqual([LETTER_INDEX]);
        });
    });

    describe('preview', () => {
        it('shows the layer in use until it is told otherwise', () => {
            const { model, rest, seen } = setup();
            rest(0);
            model.setPreview(true);
            vi.advanceTimersByTime(5000);
            expect(seen()).toEqual(['Linux']);
            model.setPreview(false);
            expect(seen()).toEqual([null]);
        });

        it('leaves a pinned overlay as it was', () => {
            const { model, rest, seen } = setup();
            rest(0);
            model.togglePin();
            model.setPreview(true);
            model.setPreview(false);
            expect(seen()).toEqual(['Linux']);
            expect(model.pinned).toBe(true);
        });

        it('shows nothing without a keyboard', () => {
            const { model, seen } = setup();
            model.setPreview(true);
            expect(seen()).toEqual([]);
        });
    });

    it('tells the layer the keyboard rests on, and when it changes', () => {
        const told: (number | null)[] = [];
        const model: OverlayModel = new OverlayModel(scheduler, () => {}, () => told.push(model.base));
        expect(model.base).toBeNull();
        const layout: LayoutStatus = { state: 'loaded', layout: makeLayout(), source: 'cache', refreshError: null, notSaved: null };
        for (const layer of [0, 1]) {
            model.setStatus({ ...INITIAL_STATUS, device: 'connected', layer }, layout);
            vi.advanceTimersByTime(100);
        }
        expect(told).toEqual([0, 1]);
    });

    it('does not take the first layer for the one it rests on until the keyboard tells', () => {
        const model = new OverlayModel(scheduler, () => {});
        const navigators: Navigator[] = [{ side: 'right', kind: 'trackpad', automouseLayer: 2 }];
        const layout: LayoutStatus = { state: 'loaded', layout: makeLayout({}, navigators), source: 'cache', refreshError: null, notSaved: null };
        const detected = (layer: number | null) => {
            model.setStatus({ ...INITIAL_STATUS, device: 'connected', layer }, layout);
            vi.advanceTimersByTime(100);
            return model.knownBase;
        };
        expect(detected(null)).toBeNull();
        expect(detected(2)).toBeNull();
        expect(model.base).toBe(0);
        expect(detected(1)).toBe(1);
    });

    describe('with a base layer chosen', () => {
        const chosen = (layer: number, layoutId = 'test1') => ({ ...DEFAULT_RULES, baseLayers: { [layoutId]: layer } });

        it('hides on it, and shows the others, even the one the keyboard rests on', () => {
            const { model, rest, seen } = setup();
            model.setRules(chosen(1));
            rest(1);
            expect(seen()).toEqual([]);
            rest(0);
            expect(seen()).toEqual(['Linux']);
            rest(1);
            expect(seen()).toEqual([null]);
            expect([model.base, model.knownBase, model.resting]).toEqual([1, 1, 1]);
            rest(2);
            expect([model.base, model.knownBase, model.resting]).toEqual([1, 1, 2]);
        });

        it('does not take it for the active one until the keyboard tells, nor shows on its own meanwhile', () => {
            const { model, status, seen } = setup();
            model.setRules(chosen(1));
            status({});
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([]);
            model.togglePin();
            expect(seen()).toEqual(['Linux']);
        });

        it('labels a transparent place with what the keyboard does', () => {
            const letter = (code: string) => ({ [LETTER_INDEX]: { tap: { code } } });
            const { model, rest, hold, states } = setup(makeLayout({ 0: letter('KC_A'), 1: letter('KC_B'), 3: letter('KC_TRANSPARENT') }));
            model.setRules(chosen(1));
            rest(0);
            hold(3);
            vi.advanceTimersByTime(1000);
            expect(states.at(-1)!.scene!.labels[LETTER_INDEX]).toMatchObject({ main: 'A', inherited: true });
        });

        it('follows the change at once', () => {
            const { model, rest, seen } = setup();
            rest(2);
            model.setRules(chosen(0));
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual(['Practice']);
            model.setRules(DEFAULT_RULES);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([null]);
        });

        it.each([['of another layout', chosen(1, 'other')], ['that is no longer there', chosen(9)]])('ignores one %s', (_name, rules) => {
            const { model, rest } = setup();
            model.setRules(rules);
            rest(2);
            expect(model.base).toBe(2);
        });
    });

    describe('with the rules of the user', () => {
        const quiet = (...layers: number[]) => ({ ...DEFAULT_RULES, quietLayers: { test1: layers } });

        it('uses the delays', () => {
            const { model, rest, hold, letGo, seen } = setup();
            model.setRules({ ...DEFAULT_RULES, delays: { showMs: 0, hideMs: 700 } });
            rest(0);
            hold(3);
            vi.advanceTimersByTime(0);
            expect(seen()).toEqual(['Symbols']);
            letGo(0);
            vi.advanceTimersByTime(699);
            expect(seen()).toEqual([]);
            vi.advanceTimersByTime(1);
            expect(seen()).toEqual([null]);
        });

        it('shows nothing on its own when that is switched off, but pins', () => {
            const { model, rest, hold, seen } = setup();
            model.setRules({ ...DEFAULT_RULES, showOnHold: false });
            rest(0);
            hold(3);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([]);
            model.togglePin();
            expect(seen()).toEqual(['Symbols']);
            model.togglePin();
            expect(seen()).toEqual([null]);
        });

        it('does not show a quiet layer, but the others', () => {
            const { model, rest, hold, letGo, seen } = setup();
            model.setRules(quiet(2));
            rest(0);
            hold(2);
            vi.advanceTimersByTime(1000);
            letGo(0);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([]);
            hold(3);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual(['Symbols']);
        });

        it('hides when a quiet layer takes the place of the one it shows', () => {
            const { model, rest, hold, report, seen } = setup();
            model.setRules(quiet(2));
            rest(0);
            hold(3);
            vi.advanceTimersByTime(1000);
            report(2);
            vi.advanceTimersByTime(299);
            expect(seen()).toEqual(['Symbols']);
            vi.advanceTimersByTime(1);
            expect(seen()).toEqual([null]);
        });

        it('shows a quiet layer while pinned', () => {
            const { model, rest, hold, seen } = setup();
            model.setRules(quiet(3));
            rest(0);
            model.togglePin();
            hold(3);
            expect(seen()).toEqual(['Linux', 'Symbols']);
        });

        it('only minds the quiet layers of the layout in use', () => {
            const { model, rest, hold, seen } = setup();
            model.setRules({ ...DEFAULT_RULES, quietLayers: { other: [3] } });
            rest(0);
            hold(3);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual(['Symbols']);
        });

        it('applies a change at once', () => {
            const { model, rest, hold, seen } = setup();
            rest(0);
            hold(3);
            vi.advanceTimersByTime(1000);
            model.setRules(quiet(3));
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual(['Symbols', null]);
            model.setRules(DEFAULT_RULES);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual(['Symbols']);
        });
    });

    describe('for a screenshot', () => {
        const PRINT = shortcutSet(['Print', '<Shift>Print']);
        const layout = makeLayout({ 0: { [LETTER_INDEX]: { tap: { code: 'KC_PSCR' } } } });
        const take = ({ press, release }: ReturnType<typeof setup>) => {
            press();
            release();
        };

        it('hides a pinned overlay at once, and brings it back later', () => {
            const app = setup(layout);
            app.model.setScreenshotShortcuts(PRINT);
            app.rest(0);
            app.model.togglePin();
            app.press();
            expect(app.states.at(-1)).toMatchObject({ visible: false, atOnce: true, pressed: [] });
            app.release();
            vi.advanceTimersByTime(SCREENSHOT_MS - 1);
            expect(app.states.at(-1)!.visible).toBe(false);
            vi.advanceTimersByTime(1);
            expect(app.states.at(-1)).toMatchObject({ visible: true, atOnce: false });
        });

        it('comes back as soon as the screenshot is over, or never says so', () => {
            const app = setup(layout);
            app.model.setScreenshotShortcuts(PRINT);
            app.rest(0);
            app.model.togglePin();
            app.press();
            app.model.hideForScreenshot(60_000);
            vi.advanceTimersByTime(SCREENSHOT_MS * 2);
            expect(app.states.at(-1)!.visible).toBe(false);
            app.model.endScreenshot();
            expect(app.states.at(-1)!.visible).toBe(true);
            app.model.hideForScreenshot(60_000);
            vi.advanceTimersByTime(60_000);
            expect(app.states.at(-1)!.visible).toBe(true);
            app.model.endScreenshot();
        });

        it('counts from the last one', () => {
            const app = setup(layout);
            app.model.setScreenshotShortcuts(PRINT);
            app.rest(0);
            app.model.togglePin();
            take(app);
            vi.advanceTimersByTime(SCREENSHOT_MS - 100);
            take(app);
            vi.advanceTimersByTime(SCREENSHOT_MS - 100);
            expect(app.states.at(-1)!.visible).toBe(false);
        });

        it('does not show the layer again until it changes', () => {
            const app = setup(layout);
            app.model.setScreenshotShortcuts(PRINT);
            app.rest(0);
            app.hold(3);
            vi.advanceTimersByTime(200);
            take(app);
            expect(app.seen()).toEqual(['Symbols', null]);
            vi.advanceTimersByTime(SCREENSHOT_MS * 2);
            app.press();
            app.release();
            vi.advanceTimersByTime(SCREENSHOT_MS * 2);
            expect(app.seen()).toEqual([]);
            app.letGo(0);
            vi.advanceTimersByTime(1000);
            app.hold(3);
            vi.advanceTimersByTime(200);
            expect(app.seen()).toEqual(['Symbols']);
        });

        it('does not show a layer that was about to, but does show another one soon after', () => {
            const app = setup(layout);
            app.model.setScreenshotShortcuts(PRINT);
            app.rest(0);
            app.hold(3);
            vi.advanceTimersByTime(100);
            take(app);
            vi.advanceTimersByTime(500);
            app.letGo(0);
            vi.advanceTimersByTime(100);
            expect(app.seen()).toEqual([null]);
            app.hold(3);
            vi.advanceTimersByTime(150);
            expect(app.seen()).toEqual(['Symbols']);
            vi.advanceTimersByTime(SCREENSHOT_MS);
            expect(app.seen()).toEqual([]);
        });

        it('hides at once an overlay that was fading out', () => {
            const app = setup(layout);
            app.model.setScreenshotShortcuts(PRINT);
            app.rest(0);
            app.hold(3);
            vi.advanceTimersByTime(200);
            app.letGo(0);
            vi.advanceTimersByTime(300);
            expect(app.states.at(-1)).toMatchObject({ visible: false, atOnce: false });
            app.press();
            expect(app.states.at(-1)).toMatchObject({ visible: false, atOnce: true });
        });

        it('waits for a key that only takes it when held', () => {
            const app = setup(makeLayout({ 0: { [LETTER_INDEX]: { tap: { code: 'KC_A' }, hold: { code: 'KC_PSCR' } } } }));
            app.model.setScreenshotShortcuts(PRINT);
            app.rest(0);
            app.model.togglePin();
            app.press();
            vi.advanceTimersByTime(HELD_MS - 1);
            app.release();
            vi.advanceTimersByTime(1000);
            expect(app.states.at(-1)!.visible).toBe(true);
            app.press();
            vi.advanceTimersByTime(HELD_MS);
            expect(app.states.at(-1)).toMatchObject({ visible: false, atOnce: true });
        });

        describe('with several keys', () => {
            const PLACES = { shift: { row: 1, col: 2 }, homeRow: { row: 1, col: 3 }, layer: { row: 1, col: 4 } };
            const setUp = (shortcut: string) => {
                const app = setup(makeLayout({
                    0: {
                        [LETTER_INDEX]: { tap: { code: 'KC_C' } },
                        7: { tap: { code: 'OSM', modifier: 'MOD_LSFT' } },
                        8: { tap: { code: 'KC_A' }, hold: { code: 'KC_LSFT' } },
                        9: { hold: { code: 'MO', layer: 3 } },
                    },
                }));
                app.model.setScreenshotShortcuts(shortcutSet([shortcut]));
                app.rest(0);
                app.model.togglePin();
                const tap = (place = LETTER) => {
                    app.press(place);
                    app.release(place);
                };
                return { ...app, tap, hidden: () => !app.states.at(-1)!.visible };
            };

            it('counts a letter that is a modifier only once it is held', () => {
                const quick = setUp('<Shift>c');
                quick.press(PLACES.homeRow);
                vi.advanceTimersByTime(60);
                quick.tap();
                expect(quick.hidden()).toBe(false);
                const both = setUp('<Shift>c');
                both.press(PLACES.homeRow);
                vi.advanceTimersByTime(60);
                both.press();
                expect(both.hidden()).toBe(false);
                vi.advanceTimersByTime(HELD_MS);
                expect(both.hidden()).toBe(true);
                const held = setUp('<Shift>c');
                held.press(PLACES.homeRow);
                vi.advanceTimersByTime(HELD_MS);
                held.tap();
                expect(held.hidden()).toBe(true);
                const after = setUp('c');
                after.press(PLACES.homeRow);
                after.tap();
                expect(after.hidden()).toBe(true);
            });

            it('does not leave for the next key a one-shot modifier that was held for another', () => {
                const { press, release, tap, hidden } = setUp('<Shift>c');
                press(PLACES.shift);
                tap(PLACES.homeRow);
                release(PLACES.shift);
                tap();
                expect(hidden()).toBe(false);
                // Alone, as for a click of the mouse.
                press(PLACES.shift);
                vi.advanceTimersByTime(HELD_MS);
                release(PLACES.shift);
                tap();
                expect(hidden()).toBe(false);
            });

            it('keeps a one-shot modifier after a layer key, and not after a letter', () => {
                const layer = setUp('<Shift>c');
                layer.tap(PLACES.shift);
                layer.tap(PLACES.layer);
                layer.tap();
                expect(layer.hidden()).toBe(true);
                const letter = setUp('<Shift>c');
                letter.tap(PLACES.shift);
                letter.tap(PLACES.homeRow);
                letter.tap();
                expect(letter.hidden()).toBe(false);
            });
        });

        it('counts a one-shot modifier for the next key only', () => {
            const app = setup(makeLayout({ 0: { [LETTER_INDEX]: { tap: { code: 'KC_C' } }, 7: { tap: { code: 'OSM', modifier: 'MOD_LSFT' } } } }));
            const SHIFT = { row: 1, col: 2 };
            app.model.setScreenshotShortcuts(shortcutSet(['<Shift>c']));
            app.rest(0);
            app.model.togglePin();
            app.press(SHIFT);
            app.release(SHIFT);
            take(app);
            expect(app.states.at(-1)!.visible).toBe(false);
            vi.advanceTimersByTime(SCREENSHOT_MS);
            take(app);
            expect(app.states.at(-1)!.visible).toBe(true);
        });

        it('also with the modifiers of other keys, and with nothing when it is switched off', () => {
            const app = setup(makeLayout({ 0: { [LETTER_INDEX]: { tap: { code: 'KC_PSCR' } }, 7: { tap: { code: 'KC_LSFT' } } } }));
            const SHIFT = { row: 1, col: 2 };
            app.model.setScreenshotShortcuts(shortcutSet(['<Shift>Print']));
            app.rest(0);
            app.model.togglePin();
            take(app);
            expect(app.states.at(-1)!.visible).toBe(true);
            app.press(SHIFT);
            take(app);
            expect(app.states.at(-1)!.visible).toBe(false);
            app.release(SHIFT);
            vi.advanceTimersByTime(SCREENSHOT_MS);
            take(app);
            expect(app.states.at(-1)!.visible).toBe(true);
            app.model.setScreenshotShortcuts(new Set());
            app.press(SHIFT);
            take(app);
            expect(app.states.at(-1)!.visible).toBe(true);
        });
    });

    describe('with a key to see a hidden layer', () => {
        const rules = { ...DEFAULT_RULES, quietLayers: { test1: [2] }, peekKeys: { test1: LETTER_INDEX }, peekMs: 3000 };
        const onLayer = (layer: number, extra: Partial<typeof rules> = {}) => {
            const app = setup();
            app.model.setRules({ ...rules, ...extra });
            app.rest(0);
            app.hold(layer);
            vi.advanceTimersByTime(1000);
            return app;
        };

        it('shows it for a while, counted from the last press', () => {
            const { press, release, seen } = onLayer(2);
            expect(seen()).toEqual([]);
            press();
            release();
            expect(seen()).toEqual(['Practice']);
            vi.advanceTimersByTime(2900);
            press();
            release();
            vi.advanceTimersByTime(2999);
            expect(seen()).toEqual([]);
            vi.advanceTimersByTime(1);
            expect(seen()).toEqual([null]);
        });

        it('hides when the layer changes, and does not come back with it', () => {
            const { press, letGo, hold, seen } = onLayer(2);
            press();
            letGo(0);
            expect(seen()).toEqual(['Practice', null]);
            hold(2);
            vi.advanceTimersByTime(1000);
            expect(seen()).toEqual([]);
        });

        it('does nothing on the base layer, nor on the ones that show on their own', () => {
            const app = onLayer(0);
            app.press();
            expect(app.seen()).toEqual([]);
            const other = onLayer(3);
            expect(other.seen()).toEqual(['Symbols']);
            other.press();
            other.letGo(0);
            vi.advanceTimersByTime(300);
            expect(other.seen()).toEqual([null]);
        });

        it('shows a layer that is turned on to stay', () => {
            const app = setup();
            app.model.setRules(rules);
            app.rest(0);
            app.rest(2);
            app.press();
            expect(app.seen()).toEqual(['Practice']);
        });

        it('shows it with a key that would take a screenshot only if it was held', () => {
            const app = setup(makeLayout({ 0: { [LETTER_INDEX]: { tap: { code: 'KC_A' }, hold: { code: 'KC_PSCR' } } } }));
            app.model.setRules(rules);
            app.model.setScreenshotShortcuts(shortcutSet(['Print']));
            app.rest(0);
            app.hold(2);
            app.press();
            expect(app.seen()).toEqual(['Practice']);
            vi.advanceTimersByTime(HELD_MS);
            expect(app.states.at(-1)).toMatchObject({ visible: false, atOnce: true });
        });

        it('works for every layer when none shows on its own', () => {
            const { press, seen } = onLayer(3, { showOnHold: false } as Partial<typeof rules>);
            press();
            expect(seen()).toEqual(['Symbols']);
        });

        it('leaves other keys, and other layouts, alone', () => {
            const { press, seen } = onLayer(2);
            press({ row: 1, col: 2 });
            expect(seen()).toEqual([]);
            const other = onLayer(2, { peekKeys: { other: LETTER_INDEX } } as unknown as Partial<typeof rules>);
            other.press();
            expect(other.seen()).toEqual([]);
        });

        it('ends when the overlay is unpinned, and for a screenshot', () => {
            const { model, press, release, seen } = onLayer(2);
            model.togglePin();
            press();
            release();
            model.togglePin();
            expect(seen()).toEqual(['Practice', null]);
            const app = setup(makeLayout({ 0: { 7: { tap: { code: 'KC_PSCR' } } } }));
            app.model.setRules(rules);
            app.model.setScreenshotShortcuts(shortcutSet(['Print']));
            app.rest(0);
            app.hold(2);
            app.press();
            app.press({ row: 1, col: 2 });
            vi.advanceTimersByTime(SCREENSHOT_MS * 2);
            expect(app.seen()).toEqual(['Practice', null]);
        });

        it('does not show it with a key that takes a screenshot', () => {
            const app = setup(makeLayout({ 0: { [LETTER_INDEX]: { tap: { code: 'KC_PSCR' } } } }));
            app.model.setRules(rules);
            app.model.setScreenshotShortcuts(shortcutSet(['Print']));
            app.rest(0);
            app.hold(2);
            app.press();
            expect(app.states.at(-1)).toMatchObject({ visible: false, atOnce: true });
        });

        it('keeps the keyboard unplugged from showing it', () => {
            const { model, press, seen } = onLayer(2);
            press();
            model.setStatus(INITIAL_STATUS, { state: 'none' } as LayoutStatus);
            expect(seen()).toEqual(['Practice', null]);
        });
    });

    it('tells which keys click', () => {
        const { model, rest } = setup(makeLayout({ 0: { [LETTER_INDEX]: { tap: { code: 'KC_MS_BTN1' } } } }));
        rest(0);
        expect(model.clicks({ ...LETTER, down: true })).toBe(true);
        expect(model.clicks({ row: 1, col: 2, down: true })).toBe(false);
    });
});
