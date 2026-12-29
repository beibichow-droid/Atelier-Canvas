import { describe, expect, it } from 'vitest';
import {
    KLING_V4_FAL_EDIT_PATH,
    KLING_V4_FAL_I2V_PATH,
    KLING_V4_FAL_MODEL_ID,
    KLING_V4_FAL_R2V_PATH,
    KLING_V4_FAL_T2V_PATH,
    apiPathForKlingV4FalMode,
    applyKlingV4FalWorkflowModeChange,
    convertKlingV4FalPromptTags,
    klingV4FalWorkflowAcceptsConnectedVideo,
    normalizeKlingV4FalNodeSettings,
    resolveKlingV4FalAspectRatio,
    resolveKlingV4FalDuration,
    resolveKlingV4FalSubmitMode,
    resolveKlingV4FalWorkflowMode,
} from '../klingV4Fal';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { resolveKlingVideoFalModelId } from '../klingVideoFal';

describe('kling v4 fal', () => {
    it('maps prompt slots to @Image / @Video', () => {
        const strip = [{ type: 'video' as const }, { type: 'image' as const }];
        expect(convertKlingV4FalPromptTags('@视频1 换上 @图片2', strip, 'r2v')).toBe(
            '@Video1 换上 @Image1',
        );
        expect(convertKlingV4FalPromptTags('@1 stays', [], 't2v')).toBe('@1 stays');
    });

    it('picks endpoints from connected images', () => {
        expect(resolveKlingV4FalSubmitMode('t2v', 0)).toBe('t2v');
        expect(resolveKlingV4FalSubmitMode('t2v', 1)).toBe('i2v');
        expect(resolveKlingV4FalSubmitMode('t2v', 2)).toBe('r2v');
        expect(resolveKlingV4FalSubmitMode('edit', 0)).toBe('edit');
        expect(apiPathForKlingV4FalMode('i2v')).toBe(KLING_V4_FAL_I2V_PATH);
        expect(apiPathForKlingV4FalMode('r2v')).toBe(KLING_V4_FAL_R2V_PATH);
        expect(apiPathForKlingV4FalMode('edit')).toBe(KLING_V4_FAL_EDIT_PATH);
        expect(apiPathForKlingV4FalMode('t2v')).toBe(KLING_V4_FAL_T2V_PATH);
    });

    it('clamps duration and maps Auto only for reference-to-video', () => {
        expect(resolveKlingV4FalDuration('31s')).toBe(30);
        expect(resolveKlingV4FalDuration('2s')).toBe(3);
        expect(resolveKlingV4FalAspectRatio('Auto', 't2v')).toBe('16:9');
        expect(resolveKlingV4FalAspectRatio('Auto', 'r2v')).toBe('auto');
        expect(resolveKlingV4FalAspectRatio('21:9', 't2v')).toBe('21:9');
    });

    it('accepts video on reference and edit, and is not a v2/v3 Fal id', () => {
        expect(klingV4FalWorkflowAcceptsConnectedVideo(resolveKlingV4FalWorkflowMode({}))).toBe(false);
        expect(klingV4FalWorkflowAcceptsConnectedVideo('r2v')).toBe(true);
        expect(klingV4FalWorkflowAcceptsConnectedVideo('edit')).toBe(true);
        expect(resolveKlingVideoFalModelId(KLING_V4_FAL_MODEL_ID)).toBeNull();
        expect(resolveKlingVideoFalModelId('kling/v4/text-to-video')).toBeNull();
    });

    it('normalizes settings and exposes the three workflows', () => {
        const settings: Record<string, unknown> = {
            ratio: '4:3',
            duration: '2s',
            resolution: '720',
        };
        normalizeKlingV4FalNodeSettings(settings);
        expect(settings).toMatchObject({
            klingV4FalWorkflowMode: 't2v',
            ratio: '16:9',
            duration: '5s',
            resolution: '720p',
        });
        expect(applyKlingV4FalWorkflowModeChange(settings, 'i2v').klingV4FalWorkflowMode).toBe('t2v');
        const params = resolveVideoToolbarParamOptions(KLING_V4_FAL_MODEL_ID, {
            klingV4FalWorkflowMode: 'edit',
            ratio: '16:9',
            duration: '8s',
            resolution: '1080p',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '参考生视频',
            '视频编辑',
        ]);
        expect(params.showRatioSection).toBe(false);
        expect(params.showDurationSection).toBe(true);
        expect(params.showResolutionSection).toBe(true);
        expect(params.ratioHint).toContain('@Video1');
    });
});
