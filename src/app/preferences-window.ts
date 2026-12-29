import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';
import {
    describeOverlay,
    describeShortcut,
    describeStatus,
    type KeyboardStatus,
    type LayoutStatus,
    type OverlayStatus,
    type ShortcutStatus,
    type StatusLevel,
    type StatusRow,
    type TrayStatus,
} from '../core/status.js';
import type { KeyEvent } from '../core/overlay/model.js';
import { POSITIONS, type Position } from '../core/overlay/placement.js';
import { screenChoices, type ScreenChoice } from '../core/overlay/screens.js';
import { errorMessage } from '../lib/errors.js';
import type { Autostart } from './autostart.js';
import { BaseLayerGroup } from './base-layer-group.js';
import { ChoiceRow } from './choice-row.js';
import { LayersGroup } from './layers-group.js';
import { PeekGroup } from './peek-group.js';
import { percentRow } from './percent-row.js';
import type { Screens } from './screens.js';
import { chooseScreen, chosenScreen, hasDefaultPlace, resetPlace, TOP_BAR_STYLES, topBarOf, type TopBarStyle } from './settings.js';
import { appVersion } from './version.js';

const LEVELS: Record<StatusLevel, { icon: string; style: string; name: string }> = {
    ok: { icon: 'object-select-symbolic', style: 'success', name: 'OK' },
    warning: { icon: 'dialog-warning-symbolic', style: 'warning', name: 'Warning' },
    error: { icon: 'dialog-error-symbolic', style: 'error', name: 'Error' },
    pending: { icon: 'content-loading-symbolic', style: 'dim-label', name: 'Waiting' },
};

/** Whole numbers, which `Gio.Settings.bind()` does not take from a row. */
const DELAYS = [
    ['show-delay', 'Delay to show', 'Milliseconds that a layer is held before the overlay shows'],
    ['hide-delay', 'Delay to hide', 'Milliseconds that it stays after returning to the base layer'],
] as const;

const POSITION_NAMES: Record<Position, string> = {
    'top-left': 'Top left',
    'top-center': 'Top center',
    'top-right': 'Top right',
    'bottom-left': 'Bottom left',
    'bottom-center': 'Bottom center',
    'bottom-right': 'Bottom right',
    custom: 'Custom',
};

const TOP_BAR_NAMES: Record<TopBarStyle, string> = {
    icon: 'Icon',
    layer: 'Active layer',
    'icon-and-layer': 'Icon and active layer',
    hidden: 'Nothing',
};

/** What the user reads for keys such as `<Alt><Super>k`, or nothing if they are not known. */
export function acceleratorLabel(accelerator: string): string {
    const [ok, code, modifiers] = Gtk.accelerator_parse(accelerator);
    return ok ? Gtk.accelerator_get_label(code, modifiers) : '';
}

/** The window of the app: how everything is, and what can be changed. Closing it leaves the app running. */
export class PreferencesWindow {
    private readonly window: Adw.ApplicationWindow;
    private readonly group = new Adw.PreferencesGroup({
        title: 'Status',
        description: 'ZSA Helper goes on running when you close this window. Open it again to come back here.',
    });
    private readonly shortcut = new Adw.ActionRow({ title: 'Pin the overlay', useMarkup: false });
    private readonly shortcutButton = new Gtk.Button({ valign: Gtk.Align.CENTER });
    private readonly baseLayer: BaseLayerGroup;
    private readonly layers: LayersGroup;
    private readonly peek: PeekGroup;
    private readonly stack = new Adw.ViewStack();
    private readonly quit = new Gtk.Button({ label: 'Quit', actionName: 'app.quit', tooltipText: 'Stop ZSA Helper' });
    private readonly login = new Adw.SwitchRow({ title: 'Open at login' });
    private readonly topBar = new ChoiceRow('Show', index => this.settings.set_string('top-bar', TOP_BAR_STYLES[index]!));
    private readonly version: StatusRow = { title: 'Version', value: appVersion(), level: 'ok' };
    private readonly rows: { row: Adw.ActionRow; image: Gtk.Image }[] = [];

