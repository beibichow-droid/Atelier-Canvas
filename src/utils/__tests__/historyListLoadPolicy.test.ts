import { describe, expect, it } from 'vitest';
import {
    acceptHistoryListDisplayUrl,
    demoteHistoryEphemeralBlobUrls,
    isEphemeralHistoryListDisplayUrl,
    isHistoryPromptPreview,
    isStableHistoryListDisplayUrl,
    matchFullPromptByPreviewPrefix,
    packHistoryForClosedPanelMemory,
    pickSafeLegacyHistoryListThumbnail,
    pickStableHistoryListDisplayUrl,
    preferFullHistoryPrompt,
    shouldResolveHistoryListOriginal,
    toHistoryPromptPreview,
} from '../historyListLoadPolicy';

describe('history list media load policy', () => {
    it('keeps the layer count and thumbnails from older split records when the panel closes', () => {
        const thumbnails = [0, 1, 2, 3].map(i => `https://cdn.example.com/canvas-materials/thumbnails/layer_${i}-list.webp`);
        const [packed] = packHistoryForClosedPanelMemory([{
            id: 'split', type: 'image', url: thumbnails[0], time: '12:00:00', status: 'completed',
            progress: 100, modelName: '图层分解 · Seedream 5.5', mjImages: thumbnails, _globalOssUrlOnly: true,
        }]);
        expect(packed.layerSplitCount).toBe(4);
        expect(packed.mjThumbnails).toEqual(thumbnails);
        expect(packed.mjImages).toEqual(thumbnails);
    });

    it('keeps the local split layer count without retaining large preview blobs', () => {
        const [packed] = packHistoryForClosedPanelMemory([{
            id: 'split-local', type: 'image', url: 'blob:background', time: '12:00:00', status: 'completed',
            progress: 100, modelName: '图层分解', mjImages: ['blob:background', 'blob:foreground'], _mjAssetIds: ['bg', 'fg'],
        }]);
        expect(packed.layerSplitCount).toBe(2);
        expect(packed._mjAssetIds).toEqual(['bg', 'fg']);
        expect(packed.mjImages).toBeUndefined();
    });
    it('keeps teaching ownership in the cold history index', () => {
        const item = { id: 'lesson', teaching: true, type: 'image' as const, url: '', time: '12:00:00', status: 'completed' as const, progress: 100, modelName: 'm' };
        expect(packHistoryForClosedPanelMemory([item])[0].teaching).toBe(true);
    });
    it('does not resolve image or video originals while rendering the list', () => {
        expect(shouldResolveHistoryListOriginal('image')).toBe(false);
        expect(shouldResolveHistoryListOriginal('video')).toBe(false);
        expect(shouldResolveHistoryListOriginal('audio')).toBe(true);
    });

    it('only accepts explicit thumbnail-shaped legacy URLs', () => {
        expect(
            pickSafeLegacyHistoryListThumbnail(
                'https://example.com/canvas-materials/thumbnails/task.webp'
            )
        ).toContain('/thumbnails/');
        expect(pickSafeLegacyHistoryListThumbnail('data:image/webp;base64,AAAA')).toContain(
            'data:image/webp'
        );
        expect(
            pickSafeLegacyHistoryListThumbnail('https://example.com/canvas-materials/images/8k.png')
        ).toBeUndefined();
        expect(pickSafeLegacyHistoryListThumbnail('blob:https://example.com/original')).toBeUndefined();
        expect(
            pickSafeLegacyHistoryListThumbnail(`data:image/png;base64,${'A'.repeat(512 * 1024)}`)
        ).toBeUndefined();
        expect(
            pickSafeLegacyHistoryListThumbnail(`data:image/png;base64,${'A'.repeat(100 * 1024)}`)
        ).toBeUndefined();
        expect(isEphemeralHistoryListDisplayUrl('data:application/json;base64,eyJ4IjoxfQ==')).toBe(true);
    });

    it('treats blob URLs as ephemeral list display sources', () => {
        expect(isEphemeralHistoryListDisplayUrl('blob:https://app/abc')).toBe(true);
        expect(isEphemeralHistoryListDisplayUrl('http://asset.localhost/thumbnails/preview_a.webp')).toBe(
            false
        );
        expect(isStableHistoryListDisplayUrl('blob:https://app/abc')).toBe(false);
        expect(
            isStableHistoryListDisplayUrl('http://asset.localhost/cache/thumbnails/preview_x.webp')
        ).toBe(true);
        expect(
            isStableHistoryListDisplayUrl(
                'https://bucket.aliyuncs.com/canvas-materials/thumbnails/a.webp'
            )
        ).toBe(true);
    });

    it('acceptHistoryListDisplayUrl rejects blob and prefers stable candidates', () => {
        expect(acceptHistoryListDisplayUrl('blob:https://app/abc')).toBeUndefined();
        // 用户桶 images/ 也是原图，历史列表必须等待 thumbnails/
        expect(
            acceptHistoryListDisplayUrl(
                'https://bucket.aliyuncs.com/canvas-materials/images/8k.png'
            )
        ).toBeUndefined();
        expect(
            acceptHistoryListDisplayUrl(
                'https://bucket.aliyuncs.com/canvas-materials/images/8k.png?x-oss-process=image/resize,l_512'
            )
        ).toContain('x-oss-process=image/resize');
        const posOriginal =
            'https://s3.piflow.xyz:9443/pos-bucket/canvas-materials/images/story.png?X-Amz-Signature=abc';
        expect(acceptHistoryListDisplayUrl(posOriginal)).toBe(posOriginal);
        expect(isStableHistoryListDisplayUrl(posOriginal)).toBe(true);
        expect(
            acceptHistoryListDisplayUrl(
                'https://s3.piflow.xyz:9443/pos-bucket/canvas-materials/videos/a.mp4?X-Amz-Signature=abc'
            )
        ).toBeUndefined();
        expect(
            isStableHistoryListDisplayUrl(
                'https://bucket.aliyuncs.com/canvas-materials/images/8k.png?imageView2/2/w/512'
            )
        ).toBe(true);
        expect(
            pickStableHistoryListDisplayUrl(
                'blob:https://app/abc',
                'http://asset.localhost/thumbnails/preview_1.webp'
            )
        ).toBe('http://asset.localhost/thumbnails/preview_1.webp');
    });

    it('demoteHistoryEphemeralBlobUrls strips blob fields but keeps generating items', () => {
        const items = [
            {
                id: 'a',
                type: 'image' as const,
                url: 'blob:https://app/x',
                thumbnailUrl: 'blob:https://app/t',
                _assetId: 'a',
                time: '12:00:00',
                status: 'completed' as const,
                progress: 100,
                modelName: 'm',
            },
            {
                id: 'b',
                type: 'image' as const,
                url: 'blob:https://app/y',
                time: '12:00:01',
                status: 'generating' as const,
                progress: 10,
                modelName: 'm',
            },
            {
                id: 'c',
                type: 'image' as const,
                url: 'http://asset.localhost/cache/thumbnails/preview_c.webp',
                time: '12:00:02',
                status: 'completed' as const,
                progress: 100,
                modelName: 'm',
            },
        ];
        const next = demoteHistoryEphemeralBlobUrls(items);
        expect(next[0].url).toBe('');
        expect(next[0].thumbnailUrl).toBeUndefined();
        expect(next[0]._assetId).toBe('a');
        expect(next[1].url).toBe('blob:https://app/y');
        expect(next[2].url).toContain('/thumbnails/');
    });

    it('demoteHistoryEphemeralBlobUrls strips oversized image data URLs and JSON data URLs', () => {
        const items = [
            {
                id: 'json',
                type: 'image' as const,
                url: 'data:application/json;base64,eyJ4IjoxfQ==',
                time: '12:00:00',
                status: 'completed' as const,
                progress: 100,
                modelName: 'm',
                _assetId: 'json',
            },
            {
                id: 'fat',
                type: 'image' as const,
                url: `data:image/png;base64,${'A'.repeat(100 * 1024)}`,
                time: '12:00:01',
                status: 'completed' as const,
                progress: 100,
                modelName: 'm',
                _assetId: 'fat',
            },
        ];
        const next = demoteHistoryEphemeralBlobUrls(items);
        expect(next[0].url).toBe('');
        expect(next[1].url).toBe('');
        expect(next[0]._assetId).toBe('json');
        expect(next[1]._assetId).toBe('fat');
    });

    it('packHistoryForClosedPanelMemory keeps generating and cold-packs completed', () => {
        const items = Array.from({ length: 5 }, (_, i) => ({
            id: `c${i}`,
            type: 'image' as const,
            url: `https://example.com/x${i}.png`,
            prompt: 'p'.repeat(300),
            time: '12:00:00',
            status: 'completed' as const,
            progress: 100,
            modelName: 'm',
            _assetId: `c${i}`,
        }));
        items.push({
            id: 'g1',
            type: 'image' as const,
            url: 'blob:https://app/g',
            prompt: 'gen',
            time: '12:00:01',
            status: 'generating' as const,
            progress: 10,
            modelName: 'm',
            _assetId: 'g1',
        });
        const packed = packHistoryForClosedPanelMemory(items, { maxCompleted: 3 });
        expect(packed.some((h) => h.id === 'g1' && h.status === 'generating')).toBe(true);
        expect(packed.filter((h) => h.status === 'completed')).toHaveLength(3);
        const cold = packed.find((h) => h.id === 'c0');
        expect(cold?.url).toBe('');
        expect((cold?.prompt || '').length).toBeLessThanOrEqual(161);
        expect(isHistoryPromptPreview(cold?.prompt)).toBe(true);
        expect(cold?._assetId).toBe('c0');

        const manyItems = Array.from({ length: 100 }, (_, i) => ({
            ...items[0],
            id: `many-${i}`,
        }));
        const packedDefault = packHistoryForClosedPanelMemory([...manyItems, items[5]]);
        expect(packedDefault.filter((h) => h.status === 'completed')).toHaveLength(80);
        expect(packedDefault.some((h) => h.id === 'g1' && h.status === 'generating')).toBe(true);
    });

    it('cold packing never replaces MJ OSS originals with list thumbnails', () => {
        const originals = Array.from(
            { length: 4 },
            (_, i) => `https://cdn.example.com/canvas-materials/images/task_${i}.png`,
        );
        const thumbnails = Array.from(
            { length: 4 },
            (_, i) =>
                `https://cdn.example.com/canvas-materials/thumbnails/task_${i}-list.webp`,
        );
        const [packed] = packHistoryForClosedPanelMemory([
            {
                id: 'mj-oss',
                type: 'image',
                url: thumbnails[0],
                thumbnailUrl: thumbnails[0],
                originalUrl: originals[0],
                mjOriginalUrl: originals[0],
                mjImages: originals,
                mjThumbnails: thumbnails,
                _ossRemoteUrl: originals[0],
                _globalOssUrlOnly: true,
                ossUploaded: true,
                time: '23:31:16',
                status: 'completed',
                progress: 100,
                modelName: 'Midjourney',
            },
        ]);

        expect(packed.mjImages).toEqual(originals);
        expect(packed.mjThumbnails).toEqual(thumbnails);
        expect(packed.originalUrl).toBe(originals[0]);
    });

    it('prompt preview helpers never let truncated text beat full prompt', () => {
        const full = 'x'.repeat(400);
        const preview = toHistoryPromptPreview(full);
        expect(isHistoryPromptPreview(preview)).toBe(true);
        expect(preferFullHistoryPrompt(preview, full)).toBe(full);
        expect(preferFullHistoryPrompt(full, preview)).toBe(full);
        expect(isHistoryPromptPreview('short…')).toBe(false);
        expect(matchFullPromptByPreviewPrefix(preview, [full, 'other'])).toBe(full);
        expect(matchFullPromptByPreviewPrefix(preview, [preview, 'nope'])).toBeUndefined();
    });

    it('matches node @1 prompts against history 图片1 cold previews', () => {
        const nodePrompt = [
            '创建一张艺术性的 16:9 场景身份板。',
            '[空间主体]: @1',
            '中性柔和的米白/暖灰美术画册版面作为承载多视角画面的画布。无水印、无 logo、无杂乱边框。',
            '设计方向:',
            '不要做标准的场景参考表或分镜表,创建一张电影般的「空间身份板」,',
            '感觉像高端动画工作室的场景美术研究与艺术设定集版面的结合。',
            '布局应不对称、优雅且视觉上令人难忘。',
            '使用大片留白、多样化的画幅比例和有意的不平衡。',
        ].join('\n');
        const historyExpanded = nodePrompt.replace(/@1/g, '图片1');
        const preview = toHistoryPromptPreview(historyExpanded);
        expect(isHistoryPromptPreview(preview)).toBe(true);
        const matched = matchFullPromptByPreviewPrefix(preview, [nodePrompt]);
        expect(matched).toBeTruthy();
        expect(matched!.includes('图片1')).toBe(true);
        expect(matched!.includes('@1')).toBe(false);
        expect(matched!.length).toBeGreaterThan(161);
    });

    it('packHistoryForClosedPanelMemory preserves absolute sort times', () => {
        const startTime = Date.UTC(2026, 6, 21, 2, 0, 0);
        const packed = packHistoryForClosedPanelMemory([
            {
                id: 'c0',
                type: 'image',
                url: 'https://example.com/x.png',
                prompt: 'p',
                time: '10:00:00',
                status: 'completed',
                progress: 100,
                modelName: 'm',
                startTime,
                _assetId: 'c0',
            },
        ]);
        expect(packed[0].startTime).toBe(startTime);
        expect(packed[0].timestamp).toBe(startTime);
    });

    it('keeps the last Jimeng query status when the history panel closes', () => {
        const jimengStatus = { message: '云端排队中', checkedAt: 12345 };
        const [packed] = packHistoryForClosedPanelMemory([{
            id: 'jimeng', type: 'image', url: '', time: '12:00:00', status: 'generating', progress: 5,
            modelName: '即梦', remoteTaskId: 'original', jimengStatus,
        }]);
        expect(packed.jimengStatus).toEqual(jimengStatus);
        expect(packed.remoteTaskId).toBe('original');
    });

    it('packHistoryForClosedPanelMemory keeps 3D poll fields', () => {
        const [packed] = packHistoryForClosedPanelMemory([
            {
                id: '3d-1',
                type: '3d',
                url: 'https://cdn.example.com/model.glb',
                prompt: 'a chair',
                time: '12:00:00',
                status: 'failed',
                progress: 0,
                modelName: 'Hunyuan 3D Pro - Fal',
                remoteTaskId: 'req-9',
                falModelPath: 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d',
                apiConfig: {
                    modelId: 'hunyuan-3d-pro-fal',
                    baseUrl: 'https://example.test',
                    apiKey: 'k',
                },
                sourceNodeId: 'node-3d',
            },
        ]);
        expect(packed.remoteTaskId).toBe('req-9');
        expect(packed.falModelPath).toBe('fal-ai/hunyuan-3d/v3.1/pro/text-to-3d');
        expect(packed.apiConfig?.modelId).toBe('hunyuan-3d-pro-fal');
        expect(packed.sourceNodeId).toBe('node-3d');
        expect(packed.type).toBe('3d');
        expect(packed.url).toBe('https://cdn.example.com/model.glb');
    });
});
