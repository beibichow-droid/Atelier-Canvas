import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { ELEMENT_X_GAP } from '../../utils/canvasAgentTaskShape';
import {
    resolveCanvasAgentNode,
    type CanvasAgentMutationRuntime,
} from '../canvasAgent/canvasAgentActionRuntime';
import {
    executeCanvasAgentCreateImageSeries,
    type CanvasAgentImageSeriesRuntime,
} from '../canvasAgent/canvasAgentImageSeriesAction';

function inputNode(
    id: string,
    name: string,
    assetId: string,
    x: number,
): CanvasNode {
    return {
        id,
        type: 'input-image',
        nodeName: name,
        x,
        y: 100,
        width: 250,
        height: 250,
        settings: { _localCacheAssetId: assetId },
    };
}

function createRuntime(overrides: Partial<CanvasAgentImageSeriesRuntime> = {}) {
    let nodes: CanvasNode[] = [
        inputNode('ref-a', '角色参考', 'asset-a', 100),
        inputNode('ref-b', '场景参考', 'asset-b', 400),
    ];
    let connections: Connection[] = [];
    let sequence = 0;
    let nodeCommitCount = 0;
    let connectionCommitCount = 0;
    const mutations: CanvasAgentMutationRuntime = {
        getNodes: () => nodes,
        getConnections: () => connections,
        resolveNode: (value) => resolveCanvasAgentNode(value, nodes),
        generateId: () => `generated-${++sequence}`,
        commitNodes: (updater) => {
            nodeCommitCount += 1;
            nodes = updater(nodes);
            return nodes;
        },
        commitConnections: (updater) => {
            connectionCommitCount += 1;
            connections = updater(connections);
            return connections;
        },
    };
    const selectNode = vi.fn();
    const generate = vi.fn(async () => undefined);
    const runtime: CanvasAgentImageSeriesRuntime = {
        mutations,
        getViewportCenter: () => ({ x: 800, y: 500 }),
        applyGenerationPreferencesToPayload: (payload) => ({
            ...payload,
            resolution: '2K',
        }),
        buildSettings: (payload) => ({
            ...((payload.settings as Record<string, unknown> | undefined) || {}),
            model: payload.model,
            resolution: payload.resolution,
        }),
        mergeGenerationPreferences: (settings) => ({ ...settings, preference: true }),
        stabilizeReferenceUrls: vi.fn(async (node, fallback) =>
            node ? [`https://images.test/${node.id}.png`] : [...fallback],
        ),
        getTurnImageAssetIds: () => ['asset-a'],
        markSessionCreatedGeneratedNode: vi.fn(),
        selectNode,
        tryEnqueue: () => false,
        addActiveDispatch: vi.fn(),
        removeActiveDispatch: vi.fn(),
        noteGenerationStarted: vi.fn(),
        setGeneratingVisual: vi.fn(),
        generate,
        error: vi.fn(),
        ...overrides,
    };
    return {
        runtime,
        generate,
        selectNode,
        nodes: () => nodes,
        connections: () => connections,
        nodeCommitCount: () => nodeCommitCount,
        connectionCommitCount: () => connectionCommitCount,
    };
}

