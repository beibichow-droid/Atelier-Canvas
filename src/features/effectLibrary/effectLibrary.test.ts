import { describe, expect, it } from 'vitest';
import {
    ELEMENT_LABELS, ELEMENTS, USAGE_LABELS, USAGES, browseEffects, countByElement, effectAssetUrl, effectCard, effectCatalog,
    locateEffect, longEdges, parseEffectDraft, pickEffect, readEffectCatalog, shiftHue, sizedTake,
} from './effectLibrary';

describe('effect sequence shelf', () => {
    it('loads 63 effects, 87 styles and 115 takes', () => {
        const styles = effectCatalog.effects.reduce((sum, effect) => sum + effect.styles.length, 0);
        const takes = effectCatalog.effects.reduce((sum, effect) => sum + effect.styles.reduce((inner, style) => inner + style.assets.length, 0), 0);
        expect(effectCatalog.schemaVersion).toBe(1);
        expect(effectCatalog.effects).toHaveLength(63);
        expect(styles).toBe(87);
        expect(takes).toBe(115);
    });

    it('keeps element and usage domains closed', () => {
        expect(countByElement(effectCatalog.effects)).toEqual({ fire: 16, water: 10, ice: 8, lightning: 12, neutral: 17 });
        expect(Object.keys(ELEMENT_LABELS)).toEqual([...ELEMENTS]);
        expect(Object.keys(USAGE_LABELS)).toEqual([...USAGES]);
        const used = new Set(effectCatalog.effects.flatMap(effect => effect.usages ?? []));
        for (const usage of used) expect(USAGES).toContain(usage);
    });

    it('browses by element, usage and keyword', () => {
        expect(browseEffects(effectCatalog, { element: 'fire' }).every(effect => effect.element === 'fire')).toBe(true);
        expect(browseEffects(effectCatalog, { usage: 'hit' }).every(effect => effect.usages?.includes('hit'))).toBe(true);
        expect(browseEffects(effectCatalog, { keyword: '火' }).some(effect => effect.title.includes('火'))).toBe(true);
        expect(browseEffects(effectCatalog, { keyword: '不存在的特效XYZ' })).toHaveLength(0);
    });

    it('sizes by the long edge and keeps wide sheets at 2:1', () => {
        const fireball = browseEffects(effectCatalog, { keyword: '火焰命中' })[0];
        expect(longEdges(fireball)).toEqual([64, 128, 256]);
        const exact = sizedTake(fireball, 0, 128);
        expect(exact?.exact).toBe(true);
        expect(Math.max(exact!.asset.width, exact!.asset.height)).toBe(128);
        expect(sizedTake(fireball, 0, 512)).toMatchObject({ exact: false, asset: { width: 256, height: 256 } });
        const wide = browseEffects(effectCatalog, { keyword: '火浪' })[0];
        expect(longEdges(wide)).toEqual([256]);
        expect(effectCard(wide).ratio).toBe(2);
    });

    it('ships gif, poster, sequence and godot for every effect', () => {
        for (const effect of effectCatalog.effects) {
            const asset = sizedTake(effect)?.asset;
            expect(asset?.gif.startsWith('effects/')).toBe(true);
            expect(asset?.poster && asset.sequence && asset.godot && asset.frames > 0 && asset.sequenceColumns).toBeTruthy();
        }
    });

    it('keeps cards compact and still exposes every style on the entry', () => {
        const effect = effectCatalog.effects.find(item => item.styles.length > 1)!;
        const card = effectCard(effect);
        expect(card).not.toHaveProperty('styles');
        expect(card.styleCount).toBe(effect.styles.length);
        expect(longEdges(effect).includes(64) || longEdges(effect).includes(128)).toBe(true);
    });

    it('rejects a bad shelf and an escaped asset path', () => {
        expect(() => readEffectCatalog({ schemaVersion: 2, effects: [] })).toThrow(/版本/);
        expect(() => readEffectCatalog({ schemaVersion: 1 })).toThrow(/条目/);
        expect(effectAssetUrl('effects/dc173c97e23e-sequence.png')).toBe('https://frameronin.com/effects/dc173c97e23e-sequence.png');
        expect(() => effectAssetUrl('effects/../secret.png')).toThrow(/路径/);
        expect(() => effectAssetUrl('https://frameronin.com/effects/a.png')).toThrow(/路径/);
    });

    it('picks a sized asset and restores it from a history recipe', () => {
        const picked = pickEffect({ keyword: '火焰命中', size: 128 });
        expect(picked?.exact).toBe(true);
        expect(picked?.asset.width).toBe(128);
        expect(locateEffect(picked!.effect.id, picked!.asset.id)?.styleIndex).toBe(0);
        expect(pickEffect({ keyword: '不存在的特效XYZ' })).toBeNull();
        expect(parseEffectDraft('{"size":999,"hue":400,"element":"lava"}')).toMatchObject({ size: 128, hue: 180, element: '' });
    });

    it('rotates hue on pixels and leaves zero unchanged', () => {
        const red = { data: new Uint8ClampedArray([255, 0, 0, 200]), width: 1, height: 1 };
        expect(Array.from(shiftHue(red, 0).data)).toEqual([255, 0, 0, 200]);
        const turned = shiftHue(red, 120).data;
        expect(turned[3]).toBe(200);
        expect([turned[0], turned[1], turned[2]]).not.toEqual([255, 0, 0]);
    });
});
