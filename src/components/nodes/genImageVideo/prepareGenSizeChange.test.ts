import { describe, expect, it } from 'vitest';
import { prepareGenRatioChange, prepareGptImageSizeChange } from './prepareGenSizeChange';

const node = Object.freeze({ x: 10, y: 20, width: 250, height: 250, settings: Object.freeze({
    ratio: '1:1', hasCustomSize: true, savedNodeWidth: 400, savedNodeHeight: 500,
    previewActualSize: '旧尺寸', previewSize: '旧预览', imageSize: '旧图片', promptExtend: true,
}) });

describe('生成尺寸提交快照', () => {
    it('空态变尺保持水平中心与底边，清除自定义框但保留普通比例的预览信息', () => {
        const result = prepareGenRatioChange(node, false, '16:9');
        expect(result.geometryChanged).toBe(true);
        expect(result.updates.x! + result.updates.width! / 2).toBe(node.x + node.width / 2);
        expect(result.updates.y! + result.updates.height!).toBe(node.y + node.height);
        expect(result.updates.settings).toMatchObject({ ratio: '16:9', hasCustomSize: undefined, previewActualSize: '旧尺寸', promptExtend: true });
        expect(node.settings.hasCustomSize).toBe(true);
    });
    it('已有媒体时只改参数，不修改实际几何与尺寸缓存', () => {
        const result = prepareGptImageSizeChange(node, true, { ratio: '9:16' });
        expect(result.geometryChanged).toBe(false);
        expect(result.updates).not.toHaveProperty('width');
        expect(result.updates.settings).toMatchObject({ ratio: '9:16', hasCustomSize: true, previewSize: '旧预览' });
    });
    it('相同尺寸仍清除自定义框标志，但不启动变尺动画', () => {
        const result = prepareGenRatioChange(node, false, '1:1');
        expect(result.geometryChanged).toBe(false);
        expect(result.updates.settings.savedNodeWidth).toBeUndefined();
    });
    it('自适应与非法比例保留原框和自定义尺寸信息', () => {
        for (const ratio of ['Auto', '自适应', '', 'invalid']) {
            const result = prepareGenRatioChange(node, false, ratio);
            expect(result.geometryChanged).toBe(false);
            expect(result.updates).not.toHaveProperty('width');
            expect(result.updates.settings.hasCustomSize).toBe(true);
        }
    });
    it('GPT 仅分辨率变更也清理过时预览尺寸，但不使用旧比例改框', () => {
        const result = prepareGptImageSizeChange(node, false, { gptImage2Resolution: '2K' });
        expect(result.geometryChanged).toBe(false);
        expect(result.updates).not.toHaveProperty('width');
        for (const key of ['previewActualSize', 'previewSize', 'imageSize']) expect(result.updates.settings).not.toHaveProperty(key);
        expect(result.updates.settings.hasCustomSize).toBe(true);
    });
    it('质量修改保留尺寸缓存，自定义尺寸优先于比例且不修改输入', () => {
        expect(prepareGptImageSizeChange(node, false, { gptImageQuality: 'high' }).updates.settings.previewSize).toBe('旧预览');
        const patch = Object.freeze({ gptImage2CustomSize: '1024x2048', ratio: '16:9' });
        const result = prepareGptImageSizeChange(node, false, patch);
        expect(result.updates.height!).toBeGreaterThan(result.updates.width!);
        expect(patch.ratio).toBe('16:9');
        expect(node.settings.previewSize).toBe('旧预览');
    });
    it('空自定义尺寸保持空值规则，不回退到后续比例', () => {
        const result = prepareGptImageSizeChange(node, false, { gptImage2CustomSize: '', ratio: '16:9' });
        expect(result.geometryChanged).toBe(false);
        expect(result.updates).not.toHaveProperty('width');
        expect(result.updates.settings).not.toHaveProperty('previewSize');
    });
});