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

/** The app that the others started after it talk to. */
let running = null;

function launch(...args) {
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
    launcher.setenv('ZSA_FAKE_KEYBOARD', KEYBOARD, true);
    launcher.setenv('ZSA_FAKE_COMMAND', `gjs -m ${GLib.path_get_dirname(APP)}/../src/main.js --screenshot`, true);
    if (!running?.running) {
        // What an earlier start wrote would be read again. One more start of the same app writes nothing.
        GLib.unlink(`${OUT}/app.log`);
        launcher.set_stdout_file_path(`${OUT}/app.log`);
    }
    launcher.set_stderr_file_path(`${OUT}/app.err`);
    const app = launcher.spawnv(['gjs', '-m', APP, ...args]);
    app.running = true;
    running = running?.running ? running : app;
    app.wait_async(null, () => (app.running = false));
    app.endedWell = () => !app.running && app.get_if_exited() && app.get_exit_status() === 0;
    return app;
}

function activate(action) {
    Gio.DBus.session.call(APP_ID, `/${APP_ID.replaceAll('.', '/')}`, 'org.gtk.Actions', 'Activate',
        new GLib.Variant('(sava{sv})', [action, [], {}]), null, Gio.DBusCallFlags.NONE, -1, null, null);
}
const quit = () => activate('quit');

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
    GLib.file_set_contents(`${KEYBOARD}-page`, 'status');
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
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
}

/**
 * Takes a screenshot with the tool of GNOME, by its key, `lead` milliseconds after the keyboard tells the app
 * about it. Answers whether the overlay is in it.
 */
async function overlayInScreenshot(typist, lead) {
    const ui = Main.screenshotUI;
    const before = overlay().get_frame_rect();
    const at = GLib.get_monotonic_time() + 60000;
    GLib.file_set_contents(`${KEYBOARD}-key`, `${at} 6 11`);
    await wait(40);
    while (GLib.get_monotonic_time() < at);
    if (lead) {
        await wait(lead);
    }
    typist.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Print, Clutter.KeyState.PRESSED);
    await wait(30);
    typist.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Print, Clutter.KeyState.RELEASED);
    await until(() => ui.visible && ui._stageScreenshot.get_content());
    await wait(300);
    const pixels = await new Promise(resolve =>
        Shell.Screenshot.composite_to_stream(ui._stageScreenshot.get_content().get_texture(), 0, 0, -1, -1, 1, null, 0, 0, 1,
            Gio.MemoryOutputStream.new_resizable(), (_source, result) => resolve(Shell.Screenshot.composite_to_stream_finish(result))));
    ui.close(true);
    await wait(300);
    // The dark panel, between its edge and the first keys, over the background of the test.
    const [x, y] = [before.x + before.width / 2, before.y + before.height / 2];
    const place = y * pixels.get_rowstride() + x * pixels.get_n_channels();
    const colour = Array.from(pixels.get_pixels().slice(place, place + 3));
    return colour.every(value => value < 60);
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

/** The screens that are on, side by side, as the settings of GNOME do: their place in the list, their scale, and which is the main one. */
async function setScreens(screens) {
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
    monitors.sort(([[a]], [[b]]) => a.localeCompare(b));
    let x = 0;
    const logical = screens.map(({ index, scale: wanted, main }) => {
        const [[connector], modes] = monitors[index];
        const [id, width, , , , supported] = modes[0];
        const scale = supported.reduce((best, s) => (Math.abs(s - wanted) < Math.abs(best - wanted) ? s : best));
        const monitor = [x, 0, scale, 0, main, [[connector, id, {}]]];
        x += Math.round(width / scale);
        return monitor;
    });
    await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, 1, logical, {}]));
    await wait(1200);
    return monitors;
}
const setScales = scales => setScreens(scales.map((scale, index) => ({ index, scale, main: index === 0 })));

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

const now = () => GLib.get_monotonic_time();

/** What the checks of the shortcut need: the dialog of GNOME, a mouse and the keys. */
function shortcutTools() {
    GLib.spawn_command_line_sync('dbus-update-activation-environment WAYLAND_DISPLAY DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE');
    const seat = Clutter.get_default_backend().get_default_seat();
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const typist = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const click = async (x, y) => {
        pointer.notify_absolute_motion(now(), x, y);
        await wait(150);
        pointer.notify_button(now(), 1, Clutter.ButtonState.PRESSED);
        await wait(40);
        pointer.notify_button(now(), 1, Clutter.ButtonState.RELEASED);
        await wait(250);
    };
    const press = async (...keys) => {
        for (const key of keys) {
            typist.notify_keyval(now(), key, Clutter.KeyState.PRESSED);
            await wait(40);
        }
        for (const key of keys.reverse()) {
            typist.notify_keyval(now(), key, Clutter.KeyState.RELEASED);
            await wait(40);
        }
        await wait(200);
    };
    /** Once it has its place: before that, a click on it would go to the corner of the screen. */
    const dialog = () => global.get_window_actors().filter(actor => actor.mapped).map(actor => actor.meta_window)
        .find(w => w.title === 'Add Keyboard Shortcuts' && w.get_frame_rect().x > 0);
    return { click, press, dialog };
}

const says = text => until(() => written('app', `Pin the overlay: ${text}`) > 0);

async function checkShortcut() {
    const { click, press, dialog } = shortcutTools();
    const shortcut = () => press(Clutter.KEY_Super_L, Clutter.KEY_Alt_L, Clutter.KEY_k);
    GLib.file_set_contents(KEYBOARD, 'voyager');
    let app = launch();
    const question = await until(dialog, 10000);
    check('the desktop asks for the shortcut', question);
    await wait(700);
    const frame = question.get_frame_rect();
    await click(frame.x + frame.width - 37, frame.y + 22);
    check('the window shows the keys', await says('Alt+Super+K'));
    await screenshot('shortcut');

    const target = openTarget('wayland');
    const other = await until(() => global.get_window_actors().map(actor => actor.meta_window).find(w => w.title === 'wayland'), 8000);
    await wait(500);
    other.activate(global.get_current_time());
    check('control: another app has the focus and there is no overlay', await until(() => global.display.focus_window === other) && !overlay());
    await shortcut();
    check('the shortcut pins the overlay on the base layer from another app', await until(overlay));
    check('the other app does not get its key', written('wayland', 'press') === 0 && global.display.focus_window === other);
    await wait(300);
    await screenshot('pinned');
    await shortcut();
    check('the shortcut unpins it', await until(() => !overlay()));

    activate('change-shortcut');
    const change = await until(dialog, 8000);
    check('the desktop asks for other keys', change);
    await wait(700);
    const { x, y, width } = change.get_frame_rect();
    await click(x + width - 40, y + 157);
    await wait(700);
    // The desktop asks if its own window may take every key, and then waits for them.
    await press(Clutter.KEY_Return);
    await wait(600);
    await press(Clutter.KEY_Control_L, Clutter.KEY_F9);
    await wait(500);
    await click(x + width - 90, y + 22);
    await wait(700);
    await click(x + width - 37, y + 22);
    check('the window shows the new keys', await says('Ctrl+F9'));
    await shortcut();
    await wait(300);
    check('the old keys do nothing', !overlay());
    await press(Clutter.KEY_Control_L, Clutter.KEY_F9);
    check('the new keys pin the overlay', await until(overlay));

    // The process that holds the keys, found on the bus of this shell: the one of the real session is never touched.
    const daemon = (method, name) => Gio.DBus.session.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', method,
        new GLib.Variant('(s)', [name]), null, Gio.DBusCallFlags.NONE, -1, null).recursiveUnpack()[0];
    const end = name => GLib.spawn_command_line_sync(`kill ${daemon('GetConnectionUnixProcessID', name)}`);
    for (const name of ['org.freedesktop.impl.portal.desktop.gnome', 'org.freedesktop.portal.Desktop']) {
        end(name);
        await wait(3000);
        await press(Clutter.KEY_Control_L, Clutter.KEY_F9);
        check(`the keys go on working when ${name} ends`, await until(() => !overlay()) && !dialog());
        await press(Clutter.KEY_Control_L, Clutter.KEY_F9);
        await until(overlay);
    }
    end('org.gnome.ScreenSaver');
    await wait(1000);

    // Not through the service of the screen saver: calling it would start it.
    Main.screenShield.activate(false);
    check('a pinned overlay goes away with the screen locked', await until(() => Main.screenShield.active && !overlay()));
    Main.screenShield.deactivate(false);
    check('it is back once the screen is unlocked', await until(() => !Main.screenShield.active && overlay()));

    quit();
    await until(() => !app.running);
    app = launch();
    await until(() => windows().length === 1, 10000);
    check('it does not ask on the next start', await says('Ctrl+F9') && !dialog());
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
    target.force_exit();
}

