import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { HistoryItem } from '../types';
import { useHistoryAssetSync } from './useHistoryAssetSync';
import { getIsHistoryOpen } from '../utils/historyPanelOpenStore';
import { demoteHistoryEphemeralBlobUrls, packHistoryForClosedPanelMemory } from '../utils/historyListLoadPolicy';

type HistoryWriter = Dispatch<SetStateAction<HistoryItem[]>>;
/** Metadata synchronization and cold storage use their existing, distinct history writers. */
export function useHistoryMemoryLifecycle(history: HistoryItem[], setHistory: HistoryWriter, setHistoryFromStorage: HistoryWriter) {
    useHistoryAssetSync({ history, setHistory });
    useEffect(() => {
        const host = window as Window & { __demoteHistoryEphemeralMedia?: () => void };
        const demote = () => {
            const open = getIsHistoryOpen();
            setHistoryFromStorage(previous => {
                const demoted = demoteHistoryEphemeralBlobUrls(previous);
                return open ? demoted : packHistoryForClosedPanelMemory(demoted);
            });
        };
        host.__demoteHistoryEphemeralMedia = demote;
        return () => { if (host.__demoteHistoryEphemeralMedia === demote) delete host.__demoteHistoryEphemeralMedia; };
    }, [setHistoryFromStorage]);
}
