const CANVAS_NODE_FOCUS_EVENT = 'productionNodeFocusRequested';

let pendingIds = new Set<string>();
let coalesceTimer: ReturnType<typeof setTimeout> | null = null;

function flushCanvasNodeFocus(): void {
    coalesceTimer = null;
    const nodeIds = [...pendingIds];
    pendingIds.clear();
    if (!nodeIds.length || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(CANVAS_NODE_FOCUS_EVENT, {
        detail: nodeIds.length === 1 ? { nodeId: nodeIds[0], nodeIds } : { nodeIds },
    }));
}

/** 定位画布节点：生产中心 / Chat 胶囊 / 生成卡共用同一条跳转。 */
export function requestCanvasNodeFocus(nodeId: string): void {
    requestCanvasNodesFocus([nodeId]);
}

/** Agent 连发多张时合并成一次跟随，把这批任务留在侧栏左侧可见区中心。 */
export function requestCanvasNodesFocus(nodeIds: readonly string[]): void {
    if (typeof window === 'undefined') return;
    let added = false;
    for (const raw of nodeIds) {
        const id = String(raw || '').trim();
        if (!id) continue;
        pendingIds.add(id);
        added = true;
    }
    if (!added) return;
    if (coalesceTimer != null) return;
    coalesceTimer = setTimeout(flushCanvasNodeFocus, 80);
}
