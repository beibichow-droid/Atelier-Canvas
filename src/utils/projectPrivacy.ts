import { useSyncExternalStore } from 'react';

const KEY = 'studio-project-privacy';
const listeners = new Set<() => void>();
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
let enabled = read();
const emit = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getProjectPrivacy = () => enabled;
export function setProjectPrivacy(next: boolean) {
    enabled = next;
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* Keep the current session private when storage is unavailable. */ }
    emit();
}
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
    if (event.key === KEY || event.key === null) { enabled = read(); emit(); }
});
export const useProjectPrivacy = () => useSyncExternalStore(subscribe, getProjectPrivacy, () => false);
export const privateProjectName = (name: string | undefined, privacy: boolean, fallback = '未命名项目') => privacy ? '已隐藏项目' : name || fallback;
