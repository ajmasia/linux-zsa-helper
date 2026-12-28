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
} from '../core/status.js';

const LEVELS: Record<StatusLevel, { icon: string; style: string; name: string }> = {
    ok: { icon: 'object-select-symbolic', style: 'success', name: 'OK' },
    warning: { icon: 'dialog-warning-symbolic', style: 'warning', name: 'Warning' },
    error: { icon: 'dialog-error-symbolic', style: 'error', name: 'Error' },
    pending: { icon: 'content-loading-symbolic', style: 'dim-label', name: 'Waiting' },
};

/** The window of the app: how the keyboard and its layout are. Closing it leaves the app running. */
export class StatusWindow {
    private readonly window: Adw.ApplicationWindow;
    private readonly group = new Adw.PreferencesGroup({
        title: 'Status',
        description: 'ZSA Helper goes on running when you close this window. Open it again to come back here.',
    });
    private readonly shortcut = new Adw.ActionRow({ title: 'Pin the overlay', useMarkup: false });
    private readonly shortcutButton = new Gtk.Button({ valign: Gtk.Align.CENTER });
    private readonly rows: { row: Adw.ActionRow; image: Gtk.Image }[] = [];

    constructor(application: Adw.Application, settings: Gio.Settings) {
        const header = new Adw.HeaderBar();
        header.pack_start(new Gtk.Button({ label: 'Quit', actionName: 'app.quit', tooltipText: 'Stop ZSA Helper' }));

        this.group.headerSuffix = new Gtk.Button({
            iconName: 'view-refresh-symbolic',
            actionName: 'app.refresh-layout',
            tooltipText: 'Download the layout again',
            valign: Gtk.Align.CENTER,
            cssClasses: ['flat'],
        });

        const page = new Adw.PreferencesPage();
        page.add(this.group);
        const overlay = new Adw.PreferencesGroup({ title: 'Overlay' });
        this.shortcut.add_suffix(this.shortcutButton);
        overlay.add(this.shortcut);
        const lightKeys = new Adw.SwitchRow({ title: 'Light up pressed keys', subtitle: 'Key presses are never saved or sent, but other X11 apps could see the lit keys. While the overlay is pinned, that is all you type, passwords too' });
        settings.bind('light-pressed-keys', lightKeys, 'active', Gio.SettingsBindFlags.DEFAULT);
        overlay.add(lightKeys);
        page.add(overlay);

        const view = new Adw.ToolbarView({ content: page });
        view.add_top_bar(header);

        this.window = new Adw.ApplicationWindow({
            application,
            title: 'ZSA Helper',
            content: view,
            defaultWidth: 560,
            defaultHeight: 760,
            hideOnClose: true,
        });
    }

    show(keyboard: KeyboardStatus, layout: LayoutStatus, overlay: OverlayStatus, shortcut: ShortcutStatus): void {
        this.shortcut.subtitle = describeShortcut(shortcut, accelerator => {
            const [ok, key, modifiers] = Gtk.accelerator_parse(accelerator);
            return ok ? Gtk.accelerator_get_label(key, modifiers) : '';
        });
        const askAgain = shortcut.state === 'refused' || shortcut.state === 'unanswered';
        this.shortcutButton.visible = askAgain || shortcut.state === 'ready';
        this.shortcutButton.label = askAgain ? 'Ask Again' : 'Change…';
        this.shortcutButton.actionName = askAgain ? 'app.ask-shortcut' : 'app.change-shortcut';

        const rows = [...describeStatus(keyboard, layout), describeOverlay(overlay)];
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

    present(): void {
        this.window.present();
    }
}
