import type { SafeCanvasAgentState } from './canvasAgentBridgeState';

export type CanvasAgentStateScope = 'overview' | 'selection' | 'viewport' | 'all' | 'lineage';

export type CanvasAgentStateQuery = {
  scope?: CanvasAgentStateScope;
  nodeIds?: string[];
  includeConnections?: boolean;
  sinceVersion?: number;
  /** For lineage scope, limits upstream/downstream traversal from nodeIds or selection. */
  maxHops?: number;
};

function countByType(state: SafeCanvasAgentState): Record<string, number> {
  return state.nodes.reduce<Record<string, number>>((counts, node) => {
    counts[node.type] = (counts[node.type] ?? 0) + 1;
    return counts;
  }, {});
}

function baseOverview(state: SafeCanvasAgentState) {
  const runningCount = state.generationTasks?.filter((task) => task.status === 'running').length ?? 0;
  const errorCount = state.generationTasks?.filter((task) => task.status === 'error').length ?? 0;
  return {
    ok: true as const,
    version: state.version,
    stateVersion: state.stateVersion,
    updatedAt: state.updatedAt,
    projectName: state.projectName,
    view: state.view,
    selectedNodeId: state.selectedNodeId,
    selectedNodeIds: state.selectedNodeIds,
    nodeCount: state.nodes.length,
    connectionCount: state.connections.length,
    nodeCountsByType: countByType(state),
    viewportNodeCount: state.nodes.filter((node) => node.isInViewport).length,
    runningGenerationCount: runningCount,
    generationErrorCount: errorCount,
    visibleModels: state.visibleModels,
    availableWorkflows: state.availableWorkflows,
    recentChanges: state.recentChanges,
    projectIntelligence: state.projectIntelligence,
  };
}

export function queryCanvasAgentState(
  state: SafeCanvasAgentState,
  query: CanvasAgentStateQuery = {},
): Record<string, unknown> {
  const scope = query.scope ?? 'overview';
  const requestedIds = new Set((query.nodeIds ?? []).map((id) => String(id).trim()).filter(Boolean));
  const selectedIds = new Set(
    state.selectedNodeIds.length > 0
      ? state.selectedNodeIds
      : state.selectedNodeId
        ? [state.selectedNodeId]
        : [],
  );

  const lineageRoots = requestedIds.size > 0 ? requestedIds : selectedIds;
  const lineageNodeIds = new Set<string>();
  const lineageMaxHops = Math.max(1, Math.min(4, Math.floor(Number(query.maxHops) || 2)));
  if (scope === 'lineage' && lineageRoots.size > 0) {
    const adjacency = new Map<string, Set<string>>();
    for (const connection of state.connections) {
      const from = adjacency.get(connection.from) || new Set<string>();
      from.add(connection.to);
      adjacency.set(connection.from, from);
      const to = adjacency.get(connection.to) || new Set<string>();
      to.add(connection.from);
      adjacency.set(connection.to, to);
    }
    let frontier = [...lineageRoots];
    for (const id of frontier) lineageNodeIds.add(id);
    for (let hop = 0; hop < lineageMaxHops && frontier.length > 0; hop += 1) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const neighbor of adjacency.get(id) || []) {
          if (lineageNodeIds.has(neighbor)) continue;
          lineageNodeIds.add(neighbor);
          next.push(neighbor);
        }
      }
      frontier = next;
    }
  }

  const nodes = state.nodes.filter((node) => {
    if (scope === 'lineage') return lineageNodeIds.has(node.id);
    if (requestedIds.size > 0) return requestedIds.has(node.id);
    if (scope === 'selection') return selectedIds.has(node.id);
    if (scope === 'viewport') return node.isInViewport === true;
    if (scope === 'all') return true;
    return false;
  });

  const nodeIdSet = new Set(nodes.map((node) => node.id));
  const includeConnections = query.includeConnections ?? scope !== 'overview';
  const connections = includeConnections
    ? state.connections.filter((connection) =>
        scope === 'lineage'
          ? nodeIdSet.has(connection.from) && nodeIdSet.has(connection.to)
          : nodeIdSet.has(connection.from) || nodeIdSet.has(connection.to),
      )
    : undefined;
  const sinceVersion = Number(query.sinceVersion);
  const recentChanges = Number.isFinite(sinceVersion)
    ? (state.recentChanges ?? []).filter(
        (change) => !Number.isFinite(change.revision) || Number(change.revision) > sinceVersion,
      )
    : state.recentChanges;

  return {
    ...baseOverview(state),
    scope,
    ...(scope === 'lineage' ? { lineageRoots: [...lineageRoots], maxHops: lineageMaxHops } : {}),
    recentChanges,
    ...(scope === 'overview' && requestedIds.size === 0 ? {} : { nodes }),
    ...(connections ? { connections } : {}),
    ...(scope === 'overview' && requestedIds.size === 0
      ? {}
      : {
          generationTasks:
            nodeIdSet.size > 0
              ? (state.generationTasks ?? []).filter((task) => nodeIdSet.has(task.nodeId))
              : state.generationTasks,
        }),
  };
}
