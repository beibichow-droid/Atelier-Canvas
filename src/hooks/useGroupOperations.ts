/**
 * 分组操作 Hook
 * 处理分组的创建、删除、更新、执行等操作
 */

import { useCallback, useRef } from 'react';
import type { NodeGroup, CanvasNode, Connection } from '../types';
import { GROUP_COLORS } from '../types';
import { 
    generateGroupId, 
    generateGroupName, 
    generateCollectionName,
    generateStackCardName,
    calculateGroupBounds,
    ensureGroupMinSize,
    getNodeIdsInsideGroupFrame,
} from '../utils/groupHelpers';
import { planGroupRun, runNodeSequence } from '../utils/groupRunScope';
import {
    isGroupRunning,
    isSelectionRunning,
    setGroupRunning,
    setSelectionRunning,
} from '../utils/runningGroupStore';
import { resolveStackRestoreLayouts } from '../utils/boxSelectStackAnim';

interface UseGroupOperationsParams {
    groups: NodeGroup[];
    setGroups: React.Dispatch<React.SetStateAction<NodeGroup[]>>;
    nodes: CanvasNode[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    connections: Connection[];
    // 执行单个节点的函数（需要从外部传入）
    executeNode?: (nodeId: string) => Promise<void>;
}

export const useGroupOperations = ({
    groups,
    setGroups,
    nodes,
    setNodes,
    connections,
    executeNode,
}: UseGroupOperationsParams) => {
    
    /**
     * 创建新分组
     */
    const createGroup = useCallback((nodeIds: string[], color?: string) => {
        if (nodeIds.length === 0) {
            console.warn('[createGroup] 没有选中任何节点');
            return null;
        }
        
        const frame = ensureGroupMinSize(calculateGroupBounds(nodeIds, nodes));
        const newGroup: NodeGroup = {
            id: generateGroupId(),
            name: generateGroupName(groups),
            color: color || GROUP_COLORS[0],
            nodeIds: [...nodeIds],
            frameX: frame.x,
            frameY: frame.y,
            frameWidth: frame.width,
            frameHeight: frame.height,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };
        
        setGroups(prev => [...prev, newGroup]);
        
        console.log('[createGroup] 创建分组:', newGroup);
        return newGroup;
    }, [groups, nodes, setGroups]);

    /**
     * 收纳：创建折叠分组，组内节点不渲染，仅保留连线与数据；收纳夹出现在指定画布位置并可拖动
     */
    const createCollection = useCallback((nodeIds: string[], name?: string, position?: { x: number; y: number }) => {
        if (nodeIds.length === 0) {
            console.warn('[createCollection] 没有选中任何节点');
            return null;
        }
        const newGroup: NodeGroup = {
            id: generateGroupId(),
            name: name ?? generateCollectionName(groups),
            color: GROUP_COLORS[0],
            nodeIds: [...nodeIds],
            collapsed: true,
            stackMode: 'folder',
            collapsedX: position?.x,
            collapsedY: position?.y,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };
        setGroups(prev => [...prev, newGroup]);
        console.log('[createCollection] 收纳:', newGroup.name, newGroup.nodeIds.length, '个节点');
        return newGroup;
    }, [groups, setGroups]);

    /**
     * 折叠：创建叠卡组，组内节点不渲染，仅保留连线与数据；叠卡出现在指定画布位置并可拖动
     */
    const createStackCard = useCallback((nodeIds: string[], position?: { x: number; y: number }) => {
        if (nodeIds.length < 2) {
            console.warn('[createStackCard] 至少需要 2 个节点');
            return null;
        }
        const selectedNodes = nodes.filter((n) => nodeIds.includes(n.id));
        const stackRestoreLayout = selectedNodes.map((n) => ({
            nodeId: n.id,
            x: n.x,
            y: n.y,
            width: n.width ?? 260,
            height: n.height ?? 200,
        }));

        let cx = position?.x;
        let cy = position?.y;
        if (cx == null || cy == null) {
            const bounds = calculateGroupBounds(nodeIds, nodes);
            cx = bounds.width > 0 ? bounds.x + bounds.width / 2 : 200;
            cy = bounds.height > 0 ? bounds.y + bounds.height / 2 : 200;
        }

        const newGroup: NodeGroup = {
            id: generateGroupId(),
            name: generateStackCardName(groups),
            color: GROUP_COLORS[0],
            nodeIds: [...nodeIds],
            collapsed: true,
            stackMode: 'card',
            collapsedX: cx,
            collapsedY: cy,
            stackRestoreLayout,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };
        const memberIds = new Set(nodeIds);
        setNodes((prev) =>
            prev.map((node) => {
                if (!memberIds.has(node.id)) return node;
                const width = node.width ?? 260;
                const height = node.height ?? 200;
                return { ...node, x: cx - width / 2, y: cy - height / 2 };
            }),
        );
        setGroups((prev) => [...prev, newGroup]);
        console.log('[createStackCard] 折叠:', newGroup.name, newGroup.nodeIds.length, '个节点');
        return newGroup;
    }, [groups, nodes, setGroups, setNodes]);

    /**
     * 更新收纳夹在画布上的位置（拖动后）
     */
    const updateCollectionPosition = useCallback((groupId: string, x: number, y: number) => {
        setGroups((prev) => {
            const group = prev.find((item) => item.id === groupId);
            if (group?.stackMode === 'card' && group.collapsedX != null && group.collapsedY != null) {
                const deltaX = x - group.collapsedX;
                const deltaY = y - group.collapsedY;
                if (deltaX !== 0 || deltaY !== 0) {
                    const memberIds = new Set(group.nodeIds);
                    setNodes((nodesPrev) =>
                        nodesPrev.map((node) =>
                            memberIds.has(node.id)
                                ? { ...node, x: node.x + deltaX, y: node.y + deltaY }
                                : node,
                        ),
                    );
                }
            }
            return prev.map((item) =>
                item.id === groupId ? { ...item, collapsedX: x, collapsedY: y, updatedAt: Date.now() } : item,
            );
        });
    }, [setGroups, setNodes]);

    /**
     * 展开收纳：节点重新显示在收纳夹当前位置，并解除分组（不显示打组框线）
     * 展开时根据收纳夹移动后的位置平移节点，而非回到收纳前的原位置
     */
    const expandCollection = useCallback((groupId: string) => {
        const group = groups.find(g => g.id === groupId);
        if (!group) return;

        const cardX = group.collapsedX;
        const cardY = group.collapsedY;

        if (group.stackMode === 'card' && group.stackRestoreLayout?.length) {
            const layouts = resolveStackRestoreLayouts(
                group,
                nodes,
                cardX != null && cardY != null ? { x: cardX, y: cardY } : undefined,
            );
            const layoutMap = new Map(layouts.map((l) => [l.nodeId, l]));
            setNodes((prev) =>
                prev.map((node) => {
                    const layout = layoutMap.get(node.id);
                    if (!layout) return node;
                    return { ...node, x: layout.x, y: layout.y };
                }),
            );
        } else if (cardX != null && cardY != null) {
            const bounds = calculateGroupBounds(group.nodeIds, nodes);
            const origCenterX = bounds.width > 0 ? bounds.x + bounds.width / 2 : cardX;
            const origCenterY = bounds.height > 0 ? bounds.y + bounds.height / 2 : cardY;
            const deltaX = cardX - origCenterX;
            const deltaY = cardY - origCenterY;

            if (Math.abs(deltaX) > 0.5 || Math.abs(deltaY) > 0.5) {
                const nodeIdSet = new Set(group.nodeIds);
                setNodes(prev => prev.map(node =>
                    nodeIdSet.has(node.id)
                        ? { ...node, x: node.x + deltaX, y: node.y + deltaY }
                        : node
                ));
            }
        }

        setGroups(prev => prev.filter(g => g.id !== groupId));
        console.log('[expandCollection] 展开并解组:', groupId, group.stackMode ?? 'folder');
    }, [groups, nodes, setGroups, setNodes]);
    
    /**
     * 删除分组（解组）
     */
    const deleteGroup = useCallback((groupId: string) => {
        setGroups(prev => prev.filter(g => g.id !== groupId));
        console.log('[deleteGroup] 删除分组:', groupId);
    }, [setGroups]);
    
    /**
     * 更新分组名称
     */
    const updateGroupName = useCallback((groupId: string, name: string) => {
        setGroups(prev => prev.map(g => 
            g.id === groupId 
                ? { ...g, name, updatedAt: Date.now() }
                : g
        ));
    }, [setGroups]);
    
    /**
     * 更新分组颜色
     */
    const updateGroupColor = useCallback((groupId: string, color: string) => {
        setGroups(prev => prev.map(g => 
            g.id === groupId 
                ? { ...g, color, updatedAt: Date.now() }
                : g
        ));
    }, [setGroups]);
    
    /**
     * 切换分组的预览折叠状态（小眼睛按钮）
     */
    const toggleGroupPreviewCollapsed = useCallback((groupId: string) => {
        setGroups(prev => prev.map(g => 
            g.id === groupId 
                ? { ...g, previewCollapsed: !g.previewCollapsed, updatedAt: Date.now() }
                : g
        ));
    }, [setGroups]);
    
    /**
     * 添加节点到分组
     */
    const addNodesToGroup = useCallback((groupId: string, nodeIds: string[]) => {
        setGroups(prev => prev.map(g => {
            if (g.id !== groupId) return g;
            const newNodeIds = [...new Set([...g.nodeIds, ...nodeIds])];
            if (g.collapsed) {
                return { ...g, nodeIds: newNodeIds, updatedAt: Date.now() };
            }
            const frame = ensureGroupMinSize(calculateGroupBounds(newNodeIds, nodes));
            return {
                ...g,
                nodeIds: newNodeIds,
                frameX: frame.x,
                frameY: frame.y,
                frameWidth: frame.width,
                frameHeight: frame.height,
                updatedAt: Date.now(),
            };
        }));
    }, [nodes, setGroups]);
    
    /**
     * 从分组中移除节点
     */
    const removeNodesFromGroup = useCallback((groupId: string, nodeIds: string[]) => {
        setGroups(prev => prev.map(g => {
            if (g.id === groupId) {
                const newNodeIds = g.nodeIds.filter(id => !nodeIds.includes(id));
                return { ...g, nodeIds: newNodeIds, updatedAt: Date.now() };
            }
            return g;
        }).filter(g => g.nodeIds.length > 0)); // 移除空分组
    }, [setGroups]);

    /**
     * 按氛围框范围同步分组成员：框内节点加入，框外节点移出
     * @param positionOverrides 节点拖拽刚结束时的最新坐标（state 尚未更新时使用）
     */
    const syncGroupMembershipByFrame = useCallback((
        positionOverrides?: Map<string, { x: number; y: number }>,
    ) => {
        const effectiveNodes = positionOverrides && positionOverrides.size > 0
            ? nodes.map((n) => {
                const pos = positionOverrides.get(n.id);
                return pos ? { ...n, x: pos.x, y: pos.y } : n;
            })
            : nodes;

        setGroups((prev) =>
            prev
                .map((g) => {
                    if (g.collapsed) return g;
                    const idsInFrame = getNodeIdsInsideGroupFrame(g, effectiveNodes);
                    const hasCustom =
                        g.frameX != null &&
                        g.frameY != null &&
                        g.frameWidth != null &&
                        g.frameHeight != null &&
                        g.frameWidth > 0 &&
                        g.frameHeight > 0;
                    if (!hasCustom) {
                        const merged = [...new Set([...g.nodeIds, ...idsInFrame])];
                        if (
                            merged.length === g.nodeIds.length &&
                            merged.every((id) => g.nodeIds.includes(id))
                        ) {
                            return g;
                        }
                        return { ...g, nodeIds: merged, updatedAt: Date.now() };
                    }
                    const ordered = [
                        ...g.nodeIds.filter((id) => idsInFrame.includes(id)),
                        ...idsInFrame.filter((id) => !g.nodeIds.includes(id)),
                    ];
                    if (
                        ordered.length === g.nodeIds.length &&
                        ordered.every((id, i) => id === g.nodeIds[i])
                    ) {
                        return g;
                    }
                    return { ...g, nodeIds: ordered, updatedAt: Date.now() };
                })
                .filter((g) => g.collapsed || g.nodeIds.length > 0),
        );
    }, [nodes, setGroups]);
    
    const cancelGroupRunRef = useRef(new Set<string>());
    const cancelSelectionRunRef = useRef(false);

    /**
     * 整组执行：跑框内图片/视频生成，以及文本、Agent；引用沿全图连线，不切断组外上游。
     * 再点一次同一组 = 取消排队中的后续节点（已提交的生成不撤回）。
     */
    const executeGroup = useCallback(async (groupId: string) => {
        if (isGroupRunning(groupId)) {
            cancelGroupRunRef.current.add(groupId);
            return;
        }

        const group = groups.find(g => g.id === groupId);
        if (!group) {
            console.warn('[executeGroup] 分组不存在:', groupId);
            return;
        }
        
        if (!executeNode) {
            console.warn('[executeGroup] executeNode 函数未提供');
            return;
        }

        const idsInFrame = getNodeIdsInsideGroupFrame(group, nodes);
        const candidateIds = [
            ...group.nodeIds.filter((id) => idsInFrame.includes(id)),
            ...idsInFrame.filter((id) => !group.nodeIds.includes(id)),
        ];
        const { items } = planGroupRun(candidateIds, nodes, connections);

        if (items.length === 0) {
            console.warn('[executeGroup] 氛围框内没有可执行的图片、视频、文本或 Agent 节点:', group.name);
            return;
        }

        cancelGroupRunRef.current.delete(groupId);
        setGroupRunning(groupId, true);
        try {
            await runNodeSequence(
                items,
                executeNode,
                () => cancelGroupRunRef.current.has(groupId),
                'executeGroup',
            );
        } finally {
            cancelGroupRunRef.current.delete(groupId);
            setGroupRunning(groupId, false);
        }
    }, [groups, nodes, connections, executeNode]);

    /**
     * 框选运行：和整组执行同一条提交顺序，不创建分组。
     * 再点一次 = 取消排队中的后续节点。返回 empty 时调用方提示，不占用视频冻结。
     */
    const executeSelection = useCallback(async (nodeIds: string[]): Promise<'empty' | 'cancelled' | 'done'> => {
        if (isSelectionRunning()) {
            cancelSelectionRunRef.current = true;
            return 'cancelled';
        }
        if (!executeNode) {
            console.warn('[executeSelection] executeNode 函数未提供');
            return 'empty';
        }
        const { items } = planGroupRun(nodeIds, nodes, connections);
        if (items.length === 0) {
            console.warn('[executeSelection] 框选内没有可执行的图片、视频、文本或 Agent 节点');
            return 'empty';
        }
        cancelSelectionRunRef.current = false;
        setSelectionRunning(true);
        try {
            await runNodeSequence(
                items,
                executeNode,
                () => cancelSelectionRunRef.current,
                'executeSelection',
            );
            return 'done';
        } finally {
            cancelSelectionRunRef.current = false;
            setSelectionRunning(false);
        }
    }, [nodes, connections, executeNode]);
    
    /**
     * 移动整个分组（批量移动氛围框范围内的节点）
     */
    const moveGroup = useCallback((groupId: string, deltaX: number, deltaY: number) => {
        const group = groups.find(g => g.id === groupId);
        if (!group) return;

        const idsInFrame = new Set(getNodeIdsInsideGroupFrame(group, nodes));
        
        setNodes(prev => prev.map(node => {
            if (idsInFrame.has(node.id)) {
                return {
                    ...node,
                    x: node.x + deltaX,
                    y: node.y + deltaY,
                };
            }
            return node;
        }));
    }, [groups, nodes, setNodes]);
    
    /**
     * 获取分组的边界框
     */
    const getGroupBounds = useCallback((groupId: string) => {
        const group = groups.find(g => g.id === groupId);
        if (!group) return null;
        
        return calculateGroupBounds(group.nodeIds, nodes);
    }, [groups, nodes]);
    
    return {
        createGroup,
        createCollection,
        createStackCard,
        expandCollection,
        updateCollectionPosition,
        deleteGroup,
        updateGroupName,
        updateGroupColor,
        toggleGroupPreviewCollapsed,
        addNodesToGroup,
        removeNodesFromGroup,
        syncGroupMembershipByFrame,
        executeGroup,
        executeSelection,
        moveGroup,
        getGroupBounds,
    };
};
