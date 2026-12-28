import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import type { LockKind } from '../core/labels/resolve.js';
import { NO_LOCKS, type LockState } from '../core/overlay/scene.js';

const LEDS_DIR = '/sys/class/leds';
const LIGHTS: Readonly<Record<string, LockKind>> = { capslock: 'caps', numlock: 'num' };
/** Linux does not tell when a light changes. */
const POLL_MS = 200;

/**
 * Follows Caps Lock and Num Lock by the lights of the keyboards. An app is only told about them by
 * the desktop while it has the focus, but the desktop turns on the lights of every keyboard, and
 * Linux lets anyone read them.
 */
export class LockLights {
    private timer = 0;

    constructor(
        private readonly onChange: (locks: LockState) => void,
        private readonly dir = LEDS_DIR,
    ) {}

    /** Looks at them only while someone is going to see them. */
    follow(wanted: boolean): void {
        if (wanted === this.timer > 0) {
            return;
        }
        if (!wanted) {
            GLib.Source.remove(this.timer);
            this.timer = 0;
            return;
        }
        this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL_MS, () => {
            this.onChange(readLocks(this.dir));
            return GLib.SOURCE_CONTINUE;
        });
        this.onChange(readLocks(this.dir));
    }
}

/** A lock is on if any keyboard has its light on. */
export function readLocks(dir: string): LockState {
    const locks = { ...NO_LOCKS };
    try {
        const lights = Gio.File.new_for_path(dir).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        for (let info = lights.next_file(null); info; info = lights.next_file(null)) {
            const name = info.get_name();
            const lock = LIGHTS[name.slice(name.lastIndexOf(':') + 1)];
            if (lock && !locks[lock]) {
                locks[lock] = isOn(`${dir}/${name}/brightness`);
            }
        }
        lights.close(null);
    } catch {
        // No lights to read: the locks are not shown.
    }
    return locks;
}

function isOn(file: string): boolean {
    try {
        return Number(new TextDecoder().decode(GLib.file_get_contents(file)[1])) > 0;
    } catch {
        // The keyboard has just been unplugged.
        return false;
    }
}
