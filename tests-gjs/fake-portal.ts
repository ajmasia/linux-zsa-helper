import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const PORTAL = 'org.freedesktop.portal.Desktop';
const BACKEND = 'org.freedesktop.impl.portal.desktop.gnome';
const DIALOG = 'org.gnome.Settings.GlobalShortcutsProvider';
const PORTAL_PATH = '/org/freedesktop/portal/desktop';
const SHORTCUTS = 'org.freedesktop.portal.GlobalShortcuts';
const REGISTRY = 'org.freedesktop.host.portal.Registry';
const INTERFACES = `<node>
  <interface name="${REGISTRY}">
    <method name="Register"><arg type="s" direction="in"/><arg type="a{sv}" direction="in"/></method>
  </interface>
  <interface name="${SHORTCUTS}">
    <method name="CreateSession"><arg type="a{sv}" direction="in"/><arg type="o" direction="out"/></method>
    <method name="BindShortcuts">
      <arg type="o" direction="in"/><arg type="a(sa{sv})" direction="in"/><arg type="s" direction="in"/><arg type="a{sv}" direction="in"/>
      <arg type="o" direction="out"/>
    </method>
  </interface>
</node>`;

/** Without the folders of services: the usual configuration would start the ones of the computer, such as the real portal. */
const BUS_CONFIG = (dir: string) => `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:dir=${dir}</listen>
  <policy context="default"><allow send_destination="*"/><allow eavesdrop="true"/><allow own="*"/></policy>
</busconfig>`;

type Bound = [id: string, details: Record<string, GLib.Variant>][];

/** A bus of its own with a portal that answers like the one of GNOME 48. Nothing gets to the bus of the session. */
export class FakePortal {
    /** Whether the user accepts the shortcut, or `null` while they have not answered. */
    accepts: boolean | null = true;
    /** Whether it knows the app by its desktop file. */
    installed = true;
    /** The keys that the desktop has saved, or nothing if the user took them away. */
    trigger: string | null = 'Press <Alt><Super>k';
    /** The id that the desktop has saved: it does not ask about it again. */
    known = '';
    registered: string[] = [];
    asked: { id: string; description: string; trigger: string }[] = [];
    session = '';
    private readonly bus: Gio.Subprocess;
    private readonly address: string;
    private readonly connection: Gio.DBusConnection;
    private name = 0;
    private backend = 0;
    private dialog = 0;
    private pending = '';
    private client = '';

    constructor() {
        // Not `Gio.TestDBus`, which crashes GJS when it ends.
        const dir = GLib.dir_make_tmp('zsa-helper-bus-XXXXXX');
        GLib.file_set_contents(`${dir}/bus.conf`, BUS_CONFIG(dir));
        this.bus = Gio.Subprocess.new(['dbus-daemon', `--config-file=${dir}/bus.conf`, '--nofork', '--print-address'], Gio.SubprocessFlags.STDOUT_PIPE);
        const [line] = new Gio.DataInputStream({ baseStream: this.bus.get_stdout_pipe()! }).read_line(null);
        this.address = new TextDecoder().decode(line!);
        this.connection = this.connect();
        const node = Gio.DBusNodeInfo.new_for_xml(INTERFACES);
        for (const name of [REGISTRY, SHORTCUTS]) {
            this.connection.register_object(PORTAL_PATH, node.lookup_interface(name)!, (_bus, sender, _path, _interface, method, parameters, invocation) =>
                this.onCall(sender!, method, parameters, invocation), null, null);
        }
        this.appear();
    }

    connect = (): Gio.DBusConnection =>
        Gio.DBusConnection.new_for_address_sync(
            this.address,
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
            null,
            null,
        );

    appear(): void {
        this.name = Gio.bus_own_name_on_connection(this.connection, PORTAL, Gio.BusNameOwnerFlags.NONE, null, null);
    }

    disappear(): void {
        Gio.bus_unown_name(this.name);
    }

