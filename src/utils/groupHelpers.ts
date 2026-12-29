/**
 * 节点组辅助函数
 */

import type { CanvasNode, NodeGroup, Connection } from '../types';
import { lastFiveCoverSize } from './boxSelectStackAnim';
import { pileDisplaySize } from './pileCardFace';

/** 永久分组氛围框默认内边距（padding 20） */
export const GROUP_FRAME_PADDING = 20;
/** 组框最小尺寸（250×250） */
export const GROUP_MIN_SIZE = 250;
/** 框选多选包围框：贴齐选中节点外沿（上下左右重合） */
export const BOX_SELECT_FRAME_PADDING = 0;

export type GroupBox = { x: number; y: number; width: number; height: number };

/** 包围盒不足最小边时从中心向外扩 */
export function ensureGroupMinSize(box: GroupBox, min = GROUP_MIN_SIZE): GroupBox {
    const width = Math.max(box.width, min);
    const height = Math.max(box.height, min);
    return {
        x: box.x - (width - box.width) / 2,
        y: box.y - (height - box.height) / 2,
        width,
        height,
    };
}

/**
 * 计算分组的边界框（包含所有节点）
 * @param padding 默认 {@link GROUP_FRAME_PADDING}；框选 UI 请传 {@link BOX_SELECT_FRAME_PADDING}
 */
export function calculateGroupBounds(
    nodeIds: string[],
    nodes: CanvasNode[],
    padding: number = GROUP_FRAME_PADDING,
): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    const groupNodes = nodes.filter(node => nodeIds.includes(node.id));
    
    if (groupNodes.length === 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
    }
    
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    
    groupNodes.forEach(node => {
        minX = Math.min(minX, node.x);
        minY = Math.min(minY, node.y);
        maxX = Math.max(maxX, node.x + node.width);
        maxY = Math.max(maxY, node.y + node.height);
    });
    
    return {
        x: minX - padding,
        y: minY - padding,
        width: maxX - minX + padding * 2,
        height: maxY - minY + padding * 2,
    };
}

/** 框选多选包围框：贴齐节点外沿，无额外内边距 */
export function calculateBoxSelectBounds(
    nodeIds: string[],
    nodes: CanvasNode[],
): {
    x: number;
    y: number;
    width: number;
    height: number;
} {
    return calculateGroupBounds(nodeIds, nodes, BOX_SELECT_FRAME_PADDING);
}

/** 节点默认尺寸（与画布渲染一致） */
export function getNodeDimensions(node: CanvasNode): { width: number; height: number } {
    return {
        width: node.width ?? 260,
        height: node.height ?? 200,
    };
}

/** 节点整盒是否落在组框内（拖入成组 / 拖出脱离） */
export function isNodeInsideGroupFrame(
    node: CanvasNode,
    frame: { x: number; y: number; width: number; height: number },
): boolean {
    const { width, height } = getNodeDimensions(node);
    return (
        node.x >= frame.x &&
        node.y >= frame.y &&
        node.x + width <= frame.x + frame.width &&
        node.y + height <= frame.y + frame.height
    );
}

/** 根据氛围框范围计算当前应属于该组的节点 id（中心点在框内） */
export function getNodeIdsInsideGroupFrame(group: NodeGroup, nodes: CanvasNode[]): string[] {
    const frame = getGroupFrameBounds(group, nodes);
    if (frame.width <= 0 || frame.height <= 0) return [];
    return nodes.filter((n) => isNodeInsideGroupFrame(n, frame)).map((n) => n.id);
}

/** 分组展示用氛围框：优先自定义 frame，否则由节点包围盒推算 */
export function getGroupFrameBounds(
    group: NodeGroup,
    nodes: CanvasNode[]
): { x: number; y: number; width: number; height: number } {
    const hasCustom =
        group.frameX != null &&
        group.frameY != null &&
        group.frameWidth != null &&
        group.frameHeight != null &&
        group.frameWidth > 0 &&
        group.frameHeight > 0;
    if (hasCustom) {
        return {
            x: group.frameX!,
            y: group.frameY!,
            width: group.frameWidth!,
            height: group.frameHeight!,
        };
    }
    return calculateGroupBounds(group.nodeIds, nodes);
}

/**
 * 拓扑排序 - 按依赖关系排序节点
 * 用于整组执行时确定执行顺序
 */
