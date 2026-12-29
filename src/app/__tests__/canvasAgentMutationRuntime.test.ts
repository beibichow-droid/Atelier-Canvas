import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { resolveCanvasAgentNode } from '../canvasAgent/canvasAgentActionRuntime';
import { createCanvasAgentMutationRuntime } from '../canvasAgent/canvasAgentMutationRuntime';
import { flushCanvasAgentDeferredDocumentCommits } from '../canvasAgent/canvasAgentDocumentFlush';

function node(id: string): CanvasNode {
    return {
        id,
        type: 'text-node',
        x: 0,
        y: 0,
        width: 200,
        height: 100,
    };
}

function setup(interacting: boolean, deferFlush = false) {
    const initialNodes = [node('first')];
    const nodesRef = { current: initialNodes };
    const connectionsRef = { current: [] as Connection[] };
    const deferredNodeCommitQueuedRef = { current: false };
    const deferredConnectionCommitQueuedRef = { current: false };
    let renderedNodes = initialNodes;
    let renderedConnections: Connection[] = [];
    const idleCommits: Array<() => void> = [];
    const setNodes = vi.fn((value: CanvasNode[] | ((current: CanvasNode[]) => CanvasNode[])) => {
        renderedNodes = typeof value === 'function' ? value(renderedNodes) : value;
    });
    const setConnections = vi.fn((
        value: Connection[] | ((current: Connection[]) => Connection[]),
    ) => {
        renderedConnections = typeof value === 'function'
            ? value(renderedConnections)
            : value;
    });
    const runtime = createCanvasAgentMutationRuntime({
        nodesRef,
        connectionsRef,
        deferredNodeCommitQueuedRef,
        deferredConnectionCommitQueuedRef,
        setNodes,
        setConnections,
        deferFlush,
        isInteracting: () => interacting,
        deferUntilIdle: (commit) => idleCommits.push(commit),
        resolveNode: (value) => resolveCanvasAgentNode(value, nodesRef.current),
        generateId: () => 'generated',
    });
    return {
        runtime,
        nodesRef,
        connectionsRef,
        deferredNodeCommitQueuedRef,
        deferredConnectionCommitQueuedRef,
        setNodes,
        setConnections,
        idleCommits,
        renderedNodes: () => renderedNodes,
        renderedConnections: () => renderedConnections,
    };
}

describe('canvas agent mutation runtime', () => {
    it('commits against React current state when the canvas is idle', () => {
        const state = setup(false);
        const next = state.runtime.commitNodes((previous) => [...previous, node('second')]);
        expect(next.map((item) => item.id)).toEqual(['first', 'second']);
        expect(state.nodesRef.current).toBe(next);
        expect(state.renderedNodes()).toBe(next);
        expect(state.idleCommits).toHaveLength(0);
    });

    it('keeps refs synchronous and coalesces React commits during interaction', () => {
        const state = setup(true);
        state.runtime.commitNodes((previous) => [...previous, node('second')]);
        state.runtime.commitNodes((previous) => [...previous, node('third')]);
        state.runtime.commitConnections(() => [{ id: 'edge', from: 'first', to: 'second' }]);

        expect(state.nodesRef.current.map((item) => item.id)).toEqual(['first', 'second', 'third']);
        expect(state.renderedNodes().map((item) => item.id)).toEqual(['first']);
        expect(state.setNodes).not.toHaveBeenCalled();
        expect(state.idleCommits).toHaveLength(2);

        state.idleCommits.forEach((commit) => commit());
        expect(state.renderedNodes()).toBe(state.nodesRef.current);
        expect(state.renderedConnections()).toBe(state.connectionsRef.current);
    });

    it('queues idle deferFlush writes and publishes nodes and edges once on flush', () => {
        const state = setup(false, true);
        state.runtime.commitNodes((previous) => [...previous, node('second')]);
        state.runtime.commitNodes((previous) => [...previous, node('third')]);
        state.runtime.commitConnections(() => [{ id: 'edge', from: 'first', to: 'second' }]);
        expect(state.nodesRef.current.map((item) => item.id)).toEqual(['first', 'second', 'third']);
        expect(state.renderedNodes().map((item) => item.id)).toEqual(['first']);
        expect(state.setNodes).not.toHaveBeenCalled();
        expect(state.idleCommits).toHaveLength(0);

        flushCanvasAgentDeferredDocumentCommits({
            nodesRef: state.nodesRef,
            connectionsRef: state.connectionsRef,
            deferredNodeCommitQueuedRef: state.deferredNodeCommitQueuedRef,
            deferredConnectionCommitQueuedRef: state.deferredConnectionCommitQueuedRef,
            setNodes: state.setNodes,
            setConnections: state.setConnections,
            isInteracting: () => false,
        });
        expect(state.setNodes).toHaveBeenCalledOnce();
        expect(state.setConnections).toHaveBeenCalledOnce();
        expect(state.renderedNodes()).toBe(state.nodesRef.current);
        expect(state.renderedConnections()).toBe(state.connectionsRef.current);
    });

    it('publishes the captured document even if React later clobbers refs', () => {
        const state = setup(false, true);
        state.runtime.commitNodes((previous) => [...previous, node('second')]);
        state.runtime.commitConnections(() => [{ id: 'edge', from: 'first', to: 'second' }]);
        const capturedNodes = state.nodesRef.current;
        const capturedConnections = state.connectionsRef.current;
        const nodeUpdaters: Array<(current: CanvasNode[]) => CanvasNode[]> = [];
        const connectionUpdaters: Array<(current: Connection[]) => Connection[]> = [];
        flushCanvasAgentDeferredDocumentCommits({
            nodesRef: state.nodesRef,
            connectionsRef: state.connectionsRef,
            deferredNodeCommitQueuedRef: state.deferredNodeCommitQueuedRef,
            deferredConnectionCommitQueuedRef: state.deferredConnectionCommitQueuedRef,
            setNodes: (value) => {
                if (typeof value === 'function') nodeUpdaters.push(value);
            },
            setConnections: (value) => {
                if (typeof value === 'function') connectionUpdaters.push(value);
            },
            isInteracting: () => false,
        });
        state.nodesRef.current = [node('stale')];
        state.connectionsRef.current = [];
        expect(nodeUpdaters[0]([])).toBe(capturedNodes);
        expect(connectionUpdaters[0]([])).toBe(capturedConnections);
    });
});
