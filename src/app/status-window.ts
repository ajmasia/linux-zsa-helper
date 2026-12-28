import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import { describeStatus, type KeyboardStatus, type StatusLevel } from '../core/status.js';

const LEVELS: Record<StatusLevel, { icon: string; style: string; name: string }> = {
    ok: { icon: 'object-select-symbolic', style: 'success', name: 'OK' },
    warning: { icon: 'dialog-warning-symbolic', style: 'warning', name: 'Warning' },
    error: { icon: 'dialog-error-symbolic', style: 'error', name: 'Error' },
    pending: { icon: 'content-loading-symbolic', style: 'dim-label', name: 'Waiting' },
};

/** The window of the app: how the keyboard is. Closing it leaves the app running. */
export class StatusWindow {
    private readonly window: Adw.ApplicationWindow;
    private readonly group = new Adw.PreferencesGroup({
        title: 'Status',
        description: 'ZSA Helper goes on running when you close this window. Open it again to come back here.',
    });
    private rows: Adw.ActionRow[] = [];

    constructor(application: Adw.Application) {
        const header = new Adw.HeaderBar();
        header.pack_start(new Gtk.Button({ label: 'Quit', actionName: 'app.quit', tooltipText: 'Stop ZSA Helper' }));

        const page = new Adw.PreferencesPage();
        page.add(this.group);

        const view = new Adw.ToolbarView({ content: page });
        view.add_top_bar(header);

        this.window = new Adw.ApplicationWindow({
            application,
            title: 'ZSA Helper',
            content: view,
            defaultWidth: 560,
            defaultHeight: 420,
            hideOnClose: true,
        });
    }

    show(status: KeyboardStatus): void {
        for (const row of this.rows) {
            this.group.remove(row);
        }
        this.rows = describeStatus(status).map(({ title, value, level }) => {
            const row = new Adw.ActionRow({ title, subtitle: value, useMarkup: false, subtitleSelectable: true });
            const { icon, style, name } = LEVELS[level];
            const image = new Gtk.Image({ iconName: icon, tooltipText: name });
            image.add_css_class(style);
            row.add_suffix(image);
            this.group.add(row);
            return row;
        });
    }

    present(): void {
        this.window.present();
    }
}
