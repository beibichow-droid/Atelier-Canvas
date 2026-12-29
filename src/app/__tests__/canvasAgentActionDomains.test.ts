import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection, ViewState } from '../../types';
import {
    resolveCanvasAgentNode,
    type CanvasAgentMutationRuntime,
} from '../canvasAgent/canvasAgentActionRuntime';
import {
    executeCanvasAgentConnectMultiRefs,
    executeCanvasAgentConnectNodes,
    normalizeCanvasAgentMultiReferenceIds,
} from '../canvasAgent/canvasAgentConnectionActions';
import {
    executeCanvasAgentCleanupOrphanNodes,
    executeCanvasAgentDeleteNode,
    executeCanvasAgentHistory,
    executeCanvasAgentSelectNode,
} from '../canvasAgent/canvasAgentCoreActions';

function canvasNode(
    id: string,
    type: string,
    extras: Partial<CanvasNode> = {},
): CanvasNode {
    return {
        id,
        type,
        nodeName: id,
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        settings: {},
        ...extras,
    } as CanvasNode;
}

function createMutationRuntime(
    initialNodes: CanvasNode[],
    initialConnections: Connection[],
) {
    let nodes = initialNodes;
    let connections = initialConnections;
    let sequence = 0;
    const runtime: CanvasAgentMutationRuntime = {
        getNodes: () => nodes,
        getConnections: () => connections,
        resolveNode: (value) => resolveCanvasAgentNode(value, nodes),
        generateId: () => `generated-${++sequence}`,
        commitNodes: (updater) => {
            nodes = updater(nodes);
            return nodes;
        },
        commitConnections: (updater) => {
            connections = updater(connections);
            return connections;
        },
    };
    return {
        runtime,
        nodes: () => nodes,
        connections: () => connections,
    };
}

describe('canvas agent connection actions', () => {
    it('resolves node names, creates one edge, and rebuilds the target reference strip', () => {
        const ref = canvasNode('ref-id', 'input-image', {
            nodeName: '参考图',
            content: 'https://cdn.example.com/ref.png',
        });
        const target = canvasNode('gen-id', 'gen-image', {
            nodeName: '成品',
            settings: { referenceImages: ['https://stale.example.com/old.png'] },
        });
        const state = createMutationRuntime([ref, target], []);

        const first = executeCanvasAgentConnectNodes({
            from: '参考图',
            to: '成品',
            referenceRole: 'style',
        }, state.runtime);
        expect(first).toEqual({ ok: true, nodeId: 'gen-id', noChange: false });
        expect(state.connections()).toEqual([{
            id: 'generated-1',
            from: 'ref-id',
            to: 'gen-id',
            inputType: undefined,
            referenceRole: 'style',
        }]);
        expect(state.nodes().find((node) => node.id === 'gen-id')?.settings)
            .toMatchObject({
                referenceImages: ['https://cdn.example.com/ref.png'],
                inputImageOrder: ['https://cdn.example.com/ref.png'],
            });

        const duplicate = executeCanvasAgentConnectNodes({
            from: 'ref-id',
            to: 'gen-id',
        }, state.runtime);
        expect(duplicate?.noChange).toBe(true);
        expect(state.connections()).toHaveLength(1);
    });

    it('moves multiple reference sources away from old video targets when requested', () => {
        const state = createMutationRuntime([
            canvasNode('ref-1', 'input-image'),
            canvasNode('ref-2', 'preview'),
            canvasNode('old-video', 'gen-video'),
            canvasNode('new-video', 'gen-video'),
        ], [{ id: 'old-edge', from: 'ref-1', to: 'old-video' }]);
        const result = executeCanvasAgentConnectMultiRefs({
            fromNodes: ['ref-1', 'ref-2'],
            to: 'new-video',
            replaceExistingTargets: true,
            syncReference: false,
        }, state.runtime);
        expect(result).toEqual({ ok: true, nodeId: 'new-video', noChange: false });
        expect(state.connections().map(({ from, to }) => ({ from, to }))).toEqual([
            { from: 'ref-1', to: 'new-video' },
            { from: 'ref-2', to: 'new-video' },
        ]);
    });

    it('normalizes multi-reference payload aliases without accepting empty values', () => {
        expect(normalizeCanvasAgentMultiReferenceIds([' a ', '', null, 'b']))
            .toEqual(['a', 'null', 'b']);
        expect(normalizeCanvasAgentMultiReferenceIds(' ref-1 ')).toEqual(['ref-1']);
        expect(normalizeCanvasAgentMultiReferenceIds(null)).toEqual([]);
    });
});

