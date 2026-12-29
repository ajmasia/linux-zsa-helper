// The process of the overlay. GTK has one backend for each process, and the overlay needs X11 while
// the window of the app does not. The app starts it, writes an `OverlayMessage` in each line of its
// input, and closes that input to end it.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import System from 'system';
import type { OverlayMessage } from '../core/overlay/scene.js';
import Gio from '../lib/gio.js';
import { NO_DISPLAY_EXIT, READY_LINE } from './protocol.js';
import { openDisplay, OverlayWindow } from './window.js';

GLib.set_prgname('zsa-helper-overlay');

const display = openDisplay();
if (!display) {
    System.exit(NO_DISPLAY_EXIT);
}
Adw.init();
const overlay = new OverlayWindow(display!, drop => print(JSON.stringify(drop)));
print(READY_LINE);

const loop = new GLib.MainLoop(null, false);
const input = new Gio.DataInputStream({ baseStream: Gio.File.new_for_path('/dev/stdin').read(null) });

async function follow(): Promise<void> {
    for (;;) {
        const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, null);
        if (line === null) {
            return;
        }
        overlay.update(JSON.parse(new TextDecoder().decode(line)) as OverlayMessage);
    }
}

let exitCode = 0;
follow()
    .catch(e => {
        printerr(`[zsa-helper] the overlay failed: ${e}`);
        exitCode = 1;
    })
    .finally(() => loop.quit());
loop.run();
System.exit(exitCode);
