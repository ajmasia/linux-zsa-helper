import { Emitter } from '../core/emitter.js';
import { screensFrom, type ConnectedScreen } from '../core/overlay/screens.js';
import { errorMessage } from '../lib/errors.js';
import Gio from '../lib/gio.js';

const NAME = 'org.gnome.Mutter.DisplayConfig';
const PATH = '/org/gnome/Mutter/DisplayConfig';

/** The screens in use. Only the desktop tells which one is the main one, and their serial numbers. */
export class Screens extends Emitter<{ changed: readonly ConnectedScreen[] }> {
    private screens: readonly ConnectedScreen[] = [];
    private asked = 0;

    constructor(private readonly bus: Gio.DBusConnection = Gio.DBus.session) {
        super();
    }

    get connected(): readonly ConnectedScreen[] {
        return this.screens;
    }

    start(): void {
        this.bus.signal_subscribe(NAME, NAME, 'MonitorsChanged', PATH, null, Gio.DBusSignalFlags.NONE, () => void this.read());
        void this.read();
    }

    private async read(): Promise<void> {
        const turn = ++this.asked;
        try {
            const answer = await this.bus.call(NAME, PATH, NAME, 'GetCurrentState', null, null, Gio.DBusCallFlags.NO_AUTO_START, -1, null);
            if (turn === this.asked) {
                this.screens = screensFrom(answer.recursiveUnpack());
                this.emit('changed', this.screens);
            }
        } catch (e) {
            console.warn(`[zsa-helper] cannot know the screens, so the overlay goes to the main one: ${errorMessage(e)}`);
        }
    }
}
