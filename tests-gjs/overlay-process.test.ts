import GLib from 'gi://GLib';
import { OverlayProcess } from '../src/app/overlay-process.js';
import { DEFAULT_PLACE } from '../src/core/overlay/placement.js';
import { DEFAULT_LOOK, NO_LOCKS, type OverlayMessage } from '../src/core/overlay/scene.js';
import { findCookie } from '../src/overlay/x11.js';
import { describe, expect, it, sleep, waitFor } from './harness.js';

const state = (visible: boolean): OverlayMessage => ({ visible, atOnce: false, scene: null, pressed: [], locks: NO_LOCKS, look: DEFAULT_LOOK, place: DEFAULT_PLACE, draggable: false });

/** A process that writes down what it is told, after running `before`. */
function fake(before = '') {
    const file = `${GLib.dir_make_tmp('zsa-helper-overlay-XXXXXX')}/told`;
    GLib.file_set_contents(file, '');
    const overlay = new OverlayProcess(['sh', '-c', `${before}\necho ready; cat >> "$0"`, file]);
    const told = () => new TextDecoder().decode(GLib.file_get_contents(file)[1]).split('\n').filter(Boolean).map(line => JSON.parse(line).visible);
    return { overlay, told, file };
}

describe('OverlayProcess', () => {
    it('tells the last state once the process is ready, and each one after', async () => {
        const { overlay, told } = fake('sleep 0.1');
        overlay.start();
        overlay.show(state(true));
        overlay.show(state(false));
        expect(overlay.status).toBe('starting');
        await waitFor(() => told().length === 1, 'the first state');
        overlay.show(state(true));
        await waitFor(() => told().length === 2, 'the second state');
        expect([overlay.status, told()]).toEqual(['ready', [false, true]]);
        overlay.stop();
    });

    it('starts again after a crash, and tells the last state again', async () => {
        const { overlay, told, file } = fake('if [ ! -e "$0.crashed" ]; then touch "$0.crashed"; echo ready; read line; exit 1; fi');
        overlay.start();
        overlay.show(state(true));
        await waitFor(() => told().length === 1, 'the state after the crash', 4000);
        expect([GLib.file_test(`${file}.crashed`, GLib.FileTest.EXISTS), overlay.status, told()]).toEqual([true, 'ready', [true]]);
        overlay.stop();
    });

    it('gives up on a process that keeps on ending', async () => {
        const overlay = new OverlayProcess(['sh', '-c', 'echo ready; exit 1'], { restartDelayMs: 5, healthyMs: 60_000 });
        overlay.start();
        await waitFor(() => overlay.status === 'failed', 'giving up');
        overlay.stop();
    });

    it('goes on starting one that ran well before ending', async () => {
        const overlay = new OverlayProcess(['sh', '-c', 'echo ready; sleep 0.05; exit 1'], { restartDelayMs: 5, healthyMs: 20 });
        let starts = 0;
        overlay.on('status', status => (starts += status === 'ready' ? 1 : 0));
        overlay.start();
        await waitFor(() => starts > 5, 'more starts than the limit');
        overlay.stop();
    });

    it('says when there is no display, without trying again', async () => {
        const { overlay } = fake('exit 3');
        overlay.start();
        await waitFor(() => overlay.status === 'no-display', 'no display');
        await sleep(50);
        expect(overlay.status).toBe('no-display');
        overlay.stop();
    });

    it('says when it cannot start', () => {
        const overlay = new OverlayProcess(['/nonexistent/overlay']);
        overlay.start();
        expect(overlay.status).toBe('failed');
    });
});

describe('findCookie', () => {
    const field = (text: string) => [0, text.length, ...[...text].map(c => c.charCodeAt(0))];
    const entry = (display: string, name: string, data: string) => [1, 0, ...field('host'), ...field(display), ...field(name), ...field(data)];
    const text = (bytes: Uint8Array | null) => bytes && new TextDecoder().decode(bytes);

    it('finds the one of the display', () => {
        const file = new Uint8Array([
            ...entry('1', 'MIT-MAGIC-COOKIE-1', 'other'),
            ...entry('0', 'XDM-AUTHORIZATION-1', 'unknown'),
            ...entry('0', 'MIT-MAGIC-COOKIE-1', 'right'),
        ]);
        expect(text(findCookie(file, '0'))).toBe('right');
        expect(findCookie(file, '2')).toBe(null);
    });

    it('takes one for any display, and stands a cut file', () => {
        expect(text(findCookie(new Uint8Array(entry('', 'MIT-MAGIC-COOKIE-1', 'any')), '7'))).toBe('any');
        expect(findCookie(new Uint8Array(entry('0', 'MIT-MAGIC-COOKIE-1', 'cut').slice(0, 12)), '0')).toBe(null);
    });

    it('tells where the overlay was dropped, each time', async () => {
        const drops: unknown[] = [];
        const overlay = new OverlayProcess(['sh', '-c', `echo ready; echo noise; echo '{"spot":{"x":0.5,"y":0},"connector":null}'; echo '{"spot":{"x":0,"y":1},"connector":"DP-1"}'; cat`]);
        overlay.on('drop', drop => drops.push(drop));
        overlay.start();
        await waitFor(() => drops.length === 2, 'the drops');
        expect(drops).toEqual([{ spot: { x: 0.5, y: 0 }, connector: null }, { spot: { x: 0, y: 1 }, connector: 'DP-1' }]);
        expect(overlay.status).toBe('ready');
        overlay.stop();
    });
});
