// The app with a fake keyboard and a fake Oryx. It takes the state from the file in ZSA_FAKE_KEYBOARD:
// none, voyager, flashed (a new revision, without a network), moonlander or denied. With a Voyager, `hold`
// holds the key of a layer and `release` lets it go; `rest` turns that layer on to stay, and `rest-last` the last one. `suspend` loses the release of a letter.
// `suspend-off` also takes its power, but not its connection: it starts on its first layer.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';
import { createApplication } from '../src/app/application.js';
import { LayoutService } from '../src/layout/layout-service.js';
import { FakeEnvironment, report, VOYAGER } from '../tests-gjs/fake-keyboard.js';
import { FakeApi, MemoryStore } from '../tests-gjs/fake-layouts.js';

const file = GLib.getenv('ZSA_FAKE_KEYBOARD')!;
// A keyboard with Caps Lock on.
const lightsDir = GLib.dir_make_tmp('zsa-helper-leds-XXXXXX');
GLib.mkdir_with_parents(`${lightsDir}/input1::capslock`, 0o700);
GLib.file_set_contents(`${lightsDir}/input1::capslock/brightness`, '1\n');

const environment = new FakeEnvironment();
const api = new FakeApi();
let state = '';
let answered = 0;
let obeyed = 0;

/** Presses a key: the file has the time to do it at, in microseconds, to compare it with what the desktop does then, its column and its row. */
const keyFile = `${file}-key`;
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5, () => {
    const [at, col, row] = (take(keyFile) ?? '').split(' ').map(Number);
    if (col !== undefined && row !== undefined) {
        while (GLib.get_monotonic_time() < at!);
        environment.last.push(report(0x06, col, row, 0xfe));
        environment.last.push(report(0x07, col, row, 0xfe));
    }
    return GLib.SOURCE_CONTINUE;
});

function follow(): boolean {
    const wanted = new TextDecoder().decode(GLib.file_get_contents(file)[1]).trim();
    if (state === '' && ['hold', 'release'].includes(wanted)) {
        // One more start of the same app, which ends by itself.
        return GLib.SOURCE_CONTINUE;
    }
    if (wanted === 'hold' || wanted === 'release') {
        if (wanted !== state) {
            state = wanted;
            const held = wanted === 'hold';
            // The firmware sends the column first, and tells the key before the layer.
            environment.last.push(report(held ? 0x06 : 0x07, 0, 5, 0xfe));
            environment.last.push(report(0x05, held ? 1 : 0, 0xfe));
        }
    } else if (wanted === 'rest' || wanted === 'rest-last') {
        if (wanted !== state) {
            state = wanted;
            environment.last.push(report(0x05, wanted === 'rest' ? 1 : 4, 0xfe));
        }
    } else if (wanted === 'suspend-off') {
        if (wanted !== state) {
            state = wanted;
            const { written } = environment.last;
            const before = written.length;
            environment.resume!();
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => {
                // It answers once it is paired.
                if (!written.slice(before).some(sent => sent[1] === 0x01)) {
                    return GLib.SOURCE_CONTINUE;
                }
                environment.last.push(report(0x05, 0, 0xfe));
                return GLib.SOURCE_REMOVE;
            });
        }
    } else if (wanted === 'suspend') {
        if (wanted !== state) {
            state = wanted;
            environment.last.push(report(0x06, 1, 1, 0xfe));
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
                environment.resume!();
                return GLib.SOURCE_REMOVE;
            });
        }
    } else if (wanted !== state) {
        state = wanted;
        environment.device =
            state === 'none' ? null : state === 'moonlander' ? { path: '/dev/hidraw5', name: 'ZSA Moonlander Mark I', productId: 0x1969, rawHid: true } : VOYAGER;
        api.result = state === 'flashed' ? 'fail' : 'ok';
        environment.denyPermission = state === 'denied';
        if (environment.connections.length > 0) {
            environment.last.unplug();
        }
        environment.hotplug?.();
    }
    if (environment.connections.length > answered) {
        answered = environment.connections.length;
        const connection = environment.last;
        const revision = state === 'flashed' ? 'aOa9o/newRev2' : 'aOa9o/nlzDl9';
        const answer = () => {
            connection.push(report(0xfe, 0x06, 0xfe));
            connection.push(report(0x00, ...[...revision].map(c => c.charCodeAt(0)), 0xfe));
            connection.push(report(0x05, 0x00, 0xfe));
        };
        // A real one takes its time.
        const delay = Number(GLib.getenv('ZSA_FAKE_ANSWER_MS') ?? 0);
        if (delay) {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => (answer(), GLib.SOURCE_REMOVE));
        } else {
            answer();
        }
    }
    const orders = environment.connections.flatMap(({ written }) => written.filter(sent => sent[1] === 0x04));
    for (const [, , , layer] of orders.slice(obeyed)) {
        print(`Asked for the layer ${layer}`);
        environment.last.push(report(0x05, layer!, 0xfe));
    }
    obeyed = orders.length;
    return GLib.SOURCE_CONTINUE;
}
follow();
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, follow);

