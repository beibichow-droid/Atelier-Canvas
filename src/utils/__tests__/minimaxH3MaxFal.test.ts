import { describe, expect, it } from 'vitest';
import {
    apiPathForMiniMaxH3MaxFal,
    applyMiniMaxH3MaxFalGenUiMode,
    buildMiniMaxH3MaxFalDefaultReferencePrompt,
    convertMiniMaxH3MaxFalPromptTags,
    MINIMAX_H3_MAX_FAL_I2V_PATH,
    MINIMAX_H3_MAX_FAL_R2V_PATH,
    MINIMAX_H3_MAX_FAL_T2V_PATH,
    MINIMAX_H3_MAX_FAL_TURBO_T2V_PATH,
    MINIMAX_H3_MAX_FAL_TURBO_I2V_PATH,
    MINIMAX_H3_MAX_FAL_CAMERA_PATH,
    MINIMAX_H3_MAX_FAL_DIRECTOR_PATH,
    MINIMAX_H3_MAX_FAL_LIPSYNC_PATH,
    MINIMAX_H3_MAX_FAL_REFRAME_PATH,
    MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY,
    MINIMAX_H3_MAX_FAL_CAMERA_PRESETS,
    addMiniMaxH3MaxFalCameraKeyframe,
    applyMiniMaxH3MaxFalCameraPreset,
    interpolateMiniMaxH3MaxFalCameraPose,
    normalizeMiniMaxH3MaxFalCameraTrajectory,
    resolveMiniMaxH3MaxFalCameraHoldEnd,
    resolveMiniMaxH3MaxFalCameraPresetId,
    resolveMiniMaxH3MaxFalResolution,
    sanitizeMiniMaxH3MaxFalCameraTrajectory,
    miniMaxH3MaxFalPromptHasReferenceLabels,
    resolveMiniMaxH3MaxFalAspectRatio,
    resolveMiniMaxH3MaxFalGenUiMode,
    resolveMiniMaxH3MaxFalMode,
    shouldFitMiniMaxH3MaxFalReferenceImages,
} from '../minimaxH3MaxFal';
import { getVideoGenModeLabels, resolveVideoToolbarParamOptions } from '../genVideoSettingsParams';

describe('convertMiniMaxH3MaxFalPromptTags', () => {
    it('maps mixed strip slots to Image / Video / Audio by type index', () => {
        const strip = [
            { type: 'image' as const },
            { type: 'video' as const },
            { type: 'audio' as const },
            { type: 'image' as const },
        ];
        expect(convertMiniMaxH3MaxFalPromptTags('@1 walks with @2 and @3 near @4', strip)).toBe(
            'Image 1 walks with Video 1 and Audio 1 near Image 2',
        );
    });

    it('accepts @图片N / @视频N / @imgN aliases for the same slot', () => {
        const strip = [{ type: 'image' as const }, { type: 'video' as const }];
        expect(convertMiniMaxH3MaxFalPromptTags('@图片1 @视频2 @img1', strip)).toBe(
            'Image 1 Video 1 Image 1',
        );
    });

    it('converts expanded 图片N / 视频N labels from the canvas strip', () => {
        const strip = [{ type: 'image' as const }, { type: 'video' as const }];
        expect(convertMiniMaxH3MaxFalPromptTags('图片1 与 视频2 一起走', strip)).toBe(
            'Image 1 与 Video 1 一起走',
        );
    });

    it('falls back to N when strip is empty', () => {
        expect(convertMiniMaxH3MaxFalPromptTags('@img1 @视频2 @音频3', [])).toBe(
            'Image 1 Video 2 Audio 3',
        );
    });
});

