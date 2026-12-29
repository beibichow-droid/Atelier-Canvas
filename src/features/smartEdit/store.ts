import { useSyncExternalStore } from 'react';
import type { SmartEditSession, SmartEditSource } from './types';

type SmartEditState = {
    session: SmartEditSession | null;
};

let state: SmartEditState = { session: null };
const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((listener) => listener());
}

export function getSmartEditState(): SmartEditState {
    return state;
}

export function subscribeSmartEditState(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function openSmartEditSession(source: SmartEditSource): void {
    state = { session: { source } };
    emit();
}

export function closeSmartEditSession(): void {
    if (!state.session) return;
    state = { session: null };
    emit();
}

export function useSmartEditSession(): SmartEditSession | null {
    return useSyncExternalStore(
        subscribeSmartEditState,
        () => getSmartEditState().session,
        () => getSmartEditState().session,
    );
}
