import type { Connection } from '../../types';

// Preserve the existing signature contract, including default inputType normalization.
const signature = (connection: Connection) =>
    `${connection.id}|${connection.from}|${connection.to}|${connection.inputType || 'default'}`;

/** Owns the previous committed topology snapshot; no global cache or document writes. */
export function createConnectionDirtyTracker(initial: readonly Connection[]) {
    let previous = initial;
    let previousSignatures: Set<string> | undefined;
    let previousEntries: Array<{ connection: Connection; key: string }> | undefined;
    return (connections: readonly Connection[], dirty: Set<string>, downstream: Set<string>) => {
        if (connections === previous) return;
        previousEntries ??= previous.map(connection => ({ connection, key: signature(connection) }));
        previousSignatures ??= new Set(previousEntries.map(entry => entry.key));
        const currentEntries = connections.map(connection => ({ connection, key: signature(connection) }));
        const currentSignatures = new Set(currentEntries.map(entry => entry.key));
        const mark = (connection: Connection) => {
            dirty.add(connection.from);
            dirty.add(connection.to);
            downstream.add(connection.from);
            downstream.add(connection.to);
        };
        for (const { connection, key } of currentEntries) {
            if (!previousSignatures.has(key)) mark(connection);
        }
        // Only removed signatures require reading old endpoints.
        for (const { connection, key } of previousEntries) {
            if (!currentSignatures.has(key)) mark(connection);
        }
        previous = connections;
        previousSignatures = currentSignatures;
        previousEntries = currentEntries;
    };
}
