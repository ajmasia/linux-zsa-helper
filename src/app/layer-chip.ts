import Cairo from 'cairo';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';

/** The one of the icons of the top bar. */
const HEIGHT = 16;
/** The extension only draws a picture with its own shape when it is clearly wider than tall. */
const MIN_WIDTH = HEIGHT * 1.5;
const TEXT_SIZE = 11;
const PADDING = 6;
const RADIUS = 4;
/** Between the icon and the chip. */
const GAP = 4;
/** The side of the drawing of the icon, as in `data/icons`. */
const ICON_SIDE = 18;

/**
 * The pictures of the active layer for the top bar: a filled chip with its name cut out, alone or next
 * to the icon, as in the macOS app. The desktop does not colour pictures, so they have the white of its other icons.
 */
export class LayerChips {
    private readonly folder: string;
    private readonly files: string[] = [];

    /** In a folder that goes away with the session. */
    constructor(parent = GLib.get_user_runtime_dir()) {
        this.folder = GLib.build_filenamev([parent, 'zsa-helper']);
    }

    /**
     * Draws the name of the layer, next to the icon or alone, or the icon without one, and gives its file.
     * Each has its own, also after starting again, as the desktop only reads new ones.
     */
    draw(layer: string | null, { withIcon, connected }: { withIcon: boolean; connected: boolean }): string {
        GLib.mkdir_with_parents(this.folder, 0o700);
        const file = `${this.folder}/top-bar-${GLib.get_monotonic_time()}.svg`;
        this.files.push(file);
        if (layer === null) {
            write(file, MIN_WIDTH, cr => drawIcon(cr, (MIN_WIDTH - HEIGHT) / 2, connected ? 1 : 0.4));
        } else {
            const text = nameText(layer);
            const left = withIcon ? HEIGHT + GAP : 0;
            const chip = Math.max(MIN_WIDTH, text.get_pixel_size()[0] + 2 * PADDING);
            write(file, left + chip, cr => {
                if (withIcon) {
                    drawIcon(cr, 0, 1);
                }
                drawChip(cr, text, left, chip);
            });
        }
        // The desktop may still be reading the one before.
        while (this.files.length > 2) {
            GLib.unlink(this.files.shift()!);
        }
        return file;
    }

    clear(): void {
        this.files.splice(0).forEach(file => GLib.unlink(file));
    }
}

function write(file: string, width: number, draw: (cr: Cairo.Context) => void): void {
    const surface = new Cairo.SVGSurface(file, width, HEIGHT);
    const cr = new Cairo.Context(surface);
    cr.setSourceRGB(1, 1, 1);
    draw(cr);
    cr.$dispose();
    surface.finish();
    // Cairo measures in points, and the top bar in pixels.
    const [, bytes] = GLib.file_get_contents(file);
    GLib.file_set_contents(file, new TextDecoder().decode(bytes).replace(/(width|height)="([\d.]+)pt"/g, '$1="$2"'));
}

function nameText(name: string): Pango.Layout {
    const text = Pango.Layout.new(PangoCairo.FontMap.get_default().create_context());
    const settings = Gdk.Display.get_default() && Gtk.Settings.get_default();
    const font = Pango.FontDescription.from_string(settings?.gtkFontName ?? 'Sans');
    font.set_weight(Pango.Weight.BOLD);
    font.set_absolute_size(TEXT_SIZE * Pango.SCALE);
    text.set_font_description(font);
    text.set_text(name, -1);
    return text;
}

/** The name is a hole of the chip, so it has the colour of the bar. */
function drawChip(cr: Cairo.Context, text: Pango.Layout, left: number, width: number): void {
    const [textWidth, textHeight] = text.get_pixel_size();
    cr.pushGroup();
    cr.setSourceRGB(1, 1, 1);
    roundedRectangle(cr, left, 0, width, HEIGHT, RADIUS);
    cr.fill();
    // Not as a path with holes: the strokes of some fonts overlap, and would leave specks.
    cr.setOperator(Cairo.Operator.DEST_OUT);
    cr.moveTo(left + (width - textWidth) / 2, (HEIGHT - textHeight) / 2);
    PangoCairo.show_layout(cr, text);
    cr.popGroupToSource();
    cr.setOperator(Cairo.Operator.OVER);
    cr.paint();
}

/** The same drawing as `data/icons`. */
function drawIcon(cr: Cairo.Context, left: number, opacity: number): void {
    cr.save();
    cr.setSourceRGBA(1, 1, 1, opacity);
    cr.translate(left, 0);
    cr.scale(HEIGHT / ICON_SIDE, HEIGHT / ICON_SIDE);
    [1.8, 0.6, 0, 1.2].forEach((stagger, column) => {
        for (let row = 0; row < 3; row++) {
            roundedRectangle(cr, 1.2 + 4 * column, 1.2 + stagger + 4 * row, 3.2, 3.2, 0.9);
        }
    });
    cr.translate(14.1, 15.5);
    cr.rotate((14 * Math.PI) / 180);
    roundedRectangle(cr, -2.5, -1.5, 5, 3, 0.9);
    cr.fill();
    cr.restore();
}

function roundedRectangle(cr: Cairo.Context, x: number, y: number, width: number, height: number, radius: number): void {
    const right = Math.PI / 2;
    cr.newSubPath();
    cr.arc(x + width - radius, y + radius, radius, -right, 0);
    cr.arc(x + width - radius, y + height - radius, radius, 0, right);
    cr.arc(x + radius, y + height - radius, radius, right, 2 * right);
    cr.arc(x + radius, y + radius, radius, 2 * right, 3 * right);
    cr.closePath();
}
