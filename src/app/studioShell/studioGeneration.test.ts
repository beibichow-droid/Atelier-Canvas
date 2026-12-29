import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { FLOW_RATIOS, FLOW_WEB_MODELS, flowImageOptions, flowVideoOptions } from '../../config/flowWebModels';
import { GEMINI_WEB_IMAGE_MODELS, GEMINI_WEB_VIDEO_MODELS } from '../../config/geminiWebModels';
import { GEMINI_WEB_MUSIC_CONFIG } from '../../config/geminiWebMusic';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import type { CanvasNode } from '../../types';
import { applyStudioVideoMode, buildStudioGenerationReference, buildStudioGenerationRound, changeStudioGenerationModel, hideStudioGenerationSession, readHiddenStudioGenerationSessions, readStudioGenerationDraft, readStudioGenerationSessions, removeStudioGenerationReference, saveStudioGenerationDraft, studioGenerationDraft, studioGenerationFailure, studioGenerationMeta, studioGenerationOptions, validateStudioGeneration } from './studioGeneration';
import { getCompactGenResultEntries } from '../../utils/compactGenVersions';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import * as groupTokens from '../../utils/platformGroupTokens';
import { conversationMediaModels, getChatAgentVideoOptions } from '../../utils/chatAgentGenPrefs';
import * as tauriProxy from '../../utils/tauriProxy';
import * as modelMemory from '../../utils/modelSettingsMemory';

const image: ApiConfig = { id: 'gpt-image-2', provider: 'GPT Image 2', modelName: 'gpt-image-2', type: 'Image', key: '', url: '', ratios: ['1:1', '16:9'], resolutions: ['1K', '2K'] };
const video: ApiConfig = { id: 'google-veo3.1-pro', provider: 'Veo', modelName: 'veo3.1-pro', type: 'Video', key: '', url: '', ratios: ['16:9', '9:16'], resolutions: ['720p', '1080p'], durations: ['5s', '8s'] };
const ref = (id: string): CanvasNode => ({ id, type: 'input-image', x: 0, y: 0, width: 100, height: 100, content: 'https://example.com/reference.png' });
let sequence = 0;
const id = () => `generated-${++sequence}`;