export function topologicalSort(
    nodeIds: string[],
    connections: Connection[]
): string[] {
    // 构建邻接表和入度表
    const graph = new Map<string, string[]>();
    const inDegree = new Map<string, number>();
    
    // 初始化
    nodeIds.forEach(id => {
        graph.set(id, []);
        inDegree.set(id, 0);
    });
    
    // 只考虑组内的连接
    const groupNodeSet = new Set(nodeIds);
    connections.forEach(conn => {
        if (groupNodeSet.has(conn.from) && groupNodeSet.has(conn.to)) {
            graph.get(conn.from)!.push(conn.to);
            inDegree.set(conn.to, (inDegree.get(conn.to) || 0) + 1);
        }
    });
    
    // Kahn 算法
    const queue: string[] = [];
    const result: string[] = [];
    
    // 找到所有入度为 0 的节点（起始节点）
    inDegree.forEach((degree, nodeId) => {
        if (degree === 0) {
            queue.push(nodeId);
        }
    });
    
    while (queue.length > 0) {
        const current = queue.shift()!;
        result.push(current);
        
        // 减少相邻节点的入度
        const neighbors = graph.get(current) || [];
        neighbors.forEach(neighbor => {
            const newDegree = (inDegree.get(neighbor) || 0) - 1;
            inDegree.set(neighbor, newDegree);
            if (newDegree === 0) {
                queue.push(neighbor);
            }
        });
    }
    
    // 如果有环，返回原始顺序
    if (result.length !== nodeIds.length) {
        console.warn('[topologicalSort] 检测到循环依赖，使用原始顺序');
        return nodeIds;
    }
    
    return result;
}

/**
 * 检查节点是否属于某个分组
 */
export function isNodeInGroup(nodeId: string, group: NodeGroup): boolean {
    return group.nodeIds.includes(nodeId);
}

/**
 * 获取节点所属的所有分组
 */
export function getNodeGroups(nodeId: string, groups: NodeGroup[]): NodeGroup[] {
    return groups.filter(group => isNodeInGroup(nodeId, group));
}

/**
 * 判断给定节点是否全部已在收纳组（collapsed 分组）内
 * 用于：框选时若选中的全是收纳内节点，则不弹出「收纳」入口
 */
export function areAllNodesInCollapsedGroups(nodeIds: string[], groups: NodeGroup[]): boolean {
    if (nodeIds.length === 0) return false;
    const collapsedGroups = groups.filter(g => g.collapsed);
    const collapsedNodeIds = new Set<string>();
    collapsedGroups.forEach(g => g.nodeIds.forEach(id => collapsedNodeIds.add(id)));
    return nodeIds.every(id => collapsedNodeIds.has(id));
}

/**
 * 生成唯一的分组ID
 */
