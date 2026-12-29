import { describe, expect, it } from 'vitest';
import {
    convertKlingNative4kFalPromptTags,
    applyKlingNative4kFalWorkflowModeChange,
    resolveKlingNative4kFalAspectRatio,
    resolveKlingNative4kFalDuration,
    resolveKlingNative4kFalSubmitMode,
    resolveKlingNative4kFalWorkflowMode,
    apiPathForKlingNative4kFalMode,
    apiPathForKlingO1FalMode,
    apiPathForKlingO3FalMode,
    buildKlingNative4kFalElements,
    isKlingO1FalFamily,
    isKlingO3FalFamily,
    resolveKlingO3FalVariant,
    KLING_NATIVE_4K_FAL_EDIT_PATH,
    KLING_NATIVE_4K_FAL_I2V_PATH,
    KLING_NATIVE_4K_FAL_R2V_PATH,
    KLING_NATIVE_4K_FAL_T2V_PATH,
    KLING_NATIVE_4K_FAL_V2V_REF_PATH,
    KLING_NATIVE_4K_FAL_MODEL_ID,
    KLING_O3_FAL_EDIT_PATH,
    KLING_O3_FAL_I2V_PATH,
    KLING_O3_FAL_MODEL_ID,
    KLING_O3_FAL_R2V_PATH,
    KLING_O3_FAL_T2V_PATH,
    KLING_O3_FAL_V2V_REF_PATH,
    KLING_O3_STANDARD_FAL_EDIT_PATH,
    KLING_O3_STANDARD_FAL_I2V_PATH,
    KLING_O3_STANDARD_FAL_MODEL_ID,
    KLING_O3_STANDARD_FAL_R2V_PATH,
    KLING_O3_STANDARD_FAL_T2V_PATH,
    KLING_O3_STANDARD_FAL_V2V_REF_PATH,
    KLING_O1_FAL_EDIT_PATH,
    KLING_O1_FAL_I2V_PATH,
    KLING_O1_FAL_MODEL_ID,
    KLING_O1_FAL_R2V_PATH,
    KLING_O1_FAL_V2V_REF_PATH,
    KLING_O1_STANDARD_FAL_EDIT_PATH,
    KLING_O1_STANDARD_FAL_I2V_PATH,
    KLING_O1_STANDARD_FAL_MODEL_ID,
    KLING_O1_STANDARD_FAL_R2V_PATH,
    KLING_O1_STANDARD_FAL_V2V_REF_PATH,
} from '../klingNative4kFal';
import { getDurationsForModel, getResolutionsForModel, isKlingO1Model, isKlingOmniVideoModel } from '../../config/api.constants';
import { resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';
import { resolveKlingVideoFalModelId } from '../klingVideoFal';
import { shouldWrapLongModePills } from '../../components/UI/GenVideoSettingsPopover';

describe('convertKlingNative4kFalPromptTags', () => {
    it('maps mixed strip slots to @ImageN / @VideoN by type index', () => {
        const strip = [
            { type: 'image' as const },
            { type: 'video' as const },
            { type: 'image' as const },
        ];
        expect(convertKlingNative4kFalPromptTags('@1 walks through @2 with @3', strip)).toBe(
            '@Image1 walks through @Video1 with @Image2',
        );
    });

    it('accepts @图片N / @视频N / @imgN aliases for the same slot', () => {
        const strip = [{ type: 'image' as const }, { type: 'video' as const }];
        expect(convertKlingNative4kFalPromptTags('@图片1 @视频2 @img1', strip)).toBe(
            '@Image1 @Video1 @Image1',
        );
    });

    it('maps image slots to @ElementN when imageAsElement is set', () => {
        const strip = [{ type: 'image' as const }, { type: 'image' as const }];
        expect(
            convertKlingNative4kFalPromptTags('@图片1 talks to @图片2', strip, { imageAsElement: true }),
        ).toBe('@Element1 talks to @Element2');
    });

    it('fills required reference_image_urls when building elements', () => {
        expect(buildKlingNative4kFalElements(['https://a.png', 'https://b.png'])).toEqual([
            { frontal_image_url: 'https://a.png', reference_image_urls: ['https://a.png'] },
            { frontal_image_url: 'https://b.png', reference_image_urls: ['https://b.png'] },
        ]);
    });

    it('falls back to N when strip is empty', () => {
        expect(convertKlingNative4kFalPromptTags('@img1 @视频2', [])).toBe('@Image1 @Video2');
    });
});

describe('applyKlingNative4kFalWorkflowModeChange', () => {
    it('clears 首尾帧 when leaving 常规生产', () => {
        expect(
            applyKlingNative4kFalWorkflowModeChange(
                { veoFramesMode: true, klingNative4kWorkflowMode: 't2v' },
                'r2v',
            ),
        ).toMatchObject({
            klingNative4kWorkflowMode: 'r2v',
            veoFramesMode: false,
        });
    });

    it('maps legacy i2v selection to 常规生产', () => {
        expect(applyKlingNative4kFalWorkflowModeChange({}, 'i2v').klingNative4kWorkflowMode).toBe(
            't2v',
        );
    });
});

describe('resolveKlingNative4kFalWorkflowMode', () => {
    it('defaults to 常规生产 (t2v)', () => {
        expect(resolveKlingNative4kFalWorkflowMode({})).toBe('t2v');
        expect(resolveKlingNative4kFalWorkflowMode({ klingNative4kWorkflowMode: 'r2v' })).toBe(
            'r2v',
        );
        expect(resolveKlingNative4kFalWorkflowMode({ klingNative4kWorkflowMode: 'v2v-ref' })).toBe(
            'v2v-ref',
        );
    });

    it('maps legacy 图生视频 i2v into 常规生产', () => {
        expect(resolveKlingNative4kFalWorkflowMode({ klingNative4kWorkflowMode: 'i2v' })).toBe(
            't2v',
        );
    });
});

describe('resolveKlingNative4kFalSubmitMode', () => {
    it('sends t2v for 常规生产 with text only', () => {
        expect(resolveKlingNative4kFalSubmitMode('t2v', { imageCount: 0 })).toBe('t2v');
    });

    it('sends i2v for 常规生产 with a single image', () => {
        expect(resolveKlingNative4kFalSubmitMode('t2v', { imageCount: 1 })).toBe('i2v');
        expect(resolveKlingNative4kFalSubmitMode('i2v', { imageCount: 1 })).toBe('i2v');
    });

    it('sends r2v for 常规生产 with two or more character references', () => {
        expect(resolveKlingNative4kFalSubmitMode('t2v', { imageCount: 2 })).toBe('r2v');
        expect(resolveKlingNative4kFalSubmitMode('t2v', { imageCount: 3 })).toBe('r2v');
    });

    it('sends i2v for 首尾帧 even without default reference images', () => {
        expect(
            resolveKlingNative4kFalSubmitMode('t2v', {
                imageCount: 0,
                framesMode: true,
                hasStart: true,
            }),
        ).toBe('i2v');
    });

    it('keeps 视频参考 / 编辑 / 视频转视频参考 unchanged', () => {
        expect(resolveKlingNative4kFalSubmitMode('r2v', { imageCount: 0 })).toBe('r2v');
        expect(resolveKlingNative4kFalSubmitMode('edit', { imageCount: 1 })).toBe('edit');
        expect(resolveKlingNative4kFalSubmitMode('v2v-ref', { imageCount: 0 })).toBe('v2v-ref');
    });
});

describe('kling native 4k fal helpers', () => {
    it('maps aspect / duration to Fal enums', () => {
        expect(resolveKlingNative4kFalAspectRatio('9:16')).toBe('9:16');
        expect(resolveKlingNative4kFalAspectRatio('Auto')).toBe('16:9');
        expect(resolveKlingNative4kFalAspectRatio('Auto', 'v2v-ref')).toBe('auto');
        expect(resolveKlingNative4kFalAspectRatio('1:1')).toBe('1:1');
        expect(resolveKlingNative4kFalDuration('5s')).toBe('5');
        expect(resolveKlingNative4kFalDuration(2)).toBe('3');
        expect(resolveKlingNative4kFalDuration(20)).toBe('15');
        expect(resolveKlingNative4kFalDuration(12, { maxSec: 10 })).toBe('10');
    });

    it('uses Fal o3/4k endpoint ids', () => {
        expect(apiPathForKlingNative4kFalMode('t2v')).toBe(KLING_NATIVE_4K_FAL_T2V_PATH);
        expect(apiPathForKlingNative4kFalMode('i2v')).toBe(KLING_NATIVE_4K_FAL_I2V_PATH);
        expect(apiPathForKlingNative4kFalMode('r2v')).toBe(KLING_NATIVE_4K_FAL_R2V_PATH);
        expect(apiPathForKlingNative4kFalMode('edit')).toBe(KLING_NATIVE_4K_FAL_EDIT_PATH);
        expect(apiPathForKlingNative4kFalMode('v2v-ref')).toBe(KLING_NATIVE_4K_FAL_V2V_REF_PATH);
    });

    it('is not swallowed by existing Kling Fal id resolver', () => {
        expect(resolveKlingVideoFalModelId(KLING_NATIVE_4K_FAL_MODEL_ID)).toBeNull();
        expect(resolveKlingVideoFalModelId(KLING_O3_FAL_MODEL_ID)).toBeNull();
        expect(resolveKlingVideoFalModelId(KLING_O3_STANDARD_FAL_MODEL_ID)).toBeNull();
        expect(resolveKlingVideoFalModelId(KLING_O1_FAL_MODEL_ID)).toBeNull();
        expect(resolveKlingVideoFalModelId(KLING_O1_STANDARD_FAL_MODEL_ID)).toBeNull();
        expect(resolveKlingVideoFalModelId('kling-video/o3/pro')).toBeNull();
        expect(resolveKlingVideoFalModelId('kling-video/o3/standard')).toBeNull();
        expect(resolveKlingVideoFalModelId('kling-video/o1')).toBeNull();
    });

    it('maps Standard / Omni Pro / Native 4K onto shared family helpers', () => {
        expect(isKlingO3FalFamily(KLING_O3_STANDARD_FAL_MODEL_ID)).toBe(true);
        expect(isKlingO3FalFamily(KLING_O3_FAL_MODEL_ID)).toBe(true);
        expect(isKlingO3FalFamily(KLING_NATIVE_4K_FAL_MODEL_ID)).toBe(true);
        expect(isKlingO3FalFamily(KLING_O1_FAL_MODEL_ID)).toBe(true);
        expect(isKlingO3FalFamily(KLING_O1_STANDARD_FAL_MODEL_ID)).toBe(true);
        expect(isKlingO1FalFamily(KLING_O1_FAL_MODEL_ID)).toBe(true);
        expect(isKlingO1FalFamily(KLING_O3_FAL_MODEL_ID)).toBe(false);
        expect(isKlingO1Model(KLING_O1_FAL_MODEL_ID)).toBe(false);
        expect(isKlingOmniVideoModel(KLING_O1_STANDARD_FAL_MODEL_ID)).toBe(false);
        expect(getDurationsForModel(KLING_O1_FAL_MODEL_ID)).toEqual([
            '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s',
        ]);
        expect(getResolutionsForModel(KLING_O1_FAL_MODEL_ID)).toEqual([]);
        expect(getDurationsForModel(KLING_O3_FAL_MODEL_ID)).toContain('15s');
        expect(resolveKlingO3FalVariant(KLING_O3_STANDARD_FAL_MODEL_ID)).toBe('standard');
        expect(resolveKlingO3FalVariant(KLING_O3_FAL_MODEL_ID)).toBe('pro');
        expect(resolveKlingO3FalVariant(KLING_NATIVE_4K_FAL_MODEL_ID)).toBe('4k');
        expect(resolveKlingO3FalVariant(KLING_O1_FAL_MODEL_ID)).toBe('o1-pro');
        expect(resolveKlingO3FalVariant(KLING_O1_STANDARD_FAL_MODEL_ID)).toBe('o1-standard');
        expect(apiPathForKlingO3FalMode('t2v', 'standard')).toBe(KLING_O3_STANDARD_FAL_T2V_PATH);
        expect(apiPathForKlingO3FalMode('i2v', 'standard')).toBe(KLING_O3_STANDARD_FAL_I2V_PATH);
        expect(apiPathForKlingO3FalMode('r2v', 'standard')).toBe(KLING_O3_STANDARD_FAL_R2V_PATH);
        expect(apiPathForKlingO3FalMode('edit', 'standard')).toBe(KLING_O3_STANDARD_FAL_EDIT_PATH);
        expect(apiPathForKlingO3FalMode('v2v-ref', 'standard')).toBe(KLING_O3_STANDARD_FAL_V2V_REF_PATH);
        expect(apiPathForKlingO3FalMode('t2v', 'pro')).toBe(KLING_O3_FAL_T2V_PATH);
        expect(apiPathForKlingO3FalMode('i2v', 'pro')).toBe(KLING_O3_FAL_I2V_PATH);
        expect(apiPathForKlingO3FalMode('r2v', 'pro')).toBe(KLING_O3_FAL_R2V_PATH);
        expect(apiPathForKlingO3FalMode('edit', 'pro')).toBe(KLING_O3_FAL_EDIT_PATH);
        expect(apiPathForKlingO3FalMode('v2v-ref', 'pro')).toBe(KLING_O3_FAL_V2V_REF_PATH);
        expect(apiPathForKlingO3FalMode('t2v', '4k')).toBe(KLING_NATIVE_4K_FAL_T2V_PATH);
        expect(apiPathForKlingO3FalMode('i2v', 'o1-pro')).toBe(KLING_O1_FAL_I2V_PATH);
        expect(apiPathForKlingO3FalMode('r2v', 'o1-pro')).toBe(KLING_O1_FAL_R2V_PATH);
        expect(apiPathForKlingO3FalMode('edit', 'o1-pro')).toBe(KLING_O1_FAL_EDIT_PATH);
        expect(apiPathForKlingO3FalMode('v2v-ref', 'o1-pro')).toBe(KLING_O1_FAL_V2V_REF_PATH);
        expect(apiPathForKlingO3FalMode('t2v', 'o1-standard')).toBe(KLING_O1_STANDARD_FAL_I2V_PATH);
        expect(apiPathForKlingO1FalMode('i2v', 'o1-standard')).toBe(KLING_O1_STANDARD_FAL_I2V_PATH);
        expect(apiPathForKlingO1FalMode('r2v', 'o1-standard')).toBe(KLING_O1_STANDARD_FAL_R2V_PATH);
        expect(apiPathForKlingO1FalMode('edit', 'o1-standard')).toBe(KLING_O1_STANDARD_FAL_EDIT_PATH);
        expect(apiPathForKlingO1FalMode('v2v-ref', 'o1-standard')).toBe(KLING_O1_STANDARD_FAL_V2V_REF_PATH);
    });
});

describe('resolveVideoToolbarParamOptions kling native 4k', () => {
    it('exposes four workflow modes and hides resolution (native 4K)', () => {
        const params = resolveVideoToolbarParamOptions(KLING_NATIVE_4K_FAL_MODEL_ID, {
            klingNative4kWorkflowMode: 't2v',
            ratio: '16:9',
            duration: '5s',
        });
        expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
            '常规生产',
            '视频参考',
            '视频编辑',
            '转视频参考',
        ]);
        expect(params.showResolutionSection).toBe(false);
        expect(params.modeLayout).toBe('pills');
        expect(params.ratioHint).toBe('一张图走图生，多图走角色参考');
        expect(shouldWrapLongModePills(params.modeLayout, params.grok15ModeOptions)).toBe(false);
    });

    it('reuses the same workflow UI for Kling O1 / O3 Fal variants', () => {
        for (const modelId of [
            KLING_O3_FAL_MODEL_ID,
            KLING_O3_STANDARD_FAL_MODEL_ID,
            KLING_O1_FAL_MODEL_ID,
            KLING_O1_STANDARD_FAL_MODEL_ID,
        ]) {
            const params = resolveVideoToolbarParamOptions(modelId, {
                klingNative4kWorkflowMode: 't2v',
                ratio: '16:9',
                duration: '5s',
            });
            expect(params.grok15ModeOptions.map((o) => o.label)).toEqual([
                '常规生产',
                '视频参考',
                '视频编辑',
                '转视频参考',
            ]);
            expect(params.showResolutionSection).toBe(false);
            expect(params.ratioHint).toBe(
                modelId === KLING_O1_FAL_MODEL_ID || modelId === KLING_O1_STANDARD_FAL_MODEL_ID
                    ? '一张图走图生，多图走角色参考；需连接参考图或首帧'
                    : '一张图走图生，多图走角色参考',
            );
        }
    });
});
