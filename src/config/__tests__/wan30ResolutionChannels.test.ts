import { afterEach, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS, getResolutionsForModel } from '../api.constants';
import { normalizeGenVideoModelSelection } from '../../components/nodes/genImageVideo/normalizeGenVideoModelSelection';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import { buildWan30ApiPayload } from '../../utils/wan30Api';
import { syncCustomModelTemplates } from '../customModelTemplates';
import { createCustomMediaProtocol } from '../customMediaProtocol';

afterEach(() => syncCustomModelTemplates([]));

it.each(['wan3.0-video', 'wan3.0-video-prime'])('repairs legacy speed options for custom %s', (modelName) => {
    const resolutions = ['480P', '480P（极速版）', '720P', '720P（极速版）', '1080P', '1080P（极速版）'];
    for (const canvasUiTemplateId of ['', 'wan-3.0']) {
        const config = { id: 'custom-wan', isCustom: true, type: 'Video' as const, modelName, provider: '自定义视频模型',
            key: '', url: 'https://workspace.cn-beijing.maas.aliyuncs.com', canvasUiTemplateId,
            customProtocol: createCustomMediaProtocol(), resolutions };
        syncCustomModelTemplates([config]);
        expect(getResolutionsForModel(config.id)).toEqual(['480P', '720P', '1080P']);
        expect(resolveVideoToolbarParamOptions(config.id, { resolution: '1080P' }))
            .toMatchObject({ resolutionOptions: ['480P', '720P', '1080P'], selectedResolution: '1080P' });
        expect(config.resolutions).toEqual(resolutions);
    }
});

it.each(['wan-3.0', 'wan-3.0-prime', 'wan-3.0-fal'])('keeps standard resolutions for %s', (modelId) => {
    const resolutions = ['480P', '720P', '1080P'];
    expect(getResolutionsForModel(modelId)).toEqual(resolutions);
    const config = DEFAULT_API_CONFIGS.find((model) => model.id === modelId);
    if (modelId !== 'wan-3.0-prime') expect(config?.resolutions).toEqual(resolutions);
    const settings = { resolution: '720P（极速版）' };
    normalizeGenVideoModelSelection(settings, modelId);
    expect(resolutions).toContain(settings.resolution);
    expect(resolveVideoToolbarParamOptions(modelId, settings))
        .toMatchObject({ resolutionOptions: resolutions, selectedResolution: settings.resolution });
});

it.each(['480P', '720P', '1080P'])('strips legacy speed suffixes from API %s requests', (resolution) => {
    for (const resolutionUi of [`${resolution}（极速版）`, `${resolution.toLowerCase()}-prime`]) {
        for (const prime of [false, true]) {
            expect(buildWan30ApiPayload({
                modelId: 'wan-3.0', prime, framesMode: false, prompt: '海浪',
                durationUi: '5s', resolutionUi, ratioUi: '16:9',
            })).toMatchObject({ model: prime ? 'wan3.0-video-prime' : 'wan3.0-video', resolution });
        }
    }
});
