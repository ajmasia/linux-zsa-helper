import GLib from 'gi://GLib';
import { errorMessage } from '../lib/errors.js';
import Gio from '../lib/gio.js';
import { APP_ID } from './app-id.js';
import { openScreenshotTool } from './screenshot-tool.js';

const TIMEOUT_MS = 1000;

/**
 * What the shortcut runs: the app hides the overlay and opens the tool. Without the app, or if it does not answer, the
 * tool opens all the same, as the key is no longer the one of the desktop.
 */
export async function takeScreenshot(): Promise<void> {
    try {
        await Gio.DBus.session.call(APP_ID, `/${APP_ID.replaceAll('.', '/')}`, 'org.gtk.Actions', 'Activate',
            new GLib.Variant('(sava{sv})', ['screenshot', [], {}]), null, Gio.DBusCallFlags.NO_AUTO_START, TIMEOUT_MS, null);
    } catch {
        try {
            await openScreenshotTool();
        } catch (e) {
            printerr(`[zsa-helper] the screenshot tool could not be opened: ${errorMessage(e)}`);
        }
    }
}
