import Cairo from 'cairo';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GdkX11 from 'gi://GdkX11?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';
import { DEFAULT_LOOK, NO_LOCKS, type OverlayMessage, type Scene } from '../core/overlay/scene.js';
import { drawScene, OVERLAY_SIZE, type Options } from './draw.js';
import { X11 } from './x11.js';

const FADE_MS = 120;
/** Distance to the edge of the screen, in logical pixels. */
const MARGIN = 48;

/**
 * The floating keyboard. No window manager looks after it: it never takes the focus, is not in
 * Alt+Tab, and stays above everything else. Clicks go through it.
 */
export class OverlayWindow {
    private readonly window: Gtk.Window;
    private readonly area = new Gtk.DrawingArea();
    private readonly surface: GdkX11.X11Surface;
    private readonly x11 = new X11();
    private readonly fade: Adw.TimedAnimation;
    private scene: Scene | null = null;
    private look = DEFAULT_LOOK;
    private options: Options = { pressed: [], locks: NO_LOCKS, keysOnly: false };
    private visible = false;

    constructor(private readonly display: GdkX11.X11Display) {
        const css = new Gtk.CssProvider();
        css.load_from_string('window.overlay { background: none; box-shadow: none; }');
        Gtk.StyleContext.add_provider_for_display(display, css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

        this.window = new Gtk.Window({ title: 'ZSA Helper overlay', decorated: false, resizable: false, canFocus: false, opacity: 0, child: this.area });
        this.window.cssClasses = ['overlay'];
        this.area.set_draw_func((_area, cr, width) => {
            if (this.scene) {
                const scale = width / OVERLAY_SIZE.width;
                cr.scale(scale, scale);
                drawScene(cr, this.scene, this.options, text => this.area.create_pango_layout(text));
            }
            cr.$dispose();
        });

        // `window.realize()` would be the one of Gtk.Native, which needs the window realized.
        Gtk.Widget.prototype.realize.call(this.window);
        this.surface = this.window.get_surface() as GdkX11.X11Surface;
        display.sync();
        this.x11.setOverrideRedirect(this.surface.get_xid());
        // GTK sets its own input region when it lays out the window.
        this.surface.connect('layout', () => this.letClicksThrough());

        this.fade = new Adw.TimedAnimation({
            widget: this.window,
            duration: FADE_MS,
            easing: Adw.Easing.EASE_OUT_QUAD,
            target: Adw.CallbackAnimationTarget.new(value => (this.window.opacity = value)),
        });
        this.fade.connect('done', () => {
            if (!this.visible) {
                this.window.visible = false;
            }
        });

        const place = () => this.place();
        display.get_monitors().connect('items-changed', place);
        this.surface.connect('notify::scale-factor', place);
    }

    update({ visible, scene, pressed, locks, look }: OverlayMessage): void {
        const { scale, opacity } = this.look;
        this.look = look;
        this.scene = scene;
        this.options = { pressed, locks, keysOnly: look.keysOnly };
        this.area.queue_draw();
        if (visible === this.visible) {
            if (visible && look.scale !== scale) {
                this.place();
            }
            if (!visible || look.opacity === opacity) {
                return;
            }
        }
        this.visible = visible;
        this.fade.pause();
        if (visible) {
            this.place();
            // Not `present()`, which asks for the focus.
            this.window.visible = true;
            this.letClicksThrough();
        }
        this.fade.valueFrom = this.window.opacity;
        this.fade.valueTo = visible ? look.opacity : 0;
        this.fade.play();
    }

    /** At the bottom centre of the main screen, smaller if it does not fit. */
    private place(): void {
        const monitor = this.display.get_primary_monitor() ?? this.display.get_monitors().get_item(0);
        if (!monitor) {
            return;
        }
        const area = (monitor as GdkX11.X11Monitor).get_workarea();
        const fit = Math.min(this.look.scale, (area.width - MARGIN) / OVERLAY_SIZE.width, (area.height - MARGIN) / OVERLAY_SIZE.height);
        const width = Math.round(OVERLAY_SIZE.width * fit);
        const height = Math.round(OVERLAY_SIZE.height * fit);
        this.window.set_default_size(width, height);
        this.window.set_size_request(width, height);

        const x = area.x + (area.width - width) / 2;
        const y = Math.max(area.y, area.y + area.height - height - MARGIN);
        const scale = this.surface.get_scale_factor();
        const pixels = [x, y, width, height].map(value => Math.round(value * scale)) as [number, number, number, number];
        this.x11.placeOnTop(this.surface.get_xid(), ...pixels);
    }

    private letClicksThrough(): void {
        this.surface.set_input_region(new Cairo.Region());
    }
}

/** The X11 display, or null when there is none, as in a Wayland session without XWayland. */
export function openDisplay(): GdkX11.X11Display | null {
    const display = Gtk.init_check() ? Gdk.Display.get_default() : null;
    return display instanceof GdkX11.X11Display ? display : null;
}
