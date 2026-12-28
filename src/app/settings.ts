import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const SCHEMA_ID = 'dev.ajmasia.ZsaHelper';

/** Next to the code when it runs without being installed. */
const LOCAL_SCHEMAS = GLib.build_filenamev([GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), '..', 'schemas']);

/** What the user can change. It is kept with the settings of the desktop. */
export function openSettings(backend: Gio.SettingsBackend | null = null): Gio.Settings {
    const installed = Gio.SettingsSchemaSource.get_default();
    const source = GLib.file_test(`${LOCAL_SCHEMAS}/gschemas.compiled`, GLib.FileTest.EXISTS)
        ? Gio.SettingsSchemaSource.new_from_directory(LOCAL_SCHEMAS, installed, false)
        : installed;
    const schema = source?.lookup(SCHEMA_ID, true);
    if (!schema) {
        throw new Error(`The settings schema ${SCHEMA_ID} is not installed`);
    }
    return Gio.Settings.new_full(schema, backend, null);
}
