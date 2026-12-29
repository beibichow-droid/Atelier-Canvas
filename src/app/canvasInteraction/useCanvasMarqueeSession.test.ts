import { expect, it } from 'vitest';
import {
    isCanvasMarqueeBlockingNodeDrag,
    isCanvasMarqueeSelecting,
} from './useCanvasMarqueeSession';

const box = { startX: 0, startY: 0, endX: 10, endY: 10 };

it('treats either the React flag or a live box as selecting for connection chrome', () => {
    expect(isCanvasMarqueeSelecting(false, null)).toBe(false);
    expect(isCanvasMarqueeSelecting(true, null)).toBe(true);
    expect(isCanvasMarqueeSelecting(false, box)).toBe(true);
});

it('only blocks node drag while the live gesture still has a box', () => {
    expect(isCanvasMarqueeBlockingNodeDrag(true, box, true)).toBe(true);
    expect(isCanvasMarqueeBlockingNodeDrag(true, null, true)).toBe(false);
    expect(isCanvasMarqueeBlockingNodeDrag(false, box, true)).toBe(false);
    expect(isCanvasMarqueeBlockingNodeDrag(true, box, false)).toBe(false);
});
