import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import { keyPlaceName, matrixToOryxIndex } from '../core/geometry/voyager.js';
import type { Layout } from '../core/layout/model.js';
import type { KeyEvent } from '../core/overlay/model.js';
import { choosePeekKey, peekKeysOf } from './settings.js';

/** What the desktop types for a key can arrive a bit later than what the keyboard tells. */
const TYPED_LATE_MS = 200;

/** The key of the keyboard that shows, for a moment, a layer that never does on its own. */
export class PeekGroup {
    readonly group = new Adw.PreferencesGroup({
        title: 'Show a Hidden Layer for a Moment',
        description: 'Press the key while a layer that is off is active. The key still does its own action: one set to None in Oryx does nothing else, and does not end the layer of the Navigator.',
        visible: false,
    });
    private readonly key = new Adw.ActionRow({ title: 'Key', useMarkup: false });
    private readonly choose = new Gtk.Button({ valign: Gtk.Align.CENTER });
    private readonly remove = new Gtk.Button({ iconName: 'edit-clear-symbolic', tooltipText: 'Remove the key', valign: Gtk.Align.CENTER, cssClasses: ['flat'] });
    private readonly time = Adw.SpinRow.new_with_range(1, 10, 1);
    private layout: Layout | null = null;
    private choosing = false;
    /** The key just chosen, until the desktop has typed all of it. */
    private chosen: number | null = null;
    private typedLate = 0;

    constructor(private readonly settings: Gio.Settings) {
        this.choose.connect('clicked', () => this.setChoosing(!this.choosing));
        this.remove.connect('clicked', () => this.layout && choosePeekKey(settings, this.layout.layoutId, null));
        this.key.add_suffix(this.remove);
        this.key.add_suffix(this.choose);
        this.time.title = 'Hide after';
        this.time.subtitle = 'Seconds';
        settings.bind('peek-time', this.time.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        this.group.add(this.key);
        this.group.add(this.time);
        settings.connect('changed::peek-keys', () => this.sync());
    }

    /** `layout` is null without a keyboard, or without its layout. */
    show(layout: Layout | null): void {
        if (layout !== this.layout) {
            this.layout = layout;
            this.group.visible = layout !== null;
            this.cancel();
        }
    }

    /**
     * The chosen key also types: it must neither press a button nor close the window. Without the
     * window in use, a key is for another app.
     */
    follow(window: Gtk.Window): void {
        const typing = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE });
        typing.connect('key-pressed', () => (this.choosing || this.chosen !== null ? Gdk.EVENT_STOP : Gdk.EVENT_PROPAGATE));
        window.add_controller(typing);
        window.connect('notify::is-active', () => {
            if (!window.isActive) {
                this.cancel();
            }
        });
    }

    /** What is typed from now on is for something else. */
    cancel(): void {
        this.stopWaiting();
        this.chosen = null;
        this.setChoosing(false);
    }

    /** `clicks`: it is a button of the mouse, which the user needs for the window. */
    handleKey({ row, col, down }: KeyEvent, clicks: boolean): void {
        const index = matrixToOryxIndex(row, col);
        if (index === undefined) {
            return;
        }
        if (!down) {
            if (index === this.chosen) {
                this.waitForTyping();
            }
        } else if (this.choosing && this.layout && !clicks) {
            this.stopWaiting();
            this.chosen = index;
            choosePeekKey(this.settings, this.layout.layoutId, index);
            this.setChoosing(false);
        }
    }

    private waitForTyping(): void {
        this.stopWaiting();
        this.typedLate = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TYPED_LATE_MS, () => {
            this.typedLate = 0;
            this.chosen = null;
            return GLib.SOURCE_REMOVE;
        });
    }

    private stopWaiting(): void {
        if (this.typedLate) {
            GLib.Source.remove(this.typedLate);
            this.typedLate = 0;
        }
    }

    private setChoosing(choosing: boolean): void {
        this.choosing = choosing;
        this.sync();
    }

    private sync(): void {
        const { layout, choosing } = this;
        const index = layout ? peekKeysOf(this.settings)[layout.layoutId] : undefined;
        const name = index === undefined ? null : keyPlaceName(index);
        this.key.subtitle = choosing ? 'Press a key on the Voyager' : (name ?? 'None');
        this.choose.label = choosing ? 'Cancel' : name ? 'Change…' : 'Choose…';
        this.remove.visible = name !== null && !choosing;
        this.time.sensitive = name !== null;
    }
}
