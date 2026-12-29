import { expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../types';
import { createCanvasNodeDocumentProjection } from '../../../app/nodeServices/canvasNodeDocumentProjection';
import { nodeToolFlags, type CanvasNodeToolTargets } from '../nodeToolInvalidation';
import { CanvasNodeLayerComponent, areCanvasNodeLayerPropsEqual, type CanvasNodeLayerProps } from '../CanvasNodeLayer';
import { areCanvasNodeSlotPropsEqual, type CanvasNodeSlotProps } from '../CanvasNodeSlot';
import CanvasNodeWrapper, { type CanvasNodeWrapperProps } from '../CanvasNodeWrapper';
import type { ReactElement } from 'react';
// Inspect the actual layer's generated slot props without mounting unrelated media IO.
vi.mock('react', async original => ({ ...await original<typeof import('react')>(), useCallback: (fn: unknown) => fn }));
const empty: CanvasNodeToolTargets = { cropSelectModeNodeId: null, markerModeNodeId: null, doodleDrawingNodeId: null, focusEditAnalyzingNodeId: null };
const fields = Object.keys(empty) as (keyof CanvasNodeToolTargets)[];
it.each(fields)('%s invalidates only old/new owners, not siblings', field => {
  const before = { ...empty, [field]: 'a' }, after = { ...empty, [field]: 'b' };
  expect(nodeToolFlags('a', before)).not.toBe(nodeToolFlags('a', after));
  expect(nodeToolFlags('b', before)).not.toBe(nodeToolFlags('b', after));
  expect(nodeToolFlags('other', before)).toBe(nodeToolFlags('other', after));
});
it('preserves all combinations without collisions or per-node object allocations', () => {
  const seen = new Set<number>();
  for (let mask = 0; mask < 16; mask++) {
    const targets = { ...empty }; fields.forEach((field, i) => { targets[field] = mask & (1 << i) ? 'a' : null; });
    seen.add(nodeToolFlags('a', targets));
  }
  expect(seen.size).toBe(16); expect(nodeToolFlags('a')).toBe(0);
});
it('publishes per-node flags through the actual CanvasNodeLayer and slot comparator', () => {
  const map = new Map(), set = new Set<string>(), nodes = ['a', 'b', 'c'].map(id => ({ id, type: 'novel-input' } as CanvasNode));
  const nodeDocument = createCanvasNodeDocumentProjection();
  nodeDocument.publish(nodes);
  nodeDocument.flush();
  const p: CanvasNodeLayerProps = { nodeIds: nodes.map(n => n.id), nodeDocument, defaultEpoch: {}, downloadAwareEpoch: {}, nodeDirtyVersionMap: map,
    selectedNodeId: null, selectedNodeIds: set, nodeQualityMap: map, visibleNodeIds: set, viewportStates: map,
    connectionDial: null, connectionSignatures: map, connectedNodeIds: set, duplicateBlockedNodeIds: set,
    groupOutputNodeToGroupId: map, expandedGroupNodeToGroupId: map, previewCollapsedNodeIds: set, openDropdownNodeIds: set,
    clipboardPromptReplaceTip: null, promptLibraryState: null, promptLibraryCollapsedState: false, promptLibraryFormState: null,
    rendererRuntimeRef: { current: {} } as CanvasNodeLayerProps['rendererRuntimeRef'], toolTargets: empty };
  const rows = (props: CanvasNodeLayerProps) => (CanvasNodeLayerComponent(props).props.children as Array<ReactElement<CanvasNodeSlotProps> | null>)
    .filter((row): row is ReactElement<CanvasNodeSlotProps> => row != null);
  const next = { ...p, toolTargets: { ...empty, cropSelectModeNodeId: 'b' } };
  expect(areCanvasNodeLayerPropsEqual(p, next)).toBe(false);
  const before = rows(p), after = rows(next);
  expect(after.map(row => row.props.toolFlags)).toEqual([0, 1, 0]);
  expect(after.map((row, i) => areCanvasNodeSlotPropsEqual(before[i].props, row.props))).toEqual([true, false, true]);
});
const compare = (CanvasNodeWrapper as unknown as { compare: (a: CanvasNodeWrapperProps, b: CanvasNodeWrapperProps) => boolean }).compare;
it.each(['isCanvasPanning', 'isNodeDragging'] as const)('tool ownership passes wrapper %s fast path', mode => {
  const p = { node: { id: 'a' }, [mode]: true } as unknown as CanvasNodeWrapperProps;
  expect(compare(p, { ...p, doodleDrawingNodeId: 'a' })).toBe(false);
  expect(compare(p, { ...p, focusEditAnalyzingNodeId: 'a' })).toBe(false);
  expect(compare({ ...p, doodleDrawingNodeId: 'a' }, p)).toBe(false);
  expect(compare({ ...p, focusEditAnalyzingNodeId: 'a' }, p)).toBe(false);
});
