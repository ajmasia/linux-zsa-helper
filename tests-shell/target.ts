// A window that writes down the clicks and keys it gets, to see what goes through the overlay.
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';

const [name] = ARGV as [string];
Gtk.init();
const window = new Gtk.Window({ title: name, defaultWidth: 900, defaultHeight: 600, child: new Gtk.Label({ label: name }) });
const click = new Gtk.GestureClick();
click.connect('pressed', () => print('click'));
const keys = new Gtk.EventControllerKey();
keys.connect('key-pressed', (_keys, keyval) => {
    // Not Super or Alt, which every app gets.
    if (Gdk.keyval_to_unicode(keyval)) {
        print('press');
    }
    return false;
});
window.add_controller(click);
window.add_controller(keys);
window.present();
new GLib.MainLoop(null, false).run();
