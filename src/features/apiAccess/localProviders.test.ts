import { afterEach, expect, it, vi } from 'vitest';
import { createProvider, createProviderModel, createLocalFluxModel, createLocalH3Model, createLocalQwenModel, normalizeProvider, applyProvider, validateProvider, API_PROVIDERS_STORAGE_KEY } from './providerConfig';
import { supportsStartEndFrames, getDurationsForModel, getRatiosForModel } from '../../config/api.constants';
import { buildEditImageConfigList, buildExpandToolImageConfigList } from '../../utils/paintToolModelIds';
import { validateCustomModel, syncCustomModelTemplates, copyModelTemplate } from '../../config/customModelTemplates';
import { buildCustomMediaRequest } from '../../hooks/useGeneration/customMediaRequest';
import { normalizeCustomMediaResponse } from '../../config/customMediaProtocol';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { allowsLocalNoAuth, localChatOutputLimit } from '../../utils/localApiAuth';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { genModelSettingsPatch } from '../../components/nodes/genImageVideo/genModelSettingsPatch';
import { prepareGenVideoResolutionChange } from '../../components/nodes/genImageVideo/prepareGenVideoParamChange';

afterEach(() => { syncCustomModelTemplates([]); vi.unstubAllGlobals(); });
it('本地 H3 两种模式显示清晰度，选择结果保留比例和秒数并写入提交参数', async () => {
    const model = createLocalH3Model({ ...createProvider(), kind: 'local-comfyui', url: 'http://127.0.0.1' });
    syncCustomModelTemplates([model]);
    const video = { id: 'video', type: 'gen-video' as const, x: 0, y: 0, width: 240, height: 240 };
    for (const veoFramesMode of [false, true]) {
        const settings = { model: model.id, resolution: 'Auto', ratio: '9:16', duration: '25s', veoFramesMode };
        expect(genModelSettingsPatch({ ...video, settings }, model.id)).toEqual({ resolution: '720P' });
        const params = resolveVideoToolbarParamOptions(model.id, settings);
        expect(params.resolutionOptions).toEqual(['480P', '720P', '1080P']);
        expect(params.showResolutionSection).toBe(true);
        expect(params.selectedResolution).toBe('720P');
        expect(params.framesMode).toBe(veoFramesMode);
        expect(params.durationOptions).toHaveLength(22);
        expect(params.durationOptions[0]).toBe('4s');
        expect(params.selectedDuration).toBe('25s');
        for (const resolution of params.resolutionOptions) {
            const changed = prepareGenVideoResolutionChange(model.id, settings, resolution, params.resolutionField);
            expect(changed.settings).toMatchObject({ resolution, ratio: '9:16', duration: '25s', veoFramesMode });
            expect(changed.memoryUpdates[0]).toEqual({ resolution, videoResolution: resolution });
            expect(genModelSettingsPatch({ ...video, settings: changed.settings }, model.id)).toBeNull();
            expect(resolveVideoToolbarParamOptions(model.id, changed.settings).selectedResolution).toBe(resolution);
            const request = await buildCustomMediaRequest({ protocol: model.customProtocol!, baseUrl: model.url, modelName: model.modelName,
                prompt: 'animate', ratio: String(changed.settings.ratio), resolution: String(changed.settings.resolution), duration: String(changed.settings.duration), refImages: [] },
                { getBlob: vi.fn(), toDataUrl: vi.fn(), toRemoteUrl: vi.fn() });
            expect(request.payload).toMatchObject({ resolution, ratio: '9:16', duration: 25 });
        }
    }
});

it('已保存的本地 H3 自动显示 4–25 秒，其他自定义视频保留原时长', () => {
    const h3 = createLocalH3Model({ ...createProvider(), kind: 'local-comfyui', url: 'http://127.0.0.1' });
    expect(h3.durations).toHaveLength(22);
    expect(h3.durations?.at(-1)).toBe('25s');
    const saved = { ...h3, durations: Array.from({ length: 12 }, (_, i) => `${i + 4}s`) };
    const custom = { ...saved, id: 'custom-remote-video', localComfy: undefined };
    syncCustomModelTemplates([saved, custom]);
    expect(getDurationsForModel(saved.id)).toEqual(h3.durations);
    expect(getDurationsForModel(custom.id)).toEqual(saved.durations);
    expect(genModelSettingsPatch({ id: 'video', type: 'gen-video', x: 0, y: 0, width: 240, height: 240,
        settings: { model: saved.id, duration: '25s', resolution: '720P' } }, saved.id)).toBeNull();
});

