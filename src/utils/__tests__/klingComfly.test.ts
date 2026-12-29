import { afterEach, describe, expect, it, vi } from 'vitest';
import { KLING_COMFLY_CONFIGS, getKlingOfficialModel, isKlingComflyModel, isKlingNativeOfficialModel, normalizeKlingOfficialBaseUrl } from '../../config/klingOfficial';
import { DEFAULT_API_CONFIGS, getDefaultDurationForModel, getDurationsForModel, getResolutionsForModel, getRatiosForModel, supportsStartEndFrames } from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import { customMediaPollRequest, validateCustomMediaProtocol } from '../../config/customMediaProtocol';
import { resolveGenModelChannel } from '../../utils/genModelChannel';
import { isThirdPartyGatewayApiConfig } from '../../utils/platformGroupTokens';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { KLING_45_COMFLY_ID, KLING_45_FAL, isKling45Model } from '../../utils/kling45Fal';
import { lookupModelAssetCapability } from '../../utils/modelAssetTransport/modelAssetCapability';
import { prepareGenModelSelection } from '../../components/nodes/genImageVideo/prepareGenModelSelection';
import { listVideoGenModeOptions } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { buildKlingOfficialRequest } from '../../hooks/useGeneration/klingOfficialRequestAdapter';
import { buildKling45ComflyRequest } from '../../hooks/useGeneration/kling45FalRequestAdapter';
import { getVideoModelLogoUrl } from '../../utils/videoModelLogo';
import { studioGenerationHasInput } from '../../app/studioShell/studioGeneration';
import type { StudioGenerationDraft } from '../../app/studioShell/studioGeneration';

const base = 'https://ai.comfly.org';
const make = (modelId: string, o: any = {}) => buildKlingOfficialRequest({ modelId, baseUrl: base, prompt: 'A cat walks', ratio: '16:9', resolution: '1080p', settings: {}, images: [], ...o });

describe('comfly kling 4.0', () => {
    it('registers both models mirroring the official params', () => {
        expect(KLING_COMFLY_CONFIGS.map(c => c.id)).toEqual([KLING_45_COMFLY_ID, 'kling-4.0-comfly', 'kling-4.0-flash-comfly']);
        for (const id of ['kling-4.0-comfly', 'kling-4.0-flash-comfly']) {
            const c = KLING_COMFLY_CONFIGS.find(item => item.id === id)!;
            expect(DEFAULT_API_CONFIGS.filter(d => d.id === c.id)).toEqual([c]);
            const official = getKlingOfficialModel(c.id.replace('-comfly', '-official'))!;
            expect(getResolutionsForModel(c.id)).toEqual(getResolutionsForModel(official.id));
            expect(getDurationsForModel(c.id)).toEqual(getDurationsForModel(official.id));
            expect(getRatiosForModel(c.id)).toEqual(getRatiosForModel(official.id));
            expect(supportsStartEndFrames(c.id)).toBe(supportsStartEndFrames(official.id));
            expect(c.url).toBe(base);
            expect(isKlingComflyModel(c.id)).toBe(true);
            expect(isKlingNativeOfficialModel(c.id)).toBe(false);
            expect(resolveGenModelChannel(c)).not.toBe('official');
        }
    });
    it('keeps the official JSON and only prefixes the path', () => {
        const comfly = make('kling-4.0-comfly', { settings: { duration: '10s' } });
        const official = buildKlingOfficialRequest({ modelId: 'kling-4.0-official', baseUrl: 'https://api-beijing.klingai.com', prompt: 'A cat walks', ratio: '16:9', resolution: '1080p', settings: { duration: '10s' }, images: [] });
        expect(comfly.payload).toEqual(official.payload);
        expect(comfly.endpoint).toBe('https://ai.comfly.org/kling/text-to-video/kling-4.0');
        const img = make('kling-4.0-comfly', { settings: { duration: '10s' }, images: ['https://m.invalid/a.png'] });
        expect(img.endpoint).toBe('https://ai.comfly.org/kling/image-to-video/kling-4.0');
    });
    it('polls through the comfly task path', () => {
        const model = getKlingOfficialModel('kling-4.0-flash-comfly')!;
        expect(customMediaPollRequest(model.customProtocol!, base, 'k', 'task-1').url)
            .toBe('https://ai.comfly.org/kling/tasks?task_ids=task-1');
    });
    it('still rejects what the official flash model rejects', () => {
        expect(() => make('kling-4.0-flash-comfly', { settings: { duration: '30s' } })).toThrow();
        expect(() => make('kling-4.0-flash-comfly', { settings: { veoFramesMode: true, duration: '10s' }, endFrame: 'https://m.invalid/b.png' })).toThrow();
    });
});

