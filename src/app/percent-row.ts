import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

/** How the overlay looks, which the preferences and the window of the top bar change. */
export function lookRows(settings: Gio.Settings): Adw.ActionRow[] {
    return [percentRow(settings, 'opacity', 'Opacity', 0.3, 1), percentRow(settings, 'scale', 'Size', 0.5, 2)];
}

/** A row with a slider for a setting that is a part of one, and its percentage. */
function percentRow(settings: Gio.Settings, name: string, title: string, min: number, max: number): Adw.ActionRow {
    const row = new Adw.ActionRow({ title });
    // Without decimals in the percentage, whatever the size of the slider is.
    const scale = new Gtk.Scale({
        adjustment: new Gtk.Adjustment({ lower: min, upper: max, stepIncrement: 0.05, pageIncrement: 0.1 }),
        roundDigits: 2,
        drawValue: false,
        widthRequest: 200,
        valign: Gtk.Align.CENTER,
    });
    scale.update_property([Gtk.AccessibleProperty.LABEL], [title]);
    // The wheel moves the page, and not the slider that goes by under the pointer.
    const controllers = scale.observe_controllers();
    for (let i = 0; i < controllers.get_n_items(); i++) {
        const controller = controllers.get_item(i);
        if (controller instanceof Gtk.EventControllerScroll) {
            controller.propagationPhase = Gtk.PropagationPhase.NONE;
        }
    }
    const percentage = new Gtk.Label({ widthChars: 6, xalign: 1, cssClasses: ['numeric', 'dim-label'] });
    const show = () => {
        percentage.label = `${Math.round(scale.get_value() * 100)} %`;
    };
    scale.connect('value-changed', show);
    settings.bind(name, scale.get_adjustment(), 'value', Gio.SettingsBindFlags.DEFAULT);
    show();
    row.add_suffix(scale);
    row.add_suffix(percentage);
    return row;
}
