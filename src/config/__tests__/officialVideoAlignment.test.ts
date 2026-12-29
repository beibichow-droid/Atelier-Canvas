import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, getDurationsForModel, getResolutionsForModel, isJimengSeedanceModel, supportsSeedanceStartEndFrames } from '../api.constants';
import { resolveGenModelChannel } from '../../utils/genModelChannel';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { isVolcArkOfficialBuiltinModel, resolveModelRequestBaseUrl } from '../../utils/seedanceArkUrl';
import { aliyunVideoPollUrl, aliyunVideoSubmitUrl, normalizeAliyunVideoBaseUrl } from '../../utils/aliyunVideoOfficial';
import { isThirdPartyGatewayApiConfig } from '../../utils/platformGroupTokens';
import { buildSeedanceArkContentsPayload, planSeedanceArkRequest } from '../../hooks/useGeneration/seedanceArkRequestAdapter';
import { buildWan30ApiPayload, planWan30Request } from '../../hooks/useGeneration/wan30RequestAdapter';
import { buildWan26VideoPayload } from '../../hooks/useGeneration/wan26RequestAdapter';
import { buildHappyHorseOfficialPayload } from '../../hooks/useGeneration/happyHorseOfficialRequestAdapter';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it.each(['seedance-2-5-260628', 'seedance-2-0-mini-260615', 'wan-3.0-official'])('exposes %s in the official channel with native parameters', id => {
    const config = DEFAULT_API_CONFIGS.find(c => c.id === id)!;
    expect(config).toBeDefined();
    expect(resolveGenModelChannel(config)).toBe('official');
    expect(isThirdPartyGatewayApiConfig(config, 'https://gateway.invalid')).toBe(false);
    const ui = resolveVideoToolbarParamOptions(id, { duration: id.includes('mini') ? '15s' : '30s', resolution: '720P', wan30Prime: true });
    expect(ui.selectedDuration).toBe(id.includes('mini') ? '15s' : '30s');
    expect(ui.showAudio).toBe(true);
    expect(supportsSeedanceStartEndFrames(id) || id === 'wan-3.0-official').toBe(true);
    if (id === 'wan-3.0-official') expect(ui).toMatchObject({ showPrimeVersion: true, primeEnabled: true });
    else {
        expect(isJimengSeedanceModel(id)).toBe(true);
        expect(isVolcArkOfficialBuiltinModel(id)).toBe(true);
        expect(resolveModelRequestBaseUrl(id, config.url)).toBe('http://127.0.0.1:9530');
    }
});

it('builds official Seedance 2.5 frames and adaptive 2.0 without third-party fields', () => {
    const id = 'seedance-2-5-260628';
    const plan = planSeedanceArkRequest({ currentModel: id, durationSetting: '30s', resolutionSetting: '1080P', ratio: '16:9', baseUrl: 'http://127.0.0.1:9530' });
    const payload = buildSeedanceArkContentsPayload({ ...plan, currentModel: id, configModelName: 'doubao-seedance-2-5-260628',
        content: [{ type: 'image_url', image_url: { url: 'https://media.invalid/start.png' }, role: 'first_frame' }], generateAudio: false, outputFormat: 'mov' });
    expect(payload).toMatchObject({ model: 'doubao-seedance-2-5-260628', ratio: 'adaptive', duration: 30, resolution: '1080p', generate_audio: false, output_format: 'mov' });
    expect(payload).not.toHaveProperty('native1080p');
    expect(plan.endpoint).toBe('http://127.0.0.1:9530/api/v3/contents/generations/tasks');
    for (const currentModel of ['seedance-2-0-260128', 'seedance-2-0-fast-260128', 'seedance-2-0-mini-260615', id]) {
        expect(planSeedanceArkRequest({ currentModel, durationSetting: '自适应', resolutionSetting: '720P', ratio: 'Auto', baseUrl: 'https://ark.invalid' }).durationInt).toBe(-1);
    }
    expect(getResolutionsForModel('seedance-2-0-mini-260615')).toEqual(['480P', '720P']);
    expect(getDurationsForModel(id)).toContain('30s');
});

