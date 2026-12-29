import Cairo from 'cairo';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GdkX11 from 'gi://GdkX11?version=4.0';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import { areaAt, DEFAULT_PLACE, placeOverlay, screenUnder, spotOf, type Place, type Rect, type ScreenArea } from '../core/overlay/placement.js';
import { DEFAULT_LOOK, NO_LOCKS, type OverlayMessage, type Scene } from '../core/overlay/scene.js';
import { drawScene, OVERLAY_SIZE, type Options } from './draw.js';
import type { Drop } from './protocol.js';
import { PointerScreen } from './pointer-screen.js';
import { X11 } from './x11.js';

const FADE_MS = 120;
/** The desktop tells the free area of the screens a moment after the screens. */
const SETTLE_MS = 500;
/** In pixels. Less than this is a click, which does not change its place. */
const DRAG_START = 4;

/**
 * The floating keyboard. No window manager looks after it: it never takes the focus, is not in
 * Alt+Tab, and stays above everything else. Clicks go through it, unless it can be dragged.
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
    private draggable = false;
    /** In X11 pixels. */
    private frame: Rect = { x: 0, y: 0, width: 0, height: 0 };
    /** While it is being dragged: where the pointer took it, and the screen where it was. */
    private grip: { pointer: [number, number]; from: Rect; screen: ScreenArea | null; moved: boolean } | null = null;

    constructor(
        private readonly display: GdkX11.X11Display,
        private readonly onDrop: (drop: Drop) => void,
    ) {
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
        this.surface.connect('layout', () => this.takeClicks());

        const drag = new Gtk.GestureDrag({ button: Gdk.BUTTON_PRIMARY });
        drag.connect('drag-begin', () => this.grab());
        drag.connect('drag-update', () => this.drag());
        drag.connect('drag-end', () => this.drop());
        drag.connect('cancel', () => this.drop());
        this.area.add_controller(drag);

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

    update({ visible, scene, pressed, locks, look, place, atOnce, draggable }: OverlayMessage): void {
        const before = { visible: this.visible, look: this.look, place: this.place };
        this.visible = visible;
        this.look = look;
        this.place = place;
        this.scene = scene;
        this.options = { pressed, locks, keysOnly: look.keysOnly };
        this.area.queue_draw();
        if (draggable !== this.draggable) {
            this.draggable = draggable;
            this.area.set_cursor_from_name(draggable ? 'grab' : null);
            this.takeClicks();
        }
        if (!visible || !draggable) {
            // The layer may be let go before the mouse.
            this.drop();
        }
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
            if (look.scale !== before.look.scale || !samePlace(place, before.place)) {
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
        this.takeClicks();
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
        if (this.grip) {
            return;
        }
        const monitors = this.monitors();
        const wanted = (this.place.inUse ? this.screenInUse : null) ?? this.place.connector;
        const monitor = monitors.find(({ connector }) => connector === wanted) ?? this.display.get_primary_monitor() ?? monitors[0];
        if (!monitor) {
            return;
        }
        const size = { width: OVERLAY_SIZE.width * this.look.scale, height: OVERLAY_SIZE.height * this.look.scale };
        const { x, y, width, height } = placeOverlay(this.freeArea(monitor as GdkX11.X11Monitor), size, this.place.position, this.place.spot);
        this.window.set_default_size(width, height);
        this.window.set_size_request(width, height);

        const scale = this.surface.get_scale_factor();
        const pixels = [x, y, width, height].map(value => Math.round(value * scale)) as [number, number, number, number];
        this.frame = { x: pixels[0], y: pixels[1], width: pixels[2], height: pixels[3] };
        this.x11.placeOnTop(this.surface.get_xid(), ...pixels);
    }

    private grab(): void {
        if (this.visible && this.draggable) {
            this.grip = { pointer: this.x11.pointer(), from: this.frame, screen: this.screenUnderIt(), moved: false };
            this.area.set_cursor_from_name('grabbing');
        }
    }

    /** By the pointer of the display: the one that GTK tells is from the corner of the window, which moves too. */
    private drag(): void {
        const { grip } = this;
        if (!grip) {
            return;
        }
        const [x, y] = this.x11.pointer();
        const [dx, dy] = [x - grip.pointer[0], y - grip.pointer[1]];
        grip.moved ||= Math.hypot(dx, dy) >= DRAG_START;
        if (grip.moved) {
            this.frame = { ...grip.from, x: grip.from.x + dx, y: grip.from.y + dy };
            this.x11.placeOnTop(this.surface.get_xid(), this.frame.x, this.frame.y, this.frame.width, this.frame.height);
        }
    }

    private drop(): void {
        const { grip } = this;
        if (!grip) {
            return;
        }
        this.grip = null;
        this.area.set_cursor_from_name(this.draggable ? 'grab' : null);
        const screen = this.screenUnderIt() ?? grip.screen;
        if (grip.moved && screen) {
            const spot = spotOf(this.logicalFrame(), screen.area);
            const connector = screen.connector === grip.screen?.connector ? null : screen.connector;
            this.place = { ...this.place, position: 'custom', spot, ...(connector && { inUse: false, connector }) };
            this.onDrop({ spot, connector });
        }
        // It may be partly out of the screen, and what changed meanwhile has waited.
        this.move();
    }

    private logicalFrame(): Rect {
        const scale = this.surface.get_scale_factor();
        const { x, y, width, height } = this.frame;
        return { x: x / scale, y: y / scale, width: width / scale, height: height / scale };
    }

    private screenUnderIt(): ScreenArea | null {
        return screenUnder(this.logicalFrame(), this.monitors().map(monitor => ({ connector: monitor.connector, area: this.freeArea(monitor) })));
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

    /** Or lets them through, to what is behind. */
    private takeClicks(): void {
        const region = new Cairo.Region();
        if (this.draggable) {
            // @ts-expect-error The types do not have the methods of the region.
            region.unionRectangle({ x: 0, y: 0, width: this.window.get_width(), height: this.window.get_height() });
        }
        this.surface.set_input_region(region);
    }
}

function samePlace(a: Place, b: Place): boolean {
    return a.position === b.position && a.spot.x === b.spot.x && a.spot.y === b.spot.y && a.inUse === b.inUse && a.connector === b.connector;
}

/** The X11 display, or null when there is none, as in a Wayland session without XWayland. */
export function openDisplay(): GdkX11.X11Display | null {
    const display = Gtk.init_check() ? Gdk.Display.get_default() : null;
    return display instanceof GdkX11.X11Display ? display : null;
}
