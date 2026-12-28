import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import { KeyboardMonitor } from '../device/keyboard-monitor.js';
import type { VoyagerDeviceOptions } from '../device/voyager-device.js';
import { StatusWindow } from './status-window.js';

export const APP_ID = 'dev.ajmasia.ZsaHelper';

/**
 * Builds the app. It runs in the background, with or without its window; starting it again shows
 * the window of the one already running.
 */
export function createApplication(options: VoyagerDeviceOptions = {}): Adw.Application {
    const application = new Adw.Application({ applicationId: APP_ID });
    const keyboard = new KeyboardMonitor(options);
    let window: StatusWindow | null = null;

    application.connect('startup', () => {
        application.hold();
        const quit = new Gio.SimpleAction({ name: 'quit' });
        quit.connect('activate', () => application.quit());
        application.add_action(quit);
        application.set_accels_for_action('app.quit', ['<Control>q']);

        keyboard.on('status', status => window?.show(status));
        keyboard.start();
    });
    application.connect('activate', () => {
        if (!window) {
            window = new StatusWindow(application);
            window.show(keyboard.status);
        }
        window.present();
    });
    application.connect('shutdown', () => keyboard.stop());
    return application;
}
