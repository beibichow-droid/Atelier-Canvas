import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { buildCanvasAgentPlatformGroupsCapability } from '../../utils/canvasAgentPlatformGroups';
import { prepareCanvasAgentAction } from '../canvasAgent/canvasAgentActionPreparation';
import { buildCanvasAgentSettings } from '../canvasAgent/canvasAgentSettings';

const node = (id: string, type: string): CanvasNode => ({ id, type, x: 0, y: 0, width: 220, height: 220 });
const context = () => ({
    nodes: [node('reference', 'input-image'), node('generator', 'gen-image')],
    connections: [],
    preferences: { auto: true, mediaType: 'image' as const },
    platformGroups: buildCanvasAgentPlatformGroupsCapability([], null),
    redesignGate: false,
    warn: vi.fn(),
});

describe('canvas agent entry policy', () => {
    it('rejects unknown actions and still validates forbidden nested settings', () => {
        expect(prepareCanvasAgentAction({ action: 'invented' }, context())).toMatchObject({
            kind: 'blocked', result: { ok: false, error: 'action denied: invented' },
        });
        expect(() => prepareCanvasAgentAction({ action: 'create_node', payload: {
            type: 'gen-image', settings: { apiKey: 'not-a-real-key' },
        } }, context())).toThrow('forbidden field');
    });

    it('connects an existing generated image directly instead of swapping in another reference', () => {
        const state = context();
        state.nodes.push(node('other-generator', 'gen-image'));
        const prepared = prepareCanvasAgentAction({ action: 'connect_nodes', payload: {
            from: 'other-generator', to: 'generator',
        } }, state);
        expect(prepared).toMatchObject({
            kind: 'ready', payload: { from: 'other-generator', to: 'generator' },
        });
    });

    it('preserves an explicitly requested generated-image source without changing ordinary connection policy', () => {
        const state = context();
        state.nodes.push(node('downstream', 'gen-image'));
        expect(prepareCanvasAgentAction({ action: 'connect_nodes', payload: {
            from: 'generator', to: 'downstream', preserveSource: true,
        } }, state)).toMatchObject({ kind: 'ready', payload: { from: 'generator', to: 'downstream' } });
        expect(() => prepareCanvasAgentAction({ action: 'connect_nodes', payload: {
            from: 'generator', to: 'generator', preserveSource: true,
        } }, state)).toThrow('connection not allowed');
        for (let index = 0; index < 4; index++) {
            state.nodes.push(node(`ref-${index}`, 'input-image'));
        }
        expect(() => prepareCanvasAgentAction({ action: 'connect_nodes', payload: {
            from: 'generator', to: 'downstream', preserveSource: true,
        } }, { ...state, connections: [0, 1, 2, 3].map((index) => ({ id: `edge-${index}`, from: `ref-${index}`, to: 'downstream' })) })).toThrow('at most 4');
    });

    it('allows edit-only batches through the redesign gate but blocks generation aliases', () => {
        const gated = { ...context(), redesignGate: true };
        expect(prepareCanvasAgentAction({ action: 'batch_actions', payload: { actions: [
            { action: 'update_node', payload: { nodeId: 'generator', prompt: 'edit' } },
            { action: 'select_node', payload: { nodeId: 'generator' } },
        ] } }, gated).kind).toBe('ready');
        expect(prepareCanvasAgentAction({ action: 'batch_actions', payload: { actions: [
            { action: 'execute_node', payload: { nodeId: 'generator' } },
        ] } }, gated)).toMatchObject({ kind: 'blocked', result: { ok: false } });
    });

    it('validates gen_image as a complete action before any canvas mutation', () => {
        const prepared = prepareCanvasAgentAction({ action: 'gen_image', payload: {
            taskKey: 'fox-poster', prompt: 'a fox poster', referenceNodeIds: ['reference'], ratio: '9:16',
        } }, context());
        expect(prepared).toMatchObject({ kind: 'ready', action: 'gen_image', payload: {
            taskKey: 'fox-poster', referenceNodeIds: ['reference'], ratio: '9:16',
        } });
        expect(prepareCanvasAgentAction({ action: 'gen_image', payload: {
            taskKey: 'fox-poster', prompt: 'a fox poster', references: [],
        } }, { ...context(), redesignGate: true })).toMatchObject({ kind: 'blocked' });
    });

    it('promotes a finished gen-image reference to revisionOf instead of rejecting it', () => {
        const finished = {
            ...node('generator', 'gen-image'),
            content: 'data:image/png;base64,ABC',
            settings: { generatedImageUrl: 'data:image/png;base64,ABC' },
        };
        const prepared = prepareCanvasAgentAction({ action: 'gen_image', payload: {
            taskKey: 'boost-volume', prompt: '强化形体与材质体积', references: [{ nodeId: 'generator', use: 'primary' }],
        } }, { ...context(), nodes: [node('reference', 'input-image'), finished] });
        expect(prepared.kind).toBe('ready');
        if (prepared.kind !== 'ready') throw new Error('blocked');
        expect(prepared.payload.revisionOf).toMatchObject({ nodeId: 'generator' });
        expect(prepared.payload.references).toEqual([]);
    });

    it('retains explicit preference and settings precedence without mutating the request', () => {
        const payload = { type: 'gen-image', model: 'qwen-image-edit', ratio: '1:1', settings: { seed: 42 } };
        const prepared = prepareCanvasAgentAction({ action: 'create_node', payload }, {
            ...context(), preferences: { auto: false, mediaType: 'image', modelId: 'qwen-image-edit', ratio: '16:9', resolution: '2K' },
        });
        expect(prepared.kind).toBe('ready');
        if (prepared.kind !== 'ready') throw new Error('blocked');
        const settings = buildCanvasAgentSettings({ ...prepared.payload, batchSize: '3', useOss: false, duration: 5 });
        expect(settings).toMatchObject({ ratio: '16:9', resolution: '2K', seed: 42,
            _agentExplicitRatio: true, batchCount: 3, batchSize: 3, useOss: false, duration: 5 });
        expect(payload).toEqual({ type: 'gen-image', model: 'qwen-image-edit', ratio: '1:1', settings: { seed: 42 } });
    });

    it('lets gen_image choose a transparent background without the node UI setting', () => {
        expect(buildCanvasAgentSettings({
            prompt: 'red beret',
            background: 'transparent',
        })).toMatchObject({
            gptImageBackground: 'transparent',
            gptImageOutputFormat: 'png',
            seedreamBackground: 'transparent',
        });
        expect(buildCanvasAgentSettings({
            settings: { gptImageBackground: 'transparent' },
        }).gptImageBackground).toBe('transparent');
    });
});
