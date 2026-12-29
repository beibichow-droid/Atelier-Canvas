import { expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { getNodeSizeCache } from '../../hooks/useEdgeSystem';
import { batchConnectionMode, selectBatchConnectionBounds, selectBoxBatchSourceIds } from './batchSelection';
vi.mock('../../hooks/useEdgeSystem', () => ({ getNodeSizeCache: vi.fn() }));
const node = (id: string, x = 0, type: CanvasNode['type'] = 'input-image', content = 'image'): CanvasNode => ({ id, type, content, x, y: 0, width: 20, height: 20 });
it('requires at least two selected document nodes', () => {
  expect(selectBatchConnectionBounds([node('a')], ['a', 'missing'])).toBeNull();
  expect(selectBatchConnectionBounds([node('a'), node('b')], ['a'])).toBeNull();
});
it('preserves document order and filters unsupported or empty image sources', () => {
  const nodes = [node('b'), node('empty', 0, 'input-image', ''), node('a'), node('text', 0, 'text-node', ''), node('unsupported', 0, 'video-input')];
  expect(selectBoxBatchSourceIds(nodes, new Set(nodes.map(n => n.id)), true)).toEqual(['b', 'a', 'text']);
});
it('does not show a batch plus for hidden bounds or fewer than two usable sources', () => {
  expect(selectBoxBatchSourceIds([node('a'), node('b')], new Set(['a', 'b']), false)).toBeNull();
  expect(selectBoxBatchSourceIds([node('a')], new Set(['a', 'missing']), true)).toBeNull();
});
it('deduplicates source IDs before showing batch previews', () => {
  expect(selectBoxBatchSourceIds([node('a'), node('a'), node('b')], new Set(['a', 'b']), true)).toEqual(['a', 'b']);
});
it('uses left for reverse and center/right/no-pointer for forward', () => {
  const selection = selectBatchConnectionBounds([node('a'), node('b', 80)], ['a', 'b'])!;
  expect(selection.bounds!.centerX).toBe(50);
  expect(batchConnectionMode(selection.bounds, 49)).toBe('reverse');
  expect(batchConnectionMode(selection.bounds, 50)).toBe('forward');
  expect(batchConnectionMode(selection.bounds, 100)).toBe('forward');
  expect(batchConnectionMode(selection.bounds)).toBe('forward');
});
it('invalid bounds keep the prior forward fallback', () => {
  expect(selectBatchConnectionBounds([node('a', NaN), node('b')], ['a', 'b'])).toEqual({ bounds: null });
  expect(batchConnectionMode(null, -100)).toBe('forward');
});
it('honors live visual geometry without computing the bounds twice', () => {
  vi.mocked(getNodeSizeCache).mockClear();
  vi.mocked(getNodeSizeCache).mockReturnValue({ x: 100, y: 0, width: 100, height: 100 });
  const selection = selectBatchConnectionBounds([node('a'), node('b')], ['a', 'b'])!;
  expect(batchConnectionMode(selection.bounds, 120)).toBe('reverse');
  expect(getNodeSizeCache).toHaveBeenCalledTimes(2); vi.mocked(getNodeSizeCache).mockReset();
});
