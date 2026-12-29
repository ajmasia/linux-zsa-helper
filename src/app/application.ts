import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { shortcutSet } from '../core/layout/screenshot-keys.js';
import { BaseLayerMemory } from '../core/overlay/base-layer-memory.js';
import { OverlayModel } from '../core/overlay/model.js';
import type { OverlayState } from '../core/overlay/scene.js';
import { connectionOf, shortcutKeys, statusLines } from '../core/status.js';
import { layerToName, SteadyName } from '../core/tray/layer-name.js';
import { trayMenu, type TrayAction } from '../core/tray/menu.js';
import { KeyboardMonitor } from '../device/keyboard-monitor.js';
import type { VoyagerDeviceOptions } from '../device/voyager-device.js';
import { LockLights } from '../device/lock-lights.js';
import { LayoutMonitor } from '../layout/layout-monitor.js';
import type { LayoutService } from '../layout/layout-service.js';
import { errorMessage } from '../lib/errors.js';
import Gio from '../lib/gio.js';
import { glibScheduler } from '../lib/scheduler.js';
import { APP_ID } from './app-id.js';
import { Autostart } from './autostart.js';
import { GlobalShortcut } from './global-shortcut.js';
import { OverlayProcess } from './overlay-process.js';
import { acceleratorLabel, PreferencesWindow } from './preferences-window.js';
import { Screens } from './screens.js';
import { ScreenshotShortcuts } from './screenshot-shortcuts.js';
import { ScreenshotTakeover } from './screenshot-takeover.js';
import { openScreenshotTool } from './screenshot-tool.js';
import { lookOf, openSettings, placeOf, quietLayersOf, restingLayersOf, rulesOf, saveDrop, setRestingLayers, topBarOf } from './settings.js';
import { TrayIcon } from './tray-icon.js';

/** The service of the shortcuts repeats them while the key is down, first after half a second, with the tool already open, and then very often. */
const REPEATED_MS = 300;
/** Time for the overlay to be gone from the screen, which mostly takes a few milliseconds. */
const GONE_MS = 100;
/** The tool is over everything once it opens. The desktop says nothing if it does not, as while the screen is being recorded. */
const TOOL_MS = 5000;

/** What the app talks to; replaced by fakes in tests. */
export interface ApplicationOptions {
    keyboard?: VoyagerDeviceOptions;
    layouts?: LayoutService;
    /** Where the lights of the keyboards are. */
    lightsDir?: string;
    /** What the shortcut for screenshots runs. */
    screenshotCommand?: string;
}

/**
 * Builds the app. It runs in the background, with or without its window; starting it again shows
 * the window of the one already running.
 */
