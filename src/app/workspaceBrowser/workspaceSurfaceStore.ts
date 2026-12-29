import { useSyncExternalStore } from 'react';

export type WorkspaceSurface = 'canvas' | 'browser';

const KEY = 'qiaodoumayi_workspace_surface';

type Listener = () => void;

function readSurface(): WorkspaceSurface {
    try {
        return sessionStorage.getItem(KEY) === 'browser' ? 'browser' : 'canvas';
    } catch {
        return 'canvas';
    }
}

let surface: WorkspaceSurface = typeof window === 'undefined' ? 'canvas' : readSurface();
const listeners = new Set<Listener>();

function persist(next: WorkspaceSurface): void {
    try {
        sessionStorage.setItem(KEY, next);
    } catch {
        /* ignore */
    }
}

function syncDocument(next: WorkspaceSurface): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.workspaceSurface = next;
}

function emit(): void {
    listeners.forEach((listener) => listener());
}

export function getWorkspaceSurface(): WorkspaceSurface {
    return surface;
}

export function isWorkspaceBrowserActive(): boolean {
    return surface === 'browser';
}

export function setWorkspaceSurface(next: WorkspaceSurface): void {
    if (surface === next) return;
    surface = next;
    persist(next);
    syncDocument(next);
    emit();
}

export function goWorkspaceCanvas(): void {
    setWorkspaceSurface('canvas');
}

export function goWorkspaceBrowser(): void {
    setWorkspaceSurface('browser');
}

export function subscribeWorkspaceSurface(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function markWorkspaceSurfaceMounted(): void {
    syncDocument(surface);
}

export function useWorkspaceSurface(): WorkspaceSurface {
    return useSyncExternalStore(subscribeWorkspaceSurface, getWorkspaceSurface, () => 'canvas' as const);
}

syncDocument(surface);
