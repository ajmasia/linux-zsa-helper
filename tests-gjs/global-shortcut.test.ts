import Gio from 'gi://Gio';
import { GlobalShortcut } from '../src/app/global-shortcut.js';
import { FakePortal } from './fake-portal.js';
import { describe, expect, it, sleep, waitFor } from './harness.js';

function setup(change: Partial<FakePortal> = {}) {
    const portal = Object.assign(new FakePortal(), change);
    const shortcut = new GlobalShortcut('org.example.App', { id: 'pin', description: 'Pin it', trigger: 'LOGO+ALT+k' }, portal.connect);
    let activated = 0;
    shortcut.on('activated', () => activated++);
    const until = (state: string) => waitFor(() => shortcut.status.state === state, state);
    const down = () => {
        shortcut.stop();
        portal.down();
    };
    return { portal, shortcut, until, down, activated: () => activated };
}

describe('FakePortal', () => {
    it('cannot start the services of the computer', () => {
        const portal = new FakePortal();
        const bus = portal.connect();
        const names = bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListActivatableNames', null, null, Gio.DBusCallFlags.NONE, -1, null);
        expect(names.recursiveUnpack()).toEqual([['org.freedesktop.DBus']]);
        bus.close_sync(null);
        portal.down();
    });
});

describe('GlobalShortcut', () => {
    it('asks for the shortcut as the app it is, and tells when it is pressed', async () => {
        const { portal, shortcut, until, down, activated } = setup();
        shortcut.start(true, 1);
        await until('ready');
        expect(shortcut.status).toEqual({ state: 'ready', trigger: 'Press <Alt><Super>k', stale: false });
        expect(portal.registered).toEqual(['org.example.App']);
        expect(portal.asked).toEqual([{ id: 'pin-1', description: 'Pin it', trigger: 'LOGO+ALT+k' }]);
        portal.press();
        await waitFor(() => activated() === 1, 'the shortcut');
        portal.press('another');
        portal.press('pin-1', '/org/freedesktop/portal/desktop/session/1_1/other');
        await sleep(50);
        expect(activated()).toBe(1);
        down();
    });

    it('says that it was refused, and asks again only when told to', async () => {
        const { portal, shortcut, until, down } = setup({ accepts: false });
        shortcut.start(true, 1);
        await until('refused');
        portal.disappear();
        await until('unavailable');
        portal.appear();
        await until('refused');
        expect(portal.asked.length).toBe(1);
        portal.accepts = true;
        shortcut.ask();
        await until('ready');
        expect(portal.asked.length).toBe(2);
        down();
    });

    it('does not ask when it was refused before', async () => {
        const { portal, shortcut, until, down } = setup();
        shortcut.start(false, 1);
        await until('refused');
        await sleep(50);
        expect(portal.asked).toEqual([]);
        down();
    });

    it('waits for the user to answer', async () => {
        const { portal, shortcut, down } = setup({ accepts: null });
        shortcut.start(true, 1);
        await waitFor(() => portal.asked.length === 1, 'the question');
        await sleep(50);
        expect(shortcut.status.state).toBe('asking');
        down();
    });

    it('binds the keys again when the process that holds them starts again', async () => {
        const { portal, shortcut, down, until, activated } = setup();
        shortcut.start(true, 1);
        await until('ready');
        portal.crashBackend();
        await waitFor(() => portal.session !== '' && shortcut.status.state === 'ready', 'the keys bound again');
        portal.press();
        await waitFor(() => activated() === 1, 'the shortcut');
        expect(portal.asked.length).toBe(1);
        down();
    });

    for (const crash of ['crashBackend', 'crashDialog'] as const) {
        it(`does not take a question that ends without an answer as a refusal (${crash})`, async () => {
            const { portal, shortcut, down, until } = setup({ accepts: null });
            const states: string[] = [];
            shortcut.on('status', ({ state }) => states.push(state));
            shortcut.start(true, 1);
            await waitFor(() => portal.asked.length === 1, 'the question');
            await sleep(30);
            portal[crash]();
            await until('unanswered');
            await sleep(50);
            expect([states.includes('refused'), portal.asked.length]).toEqual([false, 1]);
            portal.accepts = false;
            shortcut.ask();
            await until('refused');
            down();
        });
    }

    it('shows the keys it had when a change ends without an answer', async () => {
        const { portal, shortcut, down, until, activated } = setup();
        shortcut.start(true, 1);
        await until('ready');
        portal.accepts = null;
        shortcut.change();
        await waitFor(() => portal.asked.length === 2, 'the question');
        portal.crashBackend();
        await until('ready');
        portal.press('pin-1');
        await waitFor(() => activated() === 1, 'the shortcut');
        down();
    });

    it('says when the desktop does not know the app', async () => {
        const { shortcut, until, down } = setup({ installed: false });
        shortcut.start(true, 1);
        await until('not-installed');
        down();
    });

    it('lets the user choose other keys, and remembers their number', async () => {
        const { portal, shortcut, until, down, activated } = setup();
        const numbers: number[] = [];
        shortcut.on('number', number => numbers.push(number));
        shortcut.start(true, 3);
        await until('ready');
        portal.trigger = 'Press <Control>F9';
        shortcut.change();
        await until('ready');
        expect(shortcut.status).toEqual({ state: 'ready', trigger: 'Press <Control>F9', stale: false });
        expect([portal.asked.map(({ id }) => id), numbers]).toEqual([['pin-3', 'pin-4'], [4]]);
        portal.press();
        await waitFor(() => activated() === 1, 'the shortcut');
        down();
    });

    it('keeps the keys it had when the user cancels the change', async () => {
        const { portal, shortcut, until, down, activated } = setup();
        const numbers: number[] = [];
        shortcut.on('number', number => numbers.push(number));
        shortcut.start(true, 1);
        await until('ready');
        portal.accepts = false;
        shortcut.change();
        await until('ready');
        expect([portal.asked.length, numbers]).toEqual([2, []]);
        portal.press('pin-1');
        await waitFor(() => activated() === 1, 'the shortcut');
        down();
    });

    it('warns about keys changed in the settings of the desktop until they work', async () => {
        const { portal, shortcut, until, down, activated } = setup();
        shortcut.start(true, 1);
        await until('ready');
        portal.change('Press <Control>F9');
        await waitFor(() => shortcut.status.state === 'ready' && shortcut.status.stale, 'the warning');
        portal.press();
        await waitFor(() => activated() === 1, 'the shortcut');
        expect(shortcut.status).toEqual({ state: 'ready', trigger: 'Press <Control>F9', stale: false });
        portal.change(null);
        await waitFor(() => shortcut.status.state === 'ready' && shortcut.status.trigger === '', 'no keys');
        down();
    });

    it('asks again when the portal comes back', async () => {
        const { portal, shortcut, until, down, activated } = setup();
        shortcut.start(true, 1);
        await until('ready');
        portal.disappear();
        await until('unavailable');
        portal.appear();
        await until('ready');
        portal.press();
        await waitFor(() => activated() === 1, 'the shortcut');
        down();
    });

    it('goes on without a bus', () => {
        const shortcut = new GlobalShortcut('org.example.App', { id: 'pin', description: '', trigger: '' }, () => {
            throw new Error('no bus');
        });
        shortcut.start(true, 1);
        expect(shortcut.status.state).toBe('unavailable');
        shortcut.stop();
    });
});
