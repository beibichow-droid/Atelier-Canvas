import { expect, it } from 'vitest';
import {
    applyMultiNodeDragWillChange,
    applyNodeDragLiveDom,
    chromeDeltaFromSnappedPositions,
    collectMultiNodeDragStartPositions,
    dragMarkKeyFromIds,
    followPositionsWithSnapOffset,
    mapPositionsByDelta,
    shouldDeferNodeDragEdgeUpdate,
    shouldRunNodeSnapThisFrame,
    shouldSetDownstreamFollowWillChange,
    shouldSkipMultiNodeWillChange,
    viewCompensatedScreenDelta,
    zoomedNodeDragWorldDelta,
    nodeDragVisibilityIds,
    pickConnectionsPreferNonEmpty,
    resolveMultiNodeWorldDelta,
    writeMultiNodeDragLiveDom,
} from './nodeDragGeometry';

it('subtracts camera pan from pointer delta so nodes stay under the cursor', () => {
    expect(
        viewCompensatedScreenDelta(120, 80, { x: 100, y: 50 }, { x: 10, y: 0 }, { x: 18, y: 4 }),
    ).toEqual({ x: 12, y: 26 });
});

it('keeps the grabbed point under the cursor across simultaneous zoom and pan', () => {
    const rect = { left: 40, top: 20, width: 1200, height: 800 };
    const start = { x: 340, y: 220 };
    const from = { x: -200, y: -100, zoom: 0.5 };
    const to = { x: -700, y: -400, zoom: 1 };
    expect(zoomedNodeDragWorldDelta(start, { clientX: 340, clientY: 220 }, from, to, rect, null))
        .toEqual({ dx: 0, dy: 0 });
    expect(zoomedNodeDragWorldDelta(start, { clientX: 355, clientY: 218 }, from, to, rect, null))
        .toEqual({ dx: 15, dy: -2 });
});

it('maps a uniform delta and uses the snapped anchor for chrome', () => {
    const start = new Map([
        ['a', { x: 0, y: 0 }],
        ['b', { x: 40, y: 10 }],
    ]);
    const next = mapPositionsByDelta(start, 20, 8);
    expect(next.get('b')).toEqual({ x: 60, y: 18 });
    const snapped = new Map(next);
    snapped.set('a', { x: 16, y: 8 });
    expect(chromeDeltaFromSnappedPositions(start, snapped, 20, 8)).toEqual({ x: 16, y: 8 });
});

it('applies snap offset to downstream follow members', () => {
    const start = new Map([
        ['root', { x: 10, y: 10 }],
        ['child', { x: 110, y: 10 }],
    ]);
    const follow = followPositionsWithSnapOffset({
        startPositions: start,
        rootId: 'root',
        fallbackRoot: { x: 10, y: 10 },
        deltaX: 50,
        deltaY: 0,
        snappedRoot: { x: 40, y: 10 },
    });
    expect(follow.get('root')).toEqual({ x: 40, y: 10 });
    expect(follow.get('child')).toEqual({ x: 140, y: 10 });
});

it('keeps will-change and snap cadence thresholds', () => {
    expect(shouldSkipMultiNodeWillChange(6)).toBe(false);
    expect(shouldSkipMultiNodeWillChange(7)).toBe(true);
    expect(shouldSetDownstreamFollowWillChange(30)).toBe(true);
    expect(shouldSetDownstreamFollowWillChange(31)).toBe(false);
    expect(shouldRunNodeSnapThisFrame(0, 15)).toBe(false);
    expect(shouldRunNodeSnapThisFrame(0, 16)).toBe(true);
    expect(shouldDeferNodeDragEdgeUpdate(0, 15)).toBe(true);
    expect(shouldDeferNodeDragEdgeUpdate(0, 16)).toBe(false);
    expect(dragMarkKeyFromIds(['b', 'a'])).toBe('a,b');
});

