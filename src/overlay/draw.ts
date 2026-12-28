import type Cairo from 'cairo';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import { navigatorRect } from '../core/geometry/navigator.js';
import { VOYAGER_HEIGHT, VOYAGER_KEYS, VOYAGER_WIDTH } from '../core/geometry/voyager.js';
import type { KeyLabel } from '../core/labels/resolve.js';
import type { Look, OverlayState, Scene } from '../core/overlay/scene.js';

/** Sizes in logical pixels, the same as the GNOME extension. */
const KEY_SIZE = 50;
const UNIT = KEY_SIZE + 6;
const KEY_RADIUS = 8;
const PANEL_RADIUS = 15;
const PADDING = { top: 12, side: 18, bottom: 18 };
const HEADER_HEIGHT = 30;
const TITLE_FONT = 14;
const DOT_SIZE = 10;
const DOT_GAP = 8;
/** The most that the name of the layer takes between the halves. */
const PILL_WIDTH = 200;
const PILL_PADDING = { top: 6, side: 14 };
/** The row of the inner keys, in key units. */
const PILL_ROW = 0.5;
/** Space kept free inside a key, on each side. */
const KEY_INSET = 3;
const SUB_FONT = 9;
const SWATCH_SIZE = 9;
const SMALLEST_FONT = 7;

type Color = readonly [red: number, green: number, blue: number, alpha?: number];

const PANEL: Color = [0x22, 0x22, 0x26];
const PANEL_BORDER: Color = [0xff, 0xff, 0xff, 0.07];
const TITLE: Color = [0xe8, 0xe8, 0xec];
const LAYER_KEY: Color = [0x2d, 0x3a, 0x52];
const KEY: Color = [0x34, 0x35, 0x3c];
const EMPTY_KEY: Color = [0x27, 0x28, 0x2d];
const INHERITED_KEY: Color = [0x2a, 0x2b, 0x30];
const INHERITED_TEXT: Color = [0xf4, 0xf4, 0xf6, 0.35];
const SUB_TEXT: Color = [0xff, 0xff, 0xff, 0.5];
const INHERITED_SUB_TEXT: Color = [0xff, 0xff, 0xff, 0.22];
const NAVIGATOR_BORDER: Color = [0x4a, 0x4b, 0x53];
const PRESSED_SUB_TEXT: Color = [0xff, 0xff, 0xff, 0.8];
const WHITE: Color = [0xff, 0xff, 0xff];
const LOCK_LIGHT: Color = [0x57, 0xe3, 0x89];
const LOCK_LIGHT_SIZE = 6;
const LOCK_LIGHT_INSET = 5;
const ACTIVE: Color = [0x35, 0x84, 0xe4];
const ACTIVE_BORDER: Color = [0x62, 0xa0, 0xea];

const TEXT: Record<KeyLabel['kind'], Color> = {
    char: [0xf4, 0xf4, 0xf6],
    action: [0xd7, 0xd7, 0xde],
    layer: [0x9f, 0xc3, 0xff],
    modifier: [0xff, 0xd2, 0x7a],
    empty: [0xf4, 0xf4, 0xf6],
};

/** Makes a text ready to be measured and drawn, with the font of the desktop. */
export type TextMaker = (text: string) => Pango.Layout;

/** The size of the overlay, whatever the layout has: Navigators fit between the halves. */
export const OVERLAY_SIZE = {
    width: VOYAGER_WIDTH * UNIT - (UNIT - KEY_SIZE) + 2 * PADDING.side,
    height: VOYAGER_HEIGHT * UNIT - (UNIT - KEY_SIZE) + PADDING.top + HEADER_HEIGHT + PADDING.bottom,
};

/** What is lit on the keys, and whether there is a panel behind them. */
export type Options = Pick<OverlayState, 'pressed' | 'locks'> & Pick<Look, 'keysOnly'>;

