import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { watchHidraw } from '../src/device/transport.js';
import { describe, expect, it, sleep, waitFor } from './harness.js';

describe('watchHidraw', () => {
    it('tells when a hidraw node appears or goes away, and nothing else', async () => {
        const dir = Gio.File.new_for_path(GLib.dir_make_tmp('zsa-helper-XXXXXX'));
        let changes = 0;
        const stop = watchHidraw(dir, () => changes++);
        const touch = (name: string) => GLib.file_set_contents(`${dir.get_path()}/${name}`, '');

        touch('video0');
        await sleep(100);
        expect(changes).toBe(0);

        touch('hidraw3');
        await waitFor(() => changes > 0, 'node added');
        await sleep(100);
        const added = changes;
        dir.get_child('hidraw3').delete(null);
        await waitFor(() => changes > added, 'node removed');
        stop();
    });
});
