import { describe, expect, it } from 'vitest';
import { normalizeRepairBox, resizeRepairBox, parseRepairPlan, repairLayerPrompt, repairCrop, isRepairImageModel, newRepairLayer, repairPreviewLayers, repairImageControls, type RepairProject, type RepairBoxHandle } from './cutoutRepair';
import { repairFillPrompt, parseRepairScene } from './repairWorkflow';
import type { ApiConfig } from '../../config/api.types';

describe('repair plan and geometry', () => {
    it('binds semantic planning to existing targets and rejects partial or invented target IDs', () => {
        const layers = [newRepairLayer([.1,.2,.4,.8], '角色'), newRepairLayer([.6,.3,.9,.7], '道具')];
        const payload = { targets: [{ id: 2, description: '保留道具花纹' }, { id: 1, description: '保留蓝眼睛和手指' }], background: '补全墙面与桌沿，保留笔筒' };
        expect(parseRepairScene(JSON.stringify(payload), layers, true)).toEqual({ targets: [{ ...layers[0], description: '保留蓝眼睛和手指' }, { ...layers[1], description: '保留道具花纹' }], background: payload.background });
        for (const bad of [{ ...payload, targets: [payload.targets[0]] }, { ...payload, targets: [payload.targets[0], payload.targets[0]] }, { ...payload, background: '' }, null]) {
            expect(() => parseRepairScene(JSON.stringify(bad), layers, true)).toThrow('完整的抠补计划');
        }
        expect(layers[0].description).toBe('');
    });
    it('resizes all eight handles while preserving the opposite edges and input box', () => {
        const box: [number, number, number, number] = [.2, .3, .7, .8];
        for (const handle of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as RepairBoxHandle[]) {
            const result = resizeRepairBox(box, handle, { x: .5, y: .6 });
            expect(result).toEqual([handle.includes('w') ? .5 : .2, handle.includes('n') ? .6 : .3,
                handle.includes('e') ? .5 : .7, handle.includes('s') ? .6 : .8]);
        }
        expect(box).toEqual([.2, .3, .7, .8]);
        expect(resizeRepairBox(box, 'nw', { x: -2, y: -1 })).toEqual([0, 0, .7, .8]);
        expect(resizeRepairBox(box, 'se', { x: 2, y: 3 })).toEqual([.2, .3, 1, 1]);
        expect(resizeRepairBox(box, 'nw', { x: 1, y: 1 })).toEqual([.695, .795, .7, .8]);
        expect(resizeRepairBox(box, 'se', { x: 0, y: 0 })[2]).toBeCloseTo(.205);
    });
    it('uses canvas resolution and quality choices and clamps unsupported values when models change', () => {
        const fast = repairImageControls('gpt-image-2.5-flare-fal', { imageResolution: '4k', imageQuality: 'max' });
        expect(fast.resolutions).toEqual(['1K', '2K', '4K']);
        expect(fast.resolution).toBe('4K');
        expect(fast.quality).toBe('max');
        expect(fast.qualityOptions.map(option => option.value)).toEqual(['auto', 'max', 'xhigh', 'high', 'medium', 'low']);
        const legacy = repairImageControls('gpt-image-2-fal', { imageResolution: 'invalid', imageQuality: 'max' });
        expect(legacy.resolution).toBe('2K');
        expect(legacy.quality).toBe('high');
        expect(legacy.qualityOptions.some(option => option.value === 'max')).toBe(false);
        expect(repairImageControls('gpt-image-2')).toMatchObject({ resolution: '2K', quality: 'high' });
        expect(repairImageControls('gpt-image-1.5').resolutions).toEqual([]);
    });
    it('toggles background and foreground visibility without changing legacy drafts or layer order', () => {
        const layers = [newRepairLayer([0, 0, .4, .8], '前景'), newRepairLayer([.5, 0, 1, 1], '后景')];
        const project = { layers } as RepairProject;
        expect(repairPreviewLayers(project, 'composite', '')).toEqual(['background', layers[1].id, layers[0].id]);
        project.backgroundVisible = false;
        layers[0].visible = false;
        expect(repairPreviewLayers(project, 'composite', '')).toEqual([layers[1].id]);
        expect(repairPreviewLayers(project, 'layer', 'background')).toEqual([]);
        expect(repairPreviewLayers(project, 'layer', layers[0].id)).toEqual([]);
        expect(repairPreviewLayers(project, 'source', '')).toEqual(['source']);
        expect(project.layers).toBe(layers);
    });
    it('rejects hallucinated or non-normalized boxes instead of creating fake targets', () => {
        expect(() => parseRepairPlan('{"layers":[{"name":"人物","box":[100,200,500,800]}]}')).toThrow('有效目标框');
        expect(() => parseRepairPlan('没有识别出目标')).toThrow('有效的图层计划');
        expect(normalizeRepairBox([.2, .2, .2, .8])).toBeNull();
        expect(normalizeRepairBox([0, 0, NaN, 1])).toBeNull();
    });
    it('preserves front-to-back semantic plans with stable unique target identities', () => {
        const layers = parseRepairPlan('```json\n{"layers":[{"name":"手里的玩偶","box":[0.8,0.7,0.2,0.3],"complete":true},{"name":"人物","box":[0,0,1,1]}]}\n```');
        expect(layers.map(l => l.name)).toEqual(['手里的玩偶', '人物']);
        expect(layers[0].box).toEqual([.2, .3, .8, .7]);
        expect(layers[0].id).not.toBe(layers[1].id);
        expect(layers[0].complete).toBe(true);
        expect(layers[1].complete).toBe(false);
    });
    it('separates target completion from removal and background repair', () => {
        const [layer] = parseRepairPlan('{"layers":[{"name":"玩偶","box":[0.2,0.3,0.5,0.8]}]}');
        expect(repairLayerPrompt(layer, '')).toContain('不补画被遮挡');
        expect(repairLayerPrompt({ ...layer, complete: true }, '')).toContain('补齐目标被其他物体遮挡');
        expect(repairFillPrompt([layer], '')).toContain('框内其他未指定的人物物件必须保留');
    });
    it('keeps square crop placement at the original coordinates even at image edges', () => {
        const crop = repairCrop([0, 0, .1, .2], 1000, 500);
        expect(crop.size).toBeGreaterThanOrEqual(100);
        expect(crop.x).toBeLessThan(0);
        expect(crop.y).toBeLessThan(0);
        expect(Math.abs(crop.x + crop.size / 2 - 50)).toBeLessThanOrEqual(.5);
    });
    it('includes every enabled image model without changing API model names', () => {
        for (const modelName of ['gpt-image-2', 'gemini-3-pro-image-preview', 'seedream', 'flux', 'custom-image-model']) {
            const config = { id: `custom-${modelName}`, type: 'Image', modelName } as ApiConfig;
            expect(isRepairImageModel(config)).toBe(true);
            expect(isRepairImageModel({ ...config, enabled: false })).toBe(false);
            expect(isRepairImageModel({ ...config, type: 'Chat' })).toBe(false);
            expect(isRepairImageModel({ ...config, type: 'Video' })).toBe(false);
            expect(config.modelName).toBe(modelName);
        }
    });
});
