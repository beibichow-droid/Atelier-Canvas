import { expect, it } from 'vitest';
import { advanceNodeDirtyVersions as advance } from '../nodeDirtyVersions';
it('keeps the same map for missing dirty nodes', () => {
  const before = new Map([['a', 3]]);
  expect(advance(before, new Set(['a']), new Set(['missing']))).toBe(before);
});
it('increments only live dirty nodes without changing the input', () => {
  const before = new Map([['a', 3], ['b', 2]]);
  expect([...advance(before, new Set(['a', 'b']), new Set(['b', 'missing']))]).toEqual([['a', 3], ['b', 3]]);
  expect(before.get('b')).toBe(2);
});
it('prunes deleted versions and initializes new nodes', () => {
  expect([...advance(new Map([['old', 3]]), new Set(['new']), new Set(['old', 'new']))]).toEqual([['new', 1]]);
});
it('reuses empty maps and no-op maps', () => {
  const before = new Map<string, number>();
  expect(advance(before, new Set(), new Set())).toBe(before);
});
it('matches the old version-map values across 256 live/dirty combinations', () => {
  for (let live = 0; live < 16; live++) for (let dirty = 0; dirty < 16; dirty++) {
    const ids = ['a', 'b', 'c', 'd'], before = new Map([['a', 1], ['b', 4]]);
    const liveIds = new Set(ids.filter((_, i) => live & (1 << i)));
    const dirtyIds = new Set(ids.filter((_, i) => dirty & (1 << i)));
    const expected = new Map([...before].filter(([id]) => liveIds.has(id)));
    dirtyIds.forEach(id => { if (liveIds.has(id)) expected.set(id, (expected.get(id) || 0) + 1); });
    expect([...advance(before, liveIds, dirtyIds)]).toEqual([...expected]);
  }
});
