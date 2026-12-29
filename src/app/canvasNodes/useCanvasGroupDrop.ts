import { useCallback } from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import { resolveGroupDrop } from './groupDropPlan';
type Options = {
    groups: NodeGroup[]; nodes: CanvasNode[];
    addNodesToGroup: (id: string, nodeIds: string[]) => void;
    syncGroupMembershipByFrame: (positions?: Map<string, { x: number; y: number }>) => void;
};
export function useCanvasGroupDrop({ groups, nodes, addNodesToGroup, syncGroupMembershipByFrame }: Options) {
    return useCallback((x: number, y: number, nodeIds: string[], positions?: Map<string, { x: number; y: number }>) => {
        const plan = resolveGroupDrop(groups, nodes, nodeIds, x, y);
        if (plan.kind === 'collect' && plan.nodeIds.length) addNodesToGroup(plan.groupId, plan.nodeIds);
        if (plan.kind === 'sync') syncGroupMembershipByFrame(positions);
    }, [groups, nodes, addNodesToGroup, syncGroupMembershipByFrame]);
}
