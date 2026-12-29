import { useLayoutEffect, useSyncExternalStore } from 'react';

const deferredNodeIds = new Set<string>();
const listeners = new Set<() => void>();
let deferVersion = 0;
let emitDeferScheduled = false;

function emitDeferChange(): void {
    if (emitDeferScheduled) return;
    emitDeferScheduled = true;
    queueMicrotask(() => {
        emitDeferScheduled = false;
        deferVersion += 1;
        listeners.forEach((listener) => listener());
    });
}

export function setMediaNodeLabelDeferred(nodeId: string, deferred: boolean): void {
    const had = deferredNodeIds.has(nodeId);
    if (deferred) {
        if (!had) {
            deferredNodeIds.add(nodeId);
            emitDeferChange();
        }
        return;
    }
    if (had) {
        deferredNodeIds.delete(nodeId);
        emitDeferChange();
    }
}

function subscribe(callback: () => void): () => void {
    listeners.add(callback);
    return () => {
        listeners.delete(callback);
    };
}

export function useMediaNodeLabelDeferred(nodeId: string): boolean {
    return useSyncExternalStore(
        subscribe,
        () => {
            deferVersion;
            return deferredNodeIds.has(nodeId);
        },
        () => false,
    );
}

export function useMediaNodeLabelDeferEffect(nodeId: string, deferred: boolean): void {
    useLayoutEffect(() => {
        setMediaNodeLabelDeferred(nodeId, deferred);
        return () => setMediaNodeLabelDeferred(nodeId, false);
    }, [nodeId, deferred]);
}
