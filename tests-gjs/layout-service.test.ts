import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { LayoutCache } from '../src/layout/cache.js';
import { readFromKeymapp } from '../src/layout/keymapp-cache.js';
import { LayoutService, LayoutUnavailableError } from '../src/layout/layout-service.js';
import { FakeApi, fixture, MemoryStore } from './fake-layouts.js';
import { describe, expect, it, sleep } from './harness.js';

const noKeymapp = async () => null;

describe('LayoutService', () => {
    it('downloads from Oryx and caches the revision', async () => {
        const cache = new MemoryStore();
        const service = new LayoutService({ api: new FakeApi(), cache, keymapp: noKeymapp });
        const { layout, source } = await service.get('aOa9o', 'nlzDl9');
        expect([source, layout.revisionId, layout.layers.length]).toEqual(['oryx-api', 'nlzDl9', 5]);
        expect(cache.entries.has('aOa9o-nlzDl9')).toBe(true);
    });

    it('prefers the cache and skips it on refresh', async () => {
        const cache = new MemoryStore();
        cache.entries.set('aOa9o-nlzDl9', fixture());
        const api = new FakeApi();
        const service = new LayoutService({ api, cache, keymapp: noKeymapp });
        expect((await service.get('aOa9o', 'nlzDl9')).source).toBe('cache');
        expect(api.calls).toBe(0);
        expect((await service.get('aOa9o', 'nlzDl9', { forceRefresh: true })).source).toBe('oryx-api');
        expect(api.calls).toBe(1);
    });

    it('keeps the saved copy when it cannot be downloaded again', async () => {
        const cache = new MemoryStore();
        cache.entries.set('aOa9o-nlzDl9', fixture());
        const service = new LayoutService({ api: new FakeApi('fail'), cache, keymapp: noKeymapp });
        const { source, reasons } = await service.get('aOa9o', 'nlzDl9', { forceRefresh: true });
        expect([source, reasons.length, cache.entries.size]).toEqual(['cache', 1, 1]);
    });

    it('downloads again, once, a revision cached before Navigators were requested', async () => {
        const cache = new MemoryStore();
        cache.entries.set('aOa9o-nlzDl9', fixture('nlzDl9', false));
        const api = new FakeApi();
        const service = new LayoutService({ api, cache, keymapp: noKeymapp });
        expect((await service.get('aOa9o', 'nlzDl9')).source).toBe('oryx-api');
        expect((await service.get('aOa9o', 'nlzDl9')).source).toBe('cache');
        expect(api.calls).toBe(1);
    });

    it('keeps using an incomplete cached revision while Oryx is unreachable', async () => {
        const cache = new MemoryStore();
        cache.entries.set('aOa9o-nlzDl9', fixture('nlzDl9', false));
        const service = new LayoutService({ api: new FakeApi('fail'), cache, keymapp: async () => fixture() });
        const { layout, source } = await service.get('aOa9o', 'nlzDl9');
        expect([source, layout.navigators.length]).toEqual(['cache', 0]);
    });

    it("falls back to Keymapp's cache when Oryx fails", async () => {
        const service = new LayoutService({ api: new FakeApi('fail'), cache: new MemoryStore(), keymapp: async () => fixture() });
        expect((await service.get('aOa9o', 'nlzDl9')).source).toBe('keymapp');
    });

    it('still returns the layout when caching it fails', async () => {
        const cache = new MemoryStore();
        cache.failWrites = true;
        const service = new LayoutService({ api: new FakeApi(), cache, keymapp: noKeymapp });
        const result = await service.get('aOa9o', 'nlzDl9');
        expect(result.source).toBe('oryx-api');
        expect(result.notSaved).toBe('read-only file system');
    });

    it('shows the last known revision when the flashed one cannot be loaded', async () => {
        const cache = new MemoryStore();
        cache.entries.set('aOa9o-oldRev1', fixture('oldRev1'));
        const service = new LayoutService({ api: new FakeApi('fail'), cache, keymapp: noKeymapp });
        const { layout, source } = await service.get('aOa9o', 'newRev2');
        expect([source, layout.revisionId]).toEqual(['stale-cache', 'oldRev1']);
    });

    it('refuses a layout other than the one it asked for', async () => {
        const service = new LayoutService({ api: new FakeApi('fail'), cache: new MemoryStore(), keymapp: async () => fixture('another1') });
        await expect(service.get('aOa9o', 'nlzDl9')).toReject(/another1/);
    });

    it('fails with every reason when nothing is available', async () => {
        const service = new LayoutService({ api: new FakeApi('fail'), cache: new MemoryStore(), keymapp: noKeymapp });
        let error: unknown = null;
        try {
            await service.get('aOa9o', 'nlzDl9');
        } catch (e) {
            error = e;
        }
        expect(error instanceof LayoutUnavailableError).toBe(true);
        expect((error as LayoutUnavailableError).reasons.map(r => r.split(':')[0])).toEqual([
            'cache',
            'oryx-api',
            'keymapp',
            'stale-cache',
        ]);
    });

    it('rejects with a cancellation, not as unavailable, when cancelled', async () => {
        const service = new LayoutService({ api: new FakeApi('hang'), cache: new MemoryStore(), keymapp: noKeymapp });
        const pending = service.get('aOa9o', 'nlzDl9');
        await sleep(10);
        service.cancel();
        await expect(pending).toReject(/cancelled/);
    });
});

