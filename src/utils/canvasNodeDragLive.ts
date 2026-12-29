/**
 * 节点拖拽中的实时世界坐标。
 *
 * 拖拽热路径直接更新 DOM，React state 只在 mouseup 时提交。生成任务完成、
 * 图片/视频加载或 ResizeObserver 更新都可能让节点在拖拽中重渲染；节点外壳
 * 必须优先读取这里的坐标，避免用尚未提交的 node.x/y 把节点拉回旧位置。
 */
const livePositions = new Map<string, { x: number; y: number }>();
const livePositionListeners = new Set<() => void>();
let sessionRevision = 0;

function notifyLivePositionListeners(): void {
    if (livePositionListeners.size === 0) return;
    livePositionListeners.forEach((cb) => cb());
}

export function subscribeCanvasNodeDragLive(listener: () => void): () => void {
    livePositionListeners.add(listener);
    return () => {
        livePositionListeners.delete(listener);
    };
}

/**
 * 画布任务回填在交互结束后还会经过 startTransition、媒体 load 和 ResizeObserver。
 * canvasDragState 将“完全静止”定义为 200ms，这里略多留一帧余量再撤销最终坐标保护。
 */
export const CANVAS_NODE_DRAG_RELEASE_SETTLE_MS = 220;

export function setCanvasNodeDragLivePosition(nodeId: string, x: number, y: number): void {
    const prev = livePositions.get(nodeId);
    if (prev && prev.x === x && prev.y === y) return;
    livePositions.set(nodeId, { x, y });
    notifyLivePositionListeners();
}

export function getCanvasNodeDragLivePosition(nodeId: string): { x: number; y: number } | null {
    return livePositions.get(nodeId) ?? null;
}

/** 拖动中或松手 settle 窗口内 Map 非空；外部 settled 事件不得清空。 */
export function hasCanvasNodeDragLivePositions(): boolean {
    return livePositions.size > 0;
}

export function clearCanvasNodeDragLivePositions(): void {
    sessionRevision += 1;
    if (livePositions.size === 0) return;
    livePositions.clear();
    notifyLivePositionListeners();
}

/**
 * 松手后先跨过两个渲染帧，再覆盖完整的 200ms 交互静止窗口，
 * 最后用已确认的释放坐标对齐 React/DOM 并清理。
 *
 * API 完成态、缩略图和媒体尺寸回填可能在 notifyCanvasInteractionEnded 后才提交。
 * 若 mouseup 同帧就清 live，包围框会使用新 state，而节点外壳可能被延迟 render
 * 或旧 nodesRef 写回旧位置。新拖动会通过 clear() 提升 revision，使旧清理任务失效。
 */
export function settleCanvasNodeDragLivePositions(
    nodeIds: Iterable<string>,
    onBeforeClear: () => void,
): () => void {
    const ids = Array.from(nodeIds);
    if (ids.length === 0) return () => {};
    const revision = sessionRevision;
    let cancelled = false;
    let frame: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clearOwnPositions = () => {
        if (revision !== sessionRevision) return;
        let removed = false;
        ids.forEach((id) => {
            if (livePositions.delete(id)) removed = true;
        });
        if (removed) notifyLivePositionListeners();
    };
    const schedule =
        typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0) as unknown as number;

    frame = schedule(() => {
        frame = null;
        if (cancelled || revision !== sessionRevision) return;
        frame = schedule(() => {
            frame = null;
            if (cancelled || revision !== sessionRevision) return;
            timer = setTimeout(() => {
                timer = null;
                if (cancelled || revision !== sessionRevision) return;
                // 回填异常也不能永久留下 live；回调若开启新拖动则不清新会话。
                try { onBeforeClear(); } finally { clearOwnPositions(); }
            }, CANVAS_NODE_DRAG_RELEASE_SETTLE_MS);
        });
    });
    return () => {
        cancelled = true;
        if (frame !== null) {
            if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
            else clearTimeout(frame);
        }
        if (timer !== null) clearTimeout(timer);
        frame = timer = null;
        clearOwnPositions();
    };
}
