import { describe, expect, it } from 'vitest';
import {
    GROK_15_VIDEO_FAL_I2V_PATH,
    GROK_15_VIDEO_FAL_MODEL_ID,
    GROK_15_VIDEO_FAL_R2V_PATH,
    GROK_15_VIDEO_FAL_T2V_PATH,
    apiPathForGrok15VideoFalMode,
    convertGrokPromptToFal15ImageTags,
    isGrok15VideoFalModel,
    isGrok15VideoUiModel,
    normalizeGrok15VideoFalNodeSettings,
    resolveGrok15FalResolution,
    resolveGrok15FalSubmitWorkflowMode,
    resolveGrok15FalWorkflowMode,
} from '../grokImagineVideo15Fal';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';

describe('grokImagineVideo15Fal', () => {
    it('identifies the canvas Fal model and shares official 1.5 UI', () => {
        expect(isGrok15VideoFalModel(GROK_15_VIDEO_FAL_MODEL_ID)).toBe(true);
        expect(isGrok15VideoFalModel('grok-1.5-video')).toBe(false);
        expect(isGrok15VideoFalModel('grok-3-fal')).toBe(false);
        expect(isGrok15VideoUiModel('grok-1.5-video')).toBe(true);
        expect(isGrok15VideoUiModel(GROK_15_VIDEO_FAL_MODEL_ID)).toBe(true);
        expect(isGrok15VideoUiModel('grok-imagine-video-fal')).toBe(true);
        expect(isGrok15VideoUiModel('grok-3-fal')).toBe(false);
    });

    it('exposes 常规生产 / 参考视频 without a separate 图生档', () => {
        const params = resolveVideoToolbarParamOptions(GROK_15_VIDEO_FAL_MODEL_ID, {
            grok15WorkflowMode: 't2v',
            ratio: '16:9',
            duration: '8s',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '参考视频',
        ]);
        expect(params.ratioHint).toBe('一张图走图生，多图走角色参考');
    });

    it('uses Fal v1.5 endpoint ids', () => {
        expect(GROK_15_VIDEO_FAL_T2V_PATH).toBe('xai/grok-imagine-video/v1.5/text-to-video');
        expect(GROK_15_VIDEO_FAL_I2V_PATH).toBe('xai/grok-imagine-video/v1.5/image-to-video');
        expect(GROK_15_VIDEO_FAL_R2V_PATH).toBe('xai/grok-imagine-video/v1.5/reference-to-video');
        expect(apiPathForGrok15VideoFalMode('t2v')).toBe(GROK_15_VIDEO_FAL_T2V_PATH);
        expect(apiPathForGrok15VideoFalMode('i2v')).toBe(GROK_15_VIDEO_FAL_I2V_PATH);
        expect(apiPathForGrok15VideoFalMode('r2v')).toBe(GROK_15_VIDEO_FAL_R2V_PATH);
    });

    it('converts canvas pills to 0-based Fal <IMAGE_N> tags', () => {
        expect(convertGrokPromptToFal15ImageTags('The person from @1 walks')).toBe(
            'The person from <IMAGE_0> walks',
        );
        expect(convertGrokPromptToFal15ImageTags('@img1 and @图片2')).toBe('<IMAGE_0> and <IMAGE_1>');
        expect(convertGrokPromptToFal15ImageTags('no tags')).toBe('no tags');
    });

    it('maps legacy i2v / edit / extend into 常规生产 and promotes at submit', () => {
        expect(resolveGrok15FalWorkflowMode({ grok15WorkflowMode: 'i2v' }, 2)).toBe('t2v');
        expect(resolveGrok15FalSubmitWorkflowMode('t2v', 1)).toBe('i2v');
        expect(resolveGrok15FalSubmitWorkflowMode('i2v', 2)).toBe('r2v');
        expect(resolveGrok15FalWorkflowMode({ grok15WorkflowMode: 'edit' }, 1)).toBe('t2v');
        expect(resolveGrok15FalWorkflowMode({ grok15WorkflowMode: 'extend' }, 0)).toBe('t2v');
        expect(resolveGrok15FalWorkflowMode({ grok15WorkflowMode: 'r2v' }, 0)).toBe('r2v');
    });

    it('caps r2v at 720p and keeps 1080p for t2v/i2v', () => {
        expect(resolveGrok15FalResolution('1080p', 't2v')).toBe('1080p');
        expect(resolveGrok15FalResolution('1080p', 'i2v')).toBe('1080p');
        expect(resolveGrok15FalResolution('1080p', 'r2v')).toBe('720p');
        expect(resolveGrok15FalResolution('480p', 'r2v')).toBe('480p');
    });

    it('normalizes edit/extend and 1080p r2v when switching to Fal', () => {
        const edit: Record<string, unknown> = {
            grok15WorkflowMode: 'edit',
            duration: '10s',
            resolution: '720p',
            grok15ReferenceVoices: ['eve'],
        };
        normalizeGrok15VideoFalNodeSettings(edit);
        expect(edit.grok15WorkflowMode).toBe('t2v');
        expect(edit.grok15ReferenceVoices).toBeUndefined();

        const r2v: Record<string, unknown> = {
            grok15WorkflowMode: 'r2v',
            duration: '8s',
            resolution: '1080p',
        };
        normalizeGrok15VideoFalNodeSettings(r2v);
        expect(r2v.resolution).toBe('720p');
    });
});
