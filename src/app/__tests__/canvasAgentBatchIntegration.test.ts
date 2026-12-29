import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { createCanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';
import { buildCanvasAgentPlatformGroupsCapability } from '../../utils/canvasAgentPlatformGroups';
import { resolveCanvasAgentNode } from '../canvasAgent/canvasAgentActionRuntime';
import { prepareCanvasAgentAction } from '../canvasAgent/canvasAgentActionPreparation';
import { executeCanvasAgentBatch } from '../canvasAgent/canvasAgentBatchAction';
import { createCanvasAgentMutationRuntime } from '../canvasAgent/canvasAgentMutationRuntime';
import { executeCanvasAgentCreateNode } from '../canvasAgent/canvasAgentCreateNodeAction';
import { executeCanvasAgentConnectNodes } from '../canvasAgent/canvasAgentConnectionActions';
import { executeCanvasAgentUpdateNode } from '../canvasAgent/canvasAgentNodeActions';
import { executeCanvasAgentRunGeneration } from '../canvasAgent/canvasAgentRunGenerationAction';
import { buildCanvasAgentSettings } from '../canvasAgent/canvasAgentSettings';
import { markCanvasAgentNodeGenerating } from '../canvasAgent/canvasAgentGenerationDispatch';

describe('canvas agent batch integration with document mutations', () => {
    it('creates, connects, updates and queues against fresh refs while canvas interaction defers React', async () => {
        const existing: CanvasNode = { id: 'old-empty', type: 'gen-image', x: 0, y: 0, width: 220, height: 220 };
        const nodesRef = { current: [existing] };
        const connectionsRef = { current: [] as Connection[] };
        const idleCommits: Array<() => void> = [];
        const setNodes = vi.fn();
        const setConnections = vi.fn();
        let sequence = 0;
        const mutations = createCanvasAgentMutationRuntime({
            nodesRef, connectionsRef,
            deferredNodeCommitQueuedRef: { current: false },
            deferredConnectionCommitQueuedRef: { current: false },
            setNodes, setConnections,
            deferFlush: true,
            isInteracting: () => true,
            deferUntilIdle: (callback) => { idleCommits.push(callback); },
            resolveNode: (id) => resolveCanvasAgentNode(id, nodesRef.current),
            generateId: () => `id-${++sequence}`,
        });
        const generation = {
            tryEnqueue: vi.fn(() => true),
            addActiveDispatch: vi.fn(), removeActiveDispatch: vi.fn(),
            noteGenerationStarted: vi.fn(), setGeneratingVisual: vi.fn(),
            markNodeGenerating: (id: string) => markCanvasAgentNodeGenerating(mutations, id),
            scheduleFrame: (callback: () => void) => callback(),
            generate: vi.fn(() => Promise.resolve()),
        };
        const result = await executeCanvasAgentBatch({ actions: [
            { action: 'create_node', payload: { id: 'ref', type: 'input-image', content: 'https://example.com/ref.png' } },
            { action: 'create_node', payload: { id: 'gen', type: 'gen-image', prompt: 'initial' } },
            { action: 'connect_nodes', payload: { from: 'NEW_NODE_1', to: 'NEW_NODE_2' } },
            { action: 'update_node', payload: { prompt: 'final prompt', ratio: '16:9', resolution: '2K' } },
            { action: 'run_generation' },
        ] }, 'integrated-batch', {
            getNodes: mutations.getNodes,
            executeAction: async (message) => {
                const prepared = prepareCanvasAgentAction(message, {
                    nodes: nodesRef.current,
                    connections: connectionsRef.current,
                    preferences: { auto: true, mediaType: 'image' },
                    platformGroups: buildCanvasAgentPlatformGroupsCapability([], null),
                    redesignGate: false,
                    warn: vi.fn(),
                });
                if (prepared.kind === 'blocked') return prepared.result;
                const { action, payload } = prepared;
                if (action === 'create_node') return executeCanvasAgentCreateNode('create_node', payload, {
                    mutations,
                    sessionCreatedGeneratedNodeIds: new Set(), forceNewGeneratedNode: false,
                    layoutState: createCanvasAgentAutoLayoutState(), selectedNodeId: null,
                    getViewportCenter: () => ({ x: 100, y: 100 }),
                    buildSettings: buildCanvasAgentSettings,
                    mergeGenerationPreferences: (settings) => settings,
                    resolveInputImage: async () => null,
                    hasInputImageAssets: () => false, reportInputImageError: vi.fn(),
                    markSessionCreatedGeneratedNode: vi.fn(), selectNode: vi.fn(), generation,
                });
                if (action === 'connect_nodes') return executeCanvasAgentConnectNodes(payload, mutations)!;
                if (action === 'update_node') return (await executeCanvasAgentUpdateNode(payload, {
                    mutations, buildSettings: buildCanvasAgentSettings,
                    resolveInputImage: async () => null,
                    hasInputImageAssets: () => false, shouldProtectGeneratedNode: () => false,
                }))!;
                return (await executeCanvasAgentRunGeneration(payload, {
                    mutations, ...generation,
                    hasActiveDispatch: () => false, hasActiveHistoryTask: () => false,
                    tryEnqueue: (id) => {
                        expect(mutations.resolveNode(id)?.prompt).toBe('final prompt');
                        expect(connectionsRef.current).toEqual([expect.objectContaining({ from: 'ref', to: 'gen' })]);
                        return { status: 'queued' };
                    },
                    scheduleDelay: (callback) => callback(),
                    mergeGenerationPreferences: (settings) => settings,
                    executeNode: vi.fn(), warn: vi.fn(), error: vi.fn(),
                }))!;
            },
        });

        expect(result).toMatchObject({ ok: true, partial: false, submittedNodeIds: ['gen'] });
        expect(result.actionResults).toHaveLength(5);
        expect(nodesRef.current[0]).toBe(existing);
        expect(mutations.resolveNode('gen')).toMatchObject({
            prompt: 'final prompt', settings: { ratio: '16:9', resolution: '2K' },
        });
        expect(generation.generate).toHaveBeenCalledOnce();
        expect(generation.generate).toHaveBeenCalledWith(expect.objectContaining({
            id: 'gen',
            prompt: 'final prompt',
        }));
        expect(setNodes).not.toHaveBeenCalled();
        expect(setConnections).not.toHaveBeenCalled();
        expect(idleCommits).toHaveLength(2);
        idleCommits.forEach((commit) => commit());
        expect(setNodes).toHaveBeenCalledOnce();
        expect(setConnections).toHaveBeenCalledOnce();
    });
});
