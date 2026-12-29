import type { CanvasNode, NodeGroup } from '../../types';
import { getCollapsedGroupCardHalfExtents } from '../../utils/groupHelpers';

/** 后面的收纳卡片优先命中；命中已有成员也不应落入普通分组同步。 */
export function resolveGroupDrop(groups: NodeGroup[], nodes: CanvasNode[], nodeIds: string[], x: number, y: number) {
    if (!nodeIds.length) return { kind: 'none' } as const;
    for (let index = groups.length - 1; index >= 0; index--) {
        const group = groups[index];
        if (!group.collapsed || group.collapsedX == null || group.collapsedY == null) continue;
        const { halfWidth, halfHeight } = getCollapsedGroupCardHalfExtents(group, nodes);
        if (x < group.collapsedX - halfWidth || x > group.collapsedX + halfWidth ||
            y < group.collapsedY - halfHeight || y > group.collapsedY + halfHeight) continue;
        return { kind: 'collect', groupId: group.id, nodeIds: nodeIds.filter(id => !group.nodeIds.includes(id)) } as const;
    }
    return { kind: 'sync' } as const;
}
