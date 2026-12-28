import { INITIAL_STATUS, type KeyboardStatus, type LayoutStatus } from '../src/core/status.js';
import { LayoutMonitor } from '../src/layout/layout-monitor.js';
import { LayoutService } from '../src/layout/layout-service.js';
import { FakeApi, fixture, MemoryStore } from './fake-layouts.js';
import { describe, expect, it, sleep, waitFor } from './harness.js';

function setup(result: FakeApi['result'] = 'ok', keymapp: () => Promise<unknown> = async () => null) {
    const api = new FakeApi(result);
    const cache = new MemoryStore();
    const monitor = new LayoutMonitor(new LayoutService({ api, cache, keymapp }));
    const states: LayoutStatus['state'][] = [];
    monitor.on('status', status => states.push(status.state));
    const settled = () => waitFor(() => monitor.status.state !== 'loading', 'the layout');
    return { api, cache, monitor, states, settled };
}

const flashed = (firmware: string | null, oryxFirmware = true): KeyboardStatus => ({ ...INITIAL_STATUS, device: 'connected', firmware, oryxFirmware });
const revision = (status: LayoutStatus) => (status.state === 'loaded' ? `${status.layout.revisionId} ${status.source}` : status.state);

describe('LayoutMonitor', () => {
    it('loads the layout once, whatever else the keyboard says', async () => {
        const { api, monitor, states, settled } = setup();
        monitor.follow(flashed(null));
        monitor.follow(flashed('aOa9o/nlzDl9'));
        monitor.follow({ ...flashed('aOa9o/nlzDl9'), layer: 2 });
        await settled();
        monitor.follow(INITIAL_STATUS);
        monitor.follow(flashed('aOa9o/nlzDl9'));
        expect([api.calls, states, revision(monitor.status)]).toEqual([1, ['loading', 'loaded'], 'nlzDl9 oryx-api']);
    });

    it('loads the new revision after flashing', async () => {
        const { monitor, settled } = setup();
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        monitor.follow(flashed('aOa9o/newRev2'));
        expect(monitor.status).toEqual({ state: 'loading', layout: null });
        await settled();
        expect(revision(monitor.status)).toBe('newRev2 oryx-api');
    });

    it('ignores the answer about a layout that is no longer flashed', async () => {
        const { api, monitor, settled } = setup('hang');
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await waitFor(() => api.calls === 1, 'first request');
        api.result = 'ok';
        monitor.follow(flashed('aOa9o/newRev2'));
        await settled();
        expect(revision(monitor.status)).toBe('newRev2 oryx-api');
    });

    it('has no layout for firmware not built by Oryx', async () => {
        const { api, monitor, settled } = setup();
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        monitor.follow(flashed('my-qmk', false));
        expect([monitor.status.state, api.calls]).toEqual(['none', 1]);
    });

    it('uses an older revision without a network, and the right one when it is back', async () => {
        const { api, cache, monitor, settled } = setup('fail');
        cache.entries.set('aOa9o-oldRev1', fixture('oldRev1'));
        monitor.follow(flashed('aOa9o/newRev2'));
        await settled();
        expect(revision(monitor.status)).toBe('oldRev1 stale-cache');
        api.result = 'ok';
        monitor.retry();
        await settled();
        expect(revision(monitor.status)).toBe('newRev2 oryx-api');
        monitor.retry();
        expect(api.calls).toBe(2);
    });

    it('tries again when the network came back during a request that failed', async () => {
        const { api, monitor, settled } = setup('held');
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await waitFor(() => api.calls === 1, 'the request that fails');
        api.result = 'ok';
        monitor.retry();
        expect(monitor.status.state).toBe('loading');
        api.failHeld();
        await waitFor(() => monitor.status.state === 'loaded', 'the layout');
        await settled();
        expect(revision(monitor.status)).toBe('nlzDl9 oryx-api');
    });

    it('does not ask again when that request worked', async () => {
        const { api, monitor, settled } = setup();
        monitor.follow(flashed('aOa9o/nlzDl9'));
        monitor.retry();
        await settled();
        await sleep(20);
        expect(api.calls).toBe(1);
    });

    it('says when the layout could not be saved', async () => {
        const { cache, monitor, settled } = setup();
        cache.failWrites = true;
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        expect(monitor.status.state === 'loaded' && monitor.status.notSaved).toBe('read-only file system');
    });

    it('keeps the layout in sight while refreshing, and says when that fails', async () => {
        const { api, monitor, settled } = setup();
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        api.result = 'fail';
        monitor.refresh();
        expect(monitor.status.state === 'loading' && monitor.status.layout?.revisionId).toBe('nlzDl9');
        await settled();
        expect([revision(monitor.status), monitor.status.state === 'loaded' && monitor.status.refreshError]).toEqual(['nlzDl9 cache', 'Could not connect']);
    });

    it('keeps a layout that was not saved when refreshing fails', async () => {
        const { api, cache, monitor, settled } = setup();
        cache.entries.set('aOa9o-oldRev1', fixture('oldRev1'));
        cache.failWrites = true;
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        api.result = 'fail';
        monitor.refresh();
        await settled();
        expect([revision(monitor.status), monitor.status.state === 'loaded' && monitor.status.refreshError]).toEqual(['nlzDl9 oryx-api', 'Could not connect']);
        cache.entries.clear();
        monitor.refresh();
        await settled();
        expect(revision(monitor.status)).toBe('nlzDl9 oryx-api');
    });

    it("prefers a layout that was not saved to Keymapp's copy when refreshing fails", async () => {
        const { api, cache, monitor, settled } = setup('ok', async () => fixture());
        cache.failWrites = true;
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        api.result = 'fail';
        monitor.refresh();
        await settled();
        const { status } = monitor;
        expect([revision(status), status.state === 'loaded' && status.notSaved]).toEqual(['nlzDl9 oryx-api', 'read-only file system']);
    });

    it('tries again a layout that failed when the keyboard is plugged in again', async () => {
        const { api, monitor, settled } = setup('fail');
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        api.result = 'ok';
        monitor.follow({ ...flashed('aOa9o/nlzDl9'), layer: 1 });
        expect(monitor.status.state).toBe('failed');
        monitor.follow(INITIAL_STATUS);
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        expect(revision(monitor.status)).toBe('nlzDl9 oryx-api');
    });

    it('says why there is no layout', async () => {
        const { monitor, settled } = setup('fail');
        monitor.follow(flashed('aOa9o/nlzDl9'));
        await settled();
        expect(monitor.status.state === 'failed' && monitor.status.reasons.some(r => r.includes('Could not connect'))).toBe(true);
    });
});
