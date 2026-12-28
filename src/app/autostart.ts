import GLib from 'gi://GLib';

const GROUP = 'Desktop Entry';
/** Set by some tools to switch an entry off without deleting it. */
const ENABLED = 'X-GNOME-Autostart-enabled';

/** Opens the app at login, in the background, with a file in the folder that desktops look at. */
export class Autostart {
    private readonly file: string;

    constructor(
        private readonly appId: string,
        private readonly dir = GLib.build_filenamev([GLib.get_user_config_dir(), 'autostart']),
        private readonly dataDirs = [GLib.get_user_data_dir(), ...GLib.get_system_data_dirs()],
    ) {
        this.file = GLib.build_filenamev([dir, `${appId}.desktop`]);
    }

    /** Without being installed there is no command to run. */
    get available(): boolean {
        return this.installed() !== null;
    }

    get enabled(): boolean {
        const entry = load([this.file]);
        return entry !== null && text(entry, 'Hidden') !== 'true' && text(entry, ENABLED) !== 'false';
    }

    set enabled(enabled: boolean) {
        if (!enabled) {
            if (GLib.file_test(this.file, GLib.FileTest.EXISTS) && GLib.unlink(this.file) !== 0) {
                throw new Error(`${this.file} could not be deleted`);
            }
            return;
        }
        const entry = this.installed();
        if (!entry) {
            throw new Error('ZSA Helper is not installed');
        }
        entry.set_string(GROUP, 'Exec', `${text(entry, 'Exec')} --background`);
        // It is started by the desktop itself, and shows no window to wait for.
        for (const key of ['DBusActivatable', 'StartupNotify']) {
            entry.set_boolean(GROUP, key, false);
        }
        GLib.mkdir_with_parents(this.dir, 0o700);
        entry.save_to_file(this.file);
    }

    /** The command may have changed since then, as with a new version of the package. */
    refresh(): void {
        if (this.enabled && this.available) {
            this.enabled = true;
        }
    }

    private installed(): GLib.KeyFile | null {
        const entry = load(this.dataDirs.map(dir => GLib.build_filenamev([dir, 'applications', `${this.appId}.desktop`])));
        return entry && text(entry, 'Exec') ? entry : null;
    }
}

function load(files: string[]): GLib.KeyFile | null {
    const file = files.find(name => GLib.file_test(name, GLib.FileTest.EXISTS));
    if (!file) {
        return null;
    }
    const entry = new GLib.KeyFile();
    try {
        entry.load_from_file(file, GLib.KeyFileFlags.KEEP_TRANSLATIONS);
        return entry;
    } catch {
        return null;
    }
}

function text(entry: GLib.KeyFile, key: string): string | null {
    try {
        return entry.get_string(GROUP, key);
    } catch {
        return null;
    }
}
