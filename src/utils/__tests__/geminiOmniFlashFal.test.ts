import { describe, expect, it } from 'vitest';
import {
    convertGeminiOmniFlashFalPromptTags,
    applyGeminiOmniFlashFalWorkflowModeChange,
    resolveGeminiOmniFlashFalAspectRatio,
    resolveGeminiOmniFlashFalResolution,
    resolveGeminiOmniFlash12FalUpscaleResolution,
    resolveGeminiOmniFlashFalSubmitMode,
    resolveGeminiOmniFlashFalWorkflowMode,
    clampGeminiOmniFlash12FalDuration,
    clampGeminiOmniFlashFalDuration,
    apiPathForGeminiOmniFlashFalMode,
    geminiOmniFlashFalMaxRefImages,
    GEMINI_OMNI_FLASH_12_FAL_MODEL_ID,
    GEMINI_OMNI_FLASH_FAL_EDIT_PATH,
    GEMINI_OMNI_FLASH_FAL_I2V_PATH,
    GEMINI_OMNI_FLASH_FAL_R2V_PATH,
    GEMINI_OMNI_FLASH_FAL_T2V_PATH,
    GEMINI_OMNI_FLASH_12_FAL_EXTEND_PATH,
    GEMINI_OMNI_FLASH_12_FAL_UPSCALE_PATH,
} from '../geminiOmniFlashFal';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { getDurationsForModel, getResolutionsForModel } from '../../config/api.constants';

describe('convertGeminiOmniFlashFalPromptTags', () => {
    it('maps mixed strip slots to IMAGE_REF / VIDEO_REF by type index', () => {
        const strip = [
            { type: 'image' as const },
            { type: 'video' as const },
            { type: 'image' as const },
        ];
        expect(convertGeminiOmniFlashFalPromptTags('@1 walks through @2 with @3', strip)).toBe(
            '<IMAGE_REF_0> walks through <VIDEO_REF_0> with <IMAGE_REF_1>',
        );
    });

    it('accepts @图片N / @视频N / @imgN aliases for the same slot', () => {
        const strip = [{ type: 'image' as const }, { type: 'video' as const }];
        expect(convertGeminiOmniFlashFalPromptTags('@图片1 @视频2 @img1', strip)).toBe(
            '<IMAGE_REF_0> <VIDEO_REF_0> <IMAGE_REF_0>',
        );
    });

    it('falls back to N-1 when strip is empty', () => {
        expect(convertGeminiOmniFlashFalPromptTags('@img1 @视频2', [])).toBe(
            '<IMAGE_REF_0> <VIDEO_REF_1>',
        );
    });
});

describe('applyGeminiOmniFlashFalWorkflowModeChange', () => {
    it('clears 首尾帧 when leaving 常规生产', () => {
        expect(
            applyGeminiOmniFlashFalWorkflowModeChange(
                { veoFramesMode: true, geminiOmniFlashWorkflowMode: 't2v' },
                'r2v',
            ),
        ).toMatchObject({
            geminiOmniFlashWorkflowMode: 'r2v',
            veoFramesMode: false,
        });
    });

    it('maps legacy i2v selection to 常规生产', () => {
        expect(
            applyGeminiOmniFlashFalWorkflowModeChange({}, 'i2v').geminiOmniFlashWorkflowMode,
        ).toBe('t2v');
    });
});

describe('resolveGeminiOmniFlashFalWorkflowMode', () => {
    it('defaults to 常规生产 (t2v)', () => {
        expect(resolveGeminiOmniFlashFalWorkflowMode({})).toBe('t2v');
        expect(resolveGeminiOmniFlashFalWorkflowMode({ geminiOmniFlashWorkflowMode: 'r2v' })).toBe(
            'r2v',
        );
    });

    it('maps legacy 图生视频 i2v into 常规生产', () => {
        expect(
            resolveGeminiOmniFlashFalWorkflowMode({ geminiOmniFlashWorkflowMode: 'i2v' }),
        ).toBe('t2v');
    });
});

