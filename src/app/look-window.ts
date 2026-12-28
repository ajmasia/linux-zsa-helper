import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';
import { lookRows } from './percent-row.js';
import { presentAnew } from './present-anew.js';

/** The sliders of the overlay, at hand from the top bar, whose menu cannot have them. */
export class LookWindow {
    private readonly window: Adw.ApplicationWindow;

    constructor(
        application: Adw.Application,
        settings: Gio.Settings,
        /** Whether it is in use, to show the overlay meanwhile. */
        onUse: (inUse: boolean) => void,
    ) {
        const group = new Adw.PreferencesGroup({ marginTop: 12, marginBottom: 24, marginStart: 12, marginEnd: 12 });
        lookRows(settings).forEach(row => group.add(row));
        const view = new Adw.ToolbarView({ content: group });
        view.add_top_bar(new Adw.HeaderBar());
        this.window = new Adw.ApplicationWindow({ application, title: 'Opacity and Size', content: view, defaultWidth: 420, resizable: false, hideOnClose: true });

        const keys = new Gtk.ShortcutController();
        keys.add_shortcut(new Gtk.Shortcut({
            trigger: Gtk.KeyvalTrigger.new(Gdk.KEY_Escape, 0 as Gdk.ModifierType),
            action: Gtk.NamedAction.new('window.close'),
        }));
        this.window.add_controller(keys);

        const tell = () => onUse(this.window.visible && this.window.isActive);
        this.window.connect('notify::visible', tell);
        this.window.connect('notify::is-active', tell);
    }

    present(): void {
        presentAnew(this.window);
    }
}
