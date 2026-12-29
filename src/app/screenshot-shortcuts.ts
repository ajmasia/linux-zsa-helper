import Gio from 'gi://Gio';

const SHELL_SCHEMA = 'org.gnome.shell.keybindings';
const SHELL_NAMES = ['show-screenshot-ui', 'screenshot', 'screenshot-window'];
/** Its own ones, for when they cannot be read, as on NixOS, where an app may not find the schemas of the others. */
const SHELL_DEFAULTS = ['Print', '<Shift>Print', '<Alt>Print'];
const MEDIA_SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys';
const CUSTOM_LIST = 'custom-keybindings';
/** The commands of other tools for it, such as `gnome-screenshot` or `gradia --screenshot`. */
const TAKES_SCREENSHOT = /screenshot|flameshot/i;

/** The shortcuts of the desktop that take a screenshot: its own ones, and the ones that the user added to run a command. */
export class ScreenshotShortcuts {
    private readonly shell: Gio.Settings | null;
    private readonly media: Gio.Settings | null;
    private readonly customSchema: Gio.SettingsSchema | null;
    private custom: { settings: Gio.Settings; handler: number }[] = [];

    constructor(
        private readonly onChange: (accelerators: string[]) => void,
        private readonly backend: Gio.SettingsBackend | null = null,
    ) {
        this.shell = this.open(SHELL_SCHEMA);
        this.media = this.open(MEDIA_SCHEMA);
        this.customSchema = lookup(`${MEDIA_SCHEMA}.custom-keybinding`);
    }

    start(): void {
        this.shell?.connect('changed', () => this.tell());
        this.media?.connect(`changed::${CUSTOM_LIST}`, () => {
            this.readCustom();
            this.tell();
        });
        this.readCustom();
        this.tell();
    }

    private readCustom(): void {
        this.custom.forEach(({ settings, handler }) => settings.disconnect(handler));
        this.custom = [];
        const { media, customSchema } = this;
        if (!media || !customSchema) {
            return;
        }
        // GLib ends the app with a path that is not well written.
        for (const path of media.get_strv(CUSTOM_LIST).filter(path => /^\/([^/]+\/)*$/.test(path))) {
            const settings = Gio.Settings.new_full(customSchema, this.backend, path);
            this.custom.push({ settings, handler: settings.connect('changed', () => this.tell()) });
        }
    }

    private tell(): void {
        const { shell } = this;
        const own = shell ? SHELL_NAMES.filter(name => shell.settingsSchema.has_key(name)).flatMap(name => shell.get_strv(name)) : SHELL_DEFAULTS;
        const added = this.custom
            .filter(({ settings }) => TAKES_SCREENSHOT.test(settings.get_string('command')))
            .map(({ settings }) => settings.get_string('binding'));
        this.onChange([...own, ...added]);
    }

    /** Another desktop does not have them, and opening one that is missing ends the app. */
    private open(id: string): Gio.Settings | null {
        const schema = lookup(id);
        return schema && Gio.Settings.new_full(schema, this.backend, null);
    }
}

function lookup(id: string): Gio.SettingsSchema | null {
    return Gio.SettingsSchemaSource.get_default()?.lookup(id, true) ?? null;
}
