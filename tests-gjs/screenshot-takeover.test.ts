import Gio from 'gi://Gio';
import { ScreenshotTakeover } from '../src/app/screenshot-takeover.js';
import { openSettings } from '../src/app/settings.js';
import { describe, expect, it } from './harness.js';

const SHELL = 'org.gnome.shell.keybindings';
const MEDIA = 'org.gnome.settings-daemon.plugins.media-keys';
const OTHER = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom0/';
const OURS = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/zsa-helper-screenshot/';
const installed = (id: string) => Gio.SettingsSchemaSource.get_default()?.lookup(id, true);

describe('ScreenshotTakeover', () => {
    if (!installed(SHELL) || !installed(`${MEDIA}.custom-keybinding`)) {
        it('does nothing without GNOME', () => {
            const settings = openSettings(Gio.memory_settings_backend_new());
            const takeover = new ScreenshotTakeover(settings, 'command');
            expect(takeover.available).toBe(false);
            takeover.take();
            takeover.giveBack();
            expect(settings.get_string('taken-shortcut')).toBe('');
        });
        return;
    }

    const setup = (command: string | null = 'zsa-helper --screenshot') => {
        const backend = Gio.memory_settings_backend_new();
        const settings = openSettings(backend);
        const shell = Gio.Settings.new_with_backend(SHELL, backend);
        const media = Gio.Settings.new_with_backend(MEDIA, backend);
        const custom = Gio.Settings.new_with_backend_and_path(`${MEDIA}.custom-keybinding`, backend, OURS);
        const tool = () => shell.get_strv('show-screenshot-ui');
        const list = () => media.get_strv('custom-keybindings');
        return { backend, settings, shell, media, custom, tool, list, create: () => new ScreenshotTakeover(settings, command, backend, () => {}) };
    };

    it('takes the shortcut and gives it back as it was', () => {
        const { settings, shell, media, custom, tool, list, create } = setup();
        media.set_strv('custom-keybindings', [OTHER]);
        const takeover = create();
        takeover.take();
        expect(tool()).toEqual([]);
        expect(list()).toEqual([OTHER, OURS]);
        expect([custom.get_string('binding'), custom.get_string('command')]).toEqual(['Print', 'zsa-helper --screenshot']);
        takeover.giveBack();
        expect(tool()).toEqual(['Print']);
        expect(shell.get_user_value('show-screenshot-ui')).toBe(null);
        expect(list()).toEqual([OTHER]);
        expect(custom.get_string('binding')).toBe('');
        expect(settings.get_string('taken-shortcut')).toBe('');
    });

    it('goes on after ending without giving it back', () => {
        const { tool, list, create } = setup();
        create().take();
        const again = create();
        again.take();
        expect(tool()).toEqual([]);
        expect(list()).toEqual([OURS]);
        again.giveBack();
        expect(tool()).toEqual(['Print']);
        expect(list()).toEqual([]);
    });

    it('takes only the first shortcut, and respects what the user changes meanwhile', () => {
        const { shell, custom, tool, create } = setup();
        shell.set_strv('show-screenshot-ui', ['<Super>s', 'Print']);
        const takeover = create();
        takeover.take();
        expect(tool()).toEqual(['Print']);
        custom.set_string('binding', '<Super>x');
        takeover.take();
        expect(custom.get_string('binding')).toBe('<Super>x');
        takeover.giveBack();
        expect(tool()).toEqual(['<Super>x', 'Print']);
    });

    it('leaves GNOME alone without a shortcut to take, or without being installed', () => {
        const none = setup();
        none.shell.set_strv('show-screenshot-ui', []);
        none.create().take();
        none.create().giveBack();
        expect(none.list()).toEqual([]);
        expect(none.tool()).toEqual([]);
        const notInstalled = setup(null);
        expect(notInstalled.create().available).toBe(false);
        notInstalled.create().take();
        expect(notInstalled.tool()).toEqual(['Print']);
    });

    it('gives back what an installed app left taken', () => {
        const { settings, tool, list, backend, create } = setup();
        create().take();
        new ScreenshotTakeover(settings, null, backend, () => {}).take();
        expect(tool()).toEqual(['Print']);
        expect(list()).toEqual([]);
    });
});