export function drawScene(cr: Cairo.Context, scene: Scene, { pressed, locks, keysOnly }: Options, makeText: TextMaker): void {
    const { width, height } = OVERLAY_SIZE;
    if (keysOnly) {
        drawPill(cr, scene, makeText);
    } else {
        roundedRect(cr, 0, 0, width, height, PANEL_RADIUS);
        fill(cr, PANEL);
        roundedRect(cr, 0.5, 0.5, width - 1, height - 1, PANEL_RADIUS - 0.5);
        stroke(cr, PANEL_BORDER, 1);
        drawTitle(cr, scene, titleText(scene, makeText), PADDING.side, PADDING.top);
    }

    cr.translate(PADDING.side, PADDING.top + HEADER_HEIGHT);
    scene.labels.forEach((label, i) => {
        const { x, y } = VOYAGER_KEYS[i]!;
        drawKey(cr, label, x * UNIT, y * UNIT, pressed.includes(i), makeText);
        if (label.lock && locks[label.lock]) {
            const radius = LOCK_LIGHT_SIZE / 2;
            cr.newSubPath();
            cr.arc(x * UNIT + KEY_SIZE - LOCK_LIGHT_INSET - radius, y * UNIT + LOCK_LIGHT_INSET + radius, radius, 0, 2 * Math.PI);
            fill(cr, LOCK_LIGHT);
        }
    });
    for (const { side, active } of scene.navigators) {
        const rect = navigatorRect(side);
        const radius = KEY_SIZE / 2;
        cr.newSubPath();
        cr.arc(rect.x * UNIT + radius, rect.y * UNIT + radius, radius - 1, 0, 2 * Math.PI);
        fill(cr, active ? ACTIVE : KEY, true);
        stroke(cr, active ? ACTIVE_BORDER : NAVIGATOR_BORDER, 2);
    }
}

/** Without the panel, the name of the layer has a background of its own, between the halves. */
function drawPill(cr: Cairo.Context, scene: Scene, makeText: TextMaker): void {
    const text = titleText(scene, makeText);
    const around = 2 * PILL_PADDING.side + (hasDot(scene) ? DOT_SIZE + DOT_GAP : 0);
    const room = PILL_WIDTH - around;
    if (text.get_pixel_size()[0] > room) {
        text.set_width(room * Pango.SCALE);
        text.set_ellipsize(Pango.EllipsizeMode.END);
    }
    const [textWidth, textHeight] = text.get_pixel_size();
    const width = textWidth + around;
    const height = textHeight + 2 * PILL_PADDING.top;
    const x = (OVERLAY_SIZE.width - width) / 2;
    // At the height of the keys next to it.
    const y = PADDING.top + HEADER_HEIGHT + PILL_ROW * UNIT + (KEY_SIZE - height) / 2;
    roundedRect(cr, x, y, width, height, height / 2);
    fill(cr, PANEL);
    drawTitle(cr, scene, text, x + PILL_PADDING.side, y + PILL_PADDING.top);
}

function titleText({ title }: Scene, makeText: TextMaker): Pango.Layout {
    const text = makeText(title);
    setFont(text, TITLE_FONT, true);
    return text;
}

const hasDot = ({ color }: Scene): boolean => color !== null && parseColor(color) !== null;

function drawTitle(cr: Cairo.Context, { color }: Scene, text: Pango.Layout, x: number, y: number): void {
    const dot = color === null ? null : parseColor(color);
    if (dot) {
        cr.newSubPath();
        cr.arc(x + DOT_SIZE / 2, y + text.get_pixel_size()[1] / 2, DOT_SIZE / 2, 0, 2 * Math.PI);
        fill(cr, dot);
    }
    show(cr, text, x + (dot ? DOT_SIZE + DOT_GAP : 0), y, TITLE);
}