async function checkPreferences() {
    const { click, dialog } = shortcutTools();
    GLib.file_set_contents(KEYBOARD, 'voyager');
    const app = launch('--background');
    const question = await until(dialog, 10000);
    await wait(700);
    const frame = question.get_frame_rect();
    await click(frame.x + 45, frame.y + 22);
    check('started in the background, it shows no window', app.running && windows().length === 0);
    const again = launch('--background');
    await until(() => !again.running, 8000);
    await wait(300);
    check('nor does it when it is already running', !again.running && windows().length === 0);
    launch();
    check('opening it shows the window', await until(() => windows().length === 1, 8000));
    check('it has the tabs of macOS, in its order', await until(() => written('app', 'Tabs: General, Layers, Appearance, Status') > 0));
    check('it tells the base layer', await until(() => written('app', 'Base layer: Main') > 0));
    GLib.file_set_contents(KEYBOARD, 'rest');
    check('and the new one when it changes', await until(() => written('app', 'Base layer: Nav') > 0));
    GLib.file_set_contents(KEYBOARD, 'release');
    await wait(1000);
    const [, version] = GLib.file_get_contents(`${GLib.path_get_dirname(GLib.getenv('PROBE_APP'))}/../src/version`);
    const number = new TextDecoder().decode(version).trim();
    check(`it tells its version, ${number}`, number !== '' && await until(() => written('app', `Version: ${number}`) > 0));
    // There is no extension for the icon here.
    check('it can quit the app, as there is no icon in the top bar', await until(() => written('app', 'Quit: shown') > 0));
    for (const page of ['general', 'layers', 'status', 'appearance']) {
        check(`the overlay is hidden before the page ${page}`, !overlay());
        GLib.file_set_contents(`${KEYBOARD}-page`, page);
        await wait(700);
        await screenshot(page);
    }
    check('it shows with the page of its look', await until(overlay));
    const slide = async (title, value) => {
        GLib.file_set_contents(`${KEYBOARD}-slide`, `${title}\n${value}`);
        await wait(500);
    };
    await slide('Size', 0.7);
    check('the slider changes its size at once', near(overlay().get_frame_rect().width, OVERLAY_SIZE.width * 0.7));
    await slide('Size', 1);
    const settings = windows()[0];
    settings.minimize();
    check('it goes when the window is minimized', await until(() => !overlay(), 2000));
    settings.unminimize();
    settings.activate(global.get_current_time());
    check('and comes back with it', await until(overlay));
    const target = openTarget('wayland');
    const other = await until(() => global.get_window_actors().map(actor => actor.meta_window).find(w => w.title === 'wayland'), 8000);
    await until(() => other.get_compositor_private()?.mapped);
    await wait(700);
    other.activate(global.get_current_time());
    check('it goes while another app is in use', await until(() => global.display.focus_window === other && !overlay(), 2000));
    settings.activate(global.get_current_time());
    await until(overlay);
    target.force_exit();
    settings.delete(global.get_current_time());
    check('and goes with the window', await until(() => !overlay()));

    const hold = async () => {
        GLib.file_set_contents(KEYBOARD, 'hold');
        const shown = await until(overlay, 1000);
        await wait(400);
        return shown;
    };
    const release = async () => {
        GLib.file_set_contents(KEYBOARD, 'release');
        await until(() => !overlay(), 2000);
    };
    const size = () => {
        const { width, height } = overlay().get_frame_rect();
        return [width, height];
    };
    const sized = scale => near(size()[0], OVERLAY_SIZE.width * scale) && near(size()[1], OVERLAY_SIZE.height * scale);
    check('control: the overlay shows at its own size', await hold() && sized(1));
    set('scale', '1.5');
    await wait(500);
    check('it changes its size at once', sized(1.5));
    const { x, y, width, height } = overlay().get_frame_rect();
    const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
    check('it stays at the bottom centre', near(x + width / 2, area.x + area.width / 2) && near(y + height, area.y + area.height - 48));
    set('scale', '1.0');
    await wait(500);

    // Inside the panel, away from the keys.
    const panel = async () => {
        const { red, green, blue } = await colorAt(300, 20);
        return `${red},${green},${blue}`;
    };
    const before = await panel();
    set('opacity', '0.3');
    await wait(500);
    check('it changes its opacity at once', await panel() !== before);
    set('opacity', '1.0');
    await wait(500);
    const opaque = await panel();
    set('keys-only', 'true');
    await wait(500);
    check('it hides the panel at once', await panel() !== opaque);
    await screenshot('keys-only');
    await release();

    const turn = async title => {
        GLib.file_set_contents(`${KEYBOARD}-switch`, title);
        await wait(500);
    };
    await turn('Nav');
    check('a quiet layer does not show the overlay', !await hold());
    await turn('Nav');
    check('it shows once the layer is not quiet', await until(overlay, 2000));
    await release();
    const entry = `${GLib.get_user_config_dir()}/autostart/${APP_ID}.desktop`;
    const exists = () => GLib.file_test(entry, GLib.FileTest.EXISTS);
    const off = !exists();
    await turn('Open at login');
    check('opening at login is off, and can be switched on', off && exists());
    await turn('Open at login');
    check('and off again', !exists());
    const folder = GLib.path_get_dirname(entry);
    const usual = () => written('app', 'Open at login: In the background, without this window');
    GLib.chmod(folder, 0o500);
    await turn('Open at login');
    check('the window tells that it could not be changed', !exists() && await until(() => written('app', 'Open at login: It could not be changed') > 0));
    GLib.chmod(folder, 0o700);
    const seen = usual();
    await turn('Open at login');
    check('and no longer does once it works', exists() && await until(() => usual() > seen));
    set('show-on-hold', 'false');
    await wait(300);
    check('it can stop showing on its own', !await hold());
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
}

