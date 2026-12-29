/**
 * 画布交互卡死自愈判定（纯函数，便于单测）。
 *
 * 残留 body.canvas-interacting / canvas-node-dragging 会让节点 pointer-events:none，
 * 表现为新建空节点点不中、拖不动。自愈必须发生在下一次 hit-test 之前（pointermove）。
 *
 * WebView 可能在真拖动中误发单帧 buttons=0；若把「残留 class」当成进行中的拖，
 * 松手后的残留永远不会被清掉，用户挪鼠标又刷新看门狗 → 直到重启才好。
 */

export type ReleasedPointerRecoverInput = {
    buttons: number;
    connectionMenuSticky: boolean;
    /** refs 上的真手势，不是残留 class */
    liveGesture: boolean;
    hasBlockingState: boolean;
    /** 正常 mouseup 后的坐标提交/拆 class 正在下一帧收口，不得当成孤儿会话强杀 */
    releaseSettling?: boolean;
    now: number;
    /** 本次「抬起却仍有挡板」观察的起始时间戳；未观察则为 null */
    releasedSince: number | null;
};

export type ReleasedPointerRecoverResult = {
    recover: boolean;
    releasedSince: number | null;
};

/** 真手势中 buttons=0 持续多久才认定为松手残留（避开 WebView 单帧误报） */
export const LIVE_GESTURE_RELEASED_CONFIRM_MS = 80;

export type CanvasRecoveredPointerDown = {
    clientX: number;
    clientY: number;
    expiresAt: number;
};

export type CanvasWatchdogRecoverInput = {
    hasRealGesture: boolean;
    blockingClasses: boolean;
    stale: boolean;
    /** 最近一次原生 pointer/mouse 事件仍报告有物理按键按下 */
    pointerButtonsDown: boolean;
};

/**
 * 看门狗只清理“确定失联”的手势。
 * 用户可以合法地按住节点停留数秒；OSS/API 回填也可能让主线程超过旧的 2.5s 阈值。
 * 只要原生事件仍报告按键按下，就不能仅凭没有 mousemove 强杀有效拖拽。
 */
export function shouldRecoverCanvasWatchdog(input: CanvasWatchdogRecoverInput): boolean {
    if (!input.hasRealGesture) return input.blockingClasses;
    return input.stale && !input.pointerButtonsDown;
}

/** pointerdown 自愈后，只允许紧随其后的同坐标 mousedown 消费恢复令牌。 */
export function isMatchingRecoveredPointerDown(
    recovery: CanvasRecoveredPointerDown | null,
    input: { button: number; clientX: number; clientY: number; now: number },
): boolean {
    return !!(
        recovery &&
        input.button === 0 &&
        input.now <= recovery.expiresAt &&
        Math.abs(input.clientX - recovery.clientX) <= 2 &&
        Math.abs(input.clientY - recovery.clientY) <= 2
    );
}

export function nextReleasedPointerRecover(
    input: ReleasedPointerRecoverInput,
): ReleasedPointerRecoverResult {
    if (input.buttons !== 0) {
        return { recover: false, releasedSince: null };
    }
    if (input.releaseSettling) {
        return { recover: false, releasedSince: null };
    }
    if (input.connectionMenuSticky) {
        return { recover: false, releasedSince: input.releasedSince };
    }
    if (!input.liveGesture && !input.hasBlockingState) {
        return { recover: false, releasedSince: null };
    }
    if (!input.liveGesture) {
        return { recover: true, releasedSince: null };
    }
    const since = input.releasedSince ?? input.now;
    if (input.now - since < LIVE_GESTURE_RELEASED_CONFIRM_MS) {
        return { recover: false, releasedSince: since };
    }
    return { recover: true, releasedSince: null };
}

export function collectCanvasBlockingClassState(
    body: { classList: { contains: (name: string) => boolean } } | null | undefined,
    canvasBg: { classList: { contains: (name: string) => boolean } } | null | undefined,
    opts?: { panning?: boolean; zooming?: boolean; panPending?: boolean },
): boolean {
    if (!body && !canvasBg) return false;
    // #canvas-bg 上所有会让 .node-wrapper pointer-events:none 的 class 都必须列入：
    // 之前漏了 canvas-panning / canvas-local-panning / canvas-minimap-dragging /
    // canvas-box-select-group-dragging，这些由小窗拖视口 / 组拖直挂，松手丢失后
    // 恢复逻辑永远检测不到 → 所有节点点不中、拖不动、框选不了，只能重启画布。
    const viewportInteractingStuck =
        !!canvasBg?.classList.contains('canvas-viewport-interacting') &&
        !opts?.panning &&
        !opts?.zooming;
    return !!(
        body?.classList.contains('canvas-interacting') ||
        body?.classList.contains('canvas-node-dragging') ||
        body?.classList.contains('canvas-box-select-group-dragging') ||
        opts?.panPending ||
        // 兼容热更新/旧版本留下的祖先 class；新路径使用 opts.panPending。
        body?.classList.contains('canvas-pan-pending') ||
        canvasBg?.classList.contains('canvas-node-dragging') ||
        canvasBg?.classList.contains('canvas-local-node-dragging') ||
        canvasBg?.classList.contains('canvas-box-select-group-dragging') ||
        canvasBg?.classList.contains('canvas-panning') ||
        canvasBg?.classList.contains('canvas-local-panning') ||
        canvasBg?.classList.contains('canvas-minimap-dragging') ||
        viewportInteractingStuck
    );
}

/** React 的 canvas-viewport-interacting 卡住（zoom/pan ref 已关但 class 还在） */
export function isStuckViewportInteractingClass(
    canvasBg: { classList: { contains: (name: string) => boolean } } | null | undefined,
    opts: { panning: boolean; zooming: boolean },
): boolean {
    if (!canvasBg) return false;
    return (
        canvasBg.classList.contains('canvas-viewport-interacting') &&
        !opts.panning &&
        !opts.zooming
    );
}

/**
 * 缩放 settle 会先关 zoom ref、再 rAF 才把 React isViewportZooming 打成 false。
 * 这段窗口若仍按 React state 挂 canvas-viewport-interacting，节点 pointer-events:none，
 * 第一下点击会被画布吃掉。class 必须以 live zoom ref 为准。
 */
export function shouldApplyViewportInteractingClass(p: {
    panning: boolean;
    viewPanning: boolean;
    zoomingState: boolean;
    zoomingRef: boolean;
}): boolean {
    return p.panning || p.viewPanning || (p.zoomingState && p.zoomingRef);
}
