import { expect, it } from 'vitest';
import { keepsBatchConnectionPreview, shouldClearBatchPreview, type BatchConnectionMenu } from './batchConnectionLifecycle';

it.each([{ sourceNodeIds: ['a', 'b'] }, { sourceNodeId: 'a' }, { targetNodeId: 'b' }])('keeps a visible sticky anchored menu: %j', anchor => {
  expect(keepsBatchConnectionPreview({ visible: true, stickyConnectionMenu: true, ...anchor })).toBe(true);
});
it.each([
  { visible: false, stickyConnectionMenu: true, sourceNodeId: 'a' },
  { visible: true, stickyConnectionMenu: false, sourceNodeId: 'a' },
  { visible: true, stickyConnectionMenu: true, sourceNodeIds: [] },
] satisfies BatchConnectionMenu[])('does not keep an inactive/unanchored menu: %j', menu => {
  expect(keepsBatchConnectionPreview(menu)).toBe(false);
});
it('ordinary box-plus wires are not cleared merely because Shift is up', () => {
  expect(shouldClearBatchPreview(false, false, false, false)).toBe(false);
  expect(shouldClearBatchPreview(false, true, false, false)).toBe(false);
  expect(shouldClearBatchPreview(true, true, false, false)).toBe(false);
});
it('clears on the Shift release edge or an empty selection', () => {
  expect(shouldClearBatchPreview(true, false, false, false)).toBe(true);
  expect(shouldClearBatchPreview(false, false, true, false)).toBe(true);
  expect(shouldClearBatchPreview(true, true, true, false)).toBe(true);
});
it('sticky anchored menus keep previews through release and deselection', () => {
  expect(shouldClearBatchPreview(true, false, true, true)).toBe(false);
  expect(shouldClearBatchPreview(false, false, true, true)).toBe(false);
});