/** Whether it is where it should, whole and with its own size. */
const isAt = (screen, vertical, horizontal) => {
    const area = Main.layoutManager.getWorkAreaForMonitor(screen);
    const { x, y, width, height } = overlay().get_frame_rect();
    const left = { left: 48, center: (area.width - width) / 2, right: area.width - width - 48 }[horizontal];
    const top = { top: 48, bottom: area.height - height - 48 }[vertical];
    const right = near(width, OVERLAY_SIZE.width) && near(height, OVERLAY_SIZE.height) && near(x, area.x + left) && near(y, area.y + top);
    if (!right) {
        log(`it is at ${x},${y} ${width}x${height}; the free area is ${area.x},${area.y} ${area.width}x${area.height}`);
    }
    return right;
};

/** The overlay on the screen of the pointer, while it is not told which one that is. */
async function checkScreenInUse() {
    const scales = GLib.getenv('PROBE_SCALES').split(',').map(Number);
    const settings = Gio.Subprocess.new(['/usr/libexec/gsd-xsettings'], Gio.SubprocessFlags.NONE);
    await setScales(scales);
    const seat = Clutter.get_default_backend().get_default_seat();
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    // Without a keyboard, no window knows that it is in use.
    seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const point = async screen => {
        const { x, y, width, height } = Main.layoutManager.monitors[screen];
        pointer.notify_absolute_motion(now(), x + width / 3, y + height / 3);
        await wait(150);
    };
    GLib.file_set_contents(KEYBOARD, 'voyager');
    const app = launch();
    const main = await until(() => windows()[0], 10000);
    await wait(1000);
    main.delete(global.get_current_time());
    const target = openTarget('wayland');
    const other = await until(() => global.get_window_actors().map(actor => actor.meta_window).find(w => w.title === 'wayland'), 8000);
    await until(() => other.get_compositor_private()?.mapped);
    await wait(700);
    other.activate(global.get_current_time());
    await wait(300);

    let focusChanges = 0;
    let fullscreenChanges = 0;
    const listeners = [
        global.display.connect('notify::focus-window', () => focusChanges++),
        global.display.connect('in-fullscreen-changed', () => fullscreenChanges++),
    ];
    const hold = async () => {
        const start = now();
        GLib.file_set_contents(KEYBOARD, 'hold');
        while (!overlay() && now() - start < 3e6) {
            await wait(5);
        }
        const took = Math.round((now() - start) / 1000);
        await wait(400);
        return took;
    };
    const release = async () => {
        GLib.file_set_contents(KEYBOARD, 'release');
        await until(() => !overlay(), 3000);
        await wait(100);
    };
    for (const screen of [0, 1, 1, 0, 1]) {
        await point(screen);
        await hold();
        check(`with the pointer on the screen ${screen}, it shows there`, isAt(screen, 'bottom', 'center'));
        await point(1 - screen);
        await wait(300);
        check('and stays there while the pointer goes to the other one', isAt(screen, 'bottom', 'center'));
        await release();
    }
    await screenshot('hidden');
    check('nothing is left behind', !global.get_window_actors().some(({ meta_window: w }) => w.title === 'ZSA Helper screen'));

    await point(1);
    GLib.file_set_contents(KEYBOARD, 'hold');
    await wait(20);
    GLib.file_set_contents(KEYBOARD, 'release');
    await wait(1000);
    check('a quick tap shows nothing', !overlay());

    set('screen', "{'connector': 'main screen'}");
    await wait(500);
    await hold();
    check('the main screen can be chosen', isAt(0, 'bottom', 'center'));
    set('screen', '{}');
    await wait(700);
    check('it goes to the one in use as soon as it is chosen', isAt(1, 'bottom', 'center'));
    await release();

    // In turns, as other programs may make the computer slower for a while.
    const times = { known: [], inUse: [] };
    for (let i = 0; i < 5; i++) {
        for (const [kind, value] of [['known', "{'connector': 'main screen'}"], ['inUse', '{}']]) {
            set('screen', value);
            await wait(200);
            times[kind].push(await hold());
            await release();
        }
    }
    const middle = values => values.toSorted((a, b) => a - b)[2];
    check(`it is not late: ${times.inUse.join(', ')} ms, and ${times.known.join(', ')} ms on a screen that is known`, middle(times.inUse) - middle(times.known) < 60);

    other.move_to_monitor(1);
    other.make_fullscreen();
    await until(() => Main.layoutManager.monitors[1].inFullscreen);
    await wait(500);
    other.activate(global.get_current_time());
    await wait(300);
    fullscreenChanges = 0;
    focusChanges = 0;
    await point(1);
    await hold();
    check('it also shows over a full-screen app, which stays so', isAt(1, 'bottom', 'center') && fullscreenChanges === 0 && Main.layoutManager.monitors[1].inFullscreen);
    await release();
    check('the focus never changes', focusChanges === 0 && global.display.focus_window === other);
    check('there are no notifications', Main.messageTray.getSources().length === 0);
    listeners.forEach(id => global.display.disconnect(id));

    // GNOME adds one after the last as soon as that one has a window.
    const { workspaceManager } = global;
    const last = workspaceManager.get_workspace_by_index(workspaceManager.nWorkspaces - 1);
    last.activate(global.get_current_time());
    await point(0);
    await wait(700);
    let workspaceChanges = 0;
    const counting = workspaceManager.connect('notify::n-workspaces', () => workspaceChanges++);
    for (let i = 0; i < 2; i++) {
        await hold();
        check('it shows on an empty workspace, whose number does not change', isAt(0, 'bottom', 'center') && workspaceManager.get_active_workspace() === last && workspaceChanges === 0);
        await release();
    }
    workspaceManager.disconnect(counting);
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();

    // Without the app, whose delays leave no time to come back while it fades out.
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_SILENCE });
    launcher.setenv('GDK_BACKEND', 'x11', true);
    const alone = launcher.spawnv(['gjs', '-m', `${GLib.path_get_dirname(APP)}/../src/overlay/main.js`]);
    const show = visible => alone.get_stdin_pipe().write_all(new TextEncoder().encode(`${JSON.stringify({
        visible, scene: null, pressed: [], locks: {}, look: { opacity: 1, scale: 1, keysOnly: false }, place: { position: 'bottom-center', inUse: true, connector: null },
    })}\n`), null);
    show(true);
    await until(overlay);
    await wait(500);
    await point(1);
    show(false);
    await wait(40);
    const fading = overlay();
    show(true);
    await wait(500);
    check('coming back while it fades out, it stays on its screen', fading && overlay() === fading && isAt(0, 'bottom', 'center'));
    show(false);
    await until(() => !overlay());
    show(true);
    await until(overlay);
    await wait(500);
    check('and goes to the one in use once it has gone', isAt(1, 'bottom', 'center'));
    alone.force_exit();
    target.force_exit();
    settings.force_exit();
}