export function generateGroupId(): string {
    return `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/** 收纳夹卡片半宽/半高（与 CollectionFolderLayer 一致，供命中与连线复用） */
export const COLLECTION_FOLDER_HALF_WIDTH = 80;
export const COLLECTION_FOLDER_HALF_HEIGHT = 45;

/** 叠卡默认半宽/半高（260×200 节点） */
export const STACK_CARD_DEFAULT_HALF_WIDTH = 130;
export const STACK_CARD_DEFAULT_HALF_HEIGHT = 100;

/** 叠卡渲染与命中共用尺寸；当前节点优先，缺失节点才回退到展开前布局。 */
export function resolveStackCardSize(
    group: NodeGroup,
    nodes: CanvasNode[],
): { width: number; height: number } {
    const sizes = group.nodeIds
        .map((id) => {
            const node = nodes.find((item) => item.id === id);
            if (node) return pileDisplaySize(node);
            const layout = group.stackRestoreLayout?.find((item) => item.nodeId === id);
            return layout
                ? { width: layout.width, height: layout.height }
                : null;
        })
        .filter((size): size is { width: number; height: number } => Boolean(size));
    if (sizes.length > 0) {
        const cover = lastFiveCoverSize(sizes);
        if (cover.width > 0 && cover.height > 0) {
            return cover;
        }
    }
    return { width: STACK_CARD_DEFAULT_HALF_WIDTH * 2, height: STACK_CARD_DEFAULT_HALF_HEIGHT * 2 };
}

/** 折叠组在画布上的命中/连线半宽半高。 */
export function getCollapsedGroupCardHalfExtents(
    group: NodeGroup,
    nodes: CanvasNode[],
): { halfWidth: number; halfHeight: number } {
    if (group.stackMode === 'card') {
        const { width, height } = resolveStackCardSize(group, nodes);
        return { halfWidth: width / 2, halfHeight: height / 2 };
    }
    return { halfWidth: COLLECTION_FOLDER_HALF_WIDTH, halfHeight: COLLECTION_FOLDER_HALF_HEIGHT };
}

/**
 * 生成默认的叠卡名称（叠卡 1、叠卡 2...）
 */
export function generateStackCardName(existingGroups: NodeGroup[]): string {
    const stacks = existingGroups.filter((g) => g.collapsed && g.stackMode === 'card');
    const numbers = stacks
        .map((g) => {
            const m = g.name.match(/^叠卡\s*(\d+)?$/);
            return m ? (m[1] ? parseInt(m[1], 10) : 1) : 0;
        })
        .filter((n) => n > 0);
    const maxN = numbers.length > 0 ? Math.max(...numbers) : 0;
    return maxN === 0 ? '叠卡 1' : `叠卡 ${maxN + 1}`;
}

/**
 * 生成默认的收纳文件夹名称（收纳 1、收纳 2...）
 */
export function generateCollectionName(existingGroups: NodeGroup[]): string {
    const collapsed = existingGroups.filter(g => g.collapsed);
    const numbers = collapsed
        .map(g => {
            const m = g.name.match(/^收纳\s*(\d+)?$/);
            return m ? (m[1] ? parseInt(m[1], 10) : 1) : 0;
        })
        .filter(n => n > 0);
    const maxN = numbers.length > 0 ? Math.max(...numbers) : 0;
    return maxN === 0 ? '收纳 1' : `收纳 ${maxN + 1}`;
}

/** 展开态组：氛围框内节点 ∪ 已登记 nodeIds（含中心点落在框外的组员，如过高的文字节点） */
export function getConnectableNodeIdsInExpandedGroup(group: NodeGroup, nodes: CanvasNode[]): string[] {
    const inFrame = getNodeIdsInsideGroupFrame(group, nodes);
    const present = new Set(nodes.map((n) => n.id));
    const ids = new Set(inFrame);
    for (const id of group.nodeIds) {
        if (present.has(id)) ids.add(id);
    }
    return Array.from(ids);
}

/** 展开态（非收纳）分组：节点 id → 所属组 id（按氛围框范围，不仅 nodeIds 登记） */
export function buildExpandedGroupNodeToGroupIdMap(
    groups: NodeGroup[],
    nodes: CanvasNode[],
): Map<string, string> {
    const map = new Map<string, string>();
    groups.forEach((g) => {
        if (g.collapsed) return;
        getConnectableNodeIdsInExpandedGroup(g, nodes).forEach((id) => map.set(id, g.id));
    });
    return map;
}

/** 展开态分组氛围框连线端点：output=右侧中点，input=左侧中点 */
export function buildGroupFrameConnectionEndpoints(
    groups: NodeGroup[],
    nodes: CanvasNode[],
): Map<string, { output: { x: number; y: number }; input: { x: number; y: number } }> {
    const map = new Map<string, { output: { x: number; y: number }; input: { x: number; y: number } }>();
    groups.forEach((g) => {
        if (g.collapsed) return;
        const bounds = getGroupFrameBounds(g, nodes);
        const output = { x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 };
        const input = { x: bounds.x, y: bounds.y + bounds.height / 2 };
        getConnectableNodeIdsInExpandedGroup(g, nodes).forEach((id) => map.set(id, { output, input }));
    });
    return map;
}

/** 鼠标世界坐标是否落在某展开组氛围框内 */
export function resolveExpandedGroupIdAtPoint(
    worldX: number,
    worldY: number,
    groups: NodeGroup[],
    nodes: CanvasNode[],
): string | null {
    const outputHoverWidth = 88;
    const outputHoverHalfHeight = 44;
    for (let i = groups.length - 1; i >= 0; i--) {
        const g = groups[i];
        if (g.collapsed) continue;
        const bounds = getGroupFrameBounds(g, nodes);
        const centerY = bounds.y + bounds.height / 2;
        if (
            worldX >= bounds.x &&
            worldX <= bounds.x + bounds.width &&
            worldY >= bounds.y &&
            worldY <= bounds.y + bounds.height
        ) {
            return g.id;
        }
        if (
            worldX >= bounds.x + bounds.width &&
            worldX <= bounds.x + bounds.width + outputHoverWidth &&
            worldY >= centerY - outputHoverHalfHeight &&
            worldY <= centerY + outputHoverHalfHeight
        ) {
            return g.id;
        }
    }
    return null;
}

/** 批量拉线源节点是否恰好为某展开组的全部框内成员（用于组框单线预览） */
export function resolveExpandedGroupIdForMultiConnect(
    sourceIds: string[] | null | undefined,
    groups: NodeGroup[],
    nodes: CanvasNode[],
): string | null {
    if (!sourceIds?.length) return null;
    const sourceSet = new Set(sourceIds);
    for (const g of groups) {
        if (g.collapsed) continue;
        const frameIds = getConnectableNodeIdsInExpandedGroup(g, nodes);
        if (frameIds.length === 0 || frameIds.length !== sourceIds.length) continue;
        if (frameIds.every((id) => sourceSet.has(id))) return g.id;
    }
    return null;
}

/** 批量拉线：展开打组或叠卡折叠组（全量成员匹配） */
export function resolveGroupIdForMultiConnect(
    sourceIds: string[] | null | undefined,
    groups: NodeGroup[],
    nodes: CanvasNode[],
): string | null {
    const expanded = resolveExpandedGroupIdForMultiConnect(sourceIds, groups, nodes);
    if (expanded) return expanded;
    if (!sourceIds?.length) return null;
    const sourceSet = new Set(sourceIds);
    for (const g of groups) {
        if (!g.collapsed || g.stackMode !== 'card') continue;
        const ids = g.nodeIds.filter((id) => nodes.some((n) => n.id === id));
        if (ids.length === 0 || ids.length !== sourceIds.length) continue;
        if (ids.every((id) => sourceSet.has(id))) return g.id;
    }
    return null;
}

/** 叠卡右侧 +：卡片外 gap 8px + 圆钮直径 40px（2.5rem） */
export const STACK_CARD_OUTPUT_PLUS_GAP_PX = 8;
export const STACK_CARD_OUTPUT_PLUS_BTN_PX = 40;
/** @deprecated 保留兼容：gap + 圆钮宽 */
export const STACK_CARD_OUTPUT_PLUS_ZONE_PX = STACK_CARD_OUTPUT_PLUS_GAP_PX + STACK_CARD_OUTPUT_PLUS_BTN_PX;

export function getStackCardOutputAnchorX(collapsedX: number, halfWidth: number): number {
    return collapsedX + halfWidth + STACK_CARD_OUTPUT_PLUS_GAP_PX + STACK_CARD_OUTPUT_PLUS_BTN_PX / 2;
}

/** 折叠组在指定锚点（卡片中心）的连线虚拟端点 */
export function buildCollapsedGroupEndpointsAtAnchor(
    group: NodeGroup,
    nodes: CanvasNode[],
    anchorX: number,
    anchorY: number,
): Map<string, { output: { x: number; y: number }; input: { x: number; y: number } }> {
    const map = new Map<string, { output: { x: number; y: number }; input: { x: number; y: number } }>();
    const virtual: NodeGroup = { ...group, collapsedX: anchorX, collapsedY: anchorY };
    const { halfWidth } = getCollapsedGroupCardHalfExtents(virtual, nodes);
    const output = getGroupOutputConnectAnchor(virtual, nodes);
    const input = { x: anchorX - halfWidth, y: anchorY };
    group.nodeIds.forEach((id) => map.set(id, { output, input }));
    return map;
}

/** 叠卡 / 展开组：组输出连线锚点（世界坐标，右侧中点） */
export function getGroupOutputConnectAnchor(
    group: NodeGroup,
    nodes: CanvasNode[],
): { x: number; y: number } {
    if (
        group.collapsed &&
        group.stackMode === 'card' &&
        group.collapsedX != null &&
        group.collapsedY != null
    ) {
        const { halfWidth } = getCollapsedGroupCardHalfExtents(group, nodes);
        return {
            x: group.collapsedX + halfWidth,
            y: group.collapsedY,
        };
    }
    const bounds = getGroupFrameBounds(group, nodes);
    return { x: bounds.x + bounds.width, y: bounds.y + bounds.height / 2 };
}

/** 折叠叠卡组内节点 → 组 id（用于连线合并展示） */
export function buildCollapsedStackNodeToGroupIdMap(groups: NodeGroup[]): Map<string, string> {
    const map = new Map<string, string>();
    groups.forEach((g) => {
        if (!g.collapsed || g.stackMode !== 'card') return;
        g.nodeIds.forEach((id) => map.set(id, g.id));
    });
    return map;
}

/** 展开组 + 叠卡组：节点 id → 所属可单线输出的组 id */
export function buildGroupOutputNodeToGroupIdMap(
    groups: NodeGroup[],
    nodes: CanvasNode[],
): Map<string, string> {
    const map = buildExpandedGroupNodeToGroupIdMap(groups, nodes);
    buildCollapsedStackNodeToGroupIdMap(groups).forEach((v, k) => map.set(k, v));
    return map;
}

/** 节点是否处于某展开组氛围框内 */
export function isNodeInExpandedGroupFrame(
    nodeId: string,
    groups: NodeGroup[],
    nodes: CanvasNode[],
): boolean {
    return buildExpandedGroupNodeToGroupIdMap(groups, nodes).has(nodeId);
}

/** 将展开组同源多线压缩为一条组输出连接，保留组内源节点列表供下游读取多图 */
export function compactExpandedGroupOutputConnections(
    connections: Connection[],
    expandedGroupNodeToGroupId: Map<string, string>,
): Connection[] {
    const bucketByKey = new Map<string, { index: number; nodeIds: Set<string>; groupId: string }>();
    const output: Connection[] = [];
    let changed = false;

    connections.forEach((conn) => {
        const fromGroupId = conn.fromGroupId || expandedGroupNodeToGroupId.get(conn.from);
        const toGroupId = expandedGroupNodeToGroupId.get(conn.to);
        if (!fromGroupId || fromGroupId === toGroupId) {
            output.push(conn);
            return;
        }

        const inputType = conn.inputType || 'default';
        const key = `${fromGroupId}|${conn.to}|${inputType}`;
        const sourceIds = conn.fromGroupNodeIds?.length ? conn.fromGroupNodeIds : [conn.from];
        const existing = bucketByKey.get(key);
        if (!existing) {
            const nodeIds = new Set(sourceIds);
            bucketByKey.set(key, { index: output.length, nodeIds, groupId: fromGroupId });
            output.push({
                ...conn,
                fromGroupId,
                fromGroupNodeIds: [...nodeIds],
            });
            if (!conn.fromGroupId || !conn.fromGroupNodeIds?.length) changed = true;
            return;
        }

        changed = true;
        sourceIds.forEach((id) => existing.nodeIds.add(id));
        const merged = output[existing.index];
        output[existing.index] = {
            ...merged,
            fromGroupId: existing.groupId,
            fromGroupNodeIds: [...existing.nodeIds],
        };
    });

    if (!changed) {
        const metadataChanged = output.some((conn, idx) => conn !== connections[idx]);
        if (!metadataChanged) return connections;
    }
    return output;
}

/** 组框连接已存在时，按当前组框范围刷新它携带的源节点列表 */
export function syncExpandedGroupOutputConnectionSources(
    connections: Connection[],
    groups: NodeGroup[],
    nodes: CanvasNode[],
): Connection[] {
    let changed = false;
    const next: Connection[] = [];

    connections.forEach((conn) => {
        if (!conn.fromGroupId) {
            next.push(conn);
            return;
        }
        const group = groups.find((g) => g.id === conn.fromGroupId);
        if (!group) {
            // 叠卡/组已解散：保留原边，只摘掉失效的组元数据（Qiaodoumayi Pile：成员锚点连线不删）
            changed = true;
            next.push({ ...conn, fromGroupId: undefined });
            return;
        }
        if (group.collapsed && group.stackMode === 'card') {
            const currentIds = group.nodeIds.filter((id) => id !== conn.to);
            if (currentIds.length === 0) {
                changed = true;
                return;
            }
            const prevIds = conn.fromGroupNodeIds || [];
            const sameIds =
                prevIds.length === currentIds.length &&
                prevIds.every((id, idx) => id === currentIds[idx]);
            if (sameIds && conn.from === currentIds[0]) {
                next.push(conn);
                return;
            }
            changed = true;
            next.push({
                ...conn,
                from: currentIds[0],
                fromGroupNodeIds: currentIds,
            });
            return;
        }
        if (group.collapsed) {
            next.push(conn);
            return;
        }
        const currentIds = getConnectableNodeIdsInExpandedGroup(group, nodes).filter((id) => id !== conn.to);
        if (currentIds.length === 0) {
            changed = true;
            return;
        }
        const prevIds = conn.fromGroupNodeIds || [];
        const sameIds = prevIds.length === currentIds.length && prevIds.every((id, idx) => id === currentIds[idx]);
        if (sameIds && conn.from === currentIds[0]) {
            next.push(conn);
            return;
        }
        changed = true;
        next.push({
            ...conn,
            from: currentIds[0],
            fromGroupNodeIds: currentIds,
        });
    });

    return changed ? next : connections;
}

/**
 * 生成默认的分组名称
 */
export function generateGroupName(existingGroups: NodeGroup[]): string {
    const groupNumbers = existingGroups
        .map(g => {
            const match = g.name.match(/^(?:新组件|新建组)\s*(\d+)?$/);
            return match ? (match[1] ? parseInt(match[1], 10) : 1) : 0;
        })
        .filter(n => n > 0);
    
    const maxNumber = groupNumbers.length > 0 ? Math.max(...groupNumbers) : 0;
    return maxNumber === 0 ? '新组件' : `新组件 ${maxNumber + 1}`;
}
