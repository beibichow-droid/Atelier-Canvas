/**
 * 项目管理打开后的短启动期：优先保证画布可拖、可缩放，媒体映射与预载延后。
 */
import { useEffect, useState } from 'react';
import { subscribeCanvasViewInteracting } from './canvasDragState';
import { cleanupExpiredCanvasCaches } from './cleanupExpiredCanvasCaches';

let bootActive = false;
let bootStartedAt = 0;
let bootNodeCount = 0;
let bootOssMode = false;
let interactionHookInstalled = false;

function bootTimeoutMs(): number {
    if (!bootOssMode) {
        return Math.min(1800, 350 + bootNodeCount * 6);
    }
    return Math.min(4500, 800 + bootNodeCount * 20);
}

export function beginCanvasProjectBoot(nodeCount: number, options?: { ossMode?: boolean }): void {
    bootActive = true;
    bootStartedAt = performance.now();
    bootNodeCount = Math.max(0, nodeCount);
    bootOssMode = Boolean(options?.ossMode);
    ensureBootInteractionHook();
    cleanupExpiredCanvasCaches();
}

export function endCanvasProjectBoot(): void {
    bootActive = false;
}

/** 打开项目后短启动期（超时或用户开始平移/缩放后结束） */
export function isCanvasProjectBootActive(): boolean {
    if (!bootActive) return false;
    if (performance.now() - bootStartedAt > bootTimeoutMs()) {
        bootActive = false;
        return false;
    }
    return true;
}

/** 启动期内暂停 OSS blob 映射，仅用 HTTPS 直链占位 */
export function isCanvasProjectBootOssDeferred(): boolean {
    return isCanvasProjectBootActive();
}

/** 启动期内收紧预载边距（严格视口） */
export function getCanvasProjectBootPreloadMargin(defaultMargin: number): number {
    return isCanvasProjectBootActive() ? 1 : defaultMargin;
}

function ensureBootInteractionHook(): void {
    if (interactionHookInstalled) return;
    interactionHookInstalled = true;
    subscribeCanvasViewInteracting((active) => {
        if (active && bootActive) {
            endCanvasProjectBoot();
        }
    });
}

/** 供 React 组件订阅启动期结束（预载边距 / 渲染档位恢复） */
export function useCanvasProjectBootPhase(): boolean {
    const [active, setActive] = useState(() => isCanvasProjectBootActive());

    useEffect(() => {
        if (!active) return;
        const onEnd = () => setActive(false);
        const unsub = subscribeCanvasViewInteracting((interacting) => {
            if (interacting) onEnd();
        });
        const timer = window.setInterval(() => {
            if (!isCanvasProjectBootActive()) onEnd();
        }, 250);
        return () => {
            unsub();
            window.clearInterval(timer);
        };
    }, [active]);

    return active;
}