export function createApplication({ keyboard: options, layouts: service, lightsDir, screenshotCommand }: ApplicationOptions = {}): Adw.Application {
    const application = new Adw.Application({ applicationId: APP_ID });
    const keyboard = new KeyboardMonitor(options);
    const layouts = new LayoutMonitor(service);
    const overlay = new OverlayProcess();
    const settings = openSettings();
    const autostart = new Autostart(APP_ID);
    const screens = new Screens();
    let accelerators: string[] = [];
    const screenshots = () => model.setScreenshotShortcuts(shortcutSet(settings.get_boolean('hide-for-screenshots') ? accelerators : []));
    const screenshotShortcuts = new ScreenshotShortcuts(found => {
        accelerators = found;
        screenshots();
    });
    let last: OverlayState | null = null;
    let saving = false;
    const draw = () => {
        if (last && !saving) {
            overlay.show({ ...last, look: lookOf(settings), place: placeOf(settings, screens.connected), draggable: settings.get_boolean('move-by-dragging') });
        }
    };
    const locks = new LockLights(state => model.setLocks(state), lightsDir);
    const model = new OverlayModel(glibScheduler, state => {
        last = state;
        draw();
        locks.follow(state.visible);
    }, () => {
        remember();
        showTray();
        showStatus();
    });
    const memory = new BaseLayerMemory(
        { read: () => restingLayersOf(settings), write: layers => setRestingLayers(settings, layers) },
        layer => keyboard.moveToLayer(layer),
    );
    const remember = () => memory.update(keyboard.status, layouts.status, model.resting);
    const shortcut = new GlobalShortcut(APP_ID, { id: 'pin-overlay', description: 'Pin the overlay', trigger: 'LOGO+ALT+k' });
    const takeover = new ScreenshotTakeover(settings, screenshotCommand);
    const syncTakeover = () => {
        if (settings.get_boolean('hide-for-screenshots') && settings.get_boolean('open-screenshot-tool')) {
            takeover.take();
        } else {
            takeover.giveBack();
        }
    };
    let asked = -Infinity;
    let opened = -Infinity;
    const takeScreenshot = () => {
        const now = GLib.get_monotonic_time() / 1000;
        const repeated = now - asked < REPEATED_MS || now - opened < TOOL_MS;
        asked = now;
        if (repeated) {
            return;
        }
        opened = now;
        model.hideForScreenshot(TOOL_MS);
        glibScheduler.schedule(() => {
            openScreenshotTool()
                .catch(e => console.warn(`[zsa-helper] the screenshot tool could not be opened: ${errorMessage(e)}`))
                .finally(() => {
                    opened = -Infinity;
                    model.endScreenshot();
                });
        }, GONE_MS);
    };
    let window: PreferencesWindow | null = null;
    let background = false;
    const showStatus = () => window?.show(keyboard.status, layouts.status, model.knownBase, overlay.status, shortcut.status, tray.status);
    const canRefresh = () => keyboard.status.device === 'connected' && ['loaded', 'failed'].includes(layouts.status.state);

    const tray = new TrayIcon(APP_ID);
    const layer = new SteadyName(glibScheduler, () => showTray());
    const showTray = () => {
        layer.set(layerToName(keyboard.status, layouts.status, model.base, quietLayersOf(settings)));
        const style = topBarOf(settings);
        if (style === 'hidden') {
            tray.hide();
            return;
        }
        const lines = statusLines(keyboard.status, layouts.status);
        const connected = keyboard.status.device === 'connected';
        tray.show({
            connected,
            // The last line is the one that tells what is wrong.
            problem: connected ? '' : lines.at(-1)!,
            style,
            layer: style === 'icon' ? null : layer.current,
            menu: trayMenu({
                lines,
                connection: connectionOf(keyboard.status),
                pinned: model.pinned,
                shortcut: shortcutKeys(shortcut.status, acceleratorLabel),
                showOnHold: settings.get_boolean('show-on-hold'),
                canRefresh: canRefresh(),
            }),
        });
    };
    const togglePin = () => {
        model.togglePin();
        showTray();
    };
    const preferences = () => {
        if (!window) {
            window = new PreferencesWindow(application, settings, autostart, screens, takeover.available, inUse => model.setPreview(inUse));
            showStatus();
        }
        return window;
    };
    const act = (action: TrayAction) => {
        switch (action.type) {
            case 'preferences':
                return preferences().presentAnew();
            case 'pin':
                return togglePin();
            case 'show-on-hold':
                settings.set_boolean('show-on-hold', !settings.get_boolean('show-on-hold'));
                return;
            case 'refresh':
                return layouts.refresh();
            case 'quit':
                return application.quit();
        }
    };

    application.add_main_option('background', 0, GLib.OptionFlags.NONE, GLib.OptionArg.NONE, 'Start without showing the window', null);
    application.connect('handle-local-options', (_application, options) => {
        background = options.contains('background');
        if (background) {
            application.register(null);
            if (application.isRemote) {
                // It is running already: there is nothing to show.
                return 0;
            }
        }
        return -1;
    });
    application.connect('startup', () => {
        application.hold();
        const quit = new Gio.SimpleAction({ name: 'quit' });
        quit.connect('activate', () => application.quit());
        application.add_action(quit);
        application.set_accels_for_action('app.quit', ['<Control>q']);

        const refresh = new Gio.SimpleAction({ name: 'refresh-layout', enabled: false });
        refresh.connect('activate', () => layouts.refresh());
        application.add_action(refresh);

        const askShortcut = new Gio.SimpleAction({ name: 'ask-shortcut' });
        askShortcut.connect('activate', () => shortcut.ask());
        application.add_action(askShortcut);

        const changeShortcut = new Gio.SimpleAction({ name: 'change-shortcut' });
        changeShortcut.connect('activate', () => shortcut.change());
        application.add_action(changeShortcut);

        const screenshot = new Gio.SimpleAction({ name: 'screenshot' });
        screenshot.connect('activate', takeScreenshot);
        application.add_action(screenshot);

        const update = () => {
            refresh.enabled = canRefresh();
            model.setStatus(keyboard.status, layouts.status);
            remember();
            showTray();
            showStatus();
        };
        keyboard.on('status', status => {
            layouts.follow(status);
            update();
        });
        keyboard.on('press', event => {
            window?.handleKey(event, model.clicks(event));
            model.handleKey(event);
        });
        keyboard.on('resume', () => {
            memory.resumed();
            model.forgetKeys();
        });
        keyboard.on('layer-told', () => memory.layerTold());
        layouts.on('status', update);
        overlay.on('status', showStatus);
        Gio.NetworkMonitor.get_default().connect('network-changed', (_monitor, available) => {
            if (available) {
                layouts.retry();
            }
        });
        const rules = () => model.setRules(rulesOf(settings));
        for (const key of ['show-on-hold', 'show-delay', 'hide-delay', 'quiet-layers', 'base-layers', 'peek-keys', 'peek-time']) {
            settings.connect(`changed::${key}`, rules);
        }
        rules();
        const bringBack = () => {
            memory.enabled = settings.get_boolean('bring-back-base-layer');
        };
        settings.connect('changed::bring-back-base-layer', bringBack);
        bringBack();
        for (const key of ['opacity', 'scale', 'keys-only', 'position', 'screen', 'dragged-place', 'move-by-dragging']) {
            settings.connect(`changed::${key}`, draw);
        }
        overlay.on('drop', ({ spot, connector }) => {
            // Told at once: with half of it, the overlay would go somewhere else for a moment.
            saving = true;
            saveDrop(settings, spot, screens.connected.find(screen => screen.connector === connector) ?? null);
            saving = false;
            draw();
        });
        for (const name of ['top-bar', 'show-on-hold', 'quiet-layers', 'base-layers']) {
            settings.connect(`changed::${name}`, showTray);
        }
        settings.connect('changed::base-layers', showStatus);
        tray.on('action', act);
        tray.on('status', showStatus);
        showTray();
        screens.on('changed', draw);
        screens.start();
        refreshAutostart(autostart);
        const lightKeys = () => model.setLightKeys(settings.get_boolean('light-pressed-keys'));
        settings.connect('changed::light-pressed-keys', lightKeys);
        lightKeys();
        settings.connect('changed::hide-for-screenshots', screenshots);
        screenshotShortcuts.start();
        for (const key of ['hide-for-screenshots', 'open-screenshot-tool']) {
            settings.connect(`changed::${key}`, syncTakeover);
        }
        syncTakeover();
        shortcut.on('number', number => settings.set_int('shortcut-number', number));
        shortcut.on('activated', togglePin);
        shortcut.on('status', ({ state }) => {
            if (state === 'ready' || state === 'refused') {
                settings.set_boolean('shortcut-refused', state === 'refused');
            }
            showTray();
            showStatus();
        });
        followScreenLock(locked => model.setScreenLocked(locked));
        overlay.start();
        keyboard.start();
        shortcut.start(!settings.get_boolean('shortcut-refused'), settings.get_int('shortcut-number'));
    });
    application.connect('activate', () => {
        if (background) {
            // Only the start itself: opening it again shows the window.
            background = false;
            return;
        }
        preferences().present();
    });
    application.connect('shutdown', () => {
        takeover.giveBack();
        shortcut.stop();
        keyboard.stop();
        layouts.stop();
        model.stop();
        // After what changes it, which would show it again.
        tray.hide();
        layer.stop();
        locks.follow(false);
        overlay.stop();
    });
    return application;
}

