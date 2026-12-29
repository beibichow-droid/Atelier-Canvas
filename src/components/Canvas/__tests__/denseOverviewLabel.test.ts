import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveDenseOverviewIconKey } from '../denseOverviewLabelIcons';
import {
    clearDenseOverviewLabelRegistry,
    getDenseOverviewLabelCount,
    getDenseOverviewLabelsSorted,
    getDenseOverviewOccluder,
    getDenseOverviewOccluders,
    getDenseOverviewPanelHosts,
    registerDenseOverviewPanelHost,
    removeDenseOverviewLabel,
    removeDenseOverviewOccluder,
    setDenseOverviewLabelHover,
    subscribeDenseOverviewLabels,
    subscribeDenseOverviewPanelHosts,
    upsertDenseOverviewLabel,
    upsertDenseOverviewOccluder,
} from '../denseOverviewLabelRegistry';
import {
    computeDenseOverviewLabelPlacement,
    computePromptPanelCutoutRect,
    findEllipsisCutIndex,
    isDenseOverviewLabelInViewport,
} from '../DenseOverviewLabelCanvas';
import {
    clearCanvasNodeDragLivePositions,
    setCanvasNodeDragLivePosition,
    subscribeCanvasNodeDragLive,
} from '../../../utils/canvasNodeDragLive';

afterEach(() => {
    clearDenseOverviewLabelRegistry();
    clearCanvasNodeDragLivePositions();
});

describe('resolveDenseOverviewIconKey', () => {
    it('maps core and media node types to matching lucide keys', () => {
        expect(resolveDenseOverviewIconKey({ type: 'gen-image' })).toBe('palette');
        expect(resolveDenseOverviewIconKey({ type: 'gen-video' })).toBe('video');
        expect(resolveDenseOverviewIconKey({ type: 'preview' })).toBe('eye');
        expect(resolveDenseOverviewIconKey({ type: 'text-node' })).toBe('text');
        expect(resolveDenseOverviewIconKey({ type: 'custom-agent' })).toBe('bot');
        expect(resolveDenseOverviewIconKey({ type: 'unknown-type' })).toBeNull();
    });

    it('switches input-image and topaz-upscale icons based on media kind/mode', () => {
        expect(resolveDenseOverviewIconKey({ type: 'input-image', content: '' })).toBe('upload');
        expect(
            resolveDenseOverviewIconKey({ type: 'input-image', content: 'https://a/b.png' }),
        ).toBe('image');
        expect(
            resolveDenseOverviewIconKey({ type: 'input-image', content: 'https://a/b.mp4' }),
        ).toBe('video');
        expect(
            resolveDenseOverviewIconKey({
                type: 'input-image',
                content: 'https://a/b.mp4',
                settings: { audioUrl: 'https://a/b.mp3' },
            }),
        ).toBe('music');
        expect(
            resolveDenseOverviewIconKey({ type: 'topaz-upscale', settings: { superResMode: 'video' } }),
        ).toBe('video');
        expect(resolveDenseOverviewIconKey({ type: 'topaz-upscale', settings: {} })).toBe('image');
    });
});

describe('denseOverviewLabelRegistry', () => {
    it('keeps unselected labels sorted by y ascending and selected labels on top', () => {
        upsertDenseOverviewLabel({
            id: 'b', x: 0, y: 200, width: 300, label: 'B', iconKey: 'palette', isSelected: false, isDark: true,
        });
        upsertDenseOverviewLabel({
            id: 's', x: 0, y: 0, width: 300, label: 'S', iconKey: 'palette', isSelected: true, isDark: true,
        });
        upsertDenseOverviewLabel({
            id: 'a', x: 0, y: 100, width: 300, label: 'A', iconKey: 'palette', isSelected: false, isDark: true,
        });
        expect(getDenseOverviewLabelsSorted().map((e) => e.id)).toEqual(['a', 'b', 's']);

        setDenseOverviewLabelHover('b', true);
        expect(getDenseOverviewLabelsSorted().find((e) => e.id === 'b')?.hovered).toBe(true);

        removeDenseOverviewLabel('a');
        expect(getDenseOverviewLabelCount()).toBe(2);
    });

    it('deduplicates identical updates and tracks occluders cleanly', () => {
        const listener = vi.fn();
        const off = subscribeDenseOverviewLabels(listener);
        const entry = {
            id: 'n1', x: 10, y: 20, width: 200, label: 'Item', iconKey: 'image' as const, isSelected: false, isDark: true,
        };
        upsertDenseOverviewLabel(entry);
        upsertDenseOverviewLabel(entry);
        expect(listener).toHaveBeenCalledTimes(1);

        upsertDenseOverviewOccluder({ id: 't1', x: 0, y: 0, width: 100, height: 80 });
        upsertDenseOverviewOccluder({ id: 't1', x: 0, y: 0, width: 100, height: 80 });
        expect(listener).toHaveBeenCalledTimes(2);
        expect(getDenseOverviewOccluder('t1')?.width).toBe(100);
        expect(getDenseOverviewOccluders()).toHaveLength(1);

        removeDenseOverviewOccluder('t1');
        expect(getDenseOverviewOccluders()).toHaveLength(0);
        off();
    });
});

