import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Connection } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { planConnectionFlowRetention, type ConnectionFlowSnapshot } from './connectionFlowRetention';

const EMPTY_IDS: ReadonlySet<string> = new Set();

/** Owns grace-period timers only. Document replacement and edge deletion discard stale IDs. */
export function useConnectionFlowRetention({ document, connections, activeIds, enabled }: {
    document: GenerationDocumentSession;
    connections: Connection[];
    activeIds: ReadonlySet<string>;
    enabled: boolean;
}): ReadonlySet<string> {
    const scope = useSyncExternalStore(document.subscribe, () => document.current().token);
    const committed = useRef<ConnectionFlowSnapshot | null>(null);
    const [tick, setTick] = useState(0);
    const liveIds = useMemo(() => new Set(connections.map(connection => connection.id)), [connections]);
    const plan = useMemo(() => {
        const retain = enabled && document.current().ready;
        return planConnectionFlowRetention(retain ? committed.current : null,
            retain ? activeIds : EMPTY_IDS, liveIds, scope, Date.now());
    }, [document, activeIds, liveIds, scope, enabled, tick]);

    useLayoutEffect(() => {
        committed.current = plan.snapshot;
        if (plan.nextExpiry === null) return;
        const timer = window.setTimeout(() => setTick(value => value + 1), Math.max(1, plan.nextExpiry - Date.now()));
        return () => window.clearTimeout(timer);
    }, [plan]);
    return plan.mountedIds;
}
