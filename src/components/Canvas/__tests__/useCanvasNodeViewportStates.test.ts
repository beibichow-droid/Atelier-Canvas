import { beforeEach, describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { resetCanvasViewportMountPolicyForTests } from '../../../utils/canvasViewportMountPolicy';
import {
    buildCanvasNodeViewportStates,
    getCanvasMediaViewportBuffer,
} from '../useCanvasNodeViewportStates';

const node = (id: string, x: number, y: number): CanvasNode =>
    ({ id, type: 'gen-image', x, y, width: 100, height: 100 } as CanvasNode);

beforeEach(() => {
    resetCanvasViewportMountPolicyForTests();
});

describe('buildCanvasNodeViewportStates', () => {
    it('reduces viewport coordinates to per-node visibility booleans', () => {
        const states = buildCanvasNodeViewportStates({
            nodes: [node('inside', 10, 10), node('outside', 2000, 2000)],
            view: { x: 0, y: 0, zoom: 1 },
            viewportWidth: 800,
            viewportHeight: 600,
            useExpandedMediaBuffer: false,
            denseOverviewActive: false,
            dragNodeId: null,
            resizingNodeId: null,
            selectedNodeId: null,
            selectedNodeIds: new Set(),
            isDragging: false,
            selectionBoundsDragging: false,
        });

        expect(states.get('inside')).toMatchObject({
            mediaContentInView: true,
            canvasStrictInView: true,
            panPaintKeep: true,
        });
        expect(states.get('outside')).toMatchObject({
            mediaContentInView: false,
            canvasStrictInView: false,
            panPaintKeep: false,
        });
    });

    it('keeps selected and actively dragged nodes interactive outside the viewport', () => {
        const states = buildCanvasNodeViewportStates({
            nodes: [node('selected', 2000, 2000), node('dragged', 2200, 2200)],
            view: { x: 0, y: 0, zoom: 1 },
            viewportWidth: 800,
            viewportHeight: 600,
            useExpandedMediaBuffer: false,
            denseOverviewActive: true,
            dragNodeId: 'dragged',
            resizingNodeId: null,
            selectedNodeId: 'selected',
            selectedNodeIds: new Set(['dragged']),
            isDragging: true,
            selectionBoundsDragging: false,
        });

        expect(states.get('selected')?.canvasStrictInView).toBe(true);
        expect(states.get('dragged')).toMatchObject({
            isNodeDragging: true,
            mediaContentInView: true,
            canvasStrictInView: true,
            denseOverviewActive: true,
        });
    });

    it('releases in-view after the node leaves the leave pad', () => {
        const base = {
            nodes: [node('sticky', 10, 10)],
            viewportWidth: 800,
            viewportHeight: 600,
            useExpandedMediaBuffer: false,
            denseOverviewActive: false,
            dragNodeId: null,
            resizingNodeId: null,
            selectedNodeId: null,
            selectedNodeIds: new Set<string>(),
            isDragging: false,
            selectionBoundsDragging: false,
        };
        buildCanvasNodeViewportStates({ ...base, view: { x: 0, y: 0, zoom: 1 } });
        const near = buildCanvasNodeViewportStates({
            ...base,
            view: { x: -200, y: 0, zoom: 1 },
        });
        const far = buildCanvasNodeViewportStates({
            ...base,
            view: { x: -3000, y: -3000, zoom: 1 },
        });

        expect(near.get('sticky')?.canvasStrictInView).toBe(true);
        expect(near.get('sticky')?.panPaintKeep).toBe(false);
        expect(far.get('sticky')?.mediaContentInView).toBe(false);
        expect(far.get('sticky')?.canvasStrictInView).toBe(false);
        expect(far.get('sticky')?.panPaintKeep).toBe(false);
    });

    it('keeps near-edge media decoded while the viewport is transforming', () => {
        expect(getCanvasMediaViewportBuffer(800, false)).toBe(32);
        expect(getCanvasMediaViewportBuffer(800, true)).toBe(240);
        expect(getCanvasMediaViewportBuffer(1920, true)).toBe(288);
        const states = buildCanvasNodeViewportStates({
            nodes: [node('near', 2050, 10)],
            view: { x: 0, y: 0, zoom: 1 },
            viewportWidth: 1920,
            viewportHeight: 1080,
            useExpandedMediaBuffer: true,
            denseOverviewActive: false,
            dragNodeId: null,
            resizingNodeId: null,
            selectedNodeId: null,
            selectedNodeIds: new Set(),
            isDragging: false,
            selectionBoundsDragging: false,
        });
        expect(states.get('near')?.mediaContentInView).toBe(true);
    });
});
