import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import type { Rect } from '../core/overlay/placement.js';

/** Fields of the X11 protocol are padded to 4 bytes. */
const padding = (length: number): number => (4 - (length % 4)) % 4;

const CHANGE_WINDOW_ATTRIBUTES = 2;
const CONFIGURE_WINDOW = 12;
const INTERN_ATOM = 16;
const GET_PROPERTY = 20;
const GET_INPUT_FOCUS = 43;
/** Any type, and more than any list of screens. */
const ANY_TYPE = 0;
const MAX_WORDS = 1024;
const OVERRIDE_REDIRECT = 0x200;
/** Value mask of ConfigureWindow: x, y, width, height and stacking mode. */
const PLACE_AND_STACK = 0x4f;
const STACK_ABOVE = 0;

/**
 * The X11 requests that GTK4 has no API for: taking a window out of the hands of the window
 * manager, placing it, and reading the free area of the screens. GJS cannot call Xlib, so they are written on the socket of the display.
 */
export class X11 {
    /** Kept, as its streams close with it. */
    private readonly connection: Gio.SocketConnection;
    private readonly input: Gio.InputStream;
    private readonly output: Gio.OutputStream;
    private root = 0;
    private readonly atoms = new Map<string, number>();

    /** Throws when the display cannot be reached. */
    constructor(display = GLib.getenv('DISPLAY') ?? '') {
        const number = /^(?:unix)?:(\d+)/.exec(display)?.[1];
        if (!number) {
            throw new Error(`Not a local X11 display: "${display}"`);
        }
        this.connection = new Gio.SocketClient().connect(Gio.UnixSocketAddress.new(`/tmp/.X11-unix/X${number}`), null);
        this.input = this.connection.get_input_stream();
        this.output = this.connection.get_output_stream();
        this.logIn(readCookie(number));
    }

    /** Before the window is first shown: it gets no focus, is in no list of windows, and stays above the others. */
    setOverrideRedirect(window: number): void {
        this.request(CHANGE_WINDOW_ATTRIBUTES, [window, OVERRIDE_REDIRECT, 1]);
        this.sync();
    }

    /** In X11 pixels, which are not the ones of GTK when it scales. */
    placeOnTop(window: number, x: number, y: number, width: number, height: number): void {
        this.request(CONFIGURE_WINDOW, [window, PLACE_AND_STACK, x, y, width, height, STACK_ABOVE]);
        this.sync();
    }

    /** The area of each screen without the panels, in X11 pixels; empty when the desktop does not tell. */
    freeAreas(): Rect[] {
        const name = this.atom('_GTK_WORKAREAS_D0');
        if (!name) {
            return [];
        }
        this.request(GET_PROPERTY, [this.root, name, ANY_TYPE, 0, MAX_WORDS]);
        const answer = this.answer();
        const view = viewOf(answer);
        const count = answer[1] === 32 ? view.getUint32(16, true) : 0;
        const values = Array.from({ length: count }, (_, i) => view.getInt32(32 + i * 4, true));
        return Array.from({ length: Math.floor(count / 4) }, (_, i) => {
            const [x, y, width, height] = values.slice(i * 4) as [number, number, number, number];
            return { x, y, width, height };
        });
    }

    /** The number of a name; 0 while nobody has used it. */
    private atom(name: string): number {
        const known = this.atoms.get(name);
        if (known) {
            return known;
        }
        const text = new TextEncoder().encode(name);
        const bytes = new Uint8Array(8 + text.length + padding(text.length));
        const view = new DataView(bytes.buffer);
        bytes[0] = INTERN_ATOM;
        bytes[1] = 1; // only if it exists
        view.setUint16(2, bytes.length / 4, true);
        view.setUint16(4, text.length, true);
        bytes.set(text, 8);
        this.write(bytes);
        const atom = viewOf(this.answer()).getUint32(8, true);
        this.atoms.set(name, atom);
        return atom;
    }

