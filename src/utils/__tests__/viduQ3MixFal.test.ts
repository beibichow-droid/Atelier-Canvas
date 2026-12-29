import { expect, it } from 'vitest';
import {
    VIDU_Q3_MIX_FAL_DURATIONS,
    VIDU_Q3_MIX_FAL_MAX_REFERENCE_IMAGES,
    VIDU_Q3_MIX_FAL_MODEL_ID,
    VIDU_Q3_MIX_FAL_RATIOS,
    VIDU_Q3_MIX_FAL_RESOLUTIONS,
    VIDU_Q3_MIX_FAL_R2V_PATH,
    isViduQ3MixFalModel,
    normalizeViduQ3MixFalNodeSettings,
    resolveViduQ3MixFalAspectRatio,
    resolveViduQ3MixFalDuration,
    resolveViduQ3MixFalResolution,
} from '../viduQ3MixFal';
import {
    getDefaultDurationForModel,
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isViduModel,
    isViduQ3Model,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';

it('maps Fal Vidu Q3 Mix duration / resolution / ratio like canvas Vidu Q3', () => {
    expect(isViduQ3MixFalModel(VIDU_Q3_MIX_FAL_MODEL_ID)).toBe(true);
    expect(isViduQ3MixFalModel('vidu-q3-pro')).toBe(false);
    expect(resolveViduQ3MixFalDuration('5s')).toBe(5);
    expect(resolveViduQ3MixFalDuration('16s')).toBe(16);
    expect(resolveViduQ3MixFalDuration('1s')).toBe(1);
    expect(resolveViduQ3MixFalDuration('99s')).toBe(5);
    expect(resolveViduQ3MixFalResolution('1080p')).toBe('1080p');
    expect(resolveViduQ3MixFalResolution('540P')).toBe('540p');
    expect(resolveViduQ3MixFalResolution('360')).toBe('360p');
    expect(resolveViduQ3MixFalResolution('')).toBe('720p');
    expect(resolveViduQ3MixFalAspectRatio('9:16')).toBe('9:16');
    expect(resolveViduQ3MixFalAspectRatio('Auto')).toBe('16:9');
    expect(resolveViduQ3MixFalAspectRatio('21:9')).toBe('16:9');
    expect(VIDU_Q3_MIX_FAL_R2V_PATH).toBe('fal-ai/vidu/q3/reference-to-video/mix');
    expect(VIDU_Q3_MIX_FAL_MAX_REFERENCE_IMAGES).toBe(4);
});

it('shares Vidu Q3 duration / resolution UI but hides 首尾帧 and stays off official Vidu', () => {
    expect(isViduModel(VIDU_Q3_MIX_FAL_MODEL_ID)).toBe(false);
    expect(isViduQ3Model(VIDU_Q3_MIX_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(VIDU_Q3_MIX_FAL_MODEL_ID)).toBe(false);
    expect(getRatiosForModel(VIDU_Q3_MIX_FAL_MODEL_ID)).toEqual([...VIDU_Q3_MIX_FAL_RATIOS]);
    expect(getDurationsForModel(VIDU_Q3_MIX_FAL_MODEL_ID)).toEqual([...VIDU_Q3_MIX_FAL_DURATIONS]);
    expect(getDurationsForModel(VIDU_Q3_MIX_FAL_MODEL_ID)).toEqual(getDurationsForModel('vidu-q3-pro'));
    expect(getResolutionsForModel(VIDU_Q3_MIX_FAL_MODEL_ID)).toEqual([...VIDU_Q3_MIX_FAL_RESOLUTIONS]);
    expect(getDefaultDurationForModel(VIDU_Q3_MIX_FAL_MODEL_ID)).toBe('5s');
    const params = resolveVideoToolbarParamOptions(VIDU_Q3_MIX_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        viduQ3MixAudio: true,
    });
    expect(params.showGenMode).toBe(false);
    expect(params.showDurationSection).toBe(true);
    expect(params.showResolutionSection).toBe(true);
    expect(params.selectedDuration).toBe('5s');
    expect(params.selectedResolution).toBe('720p');
    expect(params.showAudio).toBe(true);
    expect(params.audioField).toBe('viduQ3MixAudio');
    expect(params.audioEnabled).toBe(true);
});

it('normalizes node settings to Fal Q3 Mix defaults', () => {
    const settings: Record<string, unknown> = { ratio: '21:9', duration: '99s', resolution: '4k' };
    normalizeViduQ3MixFalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: '16:9',
        duration: '5s',
        resolution: '720p',
        viduQ3MixAudio: true,
    });
});
