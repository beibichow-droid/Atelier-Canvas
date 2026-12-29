import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { collectTaskActiveConnectionIds, isTaskActiveEdge } from '../useTaskActiveConnectionIds';

const node = (id: string, type: string, extra: Record<string, unknown> = {}): CanvasNode => ({
    id, type, x: 0, y: 0, ...extra,
} as CanvasNode);
const connection = (id: string, from: string, to: string): Connection => ({ id, from, to } as Connection);

describe('任务流光连线判定', () => {
    it('retains last-preview ordering, explicit overrides and unchanged edge membership', () => {
        const a = node('a', 'gen-image', { isGenerating: true }), b = node('b', 'preview'), c = node('c', 'preview');
        const edges = [connection('ab', 'a', 'b'), connection('ac', 'a', 'c')];
        const map = new Map([a, b, c].map(n => [n.id, n]));
        const ids = collectTaskActiveConnectionIds(edges, map);
        expect([...ids]).toEqual(['ac']);
        map.set('a', { ...a, content: 'new media' });
        expect(collectTaskActiveConnectionIds(edges, map, ids)).toBe(ids);
        map.set('a', { ...a, settings: { selectedPreviewId: 'b', _autoCreatedPreviewId: 'c' } });
        expect([...collectTaskActiveConnectionIds(edges, map, ids)]).toEqual(['ab']);
        map.set('a', { ...a, isGenerating: false });
        expect(collectTaskActiveConnectionIds(edges, map, ids).size).toBe(0);
    });
    it('只点亮生成节点明确指向的预览结果', () => {
        const source = node('source', 'gen-image', {
            isGenerating: true,
            settings: { selectedPreviewId: 'preview-b' },
        });
        const previewA = node('preview-a', 'preview');
        const previewB = node('preview-b', 'preview');
        const connections = [
            connection('a', source.id, previewA.id),
            connection('b', source.id, previewB.id),
        ];
        const nodesMap = new Map([source, previewA, previewB].map((item) => [item.id, item]));
        expect(isTaskActiveEdge(source, previewA, connections, nodesMap)).toBe(false);
        expect(isTaskActiveEdge(source, previewB, connections, nodesMap)).toBe(true);
    });
});
