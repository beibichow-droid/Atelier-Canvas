import { describe, expect, it, vi } from 'vitest';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import type { CanvasNode, HistoryItem } from '../../types';
import {
    buildCompactGenNodeRegenerateClearPatch,
    buildCompactGenNodeLightboxPayload,
    buildCompactGenGalleryLightboxPayload,
    buildCompactGenResultEntryLightboxSource,
    buildCompactGenResultApplyNode,
    buildCompactGenResultRemovalPatch,
    buildCompactGenResultSelectionPatch,
    getCompactGenResultEntries,
    isExpandedCompactResultNode,
    isSafeMediaElementSrc,
    mergeCompactGenResultHistory,
    pickActiveCompactGenResultEntry,
    resolveCompactGenMainDisplayOriginalUrl,
    resolveCompactGenResultEntryLightboxUrl,
} from '../compactGenVersions';
import {
    shouldUseGenBatchOutputInputImageNodes,
    shouldUseMjSplitSideOutput,
} from '../genBatchOutputInputImages';
import {
    buildHistoryItemPatchFromGlobalOss,
    healHistoryMjImagesFromStoredThumbs,
    isOssPublicHttpUrl,
    registerPendingGlobalOssOriginalByDisplayUrl,
} from '../globalOssMaterial';

function compactNode(overrides: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'gen-1',
        type: 'gen-image',
        x: 0,
        y: 0,
        width: 420,
        height: 320,
        content: '',
        settings: { compactImageWidget: true },
        ...overrides,
    } as CanvasNode;
}

function generated(id: string, assetId: string) {
    return {
        id,
        thumbUrl: `asset://${assetId}/thumb`,
        fullUrl: `https://oss.example.com/${id}.png`,
        assetId,
        createdAt: 100,
    };
}

describe('compact result focus ownership', () => {
    const versions = ['a', 'b'].map(id => ({ id, mediaType: 'image', content: `https://example.com/${id}.png` }));
    it('requires a real expanded multi-result gallery, for both images and videos', () => {
        for (const type of ['gen-image', 'gen-video'] as const) {
            const node = compactNode({ type, settings: { compactResultsExpanded: true, generationVersions: versions } });
            expect(isExpandedCompactResultNode(node)).toBe(true);
            expect(isExpandedCompactResultNode({ ...node, settings: { ...node.settings, compactResultsExpanded: false } })).toBe(false);
            expect(isExpandedCompactResultNode({ ...node, settings: { ...node.settings, compactImageWidget: false } })).toBe(false);
            for (const generationVersions of [[], [versions[0]], [versions[0], versions[0]], [null, {}]]) {
                expect(isExpandedCompactResultNode({ ...node, settings: { ...node.settings, generationVersions } })).toBe(false);
            }
        }
        expect(isExpandedCompactResultNode(compactNode({ type: 'input-image', settings: { compactResultsExpanded: true, generationVersions: versions } }))).toBe(false);
    });
});

