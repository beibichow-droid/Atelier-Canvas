/**
 * 显示器刷新率检测
 *
 * 用于高刷屏下画布同步：requestAnimationFrame 会随显示器刷新率触发，
 * 但连接线等节流逻辑默认按 60Hz 设计，高刷屏需适配以发挥高帧率优势。
 *
 * 窗口还原 / 主线程卡顿期间 rAF 间隔会变成 30ms+，那是掉帧而不是显示器 30Hz。
 * 实测值慢于 ~48Hz 时一律回退到上次可信值（默认 60Hz），避免把节流锁死在 30fps。
 */

const DEFAULT_FRAME_INTERVAL_MS = 1000 / 60; // 60Hz 默认
const CACHE_DURATION_MS = 5000; // 5 秒后重新采样，适配显示器切换
/** 慢于此视为卡顿，不是显示器刷新率（48Hz ≈ 20.83ms） */
export const MAX_PLAUSIBLE_DISPLAY_INTERVAL_MS = 1000 / 48;
const RESIZE_REMEASURE_DELAY_MS = 400;

let cachedIntervalMs: number | null = null;
let lastMeasureTime = 0;
let measuring = false;
let resizeRemeasureTimer = 0;

export function medianNumbers(values: number[]): number {
    if (values.length === 0) return DEFAULT_FRAME_INTERVAL_MS;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * 把 rAF 采样结果收成可信的显示器帧间隔。
 * 卡顿样本（> ~21ms）不得覆盖已有的 60/120Hz 缓存。
 */
export function sanitizeMeasuredFrameInterval(
    measuredMs: number,
    previousMs: number | null = cachedIntervalMs,
): number {
    const fallback = previousMs ?? DEFAULT_FRAME_INTERVAL_MS;
    if (!Number.isFinite(measuredMs) || measuredMs <= 0) return fallback;
    if (measuredMs > MAX_PLAUSIBLE_DISPLAY_INTERVAL_MS) return fallback;
    return Math.max(4, Math.min(MAX_PLAUSIBLE_DISPLAY_INTERVAL_MS, measuredMs));
}

export function invalidateDisplayRefreshRateCache(): void {
    lastMeasureTime = 0;
}

function isUiBusyForRefreshMeasure(): boolean {
    if (typeof document === 'undefined') return false;
    const body = document.body;
    if (!body) return false;
    return (
        body.classList.contains('canvas-interacting') ||
        body.classList.contains('canvas-panning') ||
        body.classList.contains('canvas-release-settle') ||
        body.classList.contains('canvas-node-dragging')
    );
}

/**
 * 通过 requestAnimationFrame 测量实际显示器帧间隔（毫秒）
 */
function measureDisplayFrameInterval(): Promise<number> {
    return new Promise<number>((resolve) => {
        const samples: number[] = [];
        let lastTime: number | undefined;
        let rafId = 0;

        const sample = (now: number) => {
            // rAF 时间戳代表帧边界；performance.now() 会混入回调排队耗时。
            const delta = lastTime === undefined ? 0 : now - lastTime;
            lastTime = now;
            if (delta > 0 && delta < 100) {
                // 过滤标签页切换后的超长首帧；短卡顿交给 median + sanitize
                samples.push(delta);
            }
            if (samples.length >= 10) {
                cancelAnimationFrame(rafId);
                resolve(Math.round(medianNumbers(samples) * 100) / 100);
            } else {
                rafId = requestAnimationFrame(sample);
            }
        };

        rafId = requestAnimationFrame(sample);
    });
}

/**
 * 获取显示器帧间隔（ms），带缓存
 * 高刷屏（120Hz/144Hz）返回更小值，用于节流逻辑适配
 */
export async function getDisplayFrameIntervalAsync(): Promise<number> {
    const now = Date.now();
    if (cachedIntervalMs !== null && now - lastMeasureTime < CACHE_DURATION_MS) {
        return cachedIntervalMs;
    }
    if (isUiBusyForRefreshMeasure()) {
        return cachedIntervalMs ?? DEFAULT_FRAME_INTERVAL_MS;
    }
    if (measuring) {
        return cachedIntervalMs ?? DEFAULT_FRAME_INTERVAL_MS;
    }
    measuring = true;
    try {
        const measured = await measureDisplayFrameInterval();
        if (isUiBusyForRefreshMeasure()) {
            return cachedIntervalMs ?? DEFAULT_FRAME_INTERVAL_MS;
        }
        cachedIntervalMs = sanitizeMeasuredFrameInterval(measured, cachedIntervalMs);
        lastMeasureTime = Date.now();
        return cachedIntervalMs;
    } finally {
        measuring = false;
    }
}

/**
 * 同步获取显示器帧间隔（ms）
 * 首次调用返回默认 60Hz，后台异步测量后后续调用返回实测值
 */
export function getDisplayFrameInterval(): number {
    if (cachedIntervalMs !== null) {
        return cachedIntervalMs;
    }
    // 异步预热，不阻塞；应用启动后尽早测量，高刷屏下画布能快速适配
    if (typeof requestAnimationFrame !== 'undefined') {
        getDisplayFrameIntervalAsync().then(() => {});
    }
    return DEFAULT_FRAME_INTERVAL_MS;
}

export function __resetDisplayRefreshRateForTest(): void {
    cachedIntervalMs = null;
    lastMeasureTime = 0;
    measuring = false;
}

function scheduleRemeasureAfterResize(): void {
    invalidateDisplayRefreshRateCache();
    if (typeof window === 'undefined') return;
    if (resizeRemeasureTimer) window.clearTimeout(resizeRemeasureTimer);
    resizeRemeasureTimer = window.setTimeout(() => {
        resizeRemeasureTimer = 0;
        getDisplayFrameIntervalAsync().then(() => {});
    }, RESIZE_REMEASURE_DELAY_MS);
}

// 应用启动时预热测量（useCanvasEvents 首次调用会触发，此处提前启动以尽早完成）
if (typeof window !== 'undefined') {
    requestAnimationFrame(() => {
        getDisplayFrameIntervalAsync().then((ms) => {
            if (ms < 14) {
                console.log('[DisplayRefreshRate] 检测到高刷屏，帧间隔约', ms.toFixed(1), 'ms');
            }
        });
    });
    window.addEventListener('resize', scheduleRemeasureAfterResize, { passive: true });
}

/**
 * 使节流间隔适配高刷屏：不超过显示器帧间隔，以充分发挥高帧率
 * @param baseThrottleMs 预设节流值（如 16ms 对应 ~60fps）
 * @returns 适配后的节流值
 */
export function adaptThrottleToDisplay(baseThrottleMs: number): number {
    const frameInterval = getDisplayFrameInterval();
    return Math.min(baseThrottleMs, Math.ceil(frameInterval));
}
