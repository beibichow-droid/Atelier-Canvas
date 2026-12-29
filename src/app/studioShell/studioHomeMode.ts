import { useSyncExternalStore } from 'react';

export type StudioHomeProductMode = 'chat' | 'local-skill';

const MODE_KEY = 'qiaodoumayi_studio_home_product_mode';

type Listener = () => void;

function readMode(): StudioHomeProductMode {
    try {
        if (localStorage.getItem(MODE_KEY) === 'local-skill') return 'local-skill';
    } catch {
        /* ignore */
    }
    return 'chat';
}

let mode: StudioHomeProductMode = typeof window === 'undefined' ? 'chat' : readMode();
const listeners = new Set<Listener>();

function emit(): void {
    listeners.forEach((listener) => listener());
}

export function subscribeStudioHomeMode(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getStudioHomeProductMode(): StudioHomeProductMode {
    return mode;
}

export function setStudioHomeProductMode(next: StudioHomeProductMode): void {
    if (next !== 'chat' && next !== 'local-skill') return;
    if (mode === next) return;
    mode = next;
    try {
        localStorage.setItem(MODE_KEY, next);
    } catch {
        /* ignore */
    }
    emit();
}

export function useStudioHomeProductMode(): StudioHomeProductMode {
    return useSyncExternalStore(subscribeStudioHomeMode, () => mode, () => 'chat' as const);
}
