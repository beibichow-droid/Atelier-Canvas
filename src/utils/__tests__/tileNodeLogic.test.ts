import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { collectCanvasTileScenes, resolveTileNodeDownload } from '../tileNodeCollect';
import {
    TILE_EXPORT_MAX_EDGE,
    inferTileNodeExportView,
    liftTileViewToOriginalPixels,
    scaleTileExportView,
    TILE_FALLBACK_SIZE,
    TILE_FS_BASE_EDGE,
    TILE_FS_MAX_SCALE,
    TILE_FS_MIN_EDGE,
    TILE_MIN_EDGE,
    tileOriginalGridSize,
    buildTilePersistState,
    clampTileSceneIndex,
    collectTileScenes,
    collectTileScenesFromUpstream,
    computeTileSize,
    nextTileWheelScale,
    tileCenterOrigin,
    tileCssBackgroundImage,
    tileRepeatStart,
    tileDockFileName,
    tileExportFileName,
    tileFullscreenFileName,
    tilePersistEquals,
    readTilePersistState,
} from '../tileNodeLogic';

function node(partial: Partial<CanvasNode> & Pick<CanvasNode, 'id' | 'type'>): CanvasNode {
    return {
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        ...partial,
    } as CanvasNode;
}

describe('tileNodeLogic', () => {
    it('normalizes the longest edge to 132 and keeps aspect', () => {
        expect(computeTileSize({ width: 1320, height: 660 })).toEqual({ width: 132, height: 66 });
        expect(computeTileSize({ width: 660, height: 1320 })).toEqual({ width: 66, height: 132 });
        expect(computeTileSize({ width: 512, height: 512 })).toEqual({ width: 132, height: 132 });
    });

    it('clamps ultra-wide tiles to the 56px floor', () => {
        expect(computeTileSize({ width: 3000, height: 1000 })).toEqual({
            width: 132,
            height: TILE_MIN_EDGE,
        });
    });

    it('uses fullscreen 260/96 when asked', () => {
        expect(computeTileSize({ width: 800, height: 200 }, TILE_FS_BASE_EDGE, TILE_FS_MIN_EDGE, TILE_FS_BASE_EDGE)).toEqual({
            width: 260,
            height: TILE_FS_MIN_EDGE,
        });
        expect(computeTileSize(null, TILE_FS_BASE_EDGE, TILE_FS_MIN_EDGE, TILE_FS_BASE_EDGE)).toEqual({
            width: TILE_FS_BASE_EDGE,
            height: TILE_FS_BASE_EDGE,
        });
    });

    it('falls back when size is missing', () => {
        expect(computeTileSize(null)).toEqual({
            width: TILE_FALLBACK_SIZE,
            height: TILE_FALLBACK_SIZE,
        });
        expect(computeTileSize({ width: 0, height: 10 })).toEqual({
            width: TILE_FALLBACK_SIZE,
            height: TILE_FALLBACK_SIZE,
        });
    });

    it('clamps the active tile index to the current list', () => {
        expect(clampTileSceneIndex(undefined, 0)).toBe(0);
        expect(clampTileSceneIndex(2, 1)).toBe(0);
        expect(clampTileSceneIndex(-1, 3)).toBe(0);
        expect(clampTileSceneIndex(1.9, 3)).toBe(1);
    });

    it('keeps same url with different labels (url::label dedupe)', () => {
        expect(collectTileScenes(['a', '', 'a', 'b'])).toEqual([
            { id: 'batch-batch-0', url: 'a', label: '贴图 1', thumbnailUrl: 'a', sourceNodeId: 'batch' },
            { id: 'batch-batch-1', url: 'a', label: '贴图 2', thumbnailUrl: 'a', sourceNodeId: 'batch' },
            { id: 'batch-batch-2', url: 'b', label: '贴图 3', thumbnailUrl: 'b', sourceNodeId: 'batch' },
        ]);
    });

    it('prefers tileScenes then images then imageUrl', () => {
        expect(collectTileScenesFromUpstream([
            {
                id: 'up',
                label: '上游',
                tileScenes: [{ id: 'kept', url: 'tile.png', label: '继承' }],
                images: ['batch.png'],
                imageUrl: 'single.png',
            },
            {
                id: 'batch',
                label: '批量',
                images: ['one.png', 'two.png'],
            },
            {
                id: 'single',
                label: '单图',
                imageUrl: 'solo.png',
                thumbnailUrl: 'solo-thumb.png',
            },
        ])).toEqual([
            { id: 'kept', url: 'tile.png', label: '继承', thumbnailUrl: 'tile.png', sourceNodeId: 'up' },
            { id: 'batch-batch-0', url: 'one.png', label: '批量 1', thumbnailUrl: 'one.png', sourceNodeId: 'batch' },
            { id: 'batch-batch-1', url: 'two.png', label: '批量 2', thumbnailUrl: 'two.png', sourceNodeId: 'batch' },
            { id: 'single-single', url: 'solo.png', label: '单图', thumbnailUrl: 'solo-thumb.png', sourceNodeId: 'single' },
        ]);
    });

    it('writes persist hub and dirty-checks with JSON equality', () => {
        const scenes = [{ id: 'a', url: 'a.png', label: 'A', thumbnailUrl: 'a.png', width: 10, height: 20 }];
        const next = buildTilePersistState(scenes, 0);
        expect(next).toEqual({
            tileScenes: scenes,
            tileSceneIndex: 0,
            imageUrl: 'a.png',
            thumbnailUrl: 'a.png',
            images: ['a.png'],
            generated: true,
        });
        expect(tilePersistEquals(next, readTilePersistState({
            tileScenes: next.tileScenes,
            tileSceneIndex: next.tileSceneIndex,
            imageUrl: next.imageUrl,
            thumbnailUrl: next.thumbnailUrl,
            images: next.images,
            generated: next.generated,
        }, next.imageUrl))).toBe(true);
        expect(tilePersistEquals(next, buildTilePersistState(scenes, 1))).toBe(true);
        expect(tilePersistEquals(next, buildTilePersistState([], 0))).toBe(false);
    });

    it('clamps wheel zoom between 0.35 and 4.5', () => {
        expect(nextTileWheelScale(1, 100)).toBeCloseTo(0.92);
        expect(nextTileWheelScale(1, -100)).toBeCloseTo(1.08);
        expect(nextTileWheelScale(0.36, 100)).toBe(0.35);
        expect(nextTileWheelScale(4.3, -100)).toBe(TILE_FS_MAX_SCALE);
    });

    it('escapes quotes in CSS background urls', () => {
        expect(tileCssBackgroundImage('https://x.test/a"b.png')).toBe(
            'url("https://x.test/a\\"b.png")',
        );
    });

    it('names dock download after the node and fullscreen as title-label', () => {
        expect(tileDockFileName('平铺')).toBe('平铺.png');
        expect(tileExportFileName('')).toBe('图片平铺.png');
        expect(tileFullscreenFileName('平铺', '砖纹')).toBe('平铺-砖纹.png');
        expect(tileFullscreenFileName('a/b', 'c:d')).toBe('a_b-c_d.png');
    });

    it('exports the current viewport and only scales when over the max edge', () => {
        expect(scaleTileExportView({
            width: 800,
            height: 450,
            tileW: 132,
            tileH: 74,
            origin: { x: 334, y: 188 },
        }, 2)).toEqual({
            width: 1600,
            height: 900,
            tileW: 264,
            tileH: 148,
            origin: { x: 668, y: 376 },
        });
        expect(scaleTileExportView({
            width: 4000,
            height: 3000,
            tileW: 200,
            tileH: 150,
            origin: { x: 0, y: 0 },
        }, 2, 1000).width).toBe(1000);
        expect(inferTileNodeExportView({
            width: 360,
            height: 280,
            settings: { tileScenes: [{ id: 'a', url: 'a.png', width: 1320, height: 660 }], tileSceneIndex: 0 },
        })).toEqual({
            width: 360,
            height: 280,
            tileW: 132,
            tileH: 66,
            origin: { x: 114, y: 107 },
        });
        expect(liftTileViewToOriginalPixels({
            width: 360,
            height: 280,
            tileW: 132,
            tileH: 66,
            origin: { x: 114, y: 107 },
        }, 1320, 660)).toEqual({
            width: 3600,
            height: 2800,
            tileW: 1320,
            tileH: 660,
            origin: { x: 1140, y: 1070 },
        });
    });

    it('stitches originals at native pixels and only scales when over the max edge', () => {
        expect(tileOriginalGridSize(1920, 1080)).toEqual({
            width: 5760,
            height: 3240,
            tileW: 1920,
            tileH: 1080,
        });
        expect(tileOriginalGridSize(512, 512, 3, 3, 1024)).toEqual({
            width: 1024,
            height: 1024,
            tileW: 341,
            tileH: 341,
        });
        expect(tileOriginalGridSize(4000, 3000).width).toBe(TILE_EXPORT_MAX_EDGE);
    });

    it('starts the repeat grid so a centered tile covers the canvas', () => {
        const { x, y } = tileCenterOrigin(1920, 1080, 480, 270);
        expect(x).toBe(720);
        expect(y).toBe(405);
        expect(tileRepeatStart(720, 480)).toBe(-240);
        expect(tileRepeatStart(0, 480)).toBe(0);
    });
});

