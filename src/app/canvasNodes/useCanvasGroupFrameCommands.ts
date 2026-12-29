import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import { getGroupFrameBounds } from '../../utils/groupHelpers';

type Options = { nodes: CanvasNode[]; groups: NodeGroup[]; setGroups: Dispatch<SetStateAction<NodeGroup[]>> };
/** 分组边框冻结与空白区命中；拖拽会话继续由 useGroupDrag 管理。 */
export function useCanvasGroupFrameCommands({ nodes, groups, setGroups }: Options) {
    const freezeGroupFrameIfNeeded = useCallback(
        (groupId: string) => {
            const updatedAt = Date.now();
            setGroups((prev) =>
                prev.map((g) => {
                    if (g.id !== groupId) return g;
                    const hasCustom =
                        g.frameX != null &&
                        g.frameY != null &&
                        g.frameWidth != null &&
                        g.frameHeight != null &&
                        g.frameWidth > 0 &&
                        g.frameHeight > 0;
                    if (hasCustom) return g;
                    const b = getGroupFrameBounds(g, nodes);
                    return {
                        ...g,
                        frameX: b.x,
                        frameY: b.y,
                        frameWidth: b.width,
                        frameHeight: b.height,
                        updatedAt,
                    };
                }),
            );
        },
        [nodes, setGroups],
    );

    const findGroupAtEmptyPoint = useCallback(
        (worldX: number, worldY: number) => {
            for (const g of groups) {
                if (g.collapsed) continue;
                const b = getGroupFrameBounds(g, nodes);
                if (
                    worldX < b.x ||
                    worldX > b.x + b.width ||
                    worldY < b.y ||
                    worldY > b.y + b.height
                ) {
                    continue;
                }
                const onNode = nodes.some((n) => {
                    if (!g.nodeIds.includes(n.id)) return false;
                    const w = n.width ?? 260;
                    const h = n.height ?? 200;
                    return (
                        worldX >= n.x &&
                        worldX <= n.x + w &&
                        worldY >= n.y &&
                        worldY <= n.y + h
                    );
                });
                if (!onNode) return g.id;
            }
            return null;
        },
        [groups, nodes],
    );
    return { freezeGroupFrameIfNeeded, findGroupAtEmptyPoint };
}