    constructor(
        application: Adw.Application,
        private readonly settings: Gio.Settings,
        private readonly autostart: Autostart,
        private readonly screens: Screens,
        /** Whether the app can take the shortcut of the desktop for screenshots. */
        private readonly canOpenTool: boolean,
        /** Whether what changes the overlay is in use, to show it meanwhile. */
        onAppearance: (open: boolean) => void,
    ) {
        this.group.headerSuffix = new Gtk.Button({
            iconName: 'view-refresh-symbolic',
            actionName: 'app.refresh-layout',
            tooltipText: 'Download the layout again',
            valign: Gtk.Align.CENTER,
            cssClasses: ['flat'],
        });
        this.shortcut.add_suffix(this.shortcutButton);
        this.baseLayer = new BaseLayerGroup(settings);
        this.layers = new LayersGroup(settings);
        this.peek = new PeekGroup(settings);

        const { stack } = this;
        const add = (name: string, title: string, iconName: string, groups: Adw.PreferencesGroup[]) => {
            const page = new Adw.PreferencesPage();
            groups.forEach(group => page.add(group));
            stack.add_titled_with_icon(page, name, title, iconName);
        };
        // The tabs, and what is in them, in the order of the macOS app.
        add('general', 'General', 'preferences-system-symbolic', [this.loginGroup(), this.overlayGroup(), this.keyboardGroup()]);
        add('layers', 'Layers', 'view-dual-symbolic', [this.baseLayer.group, this.layers.group, this.peek.group]);
        add('appearance', 'Appearance', 'applications-graphics-symbolic', [this.lookGroup(), this.placeGroup(), this.topBarGroup()]);
        add('status', 'Status', 'dialog-information-symbolic', [this.group]);

        const header = new Adw.HeaderBar({ titleWidget: new Adw.ViewSwitcher({ stack, policy: Adw.ViewSwitcherPolicy.WIDE }) });
        header.pack_start(this.quit);
        const view = new Adw.ToolbarView({ content: stack });
        view.add_top_bar(header);

        this.window = new Adw.ApplicationWindow({
            application,
            title: 'ZSA Helper',
            content: view,
            defaultWidth: 640,
            defaultHeight: 680,
            hideOnClose: true,
        });
        this.peek.follow(this.window);
        // Not only on the screen: a minimized window counts as visible, and what is typed in other apps would light up.
        const tell = () => onAppearance(this.window.visible && this.window.isActive && stack.visibleChildName === 'appearance');
        this.window.connect('notify::visible', tell);
        this.window.connect('notify::is-active', tell);
        stack.connect('notify::visible-child-name', () => {
            tell();
            this.peek.cancel();
        });
    }

    private overlayGroup(): Adw.PreferencesGroup {
        const group = new Adw.PreferencesGroup({ title: 'Overlay' });
        group.add(this.shortcut);
        group.add(this.switchRow('show-on-hold', 'Show while a layer is held'));
        for (const [key, title, subtitle] of DELAYS) {
            const row = Adw.SpinRow.new_with_range(0, 1000, 50);
            row.title = title;
            row.subtitle = subtitle;
            const sync = () => {
                row.value = this.settings.get_int(key);
            };
            sync();
            row.connect('notify::value', () => {
                if (row.value !== this.settings.get_int(key)) {
                    this.settings.set_int(key, row.value);
                }
            });
            this.settings.connect(`changed::${key}`, sync);
            this.settings.bind('show-on-hold', row, 'sensitive', Gio.SettingsBindFlags.GET);
            group.add(row);
        }
        group.add(this.switchRow('hide-for-screenshots', 'Hide when taking a screenshot', 
            'With a key of the Voyager that presses a shortcut of GNOME for it'));
        const tool = this.switchRow('open-screenshot-tool', 'Open the screenshot tool from here', this.canOpenTool
            ? 'GNOME may take the screenshot before the overlay is gone. With this, its shortcut goes through the app, which changes it in the settings of GNOME while it is open'
            : 'It needs ZSA Helper to be installed, and to find the settings and the portal of GNOME (xdg-desktop-portal-gnome)');
        const sync = () => {
            tool.sensitive = this.canOpenTool && this.settings.get_boolean('hide-for-screenshots');
        };
        this.settings.connect('changed::hide-for-screenshots', sync);
        sync();
        group.add(tool);
        return group;
    }

