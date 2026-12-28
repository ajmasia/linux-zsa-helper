import GLib from 'gi://GLib';
import type { Scheduler } from '../core/scheduler.js';

/** Timers on the main loop. */
export const glibScheduler: Scheduler = {
    schedule: (callback, delayMs) =>
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
            callback();
            return GLib.SOURCE_REMOVE;
        }),
    cancel: handle => GLib.Source.remove(handle as number),
};
