/**
 * 画布 JS 长跑挂起 — Tab 隐藏 / 深度闲置时降载
 *
 * 层级：
 *  - none：正常
 *  - hidden：document.hidden，暂停装饰性 RAF / 非必要轮询；不拆完整节点壳（避免切回闪一下）
 *  - idle：长时间无操作（由 idleMemoryCleanup 切入），强制媒体轻壳 + 会话回收后的降载态
 *
 * 不做：不自动 reload（rendererWatchdog 仍保持手动启动）。
 */

export type CanvasJsSuspendLevel = 'none' | 'hidden' | 'idle';

type SuspendListener = (level: CanvasJsSuspendLevel) => void;

let level: CanvasJsSuspendLevel = 'none';
let initialized = false;
const listeners = new Set<SuspendListener>();

function notify(next: CanvasJsSuspendLevel): void {
    if (level === next) return;
    level = next;
    listeners.forEach((cb) => {
        try {
            cb(level);
        } catch (e) {
            console.warn('[CanvasJsSuspend] listener error:', e);
        }
    });
    try {
        window.dispatchEvent(
            new CustomEvent('canvasJsSuspendChange', { detail: { level } }),
        );
    } catch {
        /* ignore */
    }
}

export function getCanvasJsSuspendLevel(): CanvasJsSuspendLevel {
    return level;
}

/** Tab 隐藏或深度闲置 */
export function isCanvasJsSuspended(): boolean {
    return level !== 'none';
}

/** 深度闲置：可强制轻壳 / 拆完整媒体壳 */
export function isCanvasJsIdleSuspended(): boolean {
    return level === 'idle';
}

export function subscribeCanvasJsSuspend(listener: SuspendListener): () => void {
    listeners.add(listener);
    try {
        listener(level);
    } catch {
        /* ignore */
    }
    return () => {
        listeners.delete(listener);
    };
}

/** 闲置回收完成后进入深度挂起 */
export function enterCanvasJsIdleSuspend(): void {
    if (typeof document !== 'undefined' && document.hidden) {
        notify('hidden');
        return;
    }
    notify('idle');
}

function clearSuspendForActivity(): void {
    if (typeof document !== 'undefined' && document.hidden) {
        notify('hidden');
        return;
    }
    notify('none');
}

function bumpIdleTimer(): void {
    void import('./idleMemoryCleanup')
        .then(({ resetIdleTimer }) => resetIdleTimer())
        .catch(() => {});
}

/**
 * 装饰性进度 RAF 是否应暂停（挂起或主线程交互平移由调用方另判 panning）
 */
export function shouldPauseCanvasDecorativeRaf(): boolean {
    if (typeof document !== 'undefined' && document.documentElement.dataset.workspaceSurface === 'browser') {
        return true;
    }
    const studioView = typeof document !== 'undefined' ? document.documentElement.dataset.studioView : undefined;
    if (studioView && studioView !== 'canvas') return true;
    return isCanvasJsSuspended();
}

function syncGenerationPollToVisibility(): void {
    void import('./pollScheduler')
        .then(({ generationPollScheduler }) => {
            if (typeof document !== 'undefined' && document.hidden) {
                generationPollScheduler.pause();
            } else if (generationPollScheduler.isPaused()) {
                generationPollScheduler.resume();
            }
        })
        .catch(() => {});
}

/**
 * 启动可见性 + 活动面监听。与 idleMemoryCleanup 配合：活动重置闲置计时，闲置回收后切入 idle。
 */
export function initCanvasJsSuspend(): void {
    if (initialized || typeof window === 'undefined') return;
    initialized = true;

    const onVisibility = () => {
        if (document.hidden) {
            notify('hidden');
            syncGenerationPollToVisibility();
            // 切后台：只软裁剪屏外解码，不拆完整壳（避免切回闪黑）
            void import('./memoryCacheTrim')
                .then(({ trimMemoryCaches }) =>
                    trimMemoryCaches({
                        keepRatio: 0.55,
                        releaseComponentState: false,
                        releaseOffscreenMedia: true,
                    }),
                )
                .catch(() => {});
            return;
        }
        syncGenerationPollToVisibility();
        clearSuspendForActivity();
        bumpIdleTimer();
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (document.hidden) notify('hidden');
    syncGenerationPollToVisibility();

    const onActivity = () => {
        clearSuspendForActivity();
        bumpIdleTimer();
    };

    window.addEventListener('canvasActivity', onActivity);
    // 扩大活动面：键盘 / 指针也算「在用」，避免只点聊天却被 4min 闲置拆壳
    window.addEventListener('pointerdown', onActivity, { passive: true, capture: true });
    window.addEventListener('keydown', onActivity, { passive: true, capture: true });

    (window as unknown as { __canvasJsSuspend?: unknown }).__canvasJsSuspend = {
        getLevel: getCanvasJsSuspendLevel,
        enterIdle: enterCanvasJsIdleSuspend,
        clear: clearSuspendForActivity,
    };

    console.log('[CanvasJsSuspend] 已启动（hidden / idle 分级挂起）');
}

export function stopCanvasJsSuspend(): void {
    initialized = false;
    notify('none');
    void import('./pollScheduler')
        .then(({ generationPollScheduler }) => generationPollScheduler.resume())
        .catch(() => {});
}
