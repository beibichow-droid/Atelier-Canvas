import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveLayerSplitAuth, runSeedreamLayerSplit, storeLayerSplitHistoryFields } from './layerSplitApi';
import { splitLayersInFlow } from '../app/workspaceBrowser/flowWebLayerSplit';
import { apiConfigManager } from '../config';
import { runSoonLayerSplit } from './soonLayerSplitApi';
import { resolveFalMediaUrl } from '../utils/agentAliyunOssMedia';
import { fetchWithTauriProxy } from '../utils/tauriProxy';
import { pollFalUntilImages } from '../utils/falComflyApi';
import type { CanvasNode } from '../types';
import { runRunningHubTask } from '../utils/runningHubTask';
import { SAVED_API_KEYS_STORAGE_KEY, platformGroupForSavedApiKey } from '../utils/savedApiKeys';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../config/endpointConnections';

vi.mock('../config', () => ({ apiConfigManager: {
    getEffectiveApiKey: vi.fn(() => ''), getResolvedModelBaseUrl: vi.fn(() => 'https://api.example/v1'), getConfigById: vi.fn(),
} }));
vi.mock('./soonLayerSplitApi', () => ({ runSoonLayerSplit: vi.fn() }));
vi.mock('../app/workspaceBrowser/flowWebLayerSplit', () => ({ splitLayersInFlow: vi.fn() }));
vi.mock('../app/studioShell/studioShellStore', () => ({ getStudioActiveCanvasId: () => 'canvas-1' }));
const { saveBlobAsset } = vi.hoisted(() => ({ saveBlobAsset: vi.fn(async () => true) }));
vi.mock('../utils/assetStore', () => ({ assetStore: { init: async () => {}, saveBlobAsset, getAssetUrl: async (id: string) => `asset://${id}` } }));
vi.mock('../utils/helpers', () => ({ getImageDimensionsFromBlob: async () => ({ width: 640, height: 480 }) }));
vi.mock('../utils/runningHubTask', () => ({ runRunningHubTask: vi.fn() }));
vi.mock('../utils/agentAliyunOssMedia', () => ({ resolveFalMediaUrl: vi.fn() }));
vi.mock('../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
vi.mock('../utils/falComflyApi', () => ({
    resolveImageUrlForFalApi: async (url: string) => url, getFalPrefix: (url: string) => `${url}/fal`,
    throwIfFalTaskFailed: vi.fn(), pollFalUntilImages: vi.fn(),
}));
vi.mock('../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: async () => new Blob(['png'], { type: 'image/png' }) }));
vi.mock('../utils/globalOssMaterial', () => ({
    getInputImageOssRemoteUrl: () => '', getGenNodeOssOriginalUrl: () => '', isOssPublicHttpUrl: () => false,
    resolveInputImageNodeContentForCrop: async (node: CanvasNode) => node.content,
    isGlobalOssUploadEnabled: () => false,
}));

const sourceNode = { id: 'source', type: 'input-image', content: 'https://cdn.example/source.png', x: 0, y: 0, width: 512, height: 512 } as CanvasNode;
const input = { imageUrl: sourceNode.content!, sourceNode, prompt: '人物' };
beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiConfigManager.getEffectiveApiKey).mockReturnValue('');
    vi.mocked(apiConfigManager.getConfigById).mockReset();
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'qiaodoumayi_endpoint_connections_v1'
        ? JSON.stringify({ soonstudio: { baseUrl: 'https://api-hk.soonstudio.ai', globalApiKey: 'sk-soon_fixture' } }) : null });
});
afterEach(() => vi.unstubAllGlobals());

it('uses the saved Soon endpoint and key without using the default API endpoint', () => {
    expect(resolveLayerSplitAuth('soon')).toEqual({ channel: 'soon', modelId: 'seedream-5.5-soon',
        apiKey: 'sk-soon_fixture', baseUrl: 'https://api-hk.soonstudio.ai' });
    expect(apiConfigManager.getEffectiveApiKey).toHaveBeenCalledWith('seedream-5.5-soon');
});

