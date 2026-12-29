import { expect, it, vi } from 'vitest';
import { createNode } from '../nodeFactory';
import { getStoryboardShotMaxRefImages } from '../storyboardShotMedia';
import { saveModelSettings } from '../modelSettingsMemory';
import { genModelSettingsPatch } from '../../components/nodes/genImageVideo/genModelSettingsPatch';
import { getModelProviderDisplayLabel, DEFAULT_API_CONFIGS, METASO_SEEDANCE_MODELS, getDurationsForModel, getResolutionsForModel, isSeedanceModel, supportsStartEndFrames } from '../../config/api.constants';
import { filterModelsBySelectedGenChannel, GEN_MODEL_CHANNEL_TABS, parseSelectedGenModelChannel, resolveGenModelChannel, stripChannelFromModelLabel } from '../genModelChannel';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { listVideoGenModeOptions } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { prepareGenModelSelection } from '../../components/nodes/genImageVideo/prepareGenModelSelection';
import { planMiniMaxH3MetasoRequest } from '../../hooks/useGeneration/minimaxH3MetasoRequestAdapter';

it('puts all Metaso models exclusively in their own persistent channel', () => {
    const models = filterModelsBySelectedGenChannel(DEFAULT_API_CONFIGS, 'metaso');
    expect(models.map(model => model.id)).toEqual(['minimax-h3-image-metaso', 'minimax-h3-metaso', 'happywan-metaso', ...METASO_SEEDANCE_MODELS.map(model => model.id)]);
    expect(GEN_MODEL_CHANNEL_TABS[1]).toEqual({ id: 'metaso', label: '秘塔' });
    expect(parseSelectedGenModelChannel('metaso')).toBe('metaso');
    for (const model of models) {
        expect(resolveGenModelChannel(model.id)).toBe('metaso');
        expect(filterModelsBySelectedGenChannel([model], 'platform')).toEqual([]);
    }
});

it('offers Metaso HappyWan separately from the platform model with fixed seconds, audio and frame ratios', () => {
    const id = 'happywan-metaso';
    const config = DEFAULT_API_CONFIGS.find(model => model.id === id)!;
    expect(config).toMatchObject({ provider: 'HappyWan · 秘塔', type: 'Video', modelName: 'happywan', url: 'https://metaso.cn/api/minimax' });
    expect(resolveGenModelChannel('happywan')).toBe('platform');
    expect(stripChannelFromModelLabel(getModelProviderDisplayLabel(config.provider), 'metaso')).toBe('HappyWan');
    const settings = prepareGenModelSelection('gen-video', {
        resolution: '2K', duration: '自适应', ratio: '21:9', metasoRegenerationMode: 'task', metasoMixedReferences: true,
    }, id);
    expect(settings).toMatchObject({ resolution: '720p', duration: '5s', ratio: '21:9', metasoMixedReferences: false });
    expect(settings.metasoRegenerationMode).toBeUndefined();
    expect(listVideoGenModeOptions(id).map(option => option.label)).toEqual(['首尾帧', '全能参考']);
    const params = resolveVideoToolbarParamOptions(id, { ...settings, veoFramesMode: true });
    expect(params).toMatchObject({ showRatioSection: true, showAudio: true, audioEnabled: true, framesMode: true });
    expect(params.durationOptions).toEqual(Array.from({ length: 44 }, (_, i) => `${i + 2}s`));
    expect(params.resolutionOptions).toEqual(['480p', '720p', '1080p']);
    expect(getStoryboardShotMaxRefImages(id)).toBe(50);
    expect(config.durations).toEqual(params.durationOptions);
    expect(config.resolutions).toEqual(params.resolutionOptions);
    expect(resolveVideoToolbarParamOptions(id, { [params.audioField!]: false }).audioEnabled).toBe(false);
});

it('restores HappyWan choices on new nodes and when switching back to the model', () => {
    const id = 'happywan-metaso';
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
    });
    try {
        const initial = createNode('a', 'gen-video', 0, 0, undefined, { model: id }, []);
        expect(initial.settings).toMatchObject({ duration: '5s', ratio: 'Auto', resolution: '720p', wanAudio: true });
        expect(genModelSettingsPatch(initial, id)).toBeNull();
        const toggles = { wanAudio: false, wanWatermark: true, metasoGenerateTailFrame: true };
        saveModelSettings(id, { videoDuration: 45, videoResolution: '1080p', ...toggles });
        const saved = { duration: '45s', resolution: '1080p', ...toggles };
        expect(createNode('b', 'gen-video', 0, 0, undefined, { model: id }, []).settings).toMatchObject(saved);
        expect(prepareGenModelSelection('gen-video', { model: 'happywan' }, id)).toMatchObject(saved);
    } finally {
        vi.unstubAllGlobals();
    }
});

it.each(METASO_SEEDANCE_MODELS)('matches controls and transport for $modelName', model => {
    expect(isSeedanceModel(model.id)).toBe(false); // Must not enter the generic Ark adapter.
    expect(supportsStartEndFrames(model.id)).toBe(true);
    const label = model.provider.replace(' · 秘塔', '');
    expect(getModelProviderDisplayLabel(model.provider)).not.toMatch(/ 官$/);
    expect(stripChannelFromModelLabel(getModelProviderDisplayLabel(model.provider), 'metaso')).toBe(label);
    expect(stripChannelFromModelLabel(`${model.provider} 官`, 'metaso')).toBe(label);
    const settings = prepareGenModelSelection('gen-video', { resolution: '2K', duration: '60s', ratio: '9:16', metasoRegenerationMode: 'task', metasoMixedReferences: true }, model.id);
    expect(settings).toMatchObject({ resolution: '720p', duration: '5s', ratio: '9:16', metasoMixedReferences: false });
    expect(settings.metasoRegenerationMode).toBeUndefined();
    const params = resolveVideoToolbarParamOptions(model.id, settings);
    expect(params.resolutionOptions).toEqual(model.resolutions);
    expect(params.durationOptions).toEqual(getDurationsForModel(model.id));
    expect(params.durationOptions.at(-1)).toBe(`${model.maxDuration}s`);
    expect(params.showAudio).toBe(false);
    expect(listVideoGenModeOptions(model.id).map(option => option.value)).toEqual(['frames', 'reference']);
    for (const resolution of getResolutionsForModel(model.id)) {
        expect(planMiniMaxH3MetasoRequest({ currentModel: model.id, baseUrl: 'https://metaso.cn/api/minimax/', durationNum: 40, resolution, ratio: 'Auto', framesMode: true })).toMatchObject({
            model: model.modelName, endpoint: 'https://metaso.cn/api/minimax/v2/video_generation', resolution, duration: model.maxDuration, ratio: 'adaptive',
        });
    }
});
