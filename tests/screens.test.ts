import { describe, expect, it } from 'vitest';
import { connectorFor, screenChoices, screensFrom } from '../src/core/overlay/screens.js';

const laptop = { connector: 'eDP-1', vendor: 'CSW', product: 'Panel', serial: '0x1', name: 'Built-in display' };
const desk = { connector: 'DP-5', vendor: 'DEL', product: 'U2520D', serial: 'ABC', name: 'Dell Inc. 25"' };
const connected = [{ ...laptop, primary: false }, { ...desk, primary: true }];

describe('screensFrom', () => {
    const monitor = ({ connector, vendor, product, serial, name }: typeof laptop) => [[connector, vendor, product, serial], [], { 'display-name': name }];
    const logical = (primary: boolean, ...connectors: string[]) => [0, 0, 1, 0, primary, connectors.map(connector => [connector, '', '', '']), {}];

    it('reads the screens in use from what GNOME tells', () => {
        const off = { ...laptop, connector: 'HDMI-1', name: 'Off' };
        const state = [1, [laptop, desk, off].map(monitor), [logical(false, 'eDP-1'), logical(true, 'DP-5')], {}];
        expect(screensFrom(state)).toEqual(connected);
    });

    it('uses the connector of a screen without a name', () => {
        expect(screensFrom([1, [[['DP-1', '', '', ''], [], {}]], [logical(true, 'DP-1')], {}])[0]?.name).toBe('DP-1');
    });

    it('stands anything else', () => {
        expect([null, [], [1, [], 'x', {}], [1, [null], [null], {}]].map(screensFrom)).toEqual([[], [], [], []]);
    });
});

describe('connectorFor', () => {
    it('is the one of the main screen unless another one is chosen', () => {
        expect(connectorFor('main', connected)).toBe('DP-5');
        // For when the one in use cannot be known.
        expect(connectorFor('in-use', connected)).toBe('DP-5');
        expect(connectorFor(laptop, connected)).toBe('eDP-1');
    });

    it('finds the chosen screen in another connector', () => {
        expect(connectorFor({ ...laptop, connector: 'DP-9' }, connected)).toBe('eDP-1');
    });

    it('is the one of the main screen while the chosen one is not connected', () => {
        expect(connectorFor({ ...laptop, serial: 'other' }, connected)).toBe('DP-5');
        expect(connectorFor(laptop, [])).toBe(null);
    });

    it('tells two equal screens apart by their connector', () => {
        const twins = [{ ...laptop, connector: 'DP-1', primary: true }, { ...laptop, connector: 'DP-2', primary: false }];
        expect(connectorFor({ ...laptop, connector: 'DP-2' }, twins)).toBe('DP-2');
    });
});

describe('screenChoices', () => {
    const labels = (...args: Parameters<typeof screenChoices>) => screenChoices(...args).choices.map(({ label }) => label);

    it('lists the one in use, the main one and the connected ones', () => {
        expect(labels('in-use', connected)).toEqual(['The one in use', 'Main screen', 'Built-in display', 'Dell Inc. 25"']);
        expect(screenChoices('in-use', connected).selected).toBe(0);
        expect(screenChoices('main', connected).selected).toBe(1);
        expect(screenChoices({ ...desk, connector: 'DP-9' }, connected)).toMatchObject({ selected: 3, missing: false });
    });

    it('keeps the chosen one while it is not connected', () => {
        const { choices, selected, missing } = screenChoices(desk, [connected[0]!]);
        expect(missing).toBe(true);
        expect(choices[selected]).toEqual({ label: 'Dell Inc. 25" (not connected)', screen: desk });
    });

    it('tells screens with the same name apart', () => {
        expect(labels('main', [connected[0]!, { ...connected[0]!, connector: 'DP-2', serial: '0x2' }])).toEqual([
            'The one in use', 'Main screen', 'Built-in display (eDP-1)', 'Built-in display (DP-2)',
        ]);
    });
});