it('routes Soon through its dedicated API and downloads every returned layer', async () => {
    vi.mocked(runSoonLayerSplit).mockResolvedValueOnce({ urls: ['https://cdn.example/base.png', 'https://cdn.example/person.png'], taskId: 'soon-task' });
    const onProgress = vi.fn();
    const result = await runSeedreamLayerSplit({ ...input, channel: 'soon', onProgress });
    expect(result.blobs).toHaveLength(2);
    expect(result.taskId).toBe('soon-task');
    expect(runSoonLayerSplit).toHaveBeenCalledWith(expect.objectContaining({ imageUrl: input.imageUrl, baseUrl: 'https://api-hk.soonstudio.ai', apiKey: 'sk-soon_fixture' }));
    expect(resolveFalMediaUrl).not.toHaveBeenCalled();
    expect(pollFalUntilImages).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenLastCalledWith(100);
});

it('uploads local source images before submitting Soon', async () => {
    const local = { ...sourceNode, content: 'data:image/png;base64,AA' };
    vi.mocked(resolveFalMediaUrl).mockResolvedValueOnce('https://cdn.example/upload.png');
    vi.mocked(runSoonLayerSplit).mockResolvedValueOnce({ urls: ['https://cdn.example/layer.png'], taskId: 'local-task' });
    await runSeedreamLayerSplit({ ...input, sourceNode: local, channel: 'soon' });
    expect(resolveFalMediaUrl).toHaveBeenCalledWith(local.content, expect.objectContaining({ baseUrl: 'https://api-hk.soonstudio.ai', apiKey: 'sk-soon_fixture', mediaType: 'image' }));
    expect(runSoonLayerSplit).toHaveBeenCalledWith(expect.objectContaining({ imageUrl: 'https://cdn.example/upload.png' }));
});

it.each(['api', 'fal'] as const)('preserves the original %s layerize request', async channel => {
    vi.mocked(apiConfigManager.getEffectiveApiKey).mockReturnValue('legacy-key');
    vi.mocked(fetchWithTauriProxy).mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 'legacy-task' })));
    vi.mocked(pollFalUntilImages).mockResolvedValueOnce(['https://cdn.example/legacy.png']);
    const result = await runSeedreamLayerSplit({ ...input, channel });
    expect(fetchWithTauriProxy).toHaveBeenCalledWith('https://api.example/fal/bytedance/seedream/v5/pro/layerize', expect.objectContaining({ method: 'POST' }));
    const body = JSON.parse(String((vi.mocked(fetchWithTauriProxy).mock.calls[0][1] as RequestInit).body));
    expect(body.enhance_prompt_mode).toBe('standard');
    expect(body.max_images).toBeUndefined();
    expect(result.taskId).toBe('legacy-task');
    expect(result.blobs).toHaveLength(1);
    expect(runSoonLayerSplit).not.toHaveBeenCalled();
});

it('posts Seedream 5.5 Fal layerize without the 5.0 enhance_prompt_mode', async () => {
    vi.mocked(apiConfigManager.getEffectiveApiKey).mockReturnValue('fal-key');
    vi.mocked(fetchWithTauriProxy).mockResolvedValueOnce(new Response(JSON.stringify({ request_id: 't55' })));
    vi.mocked(pollFalUntilImages).mockResolvedValueOnce(['https://cdn.example/base.png', 'https://cdn.example/layer.png']);
    const result = await runSeedreamLayerSplit({ ...input, channel: 'fal55' });
    expect(apiConfigManager.getEffectiveApiKey).toHaveBeenCalledWith('nano-banana-fal');
    expect(fetchWithTauriProxy).toHaveBeenCalledWith(
        'https://api.example/fal/bytedance/seedream/v5.5/layerize',
        expect.objectContaining({ method: 'POST' }),
    );
    const body = JSON.parse(String((vi.mocked(fetchWithTauriProxy).mock.calls[0][1] as RequestInit).body));
    expect(body).toEqual({
        image_url: input.imageUrl,
        image_size: 'auto',
        enable_safety_checker: true,
        max_images: 30,
        output_format: 'png',
        prompt: '人物',
    });
    expect(pollFalUntilImages).toHaveBeenCalledWith(expect.objectContaining({
        apiKey: 'fal-key',
        modelPath: 'bytedance/seedream/v5.5/layerize',
    }));
    expect(result.taskId).toBe('t55');
    expect(result.blobs).toHaveLength(2);
    expect(runSoonLayerSplit).not.toHaveBeenCalled();
});

