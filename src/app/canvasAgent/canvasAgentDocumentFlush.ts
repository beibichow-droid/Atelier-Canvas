import type { CanvasNode, Connection } from '../../types';
import { clearCanvasAgentDocumentPending } from './canvasAgentWriteLock';

interface MutableValue<T> {
    current: T;
}

type StateSetter<T> = (value: T | ((previous: T) => T)) => void;

export interface CanvasAgentDocumentFlushOptions {
    nodesRef: MutableValue<CanvasNode[]>;
    connectionsRef: MutableValue<Connection[]>;
    deferredNodeCommitQueuedRef: MutableValue<boolean>;
    deferredConnectionCommitQueuedRef: MutableValue<boolean>;
    setNodes: StateSetter<CanvasNode[]>;
    setConnections: StateSetter<Connection[]>;
    isInteracting: () => boolean;
    deferUntilIdle?: (commit: () => void) => void;
}

/**
 * Publish queued Agent document writes once. Capture arrays now so a later
 * React render cannot copy stale state onto the refs before the updater runs.
 */
export function flushCanvasAgentDeferredDocumentCommits(
    options: CanvasAgentDocumentFlushOptions,
): void {
    if (options.isInteracting()) {
        if (!options.deferUntilIdle) return;
        const queued =
            options.deferredNodeCommitQueuedRef.current
            || options.deferredConnectionCommitQueuedRef.current;
        if (!queued) return;
        options.deferUntilIdle(() => {
            flushCanvasAgentDeferredDocumentCommits({
                ...options,
                isInteracting: () => false,
            });
        });
        return;
    }
    const nodes = options.nodesRef.current;
    const connections = options.connectionsRef.current;
    const publishNodes = options.deferredNodeCommitQueuedRef.current;
    const publishConnections = options.deferredConnectionCommitQueuedRef.current;
    if (publishNodes) options.deferredNodeCommitQueuedRef.current = false;
    if (publishConnections) options.deferredConnectionCommitQueuedRef.current = false;
    if (!publishNodes && !publishConnections) {
        clearCanvasAgentDocumentPending();
        return;
    }
    clearCanvasAgentDocumentPending();
    if (publishNodes) options.setNodes(() => nodes);
    if (publishConnections) options.setConnections(() => connections);
}