describe('resolveMiniMaxH3MaxFalMode', () => {
    it('sends t2v when 全能参考 has no media', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: false,
                hasStartFrame: false,
                hasReferenceImage: false,
            }),
        ).toBe('t2v');
    });

    it('sends r2v for 全能参考 with images, videos, or audio', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: false,
                hasStartFrame: false,
                hasReferenceImage: true,
                imageCount: 1,
            }),
        ).toBe('r2v');
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: false,
                hasStartFrame: false,
                hasReferenceImage: false,
                videoCount: 1,
            }),
        ).toBe('r2v');
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: false,
                hasStartFrame: false,
                hasReferenceImage: false,
                imageCount: 1,
                audioCount: 1,
            }),
        ).toBe('r2v');
    });

    it('sends i2v for 首尾帧', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: true,
                hasStartFrame: true,
                hasReferenceImage: false,
            }),
        ).toBe('i2v');
    });

    it('sends turbo-i2v when Turbo has a reference image, otherwise turbo t2v', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: false,
                hasStartFrame: false,
                hasReferenceImage: true,
                imageCount: 1,
                turbo: true,
            }),
        ).toBe('turbo-i2v');
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: false,
                hasStartFrame: false,
                hasReferenceImage: false,
                turbo: true,
            }),
        ).toBe('turbo');
    });

    it('sends camera even when frames or references exist', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: true,
                hasStartFrame: true,
                hasReferenceImage: true,
                imageCount: 2,
                turbo: true,
                camera: true,
            }),
        ).toBe('camera');
    });

    it('sends reframe even when frames or references exist', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: true,
                hasStartFrame: true,
                hasReferenceImage: true,
                imageCount: 1,
                videoCount: 1,
                turbo: true,
                reframe: true,
            }),
        ).toBe('reframe');
    });

    it('sends lipsync even when frames or references exist', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: true,
                hasStartFrame: true,
                hasReferenceImage: true,
                imageCount: 1,
                audioCount: 1,
                turbo: true,
                lipsync: true,
            }),
        ).toBe('lipsync');
    });

    it('sends director even when frames or references exist', () => {
        expect(
            resolveMiniMaxH3MaxFalMode({
                veoFramesMode: true,
                hasStartFrame: true,
                hasReferenceImage: true,
                imageCount: 2,
                turbo: true,
                director: true,
            }),
        ).toBe('director');
    });
});