it('reports missing Soon credentials before uploading or submitting', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    await expect(runSeedreamLayerSplit({ ...input, channel: 'soon' })).rejects.toThrow('Soon 渠道配置 API Key');
    expect(runSoonLayerSplit).not.toHaveBeenCalled();
    expect(resolveFalMediaUrl).not.toHaveBeenCalled();
});

it.each(['api', 'fal', 'fal55', 'runninghub', 'soon'] as const)('uses the explicitly selected saved Key for %s', async channel => {
    vi.mocked(apiConfigManager.getConfigById).mockReturnValue({ key: 'chosen-key', url: channel === 'soon' ? 'https://api.soonstudio.ai' : 'https://api.example/v1' } as any);
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === SAVED_API_KEYS_STORAGE_KEY
        ? JSON.stringify([{ id: 'selected', label: '测试 Key', key: 'chosen-key' }]) : key === 'qiaodoumayi_global_base_url' ? 'https://api.example/v1' : null });
    vi.mocked(runSoonLayerSplit).mockResolvedValue({ urls: ['https://cdn.example/layer.png'], taskId: 'chosen-task' });
    vi.mocked(runRunningHubTask).mockResolvedValue([{ url: 'https://cdn.example/layer.png' }]);
    vi.mocked(fetchWithTauriProxy).mockResolvedValue(new Response(JSON.stringify({ request_id: 'chosen-task' })));
    vi.mocked(pollFalUntilImages).mockResolvedValue(['https://cdn.example/layer.png']);
    await runSeedreamLayerSplit({ ...input, channel, keyChoice: platformGroupForSavedApiKey('selected') });
    if (channel === 'soon') expect(runSoonLayerSplit).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'chosen-key' }));
    else if (channel === 'runninghub') expect(runRunningHubTask).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'chosen-key' }));
    else {
        expect(fetchWithTauriProxy).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer chosen-key' }) }));
        expect(pollFalUntilImages).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'chosen-key' }));
    }
});

it('does not silently fall back after a selected Key disappears', async () => {
    await expect(runSeedreamLayerSplit({ ...input, channel: 'soon', keyChoice: platformGroupForSavedApiKey('deleted') })).rejects.toThrow('所选 Key 已失效');
    expect(runSoonLayerSplit).not.toHaveBeenCalled();
});

it('passes the selected Soon group along with its Key without using the global endpoint', async () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === ENDPOINT_CONNECTIONS_STORAGE_KEY
        ? JSON.stringify({ soonstudio: { baseUrl: 'https://api-hk.soonstudio.ai', globalApiKey: 'sk-soon_default', modelKeys: {},
            platform: { systemToken: '', userId: '', savedKeys: [], deletedGroupKeyIds: [],
                pricing: { source: 'soonstudio', models: [{ model_name: 'seedream-v5.5/layer-decomposition', enable_groups: ['vip'] }] },
                groupTokens: [{ group: 'vip', key: 'sk-soon_vip_0123456789abcdef', name: 'vip', updatedAt: 0 }] } } }) : null });
    vi.mocked(runSoonLayerSplit).mockResolvedValueOnce({ urls: ['https://cdn.example/layer.png'], taskId: 'vip-task' });
    await runSeedreamLayerSplit({ ...input, channel: 'soon', keyChoice: 'vip' });
    expect(runSoonLayerSplit).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'sk-soon_vip_0123456789abcdef', channelGroup: 'vip', baseUrl: 'https://api-hk.soonstudio.ai' }));
});

