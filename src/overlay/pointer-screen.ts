import type Gdk from 'gi://Gdk?version=4.0';
import { ScreenSearch } from '../core/overlay/screen-search.js';
import { Timer } from '../core/scheduler.js';
import { glibScheduler } from '../lib/scheduler.js';
import type { X11 } from './x11.js';

const POLL_MS = 4;

/**
 * Finds the screen where the pointer is, which the desktop does not tell to apps: it puts new windows there. So it
 * shows one that cannot be seen, until the desktop has placed it. It is not of GTK, which would have it in one
 * workspace: in the last one, GNOME would add another after it.
 */
export class PointerScreen extends ScreenSearch {
    constructor(monitors: () => Gdk.Monitor[], scale: () => number, x11: X11) {
        const timer = new Timer(glibScheduler);
        let window = 0;
        const look = () => {
            const place = x11.placeOf(window);
            if (!place) {
                timer.start(look, POLL_MS);
                return;
            }
            const [x, y] = place.map(value => value / scale()) as [number, number];
            const monitor = monitors().find(({ geometry }) => x >= geometry.x && y >= geometry.y && x < geometry.x + geometry.width && y < geometry.y + geometry.height);
            this.answer(monitor?.connector ?? null);
        };
        super(glibScheduler, asking => {
            timer.cancel();
            // Without the window, the time to answer goes by, and the overlay shows on the main screen.
            try {
                if (asking) {
                    window = x11.showHiddenWindow('ZSA Helper screen');
                    timer.start(look, POLL_MS);
                } else if (window) {
                    const shown = window;
                    window = 0;
                    x11.destroy(shown);
                }
            } catch (e) {
                printerr(`[zsa-helper] cannot find the screen in use: ${e}`);
            }
        });
    }
}