describe('resolveGeminiOmniFlashFalSubmitMode', () => {
    it('sends t2v for 常规生产 with text only', () => {
        expect(resolveGeminiOmniFlashFalSubmitMode('t2v', { imageCount: 0 })).toBe('t2v');
    });

    it('sends i2v for 常规生产 with a single image', () => {
        expect(resolveGeminiOmniFlashFalSubmitMode('t2v', { imageCount: 1 })).toBe('i2v');
        expect(resolveGeminiOmniFlashFalSubmitMode('i2v', { imageCount: 1 })).toBe('i2v');
    });

    it('sends r2v for 常规生产 with two or more character references', () => {
        expect(resolveGeminiOmniFlashFalSubmitMode('t2v', { imageCount: 2 })).toBe('r2v');
        expect(resolveGeminiOmniFlashFalSubmitMode('t2v', { imageCount: 7 })).toBe('r2v');
    });

    it('sends i2v for 首尾帧 even without default reference images', () => {
        expect(
            resolveGeminiOmniFlashFalSubmitMode('t2v', {
                imageCount: 0,
                framesMode: true,
                hasStart: true,
            }),
        ).toBe('i2v');
    });

    it('keeps 视频参考 / 编辑视频 unchanged', () => {
        expect(resolveGeminiOmniFlashFalSubmitMode('r2v', { imageCount: 0 })).toBe('r2v');
        expect(resolveGeminiOmniFlashFalSubmitMode('edit', { imageCount: 1 })).toBe('edit');
    });
});

describe('gemini omni flash fal helpers', () => {
    it('maps aspect / resolution / duration to Fal enums', () => {
        expect(resolveGeminiOmniFlashFalAspectRatio('9:16')).toBe('9:16');
        expect(resolveGeminiOmniFlashFalAspectRatio('Auto')).toBe('16:9');
        expect(resolveGeminiOmniFlashFalResolution('4K')).toBe('4k');
        expect(resolveGeminiOmniFlashFalResolution('1080P')).toBe('1080p');
        expect(clampGeminiOmniFlashFalDuration(2)).toBe(8);
        expect(clampGeminiOmniFlashFalDuration(12)).toBe(10);
        expect(clampGeminiOmniFlashFalDuration(5)).toBe(5);
    });

    it('uses Fal v1.1 endpoint ids', () => {
        expect(apiPathForGeminiOmniFlashFalMode('t2v')).toBe(GEMINI_OMNI_FLASH_FAL_T2V_PATH);
        expect(apiPathForGeminiOmniFlashFalMode('i2v')).toBe(GEMINI_OMNI_FLASH_FAL_I2V_PATH);
        expect(apiPathForGeminiOmniFlashFalMode('r2v')).toBe(GEMINI_OMNI_FLASH_FAL_R2V_PATH);
        expect(apiPathForGeminiOmniFlashFalMode('edit')).toBe(GEMINI_OMNI_FLASH_FAL_EDIT_PATH);
    });
});

