import GLib from 'gi://GLib';
import { Autostart } from '../src/app/autostart.js';
import { describe, expect, it } from './harness.js';

const APP = 'org.example.App';

function setup(exec: string | null = 'example-app') {
    const root = GLib.dir_make_tmp('zsa-helper-autostart-XXXXXX');
    const install = (command: string) =>
        GLib.file_set_contents(`${root}/data/applications/${APP}.desktop`, `[Desktop Entry]\nType=Application\nName=Example\nExec=${command}\nStartupNotify=true\n`);
    GLib.mkdir_with_parents(`${root}/data/applications`, 0o700);
    if (exec) {
        install(exec);
    }
    const file = `${root}/config/autostart/${APP}.desktop`;
    const read = () => new TextDecoder().decode(GLib.file_get_contents(file)[1]);
    return { autostart: new Autostart(APP, `${root}/config/autostart`, [`${root}/none`, `${root}/data`]), install, file, read };
}

describe('Autostart', () => {
    it('is off until it is switched on, and starts in the background', () => {
        const { autostart, read } = setup();
        expect([autostart.available, autostart.enabled]).toEqual([true, false]);
        autostart.enabled = true;
        expect(autostart.enabled).toBe(true);
        expect(read().includes('\nExec=example-app --background\n')).toBe(true);
        expect(read().includes('\nName=Example\n')).toBe(true);
    });

    it('goes away when it is switched off', () => {
        const { autostart, file } = setup();
        autostart.enabled = false;
        autostart.enabled = true;
        autostart.enabled = false;
        expect([autostart.enabled, GLib.file_test(file, GLib.FileTest.EXISTS)]).toEqual([false, false]);
    });

    it('needs the app to be installed', () => {
        const { autostart } = setup(null);
        expect(autostart.available).toBe(false);
        autostart.refresh();
        expect(autostart.enabled).toBe(false);
    });

    it('follows the command of a new version', () => {
        const { autostart, install, read } = setup();
        autostart.enabled = true;
        install('/new/example-app');
        autostart.refresh();
        expect(read().includes('\nExec=/new/example-app --background\n')).toBe(true);
    });

    it('respects an entry switched off by another tool', () => {
        const { autostart, file, read } = setup();
        autostart.enabled = true;
        GLib.file_set_contents(file, `${read()}X-GNOME-Autostart-enabled=false\n`);
        expect(autostart.enabled).toBe(false);
        autostart.refresh();
        expect(autostart.enabled).toBe(false);
        autostart.enabled = true;
        expect(autostart.enabled).toBe(true);
    });
});