describe('comfly kling 4.5 preview', () => {
    it('registers as a third-party platform model with 4.5 preview options and Kling logo', () => {
        const config = DEFAULT_API_CONFIGS.find(c => c.id === KLING_45_COMFLY_ID)!;
        expect(DEFAULT_API_CONFIGS.filter(c => c.id === KLING_45_COMFLY_ID)).toEqual([config]);
        expect(legacyDefaults.find(c => c.id === KLING_45_COMFLY_ID)).toEqual(config);
        expect(config).toMatchObject({ modelName: 'kling-4.5-preview', type: 'Video', url: base, pathPrefix: '/kling', gateway: 'comfly' });
        expect(config.followGlobalBaseUrl).toBeUndefined();
        expect(validateCustomMediaProtocol(config.customProtocol!)).toBeNull();
        expect(isKlingComflyModel(KLING_45_COMFLY_ID)).toBe(true);
        expect(isKlingNativeOfficialModel(KLING_45_COMFLY_ID)).toBe(false);
        expect(isKling45Model(KLING_45_COMFLY_ID)).toBe(true);
        expect(resolveGenModelChannel(config)).toBe('platform');
        expect(isThirdPartyGatewayApiConfig(config, base)).toBe(true);
        expect(resolveNodeApiKey('', 'comfly-global-key', undefined, { modelId: KLING_45_COMFLY_ID, baseUrl: base })).toBe('comfly-global-key');
        expect(getVideoModelLogoUrl(KLING_45_COMFLY_ID, true)).toContain('kling-color');
        expect(getResolutionsForModel(KLING_45_COMFLY_ID)).toEqual(KLING_45_FAL.resolutions);
        expect(getDurationsForModel(KLING_45_COMFLY_ID)).toEqual(KLING_45_FAL.durations);
        expect(getRatiosForModel(KLING_45_COMFLY_ID)).toEqual(KLING_45_FAL.ratios);
        expect(getDefaultDurationForModel(KLING_45_COMFLY_ID)).toBe('10s');
        expect(supportsStartEndFrames(KLING_45_COMFLY_ID)).toBe(true);
        expect(listVideoGenModeOptions(KLING_45_COMFLY_ID).map(o => o.value)).toEqual(['auto', 'frames', 'draft']);
        expect(lookupModelAssetCapability(KLING_45_COMFLY_ID)).toMatchObject({ inputType: 'base64', supportsMultipleImages: true, supportsVideo: false, requiresPublicUrl: false });
        expect(customMediaPollRequest(config.customProtocol!, normalizeKlingOfficialBaseUrl(`${base}/v1/`), 'k', 'task-1').url)
            .toBe(`${base}/kling/tasks?task_ids=task-1`);
    });

    it('preserves adaptive duration and defaults resolution to 1080p on model selection', () => {
        const selected = prepareGenModelSelection('gen-video', { duration: '自适应', resolution: '720p', ratio: '2:3', kling45FalDraftMode: true, kling45FalDraftInput: 'old' }, KLING_45_COMFLY_ID);
        expect(selected).toMatchObject({ duration: '自适应', resolution: '1080p', ratio: '16:9', kling45FalDraftMode: false });
        expect(selected.kling45FalDraftInput).toBeUndefined();
    });

    it('builds official 4.5 preview payloads under /kling and omits duration on adaptive', () => {
        const t2v = buildKling45ComflyRequest({ baseUrl: `${base}/v1/`, prompt: 'Rain', start: '', end: '', duration: '自适应', resolution: '480p', ratio: 'Auto' });
        expect(t2v).toEqual({
            endpoint: `${base}/kling/text-to-video/kling-4.5-preview`,
            useMultipart: false,
            payload: { prompt: 'Rain', settings: { resolution: '480p', aspect_ratio: 'adaptive' }, options: { watermark_info: { enabled: false } } },
        });
        const i2v = buildKling45ComflyRequest({ baseUrl: base, prompt: 'From @image_1 to @image_2', start: 'https://m.invalid/a.png', end: 'https://m.invalid/b.png', duration: '45s', resolution: '1080p', ratio: '9:16' });
        expect(i2v).toEqual({
            endpoint: `${base}/kling/image-to-video/kling-4.5-preview`,
            useMultipart: false,
            payload: {
                contents: [
                    { type: 'prompt', text: 'From @image_1 to @image_2' },
                    { type: 'first_frame', url: 'https://m.invalid/a.png', id: 'image_1' },
                    { type: 'last_frame', url: 'https://m.invalid/b.png', id: 'image_2' },
                ],
                settings: { resolution: '1080p', duration: 45 },
                options: { watermark_info: { enabled: false } },
            },
        });
        const draft = buildKling45ComflyRequest({ baseUrl: base, prompt: '', start: '', end: '', duration: '10s', resolution: '480p', ratio: '16:9', draftId: 'out-123' });
        expect(draft).toEqual({
            endpoint: `${base}/kling/draft-to-video/kling-4.5-preview`,
            useMultipart: false,
            payload: { draft_id: 'out-123', settings: { resolution: '1080p' }, options: { watermark_info: { enabled: false } } },
        });
    });

    it('requires a prompt for T2V/I2V in Studio shell while allowing empty prompt for draft upscale', () => {
        const ref = { nodeId: 'n1', label: 'a', port: 'default' as const };
        const baseDraft = { kind: 'video', model: KLING_45_COMFLY_ID, prompt: '', references: [ref], ratio: '16:9', resolution: '1080p', duration: '10s', count: 1 } as StudioGenerationDraft;
        expect(studioGenerationHasInput({ ...baseDraft, videoMode: 'auto' })).toBe(false);
        expect(studioGenerationHasInput({ ...baseDraft, videoMode: 'draft' })).toBe(true);
    });
});

