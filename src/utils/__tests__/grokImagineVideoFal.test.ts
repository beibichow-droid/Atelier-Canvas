import { describe, expect, it } from 'vitest';
import {
    GROK_IMAGINE_VIDEO_FAL_EDIT_PATH,
    GROK_IMAGINE_VIDEO_FAL_EXTEND_PATH,
    GROK_IMAGINE_VIDEO_FAL_I2V_PATH,
    GROK_IMAGINE_VIDEO_FAL_MODEL_ID,
    GROK_IMAGINE_VIDEO_FAL_R2V_PATH,
    GROK_IMAGINE_VIDEO_FAL_T2V_PATH,
    apiPathForGrokImagineVideoFalMode,
    applyGrokImagineVideoFalWorkflowModeChange,
    clampGrokImagineVideoFalDuration,
    convertGrokPromptToFalImagineImageTags,
    grokImagineVideoFalWorkflowShowsDuration,
    grokImagineVideoFalWorkflowShowsResolution,
    isGrokImagineVideoFalModel,
    normalizeGrokImagineVideoFalNodeSettings,
    resolveGrokImagineVideoFalAspectRatio,
    resolveGrokImagineVideoFalResolution,
    resolveGrokImagineVideoFalSubmitWorkflowMode,
    resolveGrokImagineVideoFalWorkflowMode,
} from '../grokImagineVideoFal';
import { isGrok15VideoUiModel } from '../grokImagineVideo15Fal';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';

describe('grokImagineVideoFal', () => {
    it('identifies the canvas Fal model and shares Grok Imagine workflow UI', () => {
        expect(isGrokImagineVideoFalModel(GROK_IMAGINE_VIDEO_FAL_MODEL_ID)).toBe(true);
        expect(isGrokImagineVideoFalModel('grok-1.5-video-fal')).toBe(false);
        expect(isGrokImagineVideoFalModel('grok-3-fal')).toBe(false);
        expect(isGrok15VideoUiModel(GROK_IMAGINE_VIDEO_FAL_MODEL_ID)).toBe(true);
        expect(isGrok15VideoUiModel('grok-3-fal')).toBe(false);
    });

    it('merges 文生/图生 into 常规生产 like other video models', () => {
        const params = resolveVideoToolbarParamOptions(GROK_IMAGINE_VIDEO_FAL_MODEL_ID, {
            grok15WorkflowMode: 't2v',
            ratio: '16:9',
            duration: '8s',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '参考视频',
            '视频剪辑',
            '视频扩展',
        ]);
        expect(params.grok15WorkflowMode).toBe('t2v');
        expect(params.ratioHint).toBe('一张图走图生，多图走角色参考');
    });

    it('uses Fal Grok Imagine endpoint ids including edit / extend', () => {
        expect(GROK_IMAGINE_VIDEO_FAL_T2V_PATH).toBe('xai/grok-imagine-video/text-to-video');
        expect(GROK_IMAGINE_VIDEO_FAL_I2V_PATH).toBe('xai/grok-imagine-video/image-to-video');
        expect(GROK_IMAGINE_VIDEO_FAL_R2V_PATH).toBe('xai/grok-imagine-video/reference-to-video');
        expect(GROK_IMAGINE_VIDEO_FAL_EDIT_PATH).toBe('xai/grok-imagine-video/edit-video');
        expect(GROK_IMAGINE_VIDEO_FAL_EXTEND_PATH).toBe('xai/grok-imagine-video/extend-video');
        expect(apiPathForGrokImagineVideoFalMode('t2v')).toBe(GROK_IMAGINE_VIDEO_FAL_T2V_PATH);
        expect(apiPathForGrokImagineVideoFalMode('edit')).toBe(GROK_IMAGINE_VIDEO_FAL_EDIT_PATH);
        expect(apiPathForGrokImagineVideoFalMode('extend')).toBe(GROK_IMAGINE_VIDEO_FAL_EXTEND_PATH);
    });

    it('converts canvas pills to 1-based Fal @ImageN tags', () => {
        expect(convertGrokPromptToFalImagineImageTags('The person from @1 walks')).toBe(
            'The person from @Image1 walks',
        );
        expect(convertGrokPromptToFalImagineImageTags('@img1 and @图片2')).toBe('@Image1 and @Image2');
        expect(convertGrokPromptToFalImagineImageTags('no tags')).toBe('no tags');
    });

    it('honors explicit workflow and promotes i2v with 2+ images', () => {
        expect(resolveGrokImagineVideoFalWorkflowMode({ grok15WorkflowMode: 'edit' }, 0, true)).toBe(
            'edit',
        );
        expect(resolveGrokImagineVideoFalWorkflowMode({ grok15WorkflowMode: 'extend' }, 0, true)).toBe(
            'extend',
        );
        expect(resolveGrokImagineVideoFalSubmitWorkflowMode('t2v', 1)).toBe('i2v');
        expect(resolveGrokImagineVideoFalSubmitWorkflowMode('i2v', 2)).toBe('r2v');
        expect(resolveGrokImagineVideoFalWorkflowMode({ grok15WorkflowMode: 'i2v' }, 1)).toBe('t2v');
    });

    it('clamps duration and resolution per Fal schema', () => {
        expect(clampGrokImagineVideoFalDuration('t2v', 20)).toBe(15);
        expect(clampGrokImagineVideoFalDuration('r2v', 12)).toBe(10);
        expect(clampGrokImagineVideoFalDuration('extend', 1)).toBe(6);
        expect(clampGrokImagineVideoFalDuration('extend', 12)).toBe(10);
        expect(resolveGrokImagineVideoFalResolution('1080p', 't2v')).toBe('720p');
        expect(resolveGrokImagineVideoFalResolution('auto', 'edit')).toBe('auto');
        expect(resolveGrokImagineVideoFalResolution('480p', 'edit')).toBe('480p');
        expect(resolveGrokImagineVideoFalAspectRatio('Auto', 'i2v')).toBe('auto');
        expect(resolveGrokImagineVideoFalAspectRatio('Auto', 't2v')).toBe('16:9');
        expect(grokImagineVideoFalWorkflowShowsResolution('edit')).toBe(true);
        expect(grokImagineVideoFalWorkflowShowsDuration('edit')).toBe(false);
        expect(grokImagineVideoFalWorkflowShowsDuration('extend')).toBe(true);
    });

    it('normalizes settings and drops unsupported voices', () => {
        const edit: Record<string, unknown> = {
            grok15WorkflowMode: 'edit',
            duration: '10s',
            resolution: '1080p',
            grok15ReferenceVoices: ['eve'],
        };
        normalizeGrokImagineVideoFalNodeSettings(edit);
        expect(edit.grok15WorkflowMode).toBe('edit');
        expect(edit.resolution).toBe('auto');
        expect(edit.grok15ReferenceVoices).toBeUndefined();

        const extend = applyGrokImagineVideoFalWorkflowModeChange(
            { duration: '15s', resolution: 'auto' },
            'extend',
        );
        expect(extend.grok15WorkflowMode).toBe('extend');
        expect(extend.duration).toBe('10s');
    });
});
