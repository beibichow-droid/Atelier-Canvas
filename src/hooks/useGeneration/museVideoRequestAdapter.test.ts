import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getDurationsForModel, getResolutionsForModel, supportsStartEndFrames } from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { normalizeGenVideoModelSelection } from '../../components/nodes/genImageVideo/normalizeGenVideoModelSelection';
import { ApiConfigManager } from '../../config/api.manager';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { museVideoPollUrl, planMuseVideoRequest } from './museVideoRequestAdapter';
import { soonVideoRequestHeaders } from '../../utils/soonVideoApi';
import { getStoryboardShotMaxRefImages } from '../../utils/storyboardShotMedia';
import { resolveModelBrandLogoUrl } from '../../utils/resolveModelBrandLogo';
import { extractResultUrls, isTerminalSuccessStatus, parseStatus } from './helpers';

afterEach(() => vi.unstubAllGlobals());

it('uses VIP numeric durations, separate frames, references and optional controls', () => {
    installStorage();
    const params = { apiKey: 'sk-soon_fixture', prompt: 'test', settings: { platformGroup: 'vip',
        museVideoCameraMovement: 'pan', museVideoNegativePrompt: 'blur', museVideoStyle: 'film', museVideoSeed: '-23' } };
    for (const duration of ['1s', '10s', '60s']) {
        const plan = planMuseVideoRequest({ ...params, duration, ratio: '4:3',
            images: ['https://example.com/ref.png'], firstImage: 'https://example.com/first.png', lastImage: 'https://example.com/last.png' });
        expect(plan.headers['x-studio-channel-group']).toBe('vip');
        expect(plan.payload).toEqual({ model: 'muse-video', prompt: 'test', duration: parseInt(duration), aspect_ratio: '4:3',
            camera_movement: 'pan', negative_prompt: 'blur', style: 'film', seed: '-23',
            reference_image_urls: ['https://example.com/ref.png'], first_image_url: 'https://example.com/first.png', last_image_url: 'https://example.com/last.png' });
    }
    for (const duration of ['0s', '61s', '1.5s', 'bad']) expect(() => planMuseVideoRequest({ ...params, duration })).toThrow('整数秒');
    expect(() => planMuseVideoRequest({ ...params, images: ['data:image/png;base64,AA'] })).toThrow('HTTPS');
    expect(() => planMuseVideoRequest({ ...params, images: Array(5).fill('https://example.com/ref.png') })).toThrow('4 张');
    expect(() => planMuseVideoRequest({ ...params, lastImage: 'https://example.com/last.png' })).toThrow('首帧');
    expect(() => planMuseVideoRequest({ ...params, settings: { ...params.settings, museVideoSeed: '1.2' } })).toThrow('种子');
});

it('validates extension total duration and switches controls by group', () => {
    installStorage();
    const params = { apiKey: 'sk-soon_fixture', prompt: 'extend', settings: { platformGroup: 'vip' }, videos: ['https://example.com/video.mp4'] };
    expect(planMuseVideoRequest({ ...params, duration: '20s', sourceDuration: 19 }).payload).toMatchObject({ duration: 20, reference_videos: params.videos });
    for (const duration of ['10s', '19s']) expect(() => planMuseVideoRequest({ ...params, duration, sourceDuration: 19 })).toThrow('总时长');
    expect(() => planMuseVideoRequest({ ...params, duration: '30s', videos: [...params.videos, ...params.videos] })).toThrow('1 条');
    expect(resolveVideoToolbarParamOptions('muse-video', { platformGroup: 'vip', duration: '60s', museVideoMode: 'frames' }))
        .toMatchObject({ selectedDuration: '60s', customDurationSeconds: { min: 1, max: 60 }, framesMode: true, showGenMode: true });
    expect(resolveVideoToolbarParamOptions('muse-video', { platformGroup: 'default', duration: '60s', museVideoMode: 'frames' }))
        .toMatchObject({ selectedDuration: '10s', framesMode: false, showGenMode: false });
    const settings = { platformGroup: 'vip', duration: '60s', ratio: '21:9' };
    normalizeGenVideoModelSelection(settings, 'muse-video');
    expect(settings.duration).toBe('60s');
    expect(settings.ratio).toBe('21:9');
});

function installStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        removeItem: (key: string) => { data.delete(key); },
    });
    return data;
}