async function checkScreens() {
    GLib.file_set_contents(KEYBOARD, 'voyager');
    const settings = Gio.Subprocess.new(['/usr/libexec/gsd-xsettings'], Gio.SubprocessFlags.NONE);
    const both = (first, second, main = 0) => setScreens([{ index: 0, scale: first, main: main === 0 }, { index: 1, scale: second, main: main === 1 }]);
    const monitors = await both(1, 1);
    const app = launch();
    check('the window opens', await until(() => windows().length === 1, 10000));
    const choose = async (title, label) => {
        GLib.file_set_contents(`${KEYBOARD}-choose`, `${title}\n${label}`);
        await wait(700);
    };
    GLib.file_set_contents(`${KEYBOARD}-page`, 'appearance');
    await wait(700);
    await screenshot('appearance');

    GLib.file_set_contents(KEYBOARD, 'hold');
    await until(overlay);
    await wait(500);

    const name = i => {
        const names = monitors.map(([[connector], , props]) => props['display-name'] ?? connector);
        return names[0] === names[1] ? `${names[i]} (${monitors[i][0][0]})` : names[i];
    };
    const line = (selected, ...rest) => `Screen: ${selected} of The one in use, Main screen, ${rest.join(', ')}`;
    const told = text => until(() => written('app', text) > 0);
    check('the window lists the screens', await told(line('The one in use', name(0), name(1))));

    const everywhere = async (screen, when) => {
        for (const vertical of ['Top', 'Bottom']) {
            for (const horizontal of ['left', 'center', 'right']) {
                await choose('Position', `${vertical} ${horizontal}`);
                check(`${when}, it goes to the ${vertical.toLowerCase()} ${horizontal}`, isAt(screen, vertical.toLowerCase(), horizontal));
            }
        }
    };
    const reset = () => new TextDecoder().decode(GLib.file_get_contents(`${OUT}/app.log`)[1]).split('\n').filter(line => line.startsWith('Reset: ')).at(-1);
    check('there is nothing to reset', reset() === 'Reset: off');
    await choose('Screen', 'Main screen');
    check('control: it is at the bottom center of the main screen', isAt(0, 'bottom', 'center'));
    await everywhere(0, 'on the main screen');
    check('the position can be reset', reset() === 'Reset: on');
    await choose('Screen', name(1));
    check('it goes to the other screen at once', isAt(1, 'bottom', 'right'));
    await screenshot('other');
    await both(1.75, 1);
    await everywhere(1, 'on the other screen, with a smaller scale');
    await both(1, 1.75);
    await everywhere(1, 'on the other screen, with a bigger scale');

    await setScreens([{ index: 0, scale: 1, main: true }]);
    check('it goes to the main screen when the chosen one is not connected', isAt(0, 'bottom', 'right'));
    const lost = monitors[1][2]['display-name'] ?? monitors[1][0][0];
    const alone = monitors[0][2]['display-name'] ?? monitors[0][0][0];
    check('the window keeps the one that is not connected', await told(line(`${lost} (not connected)`, alone, `${lost} (not connected)`)));
    await screenshot('not-connected');
    await both(1, 1);
    check('it goes back when it is connected again', isAt(1, 'bottom', 'right'));

    await choose('Screen', 'Main screen');
    check('it goes back to the main screen', isAt(0, 'bottom', 'right'));
    await both(1, 1, 1);
    check('it follows the main screen', Main.layoutManager.primaryIndex === 1 && isAt(1, 'bottom', 'right'));

    await choose('Screen', name(0));
    quit();
    await until(() => !app.running);
    GLib.file_set_contents(KEYBOARD, 'voyager');
    launch();
    await until(() => windows().length === 1, 10000);
    await wait(700);
    GLib.file_set_contents(KEYBOARD, 'hold');
    await until(overlay);
    await wait(500);
    check('it remembers the screen and the position', overlay() && isAt(0, 'bottom', 'right'));
    const press = async label => {
        GLib.file_set_contents(`${KEYBOARD}-press`, label);
        await wait(700);
    };
    const pointer = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    pointer.notify_absolute_motion(now(), Main.layoutManager.monitors[1].x + 500, 400);
    await wait(150);
    await press('Reset');
    check('the reset takes it to the bottom center of the screen in use', isAt(1, 'bottom', 'center'));
    check('and there is nothing else to reset', await until(() => reset() === 'Reset: off'));
    quit();
    check('quitting ends the app, and well', await until(running.endedWell));
    running.force_exit();
    settings.force_exit();
}

async function checkRefusedShortcut() {
    const { click, dialog } = shortcutTools();
    const refused = 'The desktop did not allow the shortcut';
    GLib.file_set_contents(KEYBOARD, 'voyager');
    let app = launch();
    const question = await until(dialog, 10000);
    await wait(700);
    const frame = question.get_frame_rect();
    await click(frame.x + 45, frame.y + 22);
    check('the window says that it was refused', await says(refused));
    await screenshot('refused');
    quit();
    await until(() => !app.running);
    app = launch();
    await until(() => windows().length === 1, 10000);
    await says(refused);
    await wait(1500);
    check('it does not ask again on the next start', written('app', `Pin the overlay: ${refused}`) > 0 && !dialog());
    activate('ask-shortcut');
    check('it asks when the user wants to', await until(dialog, 8000));
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
}

