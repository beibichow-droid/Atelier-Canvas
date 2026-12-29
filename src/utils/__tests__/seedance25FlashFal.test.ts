import { expect, it } from 'vitest';
import {
    SEEDANCE_25_FLASH_FAL_I2V_PATH,
    SEEDANCE_25_FLASH_FAL_MODEL_ID,
    SEEDANCE_25_FLASH_FAL_R2V_PATH,
    SEEDANCE_25_FLASH_FAL_T2V_PATH,
    apiPathForSeedance25FlashFal,
    assertSeedance25FlashFalInputs,
    collectSeedance25FlashFalMaterials,
    convertSeedance25FlashFalPromptTags,
    isSeedance25FlashFalModel,
    normalizeSeedance25FlashFalNodeSettings,
    resolveSeedance25FlashFalAspectRatio,
    resolveSeedance25FlashFalBitrateMode,
    resolveSeedance25FlashFalDuration,
    resolveSeedance25FlashFalMode,
    resolveSeedance25FlashFalResolution,
} from '../seedance25FlashFal';
import {
    DEFAULT_API_CONFIGS,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isSeedance25ApiWorkflowModel,
    isSeedance25FamilyModel,
    isSeedance25FalModel,
    isSeedance25FlashFalModel as isFlashFalFromConstants,
    isSeedanceOfficialModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { resolveGenModelChannel } from '../genModelChannel';
import { listVideoGenModeOptions } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { lookupModelAssetCapability } from '../modelAssetTransport/modelAssetCapability';

it('maps Fal Seedance 2.5 Flash duration / resolution / ratio from the model docs', () => {
    expect(isSeedance25FlashFalModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance25FlashFalModel('seedance-2.5-fal')).toBe(false);
    expect(isSeedance25FalModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toBe(false);
    expect(resolveSeedance25FlashFalDuration('自适应')).toBe('auto');
    expect(resolveSeedance25FlashFalDuration('auto')).toBe('auto');
    expect(resolveSeedance25FlashFalDuration('8s')).toBe('8');
    expect(resolveSeedance25FlashFalDuration('3s')).toBe('auto');
    expect(resolveSeedance25FlashFalDuration('30s')).toBe('30');
    expect(resolveSeedance25FlashFalDuration('31s')).toBe('auto');
    expect(resolveSeedance25FlashFalResolution('480P')).toBe('480p');
    expect(resolveSeedance25FlashFalResolution('720p')).toBe('720p');
    expect(resolveSeedance25FlashFalResolution('1080p')).toBe('720p');
    expect(resolveSeedance25FlashFalAspectRatio('Auto')).toBe('auto');
    expect(resolveSeedance25FlashFalAspectRatio('9:16')).toBe('9:16');
    expect(resolveSeedance25FlashFalAspectRatio('21:9')).toBe('21:9');
    expect(apiPathForSeedance25FlashFal('t2v')).toBe(SEEDANCE_25_FLASH_FAL_T2V_PATH);
    expect(apiPathForSeedance25FlashFal('i2v')).toBe(SEEDANCE_25_FLASH_FAL_I2V_PATH);
    expect(apiPathForSeedance25FlashFal('r2v')).toBe(SEEDANCE_25_FLASH_FAL_R2V_PATH);
    expect(resolveSeedance25FlashFalMode({ framesMode: false, imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('t2v');
    expect(resolveSeedance25FlashFalMode({ framesMode: true, imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('i2v');
    expect(resolveSeedance25FlashFalMode({ framesMode: false, imageCount: 1, videoCount: 0, audioCount: 0 })).toBe('r2v');
});

it('shares Seedance 2.5 Flash UI options and keeps 首尾帧', () => {
    expect(isFlashFalFromConstants(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance25FamilyModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance25ApiWorkflowModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toBe(true);
    expect(isSeedanceOfficialModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toBe(true);
    expect(getRatiosForModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toEqual(['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
    expect(getDurationsForModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toEqual([
        '自适应', ...Array.from({ length: 27 }, (_, i) => `${i + 4}s`),
    ]);
    expect(getResolutionsForModel(SEEDANCE_25_FLASH_FAL_MODEL_ID)).toEqual(['480p', '720p']);
    expect(DEFAULT_API_CONFIGS.find(c => c.id === SEEDANCE_25_FLASH_FAL_MODEL_ID)?.modelName).toBe('bytedance/seedance-2.5/flash');
    expect(legacyDefaults.find(c => c.id === SEEDANCE_25_FLASH_FAL_MODEL_ID)?.modelName).toBe('bytedance/seedance-2.5/flash');
    expect(lookupModelAssetCapability(SEEDANCE_25_FLASH_FAL_MODEL_ID)?.modelId).toBe(SEEDANCE_25_FLASH_FAL_MODEL_ID);
    expect(resolveGenModelChannel({ id: SEEDANCE_25_FLASH_FAL_MODEL_ID, provider: 'Seedance 2.5 Flash - Fal' })).toBe('fal');
    expect(listVideoGenModeOptions(SEEDANCE_25_FLASH_FAL_MODEL_ID).map((item) => item.value)).toEqual([
        'frames', 'auto', 'reference', 'edit', 'extend',
    ]);
    const params = resolveVideoToolbarParamOptions(SEEDANCE_25_FLASH_FAL_MODEL_ID, {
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

it('does not lock 自适应 when a reference video is present in reference mode', () => {
    const params = resolveVideoToolbarParamOptions(SEEDANCE_25_FLASH_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '8s',
        resolution: '720p',
        seedance25WorkflowMode: 'reference',
        seedanceMaterials: [{ type: 'video', url: 'https://cdn.invalid/a.mp4' }],
    });
    expect(params.selectedDuration).toBe('8s');
});

it('normalizes node settings, caps reference counts and converts @ tags', () => {
    const settings: Record<string, unknown> = { ratio: 'bad', duration: '99s', resolution: '4k' };
    normalizeSeedance25FlashFalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: 'Auto',
        duration: '自适应',
        resolution: '720p',
        seedanceGenerateAudio: true,
        seedanceBitrateMode: 'standard',
    });
    expect(resolveSeedance25FlashFalBitrateMode({ seedanceBitrateMode: 'high' })).toBe('high');
    expect(
        convertSeedance25FlashFalPromptTags('@1 walks past @2', [
            { type: 'image' },
            { type: 'video' },
        ]),
    ).toBe('@Image1 walks past @Video1');
    expect(convertSeedance25FlashFalPromptTags('图片1', [{ type: 'image' }])).toBe('@Image1');
    expect(
        collectSeedance25FlashFalMaterials([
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
    expect(() => assertSeedance25FlashFalInputs({
        mode: 'r2v', task: 'editing', imageCount: 0, videoCount: 0, audioCount: 0,
    })).toThrow(/参考视频/);
    expect(() => assertSeedance25FlashFalInputs({
        mode: 'r2v', imageCount: 11, videoCount: 0, audioCount: 0,
    })).toThrow(/10 张图片/);
});