it('registers Muse Video with the Soon API controls', () => {
    expect(DEFAULT_API_CONFIGS.find(config => config.id === 'muse-video')).toMatchObject({
        provider: 'Muse Video', modelName: 'muse-video', type: 'Video', url: 'https://api.soonstudio.ai',
    });
    expect(getRatiosForModel('muse-video')).toEqual(['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3']);
    expect(getDurationsForModel('muse-video')).toEqual(['10s']);
    expect(getResolutionsForModel('muse-video')).toEqual(['720p']);
    expect(supportsStartEndFrames('muse-video')).toBe(true);
    expect(getStoryboardShotMaxRefImages('muse-video')).toBe(9);
    expect(resolveVideoToolbarParamOptions('muse-video', {})).toMatchObject({
        resolutionOptions: ['720p'], selectedResolution: '720p', selectedDuration: '10s',
    });
    for (const isDark of [true, false]) expect(resolveModelBrandLogoUrl('muse-video', 'video', isDark, {
        config: DEFAULT_API_CONFIGS.find(config => config.id === 'muse-video'), isHidden: false,
    })).toContain('meta.svg');
});

it('clears unsupported settings when switching to Muse Video', () => {
    const settings = { ratio: '21:9', duration: '30s', resolution: '4K' };
    normalizeGenVideoModelSelection(settings, 'muse-video');
    expect(settings).toEqual({ ratio: '16:9', duration: '10s', resolution: '720p' });
});

it('waits for completed status and reads the dedicated API result url', () => {
    for (const status of ['queued', 'in_progress']) {
        expect(isTerminalSuccessStatus(parseStatus({ id: 'muse-task', status, progress: 100 }))).toBe(false);
    }
    const completed = { id: 'muse-task', status: 'completed', progress: 100, url: 'https://media.example/video.mp4' };
    expect(isTerminalSuccessStatus(parseStatus(completed))).toBe(true);
    expect(extractResultUrls(completed, true, false, { quiet: true })).toEqual([completed.url]);
});

it('submits the documented text-only body and every supported ratio and duration', () => {
    installStorage();
    const params = { apiKey: 'sk-soon_fixture', prompt: '  海边日出  ' };
    const plan = planMuseVideoRequest(params);
    expect(plan.endpoint).toBe('https://api.soonstudio.ai/v1/videos');
    expect(plan.headers).toEqual({ Authorization: 'Bearer sk-soon_fixture',
        'x-studio-channel-group': 'default', 'x-studio-request-model': 'muse-video' });
    expect(plan.payload).toEqual({ model: 'muse-video', prompt: '海边日出', seconds: '10', aspect_ratio: '16:9' });
    for (const duration of ['5s', '8s', '10s']) {
        expect(planMuseVideoRequest({ ...params, ratio: '9:16', duration }).payload).toEqual({
            model: 'muse-video', prompt: '海边日出', seconds: '10', aspect_ratio: '9:16',
        });
    }
    expect(planMuseVideoRequest({ ...params, ratio: '1:1', duration: '30s' }).payload).toMatchObject({ seconds: '10', aspect_ratio: '1:1' });
});

it('preserves reference image order and rejects excess or unhosted images', () => {
    installStorage();
    const params = { apiKey: 'sk-soon_fixture', prompt: '图1走向图2', images: Array.from({ length: 9 }, (_, index) => `https://media.example/${index}.png`) };
    expect(planMuseVideoRequest(params).payload.reference_images).toEqual(params.images);
    expect(() => planMuseVideoRequest({ ...params, images: [...params.images, 'https://media.example/nine.png'] })).toThrow('最多支持 9 张');
    expect(planMuseVideoRequest({ ...params, images: ['data:image/png;base64,AA'] }).payload.reference_images)
        .toEqual(['data:image/png;base64,AA']);
    for (const image of ['blob:local', 'data:text/plain;base64,AA', 'http://media.example/one.png']) {
        expect(() => planMuseVideoRequest({ ...params, images: [image] })).toThrow('HTTPS');
    }
});

