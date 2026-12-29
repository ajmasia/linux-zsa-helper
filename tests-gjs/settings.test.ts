import Gio from 'gi://Gio';
import { baseLayersOf, chooseBaseLayer, choosePeekKey, chooseScreen, chosenScreen, lookOf, openSettings, peekKeysOf, placeOf, resetPlace, restingLayersOf, rulesOf, saveDrop, setQuietLayers, setRestingLayers, TOP_BAR_STYLES, topBarOf } from '../src/app/settings.js';
import { DEFAULT_RULES } from '../src/core/overlay/model.js';
import { DEFAULT_PLACE, POSITIONS } from '../src/core/overlay/placement.js';
import { DEFAULT_LOOK } from '../src/core/overlay/scene.js';
import { describe, expect, it } from './harness.js';

describe('openSettings', () => {
    it('lights up pressed keys unless told otherwise', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        expect(settings.get_boolean('light-pressed-keys')).toBe(true);
        settings.set_boolean('light-pressed-keys', false);
        expect(settings.get_boolean('light-pressed-keys')).toBe(false);
    });

    it('starts with the values of the design', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        expect(rulesOf(settings)).toEqual(DEFAULT_RULES);
        expect(lookOf(settings)).toEqual(DEFAULT_LOOK);
        expect(placeOf(settings, [])).toEqual(DEFAULT_PLACE);
    });

    it('chooses the base layer of each layout, and goes back to the automatic one', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        chooseBaseLayer(settings, 'aOa9o', 0);
        chooseBaseLayer(settings, 'other', 2);
        chooseBaseLayer(settings, 'other', 3);
        expect(rulesOf(settings).baseLayers).toEqual({ aOa9o: 0, other: 3 });
        chooseBaseLayer(settings, 'other', null);
        expect(baseLayersOf(settings)).toEqual({ aOa9o: 0 });
    });

    it('keeps where the overlay was dropped, and its screen only if it is another', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        const screen = { connector: 'DP-2', vendor: 'DEL', product: 'U27', serial: '1', name: 'Dell', primary: false };
        saveDrop(settings, { x: 0.25, y: 0 }, null);
        expect(placeOf(settings, [screen])).toEqual({ ...DEFAULT_PLACE, position: 'custom', spot: { x: 0.25, y: 0 } });
        saveDrop(settings, { x: 1, y: 1 }, screen);
        expect(placeOf(settings, [screen])).toEqual({ position: 'custom', spot: { x: 1, y: 1 }, inUse: false, connector: 'DP-2' });
        resetPlace(settings);
        expect(placeOf(settings, []).position).toBe('bottom-center');
        expect(chosenScreen(settings)).toBe('in-use');
    });

    it('keeps a key for each layout to see a hidden layer', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        choosePeekKey(settings, 'aOa9o', 0);
        choosePeekKey(settings, 'other', 51);
        expect(rulesOf(settings).peekKeys).toEqual({ aOa9o: 0, other: 51 });
        choosePeekKey(settings, 'other', null);
        expect(peekKeysOf(settings)).toEqual({ aOa9o: 0 });
    });

    it('brings back the base layer unless told otherwise, and remembers it', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        expect(settings.get_boolean('bring-back-base-layer')).toBe(true);
        expect(restingLayersOf(settings)).toEqual({});
        const layers = { aOa9o: { index: 4, title: 'Sym+Num' }, other: { index: 0, title: '' } };
        setRestingLayers(settings, layers);
        expect(restingLayersOf(settings)).toEqual(layers);
    });

    it('takes every position, and nothing else', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        for (const position of [...POSITIONS, 'custom']) {
            settings.set_string('position', position);
            expect(placeOf(settings, []).position).toBe(position);
        }
        const [, allowed] = settings.settingsSchema.get_key('position').get_range().recursiveUnpack() as [string, string[]];
        expect(allowed.sort()).toEqual([...POSITIONS, 'custom'].sort());
    });

    it('shows the icon alone in the top bar, and takes the other styles', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        expect(topBarOf(settings)).toBe('icon');
        const [, allowed] = settings.settingsSchema.get_key('top-bar').get_range().recursiveUnpack() as [string, string[]];
        expect(allowed.sort()).toEqual([...TOP_BAR_STYLES].sort());
    });

    it('remembers the screen, and forgets it for the main one and the one in use', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        const screen = { connector: 'DP-1', vendor: 'DEL', product: 'U2520D', serial: 'A', name: 'Dell' };
        chooseScreen(settings, screen);
        expect(chosenScreen(settings)).toEqual(screen);
        expect(placeOf(settings, [{ ...screen, connector: 'DP-2', primary: false }]).connector).toBe('DP-2');
        expect(placeOf(settings, []).inUse).toBe(false);
        for (const kind of ['main', 'in-use'] as const) {
            chooseScreen(settings, kind);
            expect(chosenScreen(settings)).toBe(kind);
            expect(placeOf(settings, [{ ...screen, primary: true }])).toEqual({ ...DEFAULT_PLACE, inUse: kind === 'in-use', connector: 'DP-1' });
        }
    });

    it('keeps the quiet layers of each layout', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        setQuietLayers(settings, { aOa9o: [7], other: [1, 2] });
        expect(rulesOf(settings).quietLayers).toEqual({ aOa9o: [7], other: [1, 2] });
    });
});
