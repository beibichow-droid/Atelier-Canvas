import { useEffect, useRef } from 'react';
import type { Character, KlingSubject, RhAppLibraryItem } from '../types';
import { STORAGE_KEYS } from '../config/nodeDefaults';
import { PERFORMANCE_CONFIG } from '../config';

/** Each library owns its pending write; unmount flushes the latest committed value. */
export function useDeferredLibrarySave(key: string, value: unknown, delay: number, ready = true) {
    const pending = useRef<(() => void) | null>(null);
    useEffect(() => () => { pending.current?.(); pending.current = null; }, []);
    useEffect(() => {
        if (!ready) { pending.current = null; return; }
        const save = () => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
        pending.current = save;
        const timer = window.setTimeout(() => { save(); pending.current = null; }, delay);
        return () => window.clearTimeout(timer);
    }, [key, value, delay, ready]);
}
export function useCanvasLibraryPersistence(characters: Character[], subjects: KlingSubject[], apps: RhAppLibraryItem[], charactersLoaded: boolean) {
    const delay = PERFORMANCE_CONFIG.DEBOUNCE_DELAY.CHARACTER_SAVE;
    useDeferredLibrarySave(STORAGE_KEYS.CHARACTERS, characters, delay, charactersLoaded);
    useDeferredLibrarySave(STORAGE_KEYS.KLING_SUBJECTS, subjects, delay);
    useDeferredLibrarySave(STORAGE_KEYS.RH_APP_LIBRARY, apps, delay);
}