    private keyboardGroup(): Adw.PreferencesGroup {
        const group = new Adw.PreferencesGroup({ title: 'Keyboard' });
        group.add(this.switchRow('bring-back-base-layer', 'Bring back the base layer',
            'Without power, the keyboard forgets its layer and starts on the first one. The app turns it on again, without saving anything on the keyboard'));
        return group;
    }

    private topBarGroup(): Adw.PreferencesGroup {
        const group = new Adw.PreferencesGroup({ title: 'Top Bar' });
        const sync = () => this.topBar.show(TOP_BAR_STYLES.map(style => TOP_BAR_NAMES[style]), TOP_BAR_STYLES.indexOf(topBarOf(this.settings)));
        this.settings.connect('changed::top-bar', sync);
        sync();
        group.add(this.topBar.row);
        return group;
    }

    private loginGroup(): Adw.PreferencesGroup {
        const { autostart, login: row } = this;
        const group = new Adw.PreferencesGroup({ title: 'Start' });
        this.syncLogin();
        row.connect('notify::active', () => {
            if (row.active === autostart.enabled) {
                return;
            }
            try {
                autostart.enabled = row.active;
                this.syncLogin();
            } catch (e) {
                console.warn(`[zsa-helper] opening at login could not be changed: ${errorMessage(e)}`);
                row.active = autostart.enabled;
                row.subtitle = 'It could not be changed';
            }
        });
        group.add(row);
        return group;
    }

    /** Other tools may change it, and the app may be installed or removed meanwhile. */
    private syncLogin(): void {
        const { autostart, login } = this;
        login.sensitive = autostart.available;
        login.subtitle = autostart.available ? 'In the background, without this window' : 'It needs ZSA Helper to be installed';
        login.active = autostart.enabled;
    }

    private placeGroup(): Adw.PreferencesGroup {
        const { settings, screens } = this;
        const group = new Adw.PreferencesGroup({ title: 'Position' });

        // The custom one is only there once it has been dragged.
        const positions = (): readonly Position[] => (settings.get_string('position') === 'custom' ? [...POSITIONS, 'custom'] : POSITIONS);
        const position = new ChoiceRow('Position', index => settings.set_string('position', positions()[index]!));
        const syncPosition = () => position.show(positions().map(name => POSITION_NAMES[name]), positions().indexOf(settings.get_string('position') as Position));
        settings.connect('changed::position', syncPosition);
        syncPosition();
        group.add(position.row);

        let choices: ScreenChoice[] = [];
        const screen = new ChoiceRow('Screen', index => chooseScreen(settings, choices[index]!.screen));
        const syncScreen = () => {
            const chosen = chosenScreen(settings);
            const { selected, missing, ...listed } = screenChoices(chosen, screens.connected);
            choices = listed.choices;
            screen.show(choices.map(({ label }) => label), selected);
            screen.row.subtitle = missing ? 'It is not connected, so the main one is used' : chosen === 'in-use' ? 'Where the pointer is when the overlay appears' : '';
        };
        settings.connect('changed::screen', syncScreen);
        screens.on('changed', syncScreen);
        syncScreen();
        group.add(screen.row);

        group.add(this.switchRow('move-by-dragging', 'Move by dragging', 'The overlay takes the clicks, instead of letting them through to what is behind'));

        const button = new Gtk.Button({ label: 'Reset', valign: Gtk.Align.CENTER });
        button.connect('clicked', () => resetPlace(settings));
        const syncReset = () => {
            button.sensitive = !hasDefaultPlace(settings);
        };
        settings.connect('changed::position', syncReset);
        settings.connect('changed::screen', syncReset);
        syncReset();
        const reset = new Adw.ActionRow({ title: 'Reset position' });
        reset.add_suffix(button);
        group.add(reset);
        return group;
    }

