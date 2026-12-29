import { expect, it } from 'vitest';
import {
    SEEDANCE_20_FAST_FAL_I2V_PATH,
    SEEDANCE_20_FAST_FAL_MODEL_ID,
    SEEDANCE_20_FAST_FAL_R2V_PATH,
    SEEDANCE_20_FAST_FAL_T2V_PATH,
    apiPathForSeedance20FastFal,
    collectSeedance20FastFalMaterials,
    convertSeedance20FastFalPromptTags,
    isSeedance20FastFalModel,
    normalizeSeedance20FastFalNodeSettings,
    resolveSeedance20FastFalAspectRatio,
    resolveSeedance20FastFalBitrateMode,
    resolveSeedance20FastFalDuration,
    resolveSeedance20FastFalMode,
    resolveSeedance20FastFalResolution,
} from '../seedance20FastFal';
import {
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isSeedance20FastFalModel as isFastFalFromConstants,
    isSeedance20FastVideoModel,
    isSeedanceOfficialModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { resolveGenModelChannel } from '../genModelChannel';

it('maps Fal Seedance 2.0 Flash duration / resolution / ratio like canvas Fast', () => {
    expect(isSeedance20FastFalModel(SEEDANCE_20_FAST_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance20FastFalModel('seedance-2.0-fast-sdols')).toBe(false);
    expect(resolveSeedance20FastFalDuration('自适应')).toBe('auto');
    expect(resolveSeedance20FastFalDuration('auto')).toBe('auto');
    expect(resolveSeedance20FastFalDuration('8s')).toBe('8');
    expect(resolveSeedance20FastFalDuration('3s')).toBe('auto');
    expect(resolveSeedance20FastFalDuration('15s')).toBe('15');
    expect(resolveSeedance20FastFalDuration('16s')).toBe('auto');
    expect(resolveSeedance20FastFalResolution('480P')).toBe('480p');
    expect(resolveSeedance20FastFalResolution('720p')).toBe('720p');
    expect(resolveSeedance20FastFalResolution('1080p')).toBe('720p');
    expect(resolveSeedance20FastFalAspectRatio('Auto')).toBe('auto');
    expect(resolveSeedance20FastFalAspectRatio('9:16')).toBe('9:16');
    expect(resolveSeedance20FastFalAspectRatio('21:9')).toBe('21:9');
    expect(apiPathForSeedance20FastFal('t2v')).toBe(SEEDANCE_20_FAST_FAL_T2V_PATH);
    expect(apiPathForSeedance20FastFal('i2v')).toBe(SEEDANCE_20_FAST_FAL_I2V_PATH);
    expect(apiPathForSeedance20FastFal('r2v')).toBe(SEEDANCE_20_FAST_FAL_R2V_PATH);
    expect(resolveSeedance20FastFalMode({ framesMode: false, hasStart: false, imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('t2v');
    expect(resolveSeedance20FastFalMode({ framesMode: true, hasStart: true, imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('i2v');
    expect(resolveSeedance20FastFalMode({ framesMode: false, hasStart: false, imageCount: 1, videoCount: 0, audioCount: 0 })).toBe('r2v');
});

it('shares Seedance 2.0 Flash UI options and keeps 首尾帧', () => {
    expect(isFastFalFromConstants(SEEDANCE_20_FAST_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance20FastVideoModel(SEEDANCE_20_FAST_FAL_MODEL_ID)).toBe(true);
    expect(isSeedanceOfficialModel(SEEDANCE_20_FAST_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(SEEDANCE_20_FAST_FAL_MODEL_ID)).toBe(true);
    expect(getRatiosForModel(SEEDANCE_20_FAST_FAL_MODEL_ID)).toEqual(['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
    expect(getDurationsForModel(SEEDANCE_20_FAST_FAL_MODEL_ID)).toEqual([
        '自适应', '4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s',
    ]);
    expect(getResolutionsForModel(SEEDANCE_20_FAST_FAL_MODEL_ID)).toEqual(getResolutionsForModel('seedance-2.0-fast-sdols'));
    expect(resolveGenModelChannel({ id: SEEDANCE_20_FAST_FAL_MODEL_ID, provider: 'Seedance 2.0 Flash - Fal' })).toBe('fal');
    const params = resolveVideoToolbarParamOptions(SEEDANCE_20_FAST_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        seedanceGenerateAudio: true,
    });
    expect(params.showGenMode).toBe(true);
    expect(params.modeLabels).toEqual({ frames: '首尾帧', reference: '全能参考' });
    expect(params.showAudio).toBe(true);
    expect(params.audioField).toBe('seedanceGenerateAudio');
    expect(params.selectedDuration).toBe('5s');
    expect(params.selectedResolution).toBe('720p');
    expect(params.customDurationSeconds).toBeUndefined();
});

it('does not lock 自适应 when a reference video is present', () => {
    const params = resolveVideoToolbarParamOptions(SEEDANCE_20_FAST_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '8s',
        resolution: '720p',
        seedanceMaterials: [{ type: 'video', url: 'https://cdn.invalid/a.mp4' }],
    });
    expect(params.selectedDuration).toBe('8s');
});

it('normalizes node settings and converts @ tags', () => {
    const settings: Record<string, unknown> = { ratio: 'bad', duration: '99s', resolution: '4k' };
    normalizeSeedance20FastFalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: 'Auto',
        duration: '自适应',
        resolution: '720p',
        seedanceGenerateAudio: true,
        seedanceBitrateMode: 'standard',
    });
    expect(resolveSeedance20FastFalBitrateMode({ seedanceBitrateMode: 'high' })).toBe('high');
    expect(
        convertSeedance20FastFalPromptTags('@1 walks past @2', [
            { type: 'image' },
            { type: 'video' },
        ]),
    ).toBe('@Image1 walks past @Video1');
    expect(convertSeedance20FastFalPromptTags('图片1', [{ type: 'image' }])).toBe('@Image1');
    expect(
        collectSeedance20FastFalMaterials([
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
