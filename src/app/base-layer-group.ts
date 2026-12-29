import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import type { Layout } from '../core/layout/model.js';
import { ChoiceRow } from './choice-row.js';
import { baseLayersOf, chooseBaseLayer } from './settings.js';

/** The layer of the layout in use on which the overlay hides. */
export class BaseLayerGroup {
    readonly group = new Adw.PreferencesGroup({
        title: 'Base Layer',
        description: 'The overlay hides on the base layer. Automatic follows the layer your keyboard rests on.',
        visible: false,
    });
    private layout: Layout | null = null;
    private readonly choice = new ChoiceRow('Base layer', index => this.choose(index));

    constructor(private readonly settings: Gio.Settings) {
        this.group.add(this.choice.row);
        settings.connect('changed::base-layers', () => this.sync());
    }

    show(layout: Layout | null): void {
        if (layout !== this.layout) {
            this.layout = layout;
            this.group.visible = layout !== null;
            this.sync();
        }
    }

    private choose(index: number): void {
        if (this.layout) {
            // The first one is the automatic one.
            chooseBaseLayer(this.settings, this.layout.layoutId, this.layout.layers[index - 1]?.index ?? null);
        }
    }

    private sync(): void {
        const { layout } = this;
        if (!layout) {
            return;
        }
        const chosen = baseLayersOf(this.settings)[layout.layoutId];
        // Not found, it goes to the automatic one, which is what the overlay does too.
        const position = layout.layers.findIndex(({ index }) => index === chosen) + 1;
        this.choice.show(['Automatic', ...layout.layers.map(({ title }) => title)], position);
    }
}