describe('collectCanvasTileScenes', () => {
    const tile = node({ id: 'tile', type: 'image-tile', nodeName: '平铺' });

    it('merges labeled upstreams and inherits another tile', () => {
        const nodes: CanvasNode[] = [
            tile,
            node({ id: 'img', type: 'fal-rembg', nodeName: '砖纹', content: 'brick.png' }),
            node({
                id: 'up-tile',
                type: 'image-tile',
                nodeName: '上游平铺',
                settings: {
                    tileScenes: [
                        { id: 's1', url: 'a.png', label: 'A' },
                        { id: 's2', url: 'b.png', label: 'B' },
                    ],
                },
            }),
        ];
        const connections: Connection[] = [
            { id: 'c1', from: 'img', to: 'tile' },
            { id: 'c2', from: 'up-tile', to: 'tile' },
        ];
        const { scenes, incomingCount } = collectCanvasTileScenes('tile', nodes, connections);
        expect(incomingCount).toBe(2);
        expect(scenes.map((s) => s.label)).toEqual(['砖纹', 'A', 'B']);
        expect(scenes.map((s) => s.url)).toEqual(['brick.png', 'a.png', 'b.png']);
    });

    it('counts empty upstreams as waiting, skips text/video', () => {
        const nodes: CanvasNode[] = [
            tile,
            node({ id: 'empty', type: 'fal-rembg', nodeName: '空图' }),
            node({ id: 'txt', type: 'text-node', nodeName: '文案', content: 'hello' }),
        ];
        const connections: Connection[] = [
            { id: 'c1', from: 'empty', to: 'tile' },
            { id: 'c2', from: 'txt', to: 'tile' },
        ];
        const { scenes, incomingCount } = collectCanvasTileScenes('tile', nodes, connections);
        expect(incomingCount).toBe(2);
        expect(scenes).toEqual([]);
    });

    it('resolves download from the upstream node, not the preview url', () => {
        const source = node({
            id: 'src',
            type: 'fal-rembg',
            content: 'https://bucket.aliyuncs.com/thumbnails/small.webp',
            settings: { _ossRemoteUrl: 'https://bucket.aliyuncs.com/images/full.png', _localCacheAssetId: 'asset-1' },
        });
        const tileNode = node({
            id: 'tile',
            type: 'image-tile',
            content: 'https://bucket.aliyuncs.com/thumbnails/small.webp',
            settings: {
                tileScenes: [{ id: 's', url: 'https://bucket.aliyuncs.com/thumbnails/small.webp', label: '砖纹', sourceNodeId: 'src' }],
                tileSceneIndex: 0,
                imageUrl: 'https://bucket.aliyuncs.com/thumbnails/small.webp',
            },
        });
        const resolved = resolveTileNodeDownload(tileNode, [tileNode, source]);
        expect(resolved?.url).toContain('/images/full.png');
        expect(resolved?.assetIdHint).toBe('asset-1');
    });
});
