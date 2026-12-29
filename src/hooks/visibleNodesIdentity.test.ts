import { expect, it } from 'vitest';
import { retainCanvasNodeIdList } from '../app/nodeServices/canvasNodeDocumentProjection';
import { retainVisibleNodesIdentity, visibleNodesQualitySignature } from './visibleNodesIdentity';

it('reuses id set and quality map when only node payloads would have changed', () => {
    const ids = new Set(['a', 'b', 'c']);
    const quality = new Map([['a', 'high'], ['b', 'low'], ['c', 'low']]);
    const signature = visibleNodesQualitySignature(quality);
    const first = retainVisibleNodesIdentity(null, ids, quality, signature);
    const progressIds = new Set(['a', 'b', 'c']);
    const progressQuality = new Map([['a', 'high'], ['b', 'low'], ['c', 'low']]);
    const next = retainVisibleNodesIdentity(first, progressIds, progressQuality, visibleNodesQualitySignature(progressQuality));
    expect(next.visibleNodeIds).toBe(first.visibleNodeIds);
    expect(next.nodeQualityMap).toBe(first.nodeQualityMap);
    expect(next.signature).toBe(signature);
});

it('keeps the id set when quality changes but membership does not', () => {
    const ids = new Set(['a', 'b']);
    const low = new Map([['a', 'low'], ['b', 'low']]);
    const first = retainVisibleNodesIdentity(null, ids, low, visibleNodesQualitySignature(low));
    const high = new Map([['a', 'high'], ['b', 'low']]);
    const next = retainVisibleNodesIdentity(first, new Set(['b', 'a']), high, visibleNodesQualitySignature(high));
    expect(next.visibleNodeIds).toBe(first.visibleNodeIds);
    expect(next.nodeQualityMap).toBe(high);
});

it('allocates a new id set when membership changes', () => {
    const first = retainVisibleNodesIdentity(null, new Set(['a', 'b']), new Map([['a', 'low'], ['b', 'low']]), 'ab');
    const next = retainVisibleNodesIdentity(first, new Set(['a']), new Map([['a', 'low']]), 'a');
    expect(next.visibleNodeIds).not.toBe(first.visibleNodeIds);
    expect([...next.visibleNodeIds]).toEqual(['a']);
});

it('keeps list and visibility bags across a progress-only document patch', () => {
    const a = { id: 'a' }, b = { id: 'b' };
    const ids = retainCanvasNodeIdList(null, [a, b]);
    const quality = new Map([['a', 'low'], ['b', 'low']]);
    const visible = retainVisibleNodesIdentity(null, new Set(['a', 'b']), quality, visibleNodesQualitySignature(quality));
    const patched = [{ ...a }, b];
    const nextIds = retainCanvasNodeIdList(ids, patched);
    const nextVisible = retainVisibleNodesIdentity(
        visible,
        new Set(['a', 'b']),
        new Map([['a', 'low'], ['b', 'low']]),
        visibleNodesQualitySignature(quality),
    );
    expect(nextIds).toBe(ids);
    expect(nextVisible.visibleNodeIds).toBe(visible.visibleNodeIds);
    expect(nextVisible.nodeQualityMap).toBe(visible.nodeQualityMap);
});
