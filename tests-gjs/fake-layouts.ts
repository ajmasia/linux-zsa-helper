import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import type { RevisionFetcher, RevisionStore } from '../src/layout/layout-service.js';

const here = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);

/**
 * The real layout fixture (aOa9o/nlzDl9), with the revision id replaced when asked. It has the
 * `navigators` field (as `null`) unless `withNavigatorField` is false, like revisions cached
 * before the field was requested.
 */
export function fixture(revisionId = 'nlzDl9', withNavigatorField = true): unknown {
    const [, contents] = GLib.file_get_contents(`${here}/../../tests/fixtures/keymapp-revision-aOa9o-nlzDl9.json`);
    const json = JSON.parse(new TextDecoder().decode(contents));
    json.layout.revision.hashId = revisionId;
    // One for screenshots, on the layer that the checks hold.
    json.layout.revision.layers[1].keys[51].tap = { code: 'KC_PSCR' };
    if (withNavigatorField) {
        json.layout.revision.navigators = null;
    }
    return json;
}

export class FakeApi implements RevisionFetcher {
    calls = 0;
    /** Ends the request in course with a failure, when `result` was `held`. */
    failHeld: () => void = () => {};
    constructor(public result: 'ok' | 'fail' | 'hang' | 'held' = 'ok') {}

    fetchRevision(_layoutId: string, revisionId: string, cancellable: Gio.Cancellable | null): Promise<unknown> {
        this.calls++;
        if (this.result === 'fail') {
            return Promise.reject(new Error('Could not connect'));
        }
        if (this.result === 'held') {
            return new Promise((_resolve, reject) => (this.failHeld = () => reject(new Error('Timed out'))));
        }
        if (this.result === 'hang') {
            return new Promise((_resolve, reject) =>
                cancellable?.connect(() => reject(new Gio.IOErrorEnum({ code: Gio.IOErrorEnum.CANCELLED, message: 'cancelled' }))),
            );
        }
        return Promise.resolve(fixture(revisionId));
    }

    destroy(): void {
        // Nothing to release.
    }
}

export class MemoryStore implements RevisionStore {
    entries = new Map<string, unknown>();
    failWrites = false;

    async read(layoutId: string, revisionId: string) {
        return this.entries.get(`${layoutId}-${revisionId}`) ?? null;
    }
    async write(layoutId: string, revisionId: string, json: unknown) {
        if (this.failWrites) {
            throw new Error('read-only file system');
        }
        this.entries.set(`${layoutId}-${revisionId}`, json);
    }
    async latestFor(layoutId: string, excludeRevisionId: string) {
        const keys = [...this.entries.keys()].filter(k => k.startsWith(`${layoutId}-`) && k !== `${layoutId}-${excludeRevisionId}`);
        const key = keys[keys.length - 1];
        return key ? { revisionId: key.split('-')[1]!, json: this.entries.get(key) } : null;
    }
}