describe('DenseOverviewLabelCanvas geometry helpers', () => {
    it('keeps 12px effective screen size for 0.2 <= zoom <= 1 and caps label scale at 5x below 0.2', () => {
        const p20 = computeDenseOverviewLabelPlacement(100, 200, 400, { x: 50, y: 60, zoom: 0.2 });
        expect(p20.effectiveScale).toBeCloseTo(1, 6);
        expect(p20.height).toBeCloseTo(18, 6);
        expect(p20.x).toBeCloseTo(104 * 0.2 + 50, 6);
        expect(p20.bottomY).toBeCloseTo(192 * 0.2 + 60, 6);
        expect(p20.maxW).toBeCloseTo(80, 6);

        const p15 = computeDenseOverviewLabelPlacement(0, 100, 400, { x: 0, y: 0, zoom: 0.15 });
        expect(p15.effectiveScale).toBeCloseTo(0.75, 6);
        expect(p15.height).toBeCloseTo(13.5, 6);

        const p40 = computeDenseOverviewLabelPlacement(0, 100, 400, { x: 0, y: 0, zoom: 0.4 });
        expect(p40.effectiveScale).toBeCloseTo(1, 6);
        expect(p40.maxW).toBeCloseTo(160, 6);
    });

    it('binary-searches ellipsis cut positions and culls offscreen labels', () => {
        const edges = [24, 34, 44, 54, 64];
        expect(findEllipsisCutIndex(edges, 10, 80)).toBe(5);
        expect(findEllipsisCutIndex(edges, 10, 55)).toBe(3);
        expect(findEllipsisCutIndex(edges, 10, 30)).toBe(0);
        expect(findEllipsisCutIndex([], 10, 100)).toBe(0);

        const inView = computeDenseOverviewLabelPlacement(100, 100, 300, { x: 0, y: 0, zoom: 0.4 });
        expect(isDenseOverviewLabelInViewport(inView, 100, 1280, 720)).toBe(true);
        const offRight = computeDenseOverviewLabelPlacement(5000, 100, 300, { x: 0, y: 0, zoom: 0.4 });
        expect(isDenseOverviewLabelInViewport(offRight, 100, 1280, 720)).toBe(false);
    });
});

describe('floating prompt panel cutout tracking', () => {
    it('tracks registered panel hosts and notifies on mount and unmount', () => {
        const listener = vi.fn();
        const off = subscribeDenseOverviewPanelHosts(listener);
        const fakeHost = {} as HTMLElement;
        const unregister = registerDenseOverviewPanelHost(fakeHost);
        expect(getDenseOverviewPanelHosts().has(fakeHost)).toBe(true);
        expect(listener).toHaveBeenCalledTimes(1);

        unregister();
        expect(getDenseOverviewPanelHosts().size).toBe(0);
        expect(listener).toHaveBeenCalledTimes(2);
        off();
    });

    it('projects panel cutout rectangles with world anchor gap across zoom levels', () => {
        const anchor = {
            nodeId: 'n1',
            isAbove: false,
            panelScreenW: 760,
            panelScreenH: 220,
            dxFromNodeCenter: 0,
            anchorGapWorld: 18,
            borderRadius: 16,
            fallbackX: 100,
            fallbackY: 200,
            fallbackW: 400,
            fallbackH: 200,
        };
        const at20 = computePromptPanelCutoutRect(anchor, 100, 200, 400, 200, {
            x: 50,
            y: 60,
            zoom: 0.2,
        });
        expect(at20.left).toBeCloseTo((100 + 200) * 0.2 + 50 - 380, 6);
        expect(at20.top).toBeCloseTo((200 + 200 + 18) * 0.2 + 60, 6);
        expect(at20.width).toBe(760);
        expect(at20.height).toBe(220);
        expect(at20.radius).toBe(16);

        const at40 = computePromptPanelCutoutRect(anchor, 100, 200, 400, 200, {
            x: 50,
            y: 60,
            zoom: 0.4,
        });
        expect(at40.top).toBeCloseTo((200 + 200 + 18) * 0.4 + 60, 6);
        expect(at40.width).toBe(760);
        expect(at40.height).toBe(220);
    });
});

describe('subscribeCanvasNodeDragLive', () => {
    it('notifies only when live coordinates actually change or clear', () => {
        const listener = vi.fn();
        const off = subscribeCanvasNodeDragLive(listener);
        setCanvasNodeDragLivePosition('n1', 10, 20);
        setCanvasNodeDragLivePosition('n1', 10, 20);
        setCanvasNodeDragLivePosition('n1', 12, 24);
        expect(listener).toHaveBeenCalledTimes(2);
        clearCanvasNodeDragLivePositions();
        clearCanvasNodeDragLivePositions();
        expect(listener).toHaveBeenCalledTimes(3);
        off();
    });
});
