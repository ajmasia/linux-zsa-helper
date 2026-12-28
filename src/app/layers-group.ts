import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import { isQuiet, withQuietLayer } from '../core/overlay/quiet-layers.js';
import type { Layout } from '../core/layout/model.js';
import { layerName } from '../core/status.js';
import { quietLayersOf, setQuietLayers } from './settings.js';

/** One switch for each layer of the layout in use: whether it shows the overlay on its own. */
export class LayersGroup {
    readonly group = new Adw.PreferencesGroup({ title: 'Show These Layers' });
    /** Undefined until the first time that it shows. */
    private layout: Layout | null | undefined;
    private readonly empty = new Adw.ActionRow({ title: 'No layout', subtitle: 'The layers show here once the layout of the keyboard is loaded' });
    private readonly switches = new Map<number, Adw.SwitchRow>();

    constructor(private readonly settings: Gio.Settings) {
        settings.connect('changed::quiet-layers', () => this.sync());
        this.group.add(this.empty);
        this.show(null);
    }

    show(layout: Layout | null): void {
        if (layout === this.layout) {
            return;
        }
        this.layout = layout;
        for (const row of this.switches.values()) {
            this.group.remove(row);
        }
        this.switches.clear();
        this.empty.visible = !layout;
        this.group.description = layout
            ? 'The overlay does not show on its own for a layer that is off, and the top bar names the base one.'
            : '';
        if (!layout) {
            return;
        }
        const autoMouse = new Set(layout.navigators.map(({ automouseLayer }) => automouseLayer));
        for (const { index } of layout.layers) {
            const row = new Adw.SwitchRow({ title: layerName(layout, index), subtitle: autoMouse.has(index) ? 'Turned on by the Navigator' : '', useMarkup: false });
            // Before listening, so it is not taken for a change of the user.
            row.active = !isQuiet(quietLayersOf(this.settings), layout.layoutId, index);
            row.connect('notify::active', () => this.change(layout.layoutId, index, !row.active));
            // Without it, no layer shows on its own.
            this.settings.bind('show-on-hold', row, 'sensitive', Gio.SettingsBindFlags.GET);
            this.group.add(row);
            this.switches.set(index, row);
        }
    }

    private change(layoutId: string, layer: number, quiet: boolean): void {
        const current = quietLayersOf(this.settings);
        if (isQuiet(current, layoutId, layer) !== quiet) {
            setQuietLayers(this.settings, withQuietLayer(current, layoutId, layer, quiet));
        }
    }

    private sync(): void {
        const { layout } = this;
        if (!layout) {
            return;
        }
        const quiet = quietLayersOf(this.settings);
        for (const [index, row] of this.switches) {
            row.active = !isQuiet(quiet, layout.layoutId, index);
        }
    }
}
