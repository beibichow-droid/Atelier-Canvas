import { expect, it } from 'vitest';
import {
    isCanvasLocalCacheAnyNodeDragging,
    isCanvasLocalCacheNodeDragActive,
    toCanvasNodeRendererShellGesture,
} from './toCanvasNodeRendererShellGesture';

const box = { startX: 0, startY: 0, endX: 10, endY: 10 };

const idle = {
    marquee: { isSelecting: false, selectionBox: null as typeof box | null, isSelectingLive: false },
    showBoxSelectBounds: false,
    cropSelectModeNodeId: null as string | null,
    markerModeNodeId: null as string | null,
    doodleDrawingNodeId: null as string | null,
    canvasDoodleBrushOrEraserPassthrough: false,
    isCanvasPanningActive: false,
    localCacheMode: false,
    isDragging: false,
    dragNodeId: null as string | null,
};

it('only blocks node drag while the live marquee still has a box', () => {
    expect(toCanvasNodeRendererShellGesture({
        ...idle,
        marquee: { isSelecting: true, selectionBox: box, isSelectingLive: true },
    }).disableNodeDrag).toBe(true);
    expect(toCanvasNodeRendererShellGesture({
        ...idle,
        marquee: { isSelecting: true, selectionBox: box, isSelectingLive: false },
    }).disableNodeDrag).toBe(false);
    expect(toCanvasNodeRendererShellGesture({
        ...idle,
        marquee: { isSelecting: true, selectionBox: null, isSelectingLive: true },
    }).disableNodeDrag).toBe(false);
});

it('keeps the two local-cache drag flags distinct', () => {
    expect(isCanvasLocalCacheNodeDragActive(true, false, 'n1')).toBe(true);
    expect(isCanvasLocalCacheAnyNodeDragging(true, false)).toBe(false);
    expect(isCanvasLocalCacheAnyNodeDragging(true, true)).toBe(true);
    expect(isCanvasLocalCacheNodeDragActive(false, true, 'n1')).toBe(false);
    expect(isCanvasLocalCacheAnyNodeDragging(false, true)).toBe(false);

    const fromId = toCanvasNodeRendererShellGesture({
        ...idle,
        localCacheMode: true,
        dragNodeId: 'n1',
    });
    expect(fromId.localCacheNodeDragActive).toBe(true);
    expect(fromId.localCacheAnyNodeDragging).toBe(false);

    const fromFlag = toCanvasNodeRendererShellGesture({
        ...idle,
        localCacheMode: true,
        isDragging: true,
    });
    expect(fromFlag.localCacheNodeDragActive).toBe(true);
    expect(fromFlag.localCacheAnyNodeDragging).toBe(true);
});

it('forwards pan and tool modes without folding camera skipNotify pan into the shell', () => {
    const gesture = toCanvasNodeRendererShellGesture({
        ...idle,
        isCanvasPanningActive: true,
        cropSelectModeNodeId: 'crop',
        markerModeNodeId: 'mark',
        doodleDrawingNodeId: 'doodle',
        canvasDoodleBrushOrEraserPassthrough: true,
        showBoxSelectBounds: true,
        marquee: { isSelecting: true, selectionBox: box, isSelectingLive: false },
    });
    expect(gesture.isCanvasPanningActive).toBe(true);
    expect(gesture.cropSelectModeNodeId).toBe('crop');
    expect(gesture.markerModeNodeId).toBe('mark');
    expect(gesture.doodleDrawingNodeId).toBe('doodle');
    expect(gesture.canvasDoodleBrushOrEraserPassthrough).toBe(true);
    expect(gesture.showBoxSelectBounds).toBe(true);
    expect(gesture.isSelecting).toBe(true);
    expect(gesture.disableNodeDrag).toBe(false);
});
