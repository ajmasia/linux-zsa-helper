import type Gtk from 'gi://Gtk?version=4.0';

/** From the top bar, which does not give the focus to a window that is open behind others: only to a new one. */
export function presentAnew(window: Gtk.Window): void {
    if (!window.isActive) {
        window.visible = false;
    }
    window.present();
}
