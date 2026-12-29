import { describe, expect, it } from 'vitest';
import { prepareGenVideoModeChange as prepare, prepareGenVideoFramesChange as frames } from './prepareGenVideoModeChange';
import { listVideoGenModeOptions } from './prepareGenVideoModeChange';
import { resolveVideoToolbarParamOptions } from '../../../utils/genVideoSettingsParams';

it.each(['seedance-2.5-sdols', 'seedance-2-5-260628', 'seedance-2.5-fal', 'seedance-2.5-fal-draft', 'seedance-2.5-flash-fal'])(
    'keeps %s mode selection, constraints and source materials in sync', (model) => {
        const original = { ratio: '16:9', duration: '30s', resolution: '720p', seedanceMaterials: [{ type: 'video', url: 'source.mp4' }] };
        expect(listVideoGenModeOptions(model).map((item) => item.value)).toEqual(expect.arrayContaining(['auto', 'reference', 'edit', 'extend']));
        const edit = prepare(model, original, 'edit').settings;
        const controls = resolveVideoToolbarParamOptions(model, edit);
        expect(controls.customMode).toBe('edit');
        expect(controls.showRatioSection).toBe(false);
        expect(controls.showDurationSection).toBe(false);
        expect(edit.seedanceMaterials).toBe(original.seedanceMaterials);
        const extend = resolveVideoToolbarParamOptions(model, prepare(model, edit, 'extend').settings);
        expect(extend.showRatioSection).toBe(false);
        expect(extend.showDurationSection).toBe(true);
        const reference = resolveVideoToolbarParamOptions(model, prepare(model, edit, 'reference').settings);
        expect(reference.showRatioSection).toBe(true);
        expect(reference.showDurationSection).toBe(true);
        expect(reference.selectedDuration).toBe('30s');
        const auto = resolveVideoToolbarParamOptions(model, original);
        expect(auto.customMode).toBe('auto');
        expect(auto.showDurationSection).toBe(false);
    },
);

it('switches metaso workflows without dropping sources and preserves controls', () => {
    const original = { metasoFastMode: true, metasoContextIr: 'off', referenceImages: ['ref'], metasoBaseVideo: 'original.mp4' };
    const mixed = prepare('minimax-h3-metaso', original, 'mixed').settings;
    expect(mixed).toMatchObject({ ...original, veoFramesMode: true, metasoMixedReferences: true });
    const regeneration = prepare('minimax-h3-metaso', mixed, 'regeneration').settings;
    expect(regeneration).toMatchObject({ ...original, metasoRegenerationMode: 'task', resolution: '2K' });
    const reference = prepare('minimax-h3-metaso', regeneration, 'reference').settings;
    expect(reference).toMatchObject(original);
    expect(reference.metasoRegenerationMode).toBeUndefined();
    expect(reference.veoFramesMode).toBe(false);
});