async function checkTray() {
    const APPINDICATOR = 'appindicatorsupport@rgcjonas.gmail.com';
    if (!Main.extensionManager.lookup(APPINDICATOR)) {
        log('FAIL the AppIndicator extension is not on this computer');
        return;
    }
    const pointer = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const press = async () => {
        pointer.notify_button(now(), 1, Clutter.ButtonState.PRESSED);
        await wait(30);
        pointer.notify_button(now(), 1, Clutter.ButtonState.RELEASED);
        await wait(30);
    };
    const click = async (actor, times = 1) => {
        const [x, y] = actor.get_transformed_position();
        const [width, height] = actor.get_transformed_size();
        pointer.notify_absolute_motion(now(), x + width / 2, y + height / 2);
        await wait(150);
        for (let i = 0; i < times; i++) {
            await press();
        }
        await wait(600);
    };
    const icon = () => Object.values(Main.panel.statusArea).find(area => area?._indicator?.id === APP_ID && area.visible);
    const drawn = () => icon()?._indicator.icon.name;
    /** The layer it names, which is drawn and not written. */
    const label = () => /, layer (.*)$/.exec(icon()?._indicator.accessibleName ?? '')?.[1] ?? '';
    const picture = () => icon()?._icon;
    const choose = async style => {
        GLib.file_set_contents(`${KEYBOARD}-choose`, `Show\n${style}`);
        await wait(500);
    };
    const missing = 'Show: GNOME only shows it with the extension “AppIndicator and KStatusNotifierItem Support”';
    const missed = () => written('app', missing);

    GLib.file_set_contents(KEYBOARD, 'none');
    const app = launch();
    await until(() => windows().length === 1, 10000);
    GLib.file_set_contents(`${KEYBOARD}-page`, 'appearance');
    check('without the extension, the window tells what is missing', await until(missed) && !icon());
    await wait(500);
    await screenshot('missing');
    windows()[0].delete(global.get_current_time());

    Main.extensionManager.enableExtension(APPINDICATOR);
    check('the icon appears once the extension is on', await until(icon, 10000));
    check('it is dimmed without the keyboard', await until(() => drawn() === `${APP_ID}-disconnected-symbolic`));
    await wait(700);
    await screenshot('disconnected');
    GLib.file_set_contents(KEYBOARD, 'voyager');
    check('it is not once the keyboard is connected', await until(() => drawn() === `${APP_ID}-symbolic`));
    check('it is alone', label() === '');
    const quits = () => new TextDecoder().decode(GLib.file_get_contents(`${OUT}/app.log`)[1]).split('\n').filter(line => line.startsWith('Quit: ')).at(-1);
    check('the window has no Quit button, as the icon has it', await until(() => quits() === 'Quit: not shown'));
    await wait(700);
    await screenshot('connected');

    await choose('Icon and active layer');
    const base = await until(label);
    check(`it can show the name of the layer (${base})`, base && await until(() => picture().width > 44 && drawn().endsWith('.svg')));
    const both = picture().width;
    await wait(500);
    await screenshot('layer');
    const names = new Set();
    const watching = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10, () => (names.add(label()), GLib.SOURCE_CONTINUE));
    GLib.file_set_contents(KEYBOARD, 'hold');
    await wait(60);
    GLib.file_set_contents(KEYBOARD, 'release');
    await wait(700);
    check('a quick tap does not change it', names.size === 1);
    GLib.file_set_contents(KEYBOARD, 'hold');
    const held = await until(() => label() !== base && label());
    check(`a layer that is held does (${held})`, held);
    GLib.file_set_contents(KEYBOARD, 'release');
    check('and it goes back', await until(() => label() === base));
    GLib.Source.remove(watching);
    GLib.file_set_contents(`${KEYBOARD}-switch`, held);
    await wait(500);
    GLib.file_set_contents(KEYBOARD, 'hold');
    await wait(700);
    check('a quiet layer is not named', label() === base);
    GLib.file_set_contents(KEYBOARD, 'release');
    await wait(500);

    const items = () => icon().menu._getMenuItems();
    const textOf = item => item.label?.text ?? '';
    const item = start => items().find(one => textOf(one).startsWith(start));
    const open = async () => {
        if (!icon().menu.isOpen) {
            await click(icon());
        }
        return until(() => icon().menu.isOpen);
    };
    check('a click opens the menu', await open());
    await wait(300);
    log(`the menu: ${items().map(textOf).join(' | ')}`);
    check('it has what the panel of macOS has', items().filter(({ visible }) => visible).map(textOf).join('|') ===
        'ZSA Technology Labs Voyager connected|Personal Settings, revision nlzDl9|Active layer: Main||Pin overlay|Show while a layer is active||Preferences…|Refresh Layout||Quit ZSA Helper');
    await screenshot('menu');
    /** The colour in the middle of the dot. */
    const dot = () => {
        const pixbuf = items()[0]._icon.gicon;
        const at = (pixbuf.height / 2) * pixbuf.rowstride + (pixbuf.width / 2) * pixbuf.n_channels;
        const [red, green] = pixbuf.get_pixels().slice(at, at + 2);
        return green > 150 ? 'green' : green > 80 ? 'orange' : red > 150 ? 'red' : 'none';
    };
    check('the line of the keyboard has a green dot, and no other line has one', dot() === 'green' && items().slice(1).every(one => !one._icon?.gicon));
    GLib.file_set_contents(KEYBOARD, 'denied');
    check('it is orange while the keyboard cannot be read, with the menu open', await until(() => dot() === 'orange' && textOf(items()[0]).startsWith('No permission')));
    await wait(500);
    await screenshot('menu-problem');
    GLib.file_set_contents(KEYBOARD, 'none');
    check('and red when it is not connected', await until(() => dot() === 'red' && textOf(items()[0]).startsWith('Looking')));
    await wait(500);
    await screenshot('menu-missing');
    GLib.file_set_contents(KEYBOARD, 'voyager');
    await until(() => textOf(items()[0]).endsWith('connected') && textOf(items()[2]) === 'Active layer: Main');
    await wait(300);

    const waiting = () => Shell.WindowTracker.get_default().get_startup_sequences().filter(sequence => !sequence.get_completed()).length;
    await click(item('Pin overlay'));
    check('it pins the overlay', await until(overlay));
    check('the pointer does not stay busy', waiting() === 0);
    await open();
    await wait(300);
    check('the menu tells that it is pinned', item('Pin overlay')._ornament === 2 || item('Pin overlay')._ornamentIcon?.visible);
    await click(item('Pin overlay'));
    check('and unpins it', await until(() => !overlay()));

    const target = openTarget('wayland');
    const other = await until(() => global.get_window_actors().map(actor => actor.meta_window).find(w => w.title === 'wayland'), 8000);
    // Using a window that is not on the screen yet ends the shell.
    await until(() => other.get_compositor_private()?.mapped && other.get_frame_rect().width > 0);
    await wait(700);
    const use = async () => {
        other.activate(global.get_current_time());
        await click(other.get_compositor_private());
        return global.display.focus_window === other;
    };
    check('control: another app is in use', await use());
    await open();
    await wait(300);
    await click(item('Preferences…'));
    check('it opens the preferences, with the focus', await until(() => windows().length === 1 && global.display.focus_window === windows()[0]));
    windows()[0].delete(global.get_current_time());
    await until(() => windows().length === 0);
    await use();
    await click(icon(), 2);
    check('a double click opens them too', await until(() => windows().length === 1 && global.display.focus_window === windows()[0]) && !icon().menu.isOpen);
    await wait(500);
    await screenshot('preferences');
    // Open already, under the window in use.
    await use();
    await click(icon(), 2);
    check('and brings them to the front', await until(() => global.display.focus_window === windows()[0]));
    target.force_exit();

    await choose('Active layer');
    check('it can show the layer alone', await until(() => picture()?.width > 24 && picture().width === both - 20));
    const narrow = picture()?.width;
    await wait(700);
    await screenshot('chip');
    GLib.file_set_contents(KEYBOARD, 'none');
    check('it turns into the dimmed icon without the keyboard', await until(() => picture().width === 24));
    await wait(500);
    await screenshot('chip-disconnected');
    GLib.file_set_contents(KEYBOARD, 'voyager');
    check('and back', await until(() => picture().width === narrow));
    await choose('Icon');
    check('the icon alone has its own width again', await until(() => drawn() === `${APP_ID}-symbolic` && picture().width === 16));
    check('and there is only one', await until(() => Object.values(Main.panel.statusArea).filter(area => area?._indicator?.id === APP_ID).length === 1));

    await choose('Nothing');
    check('it can be hidden', await until(() => !icon()) && app.running);
    check('the window gets its Quit button', await until(() => quits() === 'Quit: shown'));
    await choose('Icon');
    check('and shown again', await until(icon));
    const before = missed();
    Main.extensionManager.disableExtension(APPINDICATOR);
    await wait(700);
    check('it goes with the extension, and the app stays', !icon() && app.running && missed() >= before);
    Main.extensionManager.enableExtension(APPINDICATOR);
    check('and comes back with it', await until(icon, 10000));
    await wait(3000);
    check('only once', Object.values(Main.panel.statusArea).filter(area => area?._indicator?.id === APP_ID).length === 1);
    await open();
    let connections = 0;
    const listening = Gio.DBus.session.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged', null, null, Gio.DBusSignalFlags.NONE,
        (_bus, _sender, _path, _interface, _name, details) => {
            const [name, before] = details.recursiveUnpack();
            connections += name.startsWith(':') && before === '' ? 1 : 0;
        });
    await click(item('Quit ZSA Helper'));
    check('it quits the app, and well', await until(app.endedWell));
    await wait(300);
    Gio.DBus.session.signal_unsubscribe(listening);
    check(`the icon does not start again while the app ends (${connections})`, connections === 0);
    check('the icon goes with the app', await until(() => !icon()));
    app.force_exit();
}

