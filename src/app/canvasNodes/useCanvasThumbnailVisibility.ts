import { useMemo, useRef } from 'react';
import type { CanvasNode } from '../../types';
import { useOssThumbViewportScheduler } from '../../hooks/useOssThumbViewportScheduler';

type Retention = {
    nodes: CanvasNode[];
    forceIncludeNodeIds: ReadonlySet<string>;
    selectedNodeIds: ReadonlySet<string>;
    dragNodeId: string | null;
    resizingNodeId: string | null;
};

export function collectThumbnailForceVisibleIds({ nodes, forceIncludeNodeIds, selectedNodeIds, dragNodeId, resizingNodeId }: Retention, previous?: Set<string>) {
    const ids = new Set(forceIncludeNodeIds);
    selectedNodeIds.forEach(id => ids.add(id));
    if (dragNodeId) ids.add(dragNodeId);
    if (resizingNodeId) ids.add(resizingNodeId);
    for (const node of nodes) if (node.isGenerating) ids.add(node.id);
    // 来源数组或 Set 换引用不代表保留范围改变，避免把更新传给整张缩略图分区。
    return previous && previous.size === ids.size && [...ids].every(id => previous.has(id)) ? previous : ids;
}

type Options = Omit<Parameters<typeof useOssThumbViewportScheduler>[0], 'forceVisibleNodeIds'> & Retention;

/** 缩略图驻留与节点挂载分开；预加载时序仍由原调度器负责。 */
export function useCanvasThumbnailVisibility(options: Options) {
    const { nodes, forceIncludeNodeIds, selectedNodeIds, dragNodeId, resizingNodeId } = options;
    const previousIds = useRef<Set<string>>();
    const forceVisibleNodeIds = useMemo(() => {
        const ids = collectThumbnailForceVisibleIds(options, previousIds.current);
        previousIds.current = ids;
        return ids;
    },
        [nodes, forceIncludeNodeIds, selectedNodeIds, dragNodeId, resizingNodeId]);
    return useOssThumbViewportScheduler({ ...options, forceVisibleNodeIds });
}