    startBackend(): void {
        this.backend = Gio.bus_own_name_on_connection(this.connection, BACKEND, Gio.BusNameOwnerFlags.NONE, null, null);
    }

    /** The process of the question ends, and with it the question. */
    crashDialog(): void {
        Gio.bus_unown_name(this.dialog);
        this.dialog = 0;
        this.respond(this.pending, 2, {});
        this.pending = '';
    }

    /** The process that holds the keys ends. The portal goes on, and gives up on its question. */
    crashBackend(): void {
        Gio.bus_unown_name(this.backend);
        this.backend = 0;
        this.session = '';
        if (this.pending) {
            this.respond(this.pending, 2, {});
            this.pending = '';
        }
    }

    down(): void {
        this.disappear();
        if (this.backend) {
            Gio.bus_unown_name(this.backend);
        }
        this.connection.close_sync(null);
        this.bus.force_exit();
        this.bus.wait(null);
    }

    press(id = this.known, session = this.session): void {
        this.signal(PORTAL_PATH, SHORTCUTS, 'Activated', new GLib.Variant('(osta{sv})', [session, id, 0, {}]));
    }

    change(trigger: string | null): void {
        this.trigger = trigger;
        this.signal(PORTAL_PATH, SHORTCUTS, 'ShortcutsChanged', new GLib.Variant('(oa(sa{sv}))', [this.session, this.shortcuts(this.known)]));
    }

    private shortcuts(id: string): Bound {
        return [[id, this.trigger === null ? {} : { trigger_description: new GLib.Variant('s', this.trigger) }]];
    }

    private onCall(sender: string, method: string, parameters: GLib.Variant, invocation: Gio.DBusMethodInvocation): void {
        this.client = sender;
        const values = parameters.deepUnpack() as unknown[];
        if (method === 'Register') {
            if (this.installed) {
                this.registered.push(values[0] as string);
                invocation.return_value(null);
            } else {
                invocation.return_dbus_error('org.freedesktop.portal.Error.Failed', 'App info not found');
            }
            return;
        }
        const options = values.at(-1) as Record<string, GLib.Variant>;
        const token = options.handle_token!.deepUnpack() as string;
        const from = sender.slice(1).replaceAll('.', '_');
        const request = `${PORTAL_PATH}/request/${from}/${token}`;
        invocation.return_value(new GLib.Variant('(o)', [request]));

        if (method === 'CreateSession') {
            if (!this.backend) {
                this.startBackend();
            }
            this.session = `${PORTAL_PATH}/session/${from}/${options.session_handle_token!.deepUnpack() as string}`;
            this.respond(request, 0, { session_handle: new GLib.Variant('s', this.session) });
            return;
        }
        const [[id, details]] = values[1] as [Bound[number]];
        const text = (name: string) => details[name]!.deepUnpack() as string;
        if (!this.installed) {
            this.respond(request, 2, {});
            return;
        }
        const known = id === this.known;
        if (!known) {
            this.asked.push({ id, description: text('description'), trigger: text('preferred_trigger') });
            if (this.accepts === null) {
                this.pending = request;
                this.dialog = Gio.bus_own_name_on_connection(this.connection, DIALOG, Gio.BusNameOwnerFlags.NONE, null, null);
                return;
            }
            if (this.accepts) {
                this.known = id;
            }
        }
        const shortcuts = new GLib.Variant('a(sa{sv})', this.shortcuts(id));
        this.respond(request, 2, known || this.accepts ? { shortcuts } : {});
    }

    private respond(request: string, code: number, results: Record<string, GLib.Variant>): void {
        this.signal(request, 'org.freedesktop.portal.Request', 'Response', new GLib.Variant('(ua{sv})', [code, results]));
    }

    private signal(path: string, name: string, signal: string, parameters: GLib.Variant): void {
        this.connection.emit_signal(this.client, path, name, signal, parameters);
    }
}
