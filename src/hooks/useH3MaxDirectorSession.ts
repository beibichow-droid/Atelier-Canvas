import { useSyncExternalStore } from 'react';
import {
    getH3MaxDirectorEpoch,
    getH3MaxDirectorSession,
    subscribeH3MaxDirectorSessions,
    type MiniMaxH3MaxDirectorSession,
} from '../utils/minimaxH3MaxDirectorFal';

export function useH3MaxDirectorSession(nodeId: string): MiniMaxH3MaxDirectorSession | null {
    const epoch = useSyncExternalStore(
        subscribeH3MaxDirectorSessions,
        getH3MaxDirectorEpoch,
        () => 0,
    );
    void epoch;
    return getH3MaxDirectorSession(nodeId);
}
