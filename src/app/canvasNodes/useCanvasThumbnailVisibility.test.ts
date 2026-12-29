import { expect, it } from 'vitest';
import { collectThumbnailForceVisibleIds } from './useCanvasThumbnailVisibility';
import type { CanvasNode } from '../../types';
it('retains tools, selected nodes, drag, resize and only visible generating nodes without mutating input', () => {
    const forceIncludeNodeIds = new Set(['tool']);
    const selectedNodeIds = new Set(['selected']);
    const nodes = [{ id: 'active', isGenerating: true }, { id: 'idle' }] as CanvasNode[];
    expect([...collectThumbnailForceVisibleIds({ nodes, forceIncludeNodeIds, selectedNodeIds, dragNodeId: 'drag', resizingNodeId: 'resize' })].sort()).toEqual(['active','drag','resize','selected','tool']);
    expect([...forceIncludeNodeIds]).toEqual(['tool']);
    expect([...selectedNodeIds]).toEqual(['selected']);
});
it('releases finished tasks and gestures on the next calculation', () => {
    expect(collectThumbnailForceVisibleIds({ nodes: [], forceIncludeNodeIds: new Set(), selectedNodeIds: new Set(), dragNodeId: null, resizingNodeId: null }).size).toBe(0);
});
