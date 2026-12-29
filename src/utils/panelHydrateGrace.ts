/**
 * 面板灌盘 / 关闭宽限期：堆可能短暂越过 Moderate 线。
 * 打开时避免 session reclaim 清掉刚要展示的缩略图；
 * 关闭后立刻回画布拖动时，禁止清 NodePool / lazy 缓存 + 阻塞 GC（否则 6 个 Low 节点也会掉到 30~40 帧）。
 */

let graceUntilMs = 0;

export const PANEL_OPEN_GRACE_MS = 15_000;
export const PANEL_CLOSE_GRACE_MS = 25_000;

/** 打开 Chat / 生产历史 / 批量素材等会读盘灌 React 的面板时调用 */
export function markPanelHydrateGrace(durationMs = PANEL_OPEN_GRACE_MS): void {
    const until = Date.now() + Math.max(0, durationMs);
    if (until > graceUntilMs) graceUntilMs = until;
}

export function isPanelHydrateGraceActive(now = Date.now()): boolean {
    return now < graceUntilMs;
}

export function __resetPanelHydrateGraceForTest(): void {
    graceUntilMs = 0;
}
