import { describe, expect, it, vi } from 'vitest';
import { ELEMENT_X_GAP } from '../../utils/canvasAgentTaskShape';
import type { CanvasNode } from '../../types';
import { resolveCanvasAgentNode } from '../canvasAgent/canvasAgentActionRuntime';
import {
    prepareCanvasAgentCreateNode,
    type CanvasAgentCreateNodePolicyRuntime,
} from '../canvasAgent/canvasAgentCreateNodePolicy';
import { createCanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';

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

function policyRuntime(
    nodes: CanvasNode[],
    overrides: Partial<CanvasAgentCreateNodePolicyRuntime> = {},
): CanvasAgentCreateNodePolicyRuntime {
    let sequence = 0;
    return {
        mutations: {
            getNodes: () => nodes,
            resolveNode: (value) => resolveCanvasAgentNode(value, nodes),
            generateId: () => `generated-${++sequence}`,
        },
        sessionCreatedGeneratedNodeIds: new Set(),
        forceNewGeneratedNode: false,
        layoutState: createCanvasAgentAutoLayoutState(),
        selectedNodeId: null,
        getViewportCenter: () => ({ x: 500, y: 400 }),
        buildSettings: (payload) => ({ ...((payload.settings as object) || {}) }),
        mergeGenerationPreferences: (settings) => settings,
        resolveInputImage: vi.fn(async () => null),
        hasInputImageAssets: () => false,
        reportInputImageError: vi.fn(),
        ...overrides,
    };
}

describe('canvas agent create node policy', () => {
    it('reuses a blank generated node only when reuse policy permits it', async () => {
        const reusable = node('blank-gen', 'gen-image');
        const plan = await prepareCanvasAgentCreateNode(
            'create_node',
            { type: 'gen-image' },
            policyRuntime([reusable]),
        );
        expect(plan.id).toBe('blank-gen');
        expect(plan.existingNode).toBe(reusable);
    });

    it('resolves the existing node after input-image fingerprint reuse', async () => {
        const reusable = node('input-existing', 'input-image', {
            content: 'blob:old-preview',
            _contentAssetId: 'asset-1',
        });
        const resolveInputImage = vi.fn(async () => ({
            content: 'blob:new-preview',
            settings: { _localCacheAssetId: 'asset-1' },
            _contentAssetId: 'asset-1',
            nodeName: '用户附件',
        }));
        const plan = await prepareCanvasAgentCreateNode(
            'create_node',
            { type: 'input-image' },
            policyRuntime([reusable], { resolveInputImage }),
        );

        expect(plan.id).toBe('input-existing');
        expect(plan.existingNode).toBe(reusable);
        expect(plan.payloadForNode).toMatchObject({
            content: 'blob:new-preview',
            _contentAssetId: 'asset-1',
        });
    });

    it('uses compact 16:9 display size for spacing when no node size is requested', async () => {
        const runtime = policyRuntime([]);
        const first = await prepareCanvasAgentCreateNode(
            'create_node',
            { type: 'gen-image', forceNew: true, settings: { ratio: '16:9' } },
            runtime,
        );
        const second = await prepareCanvasAgentCreateNode(
            'create_node',
            { type: 'gen-image', forceNew: true, settings: { ratio: '16:9' } },
            runtime,
        );
        expect(first.size).toEqual({ width: 444, height: 250 });
        expect(second.position.x).toBe(first.position.x + first.size.width + ELEMENT_X_GAP);
        expect(second.position.y).toBe(first.position.y);
    });

    it('normalizes oversized media dimensions while retaining the requested ratio', async () => {
        const plan = await prepareCanvasAgentCreateNode(
            'create_node',
            { type: 'gen-image', width: 1920, height: 1080, forceNew: true },
            policyRuntime([]),
        );
        expect(plan.normalizeMediaNodeSize).toBe(true);
        expect(plan.size).toEqual({ width: 360, height: 203 });
    });

    it('retries the first attachment after input-image resolution fails', async () => {
        const reportInputImageError = vi.fn();
        const resolveInputImage = vi
            .fn()
            .mockRejectedValueOnce(new Error('bad source'))
            .mockResolvedValueOnce({ content: 'blob:fallback', settings: {} });
        const plan = await prepareCanvasAgentCreateNode(
            'create_node',
            { type: 'input-image' },
            policyRuntime([], {
                resolveInputImage,
                hasInputImageAssets: () => true,
                reportInputImageError,
            }),
        );
        expect(reportInputImageError).toHaveBeenCalledOnce();
        expect(resolveInputImage.mock.calls[1][0]).toMatchObject({ imageIndex: 1 });
        expect(plan.payloadForNode.content).toBe('blob:fallback');
    });

    it('does not fall back to image 1 when a later attachment was requested', async () => {
        const resolveInputImage = vi.fn().mockRejectedValue(new Error('missing image 3'));
        const plan = await prepareCanvasAgentCreateNode(
            'create_node',
            { type: 'input-image', imageIndex: 3 },
            policyRuntime([], {
                resolveInputImage,
                hasInputImageAssets: () => true,
            }),
        );
        expect(resolveInputImage).toHaveBeenCalledOnce();
        expect(resolveInputImage.mock.calls[0][0]).toMatchObject({ imageIndex: 3 });
        expect(plan.imagePayload).toBeNull();
        expect(plan.payloadForNode.content).toBeUndefined();
    });
});
