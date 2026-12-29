import { describe, expect, it } from 'vitest';
import {
    buildWaveSpeedGroundingConstraint,
    buildWaveSpeedMultiAngleFallbackPrompt,
    JIMENG_DEFAULT_POSE,
    JIMENG_FRONT_VIEW,
    legacyScaleToWaveSpeedDistance,
    matchJimengPreset,
    normalizeJimengYaw,
    normalizeWaveSpeedMultiAngleConfig,
    toJimengViewControl,
    toWaveSpeedMultiAngleParams,
} from '../qwenMultiangleCamera';

describe('qiaodomayi / 即梦多角度映射', () => {
    it('主体模式水平角取反：右转主体 = 相机绕左，再归一成即梦 yaw', () => {
        const config = {
            rotation: 45,
            tilt: -30,
            scale: 1,
            isActive: true,
            viewMode: 'subject' as const,
            angleProtocol: 'wavespeed-v1' as const,
        };
        expect(toWaveSpeedMultiAngleParams(config)).toEqual({
            horizontal_angle: -45,
            vertical_angle: -30,
            distance: 1,
        });
        expect(toJimengViewControl(config)).toEqual({ yaw: 315, pitch: -30 });
        expect(matchJimengPreset(315, -30)?.key).toBe('bottom-left');
    });

    it('摄像头模式按面板旋转原样发送，并映射为即梦 yaw/pitch', () => {
        const config = {
            rotation: 45,
            tilt: 30,
            scale: 2,
            isActive: true,
            viewMode: 'camera' as const,
            angleProtocol: 'wavespeed-v1' as const,
        };
        expect(toWaveSpeedMultiAngleParams(config)).toEqual({
            horizontal_angle: 45,
            vertical_angle: 30,
            distance: 2,
        });
        expect(toJimengViewControl(config)).toEqual({ yaw: 45, pitch: 30 });
        expect(matchJimengPreset(45, 30)?.zh).toBe('右上');
    });

    it('限制为面板控件的有效参数域，负角归一到即梦 0–360', () => {
        expect(toWaveSpeedMultiAngleParams({
            rotation: 270,
            tilt: 100,
            scale: 9,
            isActive: true,
            viewMode: 'camera',
            angleProtocol: 'wavespeed-v1',
        })).toEqual({
            horizontal_angle: -90,
            vertical_angle: 60,
            distance: 2,
        });
        expect(toJimengViewControl({
            rotation: 270,
            tilt: 100,
            scale: 9,
            isActive: true,
            viewMode: 'camera',
            angleProtocol: 'wavespeed-v1',
        })).toEqual({ yaw: 270, pitch: 60 });
    });

    it('迁移旧版反向的连续 zoom 与广角开关', () => {
        expect(legacyScaleToWaveSpeedDistance(0.65)).toBe(2);
        expect(legacyScaleToWaveSpeedDistance(1)).toBe(1);
        expect(legacyScaleToWaveSpeedDistance(1.8)).toBe(0);
        expect(normalizeWaveSpeedMultiAngleConfig({
            rotation: 315,
            tilt: 0,
            scale: 1.8,
            isActive: false,
        })).toMatchObject({
            rotation: -45,
            tilt: 0,
            scale: 0,
            viewMode: 'subject',
            angleProtocol: 'wavespeed-v1',
        });
    });

    it('主体模式命中即梦九宫格：45° / 30° → 左上 yaw 315 / pitch 30', () => {
        const config = {
            rotation: 45,
            tilt: 30,
            scale: 1,
            isActive: true,
            viewMode: 'subject' as const,
            angleProtocol: 'wavespeed-v1' as const,
        };
        expect(toJimengViewControl(config)).toEqual({ yaw: 315, pitch: 30 });
        expect(matchJimengPreset(315, 30)?.zh).toBe('左上');
        const prompt = buildWaveSpeedMultiAngleFallbackPrompt(config);
        expect(prompt).toContain('view_control yaw 315°');
        expect(prompt).toContain('view_control pitch 30°');
        expect(prompt).toContain('preset top-left (左上 / upper-left high angle)');
        expect(prompt).toContain('yaw 0 is the original front view and increases clockwise');
    });

    it('摄像头默认机位就是即梦三分之四侧俯视 60/35', () => {
        const config = {
            rotation: JIMENG_DEFAULT_POSE.yaw,
            tilt: JIMENG_DEFAULT_POSE.pitch,
            scale: 1,
            isActive: true,
            viewMode: 'camera' as const,
            angleProtocol: 'wavespeed-v1' as const,
        };
        expect(toJimengViewControl(config)).toEqual({ yaw: 60, pitch: 35 });
        expect(matchJimengPreset(60, 35)).toBeUndefined();
        expect(buildWaveSpeedMultiAngleFallbackPrompt(config)).toContain('view_control yaw 60°');
        expect(buildWaveSpeedMultiAngleFallbackPrompt(config)).toContain('view_control pitch 35°');
    });

    it('正视位 (0,0) 命中 front 预设', () => {
        expect(toJimengViewControl({
            rotation: 0,
            tilt: 0,
            scale: 1,
            isActive: true,
            viewMode: 'camera',
            angleProtocol: 'wavespeed-v1',
        })).toEqual(JIMENG_FRONT_VIEW);
        expect(matchJimengPreset(0, 0)?.key).toBe('front');
    });

    it('回退提示和结构化请求使用同一组即梦参数', () => {
        const prompt = buildWaveSpeedMultiAngleFallbackPrompt({
            rotation: -41,
            tilt: 17,
            scale: 1,
            isActive: true,
            viewMode: 'subject',
            angleProtocol: 'wavespeed-v1',
        });
        expect(toJimengViewControl({
            rotation: -41,
            tilt: 17,
            scale: 1,
            isActive: true,
            viewMode: 'subject',
            angleProtocol: 'wavespeed-v1',
        })).toEqual({ yaw: 41, pitch: 17 });
        expect(prompt).toContain('view_control yaw 41°');
        expect(prompt).toContain('view_control pitch 17°');
        expect(prompt).toContain('distance 1 (medium shot)');
        expect(prompt).toContain('do not keep the original camera viewpoint');
        expect(prompt).toContain('keep the subject physically grounded');
        expect(prompt).toContain('do not levitate, hover, or lift the subject');
    });

    it('主体模式面板旋转 16°、倾斜 27° 时请求发送 -16° / 27°，提示词走 yaw 344°', () => {
        const config = {
            rotation: 16,
            tilt: 27,
            scale: 1,
            isActive: true,
            viewMode: 'subject' as const,
            angleProtocol: 'wavespeed-v1' as const,
        };
        expect(toWaveSpeedMultiAngleParams(config)).toEqual({
            horizontal_angle: -16,
            vertical_angle: 27,
            distance: 1,
        });
        expect(toJimengViewControl(config)).toEqual({ yaw: 344, pitch: 27 });
        expect(buildWaveSpeedMultiAngleFallbackPrompt(config)).toContain('view_control yaw 344°');
        expect(buildWaveSpeedMultiAngleFallbackPrompt(config)).toContain('view_control pitch 27°');
        expect(buildWaveSpeedMultiAngleFallbackPrompt(config)).toContain('elevated grounding');
    });

    it('高俯视时追加更强的接地约束，避免主体浮空', () => {
        expect(buildWaveSpeedGroundingConstraint(59)).toContain('high-angle grounding');
        expect(buildWaveSpeedGroundingConstraint(59)).toContain('visible contact patch');
        expect(buildWaveSpeedGroundingConstraint(27)).toContain('elevated grounding');
        expect(buildWaveSpeedGroundingConstraint(-22)).toContain('low-angle grounding');
        const prompt = buildWaveSpeedMultiAngleFallbackPrompt({
            rotation: -18,
            tilt: 59,
            scale: 0,
            isActive: true,
            viewMode: 'camera',
            angleProtocol: 'wavespeed-v1',
        });
        expect(prompt).toContain('rephotograph the same scene from this camera orbit');
        expect(prompt).toContain('high-angle grounding');
        expect(prompt).toContain('do not restage the subject onto a new empty background');
        expect(normalizeJimengYaw(-18)).toBe(342);
    });

    it('主体九宫格其余预设：俯视 / 右视 / 左视', () => {
        expect(toJimengViewControl({
            rotation: 0,
            tilt: 60,
            scale: 1,
            isActive: true,
            viewMode: 'subject',
            angleProtocol: 'wavespeed-v1',
        })).toEqual({ yaw: 0, pitch: 60 });
        expect(matchJimengPreset(0, 60)?.zh).toBe('俯视');

        expect(toJimengViewControl({
            rotation: -90,
            tilt: 0,
            scale: 1,
            isActive: true,
            viewMode: 'subject',
            angleProtocol: 'wavespeed-v1',
        })).toEqual({ yaw: 90, pitch: 0 });
        expect(matchJimengPreset(90, 0)?.zh).toBe('右视');

        expect(toJimengViewControl({
            rotation: 90,
            tilt: 0,
            scale: 1,
            isActive: true,
            viewMode: 'subject',
            angleProtocol: 'wavespeed-v1',
        })).toEqual({ yaw: 270, pitch: 0 });
        expect(matchJimengPreset(270, 0)?.zh).toBe('左视');
    });
});
