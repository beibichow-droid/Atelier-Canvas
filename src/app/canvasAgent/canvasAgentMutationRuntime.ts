import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentMutationRuntime } from './canvasAgentActionRuntime';
import { markCanvasAgentDocumentPending } from './canvasAgentWriteLock';

interface MutableValue<T> {
    current: T;
}

type StateSetter<T> = (value: T | ((previous: T) => T)) => void;

export interface CreateCanvasAgentMutationRuntimeOptions {
    nodesRef: MutableValue<CanvasNode[]>;
    connectionsRef: MutableValue<Connection[]>;
    deferredNodeCommitQueuedRef: MutableValue<boolean>;
    deferredConnectionCommitQueuedRef: MutableValue<boolean>;
    setNodes: StateSetter<CanvasNode[]>;
    setConnections: StateSetter<Connection[]>;
    deferFlush?: boolean;
    background?: boolean;
    isInteracting: () => boolean;
    deferUntilIdle: (commit: () => void) => void;
    resolveNode: (nodeIdOrName: string) => CanvasNode | undefined;
    generateId: () => string;
}

/**
 * Creates the mutation boundary used by one Canvas Agent action.
 * Refs remain authoritative inside batched actions. Idle `deferFlush` queues a
 * single React publish; gestures still wait for untilIdle so writes miss the frame.
 */
export function createCanvasAgentMutationRuntime(
    options: CreateCanvasAgentMutationRuntimeOptions,
): CanvasAgentMutationRuntime {
    const publishNodes = () => {
        options.deferredNodeCommitQueuedRef.current = false;
        options.setNodes((current) => options.nodesRef.current ?? current);
    };
    const publishConnections = () => {
        options.deferredConnectionCommitQueuedRef.current = false;
        options.setConnections((current) => options.connectionsRef.current ?? current);
    };

    const commitAgainstRefs = <T>(
        current: T,
        updater: (previous: T) => T,
        assign: (next: T) => void,
        queuedRef: MutableValue<boolean>,
        publish: () => void,
        interacting: boolean,
    ): T => {
        const next = updater(current);
        assign(next);
        if (interacting) {
            if (!queuedRef.current) {
                queuedRef.current = true;
                options.deferUntilIdle(publish);
            }
            return next;
        }
        if (options.deferFlush) {
            queuedRef.current = true;
            if (!options.background) markCanvasAgentDocumentPending();
            return next;
        }
        publish();
        return next;
    };

    const commitNodes: CanvasAgentMutationRuntime['commitNodes'] = (updater) => {
        const interacting = options.isInteracting();
        if (options.deferFlush || interacting || options.deferredNodeCommitQueuedRef.current) {
            return commitAgainstRefs(
                options.nodesRef.current,
                updater,
                (next) => { options.nodesRef.current = next; },
                options.deferredNodeCommitQueuedRef,
                publishNodes,
                interacting,
            );
        }
        let next = options.nodesRef.current;
        options.setNodes((previous) => {
            next = updater(previous);
            options.nodesRef.current = next;
            return next;
        });
        return next;
    };

    const commitConnections: CanvasAgentMutationRuntime['commitConnections'] = (updater) => {
        const interacting = options.isInteracting();
        if (options.deferFlush || interacting || options.deferredConnectionCommitQueuedRef.current) {
            return commitAgainstRefs(
                options.connectionsRef.current,
                updater,
                (next) => { options.connectionsRef.current = next; },
                options.deferredConnectionCommitQueuedRef,
                publishConnections,
                interacting,
            );
        }
        let next = options.connectionsRef.current;
        options.setConnections((previous) => {
            next = updater(previous);
            options.connectionsRef.current = next;
            return next;
        });
        return next;
    };

    return {
        getNodes: () => options.nodesRef.current,
        getConnections: () => options.connectionsRef.current,
        commitNodes,
        commitConnections,
        resolveNode: options.resolveNode,
        generateId: options.generateId,
    };
}