const application = createApplication({
    lightsDir,
    screenshotCommand: GLib.getenv('ZSA_FAKE_COMMAND')!,
    keyboard: { environment, timings: { retryDelaysMs: [100], hotplugSettleMs: 20 } },
    layouts: new LayoutService({ api, cache: new MemoryStore(), keymapp: async () => null }),
});

/** The rows of the window, as the user reads them. */
function rows(widget: Gtk.Widget): string[] {
    if (widget instanceof Adw.ComboRow) {
        const labels = widget.model as Gtk.StringList | null;
        if (!labels) {
            return [];
        }
        const choice = `${widget.title}: ${labels.get_string(widget.selected)} of ${Array.from({ length: labels.get_n_items() }, (_, i) => labels.get_string(i)).join(', ')}`;
        return widget.subtitle ? [choice, `${widget.title}: ${widget.subtitle}`] : [choice];
    }
    if (widget instanceof Gtk.Button && widget.label === 'Quit') {
        return [`Quit: ${widget.visible ? 'shown' : 'not shown'}`];
    }
    if (widget instanceof Gtk.Button && widget.tooltipText === 'Remove the key') {
        return [`Remove: ${widget.visible ? 'shown' : 'not shown'}`];
    }
    if (widget instanceof Gtk.Button && widget.label === 'Reset') {
        return [`Reset: ${widget.sensitive ? 'on' : 'off'}`];
    }
    if (widget instanceof Adw.ViewSwitcher) {
        const pages = widget.stack!.pages;
        return [`Tabs: ${Array.from({ length: pages.get_n_items() }, (_, i) => (pages.get_item(i) as Adw.ViewStackPage).title).join(', ')}`];
    }
    const found = widget instanceof Adw.ActionRow || widget instanceof Adw.ExpanderRow ? [`${widget.title}: ${widget.subtitle}`] : [];
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        found.push(...rows(child));
    }
    return found;
}

/** Shows the page of the window whose name is in the file, if it is there. */
const pageFile = `${file}-page`;
function showPage(widget: Gtk.Widget, name: string): void {
    if (widget instanceof Adw.ViewStack) {
        widget.visibleChildName = name;
    }
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        showPage(child, name);
    }
}

/** Turns the switch whose title is in the file, as the user does. */
const switchFile = `${file}-switch`;
function turnSwitch(widget: Gtk.Widget, title: string): void {
    if (widget instanceof Adw.SwitchRow && widget.title === title) {
        // Not `activate()`, which does nothing in a closed list.
        widget.active = !widget.active;
    }
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        turnSwitch(child, title);
    }
}

/** Presses the button whose label is in the file, if it can be pressed. */
const pressFile = `${file}-press`;
function press(widget: Gtk.Widget, label: string): void {
    if (widget instanceof Gtk.Button && (widget.label ?? widget.tooltipText) === label && widget.sensitive) {
        widget.emit('clicked');
    }
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        press(child, label);
    }
}

/** Moves a slider: the file has the title of its row and the value, in two lines. */
const slideFile = `${file}-slide`;
function slide(widget: Gtk.Widget, title: string, value: number): void {
    if (widget instanceof Gtk.Scale && (widget.get_ancestor(Adw.ActionRow.$gtype) as Adw.ActionRow | null)?.title === title) {
        widget.set_value(value);
    }
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        slide(child, title, value);
    }
}

/** Chooses in a list: the file has the title of its row and what to choose, in two lines. */
const chooseFile = `${file}-choose`;
function choose(widget: Gtk.Widget, title: string, label: string): void {
    if (widget instanceof Adw.ComboRow && widget.model && widget.title === title) {
        const labels = widget.model as Gtk.StringList;
        for (let i = 0; i < labels.get_n_items(); i++) {
            if (labels.get_string(i) === label) {
                widget.selected = i;
            }
        }
    }
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        choose(child, title, label);
    }
}

/** Reads a file of the check once. */
function take(name: string): string | null {
    if (!GLib.file_test(name, GLib.FileTest.EXISTS)) {
        return null;
    }
    const text = new TextDecoder().decode(GLib.file_get_contents(name)[1]);
    GLib.unlink(name);
    return text;
}

let said = '';
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
    const page = take(pageFile);
    const title = take(switchFile);
    const pressed = take(pressFile);
    const chosen = take(chooseFile)?.split('\n');
    const slid = take(slideFile)?.split('\n');
    application.get_windows().forEach(window => {
        if (page) showPage(window, page);
        if (title) turnSwitch(window, title);
        if (pressed) press(window, pressed);
        if (chosen) choose(window, chosen[0]!, chosen[1]!);
        if (slid) slide(window, slid[0]!, Number(slid[1]));
    });
    const now = application.get_windows().flatMap(rows).join('\n');
    if (now !== said) {
        said = now;
        print(now);
    }
    return GLib.SOURCE_CONTINUE;
});
System.exit(await application.runAsync([System.programInvocationName, ...ARGV]));
