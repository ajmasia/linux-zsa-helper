import Gio from 'gi://Gio';
import { openSettings } from '../src/app/settings.js';
import { describe, expect, it } from './harness.js';

describe('openSettings', () => {
    it('lights up pressed keys unless told otherwise', () => {
        const settings = openSettings(Gio.memory_settings_backend_new());
        expect(settings.get_boolean('light-pressed-keys')).toBe(true);
        settings.set_boolean('light-pressed-keys', false);
        expect(settings.get_boolean('light-pressed-keys')).toBe(false);
    });
});
