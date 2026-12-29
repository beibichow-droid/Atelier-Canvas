import type { NodeGroup } from '../types';

/**
 * 收纳折叠后组内节点不再渲染，但坐标仍留在原处；框选/Alt 框选命中检测应跳过这些节点，
 * 否则移动收纳夹后在新区域框选仍会圈到旧位置的「幽灵」节点。
 */
export function getNodeIdsInCollapsedStorage(groups: NodeGroup[] | undefined | null): Set<string> {
    const out = new Set<string>();
    if (!groups?.length) return out;
    for (const g of groups) {
        if (g.collapsed && g.nodeIds?.length) {
            for (const id of g.nodeIds) out.add(id);
        }
    }
    return out;
}
