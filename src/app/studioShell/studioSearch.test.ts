import { describe, expect, it } from 'vitest';
import { filterStudioSearch, type StudioSearchItem } from './studioSearchState';

const item = (id: string, category: StudioSearchItem['category'], title: string, detail = '', updatedAt = 0): StudioSearchItem => ({ id, category, title, detail, updatedAt, run: () => {} });

describe('global studio search', () => {
    const items = [item('old', '对话', '银松镇旧对话', 'Harness · 游戏', 1), item('new', '对话', '银松镇新对话', 'Chat', 2), item('canvas', '画布', '场景', '银松镇'), item('tool', '工具', '视频转序列帧', '按时间抽取视频帧'), item('action', '操作', '新建画布')];
    it('matches titles and owning project/workspace with all query words', () => {
        expect(filterStudioSearch(items, '全部', ' 银松镇\0 HARNESS ').map(row => row.id)).toEqual(['old']);
        expect(filterStudioSearch(items, '画布', '银松镇').map(row => row.id)).toEqual(['canvas']);
        expect(filterStudioSearch(items, '工具', '抽取 视频').map(row => row.id)).toEqual(['tool']);
        expect(filterStudioSearch(items, '对话', '新建')).toEqual([]);
    });
    it('groups actions before conversations and orders conversations by recency without mutating source', () => {
        const original = items.map(row => row.id);
        expect(filterStudioSearch(items, '全部', '').map(row => row.id)).toEqual(['action', 'new', 'old', 'canvas', 'tool']);
        expect(items.map(row => row.id)).toEqual(original);
        expect(filterStudioSearch(items, '全部', '不存在')).toEqual([]);
    });
});
