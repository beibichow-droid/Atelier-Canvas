import type { Connection } from '../types';

export type SingleNodeConnectionFocusContext = {
    selectedNodeId: string | null;
    selectedNodeIds: ReadonlySet<string>;
};

/** 仅在严格单选节点时聚焦其入线/出线；多选与未选中保持原挂载集合。 */
export function filterConnectionsForSingleNodeFocus(
    connections: Connection[],
    context: SingleNodeConnectionFocusContext,
): Connection[] {
    const focusNodeId = context.selectedNodeId;
    if (
        !focusNodeId ||
        context.selectedNodeIds.size !== 1 ||
        !context.selectedNodeIds.has(focusNodeId)
    ) {
        return connections;
    }
    return connections.filter(
        (connection) =>
            connection.from === focusNodeId ||
            connection.to === focusNodeId,
    );
}