describe('minimax h3 max fal helpers', () => {
    it('maps Auto to 16:9 for t2v and adaptive for r2v', () => {
        expect(resolveMiniMaxH3MaxFalAspectRatio('Auto')).toBe('16:9');
        expect(resolveMiniMaxH3MaxFalAspectRatio('Auto', 't2v')).toBe('16:9');
        expect(resolveMiniMaxH3MaxFalAspectRatio('Auto', 'r2v')).toBe('adaptive');
        expect(resolveMiniMaxH3MaxFalAspectRatio('9:16', 'r2v')).toBe('9:16');
    });

    it('letterbox only for i2v / turbo-i2v with a concrete ratio', () => {
        expect(shouldFitMiniMaxH3MaxFalReferenceImages('16:9', 'i2v')).toBe(true);
        expect(shouldFitMiniMaxH3MaxFalReferenceImages('16:9', 'turbo-i2v')).toBe(true);
        expect(shouldFitMiniMaxH3MaxFalReferenceImages('16:9', 'r2v')).toBe(false);
        expect(shouldFitMiniMaxH3MaxFalReferenceImages('Auto', 'i2v')).toBe(false);
    });

    it('uses Fal text / image / reference / turbo endpoints', () => {
        expect(apiPathForMiniMaxH3MaxFal('t2v')).toBe(MINIMAX_H3_MAX_FAL_T2V_PATH);
        expect(apiPathForMiniMaxH3MaxFal('i2v')).toBe(MINIMAX_H3_MAX_FAL_I2V_PATH);
        expect(apiPathForMiniMaxH3MaxFal('r2v')).toBe(MINIMAX_H3_MAX_FAL_R2V_PATH);
        expect(apiPathForMiniMaxH3MaxFal('turbo')).toBe(MINIMAX_H3_MAX_FAL_TURBO_T2V_PATH);
        expect(apiPathForMiniMaxH3MaxFal('turbo-i2v')).toBe(MINIMAX_H3_MAX_FAL_TURBO_I2V_PATH);
        expect(apiPathForMiniMaxH3MaxFal('director')).toBe(MINIMAX_H3_MAX_FAL_DIRECTOR_PATH);
        expect(apiPathForMiniMaxH3MaxFal('camera')).toBe(MINIMAX_H3_MAX_FAL_CAMERA_PATH);
        expect(apiPathForMiniMaxH3MaxFal('lipsync')).toBe(MINIMAX_H3_MAX_FAL_LIPSYNC_PATH);
        expect(apiPathForMiniMaxH3MaxFal('reframe')).toBe(MINIMAX_H3_MAX_FAL_REFRAME_PATH);
    });

    it('allows 1080P for camera-controls and reframe, and 2K for lipsync', () => {
        expect(resolveMiniMaxH3MaxFalResolution('1080P')).toBe('768P');
        expect(resolveMiniMaxH3MaxFalResolution('1080P', 'camera')).toBe('1080P');
        expect(resolveMiniMaxH3MaxFalResolution('480P', 'camera')).toBe('480P');
        expect(resolveMiniMaxH3MaxFalResolution('2K', 'lipsync')).toBe('2K');
        expect(resolveMiniMaxH3MaxFalResolution('1080P', 'lipsync')).toBe('1080P');
        expect(resolveMiniMaxH3MaxFalResolution('2K', 'camera')).toBe('768P');
        expect(resolveMiniMaxH3MaxFalResolution('1080P', 'reframe')).toBe('1080P');
        expect(resolveMiniMaxH3MaxFalResolution('2K', 'reframe')).toBe('768P');
        expect(resolveMiniMaxH3MaxFalAspectRatio('9:21', 'reframe')).toBe('9:21');
        expect(resolveMiniMaxH3MaxFalAspectRatio('Auto', 'reframe')).toBe('16:9');
    });

    it('sanitizes camera keyframes and falls back to the still default path', () => {
        expect(sanitizeMiniMaxH3MaxFalCameraTrajectory([])).toEqual(
            MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY,
        );
        expect(
            sanitizeMiniMaxH3MaxFalCameraTrajectory([
                { time: 1.4, azimuth: 45, elevation: 120, distance: 0 },
                { time: -1, azimuth: 0, elevation: 0, distance: 2 },
            ]),
        ).toEqual([
            { time: 0, azimuth: 0, elevation: 0, distance: 2 },
            { time: 1, azimuth: 45, elevation: 90, distance: 1 },
        ]);
    });

    it('rewrites duplicate keyframe times so they strictly increase', () => {
        const frames = sanitizeMiniMaxH3MaxFalCameraTrajectory([
            { time: 1, azimuth: 0, elevation: 0, distance: 1 },
            { time: 1, azimuth: 90, elevation: 0, distance: 1 },
            { time: 1, azimuth: 180, elevation: 0, distance: 1 },
        ]);
        expect(frames.map((f) => f.time)).toEqual([0, 0.5, 1]);
        for (let i = 1; i < frames.length; i++) {
            expect(frames[i].time).toBeGreaterThan(frames[i - 1].time);
        }
        const added = addMiniMaxH3MaxFalCameraKeyframe(frames, 1);
        expect(added).toHaveLength(4);
        for (let i = 1; i < added.length; i++) {
            expect(added[i].time).toBeGreaterThan(added[i - 1].time);
        }
    });

    it('treats Turbo Auto ratio as 16:9 like t2v', () => {
        expect(resolveMiniMaxH3MaxFalAspectRatio('Auto', 'turbo')).toBe('16:9');
        expect(resolveMiniMaxH3MaxFalAspectRatio('9:16', 'turbo')).toBe('9:16');
    });

    it('keeps 生成方式 Turbo exclusive with 首尾帧', () => {
        const turbo = applyMiniMaxH3MaxFalGenUiMode({ veoFramesMode: true }, 'turbo');
        expect(resolveMiniMaxH3MaxFalGenUiMode(turbo)).toBe('turbo');
        expect(turbo.veoFramesMode).toBe(false);
        expect(turbo.h3MaxFalTurbo).toBe(true);
        const frames = applyMiniMaxH3MaxFalGenUiMode(turbo, 'frames');
        expect(resolveMiniMaxH3MaxFalGenUiMode(frames)).toBe('frames');
        expect(frames.h3MaxFalTurbo).toBe(false);
        expect(frames.veoFramesMode).toBe(true);
        const director = applyMiniMaxH3MaxFalGenUiMode(frames, 'director');
        expect(resolveMiniMaxH3MaxFalGenUiMode(director)).toBe('director');
        expect(director.veoFramesMode).toBe(false);
        expect(director.h3MaxFalTurbo).toBe(false);
        expect(director.h3MaxFalDirector).toBe(true);
        expect(director.ratio).toBe('16:9');
        const camera = applyMiniMaxH3MaxFalGenUiMode(director, 'camera');
        expect(resolveMiniMaxH3MaxFalGenUiMode(camera)).toBe('camera');
        expect(camera.veoFramesMode).toBe(false);
        expect(camera.h3MaxFalTurbo).toBe(false);
        expect(camera.h3MaxFalDirector).toBe(false);
        expect(camera.h3MaxFalCameraControls).toBe(true);
        expect(camera.h3MaxFalCameraTrajectory).toEqual(MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY);
        const lipsync = applyMiniMaxH3MaxFalGenUiMode(camera, 'lipsync');
        expect(resolveMiniMaxH3MaxFalGenUiMode(lipsync)).toBe('lipsync');
        expect(lipsync.h3MaxFalCameraControls).toBe(false);
        expect(lipsync.h3MaxFalLipSync).toBe(true);
        const lipsync1080 = applyMiniMaxH3MaxFalGenUiMode(
            { h3MaxFalCameraControls: true, resolution: '1080P' },
            'lipsync',
        );
        expect(lipsync1080.resolution).toBe('1080P');
        expect(applyMiniMaxH3MaxFalGenUiMode({ h3MaxFalLipSync: true, resolution: '2K' }, 'camera').resolution).toBe(
            '768P',
        );
        expect(applyMiniMaxH3MaxFalGenUiMode({ h3MaxFalLipSync: true, resolution: '2K' }, 'reference').resolution).toBe(
            '768P',
        );
        const reframe = applyMiniMaxH3MaxFalGenUiMode(
            { ratio: 'Auto', resolution: '2K', h3MaxFalTurbo: true },
            'reframe',
        );
        expect(resolveMiniMaxH3MaxFalGenUiMode(reframe)).toBe('reframe');
        expect(reframe.h3MaxFalReframe).toBe(true);
        expect(reframe.h3MaxFalTurbo).toBe(false);
        expect(reframe.ratio).toBe('16:9');
        expect(reframe.resolution).toBe('768P');
        expect(
            applyMiniMaxH3MaxFalGenUiMode({ h3MaxFalReframe: true, ratio: '9:21', resolution: '1080P' }, 'turbo')
                .ratio,
        ).toBe('16:9');
        const refDirector = applyMiniMaxH3MaxFalGenUiMode(
            { ratio: '21:9', resolution: '544p', h3MaxFalDirector: true },
            'ref-director',
        );
        expect(resolveMiniMaxH3MaxFalGenUiMode(refDirector)).toBe('ref-director');
        expect(refDirector.h3MaxFalReferenceDirector).toBe(true);
        expect(refDirector.h3MaxFalDirector).toBe(false);
        expect(refDirector.ratio).toBe('16:9');
        expect(refDirector.resolution).toBe('544P');
        expect(
            applyMiniMaxH3MaxFalGenUiMode(
                { h3MaxFalReferenceDirector: true, resolution: '1440P' },
                'reference',
            ).resolution,
        ).toBe('768P');
        expect(
            applyMiniMaxH3MaxFalGenUiMode(
                { h3MaxFalReferenceDirector: true, resolution: '1080P' },
                'camera',
            ).resolution,
        ).toBe('1080P');
        expect(
            applyMiniMaxH3MaxFalGenUiMode(
                { h3MaxFalReferenceDirector: true, resolution: '1440P' },
                'ref-director',
            ).resolution,
        ).toBe('1440P');
    });

    it('maps official Fal presets onto the last-1s hold window', () => {
        expect(MINIMAX_H3_MAX_FAL_CAMERA_PRESETS.map((p) => p.id)).toEqual([
            'dolly_in',
            'dolly_out',
            'spiral_in',
            'crane_up',
            'orbit_360_right',
            'orbit_360_left',
            'half_orbit_right',
            'half_orbit_left',
            'high_orbit_right',
            'low_orbit_right',
            'orbit_360_spiral_in',
            'swing',
        ]);
        expect(resolveMiniMaxH3MaxFalCameraHoldEnd(5)).toBe(0.8);
        const dolly = applyMiniMaxH3MaxFalCameraPreset('dolly_in', 5);
        expect(dolly).toEqual([
            { time: 0, azimuth: 0, elevation: 0, distance: 1 },
            { time: 0.8, azimuth: 0, elevation: 0, distance: 0.35 },
        ]);
        expect(resolveMiniMaxH3MaxFalCameraPresetId(dolly, 5)).toBe('dolly_in');
        const stretched = normalizeMiniMaxH3MaxFalCameraTrajectory(
            MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY,
            5,
        );
        expect(stretched.map((f) => f.time)).toEqual([0, 0.8]);
        const mid = interpolateMiniMaxH3MaxFalCameraPose(dolly, 0.4);
        expect(mid.distance).toBeCloseTo(0.675, 5);
    });

    it('builds default Image / Video / Audio labels', () => {
        expect(buildMiniMaxH3MaxFalDefaultReferencePrompt(2, 1, 1)).toBe(
            'Image 1. Image 2. Video 1. Audio 1. ',
        );
        expect(miniMaxH3MaxFalPromptHasReferenceLabels('Keep Image 1 consistent')).toBe(true);
        expect(miniMaxH3MaxFalPromptHasReferenceLabels('just a walk in the garden')).toBe(false);
    });
});

