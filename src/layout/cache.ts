import GLib from 'gi://GLib';
import Gio from '../lib/gio.js';
import { isCancelled, isNotFound } from '../lib/errors.js';
import { layoutFromOryxJson } from '../core/layout/from-oryx.js';
import { assertValidIds, isValidHashId } from '../core/layout/oryx-query.js';

/** Default location: ~/.local/share/zsa-helper/layouts. Not ~/.cache: it must last to work without a network. */
export function defaultCacheDir(): string {
    return GLib.build_filenamev([GLib.get_user_data_dir(), 'zsa-helper', 'layouts']);
}

/** Stores raw Oryx layout JSON on disk, one file per revision. */
export class LayoutCache {
    constructor(private readonly dir = defaultCacheDir()) {}

    async read(layoutId: string, revisionId: string, cancellable: Gio.Cancellable | null): Promise<unknown | null> {
        try {
            const [contents] = await this.file(layoutId, revisionId).load_contents_async(cancellable);
            return JSON.parse(new TextDecoder().decode(contents));
        } catch (e) {
            if (isNotFound(e) || e instanceof SyntaxError) {
                return null;
            }
            throw e;
        }
    }

    async write(layoutId: string, revisionId: string, json: unknown, cancellable: Gio.Cancellable | null): Promise<void> {
        const dir = Gio.File.new_for_path(this.dir);
        try {
            dir.make_directory_with_parents(cancellable);
        } catch (e) {
            if (!(e instanceof GLib.Error && e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))) {
                throw e;
            }
        }
        const bytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(json)));
        await this.file(layoutId, revisionId).replace_contents_bytes_async(
            bytes,
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            cancellable,
        );
    }

    /**
     * The most recently written revision of `layoutId` other than `excludeRevisionId`, used as a
     * last known layout when the flashed revision cannot be loaded.
     */
    async latestFor(
        layoutId: string,
        excludeRevisionId: string,
        cancellable: Gio.Cancellable | null,
    ): Promise<{ revisionId: string; json: unknown } | null> {
        const dir = Gio.File.new_for_path(this.dir);
        let enumerator: Gio.FileEnumerator;
        try {
            enumerator = await dir.enumerate_children_async(
                `${Gio.FILE_ATTRIBUTE_STANDARD_NAME},${Gio.FILE_ATTRIBUTE_TIME_MODIFIED}`,
                Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_DEFAULT,
                cancellable,
            );
        } catch (e) {
            if (isNotFound(e)) {
                return null;
            }
            throw e;
        }

        const prefix = `${layoutId}-`;
        const saved: { revisionId: string; modified: number }[] = [];
        for (;;) {
            const infos = await enumerator.next_files_async(32, GLib.PRIORITY_DEFAULT, cancellable);
            if (infos.length === 0) {
                break;
            }
            for (const info of infos) {
                const name = info.get_name();
                if (!name.startsWith(prefix) || !name.endsWith('.json')) {
                    continue;
                }
                const revisionId = name.slice(prefix.length, -'.json'.length);
                const modified = info.get_attribute_uint64(Gio.FILE_ATTRIBUTE_TIME_MODIFIED);
                if (revisionId !== excludeRevisionId && isValidHashId(revisionId)) {
                    saved.push({ revisionId, modified });
                }
            }
        }
        enumerator.close(null);

        for (const { revisionId } of saved.sort((x, y) => y.modified - x.modified)) {
            try {
                const json = await this.read(layoutId, revisionId, cancellable);
                layoutFromOryxJson(json);
                return { revisionId, json };
            } catch (e) {
                if (isCancelled(e)) {
                    throw e;
                }
                // Damaged or unreadable: an older one may be fine.
            }
        }
        return null;
    }

    private file(layoutId: string, revisionId: string): Gio.File {
        assertValidIds(layoutId, revisionId);
        return Gio.File.new_for_path(GLib.build_filenamev([this.dir, `${layoutId}-${revisionId}.json`]));
    }
}
