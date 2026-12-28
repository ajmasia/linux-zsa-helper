// The part of GdkX11 that the overlay uses. Its package of types brings the ones of all of Xlib.
declare module 'gi://GdkX11?version=4.0' {
    import type Gdk from 'gi://Gdk?version=4.0';

    namespace GdkX11 {
        class X11Display extends Gdk.Display {
            get_primary_monitor(): Gdk.Monitor | null;
        }
        class X11Monitor extends Gdk.Monitor {
            get_workarea(): Gdk.Rectangle;
        }
        class X11Surface extends Gdk.Surface {
            get_xid(): number;
            set_frame_sync_enabled(enabled: boolean): void;
            set_user_time(timestamp: number): void;
            set_skip_taskbar_hint(skips: boolean): void;
            set_skip_pager_hint(skips: boolean): void;
        }
    }
    export default GdkX11;
}