it('preserves the Aliyun region/workspace for submit and recovery and migrates the old proxy', () => {
    for (const host of ['https://dashscope.aliyuncs.com', 'https://dashscope-intl.aliyuncs.com', 'https://ws.ap-southeast-1.maas.aliyuncs.com']) {
        expect(aliyunVideoSubmitUrl(`${host}/api/v1/`)).toBe(`${host}/api/v1/services/aigc/video-generation/video-synthesis`);
        expect(aliyunVideoPollUrl(`${host}/api/v1`, 'task/a')).toBe(`${host}/api/v1/tasks/task%2Fa`);
        expect(isThirdPartyGatewayApiConfig({ id: 'wan-3.0-official', url: host }, 'https://gateway.invalid')).toBe(false);
    }
    expect(normalizeAliyunVideoBaseUrl('http://127.0.0.1:9527/api/proxy')).toBe('https://dashscope.aliyuncs.com');
});

it('sends Wan 3.0/Prime in DashScope JSON with exclusive frame/reference roles', () => {
    const base = { modelId: 'wan-3.0-official', framesMode: false, prompt: '海浪', durationUi: '30s', resolutionUi: '1080P', ratioUi: '21:9' };
    const plan = planWan30Request({ currentModel: base.modelId, baseUrl: 'https://ws.cn-beijing.maas.aliyuncs.com/api/v1', ratio: '21:9', resolution: '1080P', duration: '30s' });
    expect(plan?.endpoint).toBe('https://ws.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis');
    const reference = buildWan30ApiPayload({ ...base, prime: true, imageUrls: ['https://media.invalid/i.png'], videoUrls: ['https://media.invalid/v.mp4'], audioUrls: ['https://media.invalid/a.mp3'] });
    expect(reference).toMatchObject({ model: 'wan3.0-video-prime', input: { prompt: '海浪', media: [
        { type: 'reference_image', url: 'https://media.invalid/i.png' }, { type: 'reference_video', url: 'https://media.invalid/v.mp4' }, { type: 'reference_audio', url: 'https://media.invalid/a.mp3' },
    ] }, parameters: { resolution: '1080P', ratio: '21:9', duration: 30, audio: true } });
    expect(reference).not.toHaveProperty('mode');
    expect(reference).not.toHaveProperty('image_urls');
    const frames = buildWan30ApiPayload({ ...base, framesMode: true, durationUi: '自适应', startImage: 'first', endImage: 'last', imageUrls: ['ignored'] });
    expect(frames).toMatchObject({ input: { media: [{ type: 'first_frame', url: 'first' }, { type: 'last_frame', url: 'last' }] }, parameters: { ratio: 'adaptive', duration: -1 } });
    expect(() => buildWan30ApiPayload({ ...base, framesMode: true })).toThrow('需要首帧');
    expect(() => buildWan30ApiPayload({ ...base, imageUrls: Array(11).fill('image') })).toThrow('最多支持');
    expect(() => buildWan30ApiPayload({ ...base, videoUrls: Array(6).fill('video') })).toThrow('最多支持');
    expect(() => buildWan30ApiPayload({ ...base, audioUrls: Array(6).fill('audio') })).toThrow('最多支持');
    expect(buildWan30ApiPayload({ ...base, modelId: 'wan-3.0' })).toHaveProperty('prompt', '海浪');
});

it('routes Wan 2.6 text requests to t2v with size and image requests to i2v-flash', () => {
    const base = { isOfficial: true, useNestedFormat: true, model: 'wan2.6-i2v-flash', prompt: '海浪', resolution: '1080P', duration: 8, enableMultiShot: true, ratio: '4:3' };
    expect(buildWan26VideoPayload(base)).toMatchObject({ model: 'wan2.6-t2v', input: { prompt: '海浪' }, parameters: { size: '1632*1248', duration: 8, shot_type: 'multi' } });
    expect(buildWan26VideoPayload(base).parameters).not.toHaveProperty('resolution');
    expect(buildWan26VideoPayload({ ...base, images: ['first'] })).toMatchObject({ model: 'wan2.6-i2v-flash', input: { img_url: 'first' }, parameters: { resolution: '1080P' } });
});