function refreshAutostart(autostart: Autostart): void {
    try {
        autostart.refresh();
    } catch (e) {
        console.warn(`[zsa-helper] the start at login could not be brought up to date: ${errorMessage(e)}`);
    }
}

const SCREEN_SAVER = 'org.gnome.ScreenSaver';
const SCREEN_SAVER_PATH = '/org/gnome/ScreenSaver';

function followScreenLock(onChange: (locked: boolean) => void): void {
    const tell = (details: GLib.Variant) => onChange((details.recursiveUnpack() as [boolean])[0]);
    Gio.DBus.session.signal_subscribe(SCREEN_SAVER, SCREEN_SAVER, 'ActiveChanged', SCREEN_SAVER_PATH, null, Gio.DBusSignalFlags.NONE,
        (_bus, _sender, _path, _interface, _signal, details) => tell(details));
    // This also starts the service that sends the signal.
    const ask = () =>
        Gio.DBus.session.call(SCREEN_SAVER, SCREEN_SAVER_PATH, SCREEN_SAVER, 'GetActive', null, null, Gio.DBusCallFlags.NONE, -1, null)
            .then(tell)
            .catch(e => console.warn(`[zsa-helper] cannot know when the screen is locked: ${errorMessage(e)}`));
    // Told at once if it is not running, and whenever it ends.
    Gio.bus_watch_name_on_connection(Gio.DBus.session, SCREEN_SAVER, Gio.BusNameWatcherFlags.NONE, ask, ask);
}
