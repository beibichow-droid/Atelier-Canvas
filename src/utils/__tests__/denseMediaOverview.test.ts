import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
    DENSE_MEDIA_COLOR_PROXY_EXIT_ZOOM,
    DENSE_MEDIA_COLOR_PROXY_MAX_ZOOM,
    DENSE_MEDIA_COLOR_PROXY_VISIBLE_THRESHOLD,
    DENSE_MEDIA_LOD_EDGE,
    DENSE_MEDIA_OVERVIEW_EXIT_ZOOM,
    DENSE_MEDIA_MICRO_THUMB_EDGE,
    DENSE_MEDIA_MICRO_THUMB_MID_EDGE,
    getDenseMediaMicroThumbEdge,
    getDenseMediaVisibleNodeCount,
    getTableBatchFanSnapshot,
    isDenseMediaOverviewActive,
    setDenseMediaVisibleNodeCount,
    shouldUseDenseMediaColorProxy,
    shouldUseDenseMediaMicroThumb,
    shouldUseDenseOverviewNodeStub,
    isFullDetailReadableNodeType,
    zoomLodActive,
} from '../denseMediaOverview';

describe('denseMediaOverview', () => {
    beforeEach(() => {
        setDenseMediaVisibleNodeCount(0);
    });

    afterEach(() => {
        setDenseMediaVisibleNodeCount(0);
    });

    it('activates the same overview shell at zoom ≤ 0.4 regardless of visible count', () => {
        setDenseMediaVisibleNodeCount(10);
        expect(isDenseMediaOverviewActive(0.22)).toBe(true);
        expect(isDenseMediaOverviewActive(0.4)).toBe(true);
        expect(isDenseMediaOverviewActive(0.41)).toBe(false);
        expect(shouldUseDenseMediaColorProxy(0.22)).toBe(true);
    });

    it('does not switch overview shape when visible count crosses old thresholds', () => {
        setDenseMediaVisibleNodeCount(140);
        expect(isDenseMediaOverviewActive(0.4)).toBe(true);
        expect(isDenseMediaOverviewActive(0.84)).toBe(false);
        expect(isDenseMediaOverviewActive(0.85)).toBe(false);
        expect(shouldUseDenseMediaColorProxy(0.4)).toBe(true);
        setDenseMediaVisibleNodeCount(1);
        expect(isDenseMediaOverviewActive(0.4)).toBe(true);
        expect(isDenseMediaOverviewActive(0.84)).toBe(false);
    });

    it('keeps micro thumbnails based on zoom only', () => {
        setDenseMediaVisibleNodeCount(96);
        expect(isDenseMediaOverviewActive(0.35)).toBe(true);
        expect(shouldUseDenseMediaMicroThumb(0.35)).toBe(true);
        setDenseMediaVisibleNodeCount(64);
        expect(isDenseMediaOverviewActive(0.35)).toBe(true);
        expect(shouldUseDenseMediaMicroThumb(0.35)).toBe(true);
        setDenseMediaVisibleNodeCount(50);
        expect(isDenseMediaOverviewActive(0.35)).toBe(true);
    });

    it('keeps the full wrapper above overview zoom while retaining thumbnail LOD', () => {
        setDenseMediaVisibleNodeCount(20);
        expect(isDenseMediaOverviewActive(0.5)).toBe(false);
        expect(shouldUseDenseMediaColorProxy(0.5)).toBe(true);
    });

    it('uses the micro-thumb band uniformly at mid zoom', () => {
        setDenseMediaVisibleNodeCount(DENSE_MEDIA_COLOR_PROXY_VISIBLE_THRESHOLD);
        expect(isDenseMediaOverviewActive(0.6)).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.6,
                { isGenerating: false },
                { visibleCount: DENSE_MEDIA_COLOR_PROXY_VISIBLE_THRESHOLD },
            ),
        ).toBe(false);
        // 密屏代理开：走微缩略图而非大图
        expect(shouldUseDenseMediaColorProxy(0.6)).toBe(true);
        expect(shouldUseDenseMediaMicroThumb(0.6)).toBe(true);
        expect(shouldUseDenseMediaColorProxy(DENSE_MEDIA_COLOR_PROXY_MAX_ZOOM)).toBe(true);
        expect(shouldUseDenseMediaColorProxy(0.76)).toBe(false);
        expect(shouldUseDenseMediaMicroThumb(0.2)).toBe(true);
        // 数量变化不再切换显示形态
        setDenseMediaVisibleNodeCount(40);
        expect(shouldUseDenseMediaColorProxy(0.6)).toBe(true);
        expect(shouldUseDenseMediaMicroThumb(0.6)).toBe(true);
    });

    it('tracks visible count hint', () => {
        setDenseMediaVisibleNodeCount(88);
        expect(getDenseMediaVisibleNodeCount()).toBe(88);
        expect(DENSE_MEDIA_LOD_EDGE).toBe(128);
    });

    it('uses lightweight preview shells in dense overview except full-readable nodes/tools', () => {
        setDenseMediaVisibleNodeCount(140);
        expect(
            shouldUseDenseOverviewNodeStub(0.15, { isGenerating: false }, { visibleCount: 140 }),
        ).toBe(true);
        expect(
            shouldUseDenseOverviewNodeStub(0.15, { isGenerating: true }, { visibleCount: 140 }),
        ).toBe(true);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.15,
                { isGenerating: false },
                { visibleCount: 140, historyGenerating: true, visualGenerating: true },
            ),
        ).toBe(true);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.15,
                { settings: { editImageToolActive: true } },
                { visibleCount: 140 },
            ),
        ).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(0.5, { isGenerating: false }, { visibleCount: 20 }),
        ).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.15,
                { type: 'custom-agent', isGenerating: false },
                { visibleCount: 140 },
            ),
        ).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.15,
                { type: 'custom-agent', isGenerating: false },
                { visibleCount: 140, isSelected: true },
            ),
        ).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.15,
                { type: 'custom-agent', isGenerating: true },
                { visibleCount: 140 },
            ),
        ).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.15,
                { type: 'text-node', isGenerating: false },
                { visibleCount: 140 },
            ),
        ).toBe(false);
        expect(isFullDetailReadableNodeType('text-node')).toBe(true);
        expect(isFullDetailReadableNodeType('custom-agent')).toBe(true);
        expect(isFullDetailReadableNodeType('gen-image')).toBe(false);
    });

    it('keeps the table editor mounted in full at far zoom instead of a gray block', () => {
        expect(isFullDetailReadableNodeType('table-editor-node')).toBe(true);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.15,
                { type: 'table-editor-node' },
                { overviewActive: true },
            ),
        ).toBe(false);
    });

    it('exposes the table fan-out snapshot only for image batch nodes', () => {
        expect(
            getTableBatchFanSnapshot({ type: 'gen-image', settings: { _tableBatchSnap: 'ddbi' } }),
        ).toBe('ddbi');
        expect(getTableBatchFanSnapshot({ type: 'gen-image', settings: {} })).toBe('');
        expect(
            getTableBatchFanSnapshot({ type: 'input-image', settings: { _tableBatchSnap: 'dd' } }),
        ).toBe('');
    });

    it('uses a sharper micro-thumbnail edge in the mid band only', () => {
        expect(getDenseMediaMicroThumbEdge(0.15)).toBe(DENSE_MEDIA_MICRO_THUMB_EDGE);
        expect(getDenseMediaMicroThumbEdge(0.4)).toBe(DENSE_MEDIA_MICRO_THUMB_EDGE);
        expect(getDenseMediaMicroThumbEdge(0.5)).toBe(DENSE_MEDIA_MICRO_THUMB_MID_EDGE);
        expect(getDenseMediaMicroThumbEdge(0.75)).toBe(DENSE_MEDIA_MICRO_THUMB_MID_EDGE);
        expect(DENSE_MEDIA_MICRO_THUMB_MID_EDGE).toBeGreaterThan(DENSE_MEDIA_MICRO_THUMB_EDGE);
    });

    it('keeps the same zoom in the dead zone from flipping LOD bands', () => {
        expect(isDenseMediaOverviewActive(0.42)).toBe(false);
        expect(isDenseMediaOverviewActive(0.42, undefined, true)).toBe(true);
        expect(isDenseMediaOverviewActive(DENSE_MEDIA_OVERVIEW_EXIT_ZOOM, undefined, true)).toBe(true);
        expect(isDenseMediaOverviewActive(0.46, undefined, true)).toBe(false);

        expect(shouldUseDenseMediaColorProxy(0.78)).toBe(false);
        expect(shouldUseDenseMediaColorProxy(0.78, undefined, true)).toBe(true);
        expect(shouldUseDenseMediaMicroThumb(DENSE_MEDIA_COLOR_PROXY_EXIT_ZOOM, undefined, true)).toBe(true);
        expect(shouldUseDenseMediaColorProxy(0.81, undefined, true)).toBe(false);

        expect(zoomLodActive(0.42, 0.4, 0.45, false)).toBe(false);
        expect(zoomLodActive(0.42, 0.4, 0.45, true)).toBe(true);
    });

    it('leaves a single selected gen node mounted so a zoomed-out click can open the prompt', () => {
        expect(
            shouldUseDenseOverviewNodeStub(
                0.2,
                { type: 'gen-image' },
                { overviewActive: true, keepGenPromptInteractive: true },
            ),
        ).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.2,
                { type: 'gen-video' },
                { overviewActive: true, keepGenPromptInteractive: true },
            ),
        ).toBe(false);
        expect(
            shouldUseDenseOverviewNodeStub(0.2, { type: 'gen-image' }, { overviewActive: true }),
        ).toBe(true);
        expect(
            shouldUseDenseOverviewNodeStub(
                0.2,
                { type: 'input-image' },
                { overviewActive: true, keepGenPromptInteractive: true },
            ),
        ).toBe(true);
    });

    it('accepts a precomputed overview band without subscribing every node to raw zoom', () => {
        expect(
            shouldUseDenseOverviewNodeStub(1, { type: 'gen-image' }, { overviewActive: true }),
        ).toBe(true);
        expect(
            shouldUseDenseOverviewNodeStub(0.1, { type: 'gen-image' }, { overviewActive: false }),
        ).toBe(false);
    });
});
