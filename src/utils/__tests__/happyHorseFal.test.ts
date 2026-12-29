import { describe, expect, it } from 'vitest';
import {
    convertHappyHorseFalPromptTags,
    applyHappyHorseFalWorkflowModeChange,
    resolveHappyHorseFalAspectRatio,
    resolveHappyHorseFalDuration,
    resolveHappyHorseFalResolution,
    resolveHappyHorseFalSubmitMode,
    resolveHappyHorseFalWorkflowMode,
    apiPathForHappyHorseFalMode,
    HAPPY_HORSE_FAL_EDIT_PATH,
    HAPPY_HORSE_FAL_I2V_PATH,
    HAPPY_HORSE_FAL_R2V_PATH,
    HAPPY_HORSE_FAL_T2V_PATH,
    HAPPY_HORSE_FAL_MODEL_ID,
    normalizeHappyHorseFalNodeSettings,
} from '../happyHorseFal';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { getVideoModelLogoUrl } from '../videoModelLogo';
import { shouldShowBrandModelLogo } from '../modelBrandLogoGate';

describe('convertHappyHorseFalPromptTags', () => {
    it('maps r2v slots to characterN by image index', () => {
        const strip = [{ type: 'image' as const }, { type: 'image' as const }];
        expect(convertHappyHorseFalPromptTags('@1 dances with @2', strip, 'r2v')).toBe(
            'character1 dances with character2',
        );
    });

    it('maps edit image slots to @ImageN and leaves video slots', () => {
        const strip = [
            { type: 'video' as const },
            { type: 'image' as const },
            { type: 'image' as const },
        ];
        expect(convertHappyHorseFalPromptTags('@1 keep @2 and @3', strip, 'edit')).toBe(
            '@1 keep @Image1 and @Image2',
        );
    });

    it('accepts @图片N / @imgN aliases', () => {
        const strip = [{ type: 'image' as const }];
        expect(convertHappyHorseFalPromptTags('@图片1 @img1', strip, 'r2v')).toBe(
            'character1 character1',
        );
        expect(convertHappyHorseFalPromptTags('@图片1', strip, 'edit')).toBe('@Image1');
    });
});

describe('happy horse fal helpers', () => {
    it('defaults workflow to 常规生产 and maps enums', () => {
        expect(resolveHappyHorseFalWorkflowMode({})).toBe('t2v');
        expect(resolveHappyHorseFalWorkflowMode({ happyHorseWorkflowMode: 'edit' })).toBe('edit');
        expect(resolveHappyHorseFalWorkflowMode({ happyHorseWorkflowMode: 'i2v' })).toBe('t2v');
        expect(applyHappyHorseFalWorkflowModeChange({ veoFramesMode: true }, 'i2v')).toMatchObject({
            happyHorseWorkflowMode: 't2v',
            veoFramesMode: false,
        });
        expect(applyHappyHorseFalWorkflowModeChange({ veoFramesMode: true }, 'r2v')).toMatchObject({
            happyHorseWorkflowMode: 'r2v',
            veoFramesMode: false,
        });
        expect(resolveHappyHorseFalAspectRatio('9:16')).toBe('9:16');
        expect(resolveHappyHorseFalAspectRatio('Auto')).toBe('16:9');
        expect(resolveHappyHorseFalAspectRatio('3:4')).toBe('3:4');
        expect(resolveHappyHorseFalDuration('5s')).toBe(5);
        expect(resolveHappyHorseFalDuration(2)).toBe(3);
        expect(resolveHappyHorseFalDuration(20)).toBe(15);
        expect(resolveHappyHorseFalResolution('720P')).toBe('720p');
        expect(resolveHappyHorseFalResolution('')).toBe('1080p');
        expect(apiPathForHappyHorseFalMode('t2v')).toBe(HAPPY_HORSE_FAL_T2V_PATH);
        expect(apiPathForHappyHorseFalMode('i2v')).toBe(HAPPY_HORSE_FAL_I2V_PATH);
        expect(apiPathForHappyHorseFalMode('r2v')).toBe(HAPPY_HORSE_FAL_R2V_PATH);
        expect(apiPathForHappyHorseFalMode('edit')).toBe(HAPPY_HORSE_FAL_EDIT_PATH);
    });

    it('normalizes invalid node settings', () => {
        const settings: Record<string, unknown> = {
            ratio: '21:9',
            duration: '30s',
            resolution: '4K',
            happyHorseWorkflowMode: 'extend',
        };
        normalizeHappyHorseFalNodeSettings(settings);
        expect(settings).toMatchObject({
            happyHorseWorkflowMode: 't2v',
            ratio: '16:9',
            duration: '5s',
            resolution: '1080p',
            happyHorseAudioSetting: 'auto',
        });
    });
});

describe('resolveHappyHorseFalSubmitMode', () => {
    it('sends t2v for 常规生产 with text only', () => {
        expect(resolveHappyHorseFalSubmitMode('t2v', 0)).toBe('t2v');
    });

    it('sends i2v for 常规生产 with a single image', () => {
        expect(resolveHappyHorseFalSubmitMode('t2v', 1)).toBe('i2v');
        expect(resolveHappyHorseFalSubmitMode('i2v', 1)).toBe('i2v');
    });

    it('sends r2v for 常规生产 with two or more character references', () => {
        expect(resolveHappyHorseFalSubmitMode('t2v', 2)).toBe('r2v');
        expect(resolveHappyHorseFalSubmitMode('t2v', 3)).toBe('r2v');
    });

    it('keeps 参考视频 / 视频剪辑 unchanged', () => {
        expect(resolveHappyHorseFalSubmitMode('r2v', 0)).toBe('r2v');
        expect(resolveHappyHorseFalSubmitMode('edit', 1)).toBe('edit');
    });
});

describe('resolveVideoToolbarParamOptions happy horse', () => {
    it('exposes 常规生产 / 参考视频 / 视频剪辑 and hides ratio/duration for edit', () => {
        const params = resolveVideoToolbarParamOptions(HAPPY_HORSE_FAL_MODEL_ID, {
            happyHorseWorkflowMode: 'edit',
            ratio: '16:9',
            duration: '5s',
            resolution: '1080p',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '参考视频',
            '视频剪辑',
        ]);
        expect(params.showRatioSection).toBe(false);
        expect(params.showDurationSection).toBe(false);
        expect(params.showResolutionSection).toBe(true);
        expect(params.durationHint).toBe('继承原片（最长 15 秒）');
    });

    it('treats legacy 图生视频 as 常规生产 and shows ratio', () => {
        const params = resolveVideoToolbarParamOptions(HAPPY_HORSE_FAL_MODEL_ID, {
            happyHorseWorkflowMode: 'i2v',
            ratio: '16:9',
            duration: '5s',
            resolution: '720p',
        });
        expect(params.grok15WorkflowMode).toBe('t2v');
        expect(params.showRatioSection).toBe(true);
        expect(params.showDurationSection).toBe(true);
        expect(params.ratioHint).toBe('一张图走图生，多图走角色参考');
    });
});

describe('happy horse display', () => {
    it('shows Alibaba brand logo like Wan', () => {
        expect(getVideoModelLogoUrl('happy-horse-fal', true)).toContain('qwen');
        expect(shouldShowBrandModelLogo('happy-horse-fal', { isHidden: false })).toBe(true);
    });
});
