import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { groupLayerSplitHistory, isLayerSplitHistory, layerSplitFailureText, layerSplitLayerName, plannedLayerCount, createLayerSplitDraft } from './studioLayerSplit';

function item(patch: Partial<HistoryItem>): HistoryItem {
    return {
        id: 'id',
        type: 'image',
        url: 'https://example.com/a.png',
        time: '',
        status: 'completed',
        progress: 100,
        modelName: '测试',
        ...patch,
    };
}

describe('studioLayerSplit', () => {
    it('groups one split into a single round and keeps layer order', () => {
        const rounds = groupLayerSplitHistory([
            item({ id: 'b', layerSplitGroupId: 'g1', layerSplitIndex: 1, studioTool: 'layer-split', prompt: '图层拆分 · 背景', startTime: 20 }),
            item({ id: 'a', layerSplitGroupId: 'g1', layerSplitIndex: 0, studioTool: 'layer-split', prompt: '图层拆分 · 角色', startTime: 20 }),
            item({ id: 'old', prompt: '一键分层 · 文字', startTime: 10 }),
            item({ id: 'other', prompt: '普通出图', startTime: 30 }),
        ]);
        expect(rounds.map((round) => round.id)).toEqual(['t:10', 'g1']);
        expect(rounds[1].items.map(layerSplitLayerName)).toEqual(['角色', '背景']);
        expect(isLayerSplitHistory(item({ prompt: '普通出图' }))).toBe(false);
    });

    it('keeps a failed edit response to the readable sentence', () => {
        const raw = '改图请求失败: 400 {"error":{"message":"请使用 SoonStudio 登录或个人中心 sk-soon_ API Key。","type":"byok_disabled"}}';
        expect(layerSplitFailureText(raw)).toBe('请使用 SoonStudio 登录或个人中心 sk-soon_ API Key。');
        expect(layerSplitFailureText('图层拆分失败')).toBe('图层拆分失败');
        expect(layerSplitFailureText('')).toBe('');
    });

    it('counts planned layers from the selected mode', () => {
        const draft = createLayerSplitDraft();
        expect(plannedLayerCount(draft)).toBe(draft.layerCount);
        expect(plannedLayerCount({ ...draft, mode: 'options', options: draft.options.map((option) => ({ ...option, selected: option.id === 'text' })) })).toBe(1);
        expect(plannedLayerCount({ ...draft, mode: 'regions', regions: [] })).toBe(0);
    });
});