/**
 * The overlay is the first X11 app of a new desktop, as at login, and has many changes in its first moments. It froze in 1 of
 * each 10 desktops, so run this check many times after a change in how its window is made.
 */
async function checkFirstStart() {
    // It tells X11 apps the scale.
    const settings = Gio.Subprocess.new(['/usr/libexec/gsd-xsettings'], Gio.SubprocessFlags.NONE);
    await wait(500);
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_SILENCE });
    launcher.setenv('GDK_BACKEND', 'x11', true);
    launcher.setenv('GSK_RENDERER', 'cairo', true);
    const alone = launcher.spawnv(['gjs', '-m', `${GLib.path_get_dirname(APP)}/../src/overlay/main.js`]);
    const show = (visible, scale) => alone.get_stdin_pipe().write_all(new TextEncoder().encode(`${JSON.stringify({
        visible, scene: null, pressed: [], locks: {}, look: { opacity: 1, scale, keysOnly: false }, place: { position: 'bottom-center', connector: null },
    })}\n`), null);
    show(true, 1);
    check('the overlay shows', await until(overlay));
    for (const [i, scale] of [0.7, 0.8, 0.9, 1].entries()) {
        await wait(i * 5);
        show(true, scale);
    }
    show(false, 1);
    check('and hides, after changes in its first moments', await until(() => !overlay(), 2000));
    show(true, 1);
    check('and shows again', await until(overlay, 2000));
    alone.force_exit();
    settings.force_exit();
}

/** The extension loses a change of the icon that comes while it reads the one before: the keyboard, and then its layer. */
async function checkTrayStart() {
    const icons = () => Object.values(Main.panel.statusArea).filter(area => area?._indicator?.id === APP_ID && area.visible);
    Main.extensionManager.enableExtension('appindicatorsupport@rgcjonas.gmail.com');
    await wait(1000);
    GLib.file_set_contents(KEYBOARD, 'voyager');
    const width = () => icons()[0]?._icon.width ?? 0;
    const right = style => (style === 'icon' ? icons()[0]?._indicator.icon.name === `${APP_ID}-symbolic` : width() > 24);
    let missing = 0;
    let stall = false;
    const start = async (style, delay, limit, stalls = false) => {
        set('top-bar', style);
        GLib.file_set_contents(KEYBOARD, 'none');
        GLib.setenv('ZSA_FAKE_ANSWER_MS', String(delay), true);
        const app = launch('--background');
        if (!await until(() => width() > 0, 5000)) {
            missing++;
        }
        await wait(500);
        stall = stalls;
        GLib.file_set_contents(KEYBOARD, 'voyager');
        const shown = await until(() => right(style), limit);
        quit();
        await until(() => !app.running && icons().length === 0);
        return shown;
    };
    for (const style of ['icon', 'icon-and-layer', 'layer']) {
        const stuck = [];
        for (const delay of [20, 30, 40, 50, 80, 150]) {
            if (!await start(style, delay, 1300)) {
                stuck.push(delay);
            }
        }
        check(`${style}: it shows whenever the keyboard tells its layer (stuck with ${stuck.join(', ') || 'none'} ms)`, stuck.length === 0);
    }
    check('the icon was there in each start', missing === 0);
    // A busy desktop, as at login, gets the change and the first repetition together, and loses both.
    const notices = Gio.DBus.session.signal_subscribe(null, 'org.kde.StatusNotifierItem', 'NewIcon', null, null, Gio.DBusSignalFlags.NONE, () => {
        if (stall) {
            stall = false;
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 45, () => {
                GLib.usleep(700 * 1000);
                return GLib.SOURCE_REMOVE;
            });
        }
    });
    check('and also when the desktop stops for a moment', await start('layer', 30, 5000, true) && !stall);
    Gio.DBus.session.signal_unsubscribe(notices);
}

/** Without power, the keyboard forgets the layer it rests on. */
async function checkBaseLayer() {
    const asked = () => written('app', 'Asked for the layer 4');
    const plugAgain = async () => {
        const gone = written('app', 'Keyboard: Not connected; waiting for it');
        GLib.file_set_contents(KEYBOARD, 'none');
        await until(() => written('app', 'Keyboard: Not connected; waiting for it') > gone);
        GLib.file_set_contents(KEYBOARD, 'voyager');
    };
    GLib.file_set_contents(KEYBOARD, 'voyager');
    let app = launch();
    await until(() => written('app', 'Base layer: Main') > 0, 10000);
    GLib.file_set_contents(KEYBOARD, 'rest-last');
    check('control: the keyboard rests on another layer', await until(() => written('app', 'Base layer: Sym+Num') > 0) && asked() === 0);
    await plugAgain();
    check('plugged in again, its layer is turned on', await until(() => asked() === 1));
    let shown = false;
    for (let i = 0; i < 20; i++) {
        shown ||= Boolean(overlay());
        await wait(50);
    }
    check('only once, and without showing the overlay', asked() === 1 && !shown);
    GLib.file_set_contents(KEYBOARD, 'suspend-off');
    check('and again when it lost its power while the computer was suspended', await until(() => asked() === 2));
    await wait(500);
    quit();
    await until(() => !app.running);
    GLib.file_set_contents(KEYBOARD, 'voyager');
    app = launch();
    check('it is remembered after quitting', await until(() => asked() === 1, 10000));
    await wait(500);
    GLib.file_set_contents(`${KEYBOARD}-page`, 'general');
    GLib.file_set_contents(`${KEYBOARD}-switch`, 'Bring back the base layer');
    await wait(700);
    await screenshot('general');
    await plugAgain();
    await wait(1500);
    check('switched off, the keyboard is left alone', asked() === 1);

    GLib.file_set_contents(`${KEYBOARD}-page`, 'layers');
    GLib.file_set_contents(`${KEYBOARD}-choose`, 'Base layer\nNav');
    check('with another base layer, the overlay shows on the one the keyboard rests on', !overlay() && await until(overlay));
    check('and the window tells it', await until(() => written('app', 'Base layer: Nav') > 0));
    GLib.file_set_contents(KEYBOARD, 'rest');
    check('it hides on the chosen one', await until(() => !overlay(), 2000));
    await screenshot('layers');
    GLib.file_set_contents(`${KEYBOARD}-choose`, 'Base layer\nAutomatic');
    await wait(500);
    GLib.file_set_contents(KEYBOARD, 'rest-last');
    await wait(1000);
    check('and automatic, it follows the keyboard again', !overlay() && await until(() => written('app', 'Base layer: Sym+Num') > 0));
    check('nothing of it asks the keyboard for a layer', asked() === 1);
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
}

