import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel, isSeedreamModel, isSeedreamOfficialModel } from '../../config/api.constants';
import { extractResultUrls, isTerminalSuccessStatus, parseStatus } from '../../hooks/useGeneration/helpers';
import { planSeedreamSoonRequest, resolveSeedreamGatewayModel } from '../seedreamSoon';
import { SEEDREAM_55_SOON_MODEL_ID, SEEDREAM_50_FLASH_SOON_MODEL_ID } from '../seedreamSoonIds';
import { isSoonGatewayOnlyGenModel } from '../gptImage26SoonIds';
import { gptImage26SoonPollUrl } from '../gptImage26Soon';
import { resolveGenModelChannel } from '../genModelChannel';
import { resolveNodeApiKey } from '../nodeApiKeyResolver';

afterEach(() => vi.unstubAllGlobals());
const base = { apiKey: 'sk-soon_fixture', prompt: ' 一只猫 ' };

it('routes existing 5.5 API nodes by their effective gateway', () => {
    expect(resolveSeedreamGatewayModel('seedream-5.5-api', 'https://api-hk.soonstudio.ai/v1')).toBe(SEEDREAM_55_SOON_MODEL_ID);
    expect(resolveSeedreamGatewayModel('seedream-5.5-api', 'https://ai.comfly.org')).toBe('seedream-5.5-api');
    expect(resolveSeedreamGatewayModel('seedream-5.5-fal', 'https://api.soonstudio.ai')).toBe('seedream-5.5-fal');
});

it.each([
    [SEEDREAM_55_SOON_MODEL_ID, 'seedream-v5.5', 'default'],
    [SEEDREAM_50_FLASH_SOON_MODEL_ID, 'Dola-Seedream-5.0-Flash', 'sd-global'],
])('registers %s only under Soon and sends its documented JSON', (currentModel, model, group) => {
    const config = DEFAULT_API_CONFIGS.find(c => c.id === currentModel);
    expect(config).toMatchObject({ modelName: model, type: 'Image', url: 'https://api.soonstudio.ai', followGlobalBaseUrl: false });
    expect(getResolutionsForModel(currentModel)).toEqual(['1K', '1.5K', '2K']);
    expect(getRatiosForModel(currentModel)).toEqual(currentModel === SEEDREAM_55_SOON_MODEL_ID
        ? ['Auto', '1:1', '16:9', '9:16', '4:3', '3:4', '21:9', '3:2', '2:3'] : ['Auto']);
    expect(isSoonGatewayOnlyGenModel(currentModel)).toBe(true);
    expect(resolveGenModelChannel(config)).toBe('platform');
    expect(resolveNodeApiKey('', base.apiKey, undefined, { modelId: currentModel, baseUrl: config?.url })).toBe(base.apiKey);
    expect(isSeedreamModel(currentModel)).toBe(false);
    expect(isSeedreamOfficialModel(currentModel)).toBe(false);
    const plan = planSeedreamSoonRequest({ ...base, currentModel });
    expect(plan.endpoint).toBe('https://api.soonstudio.ai/v1/images/generations?async=true');
    expect(plan.headers).toEqual({ Authorization: 'Bearer sk-soon_fixture', 'Content-Type': 'application/json',
        'x-studio-channel-group': group, 'x-studio-request-model': model });
    expect(plan.payload).toEqual(currentModel === SEEDREAM_55_SOON_MODEL_ID
        ? { model, prompt: '一只猫', mode: 'text-to-image', resolution: '2K', outputFormat: 'png', watermark: 'false',
            background: 'auto', optimizePromptMode: 'standard', response_format: 'url' }
        : { model, prompt: '一只猫', resolution: '2k', outputFormat: 'jpeg', response_format: 'url' });
});

