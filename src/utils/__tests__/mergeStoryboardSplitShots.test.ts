import { describe, expect, it } from 'vitest';
import { mergeStoryboardSplitShots } from '../mergeStoryboardSplitShots';

describe('裁图镜头追加与序列化', () => {
    it('保留已有镜头字段，按最新数量编号新镜头且不修改输入', () => {
        const previous = Object.freeze([Object.freeze({ id: 'old', scene_index: 8, description: '已有', custom: true })]);
        const incoming = Object.freeze([Object.freeze({ id: 'new', scene_index: 1, image_url: 'blue' })]);
        const result = mergeStoryboardSplitShots(previous, incoming, { rows: 1, cols: 1 });
        expect(result.shots[0]).toBe(previous[0]); expect(result.shots[1]).toMatchObject({ id: 'new', scene_index: 2 });
        expect(incoming[0].scene_index).toBe(1);
        expect(JSON.parse(result.jsonData)).toMatchObject({ layout_specification: '1x1', total_shots: 2,
            shots: [{ shot_number: 1, description_zh: '已有' }, { shot_number: 2, image_url: 'blue' }] });
    });
    it('连续批次保留此前追加结果，序列化默认值保持原格式', () => {
        const first = mergeStoryboardSplitShots([], [{ id: 'a' }], { rows: 2, cols: 2 });
        const next = mergeStoryboardSplitShots(first.shots, [{ id: 'b', model: 'custom', ratio: '1:1' }], { rows: 1, cols: 2 });
        expect(next.shots.map(s => s.scene_index)).toEqual([1, 2]);
        expect(JSON.parse(next.jsonData).shots).toEqual([
            { shot_number: 1, shot_size: '?? (Medium Shot)', description_zh: '', description_en: '', prompt: '', image_url: '', model: 'sora-2', ratio: '16:9', duration: '15s', resolution: '1080P' },
            { shot_number: 2, shot_size: '?? (Medium Shot)', description_zh: '', description_en: '', prompt: '', image_url: '', model: 'custom', ratio: '1:1', duration: '15s', resolution: '1080P' },
        ]);
    });
});
