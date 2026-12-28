import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { findZsaRawHid } from '../src/device/discovery.js';
import { describe, expect, it } from './harness.js';

const RAW_HID = [0x06, 0x60, 0xff, 0x09, 0x61, 0xa1, 0x01];
const TYPING = [0x05, 0x01, 0x09, 0x06, 0xa1, 0x01];

/** A folder like /sys/class/hidraw, with one entry per device. */
function sysfs(devices: { name: string; product: string; descriptor: number[] }[]): Gio.File {
    const root = GLib.dir_make_tmp('zsa-helper-XXXXXX');
    devices.forEach(({ name, product, descriptor }, i) => {
        const dir = `${root}/hidraw${i}/device`;
        GLib.mkdir_with_parents(dir, 0o700);
        GLib.file_set_contents(`${dir}/uevent`, `HID_ID=0003:00003297:0000${product}\nHID_NAME=${name}\n`);
        GLib.file_set_contents(`${dir}/report_descriptor`, new Uint8Array(descriptor));
    });
    return Gio.File.new_for_path(root);
}

const MOONLANDER = { name: 'ZSA Moonlander Mark I', product: '1969', descriptor: RAW_HID };
const VOYAGER = { name: 'ZSA Technology Labs Voyager', product: '1977', descriptor: RAW_HID };

describe('findZsaRawHid', () => {
    it('skips the typing interface', async () => {
        const found = await findZsaRawHid(null, sysfs([{ ...VOYAGER, descriptor: TYPING }, VOYAGER]));
        expect(found).toEqual({ path: '/dev/hidraw1', name: VOYAGER.name, productId: 0x1977, rawHid: true });
    });

    it('prefers a Voyager to another ZSA keyboard', async () => {
        expect((await findZsaRawHid(null, sysfs([MOONLANDER, VOYAGER])))?.path).toBe('/dev/hidraw1');
    });

    it('finds another ZSA keyboard when there is no Voyager', async () => {
        expect((await findZsaRawHid(null, sysfs([MOONLANDER])))?.name).toBe(MOONLANDER.name);
    });

    it('tells when a ZSA keyboard has no raw HID interface', async () => {
        const typing = { ...MOONLANDER, descriptor: TYPING };
        expect(await findZsaRawHid(null, sysfs([typing]))).toEqual({ path: '/dev/hidraw0', name: MOONLANDER.name, productId: 0x1969, rawHid: false });
        expect((await findZsaRawHid(null, sysfs([typing, MOONLANDER])))?.path).toBe('/dev/hidraw1');
    });

    it('ignores keyboards of other brands', async () => {
        const root = sysfs([VOYAGER]);
        GLib.file_set_contents(`${root.get_path()}/hidraw0/device/uevent`, 'HID_ID=0003:00003434:00000100\nHID_NAME=Keychron\n');
        expect(await findZsaRawHid(null, root)).toBe(null);
    });

    it('finds nothing without devices or without the folder', async () => {
        expect(await findZsaRawHid(null, sysfs([]))).toBe(null);
        expect(await findZsaRawHid(null, Gio.File.new_for_path('/nonexistent/hidraw'))).toBe(null);
    });
});
