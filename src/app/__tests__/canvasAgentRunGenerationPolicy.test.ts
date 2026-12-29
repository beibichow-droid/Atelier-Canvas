import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    resolveCanvasAgentNode,
    type CanvasAgentMutationRuntime,
} from '../canvasAgent/canvasAgentActionRuntime';
import {
    prepareCanvasAgentRunGeneration,
    type CanvasAgentRunGenerationPolicyRuntime,
} from '../canvasAgent/canvasAgentRunGenerationPolicy';

function node(id: string, type: CanvasNode['type'], extras: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id,
        type,
        nodeName: id,
        x: 0,
        y: 0,
        width: 250,
        height: 250,
        settings: {},
        ...extras,
    };
}

function setup(
    initialNodes: CanvasNode[],
    overrides: Partial<CanvasAgentRunGenerationPolicyRuntime> = {},
) {
    let nodes = initialNodes;
    const mutations: Pick<
        CanvasAgentMutationRuntime,
        'commitNodes' | 'getNodes' | 'resolveNode'
    > = {
        getNodes: () => nodes,
        resolveNode: (value) => resolveCanvasAgentNode(value, nodes),
        commitNodes: (updater) => {
            nodes = updater(nodes);
            return nodes;
        },
    };
    const runtime: CanvasAgentRunGenerationPolicyRuntime = {
        mutations,
        hasActiveDispatch: () => false,
        hasActiveHistoryTask: () => false,
        warn: vi.fn(),
        ...overrides,
    };
    return { runtime, nodes: () => nodes };
}

describe('canvas agent run generation policy', () => {
    it('keeps an empty node id as a no-op and reports unresolved placeholders', () => {
        const state = setup([]);
        expect(prepareCanvasAgentRunGeneration({}, state.runtime))
            .toEqual({ kind: 'complete', result: null });
        expect(prepareCanvasAgentRunGeneration(
            { nodeId: '{{createdNodeId}}' },
            state.runtime,
        )).toMatchObject({
            kind: 'complete',
            result: {
                ok: false,
                nodeId: '{{createdNodeId}}',
                hint: expect.stringContaining('未解析占位符'),
            },
        });
    });

    it('rejects reference nodes before dispatch', () => {
        const state = setup([node('ref', 'input-image')]);
        expect(prepareCanvasAgentRunGeneration(
            { nodeId: 'ref' },
            state.runtime,
        )).toMatchObject({
            kind: 'complete',
            result: {
                ok: false,
                error: 'run_generation target must be a generation node, got input-image',
            },
        });
    });

    it('treats active dispatches and real history tasks as successful deduplication', () => {
        const target = node('gen', 'gen-image', { prompt: 'ready' });
        for (const overrides of [
            { hasActiveDispatch: () => true },
            { hasActiveHistoryTask: () => true },
        ]) {
            const state = setup([target], overrides);
            expect(prepareCanvasAgentRunGeneration(
                { nodeId: 'gen' },
                state.runtime,
            )).toMatchObject({
                kind: 'complete',
                result: {
                    ok: true,
                    submittedNodeIds: ['gen'],
                    hint: expect.stringContaining('跳过重复提交'),
                },
            });
        }
    });

    it('requires a prompt for image generation nodes', () => {
        const state = setup([node('gen', 'gen-image')]);
        expect(prepareCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        )).toMatchObject({
            kind: 'complete',
            result: {
                ok: false,
                error: 'generation_prompt_missing',
                hint: expect.stringContaining('未写入提示词'),
            },
        });
    });

    it('rejects a too-short prompt instead of sending the generation job', () => {
        const state = setup([node('gen', 'gen-image', { prompt: '海报' })]);
        expect(prepareCanvasAgentRunGeneration(
            { nodeId: 'gen' },
            state.runtime,
        )).toMatchObject({
            kind: 'complete',
            result: {
                ok: false,
                error: 'generation_prompt_missing',
            },
        });
    });

    it('commits an inline prompt synchronously before dispatch', () => {
        const state = setup([node('gen', 'gen-image')]);
        const result = prepareCanvasAgentRunGeneration({
            nodeId: 'gen',
            prompt: 'complete generation prompt',
        }, state.runtime);
        expect(result).toMatchObject({ kind: 'ready', nodeId: 'gen' });
        expect(state.nodes()[0].prompt).toBe('complete generation prompt');
    });

    it('writes the inline prompt even when the node already has a shorter one', () => {
        const state = setup([node('gen', 'gen-image', { prompt: '短' })]);
        const result = prepareCanvasAgentRunGeneration({
            nodeId: 'gen',
            prompt: '成品3-冰羽法师独立卡牌，蓝白羽纹与法杖',
        }, state.runtime);
        expect(result).toMatchObject({ kind: 'ready', nodeId: 'gen' });
        expect(state.nodes()[0].prompt).toBe('成品3-冰羽法师独立卡牌，蓝白羽纹与法杖');
    });

    it('keeps storyboard video generation paused without a force flag', () => {
        const state = setup([node('video', 'gen-video', {
            prompt: 'storyboard shot waiting for play',
            settings: { _agentAwaitUserPlay: true },
        })]);
        expect(prepareCanvasAgentRunGeneration(
            { nodeId: 'video' },
            state.runtime,
        )).toEqual({ kind: 'complete', result: null });
        expect(state.runtime.warn).toHaveBeenCalledOnce();
    });
});
