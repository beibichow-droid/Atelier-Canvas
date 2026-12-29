import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../../types';
import { queryPreviewUpstreamNodes } from './queryPreviewUpstreamNodes';

const node = (id: string, content = id): CanvasNode => ({ id, type: 'input-image', content, x: 0, y: 0, width: 100, height: 100 });

describe('预览直接上游查询', () => {
    it('保留默认端口顺序、重复连线和首个重复 ID，排除悬空来源', () => {
        const a = node('a'), b = node('b');
        const edges: Connection[] = [
            { id: '1', from: 'b', to: 'p' }, { id: '2', from: 'a', to: 'p', inputType: 'default' },
            { id: '3', from: 'b', to: 'p', fromGroupNodeIds: ['a'] },
            { id: '4', from: 'a', to: 'p', inputType: 'sref' }, { id: '5', from: 'a', to: 'other' },
            { id: '6', from: 'missing', to: 'p' },
        ];
        expect(queryPreviewUpstreamNodes([a, b, node('a', '重复')], edges, 'p')).toEqual([b, a, b]);
        expect(queryPreviewUpstreamNodes([a, b], [edges[1], edges[0], edges[2]], 'p')).toEqual([a, b, b]);
    });
    it('节点更新、删除、同 ID 重建及连线改目标均读取新文档', () => {
        const edges: Connection[] = [{ id: '1', from: 'a', to: 'p' }];
        expect(queryPreviewUpstreamNodes([node('a')], edges, 'p')[0].content).toBe('a');
        expect(queryPreviewUpstreamNodes([node('a', '更新')], edges, 'p')[0].content).toBe('更新');
        expect(queryPreviewUpstreamNodes([], edges, 'p')).toEqual([]);
        expect(queryPreviewUpstreamNodes([node('a', '重建')], edges, 'p')[0].content).toBe('重建');
        expect(queryPreviewUpstreamNodes([node('a')], [{ ...edges[0], to: 'new' }], 'p')).toEqual([]);
    });
    it('与原始 filter 和 find 在混合图上的结果一致，且不重复扫描无关图', () => {
        let reads = 0;
        const nodes = Array.from({ length: 500 }, (_, i) => ({ ...node(`${i}`), get id() { reads++; return `${i}`; } }));
        const edges: Connection[] = Array.from({ length: 500 }, (_, i) => ({ id: `${i}`, from: `${i}`, to: i % 5 ? 'else' : 'p' }));
        const expected = edges.filter(c => c.to === 'p').map(c => nodes.find(n => n.id === c.from));
        expect(queryPreviewUpstreamNodes(nodes, edges, 'p')).toEqual(expected);
        const warm = reads;
        for (let i = 0; i < 20; i++) expect(queryPreviewUpstreamNodes(nodes, edges, 'p')).toEqual(expected);
        expect(reads).toBe(warm);
    });
});
