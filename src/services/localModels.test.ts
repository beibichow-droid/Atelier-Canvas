import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { localComfyResponse } from './localModels';
import { getLocalGenerationOptions } from '../utils/localGenerationOptions';
import { saveModelSettings, applyPlatformGroupMemoryToSettings } from '../utils/modelSettingsMemory';
import { createLocalFluxModel, createLocalH3Model, createLocalImageModel, createProvider } from '../features/apiAccess/providerConfig';
import { bumpNodeGenerationEpoch, recordTaskGenerationEpoch, hasLiveGenerationPoll } from '../hooks/useGeneration/generationTaskLifecycle';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
vi.mock('../utils/tauriProxy', () => ({ isElectronNativeShell: () => false }));
const model = createLocalFluxModel({ ...createProvider(), id: 'local-fixture', kind: 'local-comfyui', url: 'http://127.0.0.1' });
const unlisten = vi.fn();
beforeEach(() => { vi.stubGlobal('window', new EventTarget()); vi.mocked(listen).mockResolvedValue(unlisten); vi.mocked(isTauri).mockReturnValue(true); });
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('本地参数默认值、模型记忆及 IPC 不丢失关闭开关', async () => {
    expect(getLocalGenerationOptions('flux')).toEqual({ generationMode: 'standard', faceOptimizationEnabled: false });
    expect(getLocalGenerationOptions('h3')).toEqual({ generationMode: 'fast', generateAudio: true });
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
    const h3 = createLocalH3Model({ ...createProvider(), id: 'options', kind: 'local-comfyui' });
    for (const [config, settings] of [
        [model, { localImageGenerationMode: 'high', localFaceOptimization: true }],
        [h3, { localVideoGenerationMode: 'standard', localGenerateAudio: false }],
    ] as const) {
        saveModelSettings(config.id, settings);
        const restored = { localImageGenerationMode: 'fast', localFaceOptimization: false, localGenerateAudio: true };
        applyPlatformGroupMemoryToSettings(config.id, restored);
        expect(restored).toMatchObject(settings);
        vi.mocked(invoke).mockResolvedValue({ data: [] });
        const options = getLocalGenerationOptions(config.localComfy!.model!, restored);
        await localComfyResponse(config, { ...options, duration: 25 }, { taskId: config.id, nodeId: config.id, onProgress: vi.fn() });
        expect(invoke).toHaveBeenLastCalledWith('local_models_generate', { request: expect.objectContaining(options) });
    }
    const noMemory = { localFaceOptimization: true, localGenerateAudio: false };
    applyPlatformGroupMemoryToSettings('another-model', noMemory);
    expect(noMemory).not.toHaveProperty('localFaceOptimization');
    expect(noMemory).not.toHaveProperty('localGenerateAudio');
});

it.each(['frames', 'reference'])('本地 H3 的 %s 模式将 25 秒完整交给桌面后端', async (mode) => {
    const h3 = createLocalH3Model({ ...createProvider(), id: 'local-fixture', kind: 'local-comfyui', url: 'http://127.0.0.1' });
    vi.mocked(invoke).mockResolvedValue({ data: [] });
    await localComfyResponse(h3, { prompt: 'video', mode, duration: 25, ratio: '16:9', resolution: '720P' },
        { taskId: `h3-${mode}`, nodeId: `h3-${mode}`, onProgress: vi.fn() });
    expect(invoke).toHaveBeenCalledWith('local_models_generate', { request: expect.objectContaining({
        model: 'h3', mode, duration: 25, ratio: '16:9', resolution: '720P',
    }) });
});

it('传入本机请求并沿用结果格式；事件只更新对应任务', async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const progress = vi.fn();
    const pending = localComfyResponse(model, { prompt: 'test', images: ['data:image/png;base64,AA=='], ratio: '1:1', resolution: '1K', seed: -1 }, { taskId: 'one', nodeId: 'node', onProgress: progress });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(hasLiveGenerationPoll('one')).toBe(true);
    expect(invoke).toHaveBeenCalledWith('local_models_generate', { request: expect.objectContaining({ providerId: 'local-fixture', images: ['data:image/png;base64,AA=='], seed: null }) });
    const callback = vi.mocked(listen).mock.calls[0][1];
    callback({ event: 'local-model-progress', id: 1, payload: { requestId: 'another', progress: 35 } });
    callback({ event: 'local-model-progress', id: 1, payload: { requestId: 'one', progress: 35 } });
    expect(progress.mock.calls).toEqual([[35]]);
    finish({ data: [{ url: 'data:image/png;base64,AA==' }] });
    expect(await (await pending).json()).toEqual({ data: [{ url: 'data:image/png;base64,AA==' }] });
    expect(hasLiveGenerationPoll('one')).toBe(false); expect(unlisten).toHaveBeenCalledTimes(1);
});