async function checkScreenshots() {
    const typist = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    GLib.file_set_contents(KEYBOARD, 'voyager');
    const app = launch('--background');
    await wait(3000);
    GLib.file_set_contents(KEYBOARD, 'hold');
    await until(overlay);
    await wait(400);
    set('hide-for-screenshots', 'false');
    await wait(400);
    check('control: switched off, it is in the screenshot', await overlayInScreenshot(typist, 20));
    check('and it stays', overlay());
    set('hide-for-screenshots', 'true');
    await wait(400);
    // GNOME takes it at once: with less than 2 ms the overlay is still there.
    check('it is not in the screenshot when the keyboard tells the key before', !(await overlayInScreenshot(typist, 20)));
    await wait(3500);
    check('the layer does not show again until it changes', !overlay());
    GLib.file_set_contents(KEYBOARD, 'release');
    await wait(400);
    GLib.file_set_contents(KEYBOARD, 'hold');
    check('and then it does', await until(overlay));
    await wait(400);
    // The user may have other keys for it.
    const keys = new Gio.Settings({ schemaId: 'org.gnome.shell.keybindings' });
    keys.set_strv('show-screenshot-ui', ['<Super>F12']);
    await wait(400);
    GLib.file_set_contents(`${KEYBOARD}-key`, '0 6 11');
    await wait(400);
    check('a key that takes no screenshot does not hide it', overlay());
    keys.reset('show-screenshot-ui');
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
}

async function checkDrag() {
    const scales = GLib.getenv('PROBE_SCALES').split(',').map(Number);
    await setScales(scales);
    const settings = Gio.Subprocess.new(['/usr/libexec/gsd-xsettings'], Gio.SubprocessFlags.NONE);
    await wait(700);
    const pointer = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const move = (x, y) => pointer.notify_absolute_motion(now(), x, y);
    const button = state => pointer.notify_button(now(), 1, state);
    /** Takes the overlay by its middle and moves it that much. `meanwhile` runs before letting it go. */
    const drag = async (dx, dy, meanwhile = async () => {}) => {
        const { x, y, width, height } = overlay().get_frame_rect();
        const from = [x + width / 2, y + height / 2];
        move(...from);
        await wait(150);
        button(Clutter.ButtonState.PRESSED);
        await wait(60);
        for (let i = 1; i <= 10; i++) {
            move(from[0] + (dx * i) / 10, from[1] + (dy * i) / 10);
            await wait(20);
        }
        await wait(100);
        await meanwhile();
        button(Clutter.ButtonState.RELEASED);
        await wait(700);
    };
    const frame = () => overlay().get_frame_rect();
    const isNear = ({ x, y }, [wantedX, wantedY]) => Math.abs(x - wantedX) <= 3 && Math.abs(y - wantedY) <= 3;

    GLib.file_set_contents(KEYBOARD, 'voyager');
    const target = openTarget('wayland');
    const behind = await until(() => global.get_window_actors().map(actor => actor.meta_window).find(w => w.title === 'wayland'), 8000);
    const area = Main.layoutManager.getWorkAreaForMonitor(0);
    behind.move_resize_frame(true, area.x, area.y, area.width, area.height);
    move(area.x + 100, area.y + 100);
    let app = launch('--background');
    await wait(2500);
    behind.activate(global.get_current_time());
    GLib.file_set_contents(KEYBOARD, 'hold');
    await until(overlay);
    await wait(500);
    const first = frame();
    await drag(-100, -100);
    check('control: it does not move unless it is switched on', isNear(frame(), [first.x, first.y]));
    const clicks = written('wayland', 'click');

    set('move-by-dragging', 'true');
    await wait(400);
    // As from the window of the app: GNOME does not look again for what takes the clicks until the pointer leaves the window where it is.
    const side = Main.layoutManager.getWorkAreaForMonitor(1);
    move(side.x + 100, side.y + 100);
    await wait(150);
    let along = null;
    await drag(-60, -100, async () => (along = frame()));
    check(`it follows the pointer (${along.x - first.x},${along.y - first.y})`, isNear(along, [first.x - 60, first.y - 100]));
    check('it stays where it is dropped', isNear(frame(), [first.x - 60, first.y - 100]));
    check('what is behind keeps the focus', global.display.focus_window === behind);
    check('and gets no click', written('wayland', 'click') === clicks);
    const dropped = frame();
    await drag(1, 0);
    check('a click alone does not move it', isNear(frame(), [dropped.x, dropped.y]));

    await drag(-area.width, 0);
    check('dropped partly out, it comes back inside', isNear(frame(), [area.x, dropped.y]));

    const other = Main.layoutManager.getWorkAreaForMonitor(1);
    const at = frame();
    await drag(other.x + 200 - at.x, 0);
    await screenshot('other');
    const there = frame();
    check(`it goes to the other screen (${there.x},${there.y})`, there.x >= other.x && there.x + there.width <= other.x + other.width + 3);
    // With the pointer back on the first screen.
    move(area.x + 100, area.y + 100);
    GLib.file_set_contents(KEYBOARD, 'release');
    await until(() => !overlay());
    GLib.file_set_contents(KEYBOARD, 'hold');
    await until(overlay);
    await wait(500);
    check('and that one is now the chosen one', isNear(frame(), [there.x, there.y]));

    await drag(-150, -50, async () => {
        GLib.file_set_contents(KEYBOARD, 'release');
        await until(() => !overlay());
    });
    GLib.file_set_contents(KEYBOARD, 'hold');
    await until(overlay);
    await wait(500);
    const last = frame();
    check('it is dropped if it hides meanwhile', last.x < there.x - 50);

    quit();
    await until(() => !app.running);
    GLib.file_set_contents(KEYBOARD, 'voyager');
    app = launch();
    await until(() => windows().length === 1, 10000);
    GLib.file_set_contents(`${KEYBOARD}-page`, 'appearance');
    await wait(700);
    GLib.file_set_contents(KEYBOARD, 'hold');
    await until(overlay);
    await wait(700);
    check('it remembers the place', isNear(frame(), [last.x, last.y]));
    check('the window says that it is a custom one', written('app', 'Position: Custom of Top left, Top center, Top right, Bottom left, Bottom center, Bottom right, Custom') > 0);
    await screenshot('custom');
    GLib.file_set_contents(`${KEYBOARD}-press`, 'Reset');
    check('and it can be reset', await until(() => written('app', 'Position: Bottom center of Top left, Top center, Top right, Bottom left, Bottom center, Bottom right') > 0));
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
    settings.force_exit();
    target.force_exit();
}

