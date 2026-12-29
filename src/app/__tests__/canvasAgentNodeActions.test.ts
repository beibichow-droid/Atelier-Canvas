import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import {
    resolveCanvasAgentNode,
    type CanvasAgentMutationRuntime,
} from '../canvasAgent/canvasAgentActionRuntime';
import { executeCanvasAgentUpdateNode } from '../canvasAgent/canvasAgentNodeActions';

function canvasNode(id: string, type: CanvasNode['type'], extras: Partial<CanvasNode> = {}): CanvasNode {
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
    };
}

function setup(initialNode: CanvasNode) {
    let nodes = [initialNode];
    const mutations: Pick<CanvasAgentMutationRuntime, 'commitNodes' | 'resolveNode'> = {
        resolveNode: (value) => resolveCanvasAgentNode(value, nodes),
        commitNodes: (updater) => {
            nodes = updater(nodes);
            return nodes;
        },
    };
    return { mutations, node: () => nodes[0] };
}

describe('canvas agent update node action', () => {
    it.each(['gen-image', 'gen-video', 'text-node'] as const)(
        'keeps prompt text separate from %s media output', async (type) => {
            const state = setup(canvasNode('target', type, { content: 'https://cdn.example.com/result.png' }));
            await executeCanvasAgentUpdateNode({ nodeId: 'target', prompt: 'new prompt' }, {
                mutations: state.mutations,
                buildSettings: () => ({}),
                resolveInputImage: vi.fn(async () => null),
                hasInputImageAssets: () => false,
                shouldProtectGeneratedNode: () => false,
            });
            expect(state.node().content).toBe(type === 'text-node' ? 'new prompt' : 'https://cdn.example.com/result.png');
            expect(state.node().prompt).toBe('new prompt');
        },
    );

    it('updates prompt, settings, and project metadata without leaking setting aliases', async () => {
        const state = setup(canvasNode('gen-1', 'gen-image', {
            nodeName: '旧方案',
            prompt: 'old',
            settings: { ratio: '1:1' },
        }));
        const result = await executeCanvasAgentUpdateNode({
            nodeId: '旧方案',
            prompt: 'new prompt',
            ratio: '16:9',
            settings: { projectVersionGroup: 'v2' },
            projectAssetRole: 'selected_output',
            projectAssetNote: 'approved',
        }, {
            mutations: state.mutations,
            buildSettings: (payload) => ({ ratio: payload.ratio }),
            resolveInputImage: vi.fn(async () => null),
            hasInputImageAssets: () => false,
            shouldProtectGeneratedNode: () => false,
        });

        expect(result).toEqual({
            ok: true,
            nodeId: 'gen-1',
            projectAssetRole: 'selected_output',
            projectVersionGroup: 'v2',
            projectAssetNote: 'approved',
        });
        expect(state.node()).toMatchObject({
            prompt: 'new prompt',
            projectAssetRole: 'selected_output',
            projectVersionGroup: 'v2',
            projectAssetNote: 'approved',
            settings: { ratio: '16:9' },
        });
        expect(state.node()).not.toHaveProperty('ratio');
        expect(state.node().content || '').toBe('');
    });

    it('preserves the redesign guard contract without mutating the node', async () => {
        const original = canvasNode('gen-1', 'gen-image', { prompt: 'old' });
        const state = setup(original);
        const commitSpy = vi.spyOn(state.mutations, 'commitNodes');
        const result = await executeCanvasAgentUpdateNode({
            nodeId: 'gen-1',
            prompt: 'replacement',
        }, {
            mutations: state.mutations,
            buildSettings: () => ({}),
            resolveInputImage: vi.fn(async () => null),
            hasInputImageAssets: () => false,
            shouldProtectGeneratedNode: () => true,
        });

        expect(result).toMatchObject({ ok: false, hint: '用户要求换风格/重做，勿 update_node 旧方案' });
        expect(commitSpy).not.toHaveBeenCalled();
        expect(state.node()).toBe(original);
    });

    it('retries the first chat asset for input images and applies its cache metadata', async () => {
        const state = setup(canvasNode('input-1', 'input-image'));
        const resolveInputImage = vi.fn(async (payload: Record<string, unknown>) =>
            payload.imageIndex === 1
                ? {
                      content: 'blob:resolved',
                      settings: { originalUrl: 'https://cdn.example.com/original.png' },
                      _contentAssetId: 'asset-1',
                  }
                : null,
        );
        const result = await executeCanvasAgentUpdateNode({ nodeId: 'input-1' }, {
            mutations: state.mutations,
            buildSettings: (payload) => ({ ...(payload.settings as object) }),
            resolveInputImage,
            hasInputImageAssets: () => true,
            shouldProtectGeneratedNode: () => false,
        });

        expect(result).toMatchObject({ ok: true, nodeId: 'input-1' });
        expect(resolveInputImage).toHaveBeenCalledTimes(2);
        expect(resolveInputImage.mock.calls[1][0]).toMatchObject({ imageIndex: 1 });
        expect(state.node()).toMatchObject({
            content: 'blob:resolved',
            _contentAssetId: 'asset-1',
            settings: { originalUrl: 'https://cdn.example.com/original.png' },
        });
    });

    it('reports missing targets with the original action result shape', async () => {
        const state = setup(canvasNode('only', 'text-node'));
        const result = await executeCanvasAgentUpdateNode({ nodeId: 'missing' }, {
            mutations: state.mutations,
            buildSettings: () => ({}),
            resolveInputImage: vi.fn(async () => null),
            hasInputImageAssets: () => false,
            shouldProtectGeneratedNode: () => false,
        });
        expect(result).toEqual({
            ok: false,
            nodeId: 'missing',
            error: 'node not found: missing',
            hint: '请用 get_canvas_state 返回的节点 id（不要用 nodeName）',
        });
    });
});
