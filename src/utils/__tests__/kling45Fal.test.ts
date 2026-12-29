import { describe, expect, it } from 'vitest';
import { DEFAULT_API_CONFIGS, getDefaultDurationForModel, getDurationsForModel, getRatiosForModel, getResolutionsForModel, supportsStartEndFrames } from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import { prepareGenModelSelection } from '../../components/nodes/genImageVideo/prepareGenModelSelection';
import { listVideoGenModeOptions, prepareGenVideoModeChange } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { lookupModelAssetCapability } from '../modelAssetTransport/modelAssetCapability';
import { resolveGenModelChannel } from '../genModelChannel';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { KLING_45_REPLICATE } from '../replicate';
import { resolveNodeApiKey } from '../nodeApiKeyResolver';
import { resolveModelConfigApiKey } from '../savedApiKeys';
import { isThirdPartyGatewayApiConfig } from '../platformGroupTokens';
import { validateCustomMediaProtocol } from '../../config/customMediaProtocol';

const model = 'kling-4.5-preview-fal';

it('exposes only supported Replicate options and isolates the API token', () => {
    const { id, url, customProtocol } = KLING_45_REPLICATE;
    const config = DEFAULT_API_CONFIGS.find(c => c.id === id)!;
    expect(resolveGenModelChannel(config)).toBe('replicate');
    expect(validateCustomMediaProtocol(customProtocol)).toBeNull();
    expect(isThirdPartyGatewayApiConfig(config, 'https://ai.comfly.org')).toBe(false);
    expect(resolveModelConfigApiKey(config, 'gateway-key')).toBe('');
    const keyOptions = { modelId: id, baseUrl: url, platformGroup: 'default' };
    expect(resolveNodeApiKey('', 'gateway-key', undefined, keyOptions)).toBe('');
    expect(resolveNodeApiKey('r8_token', 'gateway-key', undefined, keyOptions)).toBe('r8_token');
    expect(getDefaultDurationForModel(id)).toBe('5s');
    expect(getDurationsForModel(id)).toEqual(Array.from({ length: 43 }, (_, i) => `${i + 3}s`));
    expect(getResolutionsForModel(id)).toEqual(['480p', '1080p']);
    expect(getRatiosForModel(id)).toEqual(['16:9', '9:16', '1:1', '21:9']);
    expect(listVideoGenModeOptions(id).map(o => o.value)).toEqual(['auto', 'frames']);
    const settings = prepareGenModelSelection('gen-video', { model, ratio: '3:4', resolution: '720p', duration: '自适应', kling45FalDraftMode: true }, id);
    expect(settings).toMatchObject({ ratio: '16:9', resolution: '1080p', duration: '5s', kling45FalDraftMode: false });
    expect(resolveVideoToolbarParamOptions(id, {}, { hasReferenceImage: true })).toMatchObject({
        showRatioSection: false, showResolutionSection: true, showDurationSection: true, selectedDuration: '5s',
    });
});

it.each([
    ['runware:klingai-video-4-5-preview', 'runware'],
    ['rh:2131966805225873409', 'runninghub'],
])('registers %s with the 4.5 canvas controls and clears a previous manual ID', (id, channel) => {
    const config = DEFAULT_API_CONFIGS.find(c => c.id === id)!;
    expect(resolveGenModelChannel(config)).toBe(channel);
    expect(supportsStartEndFrames(id)).toBe(true);
    expect(getDefaultDurationForModel(id)).toBe('10s');
    expect(getDurationsForModel(id)).toEqual(getDurationsForModel(model));
    expect(getResolutionsForModel(id)).toEqual(getResolutionsForModel(model));
    expect(getRatiosForModel(id)).toEqual(getRatiosForModel(model));
    expect(lookupModelAssetCapability(id)).toMatchObject({ supportsMultipleImages: true, supportsVideo: false });
    const settings = prepareGenModelSelection('gen-video', { model, kling45FalDraftInput: 'old', duration: '3s', resolution: '480p' }, id);
    expect(settings).toMatchObject({ duration: '3s', resolution: '480p', kling45FalDraftMode: false });
    expect(settings.kling45FalDraftInput).toBeUndefined();
    expect(listVideoGenModeOptions(id).map(mode => mode.value)).toEqual(['auto', 'frames', 'draft']);
    const draft = prepareGenVideoModeChange(id, settings, 'draft').settings;
    expect(resolveVideoToolbarParamOptions(id, draft)).toMatchObject({
        selectedResolution: '1080p', showRatioSection: false, showDurationSection: false, showResolutionSection: false,
    });
});

describe('Kling 4.5 Preview - Fal', () => {
    it('registers the video model in both catalogs with the same Fal channel', () => {
        const config = DEFAULT_API_CONFIGS.find(c => c.id === model);
        expect(config).toMatchObject({ type: 'Video', modelName: 'kling/v4.5-preview', key: '' });
        expect(legacyDefaults.find(c => c.id === model)).toEqual(config);
        expect(resolveGenModelChannel(config!)).toBe('fal');
        expect(supportsStartEndFrames(model)).toBe(true);
        expect(lookupModelAssetCapability('kling/v4.5-preview/image-to-video')).toMatchObject({
            modelId: model, supportsMultipleImages: true, supportsVideo: false,
        });
        expect(getDefaultDurationForModel(model)).toBe('10s');
        expect(getDurationsForModel(model)).toEqual(Array.from({ length: 43 }, (_, i) => `${i + 3}s`));
        expect(getResolutionsForModel(model)).toEqual(['480p', '1080p']);
        expect(getRatiosForModel(model)).toEqual(['Auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9']);
    });

    it('resets unsupported choices and keeps all three workflows distinct', () => {
        const settings = prepareGenModelSelection('gen-video', { duration: '60s', resolution: '720p', ratio: '2:3' }, model);
        expect(settings).toMatchObject({ duration: '10s', resolution: '1080p', ratio: '16:9' });
        expect(listVideoGenModeOptions(model).map(o => o.value)).toEqual(['auto', 'frames', 'draft']);
        const regular = resolveVideoToolbarParamOptions(model, {});
        expect(regular).toMatchObject({ showRatioSection: true, selectedResolution: '1080p', selectedDuration: '10s', showAudio: false });
        const frames = prepareGenVideoModeChange(model, { duration: '45s', resolution: '480p' }, 'frames').settings;
        expect(resolveVideoToolbarParamOptions(model, frames)).toMatchObject({
            framesMode: true, showRatioSection: false, selectedDuration: '45s', selectedResolution: '480p',
        });
        const draft = prepareGenVideoModeChange(model, frames, 'draft').settings;
        expect(resolveVideoToolbarParamOptions(model, draft)).toMatchObject({
            customMode: 'draft', framesMode: false, showDurationSection: false, showRatioSection: false, selectedResolution: '1080p',
        });
        const back = prepareGenVideoModeChange(model, draft, 'auto').settings;
        expect(resolveVideoToolbarParamOptions(model, back)).toMatchObject({ customMode: 'auto', selectedResolution: '480p', selectedDuration: '45s' });
    });
});
