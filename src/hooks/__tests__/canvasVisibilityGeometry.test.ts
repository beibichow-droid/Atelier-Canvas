import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    canvasVisibilityGeometryChanged,
    canvasVisibilityNodePayload,
} from '../../utils/canvasVisibilityGeometry';

function node(partial: Partial<CanvasNode> & { id: string }): CanvasNode {
    return {
        type: 'gen-image',
        x: 0,
        y: 0,
        width: 260,
        height: 200,
        ...partial,
    } as CanvasNode;
}

describe('canvasVisibilityGeometryChanged', () => {
    it('ignores content/prompt-only updates that keep layout', () => {
        const a = node({ id: 'a', x: 10, y: 20, content: 'old', prompt: 'p1' });
        const prev = new Map([['a', canvasVisibilityNodePayload(a)]]);
        expect(
            canvasVisibilityGeometryChanged(prev, [
                { ...a, content: 'new', prompt: 'p2', isGenerating: false },
            ]),
        ).toBe(false);
    });

    it('detects new nodes and position changes', () => {
        const prev = new Map([['a', canvasVisibilityNodePayload(node({ id: 'a', x: 10, y: 20 }))]]);
        expect(
            canvasVisibilityGeometryChanged(prev, [node({ id: 'a', x: 10, y: 20 }), node({ id: 'b' })]),
        ).toBe(true);
        expect(canvasVisibilityGeometryChanged(prev, [node({ id: 'a', x: 99, y: 20 })])).toBe(true);
    });
});
