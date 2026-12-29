import { describe, expect, it } from 'vitest';
import {
    CANVAS_CONFIG,
    clampCanvasZoom,
    clampFitViewZoom,
    getDefaultCanvasView,
    getViewStateForProjectOpen,
    getPrecomputedInitialViewport,
    getFollowViewForNodes,
    resolveViewStateForProjectOpen,
} from '../../config/canvas';
import { getNodeDefaultSize } from '../nodeFactory';
import { calcInputImageNodeDisplaySize } from '../imageOptimizer';
import {
    applyCompactGenMediaFitToNodesList,
    calcCompactGenViewportDisplaySize,
    getCompactGenViewportResizePatch,
    hasCompactGenDisplayedMedia,
    parseCompactGenViewportRatio,
} from '../../components/nodes/genImageVideo/utils/compactPreviewUtils';
import { getCanvasLockedUiScale, getQiaodoumayiFloatOffsetPx } from '../../constants/genPromptComposerLayout';
import { shouldUseCanvasFloatScaleChrome, getCanvasZoomBandOpacity } from '../canvasZoomBandOpacity';
import type { CanvasNode } from '../../types';

describe('qiaodomayi canvas metrics', () => {
    it('uses the measured qiaodomayi zoom range and default view', () => {
        expect(CANVAS_CONFIG.MIN_ZOOM).toBe(0.15);
        expect(CANVAS_CONFIG.MAX_ZOOM).toBe(2);
        expect(CANVAS_CONFIG.FIT_VIEW_MIN_ZOOM).toBe(0.7);
        expect(CANVAS_CONFIG.FIT_VIEW_MAX_ZOOM).toBe(1.3);
        expect(CANVAS_CONFIG.INITIAL_VIEWPORT_NODE_THRESHOLD).toBe(50);
        expect(CANVAS_CONFIG.INITIAL_VIEWPORT_PAD_X).toBe(120);
        expect(CANVAS_CONFIG.INITIAL_VIEWPORT_PAD_Y).toBe(80);
        expect(CANVAS_CONFIG.TRANSLATE_EXTENT).toBeNull();
        expect(getDefaultCanvasView().zoom).toBe(0.82);
        expect(clampCanvasZoom(0.05)).toBe(0.15);
        expect(clampCanvasZoom(3)).toBe(2);
        expect(clampFitViewZoom(0.2)).toBe(0.7);
        expect(clampFitViewZoom(2)).toBe(1.3);
        expect(getCanvasLockedUiScale(0.15)).toBeCloseTo(1 / 0.15);
        expect(getQiaodoumayiFloatOffsetPx(1)).toBe(48);
        expect(getQiaodoumayiFloatOffsetPx(0.15)).toBe(60);
        expect(shouldUseCanvasFloatScaleChrome(0.15)).toBe(true);
        expect(shouldUseCanvasFloatScaleChrome(1)).toBe(false);
        expect(getCanvasZoomBandOpacity(0.15)).toBe(1);
    });

    it('restores saved project viewport crop, falls back to qiaodomayi fitView / 1x', () => {
        const nodes: CanvasNode[] = [
            { id: 'a', type: 'gen-image', x: 0, y: 0, width: 250, height: 250 },
        ];
        const viewport = { width: 1200, height: 800 };
        const saved = { x: 120, y: -40, zoom: 0.72 };
        expect(resolveViewStateForProjectOpen(saved, nodes, viewport)).toEqual(saved);
        const opened = getViewStateForProjectOpen(nodes, viewport);
        expect(opened.zoom).toBe(CANVAS_CONFIG.FIT_VIEW_MAX_ZOOM);
        expect(resolveViewStateForProjectOpen(null, nodes, viewport)).toEqual(opened);
        expect(resolveViewStateForProjectOpen({ x: 1, y: 2, zoom: 0 }, nodes, viewport)).toEqual(opened);
    });

    it('keeps agent follow cards in the visible canvas center without zooming in', () => {
        const cards: CanvasNode[] = [
            { id: 'a', type: 'gen-image', x: 0, y: 0, width: 360, height: 200 },
            { id: 'b', type: 'gen-image', x: 450, y: 0, width: 360, height: 200 },
            { id: 'c', type: 'gen-image', x: 900, y: 0, width: 360, height: 200 },
        ];
        const visible = { width: 900, height: 800 };
        const view = getFollowViewForNodes(cards, visible, 1);
        expect(view).toBeTruthy();
        expect(view!.zoom).toBeLessThanOrEqual(1);
        expect(view!.zoom).toBeGreaterThanOrEqual(CANVAS_CONFIG.FIT_VIEW_MIN_ZOOM);
        const cx = (0 + 1260) / 2;
        expect(view!.x).toBeCloseTo(visible.width / 2 - cx * view!.zoom);
        expect(view!.y).toBeCloseTo(visible.height / 2 - 100 * view!.zoom);
    });

    it('uses default zoom 0.82 with 120/80 padding when opening more than 50 unsaved nodes', () => {
        const nodes: CanvasNode[] = Array.from({ length: 51 }, (_, i) => ({
            id: `n${i}`,
            type: 'gen-image' as const,
            x: 400 + i * 10,
            y: 200,
            width: 250,
            height: 250,
        }));
        const viewport = { width: 1200, height: 800 };
        expect(getViewStateForProjectOpen(nodes, viewport)).toEqual({
            x: -400 * 0.82 + 120,
            y: -200 * 0.82 + 80,
            zoom: 0.82,
        });
        expect(getPrecomputedInitialViewport(nodes)).toEqual({ x: -208, y: -84, zoom: 0.82 });
    });

    it('uses the measured base node sizes', () => {
        expect(getNodeDefaultSize('gen-image')).toEqual({ w: 250, h: 250 });
        expect(getNodeDefaultSize('text-node')).toEqual({ w: 250, h: 250 });
        expect(getNodeDefaultSize('gen-video')).toEqual({ w: 444, h: 250 });
        expect(getNodeDefaultSize('gen-music')).toEqual({ w: 444, h: 250 });
    });

    it('keeps media aspect ratio with a 250px short edge', () => {
        expect(calcInputImageNodeDisplaySize(1, 1)).toEqual({ width: 250, height: 250 });
        expect(calcInputImageNodeDisplaySize(16, 9)).toEqual({ width: 444, height: 250 });
        expect(calcInputImageNodeDisplaySize(8, 3)).toEqual({ width: 667, height: 250 });
        expect(calcInputImageNodeDisplaySize(9, 16)).toEqual({ width: 250, height: 444 });
    });

    it('resizes a drawing viewport around its bottom-center anchor', () => {
        expect(parseCompactGenViewportRatio('16:9')).toEqual({ w: 16, h: 9 });
        expect(parseCompactGenViewportRatio('1536x1024')).toEqual({ w: 1536, h: 1024 });
        expect(parseCompactGenViewportRatio('Auto')).toBeNull();

        expect(
            getCompactGenViewportResizePatch(
                { x: 100, y: 200, width: 250, height: 250 },
                '16:9',
            ),
        ).toEqual({ x: 3, y: 200, width: 444, height: 250 });

        expect(
            getCompactGenViewportResizePatch(
                { x: 100, y: 200, width: 444, height: 250 },
                '9:16',
            ),
        ).toEqual({ x: 197, y: 6, width: 250, height: 444 });
    });

    it('soft-clamps extreme ratios to a slightly-longer-than-21:9 viewport', () => {
        expect(calcCompactGenViewportDisplaySize(4, 1)).toEqual({ width: 650, height: 250 });
        expect(calcCompactGenViewportDisplaySize(8, 1)).toEqual({ width: 650, height: 250 });
        expect(calcCompactGenViewportDisplaySize(1, 4)).toEqual({ width: 250, height: 650 });
        expect(calcCompactGenViewportDisplaySize(1, 8)).toEqual({ width: 250, height: 650 });
        expect(calcCompactGenViewportDisplaySize(21, 9)).toEqual({ width: 583, height: 250 });

        expect(
            getCompactGenViewportResizePatch(
                { x: 100, y: 200, width: 250, height: 250 },
                '1:8',
            ),
        ).toEqual({ x: 100, y: -200, width: 250, height: 650 });
    });

    it('fits returned media to its own aspect (smart border), not the empty-state ratio', () => {
        const node: CanvasNode = {
            id: 'drawing-1',
            type: 'gen-image',
            x: 100,
            y: 200,
            width: 250,
            height: 250,
            settings: { ratio: '16:9' },
        };
        const [fitted] = applyCompactGenMediaFitToNodesList(
            [node],
            node.id,
            1024,
            1024,
        );

        expect({ x: fitted.x, y: fitted.y, width: fitted.width, height: fitted.height }).toEqual({
            x: 100,
            y: 200,
            width: 250,
            height: 250,
        });
        expect(fitted.settings?.previewActualSize).toBe('1024×1024');
    });

    it('fits returned video media to its own aspect the same way as drawing nodes', () => {
        const node: CanvasNode = {
            id: 'video-1',
            type: 'gen-video',
            x: 100,
            y: 200,
            width: 444,
            height: 250,
            settings: { ratio: '9:16' },
        };
        const [fitted] = applyCompactGenMediaFitToNodesList(
            [node],
            node.id,
            1920,
            1080,
        );

        expect({ x: fitted.x, y: fitted.y, width: fitted.width, height: fitted.height }).toEqual({
            x: 100,
            y: 200,
            width: 444,
            height: 250,
        });
        expect(fitted.settings?.previewActualSize).toBe('1920×1080');
    });

    it('uses a new video poster aspect without treating it as the original resolution', () => {
        const node: CanvasNode = {
            id: 'video-poster', type: 'gen-video', x: 0, y: 0, width: 250, height: 250,
            settings: { previewActualSize: '1024×1024', previewSize: '1024×1024' },
        };
        const [fitted] = applyCompactGenMediaFitToNodesList([node], node.id, 512, 288);
        expect({ width: fitted.width, height: fitted.height }).toEqual(calcInputImageNodeDisplaySize(512, 288));
        expect(fitted.settings?.previewActualSize).toBeUndefined();
        expect(fitted.settings?.previewSize).toBe('512×288');
        const [actual] = applyCompactGenMediaFitToNodesList([fitted], node.id, 1920, 1080);
        expect(actual.settings?.previewActualSize).toBe('1920×1080');
        const [custom] = applyCompactGenMediaFitToNodesList([{ ...node, settings: { hasCustomSize: true } }], node.id, 512, 288);
        expect({ width: custom.width, height: custom.height }).toEqual({ width: 250, height: 250 });
    });

    it('tightens a 16:9 frame around 1344×768 so the selection stroke has no side gap', () => {
        const node: CanvasNode = {
            id: 'video-1344',
            type: 'gen-video',
            x: 100,
            y: 200,
            width: 444,
            height: 250,
            settings: { ratio: '16:9' },
        };
        const [fitted] = applyCompactGenMediaFitToNodesList(
            [node],
            node.id,
            1344,
            768,
        );
        const expected = calcInputImageNodeDisplaySize(1344, 768);

        expect(fitted.width).toBe(expected.width);
        expect(fitted.height).toBe(expected.height);
        expect(fitted.width).toBeLessThan(444);
    });

    it('keeps ultra-wide media aspect for smart border (no 2.6 soft-clamp on returned pixels)', () => {
        const node: CanvasNode = {
            id: 'wide-1',
            type: 'gen-image',
            x: 0,
            y: 0,
            width: 250,
            height: 250,
            settings: { ratio: '16:9' },
        };
        const [fitted] = applyCompactGenMediaFitToNodesList([node], node.id, 1152, 174);
        const expected = calcInputImageNodeDisplaySize(1152, 174);
        expect(fitted.width).toBe(expected.width);
        expect(fitted.height).toBe(expected.height);
        expect(fitted.width).toBeGreaterThan(650);
    });

    it('detects whether a compact gen node already shows media', () => {
        expect(
            hasCompactGenDisplayedMedia({
                type: 'gen-image',
                content: '',
                settings: { ratio: '21:9' },
            }),
        ).toBe(false);

        expect(
            hasCompactGenDisplayedMedia({
                type: 'gen-image',
                content: 'https://cdn.example/a.jpg',
                settings: { ratio: '21:9' },
            }),
        ).toBe(true);

        expect(
            hasCompactGenDisplayedMedia({
                type: 'gen-video',
                content: '',
                settings: {
                    mjImages: ['https://cdn.example/poster.jpg'],
                },
            }),
        ).toBe(true);
    });
});
