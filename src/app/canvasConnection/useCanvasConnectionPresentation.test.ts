import { describe, expect, it } from 'vitest';
import {
    resolveActiveDragNodeIds,
    sameActiveDragNodeIds,
} from './useCanvasConnectionPresentation';

describe('连线呈现拖拽挂载集合', () => {
    it('优先实时拖拽集合，并在多选拖拽时保留完整选择', () => {
        const live = new Set(['live-a', 'live-b']);
        expect(resolveActiveDragNodeIds(live, 'drag', new Set(['drag']))).toBe(live);

        const selected = new Set(['drag', 'sibling']);
        expect(resolveActiveDragNodeIds(new Set(), 'drag', selected)).toBe(selected);
        expect(resolveActiveDragNodeIds(new Set(), 'single', new Set(['single']))).toEqual(new Set(['single']));
        expect(resolveActiveDragNodeIds(new Set(), null, new Set())).toBeUndefined();
    });

    it('membership 不变时复用同一集合引用', () => {
        const a = new Set(['x', 'y']);
        const b = new Set(['y', 'x']);
        expect(sameActiveDragNodeIds(a, b)).toBe(true);
        expect(sameActiveDragNodeIds(a, new Set(['x']))).toBe(false);
        expect(sameActiveDragNodeIds(undefined, a)).toBe(false);
    });
});