describe('resolveVideoToolbarParamOptions minimax h3 max fal', () => {
    it('uses 全能参考 like Seedance and keeps duration / resolution pills', () => {
        expect(getVideoGenModeLabels('minimax-h3-max-fal')).toEqual({
            frames: '首尾帧',
            reference: '全能参考',
        });
        const params = resolveVideoToolbarParamOptions('minimax-h3-max-fal', {
            ratio: 'Auto',
            duration: '5s',
            resolution: '768P',
        });
        expect(params.showGenMode).toBe(true);
        expect(params.modeLabels?.reference).toBe('全能参考');
        expect(params.resolutionOptions).toEqual(['768P', '480P']);
        expect(params.ratioHint).toContain('参考图、视频与音频');
        const turboParams = resolveVideoToolbarParamOptions('minimax-h3-max-fal', {
            ratio: '16:9',
            duration: '7s',
            resolution: '768P',
            h3MaxFalTurbo: true,
        });
        expect(turboParams.framesMode).toBe(false);
        expect(turboParams.ratioHint).toContain('图生');
        expect(turboParams.durationOptions).toContain('15s');
        const directorParams = resolveVideoToolbarParamOptions('minimax-h3-max-fal', {
            ratio: '21:9',
            duration: '7s',
            resolution: '768P',
            h3MaxFalDirector: true,
        });
        expect(directorParams.showDurationSection).toBe(false);
        expect(directorParams.framesMode).toBe(false);
        expect(directorParams.ratioHint).toContain('实时导演');
        const cameraParams = resolveVideoToolbarParamOptions('minimax-h3-max-fal', {
            ratio: '16:9',
            duration: '7s',
            resolution: '1080P',
            h3MaxFalCameraControls: true,
        });
        expect(cameraParams.showRatioSection).toBe(false);
        expect(cameraParams.framesMode).toBe(false);
        expect(cameraParams.resolutionOptions).toEqual(['768P', '480P', '1080P']);
        expect(cameraParams.selectedResolution).toBe('1080P');
        expect(cameraParams.ratioHint).toContain('相机控制');
        const lipsyncParams = resolveVideoToolbarParamOptions('minimax-h3-max-fal', {
            ratio: '16:9',
            duration: '7s',
            resolution: '2K',
            h3MaxFalLipSync: true,
        });
        expect(lipsyncParams.showRatioSection).toBe(false);
        expect(lipsyncParams.showDurationSection).toBe(false);
        expect(lipsyncParams.framesMode).toBe(false);
        expect(lipsyncParams.resolutionOptions).toEqual(['768P', '480P', '1080P', '2K']);
        expect(lipsyncParams.selectedResolution).toBe('2K');
        expect(lipsyncParams.ratioHint).toContain('口型同步');
        const reframeParams = resolveVideoToolbarParamOptions('minimax-h3-max-fal', {
            ratio: '9:21',
            duration: '7s',
            resolution: '1080P',
            h3MaxFalReframe: true,
        });
        expect(reframeParams.showRatioSection).toBe(true);
        expect(reframeParams.showDurationSection).toBe(false);
        expect(reframeParams.framesMode).toBe(false);
        expect(reframeParams.resolutionOptions).toEqual(['768P', '480P', '1080P']);
        expect(reframeParams.selectedResolution).toBe('1080P');
        expect(reframeParams.ratioHint).toContain('画幅扩展');
        const refDirectorParams = resolveVideoToolbarParamOptions('minimax-h3-max-fal', {
            ratio: '9:16',
            duration: '7s',
            resolution: '1440P',
            h3MaxFalReferenceDirector: true,
        });
        expect(refDirectorParams.showRatioSection).toBe(true);
        expect(refDirectorParams.showDurationSection).toBe(false);
        expect(refDirectorParams.framesMode).toBe(false);
        expect(refDirectorParams.resolutionOptions).toEqual(['768P', '480P', '544P', '640P', '704P', '1080P', '1440P']);
        expect(refDirectorParams.selectedResolution).toBe('1440P');
        expect(refDirectorParams.ratioHint).toContain('参考导演');
    });
});