describe('readFromKeymapp', () => {
    it('is not affected by the settings of sqlite3 of the user', async () => {
        const home = GLib.dir_make_tmp('zsa-helper-home-XXXXXX');
        const db = `${home}/keymapp.sqlite3`;
        const sql = `CREATE TABLE revision (revisionId TEXT, data TEXT); INSERT INTO revision VALUES ('nlzDl9', '{"ok":true}');`;
        Gio.Subprocess.new(['sqlite3', '-init', '/dev/null', db, sql], Gio.SubprocessFlags.NONE).wait(null);
        // sqlite3 takes the home folder from the system, not from HOME, but its settings also from here.
        GLib.mkdir_with_parents(`${home}/sqlite3`, 0o700);
        GLib.file_set_contents(`${home}/sqlite3/sqliterc`, '.headers on\n.mode column\n');
        const before = GLib.getenv('XDG_CONFIG_HOME');
        GLib.setenv('XDG_CONFIG_HOME', home, true);
        try {
            expect(await readFromKeymapp('nlzDl9', null, db)).toEqual({ ok: true });
            expect(await readFromKeymapp('missing1', null, db)).toBe(null);
        } finally {
            if (before === null) {
                GLib.unsetenv('XDG_CONFIG_HOME');
            } else {
                GLib.setenv('XDG_CONFIG_HOME', before, true);
            }
        }
    });
});

describe('LayoutCache', () => {
    it('skips a damaged copy when it looks for an older revision', async () => {
        const dir = GLib.dir_make_tmp('zsa-helper-cache-XXXXXX');
        const cache = new LayoutCache(dir);
        await cache.write('aOa9o', 'first1', fixture('first1'), null);
        await sleep(1100); // modification times have one-second resolution on some file systems
        GLib.file_set_contents(`${dir}/aOa9o-broken1.json`, '{"layout":');
        GLib.file_set_contents(`${dir}/aOa9o-notLayout.json`, '{}');
        GLib.mkdir_with_parents(`${dir}/aOa9o-folder1.json`, 0o700);
        expect((await cache.latestFor('aOa9o', 'current', null))?.revisionId).toBe('first1');
    });

    it('finds the most recent other revision of a layout', async () => {
        const dir = GLib.dir_make_tmp('zsa-helper-cache-XXXXXX');
        const cache = new LayoutCache(dir);
        await cache.write('aOa9o', 'first1', fixture('first1'), null);
        await sleep(1100); // modification times have one-second resolution on some file systems
        await cache.write('aOa9o', 'second2', fixture('second2'), null);
        await cache.write('other', 'zzz999', fixture('zzz999'), null);

        expect((await cache.latestFor('aOa9o', 'current', null))?.revisionId).toBe('second2');
        expect((await cache.latestFor('aOa9o', 'second2', null))?.revisionId).toBe('first1');
        expect(await cache.latestFor('missing', 'x', null)).toBe(null);

        for (const name of ['aOa9o-first1', 'aOa9o-second2', 'other-zzz999']) {
            Gio.File.new_for_path(`${dir}/${name}.json`).delete(null);
        }
        Gio.File.new_for_path(dir).delete(null);
    });
});