describe('gemini omni flash 1.2 fal', () => {
    it('keeps 1.1 endpoints when the model id is omitted', () => {
        expect(apiPathForGeminiOmniFlashFalMode('extend')).toBe(GEMINI_OMNI_FLASH_12_FAL_EXTEND_PATH);
        expect(apiPathForGeminiOmniFlashFalMode('t2v', GEMINI_OMNI_FLASH_12_FAL_MODEL_ID)).toContain(
            '/v1.2/text-to-video',
        );
        expect(apiPathForGeminiOmniFlashFalMode('upscale', GEMINI_OMNI_FLASH_12_FAL_MODEL_ID)).toBe(
            GEMINI_OMNI_FLASH_12_FAL_UPSCALE_PATH,
        );
    });

    it('accepts extend and upscale only on the 1.2 model', () => {
        expect(
            resolveGeminiOmniFlashFalWorkflowMode(
                { geminiOmniFlashWorkflowMode: 'extend' },
                GEMINI_OMNI_FLASH_12_FAL_MODEL_ID,
            ),
        ).toBe('extend');
        expect(resolveGeminiOmniFlashFalWorkflowMode({ geminiOmniFlashWorkflowMode: 'upscale' })).toBe(
            't2v',
        );
        expect(
            applyGeminiOmniFlashFalWorkflowModeChange(
                { resolution: '360p', duration: '15s', veoFramesMode: true },
                'upscale',
                GEMINI_OMNI_FLASH_12_FAL_MODEL_ID,
            ),
        ).toMatchObject({
            geminiOmniFlashWorkflowMode: 'upscale',
            resolution: '1080p',
            veoFramesMode: false,
        });
        expect(
            applyGeminiOmniFlashFalWorkflowModeChange(
                { duration: '15s' },
                'extend',
                GEMINI_OMNI_FLASH_12_FAL_MODEL_ID,
            ).duration,
        ).toBe('10s');
    });

    it('clamps 1.2 duration and upscale resolution', () => {
        expect(clampGeminiOmniFlash12FalDuration(15)).toBe(15);
        expect(clampGeminiOmniFlash12FalDuration(16)).toBe(15);
        expect(clampGeminiOmniFlash12FalDuration(12, { mode: 'extend' })).toBe(10);
        expect(clampGeminiOmniFlash12FalDuration(12, { mode: 'i2v', hasEndImage: true })).toBe(10);
        expect(resolveGeminiOmniFlash12FalUpscaleResolution('360p')).toBe('1080p');
        expect(resolveGeminiOmniFlash12FalUpscaleResolution('4K')).toBe('4k');
        expect(geminiOmniFlashFalMaxRefImages(GEMINI_OMNI_FLASH_12_FAL_MODEL_ID)).toBe(10);
        expect(geminiOmniFlashFalMaxRefImages('gemini-omini-flash-fal')).toBe(7);
        expect(getDurationsForModel(GEMINI_OMNI_FLASH_12_FAL_MODEL_ID)).toContain('15s');
        expect(getDurationsForModel('gemini-omini-flash-fal')).not.toContain('15s');
        expect(getResolutionsForModel(GEMINI_OMNI_FLASH_12_FAL_MODEL_ID)).toEqual([
            '360p',
            '720p',
            '1080p',
            '4K',
        ]);
    });

    it('exposes extend and upscale on the 1.2 toolbar', () => {
        const params = resolveVideoToolbarParamOptions(GEMINI_OMNI_FLASH_12_FAL_MODEL_ID, {
            geminiOmniFlashWorkflowMode: 'upscale',
            ratio: '16:9',
            duration: '8s',
            resolution: '360p',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '视频参考',
            '编辑视频',
            '延长视频',
            '超分视频',
        ]);
        expect(params.resolutionOptions).toEqual(['720p', '1080p', '4K']);
        expect(params.showRatioSection).toBe(false);
        expect(params.showDurationSection).toBe(false);
        const extend = resolveVideoToolbarParamOptions(GEMINI_OMNI_FLASH_12_FAL_MODEL_ID, {
            geminiOmniFlashWorkflowMode: 'extend',
            duration: '8s',
            resolution: '720p',
        });
        expect(extend.durationOptions).toEqual([
            '3s',
            '4s',
            '5s',
            '6s',
            '7s',
            '8s',
            '9s',
            '10s',
        ]);
        expect(extend.showDurationSection).toBe(true);
        expect(extend.showRatioSection).toBe(false);
    });
});

describe('resolveVideoToolbarParamOptions gemini omni flash', () => {
    it('exposes 360p–4K resolution pills and 常规生产 as the merged mode', () => {
        const params = resolveVideoToolbarParamOptions('gemini-omini-flash-fal', {
            geminiOmniFlashWorkflowMode: 't2v',
            ratio: '16:9',
            duration: '8s',
            resolution: '720p',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '视频参考',
            '编辑视频',
        ]);
        expect(params.resolutionOptions).toEqual(['360p', '720p', '1080p', '4K']);
        expect(params.showResolutionSection).toBe(true);
        expect(params.modeLayout).toBe('pills');
        expect(params.ratioHint).toBe('一张图走图生，多图走角色参考');
    });
});