async function checkPeek() {
    const typist = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const LETTER = '0 1 1';
    GLib.file_set_contents(KEYBOARD, 'voyager');
    const app = launch();
    await until(() => windows().length === 1, 10000);
    GLib.file_set_contents(`${KEYBOARD}-page`, 'layers');
    check('there is no key at first', await until(() => written('app', 'Key: None') > 0));
    set('quiet-layers', "{'aOa9o': [uint32 1]}");
    GLib.file_set_contents(`${KEYBOARD}-press`, 'Choose…');
    check('it asks for a key', await until(() => written('app', 'Key: Press a key on the Voyager') === 1));
    GLib.file_set_contents(`${KEYBOARD}-page`, 'general');
    await wait(400);
    GLib.file_set_contents(`${KEYBOARD}-key`, LETTER);
    await wait(400);
    check('it stops asking in another tab', written('app', 'Key: None') > 1 && written('app', 'Key: Left half, row 2, column 1') === 0);
    GLib.file_set_contents(`${KEYBOARD}-page`, 'layers');
    await wait(300);
    GLib.file_set_contents(`${KEYBOARD}-press`, 'Choose…');
    await until(() => written('app', 'Key: Press a key on the Voyager') === 2);
    // What the key types must not press the button again, nor another one.
    GLib.file_set_contents(`${KEYBOARD}-key`, LETTER);
    typist.notify_keyval(now(), Clutter.KEY_space, Clutter.KeyState.PRESSED);
    await wait(40);
    typist.notify_keyval(now(), Clutter.KEY_space, Clutter.KeyState.RELEASED);
    check('the key pressed is the chosen one', await until(() => written('app', 'Key: Left half, row 2, column 1') === 1));
    await wait(500);
    await screenshot('chosen');
    check('what it types does not press a button', written('app', 'Key: Press a key on the Voyager') === 2);
    const main = windows()[0];
    main.delete(global.get_current_time());
    await until(() => windows().length === 0);

    GLib.file_set_contents(KEYBOARD, 'hold');
    await wait(600);
    check('the layer does not show on its own', !overlay());
    GLib.file_set_contents(`${KEYBOARD}-key`, LETTER);
    check('it shows with the key', await until(overlay));
    await wait(2000);
    check('it stays a moment', overlay());
    check('and hides', await until(() => !overlay(), 2000));
    GLib.file_set_contents(`${KEYBOARD}-key`, LETTER);
    await until(overlay);
    GLib.file_set_contents(KEYBOARD, 'release');
    check('it hides when the layer is let go', await until(() => !overlay(), 1000));
    launch();
    await until(() => windows().length === 1);
    GLib.file_set_contents(`${KEYBOARD}-press`, 'Remove the key');
    check('the key can be removed', await until(() => written('app', 'Key: None') > 2));
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
}

async function checkScreenshotTool() {
    shortcutTools();
    const typist = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    // It runs the custom shortcuts. Without the bus of the system, where it would look after the keys of the real session.
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
    launcher.setenv('DBUS_SYSTEM_BUS_ADDRESS', 'unix:path=/nonexistent', true);
    launcher.set_stderr_file_path(`${OUT}/media-keys.log`);
    const mediaKeys = launcher.spawnv(['/usr/libexec/gsd-media-keys']);
    const keys = new Gio.Settings({ schemaId: 'org.gnome.shell.keybindings' });
    const tool = () => keys.get_strv('show-screenshot-ui').join();
    set('shortcut-refused', 'true');
    GLib.file_set_contents(KEYBOARD, 'voyager');
    let app = launch('--background');
    await wait(2500);
    const hold = async () => {
        GLib.file_set_contents(KEYBOARD, 'release');
        await wait(500);
        GLib.file_set_contents(KEYBOARD, 'hold');
        await until(overlay);
        await wait(400);
    };
    await hold();
    check('it is off at first, and GNOME has its shortcut', tool() === 'Print');
    check('control: with the key told at the same time, it is in the screenshot', await overlayInScreenshot(typist, 0));

    set('open-screenshot-tool', 'true');
    check('switched on, the app takes the shortcut', await until(() => tool() === ''));
    await wait(1000);
    for (const turn of [1, 2, 3]) {
        await hold();
        check(`it is not in the screenshot ${turn}`, !(await overlayInScreenshot(typist, 0)));
    }
    const ui = Main.screenshotUI;
    const { menu } = Main.panel.statusArea.quickSettings;
    const press = async key => {
        typist.notify_keyval(now(), key, Clutter.KeyState.PRESSED);
        await wait(30);
        typist.notify_keyval(now(), key, Clutter.KeyState.RELEASED);
    };
    await press(Clutter.KEY_Print);
    await until(() => ui.visible);
    await wait(600);
    await press(Clutter.KEY_Return);
    const saved = () => new TextDecoder().decode(GLib.spawn_command_line_sync(`find ${GLib.get_home_dir()} -name "Screenshot*.png"`)[1]).trim();
    check('the screenshot is saved', await until(saved));
    check('and copied', await until(() => global.display.get_selection().get_mimetypes(Meta.SelectionType.SELECTION_CLIPBOARD).includes('image/png')));

    menu.open(false);
    await wait(400);
    await press(Clutter.KEY_Print);
    check('it also opens with a menu of GNOME open', await until(() => ui.visible));
    ui.close(true);
    menu.close(false);
    await wait(400);

    // Held, as the desktop repeats it.
    const { open } = ui;
    let opened = 0;
    ui.open = function (...args) {
        opened++;
        return open.apply(this, args);
    };
    typist.notify_keyval(now(), Clutter.KEY_Print, Clutter.KeyState.PRESSED);
    await wait(2500);
    typist.notify_keyval(now(), Clutter.KEY_Print, Clutter.KeyState.RELEASED);
    await wait(700);
    check(`held, it opens the tool once (${opened})`, opened === 1);
    ui.open = open;
    ui.close(true);
    await wait(1200);

    app.force_exit();
    await until(() => !app.running);
    check('after a crash, the shortcut is not the one of GNOME', tool() === '');
    await wait(500);
    await press(Clutter.KEY_Print);
    check('but it still opens the tool', await until(() => ui.visible));
    ui.close(true);
    GLib.file_set_contents(KEYBOARD, 'voyager');
    app = launch('--background');
    await wait(2500);
    quit();
    check('quitting ends the app, and well', await until(app.endedWell));
    check('and GNOME has its shortcut again', await until(() => tool() === 'Print'));
    check('as it was', keys.get_user_value('show-screenshot-ui') === null);
    await wait(500);
    await press(Clutter.KEY_Print);
    check('which opens the tool', await until(() => ui.visible));
    ui.close(true);
    app.force_exit();
    app = launch('--background');
    await wait(2500);
    for (const turn of [1, 2]) {
        set('open-screenshot-tool', 'false');
        await until(() => tool() === 'Print');
        await wait(400);
        await press(Clutter.KEY_Print);
        check(`switched off, GNOME opens the tool ${turn}`, await until(() => ui.visible));
        ui.close(true);
        await wait(400);
        set('open-screenshot-tool', 'true');
        await until(() => tool() === '');
        await wait(600);
        await press(Clutter.KEY_Print);
        check(`switched on, the app does ${turn}`, await until(() => ui.visible));
        ui.close(true);
        await wait(400);
    }
    app.force_exit();
    mediaKeys.force_exit();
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
    check('quitting ends the app, and well', await until(app.endedWell));
    app.force_exit();
}

async function run() {
    Main.overview.hide();
    await wait(500);
    await { window: checkWindow, screenshots: checkScreenshots, 'screenshot-tool': checkScreenshotTool, peek: checkPeek, drag: checkDrag, overlay: checkOverlay, 'no-xwayland': checkWithoutXWayland, preferences: checkPreferences, 'base-layer': checkBaseLayer, screens: checkScreens, 'first-start': checkFirstStart, 'screen-in-use': checkScreenInUse, shortcut: checkShortcut, tray: checkTray, 'tray-start': checkTrayStart, 'shortcut-refused': checkRefusedShortcut }[GLib.getenv('PROBE_CHECK')]();
}

let started = false;

export default class {
    enable() {
        // Unlocking the screen enables it again.
        if (started) {
            return;
        }
        started = true;
        wait(1500).then(run).catch(e => log(`FAIL ${e}\n${e.stack}`)).finally(() => log('DONE'));
    }

    disable() {}
}
