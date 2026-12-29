/**
 * 整组运行中的组 id。工具条订阅，避免经 App useState 整树重渲染。
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

const running = new Set<string>();
let snapshot: ReadonlySet<string> = new Set();
const listeners = new Set<Listener>();

function emit(): void {
    snapshot = new Set(running);
    listeners.forEach((l) => l());
}

function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getRunningGroupIds(): ReadonlySet<string> {
    return snapshot;
}

export function setGroupRunning(groupId: string, isRunning: boolean): void {
    const had = running.has(groupId);
    if (isRunning && !had) {
        running.add(groupId);
        emit();
        return;
    }
    if (!isRunning && had) {
        running.delete(groupId);
        emit();
    }
}

export function isGroupRunning(groupId: string): boolean {
    return running.has(groupId);
}

export function useRunningGroupIds(): ReadonlySet<string> {
    return useSyncExternalStore(subscribe, getRunningGroupIds, getRunningGroupIds);
}

/** 框选运行，和分组 id 分开，避免工具条互相刷新。 */
let selectionRunning = false;
const selectionListeners = new Set<Listener>();

function emitSelection(): void {
    selectionListeners.forEach((listener) => listener());
}

function subscribeSelection(listener: Listener): () => void {
    selectionListeners.add(listener);
    return () => {
        selectionListeners.delete(listener);
    };
}

export function setSelectionRunning(isRunning: boolean): void {
    if (selectionRunning === isRunning) return;
    selectionRunning = isRunning;
    emitSelection();
}

export function isSelectionRunning(): boolean {
    return selectionRunning;
}

export function useSelectionRunning(): boolean {
    return useSyncExternalStore(subscribeSelection, isSelectionRunning, isSelectionRunning);
}

let selectionRunHandler: ((nodeIds: string[]) => void) | null = null;

/** 工具条只调这个入口，不依赖属性有没有穿过画布层。 */
export function setSelectionRunHandler(handler: ((nodeIds: string[]) => void) | null): void {
    selectionRunHandler = handler;
}

export function requestSelectionRun(nodeIds: string[]): void {
    selectionRunHandler?.(nodeIds);
}
