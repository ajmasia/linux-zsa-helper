import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

/** Without the folders of services: the usual configuration would start the ones of the computer, such as the real portal. */
const BUS_CONFIG = (dir: string) => `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:dir=${dir}</listen>
  <policy context="default"><allow send_destination="*"/><allow eavesdrop="true"/><allow own="*"/></policy>
</busconfig>`;

/** A bus of its own: nothing gets to the one of the session. Not `Gio.TestDBus`, which crashes GJS when it ends. */
export class TestBus {
    private readonly process: Gio.Subprocess;
    private readonly address: string;

    constructor() {
        const dir = GLib.dir_make_tmp('zsa-helper-bus-XXXXXX');
        GLib.file_set_contents(`${dir}/bus.conf`, BUS_CONFIG(dir));
        this.process = Gio.Subprocess.new(['dbus-daemon', `--config-file=${dir}/bus.conf`, '--nofork', '--print-address'], Gio.SubprocessFlags.STDOUT_PIPE);
        const [line] = new Gio.DataInputStream({ baseStream: this.process.get_stdout_pipe()! }).read_line(null);
        this.address = new TextDecoder().decode(line!);
    }

    connect = (): Gio.DBusConnection =>
        Gio.DBusConnection.new_for_address_sync(
            this.address,
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
            null,
            null,
        );

    down(): void {
        this.process.force_exit();
        this.process.wait(null);
    }
}
