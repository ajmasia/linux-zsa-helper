import { KeyboardMonitor } from '../src/device/keyboard-monitor.js';
import { FakeEnvironment, report, VOYAGER } from './fake-keyboard.js';
import { describe, expect, it, waitFor } from './harness.js';

const TIMINGS = { retryDelaysMs: [10], hotplugSettleMs: 10, resumeSettleMs: 10 };

function setup(environment = new FakeEnvironment()) {
    const monitor = new KeyboardMonitor({ environment, timings: TIMINGS });
    monitor.start();
    return { monitor, environment };
}

const answer = (environment: FakeEnvironment, firmware = 'aOa9o/nlzDl9') => {
    environment.last.push(report(0xfe, 0x05, 0xfe));
    environment.last.push(report(0x00, ...[...firmware].map(c => c.charCodeAt(0)), 0xfe));
};

describe('KeyboardMonitor', () => {
    it('gathers what the keyboard says', async () => {
        const { monitor, environment } = setup();
        await waitFor(() => monitor.status.device === 'connected', 'connected');
        answer(environment);
        await waitFor(() => monitor.status.firmware !== null, 'firmware');
        expect(monitor.status).toEqual({
            device: 'connected', deviceName: VOYAGER.name, devicePath: VOYAGER.path,
            protocol: 5, firmware: 'aOa9o/nlzDl9', oryxFirmware: true, layer: null, lastError: null,
        });
        monitor.stop();
    });

    it('follows the active layer', async () => {
        const { monitor, environment } = setup();
        await waitFor(() => monitor.status.device === 'connected', 'connected');
        environment.last.push(report(0x05, 0x02, 0xfe));
        await waitFor(() => monitor.status.layer === 2, 'layer 2');
        environment.device = null;
        environment.last.unplug();
        await waitFor(() => monitor.status.layer === null, 'no layer');
        monitor.stop();
    });

    it('tells when the computer wakes up with the keyboard still there', async () => {
        const { monitor, environment } = setup();
        await waitFor(() => monitor.status.device === 'connected', 'connected');
        let resumed = 0;
        monitor.on('resume', () => resumed++);
        environment.resume!();
        expect(resumed).toBe(1);
        monitor.stop();
    });

    it('waits for the layer again after suspending, as the keyboard may have lost its power', async () => {
        for (const [protocol, expected] of [[6, null], [5, 2]] as const) {
            const { monitor, environment } = setup();
            await waitFor(() => monitor.status.device === 'connected', 'connected');
            environment.last.push(report(0xfe, protocol, 0xfe));
            environment.last.push(report(0x05, 0x02, 0xfe));
            await waitFor(() => monitor.status.layer === 2, 'layer 2');
            let paired = 0;
            monitor.on('pair-again', () => paired++);
            environment.resume!();
            await waitFor(() => paired === 1, 'pairing');
            // Older firmware only says it when it changes.
            expect(monitor.status.layer).toBe(expected);
            monitor.stop();
        }
    });

    it('forgets the firmware when the keyboard goes away', async () => {
        const { monitor, environment } = setup();
        await waitFor(() => monitor.status.device === 'connected', 'connected');
        answer(environment);
        await waitFor(() => monitor.status.firmware !== null, 'firmware');
        environment.device = null;
        environment.last.unplug();
        await waitFor(() => monitor.status.device === 'searching', 'searching');
        expect([monitor.status.firmware, monitor.status.protocol, monitor.status.deviceName]).toEqual([null, null, null]);
        monitor.stop();
    });

    it('picks up the new firmware after flashing', async () => {
        const { monitor, environment } = setup();
        await waitFor(() => monitor.status.device === 'connected', 'connected');
        answer(environment);
        await waitFor(() => monitor.status.firmware !== null, 'firmware');
        environment.last.unplug();
        await waitFor(() => environment.connections.length === 2, 'reconnection');
        answer(environment, 'aOa9o/m57ozV');
        await waitFor(() => monitor.status.firmware === 'aOa9o/m57ozV', 'new firmware');
        monitor.stop();
    });

    it('reports another ZSA keyboard as not supported and ignores its answers', async () => {
        const environment = new FakeEnvironment();
        environment.device = { path: '/dev/hidraw5', name: 'ZSA Moonlander Mark I', productId: 0x1969, rawHid: true };
        const { monitor } = setup(environment);
        await waitFor(() => monitor.status.device === 'unsupported', 'unsupported');
        answer(environment);
        await waitFor(() => environment.last.idle, 'answers read');
        expect([monitor.status.deviceName, monitor.status.firmware]).toEqual(['ZSA Moonlander Mark I', null]);
        monitor.stop();
    });

    it('tells a Voyager without Oryx firmware from one that is missing', async () => {
        const environment = new FakeEnvironment();
        environment.device = { ...VOYAGER, rawHid: false };
        const { monitor } = setup(environment);
        await waitFor(() => monitor.status.device === 'no-oryx', 'no Oryx firmware');
        expect(environment.connections.length).toBe(0);
        environment.device = VOYAGER;
        environment.hotplug?.();
        await waitFor(() => monitor.status.device === 'connected', 'connected after flashing');
        monitor.stop();
    });

    it('reports another ZSA keyboard without Oryx firmware as not supported', async () => {
        const environment = new FakeEnvironment();
        environment.device = { path: '/dev/hidraw5', name: 'ZSA Moonlander Mark I', productId: 0x1969, rawHid: false };
        const { monitor } = setup(environment);
        await waitFor(() => monitor.status.device === 'unsupported', 'unsupported');
        monitor.stop();
    });

    it('names the keyboard it may not open', async () => {
        const environment = new FakeEnvironment();
        environment.denyPermission = true;
        const { monitor } = setup(environment);
        await waitFor(() => monitor.status.device === 'permission-denied', 'permission denied');
        expect([monitor.status.deviceName, monitor.status.devicePath]).toEqual([VOYAGER.name, VOYAGER.path]);
        monitor.stop();
    });
});
