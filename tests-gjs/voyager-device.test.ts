import { VoyagerDevice, type DeviceState } from '../src/device/voyager-device.js';
import { FakeEnvironment, report, VOYAGER } from './fake-keyboard.js';
import { describe, expect, it, sleep, waitFor } from './harness.js';

function setup(environment = new FakeEnvironment()) {
    const states: DeviceState['status'][] = [];
    const device = new VoyagerDevice({
        environment,
        timings: { retryDelaysMs: [10], hotplugSettleMs: 10, resumeSettleMs: 10 },
        onListenerError: () => {},
    });
    device.on('state', state => states.push(state.status));
    return { device, environment, states };
}

describe('VoyagerDevice', () => {
    it('pairs after asking for the protocol and firmware versions', async () => {
        const { device, environment } = setup();
        device.start();
        await waitFor(() => environment.connections.length === 1 && environment.last.written.length === 3, 'handshake');
        expect(environment.last.written.map(w => [w.length, w[0], w[1]])).toEqual([
            [33, 0, 0xfe],
            [33, 0, 0x00],
            [33, 0, 0x01],
        ]);
        device.stop();
    });

    it('turns reports into events', async () => {
        const { device, environment } = setup();
        const events: unknown[] = [];
        device.on('layer', layer => events.push(['layer', layer]));
        device.on('keydown', key => events.push(['keydown', key]));
        device.on('protocol', version => events.push(['protocol', version]));
        device.on('firmware', fw => events.push(['firmware', fw.layoutId, fw.revisionId]));
        device.start();
        await waitFor(() => environment.connections.length === 1, 'connection');

        const ascii = [...'aOa9o/nlzDl9'].map(c => c.charCodeAt(0));
        environment.last.push(report(0xfe, 0x05, 0xfe));
        environment.last.push(report(0x00, ...ascii, 0xfe));
        environment.last.push(report(0x05, 0x02, 0xfe));
        environment.last.push(report(0x06, 0x02, 0x01, 0xfe));
        await waitFor(() => events.length === 4, 'four events');
        expect(events).toEqual([
            ['protocol', 5],
            ['firmware', 'aOa9o', 'nlzDl9'],
            ['layer', 2],
            ['keydown', { row: 1, col: 2 }],
        ]);
        device.stop();
    });

    it('turns on a layer once paired, one report at a time', async () => {
        const { device, environment } = setup();
        device.moveToLayer(3);
        device.start();
        await waitFor(() => environment.connections.length === 1, 'connection');
        device.moveToLayer(4);
        await waitFor(() => environment.last.written.length === 4, 'the layer');
        expect(environment.last.written.map(w => w[1])).toEqual([0xfe, 0x00, 0x01, 0x04]);
        expect([...environment.last.written[3]!]).toEqual([0, 0x04, 1, 4, ...Array.from({ length: 29 }, () => 0)]);
        expect(environment.last.overlapped).toBe(false);
        device.stop();
    });

    it('connects again when a layer cannot be turned on', async () => {
        const { device, environment } = setup();
        const warnings: string[] = [];
        device.on('warning', warning => warnings.push(warning));
        device.start();
        await waitFor(() => environment.connections.length === 1 && environment.last.written.length === 3, 'handshake');
        environment.last.failWrites = true;
        device.moveToLayer(4);
        await waitFor(() => environment.connections.length === 2 && environment.last.written.length === 3, 'another connection');
        expect(warnings).toEqual(['The base layer could not be turned on: Broken pipe']);
        device.stop();
    });

    it('reconnects after the device goes away', async () => {
        const { device, environment, states } = setup();
        device.start();
        await waitFor(() => environment.connections.length === 1, 'first connection');
        environment.last.unplug();
        await waitFor(() => environment.connections.length === 2, 'reconnection');
        expect(environment.connections[0]!.closed).toBe(true);
        expect(states).toEqual(['searching', 'connected', 'searching', 'connected']);
        device.stop();
    });

    it('keeps searching while there is no keyboard and connects when it appears', async () => {
        const environment = new FakeEnvironment();
        environment.device = null;
        const { device, states } = setup(environment);
        device.start();
        await sleep(40);
        expect(environment.connections.length).toBe(0);
        environment.device = VOYAGER;
        await waitFor(() => states.includes('connected'), 'connected');
        device.stop();
    });

    it('reports missing permissions and recovers on hotplug once they are fixed', async () => {
        const environment = new FakeEnvironment();
        environment.denyPermission = true;
        const { device, states } = setup(environment);
        device.start();
        await waitFor(() => states.includes('error'), 'permission error');
        await sleep(40);
        expect(states.filter(s => s === 'error').length).toBe(1);

        environment.denyPermission = false;
        environment.hotplug?.();
        await waitFor(() => states.includes('connected'), 'connected after hotplug');
        device.stop();
    });

    it('notices that a keyboard it may not open was unplugged', async () => {
        const environment = new FakeEnvironment();
        environment.denyPermission = true;
        const { device, states } = setup(environment);
        device.start();
        await waitFor(() => states.includes('error'), 'permission error');
        environment.device = null;
        environment.hotplug?.();
        await waitFor(() => device.currentState.status === 'searching', 'searching again');
        device.stop();
    });

    it('ignores what a closed connection still delivers', async () => {
        const environment = new FakeEnvironment();
        environment.device = { path: '/dev/hidraw1', name: 'ZSA Moonlander Mark I', productId: 0x1969, rawHid: true };
        const { device } = setup(environment);
        const layers: number[] = [];
        device.on('layer', layer => layers.push(layer));
        device.start();
        await waitFor(() => environment.connections.length === 1 && environment.last.idle, 'first connection');
        environment.device = VOYAGER;
        environment.hotplug?.();
        await waitFor(() => environment.connections.length === 2 && environment.last.idle, 'second connection');
        environment.connections[0]!.push(report(0x05, 0x03, 0xfe));
        environment.connections[1]!.push(report(0x05, 0x01, 0xfe));
        await waitFor(() => layers.includes(1), 'layer of the Voyager');
        await sleep(20);
        expect(layers).toEqual([1]);
        device.stop();
    });

    it('connects again when pairing fails after resuming', async () => {
        const { device, environment, states } = setup();
        device.start();
        await waitFor(() => environment.connections.length === 1 && environment.last.written.length === 3, 'handshake');
        environment.last.failWrites = true;
        environment.resume?.();
        await waitFor(() => environment.connections.length === 2 && environment.last.written.length === 3, 'second connection');
        expect(states).toEqual(['searching', 'connected', 'searching', 'connected']);
        device.stop();
    });

    it('tries again when the first pairing fails', async () => {
        const environment = new FakeEnvironment();
        environment.brokenConnections = 1;
        const { device } = setup(environment);
        device.start();
        await waitFor(() => environment.connections.length === 2 && environment.last.written.length === 3, 'second connection');
        expect(environment.connections[0]!.closed).toBe(true);
        device.stop();
    });

    it('moves to a Voyager plugged in while another ZSA keyboard is in use', async () => {
        const environment = new FakeEnvironment();
        environment.device = { path: '/dev/hidraw1', name: 'ZSA Moonlander Mark I', productId: 0x1969, rawHid: true };
        const { device, states } = setup(environment);
        device.start();
        await waitFor(() => states.includes('connected'), 'connected');
        environment.device = VOYAGER;
        environment.hotplug?.();
        await waitFor(() => environment.connections.length === 2, 'second connection');
        expect(environment.connections[0]!.closed).toBe(true);
        expect(device.currentState).toEqual({ status: 'connected', path: VOYAGER.path, name: VOYAGER.name, productId: VOYAGER.productId });
        device.stop();
    });

    it('does not reconnect when a listener throws', async () => {
        const { device, environment, states } = setup();
        device.on('layer', () => {
            throw new Error('render failed');
        });
        device.start();
        await waitFor(() => environment.connections.length === 1, 'connection');
        environment.last.push(report(0x05, 0x01, 0xfe));
        await sleep(40);
        expect(environment.connections.length).toBe(1);
        expect(states).toEqual(['searching', 'connected']);
        device.stop();
    });

    it('does not end up connected when stopped while opening', async () => {
        const environment = new FakeEnvironment();
        let release: () => void = () => {};
        environment.openGate = new Promise(resolve => (release = resolve));
        const { device, states } = setup(environment);
        device.start();
        await sleep(10);
        device.stop();
        release();
        await sleep(20);
        expect(states).toEqual(['searching', 'stopped']);
        expect(environment.connections.every(c => c.closed)).toBe(true);
    });

    it('connects when started again while it was opening', async () => {
        const environment = new FakeEnvironment();
        let release: () => void = () => {};
        environment.openGate = new Promise(resolve => (release = resolve));
        const { device } = setup(environment);
        device.start();
        await sleep(10);
        device.stop();
        device.start();
        release();
        await waitFor(() => device.currentState.status === 'connected', 'connected');
        device.stop();
    });

    it('pairs again after resuming from suspend', async () => {
        const { device, environment } = setup();
        device.start();
        await waitFor(() => environment.connections.length === 1 && environment.last.written.length === 3, 'handshake');
        environment.resume?.();
        await waitFor(() => environment.last.written.length === 6, 'second handshake');
        expect(environment.last.written[5]![1]).toBe(0x01);
        device.stop();
    });

    it('stops watching hotplug and resume when stopped', async () => {
        const { device, environment } = setup();
        device.start();
        await waitFor(() => environment.connections.length === 1, 'connection');
        device.stop();
        expect(environment.hotplug).toBe(null);
        expect(environment.resume).toBe(null);
        expect(environment.last.closed).toBe(true);
    });
});
