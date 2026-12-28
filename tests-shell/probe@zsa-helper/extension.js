// Checks the app from inside an isolated GNOME Shell. Started by tests-shell/run.sh.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const APP = GLib.getenv('PROBE_APP');
const TARGET = GLib.getenv('PROBE_TARGET');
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

function quit() {
    Gio.DBus.session.call(APP_ID, `/${APP_ID.replaceAll('.', '/')}`, 'org.gtk.Actions', 'Activate',
        new GLib.Variant('(sava{sv})', ['quit', [], {}]), null, Gio.DBusCallFlags.NONE, -1, null, null);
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

/** The colour of a point of the overlay, in the logical pixels of its drawing. */
async function colorAt(x, y) {
    const frame = overlay().get_frame_rect();
    const [color] = await new Promise((resolve, reject) => {
        const shot = new Shell.Screenshot();
        shot.pick_color(frame.x + x, frame.y + y, (_source, result) => {
            try {
                resolve(shot.pick_color_finish(result).slice(-1));
            } catch (e) {
                reject(e);
            }
        });
    });
    return color;
}
const isBlue = ({ red, blue }) => blue > 200 && red < 120;
const isGreen = ({ red, green, blue }) => green > 200 && red < 150 && blue < 190;

/** Changes a setting of the app, as its switch does. */
function set(key, value) {
    const schemas = `${GLib.path_get_dirname(APP)}/../src/schemas`;
    Gio.Subprocess.new(['gsettings', '--schemadir', schemas, 'set', APP_ID, key, value], Gio.SubprocessFlags.NONE).wait(null);
}

async function checkWindow() {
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

    quit();
    check('quitting ends the app', await until(() => !app.running));
    app.force_exit();
}

const OVERLAY_SIZE = { width: 926, height: 376 };
const overlay = () => global.get_window_actors().map(actor => actor.meta_window).find(w => w.title === 'ZSA Helper overlay');
const near = (a, b) => Math.abs(a - b) <= 2;

/** Lines like `line` that a test window has written. */
const written = (name, line) => {
    const [, bytes] = GLib.file_get_contents(`${OUT}/${name}.log`);
    return new TextDecoder().decode(bytes).split('\n').filter(l => l === line).length;
};

function openTarget(name) {
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
    launcher.setenv('GDK_BACKEND', name, true);
    launcher.set_stdout_file_path(`${OUT}/${name}.log`);
    return launcher.spawnv(['gjs', '-m', TARGET, name]);
}

/** Sets the scale of each monitor, as the settings of GNOME do. */
async function setScales(scales) {
    const call = (method, args) =>
        new Promise((resolve, reject) =>
            Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig',
                method, args, null, Gio.DBusCallFlags.NONE, -1, null, (bus, result) => {
                    try {
                        resolve(bus.call_finish(result));
                    } catch (e) {
                        reject(e);
                    }
                }),
        );
    const [serial, monitors] = (await call('GetCurrentState', null)).recursiveUnpack();
    let x = 0;
    const logical = monitors.map(([[connector], modes], i) => {
        const [id, width, , , , supported] = modes[0];
        const scale = supported.reduce((best, s) => (Math.abs(s - scales[i]) < Math.abs(best - scales[i]) ? s : best));
        const monitor = [x, 0, scale, 0, i === 0, [[connector, id, {}]]];
        x += Math.round(width / scale);
        return monitor;
    });
    await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, 1, logical, {}]));
    await wait(700);
}

