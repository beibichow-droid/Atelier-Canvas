import { describe, expect, it } from 'vitest';
import { buildSmartEditProtocolPrompt, hasReservedProtocolTag, quantizeNorm, splitPromptByProtocolTags } from '../protocol';
import type { SmartEditMarker } from '../types';
import { ANNOTATION_EDIT_PROMPT_TEXT } from '../../../config/prompts';

function marker(partial: Partial<SmartEditMarker> & Pick<SmartEditMarker, 'mode' | 'x' | 'y'>): SmartEditMarker {
    return {
        id: partial.id || 'm1',
        type: 'marker',
        markerIndex: partial.markerIndex ?? 1,
        width: partial.width ?? 0,
        height: partial.height ?? 0,
        ...partial,
    };
}

describe('smart edit protocol', () => {
    it('fills a blank prompt from visible annotations and keeps marker coordinates', () => {
        const prompt = buildSmartEditProtocolPrompt({
            segments: [{ type: 'marker', markerId: 'm1' }, { type: 'text', text: '  ' }],
            sourceWidth: 1000,
            sourceHeight: 1000,
            elements: [marker({ mode: 'point', x: 310, y: 200 }),
                { id: 't1', type: 'text', x: 100, y: 100, text: '把帽子改成蓝色', color: '#e51739', fontSize: 35 }],
        });
        expect(prompt).toContain(ANNOTATION_EDIT_PROMPT_TEXT);
        expect(prompt).toContain('把帽子改成蓝色');
        expect(prompt).toContain('<point>310 200</point>');
    });

    it('allows drawing-only instructions but keeps an untouched image empty', () => {
        const params = { segments: [{ type: 'text' as const, text: '' }], sourceWidth: 1000, sourceHeight: 1000 };
        expect(buildSmartEditProtocolPrompt({ ...params, elements: [{ id: 'a1', type: 'arrow',
            start: { x: 10, y: 20 }, end: { x: 100, y: 100 }, color: '#e51739', width: 6 }] })).toBe(ANNOTATION_EDIT_PROMPT_TEXT);
        expect(buildSmartEditProtocolPrompt({ ...params, elements: [] })).toBe('');
    });

    it('quantizes normalized coordinates to 0..999', () => {
        expect(quantizeNorm(0.31)).toBe(310);
        expect(quantizeNorm(0)).toBe(0);
        expect(quantizeNorm(1)).toBe(999);
    });

    it('interleaves user text and marker tokens like Jimeng', () => {
        const prompt = buildSmartEditProtocolPrompt({
            segments: [
                { type: 'text', text: '把' },
                { type: 'marker', markerId: 'b' },
                { type: 'text', text: '的衣服换成蓝色' },
            ],
            sourceWidth: 1000,
            sourceHeight: 1000,
            elements: [
                marker({ id: 'a', mode: 'point', markerIndex: 1, x: 420, y: 180 }),
                marker({ id: 'b', mode: 'bbox', markerIndex: 2, x: 310, y: 200, width: 140, height: 190 }),
            ],
        });
        expect(prompt).toBe('把<bbox>310 200 450 390</bbox>的衣服换成蓝色');
    });

    it('keeps protocol tags linked with surrounding text', () => {
        expect(splitPromptByProtocolTags('<point>218 451</point>去掉这个人物')).toEqual([
            { type: 'protocol', raw: '<point>218 451</point>', kind: 'point', values: '218 451' },
            { type: 'text', text: '去掉这个人物' },
        ]);
    });

    it('rejects reserved protocol tags in user text', () => {
        expect(hasReservedProtocolTag('把<point>1 2</point>换掉')).toBe(true);
        expect(() =>
            buildSmartEditProtocolPrompt({
                segments: [{ type: 'text', text: '把<bbox>0 0 1 1</bbox>改掉' }],
                sourceWidth: 100,
                sourceHeight: 100,
                elements: [],
            }),
        ).toThrow(/point|bbox/);
    });
});
