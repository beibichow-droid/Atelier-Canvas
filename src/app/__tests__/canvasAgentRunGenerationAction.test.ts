import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import {
    resolveCanvasAgentNode,
    type CanvasAgentMutationRuntime,
} from '../canvasAgent/canvasAgentActionRuntime';
import {
    executeCanvasAgentRunGeneration,
    type CanvasAgentRunGenerationRuntime,
} from '../canvasAgent/canvasAgentRunGenerationAction';

function genNode(extras: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'gen',
        type: 'gen-image',
        nodeName: '生成方案',
        x: 0,
        y: 0,
        width: 250,
        height: 250,
        prompt: 'ready prompt',
        settings: { _autoCreatedPreviewId: 'stale-preview' },
        ...extras,
    };
}

function setup(overrides: Partial<CanvasAgentRunGenerationRuntime> = {}) {
    let nodes = [genNode()];
    let connections: Connection[] = [];
    const mutations: CanvasAgentMutationRuntime = {
        getNodes: () => nodes,
        getConnections: () => connections,
        resolveNode: (value) => resolveCanvasAgentNode(value, nodes),
        generateId: () => 'unused',
        commitNodes: (updater) => {
            nodes = updater(nodes);
            return nodes;
        },
        commitConnections: (updater) => {
            connections = updater(connections);
            return connections;
        },
    };
    const generate = vi.fn(async () => undefined);
    const executeNode = vi.fn();
    const runtime: CanvasAgentRunGenerationRuntime = {
        mutations,
        hasActiveDispatch: () => false,
        hasActiveHistoryTask: () => false,
        tryEnqueue: () => null,
        addActiveDispatch: vi.fn(),
        removeActiveDispatch: vi.fn(),
        noteGenerationStarted: vi.fn(),
        setGeneratingVisual: vi.fn(),
        markNodeGenerating: vi.fn(),
        scheduleDelay: (callback) => callback(),
        mergeGenerationPreferences: (settings) => ({ ...settings, ratio: '16:9' }),
        generate,
        executeNode,
        warn: vi.fn(),
        error: vi.fn(),
        ...overrides,
    };
    return {
        runtime,
        generate,
        executeNode,
        nodes: () => nodes,
        setNodes: (next: CanvasNode[]) => { nodes = next; },
    };
}

