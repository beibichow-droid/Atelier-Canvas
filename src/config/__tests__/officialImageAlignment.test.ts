import { shouldUseGptImage2LocalTransparent } from '../../utils/gptImage2LocalTransparent';
import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel } from '../api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../api.config';
import { OFFICIAL_IMAGE_CONFIGS, isAliyunUnifiedImageModel, isOpenAiImageOfficialModel } from '../officialImageModels';
import { isGoogleImageOfficialModel } from '../googleOfficialModels';
import { resolveGenModelChannel, filterModelsBySelectedGenChannel } from '../../utils/genModelChannel';
import { isThirdPartyGatewayApiConfig } from '../../utils/platformGroupTokens';
import { isGptImage2OfficialSizeUiModel } from '../../utils/gptImage2OfficialSize';
import { resolveGenQualityControls } from '../../components/nodes/genImageVideo/resolveGenQualityControls';
import { buildAliyunImageOfficialRequest, extractAliyunImageUrls } from '../../hooks/useGeneration/aliyunImageOfficialRequestAdapter';
import { planGeminiImageOfficialRequest, buildGeminiImageOfficialPayload } from '../../hooks/useGeneration/geminiImageOfficialRequestAdapter';
import { planSeedreamRequest, buildSeedreamJsonPayload } from '../../hooks/useGeneration/seedreamRequestAdapter';
import { buildOpenAiImageRequest } from '../../hooks/useGeneration/openAiImageRequestAdapter';
import { isVolcArkOfficialBuiltinModel } from '../../utils/seedanceArkUrl';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('exposes the same 30 documented image models in both catalogs with dedicated OpenAI and Google channels', () => {
    expect(OFFICIAL_IMAGE_CONFIGS).toHaveLength(30);
    expect(new Set(OFFICIAL_IMAGE_CONFIGS.map(c => c.id)).size).toBe(30);
    const official = filterModelsBySelectedGenChannel(DEFAULT_API_CONFIGS.filter(c => c.type === 'Image'), 'official');
    expect(official.map(c => c.id)).toEqual(
        OFFICIAL_IMAGE_CONFIGS.filter(c => !isOpenAiImageOfficialModel(c.id) && !isGoogleImageOfficialModel(c.id)).map(c => c.id),
    );
    const openai = filterModelsBySelectedGenChannel(DEFAULT_API_CONFIGS.filter(c => c.type === 'Image'), 'openai');
    expect(openai.map(c => c.id)).toEqual(OFFICIAL_IMAGE_CONFIGS.filter(c => isOpenAiImageOfficialModel(c.id)).map(c => c.id));
    expect(openai).toHaveLength(7);
    const google = filterModelsBySelectedGenChannel(DEFAULT_API_CONFIGS.filter(c => c.type === 'Image'), 'google');
    expect(google.map(c => c.id)).toEqual(OFFICIAL_IMAGE_CONFIGS.filter(c => isGoogleImageOfficialModel(c.id)).map(c => c.id));
    expect(google).toHaveLength(6);
    for (const config of OFFICIAL_IMAGE_CONFIGS) {
        expect(legacyDefaults.find(c => c.id === config.id)).toEqual(config);
        const expectedChannel = isOpenAiImageOfficialModel(config.id)
            ? 'openai'
            : isGoogleImageOfficialModel(config.id)
              ? 'google'
              : 'official';
        expect(resolveGenModelChannel(config)).toBe(expectedChannel);
        expect(isThirdPartyGatewayApiConfig(config, 'https://gateway.invalid')).toBe(false);
        expect(config.modelName).not.toMatch(/-preview$|^gpt-4o-image$|^gpt-image-1$|^dall-e|^imagen-/);
        expect(config.followGlobalBaseUrl).toBe(false);
        expect(getRatiosForModel(config.id)).toEqual(config.ratios);
        expect(getResolutionsForModel(config.id)).toEqual(config.resolutions);
    }
});