    private logIn(cookie: Uint8Array | null): void {
        const name = new TextEncoder().encode(cookie ? 'MIT-MAGIC-COOKIE-1' : '');
        const data = cookie ?? new Uint8Array();
        const dataAt = 12 + name.length + padding(name.length);
        const bytes = new Uint8Array(dataAt + data.length + padding(data.length));
        const view = new DataView(bytes.buffer);
        bytes[0] = 'l'.charCodeAt(0); // little-endian
        view.setUint16(2, 11, true); // protocol 11.0
        view.setUint16(6, name.length, true);
        view.setUint16(8, data.length, true);
        bytes.set(name, 12);
        bytes.set(data, dataAt);
        this.write(bytes);

        const header = this.read(8);
        const rest = this.read(viewOf(header).getUint16(6, true) * 4);
        if (header[0] !== 1) {
            throw new Error(`The X11 display refused the connection: ${new TextDecoder().decode(rest.slice(0, header[1]))}`);
        }
        // After the name of the vendor and the pixel formats.
        const vendor = viewOf(rest).getUint16(16, true);
        this.root = viewOf(rest).getUint32(32 + vendor + padding(vendor) + rest[21]! * 8, true);
    }

    private request(opcode: number, values: number[]): void {
        const bytes = new Uint8Array(4 + values.length * 4);
        const view = new DataView(bytes.buffer);
        bytes[0] = opcode;
        view.setUint16(2, 1 + values.length, true);
        values.forEach((value, i) => view.setInt32(4 + i * 4, value | 0, true));
        this.write(bytes);
    }

    /** Waits until the display has done every request, with one that has an answer; throws if one failed. */
    private sync(): void {
        this.request(GET_INPUT_FOCUS, []);
        this.answer();
    }

    /** The answer of the last request. Throws if that one, or one before it without an answer, failed. */
    private answer(): Uint8Array {
        let error: Error | null = null;
        for (;;) {
            const start = this.read(32);
            if (start[0] === 0) {
                error = new Error(`X11 error ${start[1]} in request ${start[10]}`);
                if (start[10] === GET_PROPERTY || start[10] === INTERN_ATOM) {
                    // No answer comes after it.
                    throw error;
                }
            } else if (start[0] === 1) {
                const rest = this.read(viewOf(start).getUint32(4, true) * 4);
                if (error) {
                    throw error;
                }
                const answer = new Uint8Array(32 + rest.length);
                answer.set(start);
                answer.set(rest, 32);
                return answer;
            }
        }
    }

    private write(bytes: Uint8Array): void {
        this.output.write_all(bytes, null);
    }

    private read(length: number): Uint8Array {
        const bytes = new Uint8Array(length);
        for (let done = 0; done < length; ) {
            const part = this.input.read_bytes(length - done, null).toArray();
            if (part.length === 0) {
                throw new Error('The X11 display closed the connection');
            }
            bytes.set(part, done);
            done += part.length;
        }
        return bytes;
    }
}

function viewOf(bytes: Uint8Array): DataView {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** The password of the display, from the file that XAUTHORITY names; null when it has none. */
function readCookie(display: string): Uint8Array | null {
    const path = GLib.getenv('XAUTHORITY') ?? GLib.build_filenamev([GLib.get_home_dir(), '.Xauthority']);
    let bytes: Uint8Array;
    try {
        [, bytes] = GLib.file_get_contents(path);
    } catch {
        return null;
    }
    return findCookie(bytes, display);
}

/** Entries are a family and four fields with their length: address, display, name and data. */
export function findCookie(bytes: Uint8Array, display: string): Uint8Array | null {
    const view = viewOf(bytes);
    const text = (field: Uint8Array | undefined) => new TextDecoder().decode(field);
    let at = 0;
    while (at + 2 <= bytes.length) {
        at += 2;
        const fields: Uint8Array[] = [];
        for (let i = 0; i < 4; i++) {
            if (at + 2 > bytes.length) {
                return null;
            }
            const length = view.getUint16(at);
            fields.push(bytes.slice(at + 2, at + 2 + length));
            at += 2 + length;
        }
        const number = text(fields[1]);
        if ((number === '' || number === display) && text(fields[2]) === 'MIT-MAGIC-COOKIE-1') {
            return fields[3] ?? null;
        }
    }
    return null;
}
