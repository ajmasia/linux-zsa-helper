import GLib from 'gi://GLib';
import System from 'system';

GLib.set_prgname('zsa-helper');
GLib.set_application_name('ZSA Helper');

// Each one loads only what it needs: a screenshot must not wait for GTK.
if (ARGV.includes('--screenshot')) {
    const { takeScreenshot } = await import('./app/screenshot-command.js');
    await takeScreenshot();
} else {
    const { createApplication } = await import('./app/application.js');
    System.exit(await createApplication().runAsync([System.programInvocationName, ...ARGV]));
}
