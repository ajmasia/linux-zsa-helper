import Gio from './gio.js';

/** A connection of its own to the bus of the session, for what must go away when it closes. */
export function connectToSession(): Gio.DBusConnection {
    return Gio.DBusConnection.new_for_address_sync(
        Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, null),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
        null,
        null,
    );
}
