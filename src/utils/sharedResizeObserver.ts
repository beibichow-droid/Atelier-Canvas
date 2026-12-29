/**
 * 【P2性能】共享 ResizeObserver 实例
 * 多个节点共用一个 ResizeObserver，减少实例数量和内存占用
 */

import { updateNodeSizeCache } from '../hooks/useEdgeSystem';
import { isCanvasViewInteracting } from './canvasDragState';
import { isCanvasWindowResizing } from './canvasWindowResize';

const DEBOUNCE_MS = 150;

interface EntryInfo {
    nodeId: string;
    onEdgeUpdate?: (nodeId: string) => void;
}

interface PendingEdgeUpdate {
    info: EntryInfo;
    dueAt: number;
}

const elementMap = new Map<Element, EntryInfo>();
const pendingEdgeUpdates = new Map<Element, PendingEdgeUpdate>();
let observer: ResizeObserver | null = null;
let edgeUpdateDebounceId: ReturnType<typeof setTimeout> | null = null;

function flushPendingEdgeUpdates(): void {
    edgeUpdateDebounceId = null;

    if (isCanvasViewInteracting()) {
        const dueAt = Date.now() + DEBOUNCE_MS;
        for (const pending of pendingEdgeUpdates.values()) pending.dueAt = dueAt;
        scheduleEdgeUpdateFlush();
        return;
    }

    const now = Date.now();
    const callbacksByNodeId = new Map<string, ((nodeId: string) => void) | undefined>();
    for (const [element, pending] of pendingEdgeUpdates) {
        // 元素可能已卸载或重新注册；只提交仍然有效的那一次尺寸变化。
        if (elementMap.get(element) !== pending.info) {
            pendingEdgeUpdates.delete(element);
            continue;
        }
        if (pending.dueAt > now) continue;

        pendingEdgeUpdates.delete(element);
        callbacksByNodeId.set(pending.info.nodeId, pending.info.onEdgeUpdate);
    }

    for (const [nodeId, onEdgeUpdate] of callbacksByNodeId) {
        onEdgeUpdate?.(nodeId);
    }

    scheduleEdgeUpdateFlush();
}

function scheduleEdgeUpdateFlush(): void {
    if (edgeUpdateDebounceId !== null) clearTimeout(edgeUpdateDebounceId);
    edgeUpdateDebounceId = null;
    if (pendingEdgeUpdates.size === 0) return;

    let nextDueAt = Number.POSITIVE_INFINITY;
    for (const pending of pendingEdgeUpdates.values()) {
        nextDueAt = Math.min(nextDueAt, pending.dueAt);
    }
    edgeUpdateDebounceId = setTimeout(
        flushPendingEdgeUpdates,
        Math.max(0, nextDueAt - Date.now())
    );
}

function getObserver(): ResizeObserver {
    if (!observer) {
        observer = new ResizeObserver((entries) => {
            // 窗口拉边时节点边框盒通常没变。读 offsetWidth 会强制整棵画布布局，先跳过。
            if (isCanvasViewInteracting() || isCanvasWindowResizing()) return;
            for (const entry of entries) {
                const info = elementMap.get(entry.target);
                if (!info) continue;
                // 连线锚点按 offsetWidth/Height（边框盒）计算；contentRect 不含 border，会造成端点内缩脱节
                const target = entry.target as HTMLElement;
                const width = target.offsetWidth || entry.contentRect.width;
                const height = target.offsetHeight || entry.contentRect.height;
                updateNodeSizeCache(info.nodeId, width, height);
                pendingEdgeUpdates.set(entry.target, {
                    info,
                    dueAt: Date.now() + DEBOUNCE_MS,
                });
            }
            if (pendingEdgeUpdates.size > 0) scheduleEdgeUpdateFlush();
        });
    }
    return observer;
}

export function registerSharedResizeObserver(
    element: Element,
    nodeId: string,
    onEdgeUpdate?: (nodeId: string) => void
): void {
    // effect 依赖变化时可能对同一个元素重新注册，旧的待刷新记录不能串到新回调。
    const removedPendingUpdate = pendingEdgeUpdates.delete(element);
    elementMap.set(element, { nodeId, onEdgeUpdate });
    getObserver().observe(element);
    if (removedPendingUpdate) scheduleEdgeUpdateFlush();
}

export function unregisterSharedResizeObserver(element: Element): void {
    const info = elementMap.get(element);
    if (!info) return; // 未注册过，直接跳过
    const removedPendingUpdate = pendingEdgeUpdates.delete(element);
    elementMap.delete(element);
    observer?.unobserve(element);
    if (removedPendingUpdate) scheduleEdgeUpdateFlush();
}
