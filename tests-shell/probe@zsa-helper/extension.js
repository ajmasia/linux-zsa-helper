// Checks the window of the app from inside an isolated GNOME Shell. Started by tests-shell/run.sh.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const APP = GLib.getenv('PROBE_APP');
const OUT = GLib.getenv('PROBE_OUT');
const KEYBOARD = `${OUT}/keyboard`;
const APP_ID = 'dev.ajmasia.ZsaHelper';

const lines = [];
const log = line => {
    lines.push(line);
    GLib.file_set_contents(`${OUT}/result.txt`, `${lines.join('\n')}\n`);
};
const check = (name, ok) => log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (resolve(), GLib.SOURCE_REMOVE)));

async function until(predicate, ms = 5000) {
    for (let waited = 0; waited < ms; waited += 50) {
        const value = predicate();
        if (value) {
            return value;
        }
        await wait(50);
    }
    return null;
}

const windows = () => global.get_window_actors().map(actor => actor.meta_window).filter(w => w.title === 'ZSA Helper');

function launch() {
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
    launcher.setenv('ZSA_FAKE_KEYBOARD', KEYBOARD, true);
    launcher.set_stdout_file_path(`${OUT}/app.log`);
    launcher.set_stderr_file_path(`${OUT}/app.err`);
    const app = launcher.spawnv(['gjs', '-m', APP]);
    app.running = true;
    app.wait_async(null, () => (app.running = false));
    return app;
}

async function screenshot(name) {
    const stream = Gio.File.new_for_path(`${OUT}/${name}.png`).replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Promise((resolve, reject) =>
        new Shell.Screenshot().screenshot(false, stream, (source, result) => {
            try {
                resolve(source.screenshot_finish(result));
            } catch (e) {
                reject(e);
            }
        }),
    );
    stream.close(null);
}

async function run() {
    Main.overview.hide();
    await wait(500);

    GLib.file_set_contents(KEYBOARD, 'none');
    const app = launch();
    check('the window opens', await until(() => windows().length === 1, 10000));
    for (const state of ['none', 'voyager', 'flashed', 'denied', 'moonlander']) {
        GLib.file_set_contents(KEYBOARD, state);
        await wait(700);
        await screenshot(state);
    }

    windows()[0].delete(global.get_current_time());
    check('closing the window hides it', await until(() => windows().length === 0));
    await wait(300);
    check('closing the window leaves the app running', app.running);

    const second = launch();
    check('opening the app again shows the window', await until(() => windows().length === 1));
    check('the second start ends by itself', await until(() => !second.running));
    check('the first one is still running', app.running && windows().length === 1);

    Gio.DBus.session.call(APP_ID, `/${APP_ID.replaceAll('.', '/')}`, 'org.gtk.Actions', 'Activate',
        new GLib.Variant('(sava{sv})', ['quit', [], {}]), null, Gio.DBusCallFlags.NONE, -1, null, null);
    check('quitting ends the app', await until(() => !app.running));
    app.force_exit();
}

export default class {
    enable() {
        wait(1500).then(run).catch(e => log(`FAIL ${e}\n${e.stack}`)).finally(() => log('DONE'));
    }

    disable() {}
}
