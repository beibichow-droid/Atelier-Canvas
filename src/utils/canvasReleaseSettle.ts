/**
 * 画布拖动/平移松手 settle：短时延续 pixelated / 藏 flow，
 * 避免 20+ 张 OSS HTTPS 图与连线动画在同一帧恢复全精度合成导致掉帧。
 *
 * class 挂在 body 上（不用 #canvas-bg.classList）：
 * App 每次 render 会重写 #canvas-bg 的 className，会冲掉 DOM 直写的 settle class。
 *
 * 用法：在移除 canvas-panning / canvas-node-dragging **之前**调用 begin，
 * 保证中间帧始终至少有一类轻绘规则生效。
 */

const SETTLE_CLASS = 'canvas-release-settle';
/** 轻绘保持时长：够盖住 flushSync + deferred 第二帧，又几乎无感 */
const SETTLE_MS = 180;

let settleTimer: ReturnType<typeof setTimeout> | null = null;
let settleRaf: number | null = null;

function clearSettleTimers(): void {
    if (settleTimer != null) {
        clearTimeout(settleTimer);
        settleTimer = null;
    }
    if (settleRaf != null) {
        cancelAnimationFrame(settleRaf);
        settleRaf = null;
    }
}

function endSettle(): void {
    clearSettleTimers();
    if (typeof document === 'undefined') return;
    settleRaf = requestAnimationFrame(() => {
        settleRaf = null;
        document.body.classList.remove(SETTLE_CLASS);
    });
}

export function isCanvasReleaseSettling(): boolean {
    return typeof document !== 'undefined' && document.body.classList.contains(SETTLE_CLASS);
}

/**
 * 开始松手轻绘 settle。可重复调用（拖完立刻再拖会重置计时）。
 */
export function beginCanvasReleaseSettle(_canvasEl?: HTMLElement | null): void {
    if (typeof document === 'undefined') return;

    clearSettleTimers();
    document.body.classList.add(SETTLE_CLASS);

    settleTimer = setTimeout(() => {
        settleTimer = null;
        const ric = (
            window as Window & {
                requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
            }
        ).requestIdleCallback;
        if (typeof ric === 'function') {
            ric(() => endSettle(), { timeout: 100 });
        } else {
            endSettle();
        }
    }, SETTLE_MS);
}

export function cancelCanvasReleaseSettle(_canvasEl?: HTMLElement | null): void {
    clearSettleTimers();
    if (typeof document !== 'undefined') {
        document.body.classList.remove(SETTLE_CLASS);
    }
}
