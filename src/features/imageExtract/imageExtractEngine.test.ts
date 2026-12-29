import { describe, expect, it } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import {
    appendLayerVersion,
    buildLayerEditPrompt,
    buildLayerUpscalePrompt,
    moveExtractLayerInVisualList,
    reorderExtractLayer,
    sanitizeTransparentPrompt,
    switchLayerVersion,
} from './imageExtractEngine';
import { resolveEditAspectRatio } from './imageExtractService';
import type { ExtractLayer } from './imageExtractTypes';

function makeLayer(id: string, name: string): ExtractLayer {
    return {
        id,
        name,
        kind: 'subject',
        x: 10,
        y: 20,
        width: 200,
        height: 200,
        naturalWidth: 200,
        naturalHeight: 200,
        scale: 1,
        opacity: 1,
        feather: 0,
        visible: true,
        locked: false,
        hasAlpha: true,
        url: `data:image/png;base64,${id}`,
        versions: [
            {
                id: `${id}-v1`,
                label: 'v1',
                url: `data:image/png;base64,${id}`,
                width: 200,
                height: 200,
                hasAlpha: true,
                createdAt: 1,
                note: '初始拆层',
            },
        ],
        activeVersionId: `${id}-v1`,
    };
}

describe('imageExtractEngine & service helpers', () => {
    it('strips conflicting background phrases and injects transparent alpha constraint', () => {
        expect(sanitizeTransparentPrompt('make hair silver on a white background 白色背景')).toBe('make hair silver');
        const prompt = buildLayerEditPrompt({
            userPrompt: 'change color to red on a black background',
            layerName: '头发',
            kind: 'subject',
            hasAlpha: true,
        });
        expect(prompt).toContain('change color to red');
        expect(prompt).not.toContain('on a black background');
        expect(prompt).toContain('completely transparent background (PNG alpha channel)');
    });

    it('builds upscale prompts differently for transparent vs opaque layers', () => {
        const alphaPrompt = buildLayerUpscalePrompt('角色头发', true);
        const bgPrompt = buildLayerUpscalePrompt('背景', false);
        expect(alphaPrompt).toContain('transparent background');
        expect(bgPrompt).not.toContain('transparent background');
    });

    it('appends and switches layer versions without losing older URLs', () => {
        const base = makeLayer('l1', '图层 1');
        const v2 = appendLayerVersion(base, {
            url: 'data:image/png;base64,l1-edited',
            width: 400,
            height: 400,
            hasAlpha: true,
            note: 'AI 改图',
        });
        expect(v2.versions).toHaveLength(2);
        expect(v2.versions[1].label).toBe('v2');
        expect(v2.url).toBe('data:image/png;base64,l1-edited');

        const restored = switchLayerVersion(v2, 'l1-v1');
        expect(restored.url).toBe('data:image/png;base64,l1');
        expect(restored.activeVersionId).toBe('l1-v1');
    });

    it('reorders layers front/forward/backward/back correctly', () => {
        const list = [makeLayer('a', '背景'), makeLayer('b', '中景'), makeLayer('c', '前景')];
        expect(reorderExtractLayer(list, 'a', 'front').map((l) => l.id)).toEqual(['b', 'c', 'a']);
        expect(reorderExtractLayer(list, 'c', 'back').map((l) => l.id)).toEqual(['c', 'a', 'b']);
        expect(reorderExtractLayer(list, 'a', 'forward').map((l) => l.id)).toEqual(['b', 'a', 'c']);
        expect(reorderExtractLayer(list, 'c', 'backward').map((l) => l.id)).toEqual(['a', 'c', 'b']);
    });

    it('moves layers via PS-style visual drag-and-drop above/below target', () => {
        // 内部数组从底到顶：[a(底), b(中), c(顶)]；视觉列表从上到下：[c, b, a]
        const list = [makeLayer('a', '背景'), makeLayer('b', '中景'), makeLayer('c', '前景')];
        // 把视觉最底部的 a 拖到视觉最顶部 c 的上方 -> 视觉变成 [a, c, b]，内部变成 [b, c, a]
        expect(moveExtractLayerInVisualList(list, 'a', 'c', 'above').map((l) => l.id)).toEqual(['b', 'c', 'a']);
        // 把视觉最顶部的 c 拖到视觉中间 b 的下方 -> 视觉变成 [b, c, a]，内部变成 [a, c, b]
        expect(moveExtractLayerInVisualList(list, 'c', 'b', 'below').map((l) => l.id)).toEqual(['a', 'c', 'b']);
    });

    it('maps Flow web image models to closest valid aspect ratio and keeps Auto for normal models', () => {
        const flowConfig = { id: 'flow-web:image-3', provider: 'Nano Banana 3', modelName: 'Nano Banana 3', type: 'Image', key: '', url: '' } as ApiConfig;
        const normalConfig = { id: 'nano-banana-fal', provider: 'Fal', modelName: 'nano-banana', type: 'Image', key: 'k', url: 'https://fal.run' } as ApiConfig;
        expect(resolveEditAspectRatio(1920, 1080, flowConfig)).toBe('16:9');
        expect(resolveEditAspectRatio(1000, 1000, flowConfig)).toBe('1:1');
        expect(resolveEditAspectRatio(900, 1600, flowConfig)).toBe('9:16');
        expect(resolveEditAspectRatio(1920, 1080, normalConfig)).toBe('Auto');
    });
});
