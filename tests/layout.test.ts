import { describe, expect, it } from 'vitest';
import { hasNavigatorField, layoutFromOryxJson, LayoutParseError } from '../src/core/layout/from-oryx.js';
import { readJsonFixture, realLayout } from './helpers.js';

describe('layoutFromOryxJson', () => {
    it('parses a revision cached by Keymapp', () => {
        const layout = realLayout();
        expect(layout).toMatchObject({ layoutId: 'aOa9o', revisionId: 'nlzDl9', title: 'Personal Settings' });
        expect(layout.layers.map(l => l.title)).toEqual(['Main', 'Nav', 'Sym', 'Brd+Sys', 'Sym+Num']);
        expect(layout.layers.every(l => l.keys.length === 52)).toBe(true);
    });

    it('parses the Oryx GraphQL response into the same layout', () => {
        const fromApi = layoutFromOryxJson(readJsonFixture('oryx-graphql-aOa9o-nlzDl9.json'));
        expect(fromApi).toEqual(realLayout());
    });

    it('normalises actions, modifiers and labels', () => {
        const [main, nav, sym] = realLayout().layers;
        expect(main!.keys[7]!.tap).toEqual({ code: 'KC_Q' });
        expect(main!.keys[24]).toEqual({ tap: { code: 'KC_SPACE' }, hold: { code: 'MO', layer: 1 } });
        expect(main!.keys[12]!.tap).toEqual({ code: 'OSM', modifier: 'MOD_RALT' });
        expect(nav!.keys[34]).toEqual({
            tap: { code: 'KC_TAB', modifiers: { ctrl: true, shift: true, alt: false, altGr: false, gui: false } },
            customLabel: 'Prev Tab',
        });
        expect(sym!.keys[32]!.tap).toEqual({ code: 'KC_LABK' });
        expect(sym!.keys[0]).toEqual({});
    });

    it('keeps layer colours and drops empty ones', () => {
        const [main, nav] = realLayout().layers;
        expect(main!.color).toBe('#ffffff');
        expect(nav!.color).toBeUndefined();
    });

    it('names a layer without a title after its position, not its place in the answer', () => {
        const keys = Array.from({ length: 52 }, () => ({}));
        const layers = [{ position: 1, keys }, { position: 0, title: 'Main', keys }];
        const layout = layoutFromOryxJson({ layout: { hashId: 'a', revision: { hashId: 'b', layers } } });
        expect(layout.layers.map(l => l.title)).toEqual(['Main', 'Layer 1']);
    });

    it('rejects layouts without layers or with the wrong number of keys', () => {
        expect(() => layoutFromOryxJson({})).toThrow(LayoutParseError);
        expect(() => layoutFromOryxJson({ layout: { hashId: 'a', revision: { hashId: 'b', layers: [] } } })).toThrow(
            LayoutParseError,
        );
        expect(() =>
            layoutFromOryxJson({ layout: { hashId: 'a', revision: { hashId: 'b', layers: [{ keys: [{}] }] } } }),
        ).toThrow(/52 keys/);
    });
});

describe('navigators', () => {
    const withNavigators = (navigators: unknown) => {
        const json = readJsonFixture('oryx-graphql-aOa9o-nlzDl9.json') as { data: { layout: { revision: Record<string, unknown> } } };
        json.data.layout.revision.navigators = navigators;
        return layoutFromOryxJson(json).navigators;
    };

    it('reads the trackpad of the real layout', () => {
        const layout = layoutFromOryxJson(readJsonFixture('oryx-graphql-aOa9o-m57ozV.json'));
        expect(layout.navigators).toEqual([{ side: 'right', kind: 'trackpad', automouseLayer: 6 }]);
        expect(layout.layers[6]!.title).toBe('Mouse');
    });

    it('reads a trackball on the left without an auto-mouse layer', () => {
        const layout = layoutFromOryxJson(readJsonFixture('oryx-navigator-left-trackball.json'));
        expect(layout.navigators).toEqual([{ side: 'left', kind: 'trackball' }]);
    });

    it('has none when the revision declares none or predates the field', () => {
        expect(realLayout().navigators).toEqual([]);
        expect(withNavigators(null)).toEqual([]);
    });

    it('tolerates shapes it does not recognise', () => {
        expect(withNavigators('trackpad')).toEqual([]);
        expect(withNavigators({ right: null, left: 'x' })).toEqual([]);
        expect(withNavigators({ right: { kind: 'joystick', automouseLayer: '6' } })).toEqual([{ side: 'right', kind: 'unknown' }]);
        expect(withNavigators({ right: { kind: 'trackpad', automouseLayer: -1 } })).toEqual([{ side: 'right', kind: 'trackpad' }]);
        expect(withNavigators({ right: {}, left: { kind: 'trackpad' } }).map(n => n.side)).toEqual(['left', 'right']);
    });
});

describe('hasNavigatorField', () => {
    it('tells revisions cached before the field apart from those without a Navigator', () => {
        expect(hasNavigatorField(readJsonFixture('oryx-graphql-aOa9o-m57ozV.json'))).toBe(true);
        expect(hasNavigatorField(readJsonFixture('oryx-navigator-left-trackball.json'))).toBe(true);
        expect(hasNavigatorField({ layout: { revision: { navigators: null } } })).toBe(true);
        expect(hasNavigatorField(readJsonFixture('oryx-graphql-aOa9o-nlzDl9.json'))).toBe(false);
        expect(hasNavigatorField(readJsonFixture('keymapp-revision-aOa9o-nlzDl9.json'))).toBe(false);
        expect(hasNavigatorField(null)).toBe(false);
    });
});
