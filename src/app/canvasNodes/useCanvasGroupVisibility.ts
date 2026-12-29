import { useEffect, useMemo, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import { reuseNodeArray } from './canvasVisibilityHysteresis';

type Options = {
    groups: NodeGroup[];
    visibleNodes: CanvasNode[];
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setFocusRippleNodeId: Dispatch<SetStateAction<string | null>>;
};

/** Folded folders hide nodes after residency. Collapsed stack cards keep members as invisible anchors. */
export function useCanvasGroupVisibility({ groups, visibleNodes, setSelectedNodeIds, setSelectedNodeId, setFocusRippleNodeId }: Options) {
    // 【收纳功能】收纳组内的节点不参与渲染，仅保留连线与数据
    const collectedNodeIds = useMemo(() => {
        const set = new Set<string>();
        groups.forEach(g => {
            if (g.collapsed) g.nodeIds.forEach(id => set.add(id));
        });
        return set;
    }, [groups]);

    // 收纳后：选区与定位余波不得再指向组内节点（直至展开）
    useEffect(() => {
        if (collectedNodeIds.size === 0) return;
        setSelectedNodeIds((prev) => {
            const next = new Set([...prev].filter((id) => !collectedNodeIds.has(id)));
            if (next.size === prev.size && [...prev].every((id) => next.has(id))) return prev;
            return next;
        });
        setSelectedNodeId((prev) => (prev != null && collectedNodeIds.has(prev) ? null : prev));
        setFocusRippleNodeId((prev) => (prev != null && collectedNodeIds.has(prev) ? null : prev));
    }, [collectedNodeIds, setSelectedNodeIds, setSelectedNodeId, setFocusRippleNodeId]);

    // 收纳夹：从画布卸树。叠卡：成员留在树上当隐形锚点，上下游连线不丢端点。
    const folderHiddenNodeIds = useMemo(() => {
        const set = new Set<string>();
        groups.forEach((g) => {
            if (g.collapsed && g.stackMode !== 'card') g.nodeIds.forEach((id) => set.add(id));
        });
        return set;
    }, [groups]);

    const renderedNodes = useMemo(() => {
        if (folderHiddenNodeIds.size === 0) return visibleNodes;
        const seen = new Set<string>();
        const unique: CanvasNode[] = [];
        for (const n of visibleNodes) {
            if (folderHiddenNodeIds.has(n.id) || seen.has(n.id)) continue;
            seen.add(n.id);
            unique.push(n);
        }
        return reuseNodeArray(visibleNodes, unique);
    }, [visibleNodes, folderHiddenNodeIds]);

    // 【分组预览折叠】预先计算所有处于预览折叠状态的组内节点ID
    const previewCollapsedNodeIds = useMemo(() => {
        const set = new Set<string>();
        groups.forEach(group => {
            if (group.previewCollapsed) {
                group.nodeIds.forEach(id => set.add(id));
            }
        });
        return set;
    }, [groups]);

    /** 分组预览折叠（沿用原变量名，供渲染质量 / group-preview-collapsed 等逻辑使用） */
    const previewCollapsedOrCompactNodeIds = previewCollapsedNodeIds;

    return { collectedNodeIds, renderedNodes, previewCollapsedOrCompactNodeIds };
}
