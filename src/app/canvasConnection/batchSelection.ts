import type { CanvasNode } from '../../types';
import { computeBatchSelectionBounds, filterBatchForwardSourceNodes, type BatchSelectionBounds } from '../../utils/batchConnectionSelection';

/** Document selection policy. DOM pointer projection and interaction state stay in the host. */
export function selectBatchConnectionBounds(nodes: CanvasNode[], ids: readonly string[]) {
  if (ids.length < 2) return null;
  const selectedIds = new Set(ids), selected = nodes.filter(node => selectedIds.has(node.id));
  if (selected.length < 2) return null;
  return { bounds: computeBatchSelectionBounds(selected) };
}

export function batchConnectionMode(bounds: BatchSelectionBounds | null, mouseWorldX?: number) {
  return bounds && (mouseWorldX ?? bounds.centerX) < bounds.centerX ? 'reverse' : 'forward';
}

export function selectBoxBatchSourceIds(nodes: CanvasNode[], selectedIds: ReadonlySet<string>, visible: boolean) {
  if (!visible || selectedIds.size < 2) return null;
  const selected = nodes.filter(node => selectedIds.has(node.id));
  // Keep document order while protecting preview edge keys from transient duplicate IDs.
  const ids = [...new Set(filterBatchForwardSourceNodes(selected).map(node => node.id))];
  return ids.length >= 2 ? ids : null;
}
