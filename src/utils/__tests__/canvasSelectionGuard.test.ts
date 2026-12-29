import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    armCanvasNodeSelectionGuard,
    clearCanvasNodeSelectionGuard,
    getCanvasNodeSelectionGuard,
    selectCanvasNodeForInteraction,
    syncMirroredCanvasSelectedNodeIds,
} from '../canvasSelectionGuard';

describe('canvasSelectionGuard', () => {
    afterEach(() => {
        clearCanvasNodeSelectionGuard();
        syncMirroredCanvasSelectedNodeIds(new Set());
    });

    it('releases the protected text node when a canvas drag starts', () => {
        armCanvasNodeSelectionGuard('text-node-1');

        clearCanvasNodeSelectionGuard('text-node-1');

        expect(getCanvasNodeSelectionGuard()).toBeNull();
    });

    it('does not release a newer guard for another node', () => {
        armCanvasNodeSelectionGuard('text-node-2');

        clearCanvasNodeSelectionGuard('text-node-1');

        expect(getCanvasNodeSelectionGuard()).toBe('text-node-2');
    });

    it('keeps multi-select when interacting with a selected node', () => {
        const setSelectedNodeId = vi.fn();
        const setSelectedNodeIds = vi.fn();
        syncMirroredCanvasSelectedNodeIds(new Set(['a', 'b']));

        selectCanvasNodeForInteraction('a', setSelectedNodeId, setSelectedNodeIds);

        expect(setSelectedNodeId).not.toHaveBeenCalled();
        expect(setSelectedNodeIds).not.toHaveBeenCalled();
        expect(getCanvasNodeSelectionGuard()).toBe('a');
    });

    it('forceSingle collapses multi-select for composer/edit', () => {
        const setSelectedNodeId = vi.fn();
        const setSelectedNodeIds = vi.fn((updater) => {
            if (typeof updater === 'function') updater(new Set(['a', 'b']));
        });
        syncMirroredCanvasSelectedNodeIds(new Set(['a', 'b']));

        selectCanvasNodeForInteraction('a', setSelectedNodeId, setSelectedNodeIds, 500, {
            forceSingle: true,
        });

        expect(setSelectedNodeId).toHaveBeenCalledWith('a');
        expect(setSelectedNodeIds).toHaveBeenCalled();
    });
});
