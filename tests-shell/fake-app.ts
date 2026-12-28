// The app with a fake keyboard. It takes the state from the file in ZSA_FAKE_KEYBOARD:
// none, voyager, moonlander or denied.
import GLib from 'gi://GLib';
import System from 'system';
import { createApplication } from '../src/app/application.js';
import { FakeEnvironment, report, VOYAGER } from '../tests-gjs/fake-keyboard.js';

const file = GLib.getenv('ZSA_FAKE_KEYBOARD')!;
const environment = new FakeEnvironment();
let state = '';
let answered = 0;

function follow(): boolean {
    const wanted = new TextDecoder().decode(GLib.file_get_contents(file)[1]).trim();
    if (wanted !== state) {
        state = wanted;
        environment.device =
            state === 'none' ? null : state === 'moonlander' ? { path: '/dev/hidraw5', name: 'ZSA Moonlander Mark I', productId: 0x1969, rawHid: true } : VOYAGER;
        environment.denyPermission = state === 'denied';
        if (environment.connections.length > 0) {
            environment.last.unplug();
        }
        environment.hotplug?.();
    }
    if (environment.connections.length > answered) {
        answered = environment.connections.length;
        environment.last.push(report(0xfe, 0x05, 0xfe));
        environment.last.push(report(0x00, ...[...'aOa9o/nlzDl9'].map(c => c.charCodeAt(0)), 0xfe));
    }
    return GLib.SOURCE_CONTINUE;
}
follow();
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, follow);

const application = createApplication({ environment, timings: { retryDelaysMs: [100], hotplugSettleMs: 20 } });
System.exit(await application.runAsync([System.programInvocationName, ...ARGV]));