describe('canvas agent run generation action', () => {
    it('starts generate itself when the production queue has no dispatcher', async () => {
        const state = setup({
            tryEnqueue: () => ({ status: 'queued' }),
            hasQueueDispatcher: () => false,
        });
        const result = await executeCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        );
        expect(result).toMatchObject({
            ok: true,
            nodeId: 'gen',
            submittedNodeIds: ['gen'],
        });
        expect(state.generate).toHaveBeenCalledOnce();
        expect(state.runtime.setGeneratingVisual).toHaveBeenCalledWith('gen', true);
    });

    it('lets the dispatcher own an already running queue job', async () => {
        const state = setup({
            tryEnqueue: () => ({ status: 'running' }),
            hasQueueDispatcher: () => true,
        });
        const result = await executeCanvasAgentRunGeneration(
            { nodeId: '生成方案' },
            state.runtime,
        );
        expect(result).toMatchObject({
            ok: true,
            nodeId: 'gen',
            submittedNodeIds: ['gen'],
            workflowComplete: true,
        });
        expect(state.runtime.addActiveDispatch).not.toHaveBeenCalled();
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('respects queue concurrency instead of directly starting a waiting job', async () => {
        const state = setup({
            tryEnqueue: () => ({ status: 'queued' }),
            hasQueueDispatcher: () => true,
        });
        const result = await executeCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        );
        expect(result).toMatchObject({
            ok: true,
            nodeId: 'gen',
            submittedNodeIds: ['gen'],
        });
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('re-reads the latest node, merges preferences, and dispatches after 40ms', async () => {
        const scheduledDelays: number[] = [];
        const state = setup({
            scheduleDelay: (callback, delayMs) => {
                scheduledDelays.push(delayMs);
                callback();
            },
        });
        const result = await executeCanvasAgentRunGeneration(
            { nodeId: '生成方案' },
            state.runtime,
        );
        await Promise.resolve();

        expect(scheduledDelays).toEqual([40]);
        expect(result).toMatchObject({
            ok: true,
            nodeId: 'gen',
            submittedNodeIds: ['gen'],
            workflowComplete: true,
            hint: expect.stringContaining('生成方案 → gen'),
        });
        expect(state.generate).toHaveBeenCalledWith(expect.objectContaining({
            id: 'gen',
            settings: expect.objectContaining({
                _autoCreatedPreviewId: undefined,
                ratio: '16:9',
            }),
        }));
        expect(state.runtime.addActiveDispatch).toHaveBeenCalledWith('gen');
        expect(state.runtime.removeActiveDispatch).toHaveBeenCalledWith('gen');
    });

    it('cleans up when the node disappears before delayed dispatch', async () => {
        let scheduled: (() => void) | null = null;
        const state = setup({ scheduleDelay: (callback) => { scheduled = callback; } });
        const resultPromise = executeCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        );
        state.setNodes([]);
        scheduled?.();
        const result = await resultPromise;

        expect(result).toEqual({
            ok: false,
            nodeId: 'gen',
            error: 'generation dispatch failed, node not found: gen',
        });
        expect(state.runtime.setGeneratingVisual).toHaveBeenLastCalledWith('gen', false);
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('falls back to the regular executor if the node type changes before dispatch', async () => {
        let scheduled: (() => void) | null = null;
        const state = setup({ scheduleDelay: (callback) => { scheduled = callback; } });
        const resultPromise = executeCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        );
        state.setNodes([genNode({ type: 'text-node' })]);
        scheduled?.();
        const result = await resultPromise;

        expect(result).toEqual({ ok: true, nodeId: 'gen', hint: '已调用节点执行流程' });
        expect(state.executeNode).toHaveBeenCalledWith('gen');
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('cancels dispatch if a video starts waiting for user playback during the delay', async () => {
        let scheduled: (() => void) | null = null;
        const state = setup({ scheduleDelay: (callback) => { scheduled = callback; } });
        state.setNodes([genNode({ type: 'gen-video' })]);
        const resultPromise = executeCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        );
        state.setNodes([genNode({
            type: 'gen-video',
            settings: { _agentAwaitUserPlay: true },
        })]);
        scheduled?.();
        const result = await resultPromise;

        expect(result).toEqual({
            ok: false,
            nodeId: 'gen',
            error: '分镜视频等待用户在画布点击播放',
        });
        expect(state.runtime.setGeneratingVisual).toHaveBeenLastCalledWith('gen', false);
        expect(state.generate).not.toHaveBeenCalled();
    });

    it('does not claim the job was submitted when generate refuses to start', async () => {
        const state = setup({
            generate: () => undefined,
        });
        const result = await executeCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        );
        expect(result).toMatchObject({
            ok: false,
            nodeId: 'gen',
            error: 'generation_prompt_missing',
        });
        expect(state.runtime.setGeneratingVisual).toHaveBeenLastCalledWith('gen', false);
        expect(state.runtime.removeActiveDispatch).toHaveBeenCalledWith('gen');
    });

    it('rejects a project change during the delayed dispatch without starting generation', async () => {
        let callback: (() => void) | undefined;
        const state = setup({ scheduleDelay: cb => { callback = cb; }, assertCurrent: () => { throw new Error('project changed'); } });
        const pending = executeCanvasAgentRunGeneration({ nodeId: 'gen' }, state.runtime);
        callback!();
        expect(await pending).toMatchObject({ ok: false, error: 'project changed' });
        expect(state.runtime.generate).not.toHaveBeenCalled();
    });

    it('returns a failure and restores the visual flag after a synchronous throw', async () => {
        const state = setup({
            generate: () => {
                throw new Error('cannot dispatch');
            },
        });
        const result = await executeCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        );
        expect(result).toEqual({
            ok: false,
            nodeId: 'gen',
            error: 'cannot dispatch',
            hint: '生成流程未能启动',
        });
        expect(state.runtime.setGeneratingVisual).toHaveBeenLastCalledWith('gen', false);
        expect(state.runtime.removeActiveDispatch).toHaveBeenCalledWith('gen');
    });
});
