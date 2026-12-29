import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const SHELL_SCHEMA = 'org.gnome.shell.keybindings';
const SHELL_NAME = 'show-screenshot-ui';
const MEDIA_SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys';
const CUSTOM_LIST = 'custom-keybindings';
/** GNOME takes its own ones there too, and also with a menu open. The others only with this. */
const EVERYWHERE = 'enable-in-lockscreen';
/** Without it, the portal cannot open the tool. */
const PORTAL_BACKEND = 'org.freedesktop.impl.portal.desktop.gnome';
const CUSTOM_PATH = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/zsa-helper-screenshot/';
/** In the settings of the app: the shortcut that has to go back to GNOME. */
const TAKEN = 'taken-shortcut';
/** The service of the custom shortcuts lets the key go a moment after its settings change. Told before that, GNOME would lose it. */
const LET_GO_MS = 400;

/**
 * Takes the shortcut of GNOME for its screenshot tool, to open it from the app once the overlay is gone: GNOME itself
 * freezes the screen as soon as the key is typed. It becomes a custom shortcut, which works without the app too.
 */
export class ScreenshotTakeover {
    private readonly shell: Gio.Settings | null;
    private readonly media: Gio.Settings | null;
    private readonly custom: Gio.Settings | null;

    constructor(
        private readonly settings: Gio.Settings,
        /** What the shortcut runs; null when the app is not installed, or could not open the tool. */
        private readonly command: string | null = findCommand(),
        backend: Gio.SettingsBackend | null = null,
        private readonly sleep = (ms: number) => GLib.usleep(ms * 1000),
    ) {
        const open = (id: string, path: string | null = null) => {
            const schema = Gio.SettingsSchemaSource.get_default()?.lookup(id, true);
            return schema ? Gio.Settings.new_full(schema, backend, path) : null;
        };
        this.shell = open(SHELL_SCHEMA);
        this.media = open(MEDIA_SCHEMA);
        this.custom = open(`${MEDIA_SCHEMA}.custom-keybinding`, CUSTOM_PATH);
    }

    get available(): boolean {
        return this.command !== null && this.shell !== null && this.media !== null && this.custom !== null && this.shell.settingsSchema.has_key(SHELL_NAME);
    }

    /** Also when it was already taken, as the app may have ended without giving it back. */
    take(): void {
        const { shell, media, custom, settings, command } = this;
        if (!this.available || !shell || !media || !custom) {
            // An app that was installed may have left it taken.
            this.giveBack();
            return;
        }
        const own = shell.get_strv(SHELL_NAME);
        const shortcut = settings.get_string(TAKEN) || own[0];
        if (!shortcut) {
            return;
        }
        // First of all, to be able to give it back whatever happens.
        settings.set_string(TAKEN, shortcut);
        custom.set_string('name', 'Screenshot (ZSA Helper)');
        custom.set_string('command', command!);
        if (custom.settingsSchema.has_key(EVERYWHERE)) {
            custom.set_boolean(EVERYWHERE, true);
        }
        if (!custom.get_string('binding')) {
            custom.set_string('binding', shortcut);
        }
        shell.set_strv(SHELL_NAME, own.filter(other => other !== shortcut));
        const list = media.get_strv(CUSTOM_LIST);
        if (!list.includes(CUSTOM_PATH)) {
            media.set_strv(CUSTOM_LIST, [...list, CUSTOM_PATH]);
        }
    }

    giveBack(): void {
        const { shell, media, custom, settings } = this;
        const taken = settings.get_string(TAKEN);
        if (!taken || !shell || !media || !custom) {
            return;
        }
        // The user may have chosen other keys for it meanwhile.
        const shortcut = custom.get_string('binding') || taken;
        media.set_strv(CUSTOM_LIST, media.get_strv(CUSTOM_LIST).filter(path => path !== CUSTOM_PATH));
        custom.settingsSchema.list_keys().forEach(name => custom.reset(name));
        // Without the main loop, which may have ended with the app.
        Gio.Settings.sync();
        this.sleep(LET_GO_MS);
        shell.set_strv(SHELL_NAME, [shortcut, ...shell.get_strv(SHELL_NAME).filter(other => other !== shortcut)]);
        // As it was, and not as a change of the user.
        for (const [of, name] of [[shell, SHELL_NAME], [media, CUSTOM_LIST]] as const) {
            if (of.get_value(name).equal(of.get_default_value(name)!)) {
                of.reset(name);
            }
        }
        settings.reset(TAKEN);
        // The app may be about to end.
        Gio.Settings.sync();
    }
}

/** With its whole path: the service that runs it may look for programs in other folders. */
function findCommand(): string | null {
    const program = GLib.find_program_in_path('zsa-helper');
    return program && hasPortal() ? `${GLib.shell_quote(program)} --screenshot` : null;
}

function hasPortal(): boolean {
    try {
        const answer = Gio.DBus.session.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListActivatableNames',
            null, null, Gio.DBusCallFlags.NONE, 1000, null);
        return (answer.recursiveUnpack() as [string[]])[0].includes(PORTAL_BACKEND);
    } catch {
        return false;
    }
}
