import { expect, it } from 'vitest';
import {
    VIDU_Q3_FAL_RATIOS,
    VIDU_Q3_FAL_RESOLUTIONS,
    VIDU_Q3_FAL_START_END_RESOLUTIONS,
    VIDU_Q3_PRO_FAL_MODEL_ID,
    VIDU_Q3_PRO_FAL_T2V_PATH,
    VIDU_Q3_TURBO_FAL_DURATIONS,
    VIDU_Q3_TURBO_FAL_I2V_PATH,
    VIDU_Q3_TURBO_FAL_MODEL_ID,
    VIDU_Q3_TURBO_FAL_T2V_PATH,
    apiPathForViduQ3Fal,
    getViduQ3FalDurations,
    isViduQ3ProFalModel,
    isViduQ3TurboFalModel,
    isViduQ3VideoFalModel,
    normalizeViduQ3FalNodeSettings,
    resolveViduQ3FalAspectRatio,
    resolveViduQ3FalDuration,
    resolveViduQ3FalResolution,
} from '../viduQ3Fal';
import {
    getDefaultDurationForModel,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isViduModel,
    isViduQ3Model,
    isViduQ3TurboModel,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';

it('maps Fal Vidu Q3 Turbo duration / resolution / ratio like canvas Vidu Q3 Turbo', () => {
    expect(isViduQ3TurboFalModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toBe(true);
    expect(isViduQ3ProFalModel(VIDU_Q3_PRO_FAL_MODEL_ID)).toBe(true);
    expect(isViduQ3VideoFalModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toBe(true);
    expect(isViduQ3VideoFalModel('vidu-q3-turbo')).toBe(false);
    expect(isViduQ3VideoFalModel('vidu-q3-mix-fal')).toBe(false);
    expect(resolveViduQ3FalDuration('5s', 3)).toBe(5);
    expect(resolveViduQ3FalDuration('16s', 3)).toBe(16);
    expect(resolveViduQ3FalDuration('1s', 3)).toBe(5);
    expect(resolveViduQ3FalDuration('3s', 3)).toBe(3);
    expect(resolveViduQ3FalDuration('1s', 1)).toBe(1);
    expect(resolveViduQ3FalDuration('99s')).toBe(5);
    expect(resolveViduQ3FalResolution('1080p')).toBe('1080p');
    expect(resolveViduQ3FalResolution('540P')).toBe('540p');
    expect(resolveViduQ3FalResolution('360')).toBe('360p');
    expect(resolveViduQ3FalResolution('360p', true)).toBe('720p');
    expect(resolveViduQ3FalResolution('')).toBe('720p');
    expect(resolveViduQ3FalAspectRatio('9:16')).toBe('9:16');
    expect(resolveViduQ3FalAspectRatio('Auto')).toBe('16:9');
    expect(resolveViduQ3FalAspectRatio('21:9')).toBe('16:9');
    expect(apiPathForViduQ3Fal(VIDU_Q3_TURBO_FAL_MODEL_ID, 't2v')).toBe(VIDU_Q3_TURBO_FAL_T2V_PATH);
    expect(apiPathForViduQ3Fal(VIDU_Q3_TURBO_FAL_MODEL_ID, 'i2v')).toBe(VIDU_Q3_TURBO_FAL_I2V_PATH);
    expect(apiPathForViduQ3Fal(VIDU_Q3_PRO_FAL_MODEL_ID, 't2v')).toBe(VIDU_Q3_PRO_FAL_T2V_PATH);
});

it('shares Vidu Q3 Turbo UI including 首尾帧 and stays off official Vidu', () => {
    expect(isViduModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toBe(false);
    expect(isViduQ3Model(VIDU_Q3_TURBO_FAL_MODEL_ID)).toBe(false);
    expect(isViduQ3TurboModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(VIDU_Q3_TURBO_FAL_MODEL_ID)).toBe(true);
    expect(supportsStartEndFrames(VIDU_Q3_PRO_FAL_MODEL_ID)).toBe(true);
    expect(getRatiosForModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toEqual([...VIDU_Q3_FAL_RATIOS]);
    expect(getDurationsForModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toEqual([...VIDU_Q3_TURBO_FAL_DURATIONS]);
    expect(getDurationsForModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toEqual(getDurationsForModel('vidu-q3-turbo'));
    expect(getDurationsForModel(VIDU_Q3_TURBO_FAL_MODEL_ID, undefined, { viduStartEndFrames: true })).toEqual(
        getDurationsForModel('vidu-q3-turbo', undefined, { viduStartEndFrames: true }),
    );
    expect(getDurationsForModel(VIDU_Q3_PRO_FAL_MODEL_ID)).toEqual(getViduQ3FalDurations(VIDU_Q3_PRO_FAL_MODEL_ID));
    expect(getResolutionsForModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toEqual([...VIDU_Q3_FAL_RESOLUTIONS]);
    expect(getResolutionsForModel(VIDU_Q3_TURBO_FAL_MODEL_ID, undefined, { viduStartEndFrames: true })).toEqual([
        ...VIDU_Q3_FAL_START_END_RESOLUTIONS,
    ]);
    expect(getDefaultDurationForModel(VIDU_Q3_TURBO_FAL_MODEL_ID)).toBe('5s');
    const params = resolveVideoToolbarParamOptions(VIDU_Q3_TURBO_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        viduQ3FalAudio: true,
    });
    expect(params.showGenMode).toBe(true);
    expect(params.showDurationSection).toBe(true);
    expect(params.showResolutionSection).toBe(true);
    expect(params.selectedDuration).toBe('5s');
    expect(params.selectedResolution).toBe('720p');
    expect(params.showAudio).toBe(true);
    expect(params.audioField).toBe('viduQ3FalAudio');
    expect(params.audioEnabled).toBe(true);
    expect(params.modeLabels?.frames).toBe('首尾帧');
});

it('normalizes node settings to Fal Q3 Turbo defaults', () => {
    const settings: Record<string, unknown> = { ratio: '21:9', duration: '1s', resolution: '4k' };
    normalizeViduQ3FalNodeSettings(settings, VIDU_Q3_TURBO_FAL_MODEL_ID);
    expect(settings).toMatchObject({
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        viduQ3FalAudio: true,
    });
});