it('取消只发送对应任务 ID，取消后的结果不再交给画布', async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementation((command) => command === 'local_models_generate' ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve(undefined));
    const pending = localComfyResponse(model, {}, { taskId: 'cancel-me', nodeId: 'cancel-node', onProgress: vi.fn() });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: 'unrelated' } }));
    expect(invoke).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: 'cancel-me' } }));
    expect(invoke).toHaveBeenLastCalledWith('local_models_cancel', { requestId: 'cancel-me' });
    finish({ data: [{ url: 'late-output' }] });
    await expect(pending).rejects.toThrow('已取消');
    expect(hasLiveGenerationPoll('cancel-me')).toBe(false);
});

it('同一节点新一轮生成会丢弃旧结果，失败不会重提任务', async () => {
    const epoch = bumpNodeGenerationEpoch('epoch-node'); recordTaskGenerationEpoch('old-task', epoch);
    vi.mocked(invoke).mockImplementation(async () => { bumpNodeGenerationEpoch('epoch-node'); return { data: [] }; });
    await expect(localComfyResponse(model, {}, { taskId: 'old-task', nodeId: 'epoch-node', onProgress: vi.fn() })).rejects.toThrow('已取消');
    expect(invoke).toHaveBeenCalledTimes(1);
    vi.mocked(invoke).mockRejectedValue('backend disconnected');
    await expect(localComfyResponse(model, {}, { taskId: 'disconnect', nodeId: 'new-node', onProgress: vi.fn() })).rejects.toThrow('backend disconnected');
    expect(invoke).toHaveBeenCalledTimes(2);
});

it('浏览器模式明确提示桌面版，不尝试远程提交', async () => {
    vi.mocked(isTauri).mockReturnValue(false);
    await expect(localComfyResponse(model, {}, { taskId: 'browser', nodeId: 'browser', onProgress: vi.fn() })).rejects.toThrow('Tauri 桌面版');
    expect(invoke).not.toHaveBeenCalled();
});

it('角色分层携带专用参数复用原有本地接入和清理生命周期', async () => {
    vi.mocked(invoke).mockResolvedValue({ data: [{ name: 'face', url: 'data:image/png;base64,AA==' }] });
    const seeThrough = { resolution: 1024, steps: 30, lowVram: true, splitSides: false };
    await localComfyResponse({ ...model, localComfy: { ...model.localComfy!, model: 'see-through' } },
        { images: ['data:image/png;base64,AA=='], seeThrough }, { taskId: 'character', nodeId: 'character', onProgress: vi.fn() });
    expect(invoke).toHaveBeenCalledWith('local_models_generate', { request: expect.objectContaining({ providerId: 'local-fixture', model: 'see-through', seeThrough }) });
    expect(hasLiveGenerationPoll('character')).toBe(false);
});

it('图片增强复用同一任务生命周期，将风格与强度交给原生工作流', async () => {
    vi.mocked(invoke).mockResolvedValue({ data: [{ url: 'data:image/png;base64,AA==' }] });
    await localComfyResponse({ ...model, localComfy: { ...model.localComfy!, model: 'image-wash' } },
        { images: ['data:image/png;base64,AA=='], imageEnhancement: { style: 'natural', intensity: .65 } },
        { taskId: 'wash-task', nodeId: 'wash-node', onProgress: vi.fn() });
    expect(invoke).toHaveBeenCalledWith('local_models_generate', { request: expect.objectContaining({
        model: 'image-wash', imageEnhancement: { style: 'natural', intensity: .65 }, images: ['data:image/png;base64,AA=='],
    }) });
    expect(hasLiveGenerationPoll('wash-task')).toBe(false);
});

it('三套新增图片模型经同一 IPC 回填结果，MOSS 错误输入不会提交', async () => {
    const provider = { ...createProvider(), id: 'local-fixture', kind: 'local-comfyui' as const, url: 'http://127.0.0.1' };
    vi.mocked(invoke).mockResolvedValue({ data: [{ url: 'data:image/png;base64,AA==' }] });
    for (const id of ['qwen-image-2.1', 'qwen-image-2.1-turbo', 'moss-image'] as const) {
        const config = createLocalImageModel(provider, id);
        const images = id === 'moss-image' ? [] : ['data:image/png;base64,AA==', 'data:image/png;base64,AQ=='];
        const response = await localComfyResponse(config, { prompt: '画杯子', images, seed: 0, ratio: '9:16', resolution: '2K' }, { taskId: id, nodeId: id, onProgress: vi.fn() });
        expect(invoke).toHaveBeenLastCalledWith('local_models_generate', { request: expect.objectContaining({ providerId: provider.id, model: id, images, seed: 0, ratio: '9:16', resolution: '2K' }) });
        expect(await response.json()).toMatchObject({ data: [{ url: 'data:image/png;base64,AA==' }] });
        expect(hasLiveGenerationPoll(id)).toBe(false);
    }
    await expect(localComfyResponse(createLocalImageModel(provider, 'moss-image'), { images: ['ref'] }, { taskId: 'moss-invalid', nodeId: 'moss-invalid', onProgress: vi.fn() })).rejects.toThrow('仅支持文生图');
    expect(invoke).toHaveBeenCalledTimes(3);
});
