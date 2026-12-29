import { describe, expect, it } from 'vitest';
import { RUNNINGHUB_MODELS, getRunningHubToolModel, listRunningHubTools } from './runningHubModels';
import { resolveRunningHubToolResolution, runningHubOutputSize, runningHubToolResolutions } from '../components/nodes/runningHub/RunningHubToolFields';
import { LAYER_SPLIT_RH_MODEL_ID, layerSplitCredentialModelId, normalizeLayerSplitChannel } from '../utils/layerSplit';

describe('RunningHub 放大 / 增强 / 分层工具', () => {
    it('放大与分层模型标记为工具，不当作绘画或视频生成模型', () => {
        expect(listRunningHubTools('imageUpscale').length).toBeGreaterThan(0);
        expect(listRunningHubTools('videoUpscale').length).toBeGreaterThan(0);
        expect(listRunningHubTools('layer').length).toBeGreaterThan(0);
        for (const model of RUNNINGHUB_MODELS.filter(item => item.tool)) expect(getRunningHubToolModel(model.id)).toBe(model.tool);
        const nano = RUNNINGHUB_MODELS.find(item => item.label === 'Nano Banana Pro' && item.variant === '官方版')!;
        expect(getRunningHubToolModel(nano.id)).toBeUndefined();
    });

    it('按输出宽高放大的视频模型：档位换算为同比例偶数宽高', () => {
        const astra = listRunningHubTools('videoUpscale').find(item => item.label === 'Topaz Video Astra')!;
        expect(runningHubToolResolutions(astra)).toEqual(['720P', '1080P', '2K', '4K']);
        expect(resolveRunningHubToolResolution(astra, '')).toBe('1080P');
        expect(runningHubOutputSize('1080P', { w: 1280, h: 720 })).toEqual({ outputWidth: 1920, outputHeight: 1080 });
        expect(runningHubOutputSize('4K', { w: 720, h: 1280 })).toEqual({ outputWidth: 2160, outputHeight: 3840 });
    });

    it('拆分图层新增 RunningHub 渠道', () => {
        expect(normalizeLayerSplitChannel('runninghub')).toBe('runninghub');
        expect(layerSplitCredentialModelId('runninghub')).toBe(LAYER_SPLIT_RH_MODEL_ID);
        expect(getRunningHubToolModel(LAYER_SPLIT_RH_MODEL_ID)).toBe('layer');
    });
});
