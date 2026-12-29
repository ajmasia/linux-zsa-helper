import Gio from 'gi://Gio';
import { ScreenshotShortcuts } from '../src/app/screenshot-shortcuts.js';
import { describe, expect, it } from './harness.js';

const MEDIA = 'org.gnome.settings-daemon.plugins.media-keys';
const PATH = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom0/';
const installed = (id: string) => Gio.SettingsSchemaSource.get_default()?.lookup(id, true);

describe('ScreenshotShortcuts', () => {
    // A computer without GNOME, as the one that runs the tests of the repository, has none.
    if (!installed('org.gnome.shell.keybindings') || !installed(`${MEDIA}.custom-keybinding`)) {
        it('tells the ones that GNOME starts with when it cannot read them', () => {
            let told: string[] = [];
            new ScreenshotShortcuts(found => (told = found), Gio.memory_settings_backend_new()).start();
            expect([...told].sort()).toEqual(['<Alt>Print', '<Shift>Print', 'Print']);
        });
        return;
    }

    it('tells the ones of GNOME, and their changes', () => {
        const backend = Gio.memory_settings_backend_new();
        let told: string[] = [];
        const shortcuts = new ScreenshotShortcuts(found => (told = found), backend);
        shortcuts.start();
        expect([...told].sort()).toEqual(['<Alt>Print', '<Shift>Print', 'Print']);
        Gio.Settings.new_with_backend('org.gnome.shell.keybindings', backend).set_strv('show-screenshot-ui', ['<Super>s']);
        expect([...told].sort()).toEqual(['<Alt>Print', '<Shift>Print', '<Super>s']);
    });

    it('tells the ones that the user added for other tools, while they are listed', () => {
        const backend = Gio.memory_settings_backend_new();
        let told: string[] = [];
        const shortcuts = new ScreenshotShortcuts(found => (told = found), backend);
        shortcuts.start();
        const custom = Gio.Settings.new_with_backend_and_path(`${MEDIA}.custom-keybinding`, backend, PATH);
        const media = Gio.Settings.new_with_backend(MEDIA, backend);
        media.set_strv('custom-keybindings', [PATH, 'not a path', '//']);
        custom.set_string('binding', '<Shift><Super>c');
        custom.set_string('command', 'terminal');
        expect(told.includes('<Shift><Super>c')).toBe(false);
        custom.set_string('command', 'flatpak run app --screenshot=INTERACTIVE');
        expect(told.includes('<Shift><Super>c')).toBe(true);
        media.set_strv('custom-keybindings', []);
        expect(told.includes('<Shift><Super>c')).toBe(false);
    });
});