it.each(OFFICIAL_IMAGE_CONFIGS.filter(c => isOpenAiImageOfficialModel(c.id)))('builds official GPT JSON and multipart for $modelName', async config => {
    const params = { currentModel: config.id, config, baseUrl: config.url, prompt: 'cat', ratio: '3:2', resolution: '2K',
        settings: { useAsyncMode: true, gptImageQuality: 'max', gptImage2Resolution: '2k', gptImage2AspectRatio: '3:2' },
        refImages: [], hasReferenceImage: false, canComflyOssUrlJsonGenerations: true,
        comflyOssRefUrls: ['https://media.invalid/ref.png'], shopComflyNoRemoteImageUrl: false };
    const assets = { prepareReference: vi.fn(async () => new Blob(['pixels'], { type: 'image/png' })), processImage: vi.fn(), getBlob: vi.fn() };
    const request = await buildOpenAiImageRequest(params, assets);
    expect(request.endpoint).toBe('https://api.openai.com/v1/images/generations');
    expect(request.payload).toMatchObject({ model: config.modelName, n: 1,
        quality: /2\.[56]/.test(config.modelName) ? 'max' : 'auto' });
    expect(request.payload).not.toHaveProperty('response_format');
    expect(request.payload).not.toHaveProperty('image');
    expect(request.payload).not.toHaveProperty('aspect_ratio');
    const edit = await buildOpenAiImageRequest({ ...params, hasReferenceImage: true, refImages: ['first', 'second'] }, assets);
    expect(edit.endpoint).toBe('https://api.openai.com/v1/images/edits');
    expect((edit.payload as FormData).getAll('image[]')).toHaveLength(2);
    expect((edit.payload as FormData).get('model')).toBe(config.modelName);
    const ui = resolveGenQualityControls('gen-image', config.id, { gptImageQuality: 'hd' });
    expect(ui.selected).toBe('auto');
    expect(ui.options?.map(o => o.value)).toEqual(config.qualities);
    expect(shouldUseGptImage2LocalTransparent({ modelId: config.id, background: 'transparent', platformGroup: 'default' })).toBe(false);
    expect(isGptImage2OfficialSizeUiModel(config.id)).toBe(config.modelName.startsWith('gpt-image-2'));
});

it.each(OFFICIAL_IMAGE_CONFIGS.filter(c => isAliyunUnifiedImageModel(c.id)))('builds native DashScope text/edit requests for $modelName', config => {
    const params = { currentModel: config.id, baseUrl: 'https://workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/',
        prompt: '人物', ratio: '16:9', resolution: '2K', images: ['data:image/png;base64,fixture'] };
    const request = buildAliyunImageOfficialRequest(params);
    expect(request.endpoint).toBe('https://workspace.ap-southeast-1.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation');
    expect(request.payload).toMatchObject({ model: config.modelName, parameters: { n: 1, watermark: false }, input: {
        messages: [{ role: 'user', content: [{ image: params.images[0] }, { text: '人物' }] }],
    } });
    expect(request.payload.parameters.size).toMatch(/^\d+\*\d+$/);
    expect(buildAliyunImageOfficialRequest({ ...params, images: [], ratio: 'Auto', resolution: 'Auto' }).payload.parameters).not.toHaveProperty('size');
    const max = config.modelName.startsWith('qwen-image-3') ? 3 : config.modelName.startsWith('qwen') ? 10 : 9;
    expect(() => buildAliyunImageOfficialRequest({ ...params, images: Array(max + 1).fill('image') })).toThrow(`最多支持 ${max}`);
    expect(() => buildAliyunImageOfficialRequest({ ...params, resolution: '4K' })).toThrow('4K');
    for (const ratio of config.ratios!.filter(r => r !== 'Auto')) {
        const size = buildAliyunImageOfficialRequest({ ...params, ratio }).payload.parameters.size as string;
        const [w, h] = size.split('*').map(Number);
        expect(w * h).toBeLessThanOrEqual(2048 ** 2);
        expect(w * h).toBeGreaterThanOrEqual(768 ** 2);
    }
});

it('extracts all DashScope image parts and supports Wan Pro 4K only for text generation', () => {
    expect(extractAliyunImageUrls({ output: { choices: [{ message: { content: [{ text: '说明' }, { image: 'first' }] } },
        { message: { content: [{ image: 'second' }] } }] } })).toEqual(['first', 'second']);
    expect(extractAliyunImageUrls({ code: 'InvalidParameter', message: 'bad' })).toEqual([]);
    expect(buildAliyunImageOfficialRequest({ currentModel: 'wan-2.7-image-pro-official', baseUrl: 'https://dashscope.aliyuncs.com',
        prompt: '山', ratio: 'Auto', resolution: '4K', images: [] }).payload.parameters.size).toBe('4K');
});