describe('canvas agent image series action', () => {
    it('creates a stable series, connects all turn references, selects, and queues', async () => {
        const state = createRuntime({
            getTurnImageAssetIds: () => ['asset-a', 'asset-b'],
            tryEnqueue: vi.fn(() => ({ status: 'running' })),
            hasQueueDispatcher: () => true,
        });
        const result = await executeCanvasAgentCreateImageSeries(
            {
                referenceNodeId: '角色参考',
                model: 'image-model',
                select: true,
                columns: 2,
                prompts: [
                    { id: 'series-a', prompt: 'front' },
                    {
                        id: 'series-b',
                        prompt: 'wide scene',
                        referenceNodeId: '场景参考',
                    },
                ],
            },
            state.runtime,
        );

        expect(result).toMatchObject({
            ok: true,
            nodeId: 'series-a',
            nodeIds: ['series-a', 'series-b'],
            submittedNodeIds: ['series-a', 'series-b'],
            count: 2,
            workflowComplete: true,
        });
        const created = state.nodes().filter((node) => node.type === 'gen-image');
        expect(created).toHaveLength(2);
        expect(created[0]).toMatchObject({
            id: 'series-a',
            prompt: 'front',
            x: 100 + 250 + ELEMENT_X_GAP,
            settings: {
                model: 'image-model',
                resolution: '2K',
                referenceImages: ['https://images.test/ref-a.png'],
                inputImageOrder: ['https://images.test/ref-a.png'],
                preference: true,
            },
        });
        expect(created[1].settings?.referenceImages).toEqual([
            'https://images.test/ref-b.png',
        ]);
        expect(
            state.connections().map(({ from, to }) => `${from}->${to}`).sort(),
        ).toEqual([
            'ref-a->series-a',
            'ref-a->series-b',
            'ref-b->series-a',
            'ref-b->series-b',
        ]);
        expect(state.selectNode).toHaveBeenCalledOnce();
        expect(state.selectNode).toHaveBeenCalledWith('series-b');
        expect(state.generate).not.toHaveBeenCalled();
        expect(state.runtime.setGeneratingVisual).toHaveBeenCalledWith('series-a', true);
        expect(state.runtime.setGeneratingVisual).toHaveBeenCalledWith('series-b', true);
        expect(state.nodeCommitCount()).toBe(2);
        expect(state.connectionCommitCount()).toBe(1);
    });

    it('runs directly and releases active dispatch after an async generation', async () => {
        const state = createRuntime();
        const result = await executeCanvasAgentCreateImageSeries(
            {
                referenceNodeId: 'ref-a',
                prompts: [{ id: 'direct-series', prompt: 'direct' }],
            },
            state.runtime,
        );
        await Promise.resolve();
        await Promise.resolve();

        expect(result).toMatchObject({
            ok: true,
            submittedNodeIds: ['direct-series'],
        });
        expect(state.generate).toHaveBeenCalledOnce();
        expect(state.runtime.addActiveDispatch).toHaveBeenCalledWith('direct-series');
        expect(state.runtime.removeActiveDispatch).toHaveBeenCalledWith('direct-series');
        expect(state.connections()).toHaveLength(1);
        expect(state.connections()[0]).toMatchObject({
            from: 'ref-a',
            to: 'direct-series',
        });
        expect(state.nodeCommitCount()).toBe(2);
        expect(state.connectionCommitCount()).toBe(1);
    });

    it('reports partial submission and rolls back sync-failed generating state', async () => {
        const generate = vi.fn((node: CanvasNode) => {
            if (node.id === 'failed-series') throw new Error('sync failure');
            return Promise.resolve();
        });
        const state = createRuntime({ generate });
        const result = await executeCanvasAgentCreateImageSeries(
            {
                referenceNodeId: 'ref-a',
                prompts: [
                    { id: 'ok-series', prompt: 'ok' },
                    { id: 'failed-series', prompt: 'fail' },
                ],
            },
            state.runtime,
        );

        expect(result).toMatchObject({
            ok: true,
            partial: true,
            submittedNodeIds: ['ok-series'],
            nodeIds: ['ok-series', 'failed-series'],
            error: '1 个系列节点未能启动生成',
        });
        expect(state.nodes().find((node) => node.id === 'failed-series')?.isGenerating)
            .toBe(false);
        expect(state.runtime.setGeneratingVisual)
            .toHaveBeenLastCalledWith('failed-series', false);
        expect(state.runtime.error).toHaveBeenCalledWith(
            '[CanvasAgent] create_image_series generation dispatch failed:',
            'failed-series',
            expect.any(Error),
        );
    });
});
