export interface BoxSelectClientPoint {
    x: number;
    y: number;
}

export interface BoxSelectWorldPerScreen {
    x: number;
    y: number;
}

export interface BoxSelectPointerIntent {
    button: number;
    ctrlKey: boolean;
    metaKey: boolean;
}

/**
 * 多选包围框只接管普通左键拖动。
 * Ctrl/Cmd + 左键属于新框选手势，必须继续冒泡给画布，不能误启动整组节点拖动。
 */
export function shouldStartBoxSelectBoundsGroupDrag(intent: BoxSelectPointerIntent): boolean {
    return intent.button === 0 && !intent.ctrlKey && !intent.metaKey;
}

function isFiniteClientPoint(point: BoxSelectClientPoint | null | undefined): point is BoxSelectClientPoint {
    return !!point && Number.isFinite(point.x) && Number.isFinite(point.y);
}

/**
 * qiaodomayi 松手不跳：落库用拖动最后一帧看到的点，不用 mouseup 再算一遍。
 * mouseup 与最后一次 move 差几像素时，重算会让整组闪一下。失焦/合成事件缺坐标时才回退。
 */
export function resolveBoxSelectReleaseClientPoint(
    start: BoxSelectClientPoint,
    pending: BoxSelectClientPoint | null | undefined,
    release?: BoxSelectClientPoint | null,
): BoxSelectClientPoint {
    if (isFiniteClientPoint(pending)) return pending;
    if (isFiniteClientPoint(release)) return release;
    return start;
}

/** 使用拖动开始时冻结的换算比例，避免拖动中 render/zoom 变化重算整段位移。 */
export function boxSelectClientDeltaToWorld(
    start: BoxSelectClientPoint,
    current: BoxSelectClientPoint,
    worldPerScreen: BoxSelectWorldPerScreen,
): BoxSelectClientPoint {
    return {
        x: (current.x - start.x) * worldPerScreen.x,
        y: (current.y - start.y) * worldPerScreen.y,
    };
}
