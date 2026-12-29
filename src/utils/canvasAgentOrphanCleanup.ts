import type { CanvasNode, Connection } from '../types';

export const AGENT_ORPHAN_REFERENCE_TYPES = new Set(['input-image', 'preview']);

export function countNodeLinks(nodeId: string, connections: Connection[]): number {
  return connections.filter((c) => c.from === nodeId || c.to === nodeId).length;
}

export function isOrphanReferenceNode(node: CanvasNode, connections: Connection[]): boolean {
  if (!AGENT_ORPHAN_REFERENCE_TYPES.has(node.type)) return false;
  if (node.isGenerating) return false;
  return countNodeLinks(node.id, connections) === 0;
}

export function findOrphanReferenceNodeIds(
  nodes: CanvasNode[],
  connections: Connection[],
  options?: {
    keepNodeIds?: Iterable<string>;
    types?: Set<string>;
  },
): string[] {
  const keep = new Set(options?.keepNodeIds ?? []);
  const types = options?.types ?? AGENT_ORPHAN_REFERENCE_TYPES;
  return nodes
    .filter((n) => types.has(n.type) && !keep.has(n.id))
    .filter((n) => isOrphanReferenceNode(n, connections))
    .map((n) => n.id);
}
