import { expect, it } from 'vitest';
import {
    SEEDANCE_25_FAL_DRAFT_MODEL_ID,
    SEEDANCE_25_FAL_MODEL_ID,
    SEEDANCE_25_FAL_R2V_PATH,
    SEEDANCE_25_FAL_T2V_PATH,
    apiPathForSeedance25Fal,
    collectSeedance25FalMaterials,
    convertSeedance25FalPromptTags,
    isSeedance25FalDraftModel,
    isSeedance25FalModel,
    pickSeedance25FalDraftId,
    normalizeSeedance25FalNodeSettings,
    resolveSeedance25FalAspectRatio,
    resolveSeedance25FalBitrateMode,
    resolveSeedance25FalDuration,
    resolveSeedance25FalMode,
    resolveSeedance25FalResolution,
} from '../seedance25Fal';
import {
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isSeedance25FamilyModel,
    isSeedance25SdolsModel,
    isSeedanceOfficialModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { resolveGenModelChannel } from '../genModelChannel';

it('maps Fal Seedance 2.5 duration / resolution / ratio like canvas Seedance 2.5', () => {
    expect(isSeedance25FalModel(SEEDANCE_25_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance25FalModel(SEEDANCE_25_FAL_DRAFT_MODEL_ID)).toBe(true);
    expect(isSeedance25FalDraftModel(SEEDANCE_25_FAL_DRAFT_MODEL_ID)).toBe(true);
    expect(isSeedance25FalDraftModel(SEEDANCE_25_FAL_MODEL_ID)).toBe(false);
    expect(isSeedance25FalModel('seedance-2.5-sdols')).toBe(false);
    expect(resolveSeedance25FalDuration('自适应')).toBe('auto');
    expect(resolveSeedance25FalDuration('auto')).toBe('auto');
    expect(resolveSeedance25FalDuration('8s')).toBe('8');
    expect(resolveSeedance25FalDuration('3s')).toBe('8');
    expect(resolveSeedance25FalDuration('30s')).toBe('30');
    expect(resolveSeedance25FalResolution('480P')).toBe('480p');
    expect(resolveSeedance25FalResolution('720p')).toBe('720p');
    expect(resolveSeedance25FalResolution('')).toBe('720p');
    expect(resolveSeedance25FalAspectRatio('Auto')).toBe('auto');
    expect(resolveSeedance25FalAspectRatio('9:16')).toBe('9:16');
    expect(resolveSeedance25FalAspectRatio('21:9')).toBe('21:9');
    expect(apiPathForSeedance25Fal('t2v')).toBe(SEEDANCE_25_FAL_T2V_PATH);
    expect(apiPathForSeedance25Fal('r2v')).toBe(SEEDANCE_25_FAL_R2V_PATH);
    expect(resolveSeedance25FalMode({ imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('t2v');
    expect(resolveSeedance25FalMode({ imageCount: 1, videoCount: 0, audioCount: 0 })).toBe('r2v');
});

it('shares Seedance 2.5 UI options and hides 首尾帧', () => {
    expect(isSeedance25FamilyModel(SEEDANCE_25_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance25SdolsModel(SEEDANCE_25_FAL_MODEL_ID)).toBe(false);
    expect(isSeedanceOfficialModel(SEEDANCE_25_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(SEEDANCE_25_FAL_MODEL_ID)).toBe(false);
    expect(getRatiosForModel(SEEDANCE_25_FAL_MODEL_ID)).toEqual(getRatiosForModel('seedance-2.5-sdols'));
    expect(getDurationsForModel(SEEDANCE_25_FAL_MODEL_ID)).toEqual(getDurationsForModel('seedance-2.5-sdols'));
    expect(getResolutionsForModel(SEEDANCE_25_FAL_MODEL_ID)).toEqual(getResolutionsForModel('seedance-2.5-sdols'));
    expect(getResolutionsForModel(SEEDANCE_25_FAL_DRAFT_MODEL_ID)).toEqual(['480p', '1080p']);
    expect(getRatiosForModel(SEEDANCE_25_FAL_DRAFT_MODEL_ID)).toEqual(getRatiosForModel(SEEDANCE_25_FAL_MODEL_ID));
    expect(resolveGenModelChannel({ id: SEEDANCE_25_FAL_DRAFT_MODEL_ID, provider: 'Seedance 2.5 草稿 - Fal' })).toBe('fal');
    expect(resolveGenModelChannel({ id: SEEDANCE_25_FAL_MODEL_ID, provider: 'Seedance 2.5 - Fal' })).toBe('fal');
    const params = resolveVideoToolbarParamOptions(SEEDANCE_25_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '8s',
        resolution: '720p',
        seedanceGenerateAudio: true,
    });
    expect(params.showGenMode).toBe(true);
    expect(params.showAudio).toBe(true);
    expect(params.audioField).toBe('seedanceGenerateAudio');
    expect(params.selectedDuration).toBe('8s');
    expect(params.selectedResolution).toBe('720p');
    expect(params.customDurationSeconds).toEqual({ min: 4, max: 30 });
});

it.each([SEEDANCE_25_FAL_MODEL_ID, SEEDANCE_25_FAL_DRAFT_MODEL_ID, 'seedance-2.5-sdols'])(
    'keeps selectable seconds when %s has a reference video', (modelId) => {
        const params = resolveVideoToolbarParamOptions(modelId, {
            seedance25WorkflowMode: 'reference',
            ratio: '16:9',
            duration: '8s',
            resolution: '720p',
            seedanceMaterials: [{ type: 'video', url: 'https://cdn.invalid/a.mp4' }],
        });
        expect(params.selectedDuration).toBe('8s');
        expect(params.durationOptions).toContain('自适应');
        expect(params.durationOptions).toContain('4s');
        expect(params.durationOptions).toContain('30s');
        expect(params.customDurationSeconds).toEqual({ min: 4, max: 30 });
        expect(params.showRatioSection).toBe(true);
        expect(params.showDurationSection).toBe(true);
        expect(params.durationHint || '').not.toContain('不可自定义');
    },
);

it('normalizes node settings and converts @ tags', () => {
    const settings: Record<string, unknown> = { ratio: 'bad', duration: '99s', resolution: '4k' };
    normalizeSeedance25FalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: 'Auto',
        duration: '8s',
        resolution: '720p',
        seedanceGenerateAudio: true,
        seedanceBitrateMode: 'standard',
    });
    expect(resolveSeedance25FalBitrateMode({ seedanceBitrateMode: 'high' })).toBe('high');
    const draftSettings: Record<string, unknown> = { resolution: '720p' };
    normalizeSeedance25FalNodeSettings(draftSettings, { draft: true });
    expect(draftSettings.resolution).toBe('480p');
    normalizeSeedance25FalNodeSettings(draftSettings, { draft: true });
    draftSettings.resolution = '1080p';
    normalizeSeedance25FalNodeSettings(draftSettings, { draft: true });
    expect(draftSettings.resolution).toBe('1080p');
    expect(pickSeedance25FalDraftId({ video: { url: 'https://cdn.invalid/a.mp4' }, draft_id: 'draft-9', seed: 1 })).toBe('draft-9');
    expect(pickSeedance25FalDraftId({ data: { draft_id: 'nested' } })).toBe('nested');
    expect(
        convertSeedance25FalPromptTags('@1 walks past @2', [
            { type: 'image' },
            { type: 'video' },
        ]),
    ).toBe('@Image1 walks past @Video1');
    expect(convertSeedance25FalPromptTags('图片1', [{ type: 'image' }])).toBe('@Image1');
    expect(
        collectSeedance25FalMaterials([
            { type: 'image', url: 'a.png' },
            { type: 'video', assetUrl: 'b.mp4' },
            { type: 'audio', url: 'c.mp3' },
        ]),
    ).toMatchObject({
        images: ['a.png'],
        videos: ['b.mp4'],
        audios: ['c.mp3'],
        strip: [
            { type: 'image', url: 'a.png' },
            { type: 'video', url: 'b.mp4' },
            { type: 'audio', url: 'c.mp3' },
        ],
    });
});