it('automatically selects a model-compatible Soon key and sends the matching group', async () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === ENDPOINT_CONNECTIONS_STORAGE_KEY
        ? JSON.stringify({ soonstudio: { baseUrl: 'https://api.soonstudio.ai', globalApiKey: 'sk-soon_sd-global_0123456789abcdef', modelKeys: {},
            platform: { systemToken: '', userId: '', savedKeys: [], deletedGroupKeyIds: [],
                pricing: { source: 'soonstudio', models: [{ model_name: 'seedream-v5.5/layer-decomposition', enable_groups: ['default'] }] },
                groupTokens: ['sd-global', 'default'].map(group => ({ group, key: `sk-soon_${group}_0123456789abcdef`, name: group, updatedAt: 0 })) } } }) : null });
    vi.mocked(runSoonLayerSplit).mockResolvedValue({ urls: ['https://cdn.example/layer.png'], taskId: 'matched-task' });
    await runSeedreamLayerSplit({ ...input, channel: 'soon' });
    expect(runSoonLayerSplit).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'sk-soon_default_0123456789abcdef', channelGroup: 'default' }));
    await expect(runSeedreamLayerSplit({ ...input, channel: 'soon', keyChoice: 'sd-global' })).rejects.toThrow('所选 Key 已失效');
    expect(runSoonLayerSplit).toHaveBeenCalledOnce();
});

it('does not submit with a known incompatible default key when no matching key exists', async () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === ENDPOINT_CONNECTIONS_STORAGE_KEY
        ? JSON.stringify({ soonstudio: { baseUrl: 'https://api.soonstudio.ai', globalApiKey: 'sk-soon_wrong_0123456789abcdef', modelKeys: {},
            platform: { systemToken: '', userId: '', savedKeys: [], deletedGroupKeyIds: [],
                pricing: { source: 'soonstudio', models: [{ model_name: 'seedream-v5.5/layer-decomposition', enable_groups: ['default'] }] },
                groupTokens: [{ group: 'sd-global', key: 'sk-soon_wrong_0123456789abcdef', name: 'sd-global', updatedAt: 0 }] } } }) : null });
    await expect(runSeedreamLayerSplit({ ...input, channel: 'soon' })).rejects.toThrow('Soon 渠道配置 API Key');
    expect(runSoonLayerSplit).not.toHaveBeenCalled();
});

it('runs the Flow channel without an API key and returns the layers in order', async () => {
    const layers = [new Blob(['bg'], { type: 'image/png' }), new Blob(['fg'], { type: 'image/png' })];
    vi.mocked(splitLayersInFlow).mockResolvedValueOnce(layers);
    const onProgress = vi.fn();
    const result = await runSeedreamLayerSplit({ ...input, channel: 'flow', browserScope: 'canvas:abc', onProgress });
    expect(result).toEqual({ blobs: layers, urls: [], taskId: '' });
    expect(vi.mocked(splitLayersInFlow).mock.calls[0][0]).toMatchObject({ scope: 'canvas:abc', prompt: '人物' });
    vi.mocked(splitLayersInFlow).mock.calls[0][0].onProgress?.(40, '');
    expect(onProgress).toHaveBeenCalledWith(40);
    expect(apiConfigManager.getEffectiveApiKey).not.toHaveBeenCalled();
});

it('stores Flow layers locally and returns history fields that survive a restart', async () => {
    const fields = await storeLayerSplitHistoryFields([new Blob(['bg'], { type: 'image/png' }), new Blob(['fg'], { type: 'image/png' })], 'flow_h1');
    const ids = saveBlobAsset.mock.calls.map(call => call[0]);
    expect(ids).toHaveLength(2);
    expect(fields).toMatchObject({ url: `asset://${ids[0]}`, mjImages: ids.map(id => `asset://${id}`),
        _assetId: ids[0], _mjAssetIds: ids, width: 640, height: 480, _localCacheReady: true });
});
