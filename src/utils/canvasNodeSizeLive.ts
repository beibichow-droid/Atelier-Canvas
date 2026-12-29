/**
 * 智适应包边 / 命令式改框期间的实时节点尺寸。
 * 
 * 测到素材像素后先写 DOM，React state 稍后合并。
 * 生成回填、媒体 load、进度条等可能在尺寸提交前触发重渲染；外壳必须优先读这里，
 * 避免用尚未提交的 node.width/height 把框拉回旧尺寸。
 */
const liveSizes = new Map<string, { width: number; height: number }>();
let sessionRevision = 0;

/** 与拖拽 live 坐标 settle 窗口对齐（交互静止 200ms + 余量） */
export const CANVAS_NODE_SIZE_LIVE_SETTLE_MS = 220;

export function setCanvasNodeSizeLive(nodeId: string, width: number, height: number): void {
    if (!(width > 0) || !(height > 0)) return;
    liveSizes.set(nodeId, { width, height });
}

export function getCanvasNodeSizeLive(nodeId: string): { width: number; height: number } | null {
    return liveSizes.get(nodeId) ?? null;
}

export function clearCanvasNodeSizeLive(nodeId?: string): void {
    if (nodeId) {
        liveSizes.delete(nodeId);
        return;
    }
    sessionRevision += 1;
    liveSizes.clear();
}

/**
 * 状态合并后跨两帧 + settle 窗口再清 live，避免延迟 render / 旧 nodesRef
 * 用旧 width/height 覆盖命令式框。新一轮包边会提升 revision 使旧清理失效。
 */
export function settleCanvasNodeSizeLive(
    nodeIds: Iterable<string>,
    onBeforeClear?: () => void,
): void {
    const ids = Array.from(nodeIds);
    if (ids.length === 0) return;
    const revision = sessionRevision;
    const schedule =
        typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (callback: FrameRequestCallback) =>
                  setTimeout(() => callback(Date.now()), 0) as unknown as number;

    schedule(() => {
        schedule(() => {
            if (revision !== sessionRevision) return;
            setTimeout(() => {
                if (revision !== sessionRevision) return;
                onBeforeClear?.();
                if (revision !== sessionRevision) return;
                ids.forEach((id) => liveSizes.delete(id));
            }, CANVAS_NODE_SIZE_LIVE_SETTLE_MS);
        });
    });
}
