import { describe, expect, it } from 'vitest';
import {
    applyFlux3FalWorkflowModeChange,
    apiPathForFlux3FalMode,
    buildFlux3FalKeyframes,
    clampFlux3FalDurationSec,
    FLUX_3_FAL_EDIT_PATH,
    FLUX_3_FAL_EXTEND_PATH,
    FLUX_3_FAL_FLF_PATH,
    FLUX_3_FAL_I2V_PATH,
    FLUX_3_FAL_KEYFRAMES_PATH,
    FLUX_3_FAL_T2V_PATH,
    resolveFlux3FalApiAspectRatio,
    resolveFlux3FalDuration,
    resolveFlux3FalResolution,
    resolveFlux3FalSubmitMode,
    resolveFlux3FalWorkflowMode,
} from '../flux3VideoFal';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { getVideoModelLogoUrl } from '../videoModelLogo';
import { getModelProviderDisplayLabel } from '../../config/api.constants';

describe('applyFlux3FalWorkflowModeChange', () => {
    it('clears 首尾帧 when leaving 常规生产', () => {
        expect(
            applyFlux3FalWorkflowModeChange(
                { veoFramesMode: true, flux3WorkflowMode: 't2v' },
                'edit',
            ),
        ).toMatchObject({
            flux3WorkflowMode: 'edit',
            veoFramesMode: false,
        });
    });

    it('maps i2v / flf / keyframes selection to 常规生产', () => {
        expect(applyFlux3FalWorkflowModeChange({}, 'i2v').flux3WorkflowMode).toBe('t2v');
        expect(applyFlux3FalWorkflowModeChange({}, 'flf').flux3WorkflowMode).toBe('t2v');
        expect(applyFlux3FalWorkflowModeChange({}, 'keyframes').flux3WorkflowMode).toBe('t2v');
    });
});

describe('resolveFlux3FalWorkflowMode', () => {
    it('defaults to 常规生产', () => {
        expect(resolveFlux3FalWorkflowMode({})).toBe('t2v');
        expect(resolveFlux3FalWorkflowMode({ flux3WorkflowMode: 'extend' })).toBe('extend');
    });
});

describe('resolveFlux3FalSubmitMode', () => {
    it('sends t2v for 常规生产 with text only', () => {
        expect(resolveFlux3FalSubmitMode('t2v', { imageCount: 0 })).toBe('t2v');
    });

    it('sends i2v for a single image', () => {
        expect(resolveFlux3FalSubmitMode('t2v', { imageCount: 1 })).toBe('i2v');
    });

    it('sends keyframes for two or more images', () => {
        expect(resolveFlux3FalSubmitMode('t2v', { imageCount: 2 })).toBe('keyframes');
        expect(resolveFlux3FalSubmitMode('t2v', { imageCount: 7 })).toBe('keyframes');
    });

    it('sends flf when 首尾帧 both connected', () => {
        expect(
            resolveFlux3FalSubmitMode('t2v', {
                imageCount: 0,
                framesMode: true,
                hasStart: true,
                hasEnd: true,
            }),
        ).toBe('flf');
    });

    it('sends i2v when 首尾帧 only has start', () => {
        expect(
            resolveFlux3FalSubmitMode('t2v', {
                imageCount: 0,
                framesMode: true,
                hasStart: true,
                hasEnd: false,
            }),
        ).toBe('i2v');
    });

    it('keeps 编辑 / 延长 unchanged', () => {
        expect(resolveFlux3FalSubmitMode('edit', { imageCount: 3 })).toBe('edit');
        expect(resolveFlux3FalSubmitMode('extend', { imageCount: 0 })).toBe('extend');
    });
});

describe('flux 3 fal helpers', () => {
    it('maps aspect / resolution / duration to Fal enums', () => {
        expect(resolveFlux3FalApiAspectRatio('9:16')).toBe('9:16');
        expect(resolveFlux3FalApiAspectRatio('Auto')).toBe('auto');
        expect(resolveFlux3FalResolution('1080P')).toBe('1080p');
        expect(resolveFlux3FalResolution('720P')).toBe('720p');
        expect(clampFlux3FalDurationSec(2)).toBe(5);
        expect(clampFlux3FalDurationSec(25)).toBe(20);
        expect(resolveFlux3FalDuration('自适应', 't2v')).toBe('auto');
        expect(resolveFlux3FalDuration('自适应', 'flf')).toBe(5);
        expect(resolveFlux3FalDuration('8s', 'keyframes')).toBe(8);
        expect(resolveFlux3FalDuration('12s', 'extend')).toBe(12);
    });

    it('uses Fal flux-3 endpoint ids', () => {
        expect(apiPathForFlux3FalMode('t2v')).toBe(FLUX_3_FAL_T2V_PATH);
        expect(apiPathForFlux3FalMode('i2v')).toBe(FLUX_3_FAL_I2V_PATH);
        expect(apiPathForFlux3FalMode('flf')).toBe(FLUX_3_FAL_FLF_PATH);
        expect(apiPathForFlux3FalMode('keyframes')).toBe(FLUX_3_FAL_KEYFRAMES_PATH);
        expect(apiPathForFlux3FalMode('edit')).toBe(FLUX_3_FAL_EDIT_PATH);
        expect(apiPathForFlux3FalMode('extend')).toBe(FLUX_3_FAL_EXTEND_PATH);
    });

    it('spreads keyframes across 24 fps without duplicate indexes', () => {
        const frames = buildFlux3FalKeyframes(['a', 'b', 'c'], 5);
        expect(frames).toEqual([
            { image_url: 'a', frame_index: 0 },
            { image_url: 'b', frame_index: 60 },
            { image_url: 'c', frame_index: 120 },
        ]);
        expect(new Set(frames.map((f) => f.frame_index)).size).toBe(3);
    });
});

describe('resolveVideoToolbarParamOptions flux 3', () => {
    it('exposes 720p/1080p and 常规生产 / 编辑 / 延长', () => {
        const params = resolveVideoToolbarParamOptions('flux-3-fal', {
            flux3WorkflowMode: 't2v',
            ratio: '16:9',
            duration: '5s',
            resolution: '720p',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '编辑视频',
            '延长视频',
        ]);
        expect(params.resolutionOptions).toEqual(['720p', '1080p']);
        expect(params.durationOptions).toEqual([
            '自适应',
            ...Array.from({ length: 16 }, (_, i) => `${i + 5}s`),
        ]);
        expect(params.customDurationSeconds).toBeUndefined();
        expect(params.modeLayout).toBe('pills');
        expect(params.showResolutionSection).toBe(true);
        expect(params.showAudio).toBe(true);
        expect(params.ratioHint).toBe('一张图走图生，多图按时间轴关键帧（最多 10 张）');
    });

    it('hides ratio / duration / audio in 编辑视频', () => {
        const params = resolveVideoToolbarParamOptions('flux-3-fal', {
            flux3WorkflowMode: 'edit',
        });
        expect(params.showRatioSection).toBe(false);
        expect(params.showDurationSection).toBe(false);
        expect(params.showResolutionSection).toBe(false);
        expect(params.showAudio).toBe(false);
        expect(params.durationHint).toBe('继承原片');
    });
});

describe('flux 3 display', () => {
    it('shows Flux brand logo and Fal channel suffix', () => {
        expect(getVideoModelLogoUrl('flux-3-fal', true)).toContain('flux');
        expect(getModelProviderDisplayLabel('Flux 3 - Fal')).toBe('Flux 3 - Fal');
        expect(getModelProviderDisplayLabel('Flux - 3')).toBe('Flux 3 - Fal');
    });
});