it('uses the multi-select set for drag visibility and prefers the first non-empty connection list', () => {
    expect(nodeDragVisibilityIds(new Set(['a']), 'a')).toEqual(['a']);
    expect([...nodeDragVisibilityIds(new Set(['a', 'b']), 'a')].sort()).toEqual(['a', 'b']);
    expect(pickConnectionsPreferNonEmpty([1, 2], [3])).toEqual([1, 2]);
    expect(pickConnectionsPreferNonEmpty([], [3])).toEqual([3]);
    expect(pickConnectionsPreferNonEmpty(null, [3])).toEqual([3]);
});

it('uses frozen world-per-screen for multi-node live delta', () => {
    const fallback = () => ({ x: 99, y: 99 });
    expect(
        resolveMultiNodeWorldDelta({
            frozenWorldPerScreenX: 2,
            frozenWorldPerScreenY: 0.5,
            screenDelta: { x: 10, y: 8 },
            fallbackWorld: fallback,
        }),
    ).toEqual({ x: 20, y: 4 });
    expect(
        resolveMultiNodeWorldDelta({
            screenDelta: { x: 10, y: 8 },
            fallbackWorld: fallback,
        }),
    ).toEqual({ x: 99, y: 99 });
});

it('writes unrounded live drag transforms so the node stays on the pointer', () => {
    const el = { style: { transform: '' } } as HTMLElement;
    applyNodeDragLiveDom(el, 10.6, 20.4);
    expect(el.style.transform).toBe('translate3d(10.6px, 20.4px, 0)');
});

it('prefers live positions over DOM and skips missing nodes', () => {
    const start = collectMultiNodeDragStartPositions({
        ids: ['a', 'b', 'missing'],
        getNode: (id) => (id === 'a' ? { x: 1, y: 1 } : id === 'b' ? { x: 2, y: 2 } : undefined),
        getLive: (id) => (id === 'a' ? { x: 40, y: 10 } : null),
        readDom: (_id, fallback) => ({ x: fallback.x + 100, y: fallback.y + 100 }),
    });
    expect(start.get('a')).toEqual({ x: 40, y: 10 });
    expect(start.get('b')).toEqual({ x: 102, y: 102 });
    expect(start.has('missing')).toBe(false);
});

it('skips will-change when the multi-node set is over the layer budget', () => {
    const el = { style: { willChange: '' } } as HTMLElement;
    applyMultiNodeDragWillChange([el], true);
    expect(el.style.willChange).toBe('');
    applyMultiNodeDragWillChange([el], false);
    expect(el.style.willChange).toBe('transform');
});

function fakeNodeEl(id: string, connected = true): HTMLElement {
    return {
        isConnected: connected,
        style: { transform: '', willChange: '' },
        getAttribute: (name: string) => (name === 'data-node-id' ? id : null),
    } as unknown as HTMLElement;
}

it('reuses a live cached node, re-queries stale cache, and skips will-change when told', () => {
    const live = fakeNodeEl('a');
    const queried = fakeNodeEl('b');
    const stale = fakeNodeEl('b', false);
    const elements = new Map<string, HTMLElement>([
        ['a', live],
        ['b', stale],
    ]);
    const queriedIds: string[] = [];
    writeMultiNodeDragLiveDom({
        pending: new Map([
            ['a', { x: 10.6, y: 2.4 }],
            ['b', { x: 8, y: 9 }],
        ]),
        elements,
        skipWillChange: true,
        queryElement: (id) => {
            queriedIds.push(id);
            return id === 'b' ? queried : null;
        },
    });
    expect(queriedIds).toEqual(['b']);
    expect(live.style.transform).toBe('translate3d(10.6px, 2.4px, 0)');
    expect(live.style.willChange).toBe('');
    expect(queried.style.transform).toBe('translate3d(8px, 9px, 0)');
    expect(queried.style.willChange).toBe('');
    expect(elements.get('b')).toBe(queried);
});

it('sets will-change only when a stale cache entry is replaced', () => {
    const queried = fakeNodeEl('a');
    writeMultiNodeDragLiveDom({
        pending: new Map([['a', { x: 1, y: 2 }]]),
        elements: new Map(),
        skipWillChange: false,
        queryElement: () => queried,
    });
    expect(queried.style.willChange).toBe('transform');
});
