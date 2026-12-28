import Gio from 'gi://Gio';
import { lookOf, openSettings, rulesOf, setQuietLayers } from '../src/app/settings.js';
import { DEFAULT_RULES } from '../src/core/overlay/model.js';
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
    });

    it('keeps the quiet layers of each layout', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        setQuietLayers(settings, { aOa9o: [7], other: [1, 2] });
        expect(rulesOf(settings).quietLayers).toEqual({ aOa9o: [7], other: [1, 2] });
    });
});