describe('studio generation using canvas contracts', () => {
    beforeEach(() => { sequence = 0; });
    it('requires text for Replicate and discards stale adaptive and draft settings', () => {
        const model = DEFAULT_API_CONFIGS.find(m => m.id === 'replicate:kwaivgi/kling-v4.5-preview')!;
        const draft = changeStudioGenerationModel({ ...studioGenerationDraft(model), videoMode: 'draft', duration: '自适应', ratio: 'Auto' }, model);
        expect(draft).toMatchObject({ videoMode: 'auto', duration: '5s', resolution: '1080p', ratio: '16:9' });
        const input = { ...draft, references: [{ nodeId: 'a', port: 'default' as const, label: 1 }] };
        expect(validateStudioGeneration(input, model, [ref('a')])).toContain('镜头');
        expect(validateStudioGeneration({ ...input, prompt: '秋天' }, model, [ref('a')])).toBeNull();
    });
    it.each(['runware:klingai-video-4-5-preview', 'rh:2131966805225873409'])('limits 4.5 drafts and frame ports to %s capabilities', modelId => {
        const model = DEFAULT_API_CONFIGS.find(m => m.id === modelId)!;
        const draft = studioGenerationDraft(model);
        expect(draft).toMatchObject({ ratio: '16:9', resolution: '1080p', duration: '10s' });
        const frames = { ...draft, videoMode: 'frames', references: [{ nodeId: 'a', port: 'veo_end' as const, label: 1 }] };
        const error = validateStudioGeneration(frames, model, [ref('a')]);
        if (modelId.startsWith('runware:')) expect(error).toContain('首帧');
        else expect(error).toBeNull();
        const upscale = applyStudioVideoMode(frames, 'draft');
        const source: CanvasNode = { ...ref('a'), type: 'gen-video', settings: { model: modelId, kling45FalDraft: { model: modelId, id: 'draft' } } };
        expect(validateStudioGeneration(upscale, model, [source])).toBeNull();
        expect(validateStudioGeneration(upscale, model, [{ ...source, settings: { model: modelId, kling45FalDraft: { id: 'old-fal' } } }])).toContain('480p');
    });
    it('accepts an end frame or a 480p Kling 4.5 draft without an additional prompt', () => {
        const model = DEFAULT_API_CONFIGS.find(m => m.id === 'kling-4.5-preview-fal')!;
        const draft = studioGenerationDraft(model);
        expect(draft).toMatchObject({ ratio: '16:9', resolution: '1080p', duration: '10s' });
        const frames = { ...draft, videoMode: 'frames', references: [{ nodeId: 'a', port: 'veo_end' as const, label: 1 }] };
        expect(validateStudioGeneration(frames, model, [ref('a')])).toBeNull();
        const upscale = applyStudioVideoMode(frames, 'draft');
        expect(validateStudioGeneration(upscale, model, [ref('a')])).toContain('480p');
        const source: CanvasNode = { ...ref('a'), type: 'gen-video', settings: { model: model.id, kling45FalDraft: { id: 'draft' } } };
        const round = buildStudioGenerationRound({ draft: upscale, model, nodes: [source], sessionId: 'studio', id });
        expect(round.nodes[0].settings?.kling45FalDraftMode).toBe(true);
        expect(round.connections[0].from).toBe('a');
    });
    it('lists Flow once in desktop conversation video preferences and uses the same fixed Lite controls', () => {
        const environment = vi.spyOn(tauriProxy, 'isTauriEnvironment');
        try {
            environment.mockReturnValue(true);
            const available = conversationMediaModels(conversationMediaModels([], 'video'), 'video');
            expect(available.filter(model => model.id.startsWith('flow-web:')).map(model => model.provider)).toEqual(['Omni 1.2 Flash', 'Veo 3.1 - Lite']);
            expect(getChatAgentVideoOptions('flow-web:video-veo-lite')).toMatchObject({ durations: ['智能', '4s', '6s', '8s'], resolutions: ['智能', '720p', '1080p'] });
            environment.mockReturnValue(false);
            expect(conversationMediaModels([], 'video')).toEqual([]);
        } finally { environment.mockRestore(); }
    });
    it('lists all desktop Flow image models once and submits canvas sizes without a key group', () => {
        const environment = vi.spyOn(tauriProxy, 'isTauriEnvironment').mockReturnValue(true);
        try {
            const models = FLOW_WEB_MODELS.filter(model => model.type === 'Image');
            const available = conversationMediaModels([models[0]], 'image');
            expect(available.filter(model => model.id.startsWith('flow-web:'))).toEqual(models);
            for (const model of models) {
                const stale = { ...model, ratios: ['Auto', '21:9'], resolutions: ['Auto', '4K'] };
                const sizes = model.id === 'flow-web:image-3' ? ['1K', '2K', '4K', '8K'] : ['1K', '2K', '4K'];
                const size = sizes.at(-1);
                expect(studioGenerationOptions(stale)).toMatchObject({ ratios: FLOW_RATIOS, resolutions: sizes });
                const draft = { ...studioGenerationDraft(stale), prompt: '纸雕', ratio: '3:4', resolution: size, platformGroup: 'old-key' };
                const node = buildStudioGenerationRound({ draft, model: stale, nodes: [], sessionId: 'studio', id }).nodes[0];
                expect(flowImageOptions(model.id, node.settings)).toEqual({ model: model.provider, ratio: '3:4', size,
                    ...(model.id === 'flow-web:image-3' || model.id === 'flow-web:image' ? { thinking: 'high' } : {}) });
                expect(node.settings?.platformGroup).toBeUndefined();
                expect(validateStudioGeneration({ ...draft, ratio: 'Auto' }, model, [])).toContain('比例');
            }
            environment.mockReturnValue(false);
            expect(conversationMediaModels([], 'image')).toEqual([]);
        } finally { environment.mockRestore(); }
    });
    it('routes both Flow video models with their own durations and explicit first/last ports', () => {
        const models = FLOW_WEB_MODELS.filter(model => model.type === 'Video');
        expect(models.map(model => model.provider)).toEqual(['Omni 1.2 Flash', 'Veo 3.1 - Lite']);
        for (const model of models) {
            const omni = model.provider === 'Omni 1.2 Flash';
            const options = studioGenerationOptions(model);
            expect(options.durations).toEqual(omni ? Array.from({ length: 13 }, (_, i) => `${i + 3}s`) : ['4s', '6s', '8s']);
            expect(options.resolutions).toEqual(omni ? ['360p', '720p', '1080p'] : ['720p', '1080p']);
            const draft = { ...studioGenerationDraft(model), prompt: '小球移动', ratio: '9:16', duration: omni ? '15s' : '8s',
                references: [{ nodeId: 'left', label: 1, port: 'veo_start' as const }, { nodeId: 'right', label: 2, port: 'veo_end' as const }], videoMode: 'frames' };
            const round = buildStudioGenerationRound({ draft, model, nodes: [ref('left'), ref('right')], sessionId: 'studio', id });
            expect(round.connections.map(edge => [edge.from, edge.inputType])).toEqual([['left', 'veo_start'], ['right', 'veo_end']]);
            expect(flowVideoOptions(model.id, round.nodes[0].settings)).toMatchObject({ model: model.provider, duration: draft.duration, ratio: '9:16', frames: true });
        }
    });
    it('keeps Gemini video orientation and effort without adding an API duration or resolution', () => {
        const model = GEMINI_WEB_VIDEO_MODELS.find(item => item.modelName === 'hydrogen')!;
        expect(studioGenerationOptions(model)).toMatchObject({ ratios: ['16:9', '9:16'], durations: [], resolutions: [], frames: false, modes: [] });
        const draft = { ...studioGenerationDraft(model), prompt: '纸风车', ratio: '9:16', reasoningEffort: 'high' };
        const round = buildStudioGenerationRound({ draft, model, nodes: [], sessionId: 'studio', id });
        expect(round.nodes[0]).toMatchObject({ type: 'gen-video', settings: { model: model.id, ratio: '9:16', reasoningEffort: 'high' } });
    });
    it('keeps the selected Gemini GIF ratio and effort in the generated node and recipe', () => {
        const model = GEMINI_WEB_IMAGE_MODELS.find(item => item.modelName === 'neon')!;
        const draft = { ...studioGenerationDraft(model), prompt: '纸船', geminiImageFormat: 'gif', reasoningEffort: 'high', ratio: '9:16' };
        const [node] = buildStudioGenerationRound({ draft, model, nodes: [], sessionId: 'studio', id }).nodes;
        expect(node.settings).toMatchObject({ model: model.id, ratio: '9:16', geminiImageFormat: 'gif', reasoningEffort: 'high' });
        expect(studioGenerationMeta(node)?.draft).toEqual(draft);
        expect(validateStudioGeneration({ ...draft, ratio: '1:1' }, model, [])).toContain('比例');
    });
    it('carries all three Gemini music controls into a music node with a connected reference', () => {
        const model = GEMINI_WEB_MUSIC_CONFIG;
        const draft = { ...studioGenerationDraft(model), prompt: '木琴', geminiMusicDuration: '标准', geminiMusicVocals: '纯音乐', geminiMusicGenre: '原声', references: [{ nodeId: 'cover', label: 1, port: 'default' as const }] };
        const round = buildStudioGenerationRound({ draft, model, nodes: [ref('cover')], sessionId: 'studio', id });
        expect(round.nodes[0]).toMatchObject({ type: 'gen-music', settings: { model: model.id, geminiMusicDuration: '标准', geminiMusicVocals: '纯音乐', geminiMusicGenre: '原声' } });
        expect(round.connections[0]).toMatchObject({ from: 'cover', to: round.nodes[0].id });
    });
    it.each(['jimeng-cli-seedance2.5', 'jimeng-cli-canvas-wan-3.0', 'jimeng-cli-canvas-happyhorse-1.1'])('uses the canvas catalog audio-reference capability for %s', modelId => {
        const model = DEFAULT_API_CONFIGS.find(item => item.id === modelId)!;
        const draft = { ...studioGenerationDraft(model), prompt: '按参考配乐生成镜头', references: [
            { nodeId: 'image', label: 1, port: 'default' as const }, { nodeId: 'audio', label: 2, port: 'default' as const },
        ] };
        const error = validateStudioGeneration(draft, model, [ref('image'), { ...ref('audio'), settings: { mediaType: 'audio' } }]);
        if (modelId === 'jimeng-cli-canvas-happyhorse-1.1') expect(error).toContain('未配置音频参考');
        else expect(error).toBeNull();
    });
    it('builds independent outputs with one round identity and exact reference links', () => {
        const references = [ref('a'), ref('b')];
        const draft = { ...studioGenerationDraft(image), prompt: '保留 @4 的主体，使用 @9 的背景', count: 4, ratio: '16:9', resolution: '2K', references: [{ nodeId: 'a', label: 4, port: 'default' as const }, { nodeId: 'b', label: 9, port: 'default' as const }] };
        const graph = buildStudioGenerationRound({ draft, model: image, nodes: references, sessionId: 'session-a', id, now: 123 });
        expect(graph.nodes).toHaveLength(4);
        expect(new Set(graph.nodes.map(node => node.id)).size).toBe(4);
        expect(new Set(graph.nodes.map(node => studioGenerationMeta(node)?.roundId)).size).toBe(1);
        expect(graph.connections).toHaveLength(8);
        for (const node of graph.nodes) {
            expect(node.prompt).toBe('保留 @1 的主体，使用 @2 的背景');
            expect(node.settings).toMatchObject({ model: 'gpt-image-2', gptImage2AspectRatio: '16:9', resolution: '2K', batchCount: 1, batchSize: 1, useAsyncMode: true });
            expect(studioGenerationMeta(node)?.draft).toEqual(draft);
            expect(studioGenerationMeta(node)).toMatchObject({ sessionId: 'session-a', createdAt: 123, prompt: draft.prompt });
            expect(graph.connections.filter(edge => edge.to === node.id).map(edge => edge.from)).toEqual(['a', 'b']);
        }
        expect(references.map(node => node.id)).toEqual(['a', 'b']);
    });
    it('maps typed image mentions and sparse pill labels to the submitted reference order', () => {
        const draft = { ...studioGenerationDraft(image), prompt: '保留 @图片1 和 @img9，重复引用 @9', references: [{ nodeId: 'a', label: 4, port: 'default' as const }, { nodeId: 'b', label: 9, port: 'default' as const }] };
        const graph = buildStudioGenerationRound({ draft, model: image, nodes: [ref('a'), ref('b')], sessionId: 's', id });
        expect(graph.nodes[0].prompt).toBe('保留 @1 和 @2，重复引用 @2');
        expect(studioGenerationMeta(graph.nodes[0])?.prompt).toBe(draft.prompt);
        expect(graph.connections.map(edge => edge.from)).toEqual(['a', 'b']);
        expect(validateStudioGeneration({ ...draft, prompt: '参考 @图片3' }, image, [ref('a'), ref('b')])).toContain('@图片3');
    });
    it('binds mixed-media typed mentions to stable references before submission and removal', () => {
        const model = DEFAULT_API_CONFIGS.find(item => item.id === 'jimeng-cli-seedance2.5')!;
        const nodes: CanvasNode[] = [{ ...ref('v'), type: 'video-input' }, ref('i'),
            { ...ref('a'), settings: { mediaType: 'audio' } }];
        const draft = { ...studioGenerationDraft(model), prompt: '@视频1 @图片1 @音频1', references: [
            { nodeId: 'v', label: 4, port: 'default' as const },
            { nodeId: 'i', label: 9, port: 'default' as const },
            { nodeId: 'a', label: 12, port: 'default' as const },
        ] };
        expect(buildStudioGenerationRound({ draft, model, nodes, sessionId: 'mixed', id }).nodes[0].prompt)
            .toBe('@1 @2 @3');
        const next = removeStudioGenerationReference(draft, 'v', nodes);
        expect(next.prompt).toBe(' @9 @12');
        expect(removeStudioGenerationReference({ ...draft, prompt: '@视频1 @图片4' }, 'v', nodes).prompt)
            .toBe(' @图片4');
        expect(buildStudioGenerationRound({ draft: next, model, nodes, sessionId: 'mixed', id }).nodes[0].prompt)
            .toBe(' @1 @2');
    });
    it('removes all mentions of a deleted material without renumbering or changing other references', () => {
        const draft = { ...studioGenerationDraft(image), prompt: '@1 与 @图片1，保留 @10 和 @图片2', references: [{ nodeId: 'a', label: 1, port: 'default' as const }, { nodeId: 'b', label: 2, port: 'default' as const }, { nodeId: 'c', label: 10, port: 'default' as const }] };
        const next = removeStudioGenerationReference(draft, 'a', [ref('a'), ref('b'), ref('c')]);
        expect(next.prompt).toBe(' 与 ，保留 @10 和 @2');
        expect(next.references.map(item => item.label)).toEqual([2, 10]);
        expect(buildStudioGenerationRound({ draft: next, model: image, nodes: [ref('b'), ref('c')], sessionId: 's', id }).nodes[0].prompt).toBe(' 与 ，保留 @2 和 @1');
        expect(draft.references).toHaveLength(3);
    });
    it('normalizes incompatible model parameters while retaining prompt and reference identities', () => {
        const before = { ...studioGenerationDraft(image), prompt: '一段电影镜头', references: [{ nodeId: 'a', label: 5, port: 'default' as const }] };
        const after = changeStudioGenerationModel(before, video);
        expect(after).toMatchObject({ kind: 'video', ratio: '16:9', resolution: '720p', duration: '5s', prompt: before.prompt, references: before.references });
    });
    it('keeps GPT Image size presets available without config overrides', () => {
        const options = studioGenerationOptions({ ...image, ratios: undefined, resolutions: undefined });
        expect(options.ratios).toContain('16:9');
        expect(options.resolutions).toContain('4K');
    });
    it('uses the Lite model limits instead of showing unsupported resolutions', () => {
        const lite = { ...image, id: 'gemini-3.1-flash-lite-image-fal', ratios: ['Auto'], resolutions: ['Auto', '1K', '2K', '4K'] };
        expect(studioGenerationOptions(lite).resolutions).toEqual(['1K']);
        expect(studioGenerationOptions(lite).ratios).toContain('16:9');
        expect(validateStudioGeneration({ ...studioGenerationDraft(lite), prompt: '一只猫', resolution: '2K' }, lite, [])).toContain('分辨率');
    });
    it('dispatches the chosen credential route and preserves it for re-editing', () => {
        const memory = vi.spyOn(modelMemory, 'getModelSettings').mockReturnValue({ platformGroup: 'remembered-group' });
        const key = vi.spyOn(groupTokens, 'resolvePlatformGroupApiKey').mockReturnValue('test-group-key');
        try {
            for (const platformGroup of ['chosen-group', groupTokens.PLATFORM_GROUP_MODEL_KEY]) {
                const draft = { ...studioGenerationDraft(image), prompt: '测试', platformGroup };
                const node = buildStudioGenerationRound({ draft, model: image, nodes: [], sessionId: 's', id }).nodes[0];
                expect(node.settings?.platformGroup).toBe(platformGroup);
                expect(studioGenerationMeta(node)?.draft?.platformGroup).toBe(platformGroup);
                expect(resolveNodeApiKey('test-model-key', 'test-global-key', undefined, { modelId: image.id, platformGroup: String(node.settings?.platformGroup) }))
                    .toBe(platformGroup === groupTokens.PLATFORM_GROUP_MODEL_KEY ? 'test-model-key' : 'test-group-key');
                expect(JSON.stringify(node)).not.toContain('test-model-key');
                expect(JSON.stringify(node)).not.toContain('test-group-key');
            }
        } finally { memory.mockRestore(); key.mockRestore(); }
    });
    it('keeps the chosen group for the same model and loads the next model group on switching', () => {
        const memory = vi.spyOn(modelMemory, 'getModelSettings').mockReturnValue({ platformGroup: 'video-group' });
        try {
            const draft = { ...studioGenerationDraft(image), platformGroup: groupTokens.PLATFORM_GROUP_MODEL_KEY };
            expect(changeStudioGenerationModel(draft, image).platformGroup).toBe(groupTokens.PLATFORM_GROUP_MODEL_KEY);
            expect(changeStudioGenerationModel(draft, video).platformGroup).toBe('video-group');
        } finally { memory.mockRestore(); }
    });
    it('explains TLS and ambiguous vendor failures without inventing a rejection reason', () => {
        const certificate = 'Get https://media.invalid/a.png: tls: failed to verify certificate: x509: certificate has expired or is not yet valid';
        expect(studioGenerationFailure(certificate)).toMatchObject({ title: '远程地址的 HTTPS 证书异常', detail: certificate });
        const rejected = 'prompt: Could not generate images with the given prompts and images. Please try again with different inputs.';
        const failure = studioGenerationFailure(rejected);
        expect(failure.detail).toBe(rejected);
        expect(failure.hint).toContain('未说明具体原因');
        expect(failure.hint).not.toContain('违规');
        expect(studioGenerationFailure('401 Unauthorized').title).toContain('Key');
    });
    it('clears hidden frame roles when switching back to an image model', () => {
        const before = { ...studioGenerationDraft(video), references: [{ nodeId: 'a', label: 1, port: 'veo_start' as const }] };
        expect(changeStudioGenerationModel(before, image).references).toEqual([{ nodeId: 'a', label: 1, port: 'default' }]);
        expect(before.references[0].port).toBe('veo_start');
    });
    it('freezes a result as a reference without copying its round ownership', () => {
        const source = buildStudioGenerationRound({ draft: { ...studioGenerationDraft(image), prompt: '电影山谷' }, model: image, nodes: [], sessionId: 's', id }).nodes[0];
        source.content = 'https://example.com/chosen-original.png';
        const chosen = getCompactGenResultEntries(source)[0];
        const material = buildStudioGenerationReference({ source, entry: chosen, id: 'material', existingNodes: [source] });
        expect(material.type).toBe('input-image');
        expect(material.content).toBe(chosen.thumbnailUrl || chosen.content || chosen.originalUrl);
        expect(studioGenerationMeta(material)).toBeNull();
        expect(studioGenerationMeta(source)?.sessionId).toBe('s');
        source.content = 'https://example.com/new-result.png';
        expect(material.content).not.toBe(source.content);
    });
    it('rejects missing references instead of silently using another canvas asset', () => {
        const draft = { ...studioGenerationDraft(image), prompt: '修改 @2 的服装', references: [{ nodeId: 'deleted', label: 2, port: 'default' as const }] };
        expect(validateStudioGeneration(draft, image, [ref('unrelated')])).toContain('已不可用');
        expect(() => buildStudioGenerationRound({ draft, model: image, nodes: [], sessionId: 's', id })).toThrow();
    });
    it('does not silently renumber deleted mention tokens', () => {
        const draft = { ...studioGenerationDraft(image), prompt: '修改 @2 的服装', references: [{ nodeId: 'a', label: 1, port: 'default' as const }] };
        expect(validateStudioGeneration(draft, image, [ref('a')])).toContain('@2');
    });
    it('rejects unavailable models and invalid parameter snapshots before creating nodes', () => {
        const draft = { ...studioGenerationDraft(image), prompt: '低机位的电影镜头' };
        expect(validateStudioGeneration(draft, { ...image, enabled: false }, [])).toContain('已启用');
        expect(validateStudioGeneration({ ...draft, resolution: '8K' }, image, [])).toContain('分辨率');
        expect(validateStudioGeneration({ ...draft, count: 100 }, image, [])).toContain('每轮');
    });
    it('prevents video references being sent to an image model', () => {
        const draft = { ...studioGenerationDraft(image), prompt: '创作一张图片', references: [{ nodeId: 'a', label: 1, port: 'default' as const }] };
        expect(validateStudioGeneration(draft, image, [{ ...ref('a'), settings: { mediaType: 'video' } }])).toContain('仅接受图片');
    });
    it('preserves explicit frame ports and rejects ambiguous frame combinations', () => {
        const nodes = [ref('a'), ref('b')];
        const draft = { ...studioGenerationDraft(video), prompt: '从首帧自然运动到尾帧', references: [{ nodeId: 'a', label: 1, port: 'veo_start' as const }, { nodeId: 'b', label: 2, port: 'veo_end' as const }] };
        const graph = buildStudioGenerationRound({ draft, model: video, nodes, sessionId: 's', id });
        expect(graph.connections.map(edge => edge.inputType)).toEqual(['veo_start', 'veo_end']);
        expect(graph.nodes[0].settings?.veoFramesMode).toBe(true);
        expect(validateStudioGeneration({ ...draft, references: draft.references.slice(1) }, video, nodes)).toContain('同时指定首帧');
        expect(validateStudioGeneration({ ...draft, references: [draft.references[0], { ...draft.references[1], port: 'default' }] }, video, nodes)).toContain('分开使用');
    });
    it('permits a single end frame and audio-only input on Metaso HappyWan', () => {
        const model = DEFAULT_API_CONFIGS.find(item => item.id === 'happywan-metaso')!;
        const draft = { ...studioGenerationDraft(model), prompt: '镜头推进', references: [{ nodeId: 'a', label: 1, port: 'veo_end' as const }] };
        expect(draft).toMatchObject({ duration: '5s', resolution: '720p', ratio: 'Auto' });
        const graph = buildStudioGenerationRound({ draft, model, nodes: [ref('a')], sessionId: 's', id });
        expect(graph.connections.map(edge => edge.inputType)).toEqual(['veo_end']);
        expect(graph.nodes[0].settings).toMatchObject({ model: model.id, veoFramesMode: true });
        const audio = { ...ref('a'), settings: { mediaType: 'audio' } };
        expect(validateStudioGeneration(applyStudioVideoMode(draft, 'reference'), model, [audio])).toBeNull();
    });
    it('uses the same video mode list as the canvas and writes it onto the round', () => {
        const metaso = DEFAULT_API_CONFIGS.find(item => item.id === 'minimax-h3-metaso')!;
        expect(studioGenerationOptions(metaso).modes.map(mode => mode.label)).toEqual(['首尾帧', '全能参考', '混合参考', '2K再生成']);
        const mixed = applyStudioVideoMode({ ...studioGenerationDraft(metaso), prompt: '镜头推进', references: [{ nodeId: 'a', label: 1, port: 'veo_start' }, { nodeId: 'b', label: 2, port: 'default' }] }, 'mixed');
        expect(validateStudioGeneration(mixed, metaso, [ref('a'), ref('b')])).toBeNull();
        expect(buildStudioGenerationRound({ draft: mixed, model: metaso, nodes: [ref('a'), ref('b')], sessionId: 's', id }).nodes[0].settings).toMatchObject({ veoFramesMode: true, metasoMixedReferences: true });
        const regeneration = applyStudioVideoMode(studioGenerationDraft(metaso), 'regeneration');
        expect(buildStudioGenerationRound({ draft: { ...regeneration, prompt: '镜头推进' }, model: metaso, nodes: [], sessionId: 's', id }).nodes[0].settings).toMatchObject({ metasoRegenerationMode: 'task', resolution: '2K' });
        expect(applyStudioVideoMode(mixed, 'reference').references.every(item => item.port === 'default')).toBe(true);
    });
    it('rejects unsupported audio and video workflows before dispatch', () => {
        const draft = { ...studioGenerationDraft(video), prompt: '保持参考一致', references: [{ nodeId: 'a', label: 1, port: 'default' as const }] };
        expect(validateStudioGeneration(draft, video, [{ ...ref('a'), settings: { mediaType: 'audio' } }])).toContain('未配置音频参考');
        const omni = { ...video, id: 'gemini-omini-flash-fal' };
        expect(validateStudioGeneration({ ...draft, model: omni.id }, omni, [{ ...ref('a'), settings: { mediaType: 'video' } }])).toContain('专用编辑模式');
        const seedance = { ...video, id: 'seedance-2.5-fal' };
        expect(validateStudioGeneration({ ...draft, model: seedance.id, references: [...draft.references, { nodeId: 'b', label: 2, port: 'default' }] }, seedance, [{ ...ref('a'), settings: { mediaType: 'audio' } }, ref('b')])).toBeNull();
    });
    it('does not inherit a hidden MiniMax director mode from canvas model memory', () => {
        const remembered = vi.spyOn(modelMemory, 'getModelSettings').mockReturnValue({ h3MaxFalDirector: true, h3MaxFalLipSync: true, h3MaxFalCameraControls: true, h3MaxFalReframe: true });
        try {
            const minimax = { ...video, id: 'minimax-h3-max-fal' };
            const graph = buildStudioGenerationRound({ draft: { ...studioGenerationDraft(minimax), prompt: '自然的山谷镜头' }, model: minimax, nodes: [], sessionId: 's', id });
            expect(graph.nodes[0].settings).toMatchObject({ h3MaxFalDirector: false, h3MaxFalLipSync: false, h3MaxFalCameraControls: false, h3MaxFalReframe: false, veoFramesMode: false });
        } finally { remembered.mockRestore(); }
    });
    it('builds a text-to-music node and a referenced 3D node from the same composer', () => {
        const music: ApiConfig = { id: 'suno-v6', provider: 'Suno V6', modelName: 'suno-v6', type: 'Music', key: '', url: '' };
        const threeD: ApiConfig = { id: 'hunyuan-3d-pro-fal', provider: 'Hunyuan 3D Pro', modelName: 'hunyuan-3d', type: '3D', key: '', url: '' };
        const musicDraft = changeStudioGenerationModel(studioGenerationDraft(image), music);
        expect(musicDraft.kind).toBe('music');
        const musicNode = buildStudioGenerationRound({ draft: { ...musicDraft, prompt: '温暖的钢琴' }, model: music, nodes: [], sessionId: 's', id }).nodes[0];
        expect(musicNode.type).toBe('gen-music');
        expect(musicNode.prompt).toBe('温暖的钢琴');
        expect(musicNode.settings).toMatchObject({ mode: 'inspiration', audioScene: 'music', isInstrumental: false });
        expect(validateStudioGeneration({ ...musicDraft, prompt: '第一行标题\n副歌', lyricMode: 'custom' }, music, [])).toContain('选择风格');
        const custom = buildStudioGenerationRound({ draft: { ...musicDraft, prompt: '第一行标题\n副歌', lyricMode: 'custom', musicTags: 'Pop' }, model: music, nodes: [], sessionId: 's', id }).nodes[0];
        expect(custom.settings).toMatchObject({ mode: 'custom', isInstrumental: false, lyrics: '第一行标题\n副歌', tags: 'Pop', title: '第一行标题' });
        const instrumental = buildStudioGenerationRound({ draft: { ...musicDraft, prompt: '', lyricMode: 'instrumental', musicTags: 'Jazz', musicTitle: '夜色' }, model: music, nodes: [], sessionId: 's', id }).nodes[0];
        expect(instrumental.settings).toMatchObject({ mode: 'custom', isInstrumental: true, tags: 'Jazz', title: '夜色', instrumentalDescription: '' });
        expect(validateStudioGeneration({ ...musicDraft, prompt: '温暖的钢琴', references: [{ nodeId: 'a', label: 1, port: 'default' }] }, music, [ref('a')])).toContain('移除参考素材');
        const audioRef = (nodeId: string): CanvasNode => ({ ...ref(nodeId), type: 'gen-music', settings: { audioUrl: `https://example.org/${nodeId}.mp3` } });
        const sd26Fal = DEFAULT_API_CONFIGS.find(m => m.id === 'seedance-2.6-fal')!;
        const sd26Draft = changeStudioGenerationModel(studioGenerationDraft(image), sd26Fal);
        expect(validateStudioGeneration({ ...sd26Draft, prompt: '音乐节奏剪辑', references: [{ nodeId: 'aud1', label: 1, port: 'default' }] }, sd26Fal, [audioRef('aud1')])).toBeNull();
        const threeDraft = changeStudioGenerationModel(studioGenerationDraft(image), threeD);
        expect(threeDraft.kind).toBe('3d');
        const picture = ref('a');
        const threeNode = buildStudioGenerationRound({ draft: { ...threeDraft, prompt: '', references: [{ nodeId: 'a', label: 1, port: 'default' }] }, model: threeD, nodes: [picture], sessionId: 's', id }).nodes[0];
        expect(threeNode.type).toBe('gen-3d');
        expect(threeNode.settings?.model).toBe('hunyuan-3d-pro-fal');
        expect(threeNode.settings).toMatchObject({ threeDMaterial: 'texture', threeDInputImageType: 'flat' });
        const textured = buildStudioGenerationRound({ draft: { ...threeDraft, prompt: '一只猫', threeDMaterial: 'pbr' }, model: threeD, nodes: [], sessionId: 's', id }).nodes[0];
        expect(textured.settings).toMatchObject({ threeDMaterial: 'pbr' });
        expect(validateStudioGeneration({ ...threeDraft, prompt: '一只猫', references: [{ nodeId: 'a', label: 1, port: 'default' }] }, threeD, [{ ...picture, settings: { mediaType: 'video' } }])).toContain('只接受图片');
    });
    it('isolates drafts by project and session without storing connection secrets', () => {
        const values = new Map<string, string>();
        const previous = globalThis.localStorage;
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value) } });
        try {
            const draft = { ...studioGenerationDraft(image), prompt: '我的创意', platformGroup: groupTokens.PLATFORM_GROUP_MODEL_KEY };
            saveStudioGenerationDraft('project-a', 'session-a', draft);
            expect(readStudioGenerationDraft('project-a', 'session-a')).toEqual(draft);
            expect(readStudioGenerationDraft('project-b', 'session-a')).toBeNull();
            expect(readStudioGenerationDraft('project-a', 'session-b')).toBeNull();
            saveStudioGenerationDraft('project-a', 'session-b', { ...draft, prompt: '尚未生成的另一份草稿' });
            expect(readStudioGenerationSessions('project-a').map(item => item.id)).toEqual(['session-a', 'session-b']);
            hideStudioGenerationSession('project-a', 'session-a');
            hideStudioGenerationSession('project-a', 'session-a');
            expect(readHiddenStudioGenerationSessions('project-a')).toEqual(['session-a']);
            expect(readStudioGenerationDraft('project-a', 'session-a')).toEqual(draft);
            expect(readStudioGenerationSessions('project-a').map(item => item.id)).toEqual(['session-a', 'session-b']);
            expect(readStudioGenerationSessions('project-b')).toEqual([]);
            expect([...values.values()][0]).not.toContain('apiKey');
            const legacy = { ...draft, platformGroup: undefined };
            saveStudioGenerationDraft('project-a', 'legacy', legacy);
            const memory = vi.spyOn(modelMemory, 'getModelSettings').mockReturnValue({ platformGroup: 'legacy-model-group' });
            try { expect(readStudioGenerationDraft('project-a', 'legacy')?.platformGroup).toBe('legacy-model-group'); }
            finally { memory.mockRestore(); }
        } finally { Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: previous }); }
    });
});