it.each(OFFICIAL_IMAGE_CONFIGS.filter(c => c.id.startsWith('gemini-')))('uses official Gemini model/capabilities for $modelName', config => {
    const plan = planGeminiImageOfficialRequest({ currentModel: config.id, baseUrl: `${config.url}/v1beta`, ratio: 'Auto', resolution: '4K' })!;
    expect(plan.endpoint).toBe(`${config.url}/v1beta/models/${config.modelName}:generateContent`);
    expect(plan.aspectRatio).toBeUndefined();
    expect(plan.maxRefs).toBe(config.id.includes('2.5') ? 3 : 14);
    const payload = JSON.parse(JSON.stringify(buildGeminiImageOfficialPayload({ prompt: '猫', ...plan })));
    expect(payload.generationConfig.imageConfig).not.toHaveProperty('aspectRatio');
    if (config.id.includes('lite')) expect(plan.imageSize).toBe('1K');
    if (config.id.includes('2.5')) expect(payload.generationConfig.imageConfig).not.toHaveProperty('imageSize');
});

it.each(OFFICIAL_IMAGE_CONFIGS.filter(c => c.id.startsWith('seedream-')))('uses Ark endpoint, official ID and sizes for $modelName', config => {
    for (const resolution of config.resolutions!) {
        const plan = planSeedreamRequest({ currentModel: config.id, modelName: config.modelName, baseUrl: `${config.url}/api/v3`,
            prompt: '山', ratio: '16:9', resolution, hasReferenceImage: true })!;
        expect(plan.endpoint).toBe(`${config.url}/api/v3/images/generations`);
        expect(plan.model).toBe(config.modelName);
        expect(isVolcArkOfficialBuiltinModel(config.id)).toBe(true);
        const proOrFlash = /5\.0-(pro|flash)$/.test(config.id);
        expect(plan.maxRefs).toBe(proOrFlash ? 10 : 14);
        const payload = buildSeedreamJsonPayload(plan);
        if (proOrFlash) expect(payload).not.toHaveProperty('sequential_image_generation');
        else expect(payload).toHaveProperty('sequential_image_generation', 'disabled');
    }
});

it('migrates stale official IDs/URLs and inherits only matching official provider connections', async () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    storage.setItem('qiaodoumayi_api_configs', JSON.stringify([
        { id: 'z-image-official', type: 'Image', key: 'ali-fixture', url: 'https://ws.cn-beijing.maas.aliyuncs.com/api/v1' },
        { id: 'seedream-4.5', type: 'Image', key: 'ark-fixture', url: 'https://ark.cn-beijing.volces.com' },
        { id: 'gemini-2.5-flash-image-official', type: 'Image', modelName: 'gemini-2.5-flash-image-preview', key: 'google-fixture', url: 'https://generativelanguage.googleapis.com' },
        { id: 'gpt-image-2', type: 'Image', key: 'gateway-fixture', url: 'https://ai.comfly.org' },
        { id: 'custom-preserve', isCustom: true, type: 'Image', modelName: 'own-model', key: 'own-fixture', url: 'https://custom.invalid' },
    ]));
    const { apiConfigManager: manager } = await import('../api.manager');
    expect(manager.getConfigById('qwen-image-3.0-pro-official')).toMatchObject({ key: 'ali-fixture', url: 'https://ws.cn-beijing.maas.aliyuncs.com' });
    expect(manager.getConfigById('seedream-5.0-flash')).toMatchObject({ key: 'ark-fixture', modelName: 'doubao-seedream-5-0-flash-260915' });
    expect(manager.getConfigById('gemini-2.5-flash-image-official')?.modelName).toBe('gemini-2.5-flash-image');
    expect(manager.getConfigById('gemini-nano-banana-2.1-official')?.key).toBe('google-fixture');
    expect(manager.getConfigById('gpt-image-2-official')?.key).toBe('');
    manager.setGlobalBaseUrl('https://gateway.invalid');
    expect(manager.getEffectiveModelBaseUrl('gpt-image-2-official')).toBe('https://api.openai.com');
    expect(manager.getEffectiveModelBaseUrl('qwen-image-3.0-pro-official')).toBe('https://ws.cn-beijing.maas.aliyuncs.com');
    expect(manager.getConfigById('custom-preserve')).toMatchObject({ modelName: 'own-model', key: 'own-fixture', url: 'https://custom.invalid' });
});
