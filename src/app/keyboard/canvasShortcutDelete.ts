export function decideCanvasShortcutDeleteTarget(p: {
    selectedConnectionId: string | null;
    selectedGroupId: string | null;
    canDeleteCollapsedStack: boolean;
    groupIsCollapsedStackCard: boolean;
    selectedNodeId: string | null;
    selectedNodeIdsCount: number;
}): 'connection' | 'collapsed-stack' | 'primary-node' | 'multi-nodes' | 'none' {
    if (p.selectedConnectionId) return 'connection';
    if (p.selectedGroupId && p.canDeleteCollapsedStack && p.groupIsCollapsedStackCard) {
        return 'collapsed-stack';
    }
    if (p.selectedNodeId) return 'primary-node';
    if (p.selectedNodeIdsCount > 0) return 'multi-nodes';
    return 'none';
}
