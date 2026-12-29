import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layoutFromOryxJson } from '../src/core/layout/from-oryx.js';
import type { Layout } from '../src/core/layout/model.js';
import { BaseLayerMemory, type RememberedLayers } from '../src/core/overlay/base-layer-memory.js';
import { DEFAULT_RULES, OverlayModel } from '../src/core/overlay/model.js';
import type { Scheduler } from '../src/core/scheduler.js';
import { INITIAL_STATUS, type KeyboardStatus, type LayoutStatus } from '../src/core/status.js';
import { readJsonFixture } from './helpers.js';

const scheduler: Scheduler = {
    schedule: (callback, delayMs) => setTimeout(callback, delayMs),
    cancel: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
const LAYER_KEY = { row: 5, col: 0 };

/**
 * With the overlay model, which finds the layer the keyboard rests on. The sample has layers 0 to 7: 2 and 3 are
 * only held with a key, 6 is the one of the Navigator, and 1, 4, 5 and 7 can be turned on to stay.
 */
function setup() {
    const real = layoutFromOryxJson(readJsonFixture('oryx-graphql-aOa9o-m57ozV.json'));
    let layout: Layout = real;
    let loaded = true;
    let status: KeyboardStatus = INITIAL_STATUS;
    let saved: RememberedLayers = {};
    const asked: number[] = [];
    const store = { read: () => saved, write: (layers: RememberedLayers) => void (saved = layers) };
    let onReturn = (layer: number): void => void asked.push(layer);
    const create = () => new BaseLayerMemory(store, layer => onReturn(layer));
    let memory = create();
    const layoutStatus = (): LayoutStatus =>
        loaded ? { state: 'loaded', layout, source: 'cache', refreshError: null, notSaved: null } : { state: 'loading', layout: null };
    const remember = () => memory.update(status, layoutStatus(), model.resting);
    const model = new OverlayModel(scheduler, () => {}, remember);
    const update = (change: Partial<KeyboardStatus> = {}) => {
        status = { ...status, ...change };
        model.setStatus(status, layoutStatus());
        remember();
    };
    const wait = (ms = 1000) => void vi.advanceTimersByTime(ms);
    const report = (layer: number) => {
        memory.layerTold();
        update({ layer });
    };
    return {
        asked, model, wait, report, update,
        rest(layer: number) {
            report(layer);
            wait();
        },
        /** In the order the keyboard answers. Older firmware does not say the layer. */
        connect({ id = real.layoutId, revision = real.revisionId, on = 0 as number | null, protocol = 6 } = {}) {
            status = INITIAL_STATUS;
            update({ device: 'connected', protocol });
            update({ firmware: `${id}/${revision}`, oryxFirmware: true });
            if (on !== null) {
                report(on);
            }
        },
        unplug() {
            status = INITIAL_STATUS;
            update({ device: 'searching' });
        },
        press: () => model.handleKey({ ...LAYER_KEY, down: true }),
        release() {
            model.handleKey({ ...LAYER_KEY, down: false });
            wait(5);
        },
        load(isLoaded: boolean) {
            loaded = isLoaded;
        },
        /** The computer woke up. The keyboard is paired again later, on the same connection. */
        wake() {
            memory.resumed();
            model.forgetKeys();
            update({ protocol: 6 });
        },
        flash(titles: string[], { autoMouse, oneShot, tapToggle }: { autoMouse?: number; oneShot?: number; tapToggle?: number } = {}) {
            const keys = [{ code: 'OSL', layer: oneShot }, { code: 'TT', layer: tapToggle }]
                .flatMap(({ code, layer }) => (layer === undefined ? [] : [{ tap: { code, layer } }]));
            layout = {
                ...real,
                layers: titles.map((title, index) => ({ index, title, keys })),
                navigators: [{ side: 'right', kind: 'trackpad', automouseLayer: autoMouse }],
            };
        },
        restart: () => (memory = create()),
        enable: (enabled: boolean) => (memory.enabled = enabled),
        onReturn: (callback: (layer: number) => void) => (onReturn = callback),
    };
}

/** A keyboard that rested on layer 4 and was unplugged. */
function rested() {
    const test = setup();
    test.connect();
    test.rest(4);
    expect(test.asked).toEqual([]);
    test.unplug();
    return test;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('BaseLayerMemory', () => {
    it('brings back the layer once per connection', () => {
        const { connect, rest, asked } = rested();
        connect();
        expect(asked).toEqual([4]);
        rest(4);
        rest(0);
        expect(asked).toEqual([4]);
    });

    it('remembers after restarting the app', () => {
        const { restart, connect, asked } = rested();
        restart();
        connect();
        expect(asked).toEqual([4]);
    });

    it('respects going back to the first layer', () => {
        const { connect, rest, unplug, asked } = setup();
        connect();
        rest(4);
        rest(0);
        unplug();
        connect();
        expect(asked).toEqual([]);
    });

    it('respects the layer the keyboard is on', () => {
        const { connect, wait, unplug, asked } = rested();
        connect({ on: 7 });
        wait();
        expect(asked).toEqual([]);
        unplug();
        connect();
        expect(asked).toEqual([7]);
    });

    it('does not lose the layer when the keyboard ignores the command', () => {
        const { connect, wait, unplug, rest, asked } = rested();
        connect();
        wait(5000);
        unplug();
        connect();
        expect(asked).toEqual([4, 4]);
        // From here on the user decides.
        rest(4);
        rest(0);
        unplug();
        connect();
        expect(asked).toEqual([4, 4]);
    });

    // Layer 1 can also be turned on to stay.
    it.each([1, 2])('does not lose it either when layer %i is held after that', layer => {
        const { connect, press, release, rest, unplug, asked } = rested();
        connect();
        press();
        rest(layer);
        release();
        rest(0);
        unplug();
        connect();
        expect(asked).toEqual([4, 4]);
    });

    it('brings back the layer after suspending, when the keyboard lost its power but not its connection', () => {
        const { connect, rest, wait, wake, report, asked } = setup();
        connect();
        rest(4);
        for (const times of [1, 2]) {
            wake();
            wait();
            report(0);
            expect(asked).toEqual(Array.from({ length: times }, () => 4));
            rest(4);
        }
    });

    it('does nothing after suspending when the keyboard goes on where it was', () => {
        const { connect, rest, wake, asked } = setup();
        connect();
        rest(4);
        wake();
        rest(4);
        rest(0);
        wake();
        rest(0);
        expect(asked).toEqual([]);
    });

    it('does not take the layer from before suspending for a use of the keyboard while its layout loads', () => {
        const { load, connect, rest, wait, wake, update, asked } = rested();
        load(false);
        connect({ on: 4 });
        wait();
        wake();
        rest(0);
        load(true);
        update();
        expect(asked).toEqual([4]);
    });

    it('waits for a layer that is held while the keyboard is paired again', () => {
        const { connect, rest, wait, wake, press, report, release, asked } = setup();
        connect();
        rest(4);
        wake();
        press();
        rest(1);
        report(1);
        wait();
        expect(asked).toEqual([]);
        release();
        report(0);
        expect(asked).toEqual([4]);
    });

    it('remembers a layer that stays after some taps', () => {
        const { flash, connect, rest, unplug, asked } = setup();
        flash(['Base', 'Num', 'Tapped'], { tapToggle: 2 });
        connect();
        rest(2);
        unplug();
        connect();
        expect(asked).toEqual([2]);
    });

    it('forgets held layers and the one of the Navigator', () => {
        const { connect, press, release, rest, unplug, asked } = setup();
        connect();
        rest(4);
        press();
        rest(1);
        release();
        rest(4);
        rest(6);
        unplug();
        connect();
        expect(asked).toEqual([4]);
    });

    it('waits for the layout', () => {
        const { load, connect, wait, update, asked } = rested();
        load(false);
        connect();
        wait(2000);
        expect(asked).toEqual([]);
        load(true);
        update();
        expect(asked).toEqual([4]);
    });

    it('does not interrupt a keyboard used before its layout loads', () => {
        const { load, connect, rest, update, asked } = rested();
        load(false);
        connect();
        rest(7);
        rest(0);
        load(true);
        update();
        expect(asked).toEqual([]);
    });

    // For example, moving the Navigator while the app opens at login.
    it.each([true, false])('waits for a temporary layer to end (layout loaded at first: %s)', loaded => {
        const { load, connect, wait, update, report, asked } = rested();
        load(loaded);
        connect({ on: 6 });
        wait();
        load(true);
        update();
        expect(asked).toEqual([]);
        report(0);
        expect(asked).toEqual([4]);
    });
});

// The keyboard does not tell about keys that were already pressed when it connected.
describe('BaseLayerMemory, connecting while the keyboard is in use', () => {
    it.each([true, false])('waits for a layer held since before connecting (layout loaded at first: %s)', loaded => {
        const { load, connect, wait, update, release, report, unplug, asked } = rested();
        load(loaded);
        connect({ on: 2 });
        wait();
        load(true);
        update();
        release();
        report(0);
        expect(asked).toEqual([4]);
        unplug();
        connect();
        expect(asked).toEqual([4, 4]);
    });

    it.each([true, false])('never remembers a layer held since before connecting (layout loaded at first: %s)', loaded => {
        const { load, connect, wait, update, report, rest, unplug, asked } = rested();
        load(loaded);
        connect({ on: 2 });
        wait();
        load(true);
        update();
        // The Navigator, over it, comes and goes.
        report(6);
        rest(2);
        // The connection ends with the key still held.
        unplug();
        connect();
        expect(asked).toEqual([4]);
    });

    it('does not count a one-shot layer used before the layout loads', () => {
        const { flash, connect, rest, unplug, load, update, asked } = setup();
        flash(['Base', 'Num', 'Once'], { oneShot: 2 });
        connect();
        rest(1);
        unplug();
        load(false);
        connect();
        rest(2);
        rest(0);
        load(true);
        update();
        expect(asked).toEqual([1]);
    });

    it('respects a keyboard used before its layout loads with the Navigator on', () => {
        const { load, connect, rest, update, report, asked } = rested();
        load(false);
        connect();
        rest(7);
        rest(0);
        rest(6);
        load(true);
        update();
        report(0);
        expect(asked).toEqual([]);
    });

    it('changes nothing when a letter held since before connecting is let go', () => {
        const { connect, wait, release, rest, unplug, asked } = setup();
        connect({ on: 7 });
        wait();
        release();
        wait();
        rest(0);
        expect(asked).toEqual([]);
        unplug();
        connect();
        expect(asked).toEqual([]);
    });

    it.each([4, 5])('leaves alone firmware that does not say its layer (protocol %i)', protocol => {
        const { connect, wait, press, rest, release, asked } = rested();
        connect({ on: null, protocol });
        wait(60000);
        press();
        rest(1);
        release();
        rest(0);
        expect(asked).toEqual([]);
    });

    it('waits for the layout of the flashed revision', () => {
        const { connect, wait, rest, unplug, asked } = rested();
        connect({ revision: 'newer' });
        wait();
        expect(asked).toEqual([]);
        rest(3);
        unplug();
        connect();
        expect(asked).toEqual([4]);
    });

    it('does not lose the layer when asking for it fails at once', () => {
        const { load, connect, wait, onReturn, unplug, update, asked } = rested();
        load(false);
        connect();
        wait();
        onReturn(unplug);
        load(true);
        update();
        onReturn(layer => void asked.push(layer));
        connect();
        expect(asked).toEqual([4]);
    });
});

describe('BaseLayerMemory, with other layouts and settings', () => {
    it('keeps each layout apart', () => {
        const { connect, wait, unplug, asked } = rested();
        // The layout of the last keyboard is still there when another one connects.
        connect({ id: 'other' });
        wait();
        expect(asked).toEqual([]);
        unplug();
        connect();
        expect(asked).toEqual([4]);
    });

    it('follows a layer that moves in another revision', () => {
        const { flash, connect, asked } = rested();
        flash(['Base', 'Num', 'Nav']);
        connect();
        expect(asked).toEqual([1]);
    });

    it.each([[['Base', 'Nav']], [['Base', 'Nav', 'SymL', 'SymR', 'Numbers']], [['Base', 'Num', 'Num']]])(
        'leaves the keyboard alone without that layer (%j)', titles => {
            const { flash, connect, asked } = rested();
            flash(titles);
            connect();
            expect(asked).toEqual([]);
        });

    it('never turns on a layer that is now of the Navigator', () => {
        const { flash, connect, asked } = rested();
        flash(['Base', 'Num'], { autoMouse: 1 });
        connect();
        expect(asked).toEqual([]);
    });

    it('can be switched off', () => {
        const { enable, connect, rest, asked } = rested();
        enable(false);
        connect();
        expect(asked).toEqual([]);
        // Switching it on does not move a keyboard in use.
        enable(true);
        rest(0);
        expect(asked).toEqual([]);
    });

    it('does not depend on the base layer chosen for the overlay', () => {
        const { model, connect, rest, unplug, asked } = setup();
        model.setRules({ ...DEFAULT_RULES, baseLayers: { aOa9o: 2 } });
        connect();
        rest(4);
        unplug();
        connect();
        expect(asked).toEqual([4]);
    });
});
