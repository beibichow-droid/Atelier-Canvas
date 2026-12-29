import { expect, it } from 'vitest';
import {
    isCanvasPointerLooseningOverscan,
    isCanvasPointerNodeBusy,
    isCanvasPointerNodeDragForEdgePan,
    isCanvasPointerNodeMoving,
    isCanvasPointerSessionHot,
} from './useCanvasPointerSession';

it('treats a live drag id as moving, but not an empty id', () => {
    expect(isCanvasPointerNodeMoving(false, null)).toBe(false);
    expect(isCanvasPointerNodeMoving(true, null)).toBe(true);
    expect(isCanvasPointerNodeMoving(false, 'n1')).toBe(true);
    expect(isCanvasPointerNodeMoving(false, '')).toBe(false);
});

it('counts resize as busy even when the node is not translating', () => {
    expect(isCanvasPointerNodeBusy(false, null, null)).toBe(false);
    expect(isCanvasPointerNodeBusy(false, null, 'n1')).toBe(true);
    expect(isCanvasPointerNodeBusy(false, 'n1', null)).toBe(true);
});

it('marks the session hot for camera pan or node work', () => {
    expect(isCanvasPointerSessionHot(true, false, null, null)).toBe(true);
    expect(isCanvasPointerSessionHot(false, false, null, null)).toBe(false);
    expect(isCanvasPointerSessionHot(false, false, null, 'n1')).toBe(true);
});

it('loosens overscan for pan or drag, not resize-only', () => {
    expect(isCanvasPointerLooseningOverscan(true, false)).toBe(true);
    expect(isCanvasPointerLooseningOverscan(false, true)).toBe(true);
    expect(isCanvasPointerLooseningOverscan(false, false)).toBe(false);
});

it('edge-pans only for node drag, never group or box-select bounds', () => {
    expect(isCanvasPointerNodeDragForEdgePan(true, null, false, false)).toBe(true);
    expect(isCanvasPointerNodeDragForEdgePan(false, 'n1', false, false)).toBe(true);
    expect(isCanvasPointerNodeDragForEdgePan(true, 'n1', true, false)).toBe(false);
    expect(isCanvasPointerNodeDragForEdgePan(true, 'n1', false, true)).toBe(false);
    expect(isCanvasPointerNodeDragForEdgePan(false, null, false, false)).toBe(false);
});
