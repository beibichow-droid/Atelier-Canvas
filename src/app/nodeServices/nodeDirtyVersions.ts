/** Preserve map identity when a dirty notification has no live-node effect. */
export function advanceNodeDirtyVersions(previous: Map<string, number>, liveIds: ReadonlySet<string>, dirtyIds: ReadonlySet<string>): Map<string, number> {
    let next: Map<string, number> | undefined;
    for (const id of previous.keys()) {
        if (!liveIds.has(id)) (next ??= new Map(previous)).delete(id);
    }
    for (const id of dirtyIds) {
        if (liveIds.has(id)) {
            next ??= new Map(previous);
            next.set(id, (next.get(id) || 0) + 1);
        }
    }
    return next ?? previous;
}
