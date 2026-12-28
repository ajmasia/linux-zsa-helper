import Gio from 'gi://Gio';
import { chooseScreen, chosenScreen, lookOf, openSettings, placeOf, rulesOf, setQuietLayers, TOP_BAR_STYLES, topBarOf } from '../src/app/settings.js';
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

    it('takes every position, and nothing else', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        for (const position of POSITIONS) {
            settings.set_string('position', position);
            expect(placeOf(settings, []).position).toBe(position);
        }
        const [, allowed] = settings.settingsSchema.get_key('position').get_range().recursiveUnpack() as [string, string[]];
        expect(allowed.sort()).toEqual([...POSITIONS].sort());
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
            expect(placeOf(settings, [{ ...screen, primary: true }])).toEqual({ position: 'bottom-center', inUse: kind === 'in-use', connector: 'DP-1' });
        }
    });

    it('keeps the quiet layers of each layout', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        setQuietLayers(settings, { aOa9o: [7], other: [1, 2] });
        expect(rulesOf(settings).quietLayers).toEqual({ aOa9o: [7], other: [1, 2] });
    });
});
