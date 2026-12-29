// Draws the overlay into the PNG files of the README. Run it with scripts/screenshots.sh.
import Cairo from 'cairo';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import { layoutFromOryxJson } from '../src/core/layout/from-oryx.js';
import { NO_LOCKS, sceneFor } from '../src/core/overlay/scene.js';
import { drawScene, OVERLAY_SIZE } from '../src/overlay/draw.js';

const SCALE = 2;
const MARGIN = 24;
/** The one of GNOME in Debian 13, whatever the computer has chosen. */
const FONT = Pango.FontDescription.from_string('Cantarell 11');

const SHOTS = [
    { name: 'overlay-main', layer: 1, pressed: [], keysOnly: false },
    { name: 'overlay-pressed', layer: 0, pressed: [14, 15, 24], keysOnly: false },
    { name: 'overlay-keys-only', layer: 0, pressed: [], keysOnly: true },
];

const [json, folder] = ARGV as [string, string];
const layout = layoutFromOryxJson(JSON.parse(new TextDecoder().decode(GLib.file_get_contents(json)[1])));
const width = OVERLAY_SIZE.width + 2 * MARGIN;
const height = OVERLAY_SIZE.height + 2 * MARGIN;
for (const { name, layer, pressed, keysOnly } of SHOTS) {
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, width * SCALE, height * SCALE);
    const cr = new Cairo.Context(surface);
    cr.scale(SCALE, SCALE);
    const background = new Cairo.LinearGradient(0, 0, width, height);
    background.addColorStopRGBA(0, 0.36, 0.42, 0.62, 1);
    background.addColorStopRGBA(1, 0.62, 0.48, 0.6, 1);
    cr.setSource(background);
    cr.paint();
    cr.translate(MARGIN, MARGIN);
    drawScene(cr, sceneFor(layout, layer, 0), { pressed, locks: NO_LOCKS, keysOnly }, text => {
        const line = PangoCairo.create_layout(cr);
        line.get_context().set_font_description(FONT);
        line.set_text(text, -1);
        return line;
    });
    cr.$dispose();
    surface.writeToPNG(`${folder}/${name}.png`);
}
