import { expect, it } from 'vitest';
import {
    collectMarqueeSelectedNodeIds,
    connectionIdsInternalToReleasedNodes,
    isBoxSelectGroupDragActiveOnRelease,
    isCanvasNodeDragActiveOnRelease,
    marqueePrimaryNodeIdDecision,
    nodeIdsForGroupDrop,
    resolveMarqueeWorldRect,
    shouldComputeGroupDropOnNodeRelease,
    shouldSyncStaleTransformsOnRelease,
} from './canvasPointerRelease';

const ready = {
    hasDropHandler: true,
    dragNodeId: 'n1',
    hasPointer: true,
    isDraggingGroup: false,
    connectingSource: null as string | null,
    connectingTarget: null as string | null,
};

it('computes group drop only for a real node drag with a pointer', () => {
    expect(shouldComputeGroupDropOnNodeRelease(ready)).toBe(true);
    expect(shouldComputeGroupDropOnNodeRelease({ ...ready, hasDropHandler: false })).toBe(false);
    expect(shouldComputeGroupDropOnNodeRelease({ ...ready, dragNodeId: null })).toBe(false);
    expect(shouldComputeGroupDropOnNodeRelease({ ...ready, hasPointer: false })).toBe(false);
});

it('skips group drop during wire drag or group-frame drag', () => {
    expect(shouldComputeGroupDropOnNodeRelease({ ...ready, isDraggingGroup: true })).toBe(false);
    expect(shouldComputeGroupDropOnNodeRelease({ ...ready, connectingSource: 'a' })).toBe(false);
    expect(shouldComputeGroupDropOnNodeRelease({ ...ready, connectingTarget: 'b' })).toBe(false);
});

it('drops the selection set only when the dragged node is multi-selected', () => {
    expect(nodeIdsForGroupDrop('n1', new Set(['n1', 'n2']))).toEqual(['n1', 'n2']);
    expect(nodeIdsForGroupDrop('n1', new Set(['n1']))).toEqual(['n1']);
    expect(nodeIdsForGroupDrop('n1', new Set(['n2', 'n3']))).toEqual(['n1']);
    expect(nodeIdsForGroupDrop('n1', null)).toEqual(['n1']);
});

it('flags box-select group drag from body class or live drag ids', () => {
    expect(isBoxSelectGroupDragActiveOnRelease({
        bodyHasBoxSelectGroupDraggingClass: true,
        activeNodeDragCount: 0,
    })).toBe(true);
    expect(isBoxSelectGroupDragActiveOnRelease({
        bodyHasBoxSelectGroupDraggingClass: false,
        activeNodeDragCount: 2,
    })).toBe(true);
    expect(isBoxSelectGroupDragActiveOnRelease({
        bodyHasBoxSelectGroupDraggingClass: false,
        activeNodeDragCount: 0,
    })).toBe(false);
});

it('treats pending position updates as an active node drag', () => {
    expect(isCanvasNodeDragActiveOnRelease({
        dragNodeIdRef: null,
        dragNodeId: null,
        pendingUpdateCount: 1,
    })).toBe(true);
    expect(isCanvasNodeDragActiveOnRelease({
        dragNodeIdRef: null,
        dragNodeId: null,
        pendingUpdateCount: 0,
    })).toBe(false);
});

it('skips stale-transform sync while marquee or box-select group drag is completing', () => {
    expect(shouldSyncStaleTransformsOnRelease({
        releasedCount: 0,
        boxSelectGroupDragActive: false,
        completingBoxSelection: false,
    })).toBe(true);
    expect(shouldSyncStaleTransformsOnRelease({
        releasedCount: 0,
        boxSelectGroupDragActive: true,
        completingBoxSelection: false,
    })).toBe(false);
    expect(shouldSyncStaleTransformsOnRelease({
        releasedCount: 0,
        boxSelectGroupDragActive: false,
        completingBoxSelection: true,
    })).toBe(false);
    expect(shouldSyncStaleTransformsOnRelease({
        releasedCount: 2,
        boxSelectGroupDragActive: false,
        completingBoxSelection: false,
    })).toBe(false);
});

it('builds a marquee world rect and keeps selectedNodeId on an empty marquee', () => {
    expect(resolveMarqueeWorldRect({
        startFromRef: { startX: 10, startY: 20 },
        endFromRef: { endX: 4, endY: 8 },
        selectionBox: null,
    })).toEqual({ left: 4, top: 8, right: 10, bottom: 20 });
    expect(marqueePrimaryNodeIdDecision(new Set())).toEqual({ type: 'keep' });
    expect(marqueePrimaryNodeIdDecision(new Set(['a']))).toEqual({ type: 'set', nodeId: 'a' });
    expect(marqueePrimaryNodeIdDecision(new Set(['a', 'b']))).toEqual({ type: 'set', nodeId: null });
});

it('collects marquee hits and skips collapsed-storage ids', () => {
    const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(collectMarqueeSelectedNodeIds(
        nodes,
        new Set(['b']),
        { left: 0, top: 0, right: 1, bottom: 1 },
        (node) => node.id !== 'c',
    )).toEqual(new Set(['a']));
});

it('only marks internal wires when more than one released node moved', () => {
    const conns = [
        { id: 'ab', from: 'a', to: 'b' },
        { id: 'ac', from: 'a', to: 'c' },
    ];
    expect(connectionIdsInternalToReleasedNodes(conns, new Set(['a']))).toBeUndefined();
    expect(connectionIdsInternalToReleasedNodes(conns, new Set(['a', 'b']))).toEqual(new Set(['ab']));
});