    private lookGroup(): Adw.PreferencesGroup {
        const group = new Adw.PreferencesGroup({ title: 'Overlay', description: 'It stays on the screen while this page is in use, and never grows beyond the screen.' });
        group.add(percentRow(this.settings, 'opacity', 'Opacity', 0.3, 1));
        group.add(percentRow(this.settings, 'scale', 'Size', 0.5, 2));
        group.add(this.switchRow('keys-only', 'Show keys only', 'Without the panel behind them'));
        group.add(this.switchRow('light-pressed-keys', 'Light up pressed keys',
            'Key presses are never saved or sent, but other X11 apps could see the lit keys. While the overlay is pinned, that is all you type, passwords too'));
        return group;
    }

    private switchRow(key: string, title: string, subtitle = ''): Adw.SwitchRow {
        const row = new Adw.SwitchRow({ title, subtitle });
        this.settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    show(keyboard: KeyboardStatus, layout: LayoutStatus, base: number | null, overlay: OverlayStatus, shortcut: ShortcutStatus, tray: TrayStatus): void {
        this.shortcut.subtitle = describeShortcut(shortcut, acceleratorLabel);
        // Its menu can quit the app too, and it always is at hand.
        this.quit.visible = tray === 'hidden' || tray === 'unavailable';
        this.topBar.row.subtitle = tray === 'unavailable'
            ? 'GNOME only shows it with the extension “AppIndicator and KStatusNotifierItem Support”'
            : '';
        const askAgain = shortcut.state === 'refused' || shortcut.state === 'unanswered';
        this.shortcutButton.visible = askAgain || shortcut.state === 'ready';
        this.shortcutButton.label = askAgain ? 'Ask Again' : 'Change…';
        this.shortcutButton.actionName = askAgain ? 'app.ask-shortcut' : 'app.change-shortcut';

        const current = layout.state === 'loaded' || layout.state === 'loading' ? layout.layout : null;
        this.baseLayer.show(current);
        this.layers.show(current);
        this.peek.show(keyboard.device === 'connected' ? current : null);

        const rows = [...describeStatus(keyboard, layout, base), describeOverlay(overlay), this.version];
        while (this.rows.length > rows.length) {
            this.group.remove(this.rows.pop()!.row);
        }
        while (this.rows.length < rows.length) {
            const row = new Adw.ActionRow({ useMarkup: false, subtitleSelectable: true });
            const image = new Gtk.Image();
            row.add_suffix(image);
            this.group.add(row);
            this.rows.push({ row, image });
        }
        rows.forEach(({ title, value, level }, i) => {
            const { row, image } = this.rows[i]!;
            const { icon, style, name } = LEVELS[level];
            row.title = title;
            row.subtitle = value;
            image.iconName = icon;
            image.tooltipText = name;
            image.cssClasses = [style];
        });
    }

    /** Only used while the user chooses a key. `clicks`: it is a button of the mouse. */
    handleKey(event: KeyEvent, clicks: boolean): void {
        this.peek.handleKey(event, clicks);
    }

    /** From the top bar, which does not give the focus to a window that is open behind others: only to a new one. */
    presentAnew(): void {
        if (!this.window.isActive) {
            this.window.visible = false;
        }
        this.present();
    }

    present(): void {
        this.syncLogin();
        this.window.present();
    }
}
