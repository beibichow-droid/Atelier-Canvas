import type { NodeGroup } from '../types';
import { generateGroupId } from './groupHelpers';

export function isCollapsedStackCard(group: NodeGroup | null | undefined): group is NodeGroup {
    return Boolean(group?.collapsed && group.stackMode === 'card');
}

export function buildPileMemberIndex(groups: NodeGroup[] | null | undefined) {
    const membersByPileId = new Map<string, string[]>();
    const pileIdByNodeId = new Map<string, string>();
    for (const group of groups ?? []) {
        if (!isCollapsedStackCard(group)) continue;
        membersByPileId.set(group.id, [...group.nodeIds]);
        for (const id of group.nodeIds) pileIdByNodeId.set(id, group.id);
    }
    return { membersByPileId, pileIdByNodeId };
}

export function isCollapsedStackMember(groups: NodeGroup[] | null | undefined, nodeId: string): boolean {
    return buildPileMemberIndex(groups).pileIdByNodeId.has(nodeId);
}

/** xst：选中叠卡时把隐藏成员一并纳入复制范围 */
export function expandPileCopySelection(params: {
    groups: NodeGroup[] | null | undefined;
    selectedNodeIds: string[];
    selectedGroupId?: string | null;
}): { nodeIds: string[]; groups: NodeGroup[] } {
    const nodeIds = new Set(params.selectedNodeIds.filter(Boolean));
    const copiedGroups: NodeGroup[] = [];
    const selected = params.selectedGroupId
        ? (params.groups ?? []).find((group) => group.id === params.selectedGroupId)
        : undefined;
    if (isCollapsedStackCard(selected) && selected) {
        for (const id of selected.nodeIds) nodeIds.add(id);
        copiedGroups.push(selected);
    }
    return { nodeIds: [...nodeIds], groups: copiedGroups };
}

/** Ost / 删除后：丢掉已删成员；叠卡不足 2 个则解散 */
export function pruneGroupsAfterNodeDeletion(
    groups: NodeGroup[],
    deletedIds: ReadonlySet<string>,
): NodeGroup[] {
    if (!deletedIds.size) return groups;
    let changed = false;
    const next: NodeGroup[] = [];
    for (const group of groups) {
        const nodeIds = group.nodeIds.filter((id) => !deletedIds.has(id));
        if (nodeIds.length === 0 || (isCollapsedStackCard(group) && nodeIds.length < 2)) {
            changed = true;
            continue;
        }
        if (nodeIds.length === group.nodeIds.length) {
            next.push(group);
            continue;
        }
        changed = true;
        const stackRestoreLayout = group.stackRestoreLayout?.filter((item) => !deletedIds.has(item.nodeId));
        next.push({
            ...group,
            nodeIds,
            stackRestoreLayout: stackRestoreLayout?.length ? stackRestoreLayout : undefined,
            updatedAt: Date.now(),
        });
    }
    return changed ? next : groups;
}

/** vst：粘贴时把叠卡 memberIds / 还原布局映射到新 id */
export function remapCopiedStackGroups(
    groups: NodeGroup[] | null | undefined,
    idMap: Map<string, string>,
    offset: { x: number; y: number },
): NodeGroup[] {
    if (!groups?.length) return [];
    const existing = new Set(idMap.values());
    const now = Date.now();
    return groups.flatMap((group) => {
        if (!isCollapsedStackCard(group)) return [];
        const seen = new Set<string>();
        const nodeIds: string[] = [];
        for (const id of group.nodeIds) {
            const mapped = idMap.get(id);
            if (!mapped || !existing.has(mapped) || seen.has(mapped)) continue;
            seen.add(mapped);
            nodeIds.push(mapped);
        }
        if (nodeIds.length < 2) return [];
        const stackRestoreLayout = group.stackRestoreLayout
            ?.map((item) => {
                const nodeId = idMap.get(item.nodeId);
                return nodeId
                    ? { ...item, nodeId, x: item.x + offset.x, y: item.y + offset.y }
                    : null;
            })
            .filter((item): item is NonNullable<typeof item> => Boolean(item));
        return [{
            ...group,
            id: generateGroupId(),
            nodeIds,
            collapsedX: (group.collapsedX ?? 0) + offset.x,
            collapsedY: (group.collapsedY ?? 0) + offset.y,
            stackRestoreLayout,
            createdAt: now,
            updatedAt: now,
        }];
    });
}