describe('视频模式提交准备', () => {
    it('MiniMax 保留开关、分辨率、时长的记忆顺序且不修改输入', () => {
        const input = Object.freeze({ resolution: '1080p', duration: '10s', ratio: '4:3' });
        const result = prepare('minimax-h3-max-fal', input, 'director');
        expect(result.settings).toMatchObject({ h3MaxFalDirector: true, h3MaxFalTurbo: false, h3MaxFalCameraControls: false, h3MaxFalLipSync: false, h3MaxFalReframe: false, ratio: '16:9', veoFramesMode: false });
        expect(result.memoryUpdates).toEqual([{ h3MaxFalTurbo: false, h3MaxFalDirector: true, h3MaxFalReferenceDirector: false, h3MaxFalCameraControls: false, h3MaxFalLipSync: false, h3MaxFalReframe: false }, { videoResolution: '1080p' }, { videoDuration: 10 }]);
        expect(input.ratio).toBe('4:3');
        expect(prepare('minimax-h3-max-fal', { ratio: '1:1' }, 'director').settings.ratio).toBe('1:1');
    });
    it('MiniMax 未知模式回到参考并清除 Turbo 与导演开关', () => {
        expect(prepare('minimax-h3-max-fal', { h3MaxFalTurbo: true }, 'unknown').settings).toMatchObject({ h3MaxFalTurbo: false, h3MaxFalDirector: false, h3MaxFalCameraControls: false, h3MaxFalLipSync: false, h3MaxFalReframe: false, veoFramesMode: false });
        expect(prepare('minimax-h3-max-fal', { h3MaxFalDirector: true, resolution: '1080P' }, 'camera').settings).toMatchObject({
            h3MaxFalCameraControls: true, h3MaxFalDirector: false, h3MaxFalTurbo: false, h3MaxFalLipSync: false, h3MaxFalReframe: false, resolution: '1080P',
        });
        expect(prepare('minimax-h3-max-fal', { resolution: '768P' }, 'lipsync').settings).toMatchObject({
            h3MaxFalLipSync: true, h3MaxFalCameraControls: false, h3MaxFalDirector: false, h3MaxFalTurbo: false, h3MaxFalReframe: false, veoFramesMode: false,
        });
        expect(prepare('minimax-h3-max-fal', { ratio: '9:21', resolution: '1080P' }, 'reframe').settings).toMatchObject({
            h3MaxFalReframe: true, h3MaxFalLipSync: false, ratio: '9:21', resolution: '1080P', veoFramesMode: false,
        });
        expect(prepare('minimax-h3-max-fal', { h3MaxFalReframe: true, ratio: '9:21', resolution: '1080P' }, 'reference').settings).toMatchObject({
            h3MaxFalReframe: false, ratio: '16:9', resolution: '768P',
        });
    });
    it('Grok 只保存分辨率，不额外记忆时长', () => {
        const result = prepare('grok-1.5-video', { resolution: '720p', duration: '10s' }, 't2v');
        expect(result.memoryUpdates).toEqual([{ videoResolution: result.settings.resolution }]);
        expect(prepare('grok-1.5-video-fal', { resolution: '720p', duration: '10s' }, 'r2v').settings)
            .toMatchObject({ grok15WorkflowMode: 'r2v' });
        expect(prepare('grok-imagine-video-fal', { resolution: '720p', duration: '10s' }, 'edit').settings)
            .toMatchObject({ grok15WorkflowMode: 'edit', resolution: '720p' });
        expect(prepare('grok-imagine-video-fal', { resolution: '720p', duration: '15s' }, 'extend').settings)
            .toMatchObject({ grok15WorkflowMode: 'extend', duration: '10s' });
    });
    it('Gemini 与 Kling 工作流不额外保存模型记忆', () => {
        for (const model of ['gemini-omini-flash-fal', 'kling-native-4k-fal', 'kling-o3-fal', 'kling-o3-standard-fal', 'kling-o1-fal', 'kling-o1-standard-fal', 'flux-3-fal', 'happy-horse-fal']) {
            expect(prepare(model, { resolution: '720p', duration: '5s' }, 't2v').memoryUpdates).toEqual([]);
        }
        expect(prepare('happy-horse-fal', { happyHorseWorkflowMode: 'i2v' }, 'i2v').settings)
            .toMatchObject({ happyHorseWorkflowMode: 't2v' });
    });
    it('普通首尾帧沿用分辨率和时长保存顺序', () => {
        const result = frames('unknown', { resolution: '1080p', duration: '5s' }, 'frames');
        expect(result.settings.veoFramesMode).toBe(true);
        expect(result.memoryUpdates).toEqual([{ videoResolution: '1080p' }, { videoDuration: 5 }]);
        expect(prepare('unknown', { resolution: '1080p', duration: '5s' }, 'frames')).toEqual(result);
    });
    it('保留旧字符串时长转换规则，不为非字符串字段新增记忆', () => {
        expect(frames('unknown', { duration: '自适应' }, 'reference').memoryUpdates[0].videoDuration).toBeNaN();
        expect(frames('unknown', { duration: 5, resolution: 720 }, 'reference').memoryUpdates).toEqual([]);
    });
});