describe('canvas agent core actions', () => {
    it('selects and centers a node without changing zoom', () => {
        const target = canvasNode('target', 'text-node', {
            nodeName: '目标',
            x: 100,
            y: 50,
            width: 200,
            height: 100,
        });
        let view: ViewState = { x: 0, y: 0, zoom: 2 };
        const selectNode = vi.fn();
        const result = executeCanvasAgentSelectNode({ nodeId: '目标' }, {
            resolveNode: (value) => resolveCanvasAgentNode(value, [target]),
            getCanvasSize: () => ({ width: 1000, height: 800 }),
            getView: () => view,
            commitView: (next) => { view = next; },
            selectNode,
        });
        expect(result).toEqual({ ok: true, nodeId: '目标' });
        expect(selectNode).toHaveBeenCalledWith('目标');
        expect(view).toEqual({ x: 100, y: 200, zoom: 2 });
    });

    it('returns the original delete action contract', () => {
        expect(executeCanvasAgentDeleteNode({}, { deleteNodes: vi.fn() }))
            .toEqual({ ok: false, error: 'delete_node requires nodeId' });
        expect(executeCanvasAgentDeleteNode(
            { nodeId: 'missing' },
            { deleteNodes: () => false },
        )).toEqual({ ok: false, error: 'node not found: missing' });
    });

    it('rejects an explicit non-orphan cleanup as one atomic operation', () => {
        const target = canvasNode('gen', 'gen-image');
        const commitNodes = vi.fn();
        const commitConnections = vi.fn();
        const result = executeCanvasAgentCleanupOrphanNodes({ nodeIds: ['gen'] }, {
            getNodes: () => [target],
            getConnections: () => [],
            commitNodes,
            commitConnections,
            preserveHistoryBeforeDeletion: vi.fn(),
            cleanupNodes: vi.fn(),
        });
        expect(result.ok).toBe(false);
        expect(commitNodes).not.toHaveBeenCalled();
        expect(commitConnections).not.toHaveBeenCalled();
    });

    it('removes only unconnected reference nodes during automatic cleanup', () => {
        const orphan = canvasNode('orphan', 'input-image');
        const connected = canvasNode('connected', 'preview');
        const target = canvasNode('target', 'gen-image');
        const state = createMutationRuntime(
            [orphan, connected, target],
            [{ id: 'edge', from: 'connected', to: 'target' }],
        );
        const preserve = vi.fn();
        const cleanup = vi.fn();
        const result = executeCanvasAgentCleanupOrphanNodes({}, {
            getNodes: state.runtime.getNodes,
            getConnections: state.runtime.getConnections,
            commitNodes: state.runtime.commitNodes,
            commitConnections: state.runtime.commitConnections,
            preserveHistoryBeforeDeletion: preserve,
            cleanupNodes: cleanup,
        });
        expect(result).toMatchObject({ ok: true, deletedNodeIds: ['orphan'] });
        expect(state.nodes().map((node) => node.id)).toEqual(['connected', 'target']);
        expect(preserve).toHaveBeenCalledOnce();
        expect(cleanup).toHaveBeenCalledOnce();
    });

    it('reports whether canvas history actually moved', () => {
        expect(executeCanvasAgentHistory('undo')).toEqual({
            ok: true, undone: false, noChange: true, hint: '没有可撤销的操作',
        });
        expect(executeCanvasAgentHistory('undo', () => true)).toEqual({
            ok: true, undone: true, noChange: false, hint: '已撤销上一步画布操作',
        });
        expect(executeCanvasAgentHistory('redo', () => false)).toEqual({
            ok: true, redone: false, noChange: true, hint: '没有可重做的操作',
        });
    });
});