it.each(['t2v', 'i2v', 'r2v'])('exposes HappyHorse 1.1 %s with only supported controls', mode => {
    const id = `happyhorse-1.1-${mode}-official`;
    expect(resolveGenModelChannel(DEFAULT_API_CONFIGS.find(c => c.id === id)!)).toBe('official');
    expect(getDurationsForModel(id)).toEqual(Array.from({ length: 13 }, (_, i) => `${i + 3}s`));
    expect(getResolutionsForModel(id)).toEqual(['480P', '720P', '1080P']);
    const ui = resolveVideoToolbarParamOptions(id, { duration: '15s', resolution: '480P', ratio: '21:9' });
    expect(ui.showRatioSection).toBe(mode !== 'i2v');
    expect(ui.showAudio).toBe(false);
});

it('builds HappyHorse official inputs and prevents unsupported material submission', () => {
    const opts = { modelId: 'happyhorse-1.1-t2v-official', prompt: '@图片1 在沙滩奔跑', resolution: '480P', duration: '15s', ratio: '21:9' };
    expect(buildHappyHorseOfficialPayload(opts)).toMatchObject({ model: 'happyhorse-1.1-t2v', parameters: { ratio: '21:9', duration: 15, resolution: '480P' } });
    const i2v = { ...opts, modelId: 'happyhorse-1.1-i2v-official' };
    const r2v = { ...opts, modelId: 'happyhorse-1.1-r2v-official' };
    expect(buildHappyHorseOfficialPayload({ ...i2v, imageUrls: ['first'] })).toMatchObject({ input: { media: [{ type: 'first_frame', url: 'first' }] } });
    expect(buildHappyHorseOfficialPayload({ ...i2v, imageUrls: ['first'] }).parameters).not.toHaveProperty('ratio');
    expect(buildHappyHorseOfficialPayload({ ...r2v, imageUrls: ['a', 'b'] })).toMatchObject({ input: { prompt: '[Image 1] 在沙滩奔跑', media: [{ type: 'reference_image', url: 'a' }, { type: 'reference_image', url: 'b' }] } });
    expect(buildHappyHorseOfficialPayload({ ...r2v, prompt: '图片1 看向 [Image 2]', imageUrls: ['a', 'b'] }).input).toHaveProperty('prompt', '[Image 1] 看向 [Image 2]');
    expect(() => buildHappyHorseOfficialPayload(i2v)).toThrow('1 张');
    expect(() => buildHappyHorseOfficialPayload({ ...i2v, imageUrls: ['a', 'b'] })).toThrow('1 张');
    expect(() => buildHappyHorseOfficialPayload({ ...r2v, imageUrls: Array(10).fill('image') })).toThrow('1～9');
    expect(() => buildHappyHorseOfficialPayload({ ...opts, imageUrls: ['image'] })).toThrow('首帧或参考');
    expect(() => buildHappyHorseOfficialPayload({ ...opts, videoUrls: ['video'] })).toThrow('仅支持文本和图片');
});

it('migrates saved official configuration and shares only provider-specific credentials with new models', async () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    storage.setItem('qiaodoumayi_api_configs', JSON.stringify([
        { id: 'wan-2.6-official', type: 'Video', key: 'ali-fixture', url: 'https://ws.ap-southeast-1.maas.aliyuncs.com/api/v1' },
        { id: 'seedance-1.5-pro', type: 'Video', key: 'ark-fixture', url: 'https://ark.cn-beijing.volces.com' },
        { id: 'custom-retain', isCustom: true, type: 'Video', key: 'custom-fixture', modelName: 'own', url: 'https://custom.invalid' },
    ]));
    const { apiConfigManager } = await import('../api.manager');
    expect(apiConfigManager.getConfigById('wan-3.0-official')).toMatchObject({ key: 'ali-fixture', url: 'https://ws.ap-southeast-1.maas.aliyuncs.com' });
    expect(apiConfigManager.getConfigById('happyhorse-1.1-r2v-official')).toMatchObject({ key: 'ali-fixture', url: 'https://ws.ap-southeast-1.maas.aliyuncs.com' });
    expect(apiConfigManager.getConfigById('seedance-2-5-260628')).toMatchObject({ key: 'ark-fixture', modelName: 'doubao-seedance-2-5-260628' });
    expect(apiConfigManager.getConfigById('custom-retain')).toMatchObject({ key: 'custom-fixture', modelName: 'own', url: 'https://custom.invalid' });
});
