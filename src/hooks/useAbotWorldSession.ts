import { useSyncExternalStore } from 'react';
import {
    getAbotWorldEpoch,
    getAbotWorldSession,
    subscribeAbotWorldSessions,
    type AbotWorldSession,
} from '../utils/abotWorldFal';

export function useAbotWorldSession(nodeId: string): AbotWorldSession | null {
    const epoch = useSyncExternalStore(subscribeAbotWorldSessions, getAbotWorldEpoch, () => 0);
    void epoch;
    return getAbotWorldSession(nodeId);
}