function drawKey(cr: Cairo.Context, label: KeyLabel, x: number, y: number, pressed: boolean, makeText: TextMaker): void {
    const { inherited, kind } = label;
    roundedRect(cr, x, y, KEY_SIZE, KEY_SIZE, KEY_RADIUS);
    fill(cr, pressed ? ACTIVE : kind === 'empty' ? EMPTY_KEY : inherited ? INHERITED_KEY : kind === 'layer' ? LAYER_KEY : KEY);
    if (label.main === '') {
        return;
    }

    const room = KEY_SIZE - 2 * KEY_INSET;
    let subHeight = 0;
    const swatch = label.color ? parseColor(label.color) : null;
    if (swatch) {
        // A key that sets a colour shows it apart: a text of a dark colour cannot be read.
        subHeight = SWATCH_SIZE + 2;
        cr.newSubPath();
        cr.arc(x + KEY_SIZE / 2, y + KEY_SIZE - KEY_INSET - SWATCH_SIZE / 2 - 1, SWATCH_SIZE / 2, 0, 2 * Math.PI);
        fill(cr, swatch);
    } else if (label.sub) {
        const sub = makeText(breakable(label.sub));
        const height = fit(sub, SUB_FONT, false, room, room / 2);
        subHeight = height;
        show(cr, sub, x + KEY_INSET, y + KEY_SIZE - KEY_INSET - height + 1, pressed ? PRESSED_SUB_TEXT : inherited ? INHERITED_SUB_TEXT : SUB_TEXT);
    }

    const main = makeText(breakable(label.main));
    const length = [...label.main].length;
    const height = fit(main, length <= 2 ? 17 : length <= 5 ? 12 : 10, true, room, room - subHeight);
    show(cr, main, x + KEY_INSET, y + KEY_INSET + (room - subHeight - height) / 2, pressed ? WHITE : inherited ? INHERITED_TEXT : TEXT[kind]);
}

/** Long shortcuts, such as `Ctrl+Super Q`, may break after each `+`. */
function breakable(text: string): string {
    return text.replace(/\+(?=\S)/g, '+\u200b');
}

/** Wraps and centres a text in the room there is, making it smaller until it fits, or else cutting it. Returns its height. */
function fit(text: Pango.Layout, size: number, bold: boolean, width: number, height: number): number {
    text.set_alignment(Pango.Alignment.CENTER);
    text.set_wrap(Pango.WrapMode.WORD);
    for (let font = size; ; font--) {
        setFont(text, font, bold);
        text.set_width(width * Pango.SCALE);
        const [w, h] = text.get_pixel_size();
        if (w <= width && h <= height) {
            return h;
        }
        if (font <= SMALLEST_FONT) {
            text.set_wrap(Pango.WrapMode.WORD_CHAR);
            text.set_height(height * Pango.SCALE);
            text.set_ellipsize(Pango.EllipsizeMode.END);
            return text.get_pixel_size()[1];
        }
    }
}

function setFont(text: Pango.Layout, size: number, bold: boolean): void {
    const font = text.get_context().get_font_description()?.copy() ?? new Pango.FontDescription();
    font.set_absolute_size(size * Pango.SCALE);
    font.set_weight(bold ? Pango.Weight.BOLD : Pango.Weight.NORMAL);
    text.set_font_description(font);
}

function show(cr: Cairo.Context, text: Pango.Layout, x: number, y: number, color: Color): void {
    setColor(cr, color);
    cr.moveTo(x, y);
    PangoCairo.show_layout(cr, text);
}

function roundedRect(cr: Cairo.Context, x: number, y: number, width: number, height: number, radius: number): void {
    const right = Math.PI / 2;
    cr.newSubPath();
    cr.arc(x + width - radius, y + radius, radius, -right, 0);
    cr.arc(x + width - radius, y + height - radius, radius, 0, right);
    cr.arc(x + radius, y + height - radius, radius, right, 2 * right);
    cr.arc(x + radius, y + radius, radius, 2 * right, 3 * right);
    cr.closePath();
}

function fill(cr: Cairo.Context, color: Color, keepPath = false): void {
    setColor(cr, color);
    if (keepPath) {
        cr.fillPreserve();
    } else {
        cr.fill();
    }
}

function stroke(cr: Cairo.Context, color: Color, width: number): void {
    setColor(cr, color);
    cr.setLineWidth(width);
    cr.stroke();
}

function setColor(cr: Cairo.Context, [red, green, blue, alpha = 1]: Color): void {
    cr.setSourceRGBA(red / 255, green / 255, blue / 255, alpha);
}

/** Colours of Oryx are like `#ff0000`; anything else is not drawn. */
function parseColor(color: string): Color | null {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
    return match ? [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)] : null;
}
