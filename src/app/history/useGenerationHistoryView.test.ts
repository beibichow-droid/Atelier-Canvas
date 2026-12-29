import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { applyCompletedPreviewBackfill, indexGenerationHistoryByNodeId } from './useGenerationHistoryView';

const source = { id: 'source', type: 'gen-image', settings: {} } as CanvasNode;
const preview = { id: 'preview', type: 'preview', content: '' } as CanvasNode;
const connection = { id: 'edge', from: source.id, to: preview.id } as Connection;

function completedHistory(startTime: number): HistoryItem {
    return {
        id: 'history',
        sourceNodeId: source.id,
        status: 'completed',
        type: 'image',
        startTime,
        url: 'https://example.com/result.png',
    } as HistoryItem;
}

describe('生成历史视图', () => {
    it('按来源节点建立索引并跳过无来源记录', () => {
        const history = [completedHistory(1), { id: 'orphan' } as HistoryItem];
        expect(indexGenerationHistoryByNodeId(history).get(source.id)).toEqual([history[0]]);
        expect(indexGenerationHistoryByNodeId(history).size).toBe(1);
    });

    it('只回填近期空预览并保持幂等', () => {
        const now = 1_000_000;
        const keys = new Set<string>();
        const nodes = [source, preview];
        const next = applyCompletedPreviewBackfill(nodes, [connection], [completedHistory(now - 1000)], keys, now);
        expect(next).not.toBe(nodes);
        expect(next[1]).toMatchObject({ content: 'https://example.com/result.png', previewType: 'image' });
        expect(applyCompletedPreviewBackfill(next, [connection], [completedHistory(now - 1000)], keys, now)).toBe(next);
        expect(applyCompletedPreviewBackfill(nodes, [connection], [completedHistory(now - 31 * 60_000)], new Set(), now)).toBe(nodes);
    });

    it('indexes expand history onto the downstream result node, not the source', () => {
        const history: HistoryItem[] = [{
            id: 'expand-task',
            prompt: '智能扩图',
            sourceNodeId: source.id,
            targetPreviewId: 'expand-result',
            status: 'generating',
            type: 'image',
        } as HistoryItem];
        const grouped = indexGenerationHistoryByNodeId(history);
        expect(grouped.get(source.id)).toBeUndefined();
        expect(grouped.get('expand-result')).toEqual([history[0]]);
    });
});
