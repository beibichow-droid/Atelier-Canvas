import type { CanvasNode } from '../../types';

type NodeIndex = { nodes: CanvasNode[]; byId: Map<string, CanvasNode>; firstById: Map<string, CanvasNode> };
const indexes = new WeakMap<CanvasNode[], NodeIndex>();

/** 按不可变文档数组共享派生索引；调用方不得修改索引 Map。 */
export function createCanvasNodeIndex(nodes: CanvasNode[]): NodeIndex {
    const existing = indexes.get(nodes);
    if (existing) return existing;
    const byId = new Map<string, CanvasNode>();
    let firstById = byId;
    for (const node of nodes) {
        const id = node.id;
        // 仅在异常重复 ID 时分配兼容索引，分别保留 Map 与 Array.find 原有语义。
        if (byId.has(id) && firstById === byId) firstById = new Map(byId);
        if (!firstById.has(id)) firstById.set(id, node);
        byId.set(id, node);
    }
    const index = { nodes, byId, firstById };
    indexes.set(nodes, index);
    return index;
}
export type CanvasNodeIndex = ReturnType<typeof createCanvasNodeIndex>;

export function resolveCanvasNodeIndex(nodes: CanvasNode[], index?: CanvasNodeIndex) {
    return index?.nodes === nodes ? index.byId : createCanvasNodeIndex(nodes).byId;
}

/** 连线无 DOM 时使用文档几何；保留 Array.find 的首个匹配与默认尺寸规则。 */
export function getCanvasNodeLayoutFallback(nodes: CanvasNode[], nodeId: string) {
    const node = createCanvasNodeIndex(nodes).firstById.get(nodeId);
    if (!node) return null;
    return { x: node.x, y: node.y, width: node.width > 0 ? node.width : 260, height: node.height > 0 ? node.height : 260 };
}