import type React from 'react';

const COMPACT_GEN_PROMPT_AUTO_OPEN_EVENT = 'qdm-compact-gen-prompt-auto-open';
const COMPACT_GEN_PROMPT_AUTO_OPEN_CLICK_PX = 8;
// 轻壳 → 完整壳要等松手后一帧 + lazy chunk；冷启动可能超过 1s，过短会丢掉首击意图
const COMPACT_GEN_PROMPT_AUTO_OPEN_TTL_MS = 3000;

const pendingAutoOpenByNodeId = new Map<string, number>();

function markCompactGenPromptAutoOpen(nodeId: string): void {
    pendingAutoOpenByNodeId.set(nodeId, Date.now());
    window.dispatchEvent(
        new CustomEvent(COMPACT_GEN_PROMPT_AUTO_OPEN_EVENT, {
            detail: { nodeId },
        }),
    );
}

export function requestCompactGenPromptAutoOpen(nodeId: string): void {
    markCompactGenPromptAutoOpen(nodeId);
}

/**
 * 已打开的面板随壳切换被卸载时重新挂起意图（不广播），
 * 让紧接着挂载的新实例接着打开，避免「点一次没出来、再点才出来」。
 */
export function rearmCompactGenPromptAutoOpen(nodeId: string): void {
    pendingAutoOpenByNodeId.set(nodeId, Date.now());
}

export function clearCompactGenPromptAutoOpen(nodeId: string): void {
    pendingAutoOpenByNodeId.delete(nodeId);
}

/** 非破坏性查询是否存在未过期的首击自动打开意图（用于完整壳首次挂载同步初始化打开态，兼容 StrictMode 双渲染） */
export function hasPendingCompactGenPromptAutoOpen(nodeId: string): boolean {
    const ts = pendingAutoOpenByNodeId.get(nodeId);
    if (!ts) return false;
    return Date.now() - ts <= COMPACT_GEN_PROMPT_AUTO_OPEN_TTL_MS;
}

export function consumeCompactGenPromptAutoOpen(nodeId: string): boolean {
    const ts = pendingAutoOpenByNodeId.get(nodeId);
    if (!ts) return false;
    pendingAutoOpenByNodeId.delete(nodeId);
    return Date.now() - ts <= COMPACT_GEN_PROMPT_AUTO_OPEN_TTL_MS;
}

export function subscribeCompactGenPromptAutoOpen(
    handler: (nodeId: string) => void,
): () => void {
    const onAutoOpen = (event: Event) => {
        const nodeId = (event as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
        if (typeof nodeId === 'string' && nodeId) {
            handler(nodeId);
        }
    };
    window.addEventListener(COMPACT_GEN_PROMPT_AUTO_OPEN_EVENT, onAutoOpen);
    return () => window.removeEventListener(COMPACT_GEN_PROMPT_AUTO_OPEN_EVENT, onAutoOpen);
}

export function startCompactGenPromptAutoOpenClick(
    nodeId: string,
    event: React.PointerEvent,
): void {
    if (event.button !== 0) return;
    if (event.ctrlKey || event.metaKey) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    let clickStillValid = true;

    const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
    };

    const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > COMPACT_GEN_PROMPT_AUTO_OPEN_CLICK_PX) {
            clickStillValid = false;
            cleanup();
        }
    };

    const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        cleanup();
        if (!clickStillValid) return;
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > COMPACT_GEN_PROMPT_AUTO_OPEN_CLICK_PX) return;
        markCompactGenPromptAutoOpen(nodeId);
    };

    const onCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        cleanup();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
}
