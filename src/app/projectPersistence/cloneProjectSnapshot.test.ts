import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloneJsonCompatible, cloneProjectAutosaveDeltaResponsive } from './cloneProjectSnapshot';
import { OPENROUTER_CHAT_CONFIGS, getOpenRouterModelInfo } from '../../config/openRouterModels';
import { applyProjectAutosavePatch, parseProjectAutosavePatch } from '../../utils/projectAutosavePatch';
import type { CanvasNode } from '../../types';

describe('cloneProjectAutosaveDeltaResponsive', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('yields on a macrotask after a slice exceeds 30ms and still clones every node', async () => {
        vi.useFakeTimers();
        let reads = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => (reads++ === 0 ? 0 : 40));
        const upserts = Array.from({ length: 20 }, (_, index) => ({
            id: `n${index}`,
            type: 'gen-image',
            x: index,
            y: 0,
        }));
        const pending = cloneProjectAutosaveDeltaResponsive({
            upserts: upserts as never,
            deletedIds: [],
            nodeCount: upserts.length,
        });
        let settled = false;
        void pending.then(() => {
            settled = true;
        });
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(0);
        const cloned = await pending;
        expect(settled).toBe(true);
        expect(cloned.upserts.map((node) => node.id)).toEqual(upserts.map((node) => node.id));
        expect(cloned.upserts[0]).not.toBe(upserts[0]);
    });

    it('restores added Claude selections, controls and actual cache usage from serialized autosave patches', async () => {
        const models = OPENROUTER_CHAT_CONFIGS.filter(model => model.modelName.startsWith('anthropic/') && getOpenRouterModelInfo(model.id));
        expect(models).toHaveLength(8);
        const upserts = models.flatMap(model => [
            { type: 'text-node', settings: { textNodeChatModel: model.id, textNodeReasoningEffort: 'none', textNodeWebSearchEnabled: true } },
            { type: 'custom-agent', settings: { modelStage1: model.id, modelStage2: model.id, agentReasoningEffort: 'high', agentWebSearchEnabled: false,
                agentOpenRouterReply: { usage: { inputTokens: 1000, cachedInputTokens: 800, cacheWriteTokens: 100, cost: .00123 } },
                apiHistory: [{ role: 'assistant', content: 'reply', reasoning_details: [{ type: 'reasoning.encrypted', data: 'opaque-signature' }] }] } },
            { type: 'video-analyze', settings: { chatModel: model.id, videoAnalyzeReasoningEffort: 'none' } },
            { type: 'script-parse', settings: { chatModel: model.id, scriptParseReasoningEffort: 'high' } },
            { type: 'storyboard-chart', settings: { selectedChatModel: model.id } },
            { type: 'table-editor', settings: { selectedChatModel: model.id } },
        ].map(node => ({ id: `${node.type}-${model.id}`, x: 0, y: 0, ...node } as CanvasNode)));
        const delta = await cloneProjectAutosaveDeltaResponsive({ upserts, deletedIds: [], nodeCount: upserts.length });
        const patch = parseProjectAutosavePatch(JSON.stringify({ ...delta, version: 1, baseSnapshotId: 'claude-audit', updatedAt: 1 }));
        expect(patch).not.toBeNull();
        const restored = applyProjectAutosavePatch({ __snapshotId: 'claude-audit', nodes: [] as CanvasNode[] }, patch);
        expect(restored.nodes).toEqual(upserts);
        expect(restored.nodes[0]).not.toBe(upserts[0]);
    });

    it('matches JSON round-trip for typical node settings (undefined / nested)', async () => {
        const upserts = [
            {
                id: 'img-1',
                type: 'input-image',
                x: 10,
                y: 20,
                width: 512,
                height: 512,
                content: 'data:image/png;base64,abc',
                settings: {
                    mediaType: 'image',
                    prompt: 'hello',
                    optionalNote: undefined,
                    tags: ['a', undefined, 'c'],
                    nested: { keep: 1, drop: undefined },
                    generatedImages: [{ url: 'https://example.com/a.png', w: 1 }],
                },
            },
            {
                id: 'gen-1',
                type: 'gen-image',
                x: 0,
                y: 0,
                settings: {
                    model: 'test-model',
                    temperature: 0.2,
                    unused: undefined,
                },
            },
        ] as CanvasNode[];
        const expected = JSON.parse(JSON.stringify(upserts));
        const deletedIds = ['gone'];
        const delta = await cloneProjectAutosaveDeltaResponsive({
            upserts,
            deletedIds,
            nodeCount: upserts.length,
            view: { x: 1, y: 2, zoom: 1 },
        });
        expect(delta.upserts).toEqual(expected);
        expect(delta.upserts[0]).not.toBe(upserts[0]);
        expect(delta.upserts[0].settings).not.toBe(upserts[0].settings);
        expect(delta.deletedIds).toEqual(['gone']);
        expect(delta.deletedIds).not.toBe(deletedIds);
        expect(Object.prototype.hasOwnProperty.call(delta.upserts[0].settings, 'optionalNote')).toBe(false);
        expect((delta.upserts[0].settings as { tags: unknown[] }).tags).toEqual(['a', null, 'c']);
    });

    it('cloneJsonCompatible falls back safely and still equals JSON round-trip', () => {
        const sample = {
            id: 'n',
            list: [1, undefined, { a: 1, b: undefined }],
            when: new Date('2026-01-02T03:04:05.000Z'),
            badNum: Number.NaN,
        };
        const cloned = cloneJsonCompatible(sample);
        expect(cloned).toEqual(JSON.parse(JSON.stringify(sample)));
        expect(cloned).not.toBe(sample);
        // 不可克隆值：带函数时回退 JSON，函数键被丢掉
        const withFn = { id: 'f', settings: { ok: true, cb: () => 1 } };
        expect(cloneJsonCompatible(withFn)).toEqual(JSON.parse(JSON.stringify(withFn)));
    });

});
