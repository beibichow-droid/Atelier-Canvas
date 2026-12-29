import { useEffect, useState } from 'react';
import type { Character, KlingSubject, RhAppLibraryItem } from '../../types';
import { ensureBundledMinimaxH3RhWorkflow } from '../../config/minimaxH3RunningHub';
import { STORAGE_KEYS } from '../../config/nodeDefaults';
import { initializeCharacterLibrary } from '../../utils/stateInitializers';

function readJsonArray<T>(key: string): T[] {
    try {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function useCanvasSideLibraries() {
    const [characterLibrary, setCharacterLibrary] = useState<Character[]>([]);
    const [characterLibraryLoaded, setCharacterLibraryLoaded] = useState(false);
    const [klingSubjectLibrary, setKlingSubjectLibrary] = useState<KlingSubject[]>(
        () => readJsonArray<KlingSubject>(STORAGE_KEYS.KLING_SUBJECTS),
    );
    const [rhAppLibrary, setRhAppLibrary] = useState<RhAppLibraryItem[]>(
        () => ensureBundledMinimaxH3RhWorkflow(readJsonArray<RhAppLibraryItem>(STORAGE_KEYS.RH_APP_LIBRARY)),
    );

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setCharacterLibrary(initializeCharacterLibrary());
            setCharacterLibraryLoaded(true);
        }, 7000);
        return () => window.clearTimeout(timer);
    }, []);

    return {
        characterLibrary,
        setCharacterLibrary,
        characterLibraryLoaded,
        klingSubjectLibrary,
        setKlingSubjectLibrary,
        rhAppLibrary,
        setRhAppLibrary,
    };
}
