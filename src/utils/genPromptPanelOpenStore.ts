/**
 * 生成节点悬浮提示词面板开合（模块级 store）
 *
 * 目的：打开/关闭提示词时不经由 App useState，避免整棵画布树随开合重渲染；
 * 同步写 node-wrapper data 属性抬高 z-index，首帧不依赖 React commit。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

const openNodeIds = new Set<string>();
const globalListeners = new Set<Listener>();
const nodeListeners = new Map<string, Set<Listener>>();
let openSnapshot: ReadonlySet<string> = new Set();

function rebuildSnapshot(): void {
    openSnapshot = new Set(openNodeIds);
}

function emitGlobal(): void {
    globalListeners.forEach((l) => l());
}

function emitNode(nodeId: string): void {
    nodeListeners.get(nodeId)?.forEach((l) => l());
    emitGlobal();
}

function subscribeGlobal(listener: Listener): () => void {
    globalListeners.add(listener);
    return () => {
        globalListeners.delete(listener);
    };
}

function subscribeNode(nodeId: string, listener: Listener): () => void {
    let set = nodeListeners.get(nodeId);
    if (!set) {
        set = new Set();
        nodeListeners.set(nodeId, set);
    }
    set.add(listener);
    return () => {
        set!.delete(listener);
        if (set!.size === 0) nodeListeners.delete(nodeId);
    };
}

/** 同步抬升节点壳 z-index：开合立刻写 DOM，不经 App re-render */
export function syncGenPromptPanelOpenDom(nodeId: string, open: boolean): void {
    if (typeof document === 'undefined') return;
    const el = document.querySelector(`.node-wrapper[data-node-id="${CSS.escape(nodeId)}"]`);
    if (!(el instanceof HTMLElement)) return;
    if (open) {
        el.dataset.genPromptPanelOpen = 'true';
    } else {
        delete el.dataset.genPromptPanelOpen;
    }
}

export function getIsGenPromptPanelOpen(nodeId: string): boolean {
    return openNodeIds.has(nodeId);
}

export function getOpenGenPromptPanelNodeIds(): ReadonlySet<string> {
    return openSnapshot;
}

export function setGenPromptPanelOpen(nodeId: string, active: boolean): void {
    const wasOpen = openNodeIds.has(nodeId);
    if (active === wasOpen) {
        if (active) syncGenPromptPanelOpenDom(nodeId, true);
        return;
    }
    if (active) openNodeIds.add(nodeId);
    else openNodeIds.delete(nodeId);
    rebuildSnapshot();
    // 先写 DOM，再 notify：首帧 z-index 可与面板壳 paint 对齐
    syncGenPromptPanelOpenDom(nodeId, active);
    emitNode(nodeId);
}

export function subscribeOpenGenPromptPanels(listener: Listener): () => void {
    return subscribeGlobal(listener);
}

/** 仅订阅某一节点的提示词开合；挂在 CanvasNodeWrapper，勿在 App 根调用 */
export function useIsGenPromptPanelOpen(nodeId: string): boolean {
    return useSyncExternalStore(
        (onStoreChange) => subscribeNode(nodeId, onStoreChange),
        () => openNodeIds.has(nodeId),
        () => false,
    );
}

/** 组标签避让等需要全量 open Set 的轻量子树 */
export function useOpenGenPromptPanelNodeIds(): ReadonlySet<string> {
    return useSyncExternalStore(subscribeGlobal, getOpenGenPromptPanelNodeIds, getOpenGenPromptPanelNodeIds);
}
