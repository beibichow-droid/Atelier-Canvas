import { useSyncExternalStore } from 'react';

type Listener = () => void;

let waitingNodeIds: ReadonlySet<string> = new Set();
const listeners = new Set<Listener>();

function emit(): void {
    listeners.forEach((listener) => listener());
}

function subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getPileUnstackWaitingNodeIds(): ReadonlySet<string> {
    return waitingNodeIds;
}

export function setPileUnstackWaitingNodeIds(ids: readonly string[]): void {
    const next = new Set(ids);
    if (next.size === waitingNodeIds.size && [...next].every((id) => waitingNodeIds.has(id))) return;
    waitingNodeIds = next;
    emit();
}

/** 折叠飞入 / 散开期间隐藏成员上下游边；落定后按叠卡或原 from/to 规则再显示。 */
export function usePileUnstackWaitingNodeIds(): ReadonlySet<string> {
    return useSyncExternalStore(subscribe, getPileUnstackWaitingNodeIds, getPileUnstackWaitingNodeIds);
}
