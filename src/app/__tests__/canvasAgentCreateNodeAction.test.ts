import { describe, expect, it, vi } from 'vitest';
import { ELEMENT_X_GAP } from '../../utils/canvasAgentTaskShape';
import type { CanvasNode, Connection } from '../../types';
import {
    resolveCanvasAgentNode,
    type CanvasAgentMutationRuntime,
} from '../canvasAgent/canvasAgentActionRuntime';
import {
    executeCanvasAgentCreateNode,
    type CanvasAgentCreateNodeRuntime,
} from '../canvasAgent/canvasAgentCreateNodeAction';
import { createCanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';

function createRuntime(overrides: Partial<CanvasAgentCreateNodeRuntime> = {}) {
    let nodes: CanvasNode[] = [];
    let connections: Connection[] = [
        { id: 'legacy', from: 'old-a', to: 'old-b', inputType: 'agent_sequence' },
        { id: 'real', from: 'ref', to: 'target', inputType: 'default' },
    ];
    let sequence = 0;
    const mutations: CanvasAgentMutationRuntime = {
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
    const sessionIds = new Set<string>();
    const selectNode = vi.fn();
    const generate = vi.fn(async () => undefined);
    const runtime: CanvasAgentCreateNodeRuntime = {
        mutations,
        sessionCreatedGeneratedNodeIds: sessionIds,
        forceNewGeneratedNode: false,
        layoutState: createCanvasAgentAutoLayoutState(),
        selectedNodeId: null,
        getViewportCenter: () => ({ x: 500, y: 400 }),
        buildSettings: (payload) => ({ ...((payload.settings as object) || {}) }),
        mergeGenerationPreferences: (settings) => settings,
        resolveInputImage: vi.fn(async () => null),
        hasInputImageAssets: () => false,
        reportInputImageError: vi.fn(),
        markSessionCreatedGeneratedNode: (nodeId) => sessionIds.add(nodeId),
        selectNode,
        generation: {
            tryEnqueue: () => false,
            addActiveDispatch: vi.fn(),
            removeActiveDispatch: vi.fn(),
            noteGenerationStarted: vi.fn(),
            setGeneratingVisual: vi.fn(),
            markNodeGenerating: vi.fn(),
            scheduleFrame: (callback) => callback(),
            generate,
        },
        ...overrides,
    };
    return {
        runtime,
        sessionIds,
        selectNode,
        generate,
        nodes: () => nodes,
        connections: () => connections,
        setNodes: (next: CanvasNode[]) => { nodes = next; },
    };
}

describe('canvas agent create node action', () => {
    it('creates, selects, queues generation, and removes only legacy sequence edges', async () => {
        const state = createRuntime();
        state.runtime.generation.tryEnqueue = vi.fn(() => true);
        state.runtime.generation.hasQueueDispatcher = () => true;
        const result = await executeCanvasAgentCreateNode('create_node', {
            id: 'new-gen',
            type: 'gen-image',
            prompt: 'cinematic scene',
            x: 120,
            y: 80,
            run: true,
            select: true,
        }, state.runtime);

        expect(result).toMatchObject({
            ok: true,
            nodeId: 'new-gen',
            reused: false,
            submittedNodeIds: ['new-gen'],
            workflowComplete: true,
        });
        expect(state.nodes()).toHaveLength(1);
        expect(state.nodes()[0]).toMatchObject({
            id: 'new-gen',
            prompt: 'cinematic scene',
            x: 120,
            y: 80,
        });
        expect(state.nodes()[0].content || '').toBe('');
        expect(state.connections().map((connection) => connection.id)).toEqual(['real']);
        expect(state.sessionIds.has('new-gen')).toBe(true);
        expect(state.selectNode).toHaveBeenCalledWith('new-gen');
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('chains 16:9 gen cards by committed width plus the gap, not a 250 placeholder', async () => {
        const state = createRuntime();
        for (const name of ['海报1', '海报2', '海报3']) {
            await executeCanvasAgentCreateNode('create_node', {
                type: 'gen-image',
                forceNew: true,
                nodeName: name,
                prompt: `${name} 复古海报`,
                settings: { ratio: '16:9' },
            }, state.runtime);
        }
        const cards = state.nodes().filter((node) => node.type === 'gen-image');
        expect(cards).toHaveLength(3);
        expect(cards[0].width).toBe(444);
        expect(cards[1].x).toBe(cards[0].x + cards[0].width + ELEMENT_X_GAP);
        expect(cards[2].x).toBe(cards[1].x + cards[1].width + ELEMENT_X_GAP);
        expect(cards[2].x - cards[0].x).toBeGreaterThan(2 * (250 + ELEMENT_X_GAP));
        expect(cards[1].y).toBe(cards[0].y);
        expect(cards[2].y).toBe(cards[0].y);
    });

    it('does not auto-run a generation node when the prompt is still empty', async () => {
        const state = createRuntime();
        state.runtime.generation.tryEnqueue = vi.fn(() => true);
        const result = await executeCanvasAgentCreateNode('create_node', {
            id: 'empty-gen',
            type: 'gen-image',
            run: true,
        }, state.runtime);

        expect(result).toMatchObject({ ok: true, nodeId: 'empty-gen' });
        expect(result.submittedNodeIds).toBeUndefined();
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('fails empty input-image creates instead of leaving a blank canvas node', async () => {
        const state = createRuntime();
        const result = await executeCanvasAgentCreateNode(
            'create_node',
            { type: 'input-image' },
            state.runtime,
        );

        expect(result).toMatchObject({
            ok: false,
            error: 'input_image_asset_missing',
        });
        expect(state.nodes()).toHaveLength(0);
    });

    it('reuses a matching input image without appending a duplicate id', async () => {
        const state = createRuntime();
        state.setNodes([{
            id: 'input-existing',
            type: 'input-image',
            x: 20,
            y: 30,
            width: 250,
            height: 250,
            content: 'blob:old',
            _contentAssetId: 'asset-1',
            settings: {},
        }]);
        state.runtime.resolveInputImage = vi.fn(async () => ({
            content: 'blob:resolved',
            settings: { _localCacheAssetId: 'asset-1' },
            _contentAssetId: 'asset-1',
        }));
        const result = await executeCanvasAgentCreateNode(
            'create_node',
            { type: 'input-image' },
            state.runtime,
        );

        expect(result).toMatchObject({ ok: true, nodeId: 'input-existing', reused: true });
        expect(state.nodes()).toHaveLength(1);
        expect(state.nodes()[0]).toMatchObject({
            id: 'input-existing',
            content: 'blob:resolved',
            _contentAssetId: 'asset-1',
        });
    });

    it('dispatches create_gen_image directly when no production queue accepts it', async () => {
        const state = createRuntime();
        const result = await executeCanvasAgentCreateNode(
            'create_gen_image',
            { id: 'direct-gen', prompt: 'direct prompt' },
            state.runtime,
        );
        await Promise.resolve();

        expect(result).toMatchObject({
            ok: true,
            submittedNodeIds: ['direct-gen'],
            workflowComplete: true,
        });
        expect(state.generate).toHaveBeenCalledOnce();
        expect(state.runtime.generation.addActiveDispatch).toHaveBeenCalledWith('direct-gen');
        expect(state.runtime.generation.removeActiveDispatch).toHaveBeenCalledWith('direct-gen');
    });

    it('does not auto-run video nodes waiting for explicit user playback', async () => {
        const state = createRuntime();
        const tryEnqueue = vi.fn(() => true);
        state.runtime.generation.tryEnqueue = tryEnqueue;
        const result = await executeCanvasAgentCreateNode('create_node', {
            id: 'video-1',
            type: 'gen-video',
            run: true,
            settings: { _agentAwaitUserPlay: true },
        }, state.runtime);

        expect(result).toMatchObject({ ok: true, nodeId: 'video-1', reused: false });
        expect(result.submittedNodeIds).toBeUndefined();
        expect(tryEnqueue).not.toHaveBeenCalled();
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('reports a synchronous generation dispatch failure and clears its visual state', async () => {
        const state = createRuntime();
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        state.runtime.generation.generate = vi.fn(() => {
            throw new Error('dispatch failed');
        });
        const result = await executeCanvasAgentCreateNode(
            'create_gen_image',
            { id: 'failed-gen', prompt: 'prompt' },
            state.runtime,
        );

        expect(result).toEqual({
            ok: false,
            nodeId: 'failed-gen',
            error: '生成流程未能启动',
        });
        expect(state.runtime.generation.removeActiveDispatch)
            .toHaveBeenCalledWith('failed-gen');
        expect(state.runtime.generation.setGeneratingVisual)
            .toHaveBeenLastCalledWith('failed-gen', false);
        errorSpy.mockRestore();
    });

    it.each([
        ['displayed url', { content: 'https://oss.example.com/images/cat.png' }],
        ['original file path', { filePath: 'C:\\Images\\Cat.PNG' }],
        ['asset id', { assetId: 'asset-cat' }],
        ['source node id', { sourceNodeId: 'finished-gen' }],
    ])('reuses an image already on the canvas by its %s instead of uploading it', async (_label, source) => {
        const state = createRuntime();
        state.setNodes([
            { id: 'finished-gen', type: 'gen-image', x: 0, y: 0, width: 250, height: 250, settings: {} },
            {
                id: 'cat-ref', type: 'input-image', x: 300, y: 0, width: 250, height: 250,
                content: 'https://oss.example.com/images/cat.png',
                settings: { _contentAssetId: 'asset-cat', _codexSourceUrl: 'file:///c:/images/cat.png' },
            },
        ]);
        const result = await executeCanvasAgentCreateNode('create_node', { type: 'input-image', ...source }, state.runtime);
        expect(result).toMatchObject({ ok: true, reused: true,
            nodeId: 'sourceNodeId' in source ? 'finished-gen' : 'cat-ref' });
        expect(state.nodes()).toHaveLength(2);
        expect(state.runtime.resolveInputImage).not.toHaveBeenCalled();
    });

    it('still uploads when forceNew is set or the image is not on the canvas', async () => {
        const state = createRuntime();
        state.setNodes([{ id: 'cat-ref', type: 'input-image', x: 0, y: 0, width: 250, height: 250,
            content: 'https://oss.example.com/images/cat.png', settings: {} }]);
        await executeCanvasAgentCreateNode('create_node',
            { type: 'input-image', content: 'https://oss.example.com/images/cat.png', forceNew: true }, state.runtime);
        await executeCanvasAgentCreateNode('create_node',
            { type: 'input-image', content: 'https://oss.example.com/images/dog.png' }, state.runtime);
        expect(state.runtime.resolveInputImage).toHaveBeenCalledTimes(2);
    });
});
