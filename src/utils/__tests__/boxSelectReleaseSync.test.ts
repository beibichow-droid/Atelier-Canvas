import { describe, expect, it, vi, afterEach } from 'vitest';
import {
    syncStaleNodeTransformsToState,
    syncDraggingNodesTransformToState,
} from '../boxSelectDragChrome';
import {
    clearCanvasNodeDragLivePositions,
    setCanvasNodeDragLivePosition,
} from '../canvasNodeDragLive';
import type { CanvasNode } from '../../types';

function makeNode(id: string, x: number, y: number): CanvasNode {
    return {
        id,
        type: 'input-image',
        x,
        y,
        width: 100,
        height: 100,
        content: '',
        settings: {},
    } as CanvasNode;
}

describe('syncStale during box-select release', () => {
    afterEach(() => {
        clearCanvasNodeDragLivePositions();
        vi.unstubAllGlobals();
    });

    it('does not pull DOM back to old state while group-drag class is active', () => {
        const el = {
            style: { transform: 'translate3d(500px, 200px, 0)' },
            getAttribute: () => 'n1',
            classList: { remove: vi.fn() },
        };
        const body = {
            classList: {
                contains: (name: string) => name === 'canvas-box-select-group-dragging',
            },
        };
        vi.stubGlobal('document', {
            body,
            querySelector: vi.fn(() => el),
            querySelectorAll: vi.fn(() => [el]),
        });

        syncStaleNodeTransformsToState([makeNode('n1', 100, 80)]);
        expect(el.style.transform).toBe('translate3d(500px, 200px, 0)');
    });

    it('aligns DOM to live rather than stale state when live exists', () => {
        setCanvasNodeDragLivePosition('n1', 500, 200);
        const el = {
            style: { transform: 'translate3d(100px, 80px, 0)', willChange: '' },
            getAttribute: () => 'n1',
            classList: { remove: vi.fn() },
        };
        vi.stubGlobal('document', {
            body: { classList: { contains: () => false } },
            querySelector: vi.fn(() => el),
            querySelectorAll: vi.fn(() => [el]),
        });

        syncStaleNodeTransformsToState([makeNode('n1', 100, 80)]);
        expect(el.style.transform).toBe('translate3d(500px, 200px, 0)');
    });

    it('skips dragging-self sync while canvas-node-dragging', () => {
        const el = {
            style: { transform: 'translate3d(500px, 200px, 0)', willChange: 'transform' },
            getAttribute: () => 'n1',
            classList: { remove: vi.fn() },
        };
        vi.stubGlobal('document', {
            body: {
                classList: {
                    contains: (name: string) => name === 'canvas-node-dragging',
                },
            },
            querySelector: vi.fn(() => el),
            querySelectorAll: vi.fn(() => [el]),
        });

        syncDraggingNodesTransformToState([makeNode('n1', 100, 80)]);
        expect(el.style.transform).toBe('translate3d(500px, 200px, 0)');
    });
});
