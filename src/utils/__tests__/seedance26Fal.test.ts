import { expect, it } from 'vitest';
import {
    SEEDANCE_26_FAL_I2V_PATH,
    SEEDANCE_26_FAL_MODEL_ID,
    SEEDANCE_26_FAL_R2V_PATH,
    SEEDANCE_26_FAL_T2V_PATH,
    apiPathForSeedance26Fal,
    assertSeedance26FalInputs,
    assertSeedance26FalReferenceAudioLimits,
    assertSeedance26FalReferenceVideoLimits,
    collectSeedance26FalMaterials,
    convertSeedance26FalPromptTags,
    isSeedance26FalModel,
    normalizeSeedance26FalNodeSettings,
    resolveSeedance26FalAspectRatio,
    resolveSeedance26FalBitrateMode,
    resolveSeedance26FalCodec,
    resolveSeedance26FalDuration,
    resolveSeedance26FalMode,
    resolveSeedance26FalOutputFormat,
    resolveSeedance26FalResolution,
} from '../seedance26Fal';
import {
    DEFAULT_API_CONFIGS,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isSeedance25ApiWorkflowModel,
    isSeedance25FamilyModel,
    isSeedance25FalModel,
    isSeedance25FlashFalModel,
    isSeedance26FalModel as is26FalFromConstants,
    isSeedanceFalModel,
    isSeedanceOfficialModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../../config/api.config';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { resolveGenModelChannel } from '../genModelChannel';
import { resolveFalCanvasPricingBaseName } from '../platformFalPricing';
import { listVideoGenModeOptions } from '../../components/nodes/genImageVideo/prepareGenVideoModeChange';
import { lookupModelAssetCapability } from '../modelAssetTransport/modelAssetCapability';

it('maps Fal Seedance 2.6 duration / resolution / ratio / optional params from the model docs', () => {
    expect(isSeedance26FalModel(SEEDANCE_26_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance26FalModel('seedance-2.5-flash-fal')).toBe(false);
    expect(isSeedance25FalModel(SEEDANCE_26_FAL_MODEL_ID)).toBe(false);
    expect(isSeedance25FlashFalModel(SEEDANCE_26_FAL_MODEL_ID)).toBe(false);
    expect(resolveSeedance26FalDuration('自适应')).toBe('auto');
    expect(resolveSeedance26FalDuration('auto')).toBe('auto');
    expect(resolveSeedance26FalDuration('4s')).toBe('4');
    expect(resolveSeedance26FalDuration('3s')).toBe('auto');
    expect(resolveSeedance26FalDuration('30s')).toBe('30');
    expect(resolveSeedance26FalDuration('31s')).toBe('auto');
    expect(resolveSeedance26FalResolution('480p')).toBe('720p');
    expect(resolveSeedance26FalResolution('720p')).toBe('720p');
    expect(resolveSeedance26FalResolution('1080P')).toBe('1080p');
    expect(resolveSeedance26FalResolution('4K')).toBe('4k');
    expect(resolveSeedance26FalResolution('2160p')).toBe('4k');
    expect(resolveSeedance26FalAspectRatio('Auto')).toBe('auto');
    expect(resolveSeedance26FalAspectRatio('9:16')).toBe('9:16');
    expect(resolveSeedance26FalAspectRatio('21:9')).toBe('21:9');
    expect(resolveSeedance26FalCodec({ seedanceCodec: 'h265' })).toBe('H265');
    expect(resolveSeedance26FalCodec({ seedanceCodec: 'H264' })).toBe('H264');
    expect(resolveSeedance26FalCodec({ seedanceCodec: 'unknown' })).toBeUndefined();
    expect(resolveSeedance26FalOutputFormat({ seedanceOutputFormat: 'MOV' })).toBe('mov');
    expect(resolveSeedance26FalOutputFormat({ seedanceOutputFormat: 'mp4' })).toBe('mp4');
    expect(resolveSeedance26FalOutputFormat({ seedanceOutputFormat: 'webm' })).toBeUndefined();
    expect(apiPathForSeedance26Fal('t2v')).toBe(SEEDANCE_26_FAL_T2V_PATH);
    expect(apiPathForSeedance26Fal('i2v')).toBe(SEEDANCE_26_FAL_I2V_PATH);
    expect(apiPathForSeedance26Fal('r2v')).toBe(SEEDANCE_26_FAL_R2V_PATH);
    expect(resolveSeedance26FalMode({ framesMode: false, imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('t2v');
    expect(resolveSeedance26FalMode({ framesMode: true, imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('i2v');
    expect(resolveSeedance26FalMode({ framesMode: false, imageCount: 1, videoCount: 0, audioCount: 0 })).toBe('r2v');
});

it('registers Seedance 2.6 Fal in configs, pricing, capabilities and toolbar UI', () => {
    expect(is26FalFromConstants(SEEDANCE_26_FAL_MODEL_ID)).toBe(true);
    expect(isSeedanceFalModel(SEEDANCE_26_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance25FamilyModel(SEEDANCE_26_FAL_MODEL_ID)).toBe(true);
    expect(isSeedance25ApiWorkflowModel(SEEDANCE_26_FAL_MODEL_ID)).toBe(true);
    expect(isSeedanceOfficialModel(SEEDANCE_26_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(SEEDANCE_26_FAL_MODEL_ID)).toBe(true);
    expect(getRatiosForModel(SEEDANCE_26_FAL_MODEL_ID)).toEqual(['Auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16']);
    expect(getDurationsForModel(SEEDANCE_26_FAL_MODEL_ID)).toEqual([
        '自适应', ...Array.from({ length: 27 }, (_, i) => `${i + 4}s`),
    ]);
    expect(getResolutionsForModel(SEEDANCE_26_FAL_MODEL_ID)).toEqual(['720p', '1080p', '4k']);
    expect(DEFAULT_API_CONFIGS.find(c => c.id === SEEDANCE_26_FAL_MODEL_ID)?.modelName).toBe('bytedance/seedance-2.6');
    expect(legacyDefaults.find(c => c.id === SEEDANCE_26_FAL_MODEL_ID)?.modelName).toBe('bytedance/seedance-2.6');
    expect(lookupModelAssetCapability(SEEDANCE_26_FAL_MODEL_ID)?.modelId).toBe(SEEDANCE_26_FAL_MODEL_ID);
    expect(resolveGenModelChannel({ id: SEEDANCE_26_FAL_MODEL_ID, provider: 'Seedance 2.6 - Fal' })).toBe('fal');
    expect(resolveFalCanvasPricingBaseName(SEEDANCE_26_FAL_MODEL_ID, 'bytedance/seedance-2.6')).toBe('seedance-2.6');
    expect(listVideoGenModeOptions(SEEDANCE_26_FAL_MODEL_ID).map((item) => item.value)).toEqual([
        'frames', 'auto', 'reference', 'edit', 'extend',
    ]);
    const params = resolveVideoToolbarParamOptions(SEEDANCE_26_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '8s',
        resolution: '4k',
        seedanceGenerateAudio: true,
    });
    expect(params.showGenMode).toBe(true);
    expect(params.showAudio).toBe(true);
    expect(params.audioField).toBe('seedanceGenerateAudio');
    expect(params.selectedDuration).toBe('8s');
    expect(params.selectedResolution).toBe('4k');
    expect(params.customDurationSeconds).toEqual({ min: 4, max: 30 });
});

it('normalizes node settings, validates reference limits and converts @ tags', () => {
    const settings: Record<string, unknown> = { ratio: 'bad', duration: '99s', resolution: '480p' };
    normalizeSeedance26FalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: 'Auto',
        duration: '自适应',
        resolution: '720p',
        seedanceGenerateAudio: true,
        seedanceBitrateMode: 'standard',
    });
    const settings4k: Record<string, unknown> = { resolution: '4K' };
    normalizeSeedance26FalNodeSettings(settings4k);
    expect(settings4k.resolution).toBe('4k');
    expect(resolveSeedance26FalBitrateMode({ seedanceBitrateMode: 'high' })).toBe('high');

    expect(() =>
        collectSeedance26FalMaterials(
            Array.from({ length: 31 }, (_, i) => ({ type: 'image', url: `https://cdn.invalid/${i}.png` })),
        ),
    ).toThrow(/30/);
    expect(() =>
        assertSeedance26FalInputs({ mode: 'r2v', task: 'reference', imageCount: 30, videoCount: 10, audioCount: 11 }),
    ).toThrow(/50|10/);
    expect(() =>
        assertSeedance26FalInputs({ mode: 'r2v', task: 'editing', imageCount: 1, videoCount: 0, audioCount: 0 }),
    ).toThrow(/参考视频/);
    expect(() =>
        assertSeedance26FalInputs({ mode: 'r2v', task: 'extension', imageCount: 1, videoCount: 0, audioCount: 0 }),
    ).toThrow(/参考视频/);

    const strip = [{ type: 'image' as const }, { type: 'video' as const }, { type: 'audio' as const }];
    expect(convertSeedance26FalPromptTags('@1 walks past @2 to @3', strip)).toBe('@Image1 walks past @Video1 to @Audio1');
    expect(convertSeedance26FalPromptTags('图片1 和 视频1 和 音频1', strip)).toBe('@Image1 和 @Video1 和 @Audio1');
});

it('validates Seedance 2.6 reference video and audio specs from llms.txt', async () => {
    await expect(
        assertSeedance26FalReferenceVideoLimits({
            task: 'reference',
            sources: [{ url: 'https://cdn.invalid/a.mp4', knownDurationSec: 1.8, width: 320, height: 320, fps: 24 }],
        }),
    ).resolves.toBeUndefined();
    await expect(
        assertSeedance26FalReferenceVideoLimits({
            task: 'reference',
            sources: [{ url: 'https://cdn.invalid/a.mp4', knownDurationSec: 1.5, width: 1280, height: 720 }],
        }),
    ).rejects.toThrow(/1.8-30.2/);
    await expect(
        assertSeedance26FalReferenceVideoLimits({
            task: 'extension',
            sources: [{ url: 'https://cdn.invalid/long.mp4', knownDurationSec: 120, width: 1280, height: 720 }],
        }),
    ).resolves.toBeUndefined();
    await expect(
        assertSeedance26FalReferenceVideoLimits({
            task: 'reference',
            sources: [{ url: 'https://cdn.invalid/long.mp4', knownDurationSec: 40, width: 1280, height: 720 }],
        }),
    ).rejects.toThrow(/1.8-30.2/);
    await expect(
        assertSeedance26FalReferenceVideoLimits({
            task: 'reference',
            sources: [
                { url: 'https://cdn.invalid/a.mp4', knownDurationSec: 20, width: 1280, height: 720 },
                { url: 'https://cdn.invalid/b.mp4', knownDurationSec: 15, width: 1280, height: 720 },
            ],
        }),
    ).rejects.toThrow(/总时长/);

    await expect(
        assertSeedance26FalReferenceAudioLimits([{ url: 'https://cdn.invalid/a.mp3', knownDurationSec: 1.8 }]),
    ).resolves.toBeUndefined();
    await expect(
        assertSeedance26FalReferenceAudioLimits([{ url: 'https://cdn.invalid/a.wav', knownDurationSec: 30.2 }]),
    ).resolves.toBeUndefined();
    await expect(
        assertSeedance26FalReferenceAudioLimits([{ url: 'https://cdn.invalid/a.ogg', knownDurationSec: 10 }]),
    ).rejects.toThrow(/MP3 或 WAV/);
    await expect(
        assertSeedance26FalReferenceAudioLimits([{ url: 'https://cdn.invalid/a.mp3', knownDurationSec: 1.2 }]),
    ).rejects.toThrow(/1.8-30.2/);
    await expect(
        assertSeedance26FalReferenceAudioLimits([{ url: 'https://cdn.invalid/a.mp3', fileSize: 16 * 1024 * 1024 }]),
    ).rejects.toThrow(/15 MB/);
    await expect(
        assertSeedance26FalReferenceAudioLimits([
            { url: 'https://cdn.invalid/a.mp3', knownDurationSec: 20 },
            { url: 'https://cdn.invalid/b.mp3', knownDurationSec: 15 },
        ]),
    ).rejects.toThrow(/总时长/);
});
