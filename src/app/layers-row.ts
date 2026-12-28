import Adw from 'gi://Adw?version=1';
import type Gio from 'gi://Gio';
import { isQuiet, withQuietLayer } from '../core/overlay/quiet-layers.js';
import type { Layout } from '../core/layout/model.js';
import { layerName } from '../core/status.js';
import { quietLayersOf, setQuietLayers } from './settings.js';

/** One switch for each layer of the layout in use: whether it shows the overlay on its own. */
export class LayersRow {
    readonly row = new Adw.ExpanderRow({ title: 'Layers', useMarkup: false });
    private layout: Layout | null = null;
    private readonly switches = new Map<number, Adw.SwitchRow>();

    constructor(private readonly settings: Gio.Settings) {
        settings.connect('changed::quiet-layers', () => this.sync());
        this.sync();
    }

    show(layout: Layout | null): void {
        if (layout === this.layout) {
            return;
        }
        this.layout = layout;
        for (const row of this.switches.values()) {
            this.row.remove(row);
        }
        this.switches.clear();
        const autoMouse = new Set(layout?.navigators.map(({ automouseLayer }) => automouseLayer));
        for (const { index } of layout?.layers ?? []) {
            const row = new Adw.SwitchRow({ title: layerName(layout!, index), subtitle: autoMouse.has(index) ? 'Turned on by the Navigator' : '', useMarkup: false });
            // Before listening, so it is not taken for a change of the user.
            row.active = !isQuiet(quietLayersOf(this.settings), layout!.layoutId, index);
            row.connect('notify::active', () => this.change(layout!.layoutId, index, !row.active));
            this.row.add_row(row);
            this.switches.set(index, row);
        }
        this.sync();
    }

    private change(layoutId: string, layer: number, quiet: boolean): void {
        const current = quietLayersOf(this.settings);
        if (isQuiet(current, layoutId, layer) !== quiet) {
            setQuietLayers(this.settings, withQuietLayer(current, layoutId, layer, quiet));
        }
    }

    private sync(): void {
        const { layout } = this;
        const quiet = quietLayersOf(this.settings);
        for (const [index, row] of this.switches) {
            row.active = !isQuiet(quiet, layout!.layoutId, index);
        }
        const names = (layout?.layers ?? []).filter(({ index }) => isQuiet(quiet, layout!.layoutId, index)).map(({ index }) => layerName(layout!, index));
        if (this.row.enableExpansion !== (layout !== null)) {
            this.row.enableExpansion = layout !== null;
            // Enabling it also opens it.
            this.row.expanded = false;
        }
        this.row.subtitle = !layout
            ? 'Connect the keyboard to choose the ones that show the overlay'
            : names.length === 0
              ? 'All of them show the overlay'
              : `All of them show the overlay but ${names.join(', ')}`;
    }
}
