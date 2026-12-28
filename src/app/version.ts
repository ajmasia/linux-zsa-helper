import GLib from 'gi://GLib';

/** Written next to the code by the build. */
const FILE = GLib.build_filenamev([GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), '..', 'version']);

/** The version of the app, the same as the one of its package. */
export function appVersion(): string {
    try {
        return new TextDecoder().decode(GLib.file_get_contents(FILE)[1]).trim();
    } catch {
        return 'Unknown';
    }
}
