/**
 * 闲置内存清理 - 画布长时间无操作时自动降低内存占用
 * 【Mac 挂机优化】Mac 缩短闲置时间，并清理 Rust 后端缓存与全局懒加载缓存
 */

import { memoryPoolManager } from './memoryPoolManager';
import { getDeviceTierConfig } from './deviceTier';

function getIdleCleanupMs(): number {
    const base = getDeviceTierConfig().idleMemoryCleanupMs;
    try {
        const roots = (window as any).__getCanvasMemoryRoots?.() as { nodes?: unknown[] } | undefined;
        // 空画布：2 分钟即可深度回收（无需等满 4 分钟）
        if (Array.isArray(roots?.nodes) && roots.nodes.length === 0) {
            return Math.min(base, 2 * 60 * 1000);
        }
    } catch {
        /* ignore */
    }
    return base;
}

let IDLE_MS = getIdleCleanupMs();
let idleTimerId: ReturnType<typeof setTimeout> | null = null;
let initialized = false;

async function runCleanup(): Promise<void> {
    try {
        try {
            const { isCanvasViewInteracting, getCanvasPanning, getCanvasZooming } =
                await import('./canvasDragState');
            if (isCanvasViewInteracting() || getCanvasPanning() || getCanvasZooming()) {
                scheduleNext();
                return;
            }
        } catch {
            /* ignore */
        }
        const { sessionMemoryReclaim } = await import('./sessionMemoryReclaim');
        await sessionMemoryReclaim();
        memoryPoolManager.cleanup();
        try {
            const { enterCanvasJsIdleSuspend } = await import('./canvasJsSuspend');
            enterCanvasJsIdleSuspend();
        } catch {
            /* ignore */
        }
        console.log('[IdleMemoryCleanup] 闲置会话回收完成，已切入 JS 深度挂起');
    } catch (e) {
        console.warn('[IdleMemoryCleanup] 清理失败:', e);
    }
    scheduleNext();
}

function scheduleNext(): void {
    if (idleTimerId !== null) clearTimeout(idleTimerId);
    IDLE_MS = getIdleCleanupMs();
    idleTimerId = setTimeout(() => {
        void runCleanup();
    }, IDLE_MS);
}

/**
 * 重置闲置计时器（画布有操作时调用）
 */
export function resetIdleTimer(): void {
    if (!initialized) return;
    scheduleNext();
}

/**
 * 初始化闲置清理：开始计时，并监听画布活动事件
 */
export function initIdleMemoryCleanup(): void {
    if (initialized) return;
    initialized = true;
    window.addEventListener('canvasActivity', resetIdleTimer);
    scheduleNext();
    console.log('[IdleMemoryCleanup] 已启动，闲置', IDLE_MS / 60000, '分钟后自动清理缓存');
}

/**
 * 停止闲置清理
 */
export function stopIdleMemoryCleanup(): void {
    if (idleTimerId !== null) {
        clearTimeout(idleTimerId);
        idleTimerId = null;
    }
    window.removeEventListener('canvasActivity', resetIdleTimer);
    initialized = false;
}
