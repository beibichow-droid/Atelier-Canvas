import { expect, it } from 'vitest';
import {
    WAN30_PRIME_FAL_MODEL_ID,
    WAN30_PRIME_FAL_R2V_PATH,
    WAN30_PRIME_FAL_T2V_PATH,
    apiPathForWan30PrimeFal,
    convertWan30PrimeFalPromptTags,
    isWan30PrimeFalModel,
    isWan30PrimeFalThinkingEnabled,
    normalizeWan30PrimeFalNodeSettings,
    resolveWan30PrimeFalAspectRatio,
    resolveWan30PrimeFalDuration,
    resolveWan30PrimeFalMode,
    resolveWan30PrimeFalResolution,
} from '../wan30PrimeFal';
import {
    getDurationsForModel,
    getRatiosForModel,
    getResolutionsForModel,
    isWan30ApiVideoModel,
    isWan30VideoFamily,
    supportsStartEndFrames,
} from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';

it('maps Fal Wan 3.0 Prime duration / resolution / ratio like canvas Wan 3.0', () => {
    expect(isWan30PrimeFalModel(WAN30_PRIME_FAL_MODEL_ID)).toBe(true);
    expect(isWan30PrimeFalModel('wan-3.0')).toBe(false);
    expect(resolveWan30PrimeFalDuration('自适应')).toBeNull();
    expect(resolveWan30PrimeFalDuration('auto')).toBeNull();
    expect(resolveWan30PrimeFalDuration('8s')).toBe(8);
    expect(resolveWan30PrimeFalDuration('1s')).toBe(5);
    expect(resolveWan30PrimeFalDuration('30s')).toBe(30);
    expect(resolveWan30PrimeFalResolution('480P')).toBe('480p');
    expect(resolveWan30PrimeFalResolution('720p')).toBe('720p');
    expect(resolveWan30PrimeFalResolution('')).toBe('1080p');
    expect(resolveWan30PrimeFalAspectRatio('Auto')).toBe('adaptive');
    expect(resolveWan30PrimeFalAspectRatio('9:16')).toBe('9:16');
    expect(resolveWan30PrimeFalAspectRatio('21:9')).toBe('16:9');
    expect(apiPathForWan30PrimeFal('t2v')).toBe(WAN30_PRIME_FAL_T2V_PATH);
    expect(apiPathForWan30PrimeFal('r2v')).toBe(WAN30_PRIME_FAL_R2V_PATH);
    expect(resolveWan30PrimeFalMode({ imageCount: 0, videoCount: 0, audioCount: 0 })).toBe('t2v');
    expect(resolveWan30PrimeFalMode({ imageCount: 1, videoCount: 0, audioCount: 0 })).toBe('r2v');
    expect(resolveWan30PrimeFalMode({ imageCount: 0, videoCount: 0, audioCount: 1 })).toBe('r2v');
});

it('shares Wan 3.0 UI options but hides 首尾帧 / Prime toggle', () => {
    expect(isWan30VideoFamily(WAN30_PRIME_FAL_MODEL_ID)).toBe(true);
    expect(isWan30ApiVideoModel(WAN30_PRIME_FAL_MODEL_ID)).toBe(false);
    expect(supportsStartEndFrames(WAN30_PRIME_FAL_MODEL_ID)).toBe(false);
    expect(getRatiosForModel(WAN30_PRIME_FAL_MODEL_ID)).toEqual(getRatiosForModel('wan-3.0'));
    expect(getDurationsForModel(WAN30_PRIME_FAL_MODEL_ID)).toEqual(getDurationsForModel('wan-3.0'));
    expect(getResolutionsForModel(WAN30_PRIME_FAL_MODEL_ID)).toEqual(getResolutionsForModel('wan-3.0'));
    const params = resolveVideoToolbarParamOptions(WAN30_PRIME_FAL_MODEL_ID, {
        ratio: '16:9',
        duration: '5s',
        resolution: '1080P',
        wanAudio: true,
    });
    expect(params.showGenMode).toBe(false);
    expect(params.showPrimeVersion).toBe(false);
    expect(params.showAudio).toBe(true);
    expect(params.audioField).toBe('wanAudio');
    expect(params.selectedDuration).toBe('5s');
    expect(params.selectedResolution).toBe('1080P');
});

it('normalizes node settings and converts @ tags', () => {
    const settings: Record<string, unknown> = { ratio: '21:9', duration: '99s', resolution: '4k' };
    normalizeWan30PrimeFalNodeSettings(settings);
    expect(settings).toMatchObject({
        ratio: '16:9',
        duration: '5s',
        resolution: '1080P',
        wanAudio: true,
        promptExtend: false,
        enableThinking: false,
    });
    expect(isWan30PrimeFalThinkingEnabled({ enableThinking: true })).toBe(true);
    expect(
        convertWan30PrimeFalPromptTags('@1 walks past @2', [
            { type: 'image' },
            { type: 'video' },
        ]),
    ).toBe('Image 1 walks past Video 1');
    expect(convertWan30PrimeFalPromptTags('图片1', [{ type: 'image' }])).toBe('Image 1');
});
