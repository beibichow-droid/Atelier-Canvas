import { useSyncExternalStore } from 'react';

export type StudioActivityKind = 'chat' | 'skill' | 'canvas';

type Sets = Record<StudioActivityKind, ReadonlySet<string>>;

const EMPTY: Sets = { chat: new Set(), skill: new Set(), canvas: new Set() };
const busy: Record<StudioActivityKind, Set<string>> = { chat: new Set(), skill: new Set(), canvas: new Set() };
let snapshot: Sets = EMPTY;
const listeners = new Set<() => void>();

function publish(): void {
    snapshot = {
        chat: new Set(busy.chat),
        skill: new Set(busy.skill),
        canvas: new Set(busy.canvas),
    };
    listeners.forEach((listener) => listener());
}

export function setStudioBusy(kind: StudioActivityKind, id: string, on: boolean): void {
    const key = String(id || '').trim();
    if (!key) return;
    const bucket = busy[kind];
    if (on === bucket.has(key)) return;
    if (on) bucket.add(key);
    else bucket.delete(key);
    publish();
}

export function studioActivitySnapshot(): Sets {
    return snapshot;
}

export function subscribeStudioActivity(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useStudioActivity(): Sets {
    return useSyncExternalStore(subscribeStudioActivity, studioActivitySnapshot, () => EMPTY);
}

export function resetStudioActivityForTests(): void {
    busy.chat.clear();
    busy.skill.clear();
    busy.canvas.clear();
    snapshot = EMPTY;
    listeners.clear();
}