describe('compact generation result history', () => {
    it('keeps global OSS history URL-only when an old blob URL is passed in extra', () => {
        const original =
            'https://qiaodoumayijiang.online/canvas-materials/images/1784776269122-233w2dbn-36969-4-n4l5btmdo_0.jpg';
        const thumbnail =
            'https://qiaodoumayijiang.online/canvas-materials/thumbnails/1784776269122-preview.webp';
        const patch = buildHistoryItemPatchFromGlobalOss(
            {
                displayUrls: [thumbnail],
                remoteUrls: [original],
            },
            {
                type: 'image',
                url: 'blob:http://localhost:5173/02eb78ea-4b79-4e0c-8eb9-d04488e4ef28',
                originalUrl: 'blob:http://localhost:5173/stale-original',
            },
        );

        expect(patch.url).toBe(thumbnail);
        expect(patch.originalUrl).toBe(original);
        expect(patch._ossRemoteUrl).toBe(original);
        expect(patch._globalOssUrlOnly).toBe(true);
        expect(String(patch.url)).not.toMatch(/^blob:/);
    });

    it('keeps canvas-materials/images .jpg as OSS original (not mistaken for a list cover)', () => {
        const original =
            'https://qiaodoumayijiang.online/canvas-materials/images/mj-composite.jpg';
        const thumbnail =
            'https://qiaodoumayijiang.online/canvas-materials/thumbnails/mj-composite-list.jpg';
        expect(isOssPublicHttpUrl(original)).toBe(true);
        expect(isOssPublicHttpUrl(thumbnail)).toBe(true);
        const patch = buildHistoryItemPatchFromGlobalOss(
            { displayUrls: [thumbnail], remoteUrls: [original] },
            { type: 'image' },
        );
        expect(patch._ossRemoteUrl).toBe(original);
        expect(patch.originalUrl).toBe(original);
        expect(patch.url).toBe(thumbnail);
    });

    it('does not store a JPEG poster as the video remote', () => {
        const poster =
            'https://qiaodoumayijiang.online/canvas-materials/images/video-cover.jpg';
        const playback =
            'https://qiaodoumayijiang.online/canvas-materials/videos/clip.mp4';
        const rejected = buildHistoryItemPatchFromGlobalOss(
            { displayUrls: [poster], remoteUrls: [poster] },
            { type: 'video' },
        );
        expect(rejected._ossRemoteUrl).toBeUndefined();
        expect(rejected.originalUrl).toBeUndefined();

        const kept = buildHistoryItemPatchFromGlobalOss(
            { displayUrls: [poster], remoteUrls: [playback] },
            { type: 'video' },
        );
        expect(kept._ossRemoteUrl).toBe(playback);
        expect(kept.originalUrl).toBe(playback);
    });

    it('collapses duplicated MJ composite slots into a single OSS original', () => {
        const original =
            'https://my-bucket.oss-cn-guangzhou.aliyuncs.com/canvas-materials/images/mj-grid.jpg';
        const healed = healHistoryMjImagesFromStoredThumbs({
            id: 'mj-1',
            type: 'image',
            status: 'completed',
            url: 'https://my-bucket.oss-cn-guangzhou.aliyuncs.com/canvas-materials/thumbnails/mj-grid-list.webp',
            mjImages: [original, original, original, original],
            _globalOssUrlOnly: true,
            ossUploaded: true,
        } as HistoryItem);

        expect(healed.mjImages).toBeUndefined();
        expect(healed._ossRemoteUrl).toBe(original);
        expect(healed.originalUrl).toBe(original);
    });

    it('keeps every result from the first multi-image completion', () => {
        const current = compactNode();
        const completed = compactNode({
            content: 'asset://asset-b/thumb',
            settings: {
                compactImageWidget: true,
                generatedImages: [generated('a', 'asset-a'), generated('b', 'asset-b')],
            },
        });

        const merged = mergeCompactGenResultHistory(current, completed);
        const entries = getCompactGenResultEntries(merged);

        expect(entries.map((entry) => entry.assetId)).toEqual(['asset-a', 'asset-b']);
        expect(merged.settings?.activeGenerationVersionIndex).toBe(1);
    });

    it('does not keep safety-filter error text as a gallery / lightbox slot', () => {
        const unsafe =
            'The generated images appear to be unsafe. Try modifying the prompts or the seeds.';
        const node = compactNode({
            content: unsafe,
            errorMsg: unsafe,
            settings: {
                compactImageWidget: true,
                generatedImages: [{ id: 'fail', thumbUrl: unsafe, fullUrl: unsafe, createdAt: 1 }],
                generationVersions: [
                    {
                        id: 'bad',
                        content: unsafe,
                        originalUrl: unsafe,
                        thumbnailUrl: unsafe,
                        mediaType: 'image',
                        generatedImages: [{ thumbUrl: unsafe, fullUrl: unsafe }],
                    },
                ],
            },
        });

        expect(isSafeMediaElementSrc(unsafe)).toBe(false);
        expect(getCompactGenResultEntries(node)).toEqual([]);
    });

    it('keeps a valid previous result and drops an error-text sibling slot', () => {
        const goodThumb = 'https://oss.example.com/thumbnails/ok.webp';
        const goodFull = 'https://oss.example.com/images/ok.png';
        const unsafe = 'The generated images appear to be unsafe. Try modifying the prompts or the seeds.';
        const node = compactNode({
            content: goodThumb,
            errorMsg: unsafe,
            settings: {
                compactImageWidget: true,
                generationVersions: [
                    {
                        id: 'ok',
                        content: goodThumb,
                        originalUrl: goodFull,
                        thumbnailUrl: goodThumb,
                        mediaType: 'image',
                        generatedImages: [{ thumbUrl: goodThumb, fullUrl: goodFull }],
                    },
                    {
                        id: 'bad',
                        content: unsafe,
                        originalUrl: unsafe,
                        thumbnailUrl: unsafe,
                        mediaType: 'image',
                        generatedImages: [{ thumbUrl: unsafe, fullUrl: unsafe }],
                    },
                ],
            },
        });

        const entries = getCompactGenResultEntries(node);
        expect(entries).toHaveLength(1);
        expect(entries[0].id).toBe('ok');
        expect(isSafeMediaElementSrc(entries[0].thumbnailUrl)).toBe(true);
    });

    it('does not assign scalar current-main OSS URL to the first batch slot', () => {
        const originalA =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        const originalB =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/b.png';
        const thumbA =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
        const thumbB =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/b.webp';
        const completed = compactNode({
            // 批量完成以最后一张 B 为当前主图
            content: thumbB,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                _ossRemoteUrl: originalB,
                _ossThumbnailUrl: thumbB,
                generatedImages: [
                    {
                        id: 'a',
                        thumbUrl: thumbA,
                        fullUrl: originalA,
                        createdAt: 1,
                    },
                    {
                        id: 'b',
                        thumbUrl: thumbB,
                        fullUrl: originalB,
                        createdAt: 2,
                    },
                ],
            },
        });

        const merged = mergeCompactGenResultHistory(compactNode(), completed);
        const entries = getCompactGenResultEntries(merged);

        expect(entries).toHaveLength(2);
        expect(entries[0].thumbnailUrl).toBe(thumbA);
        expect(entries[0].ossThumbnailUrl).toBe(thumbA);
        expect(entries[0].ossRemoteUrl).toBe(originalA);
        expect(entries[0].originalUrl).toBe(originalA);
        expect(entries[1].thumbnailUrl).toBe(thumbB);
        expect(entries[1].ossThumbnailUrl).toBe(thumbB);
        expect(entries[1].ossRemoteUrl).toBe(originalB);
        expect(entries[1].originalUrl).toBe(originalB);
        expect(merged.settings?.activeGenerationVersionIndex).toBe(1);
    });

    it('keeps progressive batch slots after first image cleared preGenerateSnapshot', () => {
        // 模拟批量：开跑带 snapshot → 第 1 张完成清掉 snapshot → 第 2 张累加回写
        const running = compactNode({
            settings: {
                compactImageWidget: true,
                _preGenerateSnapshot: true,
                batchSize: 2,
            },
        });
        const afterFirst = mergeCompactGenResultHistory(
            running,
            compactNode({
                content: 'asset://asset-a/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('a', 'asset-a')],
                },
            }),
        );
        expect(getCompactGenResultEntries(afterFirst)).toHaveLength(1);
        expect((afterFirst.settings as Record<string, unknown>)._preGenerateSnapshot).toBeUndefined();

        const afterSecond = mergeCompactGenResultHistory(
            afterFirst,
            compactNode({
                content: 'asset://asset-b/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('a', 'asset-a'), generated('b', 'asset-b')],
                },
            }),
        );
        expect(getCompactGenResultEntries(afterSecond).map((entry) => entry.assetId)).toEqual([
            'asset-a',
            'asset-b',
        ]);
        expect(afterSecond.settings?.activeGenerationVersionIndex).toBe(1);
    });

    it('archives old results and appends a later generation', () => {
        const first = mergeCompactGenResultHistory(
            compactNode(),
            compactNode({
                content: 'asset://asset-a/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('a', 'asset-a'), generated('b', 'asset-b')],
                },
            }),
        );
        const clearPatch = buildCompactGenNodeRegenerateClearPatch(first);
        const running = compactNode({ ...first, ...clearPatch });
        const completed = compactNode({
            ...running,
            content: 'asset://asset-c/thumb',
            settings: {
                ...(running.settings || {}),
                generatedImages: [generated('c', 'asset-c')],
            },
        });

        const merged = mergeCompactGenResultHistory(running, completed);

        expect(getCompactGenResultEntries(merged).map((entry) => entry.assetId)).toEqual([
            'asset-a',
            'asset-b',
            'asset-c',
        ]);
        expect(merged.settings?.activeGenerationVersionIndex).toBe(2);
        expect((merged.settings as Record<string, unknown>)._preGenerateSnapshot).toBeUndefined();
    });

    it('switches local and OSS primary fields without dropping history', () => {
        const node = mergeCompactGenResultHistory(
            compactNode(),
            compactNode({
                content: 'asset://asset-a/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('a', 'asset-a'), generated('b', 'asset-b')],
                },
            }),
        );

        const patch = buildCompactGenResultSelectionPatch(node, 1);

        expect(patch?.content).toBe('asset://asset-b/thumb');
        expect(patch?._contentAssetId).toBe('asset-b');
        expect(patch?.thumbnailUrl).toBe('asset://asset-b/thumb');
        expect(patch?.settings?._ossRemoteUrl).toBe('https://oss.example.com/b.png');
        expect(patch?.settings?._contentAssetId).toBe('asset-b');
        expect(patch?.settings?._localCacheAssetId).toBe('asset-b');
        expect(patch?.settings?._canvasDisplayPreviewUrl).toBe('asset://asset-b/thumb');
        expect(patch?.settings?.activeGenerationVersionIndex).toBe(1);
        expect((patch?.settings?.generationVersions as unknown[]).length).toBe(2);
    });

    it('keeps the selected local-cache preview instead of the latest result', () => {
        const previewA = 'http://asset.localhost/D%3A%5Ccache%5Cthumbnails%5Ca.webp';
        const previewB = 'http://asset.localhost/D%3A%5Ccache%5Cthumbnails%5Cb.webp';
        const originalA = 'http://asset.localhost/D%3A%5Ccache%5Cimages%5Ca.png';
        const originalB = 'http://asset.localhost/D%3A%5Ccache%5Cimages%5Cb.png';
        const node = compactNode({
            content: previewB,
            thumbnailUrl: previewB,
            settings: {
                compactImageWidget: true,
                _localCacheAssetId: 'asset-b',
                _contentAssetId: 'asset-b',
                _canvasDisplayPreviewUrl: previewB,
                activeGenerationVersionIndex: 1,
                generatedImages: [
                    { id: 'b', thumbUrl: previewB, fullUrl: originalB, assetId: 'asset-b', createdAt: 2 },
                ],
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: previewA,
                        originalUrl: originalA,
                        thumbnailUrl: previewA,
                        assetId: 'asset-a',
                        previewAssetId: 'preview_a',
                        generatedImages: [
                            { id: 'a', thumbUrl: previewA, fullUrl: originalA, assetId: 'asset-a', createdAt: 1 },
                        ],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: previewB,
                        originalUrl: originalB,
                        thumbnailUrl: previewB,
                        assetId: 'asset-b',
                        previewAssetId: 'preview_b',
                        generatedImages: [
                            { id: 'b', thumbUrl: previewB, fullUrl: originalB, assetId: 'asset-b', createdAt: 2 },
                        ],
                    },
                ],
            },
        });

        const patch = buildCompactGenResultSelectionPatch(node, 0);
        const source = buildCompactGenResultEntryLightboxSource(
            node,
            getCompactGenResultEntries(node)[0],
        );

        expect(patch?.content).toBe(previewA);
        expect(patch?.thumbnailUrl).toBe(previewA);
        expect(patch?._contentAssetId).toBe('asset-a');
        expect(patch?.settings?._localCacheAssetId).toBe('asset-a');
        expect(patch?.settings?._canvasDisplayPreviewUrl).toBe(previewA);
        expect(patch?.settings?.activeGenerationVersionIndex).toBe(0);
        expect(patch?.content).not.toBe(previewB);
        expect(source.settings?._localCacheAssetId).toBe('asset-a');
        expect(source._contentAssetId).toBe('asset-a');
    });

    it('keeps local-cache multi-image slots distinct even if they share a preview URL', () => {
        const sharedPreview =
            'http://asset.localhost/D%3A%5Ccache%5Cthumbnails%5Cpreview_latest.webp';
        const previewA =
            'http://asset.localhost/D%3A%5Ccache%5Cthumbnails%5Cpreview_taskA.webp';
        const current = compactNode({
            content: sharedPreview,
            settings: {
                compactImageWidget: true,
                _preGenerateSnapshot: true,
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: previewA,
                        originalUrl: previewA,
                        thumbnailUrl: previewA,
                        assetId: 'task-a',
                        previewAssetId: 'preview_task-a',
                        generatedImages: [
                            { id: 'a', thumbUrl: previewA, assetId: 'task-a', createdAt: 1 },
                        ],
                    },
                ],
            },
        });
        const completed = compactNode({
            content: sharedPreview,
            settings: {
                compactImageWidget: true,
                generatedImages: [
                    { id: 'b0', thumbUrl: sharedPreview, assetId: 'task-b', createdAt: 2 },
                    { id: 'b1', thumbUrl: sharedPreview, assetId: 'task-b_1', createdAt: 2 },
                ],
                _mjAssetIds: ['task-b', 'task-b_1'],
            },
        });

        const merged = mergeCompactGenResultHistory(current, completed);
        expect(getCompactGenResultEntries(merged).map((entry) => entry.assetId)).toEqual([
            'task-a',
            'task-b',
            'task-b_1',
        ]);
    });

    it('does not let an empty local-cache backfill wipe an existing slot preview', () => {
        const previewA =
            'http://asset.localhost/D%3A%5Ccache%5Cthumbnails%5Ca.webp';
        const previewB =
            'http://asset.localhost/D%3A%5Ccache%5Cthumbnails%5Cb.webp';
        const current = compactNode({
            content: previewA,
            settings: {
                compactImageWidget: true,
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: previewA,
                        originalUrl: previewA,
                        thumbnailUrl: previewA,
                        assetId: 'task-a',
                        generatedImages: [
                            { id: 'a', thumbUrl: previewA, assetId: 'task-a', createdAt: 1 },
                        ],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: previewB,
                        originalUrl: previewB,
                        thumbnailUrl: previewB,
                        assetId: 'task-a_1',
                        generatedImages: [
                            { id: 'b', thumbUrl: previewB, assetId: 'task-a_1', createdAt: 2 },
                        ],
                    },
                ],
            },
        });
        const completed = compactNode({
            content: previewA,
            settings: {
                compactImageWidget: true,
                generatedImages: [
                    { id: 'a', thumbUrl: previewA, assetId: 'task-a', createdAt: 3 },
                    { id: 'b', thumbUrl: '', assetId: 'task-a_1', createdAt: 3 },
                ],
                _mjAssetIds: ['task-a', 'task-a_1'],
            },
        });

        const merged = mergeCompactGenResultHistory(current, completed);
        const entries = getCompactGenResultEntries(merged);
        expect(entries.map((entry) => entry.assetId)).toEqual(['task-a', 'task-a_1']);
        expect(entries[1]?.thumbnailUrl).toBe(previewB);
        expect(entries[1]?.content).toBe(previewB);
    });

    it('removes one gallery slot from the node without clearing history-side assets', () => {
        const node = mergeCompactGenResultHistory(
            compactNode(),
            compactNode({
                content: 'asset://asset-c/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [
                        generated('a', 'asset-a'),
                        generated('b', 'asset-b'),
                        generated('c', 'asset-c'),
                    ],
                },
            }),
        );
        expect(getCompactGenResultEntries(node).map((e) => e.assetId)).toEqual([
            'asset-a',
            'asset-b',
            'asset-c',
        ]);
        expect(node.settings?.activeGenerationVersionIndex).toBe(2);

        const patch = buildCompactGenResultRemovalPatch(node, 1);

        expect(patch).not.toBeNull();
        const versions = patch?.settings?.generationVersions as Array<{ assetId?: string }>;
        expect(versions.map((entry) => entry.assetId)).toEqual(['asset-a', 'asset-c']);
        // 删掉 index1 后，原 active=2 前移为 1，主图仍是 c
        expect(patch?.settings?.activeGenerationVersionIndex).toBe(1);
        expect(patch?._contentAssetId).toBe('asset-c');
        expect(patch?.content).toBe('asset://asset-c/thumb');
    });

    it('refocuses to the next slot when removing the active gallery image', () => {
        const node = mergeCompactGenResultHistory(
            compactNode(),
            compactNode({
                content: 'asset://asset-a/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('a', 'asset-a'), generated('b', 'asset-b')],
                    activeGenerationVersionIndex: 0,
                },
            }),
        );
        // 明确选中第一张
        const selected = buildCompactGenResultSelectionPatch(node, 0)!;
        const selectedNode = { ...node, ...selected, settings: selected.settings } as CanvasNode;

        const patch = buildCompactGenResultRemovalPatch(selectedNode, 0);
        expect(patch?.settings?.activeGenerationVersionIndex).toBe(0);
        expect(patch?._contentAssetId).toBe('asset-b');
        expect((patch?.settings?.generationVersions as unknown[]).length).toBe(1);
    });

    it('refuses to remove the last remaining gallery image', () => {
        const node = mergeCompactGenResultHistory(
            compactNode(),
            compactNode({
                content: 'asset://asset-a/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('a', 'asset-a')],
                },
            }),
        );
        expect(buildCompactGenResultRemovalPatch(node, 0)).toBeNull();
    });

    it('does not create side input-image nodes for non-MJ batch outputs', () => {
        expect(shouldUseGenBatchOutputInputImageNodes(compactNode())).toBe(false);
    });

    it('does not auto-create side input-image nodes for MJ (整图单张展示，手动裁切)', () => {
        expect(shouldUseMjSplitSideOutput(compactNode())).toBe(false);
        expect(
            shouldUseMjSplitSideOutput(
                compactNode({ type: 'gen-video', settings: { compactImageWidget: true } }),
            ),
        ).toBe(false);
    });

    it('opens all four gallery originals at the current result without changing the canvas selection', async () => {
        const originals = Array.from({ length: 4 }, (_, index) => `https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/gallery-${index}.png`);
        const thumbs = originals.map(url => url.replace('/images/', '/thumbnails/').replace('.png', '.webp'));
        const node = compactNode({
            content: thumbs[2],
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                activeGenerationVersionIndex: 2,
                generationVersions: originals.map((url, index) => ({
                    id: `result-${index}`, content: thumbs[index], thumbnailUrl: thumbs[index],
                    originalUrl: url, ossRemoteUrl: url, mediaType: 'image', generatedImages: [],
                })),
            },
        });
        const payload = await buildCompactGenGalleryLightboxPayload(node, 'mj-v6');
        expect(payload?.mjImages).toEqual(originals);
        expect(payload?.mjThumbnails).toEqual(thumbs);
        expect(payload?.selectedMjImageIndex).toBe(2);
        expect(payload?.url).toBe(originals[2]);
        expect(payload?.preferDisplayUrls).toBe(true);
        expect(node.settings?.activeGenerationVersionIndex).toBe(2);
    });

    it('keeps local gallery slots aligned and leaves a single image on its existing path', async () => {
        const urls = ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB'];
        const node = compactNode({
            content: urls[1],
            settings: {
                compactImageWidget: true,
                activeGenerationVersionIndex: 1,
                generationVersions: urls.map((url, index) => ({
                    id: `local-${index}`, content: url, thumbnailUrl: url,
                    originalUrl: url, mediaType: 'image', generatedImages: [],
                })),
            },
        });
        const payload = await buildCompactGenGalleryLightboxPayload(node);
        expect(payload?.mjImages).toEqual(urls);
        expect(payload?.selectedMjImageIndex).toBe(1);
        expect(payload?.preferDisplayUrls).toBe(false);
        expect(await buildCompactGenGalleryLightboxPayload(compactNode({ content: urls[0] }))).toBeNull();
    });

    it('opens the selected local result before any manifest reads, even when both results share a thumbnail', async () => {
        const thumbnail = 'data:image/png;base64,AAAA';
        const ids = ['cafe-a', 'cafe-b'];
        const savedOriginal = 'data:image/png;base64,BBBB';
        const read = vi.spyOn(localCacheManager, 'ensureRestored');
        try {
            const payload = await buildCompactGenGalleryLightboxPayload(compactNode({
                content: thumbnail, settings: { activeGenerationVersionIndex: 1, generationVersions: ids.map(assetId => ({
                    id: assetId, assetId, content: thumbnail, thumbnailUrl: thumbnail, originalUrl: `blob:original-${assetId}`, mediaType: 'image',
                    generatedImages: assetId === ids[0] ? [{ dataUrl: savedOriginal }] : [],
                })) },
            }));
            expect(read).not.toHaveBeenCalled();
            expect(payload).toMatchObject({ url: 'local-asset://cafe-b', _assetId: ids[1], _mjAssetIds: ids, selectedMjImageIndex: 1,
                mjImages: [savedOriginal, 'blob:original-cafe-b'], mjThumbnails: [thumbnail, thumbnail] });
        } finally { read.mockRestore(); }
    });

    it('opens the OSS original instead of the generated thumbnail', async () => {
        const original = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/original.png';
        const thumbnail = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/preview.webp';
        const payload = await buildCompactGenNodeLightboxPayload(
            compactNode({
                content: thumbnail,
                settings: {
                    compactImageWidget: true,
                    _globalOssUrlOnly: true,
                    _ossUrlOnlyMode: true,
                    _ossRemoteUrl: original,
                    _ossThumbnailUrl: thumbnail,
                    generatedImages: [
                        {
                            id: 'oss-a',
                            thumbUrl: thumbnail,
                            fullUrl: thumbnail,
                            createdAt: 100,
                        },
                    ],
                },
            }),
        );

        expect(payload.url).toBe(original);
        expect(payload.originalUrl).toBe(original);
    });

    it('ignores non-string persisted posters before selecting a valid fallback', () => {
        const video = 'https://cdn.example.com/movie.mp4';
        const poster = 'https://cdn.example.com/poster.webp';
        const node = compactNode({ type: 'gen-video', settings: {
            compactImageWidget: true,
            generationVersions: [{ id: 'invalid-poster', mediaType: 'video', content: video,
                originalUrl: video, videoPosterUrl: { toString: null },
                thumbnailUrl: ['https://cdn.example.com/wrong.webp'], ossThumbnailUrl: 42,
                generatedImages: [{ fullUrl: video, thumbUrl: poster }],
            }],
        } });
        const entries = getCompactGenResultEntries(node);
        expect(entries).toHaveLength(1);
        expect(entries[0].originalUrl).toBe(video);
        expect(entries[0].thumbnailUrl).toBe(poster);
        expect(entries[0].videoPosterUrl).toBe(poster);
        expect(entries[0].ossThumbnailUrl).toBe(poster);
    });

    it('does not treat the video playback URL as a stacked-card poster', () => {
        const videoUrl =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip-demo.mp4';
        const altVideoUrl =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip-alt.mp4';
        const poster =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/clip-demo.webp';
        const node = compactNode({
            type: 'gen-video',
            content: videoUrl,
            videoPosterUrl: poster,
            settings: {
                compactImageWidget: true,
                generationVersions: [
                    {
                        id: 'v1',
                        mediaType: 'video',
                        content: videoUrl,
                        originalUrl: videoUrl,
                        thumbnailUrl: videoUrl,
                        videoPosterUrl: poster,
                        generatedImages: [{ fullUrl: videoUrl, thumbUrl: videoUrl }],
                    },
                    {
                        id: 'v2',
                        mediaType: 'video',
                        content: altVideoUrl,
                        originalUrl: altVideoUrl,
                        thumbnailUrl: altVideoUrl,
                        generatedImages: [{ fullUrl: altVideoUrl, thumbUrl: altVideoUrl }],
                    },
                ],
            },
        });

        const entries = getCompactGenResultEntries(node);
        expect(entries).toHaveLength(2);
        expect(entries[0].videoPosterUrl).toBe(poster);
        expect(entries[0].thumbnailUrl).toBe(poster);
        expect(entries[0].content).toBe(videoUrl);
        expect(entries[1].videoPosterUrl).toBeUndefined();
        expect(entries[1].thumbnailUrl).toBe('');
        expect(entries[1].content).toBe(altVideoUrl);
        expect(entries[1].originalUrl).toBe(altVideoUrl);
    });

    it('opens OSS video playback URL instead of poster /images/ cover', async () => {
        const videoUrl =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/videos/clip-demo.mp4';
        const posterImage =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/clip-demo-cover.webp';
        const thumbnail =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/clip-demo-cover.webp';
        const payload = await buildCompactGenNodeLightboxPayload(
            compactNode({
                type: 'gen-video',
                content: posterImage,
                settings: {
                    compactImageWidget: true,
                    _globalOssUrlOnly: true,
                    _ossUrlOnlyMode: true,
                    _ossRemoteUrl: videoUrl,
                    _ossThumbnailUrl: thumbnail,
                    generatedImages: [
                        {
                            id: 'vid-a',
                            thumbUrl: thumbnail,
                            fullUrl: videoUrl,
                            createdAt: 100,
                        },
                    ],
                },
            }),
            {
                isVideoNode: true,
                displayFallbackUrl: posterImage,
            },
        );

        expect(payload.type).toBe('video');
        expect(payload.url).toBe(videoUrl);
        expect(payload.originalUrl).toBe(videoUrl);
        expect(payload._ossRemoteUrl).toBe(videoUrl);
        expect(String(payload.url)).toMatch(/\/videos\//i);
        expect(String(payload.url)).not.toMatch(/\/images\//i);
        expect(String(payload.url)).not.toMatch(/\/thumbnails\//i);
    });

    it('waits for the in-flight OSS original instead of opening the early thumbnail', async () => {
        const original =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/in-flight.png';
        const thumbnail =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/in-flight.webp';
        registerPendingGlobalOssOriginalByDisplayUrl(thumbnail, Promise.resolve(original));

        const payload = await buildCompactGenNodeLightboxPayload(
            compactNode({
                content: thumbnail,
                settings: {
                    compactImageWidget: true,
                    _globalOssUrlOnly: true,
                    _ossUrlOnlyMode: true,
                    _ossThumbnailUrl: thumbnail,
                    generatedImages: [
                        {
                            id: 'in-flight',
                            thumbUrl: thumbnail,
                            fullUrl: thumbnail,
                            createdAt: 100,
                        },
                    ],
                },
            }),
            { displayFallbackUrl: thumbnail },
        );

        expect(payload.url).toBe(original);
        expect(payload.originalUrl).toBe(original);
        expect(String(payload.url)).not.toMatch(/\/thumbnails\//i);
    });

    it('uses the live early thumbnail when stored OSS fields still point to the previous result', async () => {
        const previousOriginal =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/task-previous-123456.png';
        const previousThumbnail =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/task-previous-123456.webp';
        const nextOriginal =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/task-next-987654.png';
        const nextThumbnail =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/task-next-987654.webp';
        registerPendingGlobalOssOriginalByDisplayUrl(nextThumbnail, Promise.resolve(nextOriginal));

        const node = compactNode({
                content: previousThumbnail,
                settings: {
                    compactImageWidget: true,
                    _globalOssUrlOnly: true,
                    _ossUrlOnlyMode: true,
                    _ossRemoteUrl: previousOriginal,
                    _ossThumbnailUrl: previousThumbnail,
                    generatedImages: [
                        {
                            id: 'previous',
                            thumbUrl: previousThumbnail,
                            fullUrl: previousOriginal,
                            createdAt: 100,
                        },
                    ],
                },
            });
        expect(resolveCompactGenMainDisplayOriginalUrl(node, nextThumbnail).originalUrl).toBe('');

        const payload = await buildCompactGenNodeLightboxPayload(
            node,
            { displayFallbackUrl: nextThumbnail },
        );

        expect(payload.url).toBe(nextOriginal);
        expect(payload.originalUrl).toBe(nextOriginal);
    });

    it('opens lightbox original for the main display thumb, not a stale remote', async () => {
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/b.png';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/b.webp';
        // 节点主图已是 A，但 _ossRemoteUrl 仍残留为 B
        const node = compactNode({
            content: thumbA,
            thumbnailUrl: thumbA,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                _ossRemoteUrl: originalB,
                _ossThumbnailUrl: thumbA,
                activeGenerationVersionIndex: 0,
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbA,
                        originalUrl: originalA,
                        thumbnailUrl: thumbA,
                        ossRemoteUrl: originalA,
                        ossThumbnailUrl: thumbA,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumbB,
                        originalUrl: originalB,
                        thumbnailUrl: thumbB,
                        ossRemoteUrl: originalB,
                        ossThumbnailUrl: thumbB,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'b', thumbUrl: thumbB, fullUrl: originalB, createdAt: 2 }],
                    },
                ],
                generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
            },
        });

        const entry = pickActiveCompactGenResultEntry(node);
        expect(entry?.ossRemoteUrl).toBe(originalA);

        const source = buildCompactGenResultEntryLightboxSource(node, entry!);
        const payload = await buildCompactGenNodeLightboxPayload(source, {
            displayFallbackUrl: thumbA,
        });
        expect(payload.url).toBe(originalA);
        expect(payload.originalUrl).toBe(originalA);
        expect(String(payload.url)).not.toMatch(/\/thumbnails\//i);
    });

    it('resolves lightbox original from live main display url, not stale remote', () => {
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/b.png';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/b.webp';
        const node = compactNode({
            content: thumbA,
            thumbnailUrl: thumbA,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                _ossRemoteUrl: originalB,
                _ossThumbnailUrl: thumbB,
                activeGenerationVersionIndex: 1,
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbA,
                        originalUrl: originalA,
                        thumbnailUrl: thumbA,
                        ossRemoteUrl: originalA,
                        ossThumbnailUrl: thumbA,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumbB,
                        originalUrl: originalB,
                        thumbnailUrl: thumbB,
                        ossRemoteUrl: originalB,
                        ossThumbnailUrl: thumbB,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'b', thumbUrl: thumbB, fullUrl: originalB, createdAt: 2 }],
                    },
                ],
            },
        });

        const resolved = resolveCompactGenMainDisplayOriginalUrl(node, thumbA);
        expect(resolved.originalUrl).toBe(originalA);
        expect(resolved.entry?.ossRemoteUrl).toBe(originalA);
    });

    it('uses generated main thumbnail pairing when live display is a local blob', () => {
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/b.png';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/b.webp';
        const node = compactNode({
            // 预览 src 是 blob 壳时，回退节点主图缩略图字段；即使 activeIndex/_ossRemoteUrl 残留 B
            content: thumbA,
            thumbnailUrl: thumbA,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                _ossRemoteUrl: originalB,
                _ossThumbnailUrl: thumbA,
                activeGenerationVersionIndex: 1,
                generatedImages: [
                    { id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 },
                ],
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbA,
                        originalUrl: originalA,
                        thumbnailUrl: thumbA,
                        ossRemoteUrl: originalA,
                        ossThumbnailUrl: thumbA,
                        globalOssUrlOnly: true,
                        generatedImages: [
                            { id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 },
                        ],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumbB,
                        originalUrl: originalB,
                        thumbnailUrl: thumbB,
                        ossRemoteUrl: originalB,
                        ossThumbnailUrl: thumbB,
                        globalOssUrlOnly: true,
                        generatedImages: [
                            { id: 'b', thumbUrl: thumbB, fullUrl: originalB, createdAt: 2 },
                        ],
                    },
                ],
            },
        });

        const resolved = resolveCompactGenMainDisplayOriginalUrl(
            node,
            'blob:http://localhost:5173/current-preview',
        );
        expect(resolved.displayUrl).toBe(thumbA);
        expect(resolved.originalUrl).toBe(originalA);
        expect(resolved.entry?.ossRemoteUrl).toBe(originalA);
    });

    it('does not let stale settings remote win over live main thumb pairing', () => {
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/b.png';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/b.webp';
        const node = compactNode({
            content: thumbA,
            thumbnailUrl: thumbA,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                // 节点字段仍残留 B，但主图预览是 A
                _ossRemoteUrl: originalB,
                _ossThumbnailUrl: thumbA,
                activeGenerationVersionIndex: 1,
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbA,
                        originalUrl: originalA,
                        thumbnailUrl: thumbA,
                        ossRemoteUrl: originalA,
                        ossThumbnailUrl: thumbA,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumbB,
                        originalUrl: originalB,
                        thumbnailUrl: thumbB,
                        ossRemoteUrl: originalB,
                        ossThumbnailUrl: thumbB,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'b', thumbUrl: thumbB, fullUrl: originalB, createdAt: 2 }],
                    },
                ],
            },
        });

        const resolved = resolveCompactGenMainDisplayOriginalUrl(node, thumbA);
        expect(resolved.originalUrl).toBe(originalA);
        expect(resolved.originalUrl).not.toBe(originalB);
    });

    it('never opens OSS lightbox on thumbnails when entry has images/ remote', async () => {
        const original = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/hero.png';
        const thumbnail = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/hero.webp';
        const node = compactNode({
            content: thumbnail,
            thumbnailUrl: thumbnail,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                // 残留错误：settings 主链是缩略图，真正原图在条目上
                _ossRemoteUrl: thumbnail,
                _ossThumbnailUrl: thumbnail,
                generationVersions: [
                    {
                        id: 'v-hero',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbnail,
                        originalUrl: thumbnail,
                        thumbnailUrl: thumbnail,
                        ossRemoteUrl: original,
                        ossThumbnailUrl: thumbnail,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'hero', thumbUrl: thumbnail, fullUrl: thumbnail, createdAt: 1 }],
                    },
                ],
                activeGenerationVersionIndex: 0,
                generatedImages: [{ id: 'hero', thumbUrl: thumbnail, fullUrl: thumbnail, createdAt: 1 }],
            },
        });

        const entry = pickActiveCompactGenResultEntry(node);
        const source = buildCompactGenResultEntryLightboxSource(node, entry!);
        expect(source.settings?._ossRemoteUrl).toBe(original);
        expect(String((source.settings?.generatedImages as Array<{ fullUrl?: string }>)?.[0]?.fullUrl || '')).not.toMatch(
            /\/thumbnails\//i,
        );

        const payload = await buildCompactGenNodeLightboxPayload(source, {
            displayFallbackUrl: thumbnail,
        });
        expect(payload.url).toBe(original);
        expect(payload.originalUrl).toBe(original);
        expect(payload._ossRemoteUrl).toBe(original);
        expect(String(payload.url)).not.toMatch(/\/thumbnails\//i);
    });

    it('prefers OSS remote original over thumbnail fullUrl in gallery entries', async () => {
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/b.png';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/b.webp';
        const node = compactNode({
            content: thumbB,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                _ossRemoteUrl: originalB,
                _ossThumbnailUrl: thumbB,
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbA,
                        originalUrl: thumbA,
                        thumbnailUrl: thumbA,
                        ossRemoteUrl: originalA,
                        ossThumbnailUrl: thumbA,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: thumbA, createdAt: 1 }],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumbB,
                        originalUrl: thumbB,
                        thumbnailUrl: thumbB,
                        ossRemoteUrl: originalB,
                        ossThumbnailUrl: thumbB,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'b', thumbUrl: thumbB, fullUrl: thumbB, createdAt: 2 }],
                    },
                ],
                activeGenerationVersionIndex: 1,
            },
        });

        const entries = getCompactGenResultEntries(node);
        expect(entries).toHaveLength(2);
        expect(entries[0].ossRemoteUrl).toBe(originalA);
        expect(entries[0].originalUrl).toBe(originalA);
        expect(entries[1].ossRemoteUrl).toBe(originalB);
        expect(entries[1].originalUrl).toBe(originalB);

        const patchA = buildCompactGenResultSelectionPatch(node, 0);
        expect(patchA?.content).toBe(thumbA);
        expect(patchA?.thumbnailUrl).toBe(thumbA);
        expect(patchA?.settings?._ossThumbnailUrl).toBe(thumbA);
        expect(patchA?.settings?._ossRemoteUrl).toBe(originalA);
        expect(patchA?.settings?._canvasDisplayPreviewUrl).toBe(thumbA);
        expect(patchA?.settings?.activeGenerationVersionIndex).toBe(0);

        const focusUrl = await resolveCompactGenResultEntryLightboxUrl(node, entries[0]);
        expect(focusUrl).toBe(originalA);
    });

    it('getGenNodeOssOriginalUrl follows main thumb, not stale latest remote', async () => {
        const { getGenNodeOssOriginalUrl } = await import('../globalOssMaterial');
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/task-a_0.jpg';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/task-b_0.jpg';
        const originalC = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/task-c_0.jpg';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/task-a_0.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/task-b_0.webp';
        const thumbC = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/task-c_0.webp';
        const node = compactNode({
            content: thumbA,
            thumbnailUrl: thumbA,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                // 标量仍是第三次任务，主图已切回第一次
                _ossRemoteUrl: originalC,
                _ossThumbnailUrl: thumbA,
                activeGenerationVersionIndex: 0,
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbA,
                        originalUrl: originalA,
                        thumbnailUrl: thumbA,
                        ossRemoteUrl: originalA,
                        ossThumbnailUrl: thumbA,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumbB,
                        originalUrl: originalB,
                        thumbnailUrl: thumbB,
                        ossRemoteUrl: originalB,
                        ossThumbnailUrl: thumbB,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'b', thumbUrl: thumbB, fullUrl: originalB, createdAt: 2 }],
                    },
                    {
                        id: 'v-c',
                        createdAt: 3,
                        mediaType: 'image',
                        content: thumbC,
                        originalUrl: originalC,
                        thumbnailUrl: thumbC,
                        ossRemoteUrl: originalC,
                        ossThumbnailUrl: thumbC,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'c', thumbUrl: thumbC, fullUrl: originalC, createdAt: 3 }],
                    },
                ],
                generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
            },
        });

        expect(getGenNodeOssOriginalUrl(node)).toBe(originalA);
        expect(resolveCompactGenMainDisplayOriginalUrl(node, thumbA).originalUrl).toBe(originalA);
    });

    it('getGenNodeOssOriginalUrl(index) returns that slot, not the current main image', async () => {
        const { getGenNodeOssOriginalUrl } = await import('../globalOssMaterial');
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/slot-a.jpg';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/slot-b.jpg';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/slot-a.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/slot-b.webp';
        const node = compactNode({
            content: thumbA,
            thumbnailUrl: thumbA,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                _ossRemoteUrl: originalA,
                _ossThumbnailUrl: thumbA,
                generatedImages: [
                    { id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 },
                    { id: 'b', thumbUrl: thumbB, fullUrl: originalB, createdAt: 1 },
                ],
            },
        });

        expect(getGenNodeOssOriginalUrl(node)).toBe(originalA);
        expect(getGenNodeOssOriginalUrl(node, 0)).toBe(originalA);
        expect(getGenNodeOssOriginalUrl(node, 1)).toBe(originalB);
    });

    it('buildCompactGenNodeLightboxPayload pairs main thumb A even when scalar remote is latest B', async () => {
        const originalA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
        const originalB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/b.png';
        const thumbA = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
        const thumbB = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/b.webp';
        const node = compactNode({
            content: thumbA,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                _ossUrlOnlyMode: true,
                // 标量仍是最新一轮 B，主图预览已切回 A
                _ossRemoteUrl: originalB,
                _ossThumbnailUrl: thumbA,
                activeGenerationVersionIndex: 1,
                generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumbA,
                        originalUrl: originalA,
                        thumbnailUrl: thumbA,
                        ossRemoteUrl: originalA,
                        ossThumbnailUrl: thumbA,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'a', thumbUrl: thumbA, fullUrl: originalA, createdAt: 1 }],
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumbB,
                        originalUrl: originalB,
                        thumbnailUrl: thumbB,
                        ossRemoteUrl: originalB,
                        ossThumbnailUrl: thumbB,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: 'b', thumbUrl: thumbB, fullUrl: originalB, createdAt: 2 }],
                    },
                ],
            },
        });

        const payload = await buildCompactGenNodeLightboxPayload(node, {
            displayFallbackUrl: thumbA,
        });
        expect(payload.url).toBe(originalA);
        expect(payload.originalUrl).toBe(originalA);
        expect(payload._ossRemoteUrl).toBe(originalA);
        expect(payload.preferDisplayUrls).toBe(true);
        expect(String(payload.url)).not.toBe(originalB);
    });

    it('does not duplicate when the same result is rewritten from blob to OSS', () => {
        const original = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/task-x_0.jpg';
        const thumb = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/task-x_0.webp';
        const first = mergeCompactGenResultHistory(
            compactNode(),
            compactNode({
                content: 'blob:http://localhost/first',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [
                        {
                            id: 'x',
                            thumbUrl: 'blob:http://localhost/first',
                            fullUrl: 'blob:http://localhost/first-full',
                            createdAt: 1,
                        },
                    ],
                },
            }),
        );
        expect(getCompactGenResultEntries(first)).toHaveLength(1);

        // 无 _preGenerateSnapshot：模拟同一次任务的 OSS 二次回写
        const upgraded = mergeCompactGenResultHistory(
            first,
            compactNode({
                content: thumb,
                settings: {
                    compactImageWidget: true,
                    _globalOssUrlOnly: true,
                    _ossUrlOnlyMode: true,
                    _ossRemoteUrl: original,
                    _ossThumbnailUrl: thumb,
                    generatedImages: [
                        {
                            id: 'x',
                            thumbUrl: thumb,
                            fullUrl: original,
                            createdAt: 1,
                        },
                    ],
                    generationVersions: first.settings?.generationVersions,
                    activeGenerationVersionIndex: 0,
                },
            }),
        );

        const entries = getCompactGenResultEntries(upgraded);
        expect(entries).toHaveLength(1);
        expect(entries[0].ossRemoteUrl).toBe(original);
        expect(entries[0].ossThumbnailUrl).toBe(thumb);
    });

    it('dedupes identical OSS results that were appended twice', () => {
        const original = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/dup_0.jpg';
        const thumb = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/dup_0.webp';
        const node = compactNode({
            content: thumb,
            settings: {
                compactImageWidget: true,
                _globalOssUrlOnly: true,
                generationVersions: [
                    {
                        id: 'v1',
                        createdAt: 1,
                        mediaType: 'image',
                        content: thumb,
                        originalUrl: original,
                        thumbnailUrl: thumb,
                        ossRemoteUrl: original,
                        ossThumbnailUrl: thumb,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: '1', thumbUrl: thumb, fullUrl: original, createdAt: 1 }],
                    },
                    {
                        id: 'v2',
                        createdAt: 2,
                        mediaType: 'image',
                        content: thumb,
                        originalUrl: original,
                        thumbnailUrl: thumb,
                        ossRemoteUrl: original,
                        ossThumbnailUrl: thumb,
                        globalOssUrlOnly: true,
                        generatedImages: [{ id: '2', thumbUrl: thumb, fullUrl: original, createdAt: 2 }],
                    },
                ],
            },
        });

        // 再 merge 一次同图，应仍保持 1 条
        const merged = mergeCompactGenResultHistory(
            node,
            compactNode({
                content: thumb,
                settings: {
                    compactImageWidget: true,
                    _globalOssUrlOnly: true,
                    _ossRemoteUrl: original,
                    _ossThumbnailUrl: thumb,
                    generatedImages: [{ id: '3', thumbUrl: thumb, fullUrl: original, createdAt: 3 }],
                    generationVersions: node.settings?.generationVersions,
                },
            }),
        );
        expect(getCompactGenResultEntries(merged)).toHaveLength(1);
    });

    it('restores prompt and generation settings when switching a history result', () => {
        const node = compactNode({
            prompt: 'latest prompt',
            content: 'https://cdn.example.com/b-thumb.png',
            settings: {
                compactImageWidget: true,
                model: 'nano-banana',
                ratio: '16:9',
                resolution: '2K',
                generationVersions: [
                    {
                        id: 'v-a',
                        createdAt: 1,
                        mediaType: 'image',
                        content: 'https://cdn.example.com/a-thumb.png',
                        originalUrl: 'https://cdn.example.com/a.png',
                        thumbnailUrl: 'https://cdn.example.com/a-thumb.png',
                        generatedImages: [],
                        recipe: {
                            prompt: 'first prompt',
                            settings: { model: 'seedream-4', ratio: '1:1', resolution: '1K' },
                        },
                    },
                    {
                        id: 'v-b',
                        createdAt: 2,
                        mediaType: 'image',
                        content: 'https://cdn.example.com/b-thumb.png',
                        originalUrl: 'https://cdn.example.com/b.png',
                        thumbnailUrl: 'https://cdn.example.com/b-thumb.png',
                        generatedImages: [],
                        recipe: {
                            prompt: 'latest prompt',
                            settings: { model: 'nano-banana', ratio: '16:9', resolution: '2K' },
                        },
                    },
                ],
                activeGenerationVersionIndex: 1,
            },
        });

        const patch = buildCompactGenResultSelectionPatch(node, 0);
        expect(patch?.prompt).toBe('first prompt');
        expect(patch?.settings?.model).toBe('seedream-4');
        expect(patch?.settings?.ratio).toBe('1:1');
        expect(patch?.settings?.resolution).toBe('1K');
        expect(patch?.settings?.activeGenerationVersionIndex).toBe(0);
    });

    it('copies a history result onto a new input-image node', () => {
        const source = compactNode({
            x: 40,
            y: 80,
            width: 300,
            height: 220,
            prompt: 'current',
        });
        const entries = [
            {
                id: 'v-a',
                createdAt: 1,
                mediaType: 'image' as const,
                content: 'https://cdn.example.com/a-thumb.png',
                originalUrl: 'https://cdn.example.com/a.png',
                thumbnailUrl: 'https://cdn.example.com/a-thumb.png',
                generatedImages: [],
                recipe: { prompt: 'saved prompt', settings: { model: 'seedream-4' } },
            },
        ];
        const child = buildCompactGenResultApplyNode({
            source,
            entry: entries[0],
            id: 'input-new',
            existingNodes: [source],
        });
        expect(child.type).toBe('input-image');
        expect(child.id).toBe('input-new');
        expect(child.x).toBe(396);
        expect(child.y).toBe(80);
        expect(child.prompt).toBe('saved prompt');
        expect(child.content).toBe('https://cdn.example.com/a-thumb.png');
    });

    it('keeps each stacked result size instead of wrapping newcomers to the current node', () => {
        const first = mergeCompactGenResultHistory(
            compactNode(),
            compactNode({
                content: 'asset://asset-a/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('a', 'asset-a')],
                    previewActualSize: '1024×1024',
                    previewSize: '1024×1024',
                },
            }),
        );
        const running = compactNode({
            ...first,
            settings: {
                ...(first.settings || {}),
                _preGenerateSnapshot: true,
            },
        });
        const merged = mergeCompactGenResultHistory(
            running,
            compactNode({
                width: 444,
                height: 250,
                content: 'asset://asset-b/thumb',
                settings: {
                    compactImageWidget: true,
                    generatedImages: [generated('b', 'asset-b')],
                    previewActualSize: '1920×1080',
                    previewSize: '1920×1080',
                },
            }),
        );
        const entries = getCompactGenResultEntries(merged);
        expect(entries.map((entry) => entry.previewActualSize)).toEqual(['1024×1024', '1920×1080']);

        const selected = buildCompactGenResultSelectionPatch(merged, 0);
        expect(selected?.width).toBe(250);
        expect(selected?.height).toBe(250);

        const child = buildCompactGenResultApplyNode({
            source: { ...merged, width: 444, height: 250 },
            entry: entries[0],
            id: 'input-sized',
            existingNodes: [merged],
        });
        expect(child.width).toBe(250);
        expect(child.height).toBe(250);
    });
});
