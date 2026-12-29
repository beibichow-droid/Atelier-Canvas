import { describe, expect, it } from 'vitest';
import { prepareGenVideoResolutionChange as resolution, prepareGenVideoDurationChange as duration } from './prepareGenVideoParamChange';

describe('视频参数提交准备', () => {
    it('Wan 专属清晰度不覆盖通用字段，记忆仍按原序写入', () => {
        const input = Object.freeze({ resolution: 'old', duration: '5s' });
        const result = resolution('wan-2.6', input, '1080P', 'wan26Resolution');
        expect(result.settings).toEqual({ resolution: 'old', duration: '5s', wan26Resolution: '1080P' });
        expect(result.memoryUpdates).toEqual([{ videoResolution: '1080P', resolution: '1080P' }, { videoDuration: 5 }]);
    });
    it.each(['seedance-2.5-fal', 'seedance-2.5-sdols'])('%s 参考视频保留所选时长并更新记忆', (model) => {
        const result = duration(model, { duration: '自适应', seedanceMaterials: [{ type: 'video' }] }, '10s');
        expect(result.settings.duration).toBe('10s');
        expect(result.memoryUpdates).toEqual([{ videoDuration: 10 }]);
    });
    it('显式 -1 和无效时长保持各自旧记忆行为', () => {
        expect(duration('unknown', {}, '-1').memoryUpdates).toEqual([{ videoDuration: -1 }]);
        expect(duration('unknown', {}, '自适应').memoryUpdates).toEqual([{ videoDuration: -1 }]);
        expect(duration('unknown', {}, 'invalid').memoryUpdates).toEqual([]);
    });
    it('Vidu 8 秒校正分辨率后按时长、分辨率顺序记忆', () => {
        const result = duration('vidu-2.0', { resolution: 'invalid', duration: '4s' }, '8s');
        expect(result.settings.resolution).toBe('720p');
        expect(result.memoryUpdates).toEqual([{ videoDuration: 8 }, { videoResolution: '720p' }]);
    });
    it('未改变分辨率不额外保存，且不修改输入', () => {
        const input = Object.freeze({ resolution: '720p', duration: '5s' });
        expect(duration('unknown', input, '10s').memoryUpdates).toEqual([{ videoDuration: 10 }]);
        expect(input.duration).toBe('5s');
    });
    it('清晰度分支保留原有字符串时长解析，不与时长命令混同', () => {
        expect(resolution('unknown', { duration: '自适应' }, '720p', 'resolution').memoryUpdates[1].videoDuration).toBeNaN();
        expect(resolution('unknown', { duration: 5 }, '720p', 'resolution').memoryUpdates).toEqual([{ videoResolution: '720p', resolution: '720p' }]);
    });
});