it('本地 Flux 复用画布参考图与结果协议，不上传图床', async () => {
    const provider = { ...createProvider(), kind: 'local-comfyui' as const, url: 'http://127.0.0.1' };
    const model = createLocalFluxModel(provider);
    expect(validateProvider(provider)).toBeNull(); expect(validateCustomModel(model)).toBeNull();
    expect(validateCustomModel(copyModelTemplate(model, 'copy'))).toBeNull();
    const remote = vi.fn();
    const request = await buildCustomMediaRequest({ protocol: model.customProtocol!, baseUrl: model.url, modelName: model.modelName, prompt: 'test', ratio: '16:9', resolution: '1K', refImages: ['blob:fixture'] }, { getBlob: async () => new Blob(['test']), toDataUrl: async () => 'data:image/png;base64,dGVzdA==', toRemoteUrl: remote });
    expect(request.payload).toMatchObject({ prompt: 'test', ratio: '16:9', images: ['data:image/png;base64,dGVzdA=='] });
    expect(remote).not.toHaveBeenCalled();
    expect(normalizeCustomMediaResponse({ data: [{ url: 'data:image/png;base64,dGVzdA==' }] }, model.customProtocol!)).toMatchObject({ status: 'SUCCESS' });
    expect(applyProvider(model, { ...provider, enabled: false }).enabled).toBe(false);
});

it('本地扩展保留比例、蒙版、H3 秒数和视频结果，并进入原编辑工具列表', async () => {
    const provider = { ...createProvider(), kind: 'local-comfyui' as const, url: 'http://127.0.0.1' };
    const flux = createLocalFluxModel(provider), h3 = createLocalH3Model(provider);
    syncCustomModelTemplates([flux, h3]);
    const assets = { getBlob: async () => new Blob(['pixels']), toDataUrl: async () => 'data:image/png;base64,cGl4ZWxz', toRemoteUrl: vi.fn() };
    const image = await buildCustomMediaRequest({ protocol: flux.customProtocol!, baseUrl: flux.url, modelName: flux.modelName,
        prompt: 'edit', ratio: '9:16', resolution: '2K', refImages: ['blob:original'], mask: 'blob:white-mask' }, assets);
    expect(image.payload).toMatchObject({ ratio: '9:16', resolution: '2K', mask: 'data:image/png;base64,cGl4ZWxz' });
    const video = await buildCustomMediaRequest({ protocol: h3.customProtocol!, baseUrl: h3.url, modelName: h3.modelName,
        prompt: 'animate', ratio: '4:3', resolution: '720P', duration: '12s', refImages: ['blob:one', 'blob:two', 'blob:three'] }, assets);
    expect(video.payload).toMatchObject({ ratio: '4:3', resolution: '720P', duration: 12 });
    expect(assets.toRemoteUrl).not.toHaveBeenCalled();
    expect(supportsStartEndFrames(h3.id)).toBe(true);
    expect(getDurationsForModel(h3.id)).toContain('12s'); expect(getRatiosForModel(h3.id)).toContain('4:3');
    expect(normalizeCustomMediaResponse({ data: [{ url: 'data:video/mp4;base64,cGl4ZWxz' }] }, h3.customProtocol!)).toMatchObject({ status: 'SUCCESS' });
    expect(buildExpandToolImageConfigList([flux], false).map((c) => c.id)).toContain(flux.id);
    expect(buildEditImageConfigList([flux], false).map((c) => c.id)).toContain(flux.id);
    const qwenProvider = normalizeProvider({ ...createProvider(), kind: 'local-llama', name: 'Qwen' });
    const qwen = createLocalQwenModel(qwenProvider);
    expect(validateProvider(qwenProvider)).toBeNull();
    expect(qwen).toMatchObject({ modelName: 'qwen-local', localNoAuth: true, url: 'http://127.0.0.1:8080/v1', chatCapabilities: { contextWindow: 4096, maxOutputTokens: 1024, tools: false } });
});

it('免密钥不会继承服务商旧 Key、节点 Key 或全局 Key，云端不能启用', () => {
    const provider = { ...createProvider(), url: 'http://127.0.0.1:8080/v1', localNoAuth: true, key: 'old-provider-key' };
    const model = createProviderModel(provider, 'Chat', 'local-qwen');
    syncCustomModelTemplates([model]);
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === API_PROVIDERS_STORAGE_KEY ? JSON.stringify([provider]) : null });
    expect(resolveNodeApiKey('old-model-key', 'cloud-secret', undefined, { modelId: model.id, baseUrl: model.url })).toBe('');
    expect(model.chatCapabilities).toEqual({ contextWindow: 4096, maxOutputTokens: 1024, tools: false });
    expect(localChatOutputLimit(model, model.url)).toBe(1024);
    for (const url of ['https://localhost.evil.test', 'http://127.0.0.1.evil.test', 'http://192.168.1.1', 'http://user@localhost', 'file:///localhost']) {
        expect(allowsLocalNoAuth({ localNoAuth: true, url })).toBe(false);
        expect(validateProvider({ ...provider, url })).not.toBeNull();
    }
    for (const url of ['http://localhost:1234/v1', 'http://127.0.0.1:8080', 'http://[::1]:11434/v1']) expect(allowsLocalNoAuth({ localNoAuth: true, url })).toBe(true);
    expect(allowsLocalNoAuth({ url: provider.url })).toBe(false);
    expect(localChatOutputLimit(model, 'https://api.example.test')).toBeUndefined();
    expect(localChatOutputLimit({ chatCapabilities: { maxOutputTokens: 1024 } }, 'http://127.0.0.1:9530')).toBeUndefined();
    expect(localChatOutputLimit({ isCustom: true }, provider.url)).toBeUndefined();
});
