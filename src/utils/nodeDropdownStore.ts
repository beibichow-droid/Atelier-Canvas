/**
 * 画布节点下拉开合（模块级 store）
 *
 * 目的：打开/关闭模型、比例等下拉时不经由 App useState，避免整棵画布树重渲染；
 * 仅当前节点的 NodeContent / CanvasNodeWrapper 按 nodeId 订阅。
 */
import { useSyncExternalStore } from 'react';
import type { NodeDropdownActive } from '../components/UI/NodeParamDropdown';

type Listener = () => void;

let activeDropdown: NodeDropdownActive = null;
const globalListeners = new Set<Listener>();
const nodeListeners = new Map<string, Set<Listener>>();

function emitGlobal(): void {
    globalListeners.forEach((l) => l());
}

function emitNode(nodeId: string): void {
    nodeListeners.get(nodeId)?.forEach((l) => l());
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

/** `${id}-edit` / `${id}-eraser` / `${id}-compose` 与宿主节点共用同一壳层订阅 */
export function getDropdownHostNodeId(dropdownNodeId: string): string {
    if (dropdownNodeId.endsWith('-edit')) return dropdownNodeId.slice(0, -5);
    if (dropdownNodeId.endsWith('-eraser')) return dropdownNodeId.slice(0, -7);
    if (dropdownNodeId.endsWith('-compose')) return dropdownNodeId.slice(0, -8);
    return dropdownNodeId;
}

export function isDropdownForNode(dropdownNodeId: string, nodeId: string): boolean {
    return (
        dropdownNodeId === nodeId ||
        dropdownNodeId === `${nodeId}-edit` ||
        dropdownNodeId === `${nodeId}-eraser` ||
        dropdownNodeId === `${nodeId}-compose`
    );
}

function relatedHostIds(dropdown: NodeDropdownActive): string[] {
    if (!dropdown) return [];
    const host = getDropdownHostNodeId(dropdown.nodeId);
    return host === dropdown.nodeId ? [host] : [dropdown.nodeId, host];
}

function notifyDropdownChange(prev: NodeDropdownActive, next: NodeDropdownActive): void {
    const ids = new Set<string>([...relatedHostIds(prev), ...relatedHostIds(next)]);
    ids.forEach((id) => emitNode(id));
    emitGlobal();
}

export function getActiveDropdown(): NodeDropdownActive {
    return activeDropdown;
}

export function setActiveDropdown(
    next: NodeDropdownActive | ((prev: NodeDropdownActive) => NodeDropdownActive),
): void {
    const value = typeof next === 'function' ? next(activeDropdown) : next;
    if (value === activeDropdown) return;
    if (
        value &&
        activeDropdown &&
        value.nodeId === activeDropdown.nodeId &&
        value.type === activeDropdown.type
    ) {
        return;
    }
    const prev = activeDropdown;
    activeDropdown = value;
    notifyDropdownChange(prev, value);
}

export function getHasOpenNodeDropdown(nodeId: string): boolean {
    return !!activeDropdown && isDropdownForNode(activeDropdown.nodeId, nodeId);
}

/** 仅订阅某一节点相关下拉；挂在 NodeContent，勿在 App 根调用 */
export function useActiveDropdownForNode(nodeId: string): NodeDropdownActive {
    return useSyncExternalStore(
        (onStoreChange) => subscribeNode(nodeId, onStoreChange),
        () => {
            if (activeDropdown && isDropdownForNode(activeDropdown.nodeId, nodeId)) {
                return activeDropdown;
            }
            return null;
        },
        () => null,
    );
}

/** CanvasNodeWrapper：当前节点（含改图/消除后缀）是否有打开的下拉 */
export function useHasOpenNodeDropdown(nodeId: string): boolean {
    return useSyncExternalStore(
        (onStoreChange) => subscribeNode(nodeId, onStoreChange),
        () => getHasOpenNodeDropdown(nodeId),
        () => false,
    );
}

/** 画布文本工具条等单实例轻量子树 */
export function useActiveDropdown(): NodeDropdownActive {
    return useSyncExternalStore(subscribeGlobal, getActiveDropdown, getActiveDropdown);
}
