import { useSyncExternalStore } from 'react';

let host: HTMLDivElement | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const setHost = (next: HTMLDivElement | null) => { host = next; listeners.forEach(listener => listener()); };

export const CanvasFeatureSettingsSlot = () => <div ref={setHost} />;
export const useCanvasFeatureSettingsHost = () => useSyncExternalStore(subscribe, () => host, () => null);