it.each([SEEDREAM_55_SOON_MODEL_ID, SEEDREAM_50_FLASH_SOON_MODEL_ID])('supports ten references and all resolutions for %s', currentModel => {
    const images = Array.from({ length: 10 }, (_, i) => `https://cdn.example/${i}.png`);
    for (const resolution of ['1K', '1.5K', '2K']) {
        const { payload } = planSeedreamSoonRequest({ ...base, currentModel, resolution, images });
        expect(payload.images).toEqual(images);
        expect(payload.resolution).toBe(currentModel === SEEDREAM_55_SOON_MODEL_ID ? resolution : resolution.toLowerCase());
        if (currentModel === SEEDREAM_55_SOON_MODEL_ID) expect(payload.mode).toBe('image-to-image');
        else expect(payload).not.toHaveProperty('mode');
    }
    expect(() => planSeedreamSoonRequest({ ...base, currentModel, images: [...images, images[0]] })).toThrow('10 张');
    expect(() => planSeedreamSoonRequest({ ...base, currentModel, images: ['data:image/png;base64,AA'] })).toThrow('HTTPS');
    expect(() => planSeedreamSoonRequest({ ...base, currentModel, hasMask: true })).toThrow('蒙版');
    expect(planSeedreamSoonRequest({ ...base, currentModel, resolution: '4K' }).payload.resolution.toUpperCase()).toBe('2K');
});

it.each([
    ['1:1', '1K', 1024, 1024], ['1:1', '1.5K', 1536, 1536],
    ['9:16', '1.5K', 1200, 2136], ['16:9', '2K', 2816, 1584],
] as const)('locks %s at %s with pixel dimensions in both modes', (ratio, resolution, width, height) => {
    for (const images of [[], ['https://cdn.example/ref.png']]) {
        const { payload } = planSeedreamSoonRequest({ ...base, currentModel: SEEDREAM_55_SOON_MODEL_ID, images, ratio, resolution });
        expect(payload).toMatchObject({ width, height });
        expect(payload).not.toHaveProperty('resolution');
    }
});

it('uses the saved Soon endpoint and key, and polls the submit origin', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'qiaodoumayi_endpoint_connections_v1'
        ? JSON.stringify({ soonstudio: { baseUrl: 'https://api-hk.soonstudio.ai', globalApiKey: 'sk-soon_saved' } }) : null });
    const plan = planSeedreamSoonRequest({ currentModel: SEEDREAM_55_SOON_MODEL_ID, prompt: '' });
    expect(plan.headers.Authorization).toBe('Bearer sk-soon_saved');
    expect(plan.endpoint).toBe('https://api-hk.soonstudio.ai/v1/images/generations?async=true');
    expect(gptImage26SoonPollUrl('task/1', plan.endpoint)).toBe('https://api-hk.soonstudio.ai/v1/images/tasks/task%2F1');
});

it('recognizes Soon task states and extracts the completed image', () => {
    expect(isTerminalSuccessStatus(parseStatus({ status: 'IN_PROGRESS' }))).toBe(false);
    expect(isTerminalSuccessStatus(parseStatus({ status: 'FAILURE', error: 'failed' }))).toBe(false);
    const result = { status: 'SUCCESS', data: [{ url: 'https://cdn.example/done.png' }] };
    expect(isTerminalSuccessStatus(parseStatus(result))).toBe(true);
    expect(extractResultUrls(result, false, false, { quiet: true })).toEqual(['https://cdn.example/done.png']);
});

it('adds the models to saved configurations without changing the Soon connection', async () => {
    const values = new Map<string, string>([
        ['qiaodoumayi_api_configs', JSON.stringify([{ id: 'custom-keep', isCustom: true, provider: 'Custom',
            type: 'Image', modelName: 'keep', key: 'fixture-key', url: 'https://example.com' }])],
        ['qiaodoumayi_endpoint_connections_v1', JSON.stringify({ soonstudio: {
            baseUrl: 'https://api-hk.soonstudio.ai', globalApiKey: 'sk-soon_saved', modelKeys: {},
        } })],
    ]);
    const storage = { getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const { ApiConfigManager } = await import('../../config/api.manager');
    const manager = new ApiConfigManager();
    for (const id of [SEEDREAM_55_SOON_MODEL_ID, SEEDREAM_50_FLASH_SOON_MODEL_ID]) {
        expect(manager.getConfigById(id)).toMatchObject({ url: 'https://api.soonstudio.ai', followGlobalBaseUrl: false });
    }
    expect(manager.getConfigById('custom-keep')).toMatchObject({ key: 'fixture-key', modelName: 'keep' });
    expect(JSON.parse(values.get('qiaodoumayi_endpoint_connections_v1')!).soonstudio).toMatchObject({
        baseUrl: 'https://api-hk.soonstudio.ai', globalApiKey: 'sk-soon_saved',
    });
});
