/**
 * 绘画/视频空态切换比例时，节点外框 width/height/transform 的伸展过渡。
 * 对齐提示词壳：先 arm transition，再改尺寸，避免「尺寸已到位、transition 后开」闪现。
 * 悬浮提示词打开时同样走壳过渡（边框/内容一体）；边界钩子在 armed 期间冻结重测，减轻提示词抖动。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

/**
 * 比例切换期间统一用布局属性插值。
 * 不混用 transform（合成线程）与 width/height（布局线程），否则依附在底边中心的提示词会因两条管线不同步而抖动。
 */
export const COMPACT_GEN_VIEWPORT_SIZE_TRANSITION =
    'left 300ms cubic-bezier(0.4, 0, 0.2, 1), top 300ms cubic-bezier(0.4, 0, 0.2, 1), width 300ms cubic-bezier(0.4, 0, 0.2, 1), height 300ms cubic-bezier(0.4, 0, 0.2, 1), border-color 0.2s ease-out';

const ARMED_FALLBACK_MS = 360;

const armedNodeIds = new Set<string>();
const nodeListeners = new Map<string, Set<Listener>>();
const fallbackTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emitNode(nodeId: string): void {
    nodeListeners.get(nodeId)?.forEach((listener) => listener());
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

export function isCompactGenViewportSizeTransitionArmed(nodeId: string): boolean {
    return armedNodeIds.has(nodeId);
}

export function clearCompactGenViewportSizeTransition(nodeId: string): void {
    const timer = fallbackTimers.get(nodeId);
    if (timer) {
        clearTimeout(timer);
        fallbackTimers.delete(nodeId);
    }
    if (!armedNodeIds.delete(nodeId)) return;
    emitNode(nodeId);
}

/** 在 updateNode 改 width/height/x/y 之前调用（建议包在 flushSync 内） */
export function armCompactGenViewportSizeTransition(nodeId: string): void {
    const wasArmed = armedNodeIds.has(nodeId);
    armedNodeIds.add(nodeId);
    const prevTimer = fallbackTimers.get(nodeId);
    if (prevTimer) clearTimeout(prevTimer);
    fallbackTimers.set(
        nodeId,
        setTimeout(() => {
            fallbackTimers.delete(nodeId);
            clearCompactGenViewportSizeTransition(nodeId);
        }, ARMED_FALLBACK_MS),
    );
    if (!wasArmed) emitNode(nodeId);
}

/**
 * arm 的 React 提交与尺寸更新发生在同一事件中；更新尺寸前强制结算一次初始 left/top，
 * 避免浏览器把两次样式提交合并后丢失过渡起点。
 */
export function commitCompactGenViewportSizeTransitionStart(nodeId: string): void {
    if (typeof document === 'undefined') return;
    const wrapper = document.querySelector(
        `.node-wrapper[data-node-id="${CSS.escape(nodeId)}"]`,
    );
    if (wrapper instanceof HTMLElement) void wrapper.getBoundingClientRect();
}

/** 挂在 CanvasNodeWrapper：仅本节点 arm/clear 时重渲染 */
export function useCompactGenViewportSizeTransitionArmed(nodeId: string): boolean {
    return useSyncExternalStore(
        (onStoreChange) => subscribeNode(nodeId, onStoreChange),
        () => armedNodeIds.has(nodeId),
        () => false,
    );
}
