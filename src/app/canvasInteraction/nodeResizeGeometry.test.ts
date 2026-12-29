import { expect, it } from 'vitest';
import {
    getResizeAspectRatioLockDims,
    applyNodeResizeLiveDom,
    applyResizeAspectRatioLock,
    captureNodeResizeGrabState,
    getGenMediaPixelSize,
    parseMediaSizeLabel,
    planNodeResizeLiveFrame,
    projectArSizeFromExtents,
    readNodeResizeDomBox,
} from './nodeResizeGeometry';
import type { CanvasNode } from '../../types';

it('parses media size labels and ignores invalid values', () => {
    expect(parseMediaSizeLabel('864×1184')).toEqual({ w: 864, h: 1184 });
    expect(parseMediaSizeLabel(' 864 x 1184 ')).toEqual({ w: 864, h: 1184 });
    expect(parseMediaSizeLabel('none')).toBeNull();
    expect(parseMediaSizeLabel(12)).toBeNull();
});

it('reads gen-image preview size and ignores other node types', () => {
    const node = {
        id: 'n',
        type: 'gen-image',
        settings: { previewActualSize: '1024×1536' },
    } as CanvasNode;
    expect(getGenMediaPixelSize(node)).toEqual({ w: 1024, h: 1536 });
    expect(getGenMediaPixelSize({ ...node, type: 'text-node' })).toBeNull();
});

it('keeps the bottom-right corner fixed when resizing the left edge', () => {
    const locked = applyResizeAspectRatioLock({
        ar: 2,
        minDim: 40,
        resizeDirection: { horizontal: 'left', vertical: 'none' },
        shouldLockBottomRight: true,
        shouldLockTopRight: false,
        fixedBottomY: 200,
        fixedRightX: 300,
        fixedTopY: 0,
        fixedLeftX: 0,
        newWidth: 100,
        newHeight: 80,
        newX: 200,
        newY: 120,
    });
    expect(locked).toEqual({ newWidth: 100, newHeight: 50, newX: 200, newY: 150 });
});

it('projects diagonal resize onto the aspect-ratio line', () => {
    const size = projectArSizeFromExtents(120, 40, 2, 10);
    expect(size.w / size.h).toBeCloseTo(2, 6);
    expect(size.w).toBeGreaterThanOrEqual(10);
    expect(size.h).toBeGreaterThanOrEqual(10);
});

it('records outer-arc grab offset on the active corner and zero on a pure edge', () => {
    const box = { x: 100, y: 50, width: 400, height: 300 };
    const corner = captureNodeResizeGrabState(
        { horizontal: 'right', vertical: 'bottom' },
        box,
        520,
        370,
    );
    expect(corner.grabOffsetX).toBe(20);
    expect(corner.grabOffsetY).toBe(20);
    const edge = captureNodeResizeGrabState(
        { horizontal: 'right', vertical: 'none' },
        box,
        520,
        200,
    );
    expect(edge.grabOffsetX).toBe(20);
    expect(edge.grabOffsetY).toBe(0);
});

it('plans a live frame from grab-adjusted pointer, not the raw cursor', () => {
    const node = { type: 'text-node', settings: {} } as CanvasNode;
    const grabState = captureNodeResizeGrabState(
        { horizontal: 'right', vertical: 'none' },
        { x: 0, y: 0, width: 400, height: 300 },
        420,
        10,
    );
    const frame = planNodeResizeLiveFrame({
        resizeDirection: { horizontal: 'right', vertical: 'none' },
        grabState,
        worldX: 520,
        worldY: 10,
        node,
    });
    expect(frame.newWidth).toBe(500);
    expect(frame.newX).toBe(0);
    expect(frame.newHeight).toBe(300);
});

it('reads the live shell box from transform CSS and writes rounded translate', () => {
    const el = {
        style: { transform: 'translate3d(12px, 34px, 0)', width: '400px', height: '200px' },
        offsetWidth: 1,
        offsetHeight: 1,
    } as HTMLElement;
    expect(readNodeResizeDomBox(el, { x: 0, y: 0, width: 10, height: 10 })).toEqual({
        x: 12,
        y: 34,
        width: 400,
        height: 200,
    });
    applyNodeResizeLiveDom(el, { newX: 10.6, newY: 20.4, newWidth: 250, newHeight: 180 });
    expect(el.style.width).toBe('250px');
    expect(el.style.height).toBe('180px');
    expect(el.style.transform).toBe('translate3d(11px, 20px, 0)');
});

it('lets the image fusion board resize freely even with a snapshot size', () => {
    const base = { id: 'b', type: 'input-image', x: 0, y: 0, width: 600, height: 360, content: '' } as unknown as CanvasNode;
    expect(getResizeAspectRatioLockDims({ ...base, settings: { imageSize: '1246×737' } } as CanvasNode)).toEqual({ w: 1246, h: 737 });
    expect(getResizeAspectRatioLockDims({ ...base, settings: { imageSize: '1246×737', imageFusionBoard: {} } } as unknown as CanvasNode)).toBeNull();
});
