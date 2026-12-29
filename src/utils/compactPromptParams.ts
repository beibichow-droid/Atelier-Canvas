import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'qiaodoumayi_compact_prompt_params';

function readStoredCompactPromptParams(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) !== 'false';
    } catch {
        return true;
    }
}

let compactPromptParams = readStoredCompactPromptParams();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export function getCompactPromptParams(): boolean {
    return compactPromptParams;
}

export function setCompactPromptParams(next: boolean): void {
    if (next === compactPromptParams) return;
    compactPromptParams = next;
    try {
        localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
        /* 这一会话里的选择仍然生效 */
    }
    listeners.forEach((listener) => listener());
}

export function useCompactPromptParams(): boolean {
    return useSyncExternalStore(subscribe, getCompactPromptParams, getCompactPromptParams);
}
