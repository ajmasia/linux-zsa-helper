import Gdk from 'gi://Gdk?version=4.0';
import GdkX11 from 'gi://GdkX11?version=4.0';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

/** It usually takes less than 30 ms. */
const TIMEOUT_MS = 200;

/**
 * Finds the screen where the pointer is, which the desktop does not tell to apps: it puts new windows there. This one
 * cannot be seen, has the size of a pixel, and does not ask for the focus.
 */
export class PointerScreen {
    private readonly window = new Gtk.Window({ title: 'ZSA Helper screen', decorated: false, defaultWidth: 1, defaultHeight: 1, opacity: 0, focusable: false });
    private readonly surface: GdkX11.X11Surface;
    private onFound: ((connector: string | null) => void) | null = null;
    private timeout = 0;

    constructor(private readonly display: Gdk.Display) {
        Gtk.Widget.prototype.realize.call(this.window);
        this.surface = this.window.get_surface() as GdkX11.X11Surface;
        // As if the user had never used it: it does not get the focus.
        this.surface.set_user_time(0);
        this.surface.set_skip_taskbar_hint(true);
        this.surface.set_skip_pager_hint(true);
        // The first one comes once the desktop has placed it.
        this.surface.connect('layout', () => this.finish(this.display.get_monitor_at_surface(this.surface)?.connector ?? null));
    }

    get searching(): boolean {
        return this.onFound !== null;
    }

    /** Tells the connector of the screen, or null if it cannot be known. */
    find(onFound: (connector: string | null) => void): void {
        this.cancel();
        this.onFound = onFound;
        this.timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TIMEOUT_MS, () => {
            this.timeout = 0;
            this.finish(null);
            return GLib.SOURCE_REMOVE;
        });
        // Not `present()`, which asks for the focus.
        this.window.visible = true;
    }

    cancel(): void {
        this.onFound = null;
        if (this.timeout) {
            GLib.Source.remove(this.timeout);
            this.timeout = 0;
        }
        this.window.visible = false;
    }

    private finish(connector: string | null): void {
        const { onFound } = this;
        if (onFound) {
            this.cancel();
            onFound(connector);
        }
    }
}
