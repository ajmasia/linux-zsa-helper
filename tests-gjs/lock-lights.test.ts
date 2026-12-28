import GLib from 'gi://GLib';
import type { LockState } from '../src/core/overlay/scene.js';
import { LockLights, readLocks } from '../src/device/lock-lights.js';
import { describe, expect, it, sleep, waitFor } from './harness.js';

/** A folder like `/sys/class/leds`. */
function lights(state: Record<string, string>) {
    const dir = GLib.dir_make_tmp('zsa-helper-leds-XXXXXX');
    const set = (name: string, brightness: string) => {
        GLib.mkdir_with_parents(`${dir}/${name}`, 0o700);
        GLib.file_set_contents(`${dir}/${name}/brightness`, `${brightness}\n`);
    };
    Object.entries(state).forEach(([name, brightness]) => set(name, brightness));
    return { dir, set };
}

describe('readLocks', () => {
    it('reads the lights of every keyboard, and no others', () => {
        const { dir } = lights({ 'input3::capslock': '0', 'input3::numlock': '0', 'input26::capslock': '1', 'input26::scrolllock': '1', 'tpacpi::micmute': '1' });
        expect(readLocks(dir)).toEqual({ caps: true, num: false });
    });

    it('takes them as off when they cannot be read', () => {
        const { dir } = lights({ 'input3::capslock': '0' });
        GLib.unlink(`${dir}/input3::capslock/brightness`);
        expect(readLocks(dir)).toEqual({ caps: false, num: false });
        expect(readLocks('/nonexistent')).toEqual({ caps: false, num: false });
    });
});

describe('LockLights', () => {
    it('follows the lights only while it is wanted', async () => {
        const { dir, set } = lights({ 'input3::capslock': '0' });
        const seen: LockState[] = [];
        const locks = new LockLights(state => seen.push(state), dir);
        locks.follow(true);
        locks.follow(true);
        expect(seen).toEqual([{ caps: false, num: false }]);
        set('input3::capslock', '1');
        await waitFor(() => seen.at(-1)?.caps === true, 'the light on');
        locks.follow(false);
        const count = seen.length;
        await sleep(450);
        expect(seen.length).toBe(count);
    });
});
