import { describe, expect, it } from 'vitest';
import {
    buildPortraitTexturePrompt,
    DEFAULT_PORTRAIT_TEXTURE_SETTINGS,
    isPortraitTextureActive,
    normalizePortraitTextureSettings,
} from '../portraitTexture';

describe('portraitTexture', () => {
    it('treats only isActive true as armed', () => {
        expect(isPortraitTextureActive(undefined)).toBe(false);
        expect(isPortraitTextureActive({ isActive: false })).toBe(false);
        expect(isPortraitTextureActive({ isActive: true })).toBe(true);
    });

    it('fills defaults and rejects unknown档位', () => {
        expect(normalizePortraitTextureSettings(undefined)).toEqual(DEFAULT_PORTRAIT_TEXTURE_SETTINGS);
        expect(
            normalizePortraitTextureSettings({
                subject_scene_fusion: '深度融合',
                lighting_fusion: 'unknown',
                note: '眼神更亮',
                isActive: true,
            }),
        ).toMatchObject({
            subject_scene_fusion: '深度融合',
            lighting_fusion: '自然匹配',
            note: '眼神更亮',
            isActive: true,
        });
    });

    it('assembles default prompt with identity lock and recommended档位', () => {
        const prompt = buildPortraitTexturePrompt();
        expect(prompt).toContain('对参考图人像进行质感优化');
        expect(prompt).toContain('人景融合采用自然融合');
        expect(prompt).toContain('光影融合采用自然匹配');
        expect(prompt).toContain('皮肤采用自然肤质');
        expect(prompt).toContain('纹理采用自然纹理');
        expect(prompt).toContain('锐度采用标准清晰');
        expect(prompt).toContain('保持人物身份、年龄、脸型');
        expect(prompt).not.toContain('补充要求');
    });

    it('maps extreme档位 and optional note into concrete instructions', () => {
        const prompt = buildPortraitTexturePrompt({
            subject_scene_fusion: '深度融合',
            lighting_fusion: '氛围强化',
            skin_texture: '真实肌理',
            surface_texture: '颗粒质感',
            sharpness: '柔焦',
            note: '保留发丝飞白',
        });
        expect(prompt).toContain('补充要求：保留发丝飞白');
        expect(prompt).toContain('更深地融入环境光');
        expect(prompt).toContain('强化人物与场景的光影氛围');
        expect(prompt).toContain('强化真实肌理');
        expect(prompt).toContain('轻微胶片颗粒');
        expect(prompt).toContain('整体略柔');
        expect(prompt).toContain('不得出现文字与水印');
    });
});
