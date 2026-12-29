import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiConfigManager } from '../../config';
import { LAYER_SPLIT_FAL_MODEL_ID } from '../../utils/layerSplit';
import type { CharacterPart, PartGroup } from './characterParts';
import {
    QWEN_LAYERED_DEFAULT_LAYERS,
    QWEN_LAYERED_FAL_PATH,
    QWEN_LAYERED_MAX_LAYERS,
    QWEN_LAYERED_MIN_LAYERS,
    buildPartListSplitPrompt,
    buildQwenLayeredPayload,
    clampQwenLayerCount,
    matchLayersToPlannedParts,
    resolveCharacterSplitAuth,
    type ExtractedLayerDraft,
} from './qwenLayeredFal';

describe('角色拆件 · 5.5 / Qwen 拆层引擎', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each(['qwen_fal', 'fal55'] as const)('uses the first enabled Fal config only when the preferred one is missing (%s)', channel => {
        const config = { id: 'other-fal', type: 'Image' as const, provider: 'test', modelName: 'test', key: '', url: 'https://example.test' };
        const preferred = vi.spyOn(apiConfigManager, 'getConfigById').mockReturnValue({ ...config, id: LAYER_SPLIT_FAL_MODEL_ID });
        const list = vi.spyOn(apiConfigManager, 'getConfigs').mockReturnValue([
            { ...config, id: 'disabled-fal', enabled: false }, { ...config, id: 'other' }, config,
        ]);
        expect(resolveCharacterSplitAuth(channel).modelId).toBe(LAYER_SPLIT_FAL_MODEL_ID);
        expect(list).not.toHaveBeenCalled();
        preferred.mockReturnValue(undefined);
        expect(resolveCharacterSplitAuth(channel).modelId).toBe(config.id);
        list.mockReturnValue([]);
        expect(resolveCharacterSplitAuth(channel).modelId).toBe(LAYER_SPLIT_FAL_MODEL_ID);
    });

    it('clamps num_layers to the supported range', () => {
        expect(clampQwenLayerCount(undefined)).toBe(QWEN_LAYERED_DEFAULT_LAYERS);
        expect(clampQwenLayerCount(1)).toBe(QWEN_LAYERED_MIN_LAYERS);
        expect(clampQwenLayerCount(99)).toBe(QWEN_LAYERED_MAX_LAYERS);
        expect(clampQwenLayerCount(6.4)).toBe(6);
    });

    it('builds standard fal-ai/qwen-image-layered payloads with optional prompt', () => {
        expect(QWEN_LAYERED_FAL_PATH).toBe('fal-ai/qwen-image-layered');
        const minimal = buildQwenLayeredPayload({ imageUrl: 'https://example.com/a.png', numLayers: 5 });
        expect(minimal).toEqual({
            image_url: 'https://example.com/a.png',
            num_layers: 5,
            num_inference_steps: 28,
            guidance_scale: 5.0,
            enable_safety_checker: true,
        });
        expect(minimal.prompt).toBeUndefined();

        const withPrompt = buildQwenLayeredPayload({
            imageUrl: 'data:image/png;base64,abc',
            numLayers: 8,
            prompt: '  拆分头发、身体和武器  ',
        });
        expect(withPrompt.prompt).toBe('拆分头发、身体和武器');
        expect(withPrompt.num_layers).toBe(8);
    });

    it('converts recognized parts and enabled groups into Seedream 5.5 bbox split prompt', () => {
        const parts: CharacterPart[] = [
            { id: 'body', name: '躯干', parent: null, pivot: [500, 500], polygon: [[300, 300], [700, 300], [700, 700], [300, 700]], detail: '' },
            { id: 'head', name: '头部', parent: 'body', pivot: [500, 280], polygon: [[350, 50], [650, 50], [650, 300], [350, 300]], detail: '' },
        ];
        const groups: PartGroup[] = [
            { id: 'body', name: '躯干', members: ['body'], enabled: true, visible: true },
            { id: 'head', name: '头部', members: ['head'], enabled: true, visible: true },
        ];
        const prompt = buildPartListSplitPrompt(parts, groups, '保持像素描边');
        expect(prompt).toContain('1. 躯干 <bbox>300 300 700 700</bbox>');
        expect(prompt).toContain('2. 头部 <bbox>350 50 650 300</bbox>');
        expect(prompt).toContain('保持像素描边');
    });

    it('aligns returned layers in-place and inherits Spine part names, pivots and parent hierarchy', () => {
        const parts: CharacterPart[] = [
            { id: 'body', name: '躯干', parent: null, pivot: [500, 500], polygon: [[300, 300], [700, 300], [700, 700], [300, 700]], detail: '主躯干' },
            { id: 'head', name: '头部', parent: 'body', pivot: [500, 280], polygon: [[350, 50], [650, 50], [650, 300], [350, 300]], detail: '头部' },
        ];
        const groups: PartGroup[] = [
            { id: 'body', name: '躯干', members: ['body'], enabled: true, visible: true },
            { id: 'head', name: '头部', members: ['head'], enabled: true, visible: true },
        ];
        const fakeDraft = (x: number, y: number, width: number, height: number): ExtractedLayerDraft => ({
            bounds: { x, y, width, height },
            canvas: {} as HTMLCanvasElement,
            rgba: new Uint8ClampedArray(width * height * 4),
            png: new Blob(['png'], { type: 'image/png' }),
        });
        // Intentionally pass layers in reverse order + one extra unmapped layer.
        const result = matchLayersToPlannedParts(
            [
                fakeDraft(340, 40, 320, 270), // matches head
                fakeDraft(10, 10, 80, 80),    // extra layer
                fakeDraft(290, 290, 420, 420), // matches body
            ],
            1000,
            1000,
            parts,
            groups,
        );
        expect(result.parts.map(p => p.id)).toEqual(['body', 'head', 'split_layer_1']);
        expect(result.parts[0]).toMatchObject({ name: '躯干', parent: null, pivot: [500, 500] });
        expect(result.parts[1]).toMatchObject({ name: '头部', parent: 'body', pivot: [500, 280] });
        expect(result.images[1].bounds).toEqual({ x: 340, y: 40, width: 320, height: 270 });
    });
});
