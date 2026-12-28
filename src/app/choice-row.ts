import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';

/** A row to choose one of a list that may change while it is on the screen. */
export class ChoiceRow {
    readonly row: Adw.ComboRow;
    private labels: readonly string[] = [];
    private updating = false;

    constructor(title: string, onChoose: (index: number) => void) {
        this.row = new Adw.ComboRow({ title });
        this.row.connect('notify::selected', () => {
            if (!this.updating && this.row.selected < this.labels.length) {
                onChoose(this.row.selected);
            }
        });
    }

    show(labels: readonly string[], selected: number): void {
        this.updating = true;
        // A new list closes the open one.
        if (labels.length !== this.labels.length || labels.some((label, i) => label !== this.labels[i])) {
            this.labels = labels;
            this.row.model = Gtk.StringList.new([...labels]);
        }
        this.row.selected = selected;
        this.updating = false;
    }
}