describe('t8star kling gateway sync', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('routes Kling 4.0 / 4.0 Flash / 4.5 Preview to T8Star and migrates previously pinned configs', async () => {
        const store = new Map<string, string>();
        const storage = {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => { store.set(key, value); },
            removeItem: (key: string) => { store.delete(key); },
        };
        const events = new EventTarget();
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('window', {
            localStorage: storage,
            dispatchEvent: events.dispatchEvent.bind(events),
            addEventListener: events.addEventListener.bind(events),
            removeEventListener: events.removeEventListener.bind(events),
        });
        vi.spyOn(console, 'log').mockImplementation(() => {});

        const { ApiConfigManager } = await import('../../config/api.manager');
        const t8Base = 'https://ai.t8star.org';
        const manager = new ApiConfigManager();
        manager.setGlobalApiKey('comfly-global');
        manager.updateConfig(KLING_45_COMFLY_ID, { key: 'comfly-kling-key' });

        manager.switchEndpoint('t8star');
        expect(manager.getGlobalBaseUrl()).toBe(t8Base);
        for (const id of [KLING_45_COMFLY_ID, 'kling-4.0-comfly', 'kling-4.0-flash-comfly']) {
            expect(manager.getConfigById(id)?.url).toBe(t8Base);
            expect(manager.getResolvedModelBaseUrl(id)).toBe(t8Base);
            expect(manager.getEffectiveApiKey(id)).toBe('');
        }
        manager.setGlobalApiKey('t8-global');
        expect(manager.getEffectiveApiKey(KLING_45_COMFLY_ID)).toBe('t8-global');

        const reloaded = new ApiConfigManager();
        for (const id of [KLING_45_COMFLY_ID, 'kling-4.0-comfly', 'kling-4.0-flash-comfly']) {
            expect(reloaded.getConfigById(id)?.url).toBe(t8Base);
            expect(reloaded.getConfigById(id)?.followGlobalBaseUrl).not.toBe(false);
            expect(reloaded.getResolvedModelBaseUrl(id)).toBe(t8Base);
        }

        // Legacy cached configs pinned to Comfly with followGlobalBaseUrl=false migrate to active T8Star on revision bump.
        store.set('qiaodoumayi_api_configs_revision', '20261225-comfly-models');
        store.set('qiaodoumayi_api_configs', JSON.stringify(
            KLING_COMFLY_CONFIGS.map(c => ({ ...c, url: 'https://ai.comfly.org', followGlobalBaseUrl: false, key: 'stale-comfly-key' })),
        ));
        const migrated = new ApiConfigManager();
        for (const id of [KLING_45_COMFLY_ID, 'kling-4.0-comfly', 'kling-4.0-flash-comfly']) {
            expect(migrated.getConfigById(id)?.url).toBe(t8Base);
            expect(migrated.getConfigById(id)?.followGlobalBaseUrl).toBeUndefined();
            expect(migrated.getConfigById(id)?.key).toBe('');
            expect(migrated.getResolvedModelBaseUrl(id)).toBe(t8Base);
        }

        // Native Kling official models stay pinned to their official domain.
        expect(migrated.getConfigById('kling-4.0-official')?.url).toBe('https://api-beijing.klingai.com');
        expect(migrated.getConfigById('kling-4.0-official')?.followGlobalBaseUrl).toBe(false);

        const t8Kling40 = buildKlingOfficialRequest({
            modelId: 'kling-4.0-comfly',
            baseUrl: `${t8Base}/v1/`,
            prompt: 'A cat walks',
            ratio: '16:9',
            resolution: '1080p',
            settings: { duration: '10s' },
            images: [],
        });
        expect(t8Kling40.endpoint).toBe(`${t8Base}/kling/text-to-video/kling-4.0`);
        const t8Kling45 = buildKling45ComflyRequest({
            baseUrl: `${t8Base}/v1/`,
            prompt: 'Rain',
            start: '',
            end: '',
            duration: '自适应',
            resolution: '480p',
            ratio: 'Auto',
        });
        expect(t8Kling45.endpoint).toBe(`${t8Base}/kling/text-to-video/kling-4.5-preview`);
        const model = getKlingOfficialModel(KLING_45_COMFLY_ID)!;
        expect(customMediaPollRequest(model.customProtocol!, normalizeKlingOfficialBaseUrl(`${t8Base}/v1/`), 'k', 'task-1').url)
            .toBe(`${t8Base}/kling/tasks?task_ids=task-1`);
    });
});