it('keeps Soon credentials and API line after switching the global platform', () => {
    installStorage({ qiaodoumayi_endpoint_connections_v1: JSON.stringify({
        soonstudio: { baseUrl: 'https://api-hk.soonstudio.ai/v1', globalApiKey: 'sk-soon_fixture', modelKeys: {} },
        comfly: { baseUrl: 'https://ai.comfly.org', globalApiKey: 'sk-comfly_fixture', modelKeys: {} },
        t8star: { baseUrl: 'https://ai.t8star.org', globalApiKey: 'sk-t8_fixture', modelKeys: {} },
    }) });
    const manager = new ApiConfigManager();
    for (const platform of ['comfly', 't8star']) {
        manager.switchEndpoint(platform);
        expect(manager.getEffectiveModelBaseUrl('muse-video')).toBe('https://api.soonstudio.ai');
        const apiKey = resolveNodeApiKey('', manager.getGlobalApiKey(), undefined,
            { modelId: 'muse-video', baseUrl: manager.getEffectiveModelBaseUrl('muse-video') });
        expect(apiKey).toBe('sk-soon_fixture');
        const plan = planMuseVideoRequest({ apiKey: manager.getGlobalApiKey(), prompt: 'test' });
        expect(plan.apiKey).toBe('sk-soon_fixture');
        expect(plan.endpoint).toBe('https://api-hk.soonstudio.ai/v1/videos');
        expect(museVideoPollUrl('task/id', plan.endpoint)).toBe('https://api-hk.soonstudio.ai/v1/videos/task%2Fid');
        expect(museVideoPollUrl('task/id')).toBe('https://api-hk.soonstudio.ai/v1/videos/task%2Fid');
    }
});

it('does not send a known Comfly key when Soon is missing', () => {
    installStorage({ qiaodoumayi_endpoint_connections_v1: JSON.stringify({
        comfly: { baseUrl: 'https://ai.comfly.org', globalApiKey: 'sk-comfly_fixture', modelKeys: {} },
    }) });
    expect(() => planMuseVideoRequest({ apiKey: 'sk-comfly_fixture', prompt: 'test' })).toThrow('Soon 端点配置 API Key');
});

it.each([{ knownKeys: [] }, { knownKeys: ['sk-comfly_group'] }])('routes another platform group token away from Soon despite stale knownKeys $knownKeys', ({ knownKeys }) => {
    const platform = (group: string, key: string) => ({ systemToken: '', userId: '',
        groupTokens: [{ group, key, name: group, updatedAt: 1 }], savedKeys: [], deletedGroupKeyIds: [] });
    installStorage({
        qiaodoumayi_platform_group_tokens: JSON.stringify([{ group: 'default', key: 'sk-comfly_group', name: 'default', updatedAt: 1 }]),
        qiaodoumayi_endpoint_connections_v1: JSON.stringify({
            comfly: { baseUrl: 'https://ai.comfly.org', globalApiKey: 'sk-comfly_global', modelKeys: {}, platform: platform('default', 'sk-comfly_group') },
            soonstudio: { baseUrl: 'https://api.soonstudio.ai', globalApiKey: 'sk-soon_global', modelKeys: {}, knownKeys, platform: platform('ssvip', 'sk-soon_group') },
        }),
    });
    const apiKey = resolveNodeApiKey('', 'sk-comfly_global', undefined, {
        modelId: 'muse-video', modelName: 'muse-video', baseUrl: 'https://api.soonstudio.ai', platformGroup: 'default',
    });
    expect(apiKey).toBe('sk-soon_global');
    expect(planMuseVideoRequest({ apiKey: 'sk-comfly_group', prompt: 'test' }).apiKey).toBe('sk-soon_global');
    expect(planMuseVideoRequest({ apiKey: 'sk-soon_group', prompt: 'test' }).apiKey).toBe('sk-soon_group');
});

it('keeps the saved Soon key group when another platform is active', () => {
    installStorage({ qiaodoumayi_endpoint_connections_v1: JSON.stringify({
        soonstudio: { baseUrl: 'https://api-us.soonstudio.ai', globalApiKey: 'sk-soon_fixture', modelKeys: {}, platform: {
            systemToken: '', userId: '', groupTokens: [{ group: 'ssvip', key: 'sk-soon_group', name: 'VIP', updatedAt: 1 }],
            savedKeys: [], deletedGroupKeyIds: [],
        } },
    }) });
    expect(soonVideoRequestHeaders('muse-video', 'Bearer sk-soon_group')).toEqual({
        'x-studio-channel-group': 'ssvip', 'x-studio-request-model': 'muse-video',
    });
    expect(planMuseVideoRequest({ apiKey: 'sk-soon_group', prompt: 'test' }).endpoint).toBe('https://api-us.soonstudio.ai/v1/videos');
});