async function checkOverlay() {
    const scales = GLib.getenv('PROBE_SCALES').split(',').map(Number);
    if (scales.some(s => s !== 1)) {
        await setScales(scales);
    }
    // It tells X11 apps the scale. GNOME starts it, but there is no whole session here.
    const settings = Gio.Subprocess.new(['/usr/libexec/gsd-xsettings'], Gio.SubprocessFlags.NONE);
    await wait(700);

    const seat = Clutter.get_default_backend().get_default_seat();
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const typist = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const now = () => GLib.get_monotonic_time();
    const click = async (x, y) => {
        pointer.notify_absolute_motion(now(), x, y);
        await wait(120);
        pointer.notify_button(now(), 1, Clutter.ButtonState.PRESSED);
        await wait(40);
        pointer.notify_button(now(), 1, Clutter.ButtonState.RELEASED);
        await wait(250);
    };
    const type = async () => {
        typist.notify_keyval(now(), Clutter.KEY_a, Clutter.KeyState.PRESSED);
        await wait(40);
        typist.notify_keyval(now(), Clutter.KEY_a, Clutter.KeyState.RELEASED);
        await wait(200);
    };

    GLib.file_set_contents(KEYBOARD, 'voyager');
    const app = launch();
    const main = await until(() => windows()[0], 10000);
    await wait(700);
    main.delete(global.get_current_time());

    const targets = {};
    const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
    const processes = ['wayland', 'x11'].map(openTarget);
    for (const name of ['wayland', 'x11']) {
        targets[name] = await until(() => global.get_window_actors().map(actor => actor.meta_window).find(w => w.title === name), 8000);
    }
    await wait(500);
    // Under the whole overlay, at the bottom of the main screen.
    const point = [area.x + area.width / 2, area.y + area.height - 48 - OVERLAY_SIZE.height / 2];
    for (const window of Object.values(targets)) {
        window.move_resize_frame(true, area.x, area.y, area.width, area.height);
        await wait(300);
    }
    targets.wayland.activate(global.get_current_time());
    await wait(400);
    await click(...point);
    check('control: a click without the overlay arrives', written('wayland', 'click') === 1);
    check('the overlay is hidden on the base layer', !overlay());

    GLib.file_set_contents(KEYBOARD, 'hold');
    const window = await until(overlay);
    check('the overlay shows while a layer is held', window);
    await wait(500);
    const { x, y, width, height } = window.get_frame_rect();
    check(`it is at the bottom centre of the main screen (${x},${y} ${width}x${height})`,
        near(x, area.x + (area.width - OVERLAY_SIZE.width) / 2) && near(y, area.y + area.height - OVERLAY_SIZE.height - 48) &&
        near(width, OVERLAY_SIZE.width) && near(height, OVERLAY_SIZE.height));
    check('the focus stays where it was', global.display.focus_window === targets.wayland);

    const isAbove = other => {
        const order = global.get_window_actors().map(actor => actor.meta_window);
        return order.indexOf(overlay()) > order.indexOf(other);
    };
    for (const [name, target] of Object.entries(targets)) {
        target.activate(global.get_current_time());
        await wait(400);
        const clicks = written(name, 'click');
        await type();
        await click(...point);
        check(`it stays above a ${name} window in use`, global.display.focus_window === target && isAbove(target));
        check(`typing goes on in the ${name} window`, written(name, 'press') === 1);
        check(`clicks go through to the ${name} window`, written(name, 'click') === clicks + 1);
    }
    await screenshot('overlay');

    // The corners of the key that holds the layer, and the light of the one of Caps Lock.
    const held = [18 + 5 * 56 + 10, 42 + 4.5 * 56 + 6];
    check('the key that is down is lit', isBlue(await colorAt(...held)));
    check('the light of Caps Lock is on', isGreen(await colorAt(18 + 42, 42 + 3.5 * 56 + 8)));
    set('light-pressed-keys', 'false');
    await wait(400);
    check('its light can be switched off', !isBlue(await colorAt(...held)));

    targets.wayland.make_fullscreen();
    targets.wayland.activate(global.get_current_time());
    await wait(700);
    check('it shows over a full-screen app', isAbove(targets.wayland));
    targets.wayland.unmake_fullscreen();
    const workspaces = global.workspace_manager;
    workspaces.append_new_workspace(true, global.get_current_time());
    await wait(600);
    check('it shows on every workspace', overlay()?.get_compositor_private().visible);
    workspaces.get_workspace_by_index(0).activate(global.get_current_time());
    await wait(400);
    check('it is not in Alt+Tab', !global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null).includes(overlay()));

    GLib.file_set_contents(KEYBOARD, 'release');
    check('it hides after letting go', await until(() => !overlay(), 2000));
    set('light-pressed-keys', 'true');
    GLib.file_set_contents(KEYBOARD, 'suspend');
    await wait(400);
    GLib.file_set_contents(KEYBOARD, 'hold');
    const again = await until(overlay);
    await wait(300);
    check('a key whose release was lost while suspending is not lit', again && isBlue(await colorAt(...held)) && !isBlue(await colorAt(18 + 10, 42 + 1.5 * 56 + 6)));
    check('it shows again in the same place', again && near(again.get_frame_rect().x, x) && near(again.get_frame_rect().y, y));

    quit();
    check('it goes away with the app', await until(() => !app.running && !overlay()));
    app.force_exit();
    settings.force_exit();
    processes.forEach(process => process.force_exit());
}

async function checkWithoutXWayland() {
    GLib.file_set_contents(KEYBOARD, 'voyager');
    const app = launch();
    check('the window opens', await until(() => windows().length === 1, 10000));
    const message = 'Overlay: It cannot be shown: it needs XWayland, which is not available';
    check('the window says that the overlay cannot be shown', await until(() => written('app', message) > 0));
    await screenshot('no-xwayland');
    GLib.file_set_contents(KEYBOARD, 'hold');
    await wait(500);
    check('the app goes on without the overlay', app.running && !overlay());
    quit();
    check('quitting ends the app', await until(() => !app.running));
    app.force_exit();
}

async function run() {
    Main.overview.hide();
    await wait(500);
    await { window: checkWindow, overlay: checkOverlay, 'no-xwayland': checkWithoutXWayland }[GLib.getenv('PROBE_CHECK')]();
}

export default class {
    enable() {
        wait(1500).then(run).catch(e => log(`FAIL ${e}\n${e.stack}`)).finally(() => log('DONE'));
    }

    disable() {}
}
