import { expect, it } from 'vitest';
import {
    SEEDANCE_20_FAL_MODEL_ID,
    SEEDANCE_20_FAL_R2V_PATH,
    apiPathForSeedance20Fal,
    collectSeedance20FalMaterials,
    convertSeedance20FalPromptTags,
    isSeedance20FalModel,
    normalizeSeedance20FalNodeSettings,
    resolveSeedance20FalAspectRatio,
    resolveSeedance20FalBitrateMode,
    resolveSeedance20FalDuration,
    resolveSeedance20FalMode,
    resolveSeedance20FalResolution,
} from '../seedance20Fal';
import {
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isSeedance20FalModel as isSeedance20FalFromConfig,
    isSeedance25FamilyModel,
    isSeedanceOfficialModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { resolveGenModelChannel } from '../genModelChannel';

it('maps Fal Seedance 2.0 duration / resolution / ratio like canvas Seedance 2.0', () => {
    expect(isSeedance20FalModel(SEEDANCE_20_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance20FalModel('seedance-2.0-sdols')).toBe(false);
    expect(isSeedance20FalFromConfig(SEEDANCE_20_FAL_MODEL_ID)).toBe(true);
    expect(resolveSeedance20FalDuration('自适应')).toBe('auto');
    expect(resolveSeedance20FalDuration('auto')).toBe('auto');
    expect(resolveSeedance20FalDuration('8s')).toBe('8');
    expect(resolveSeedance20FalDuration('3s')).toBe('5');
    expect(resolveSeedance20FalDuration('15s')).toBe('15');
    expect(resolveSeedance20FalDuration('30s')).toBe('5');
    expect(resolveSeedance20FalResolution('480P')).toBe('480p');
    expect(resolveSeedance20FalResolution('4K')).toBe('4k');
    expect(resolveSeedance20FalResolution('')).toBe('720p');
    expect(resolveSeedance20FalAspectRatio('Auto')).toBe('auto');
    expect(resolveSeedance20FalAspectRatio('9:16')).toBe('9:16');
    expect(resolveSeedance20FalAspectRatio('21:9')).toBe('21:9');
    expect(apiPathForSeedance20Fal()).toBe(SEEDANCE_20_FAL_R2V_PATH);
    expect(resolveSeedance20FalMode({ imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('t2v');
    expect(resolveSeedance20FalMode({ imageCount: 1, videoCount: 0, audioCount: 0 })).toBe('r2v');
});

it('shares Seedance 2.0 UI options and hides 首尾帧', () => {
    expect(isSeedance25FamilyModel(SEEDANCE_20_FAL_MODEL_ID)).toBe(false);
    expect(isSeedanceOfficialModel(SEEDANCE_20_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(SEEDANCE_20_FAL_MODEL_ID)).toBe(false);
    expect(getRatiosForModel(SEEDANCE_20_FAL_MODEL_ID)).toEqual(['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
    expect(getDurationsForModel(SEEDANCE_20_FAL_MODEL_ID)).toEqual([
        '自适应',
        '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s',
    ]);
    expect(getResolutionsForModel(SEEDANCE_20_FAL_MODEL_ID)).toEqual(getResolutionsForModel('seedance-2.0-sdols'));
    expect(resolveGenModelChannel({ id: SEEDANCE_20_FAL_MODEL_ID, provider: 'Seedance 2.0 - Fal' })).toBe('fal');
    const params = resolveVideoToolbarParamOptions(SEEDANCE_20_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        seedanceGenerateAudio: true,
    });
    expect(params.showGenMode).toBe(false);
    expect(params.showAudio).toBe(true);
    expect(params.audioField).toBe('seedanceGenerateAudio');
    expect(params.selectedDuration).toBe('5s');
    expect(params.selectedResolution).toBe('720p');
    expect(params.customDurationSeconds).toEqual({ min: 4, max: 15 });
});

it('does not lock 自适应 when a reference video is present', () => {
    const params = resolveVideoToolbarParamOptions(SEEDANCE_20_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '8s',
        resolution: '720p',
        seedanceMaterials: [{ type: 'video', url: 'https://cdn.invalid/a.mp4' }],
    });
    expect(params.selectedDuration).toBe('8s');
});

it('normalizes node settings and converts @ tags', () => {
    const settings: Record<string, unknown> = { ratio: 'bad', duration: '99s', resolution: '2k' };
    normalizeSeedance20FalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: 'Auto',
        duration: '5s',
        resolution: '720p',
        seedanceGenerateAudio: true,
        seedanceBitrateMode: 'standard',
    });
    expect(resolveSeedance20FalBitrateMode({ seedanceBitrateMode: 'high' })).toBe('high');
    expect(
        convertSeedance20FalPromptTags('@1 walks past @2', [
            { type: 'image' },
            { type: 'video' },
        ]),
    ).toBe('@Image1 walks past @Video1');
    expect(convertSeedance20FalPromptTags('图片1', [{ type: 'image' }])).toBe('@Image1');
    expect(
        collectSeedance20FalMaterials([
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
