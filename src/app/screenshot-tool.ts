import GLib from 'gi://GLib';
import Gio from '../lib/gio.js';

const PORTAL = 'org.freedesktop.portal.Desktop';
const PORTAL_PATH = '/org/freedesktop/portal/desktop';

/** Opens the screenshot tool of the desktop, which saves and copies what the user takes. It is done when the user is. */
export async function openScreenshotTool(bus = Gio.DBus.session): Promise<void> {
    const token = `zsa_helper_${GLib.random_int()}`;
    const request = `${PORTAL_PATH}/request/${bus.get_unique_name()!.slice(1).replaceAll('.', '_')}/${token}`;
    let subscription = 0;
    // Before asking: the answer could come first.
    const answered = new Promise<void>(resolve => {
        subscription = bus.signal_subscribe(PORTAL, 'org.freedesktop.portal.Request', 'Response', request, null, Gio.DBusSignalFlags.NONE, () => resolve());
    });
    try {
        const options = { interactive: new GLib.Variant('b', true), handle_token: new GLib.Variant('s', token) };
        await bus.call(PORTAL, PORTAL_PATH, 'org.freedesktop.portal.Screenshot', 'Screenshot', new GLib.Variant('(sa{sv})', ['', options]),
            null, Gio.DBusCallFlags.NONE, -1, null);
        await answered;
    } finally {
        bus.signal_unsubscribe(subscription);
    }
}
