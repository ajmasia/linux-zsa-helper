import Cairo from 'cairo';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GdkX11 from 'gi://GdkX11?version=4.0';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import { areaAt, DEFAULT_PLACE, placeOverlay, type Rect } from '../core/overlay/placement.js';
import { DEFAULT_LOOK, NO_LOCKS, type OverlayMessage, type Scene } from '../core/overlay/scene.js';
import { drawScene, OVERLAY_SIZE, type Options } from './draw.js';
import { PointerScreen } from './pointer-screen.js';
import { X11 } from './x11.js';

const FADE_MS = 120;
/** The desktop tells the free area of the screens a moment after the screens. */
const SETTLE_MS = 500;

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
    private place = DEFAULT_PLACE;
    /** Where the pointer was when it appeared; null if it could not be known. */
    private screenInUse: string | null = null;
    private readonly pointerScreen: PointerScreen;
    private settling = 0;
    private readonly followed = new WeakSet<GdkX11.X11Monitor>();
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
        // The window manager may not tell that a frame of such a window is drawn, and GTK would wait for it for ever.
        this.surface.set_frame_sync_enabled(false);
        this.pointerScreen = new PointerScreen(() => this.monitors(), () => this.surface.get_scale_factor(), this.x11);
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

        display.get_monitors().connect('items-changed', () => this.followScreens());
        this.followScreens();
        this.surface.connect('notify::scale-factor', () => this.move());
    }

    update({ visible, scene, pressed, locks, look, place, atOnce }: OverlayMessage): void {
        const before = { visible: this.visible, look: this.look, place: this.place };
        this.visible = visible;
        this.look = look;
        this.place = place;
        this.scene = scene;
        this.options = { pressed, locks, keysOnly: look.keysOnly };
        this.area.queue_draw();
        if (!visible) {
            if (before.visible) {
                this.pointerScreen.cancel();
            }
            if (atOnce) {
                // Also while it was already fading out.
                this.fade.pause();
                this.window.visible = false;
                this.window.opacity = 0;
            } else if (before.visible) {
                this.fadeTo(0);
            }
            return;
        }
        // Until it is gone it stays where it was, also when it comes back while it fades out.
        const appears = !before.visible && !this.window.visible;
        if (place.inUse && (appears || !before.place.inUse)) {
            this.pointerScreen.start(connector => {
                this.screenInUse = connector;
                this.show();
            });
        } else if (this.pointerScreen.searching && place.inUse) {
            // It shows with all of this once the screen is known.
        } else if (!before.visible || this.pointerScreen.searching) {
            this.pointerScreen.cancel();
            this.show();
        } else {
            if (look.scale !== before.look.scale || place.position !== before.place.position || place.inUse !== before.place.inUse || place.connector !== before.place.connector) {
                this.move();
            }
            if (look.opacity !== before.look.opacity) {
                this.fadeTo(look.opacity);
            }
        }
    }

    private show(): void {
        this.move();
        // Not `present()`, which asks for the focus.
        this.window.visible = true;
        this.letClicksThrough();
        this.fadeTo(this.look.opacity);
    }

    private fadeTo(opacity: number): void {
        this.fade.pause();
        this.fade.valueFrom = this.window.opacity;
        this.fade.valueTo = opacity;
        this.fade.play();
    }

    /** Screens come and go, and also change their size and place. */
    private followScreens(): void {
        const changed = () => {
            this.move();
            if (this.settling) {
                GLib.Source.remove(this.settling);
            }
            this.settling = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
                this.settling = 0;
                this.move();
                return GLib.SOURCE_REMOVE;
            });
        };
        for (const monitor of this.monitors()) {
            if (!this.followed.has(monitor)) {
                this.followed.add(monitor);
                monitor.connect('notify::geometry', changed);
            }
        }
        changed();
    }

    private monitors(): GdkX11.X11Monitor[] {
        const monitors = this.display.get_monitors();
        return Array.from({ length: monitors.get_n_items() }, (_, i) => monitors.get_item(i) as GdkX11.X11Monitor);
    }

    /** To the place that the user chose, or to the main screen while that one is not connected or known. */
    private move(): void {
        const monitors = this.monitors();
        const wanted = (this.place.inUse ? this.screenInUse : null) ?? this.place.connector;
        const monitor = monitors.find(({ connector }) => connector === wanted) ?? this.display.get_primary_monitor() ?? monitors[0];
        if (!monitor) {
            return;
        }
        const size = { width: OVERLAY_SIZE.width * this.look.scale, height: OVERLAY_SIZE.height * this.look.scale };
        const { x, y, width, height } = placeOverlay(this.freeArea(monitor as GdkX11.X11Monitor), size, this.place.position);
        this.window.set_default_size(width, height);
        this.window.set_size_request(width, height);

        const scale = this.surface.get_scale_factor();
        const pixels = [x, y, width, height].map(value => Math.round(value * scale)) as [number, number, number, number];
        this.x11.placeOnTop(this.surface.get_xid(), ...pixels);
    }

    /**
     * XWayland does not tell the new size of a screen when only the scale of another one changes, and the area
     * of GTK is cut to it. The desktop tells the right one.
     */
    private freeArea(monitor: GdkX11.X11Monitor): Rect {
        const scale = this.surface.get_scale_factor();
        const { x, y } = monitor.get_geometry();
        const area = areaAt(this.x11.freeAreas(), x * scale, y * scale);
        return area ? { x: area.x / scale, y: area.y / scale, width: area.width / scale, height: area.height / scale } : monitor.get_workarea();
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
