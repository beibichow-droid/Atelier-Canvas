export const CONNECTION_FLOW_RETENTION_MS = 2000;

export interface ConnectionFlowSnapshot {
    scope: object;
    activeIds: ReadonlySet<string>;
    retainedUntil: ReadonlyMap<string, number>;
}

/** Pure projection from the last committed frame; abandoned renders cannot start a grace period. */
export function planConnectionFlowRetention(
    previous: ConnectionFlowSnapshot | null,
    activeIds: ReadonlySet<string>,
    liveIds: ReadonlySet<string>,
    scope: object,
    now: number,
) {
    const active = new Set([...activeIds].filter(id => liveIds.has(id)));
    const retainedUntil = new Map<string, number>();
    if (previous?.scope === scope) {
        for (const [id, expiry] of previous.retainedUntil) {
            if (expiry > now && liveIds.has(id) && !active.has(id)) retainedUntil.set(id, expiry);
        }
        for (const id of previous.activeIds) {
            if (!active.has(id) && liveIds.has(id)) retainedUntil.set(id, now + CONNECTION_FLOW_RETENTION_MS);
        }
    }
    const mountedIds = new Set([...active, ...retainedUntil.keys()]);
    const nextExpiry = retainedUntil.size ? Math.min(...retainedUntil.values()) : null;
    return { snapshot: { scope, activeIds: active, retainedUntil }, mountedIds, nextExpiry };
}
