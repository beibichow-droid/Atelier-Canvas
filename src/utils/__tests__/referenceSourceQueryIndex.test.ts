import { describe, expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { buildReferenceImageSourceMap } from '../connectedReferenceStripUtils';
import { haveSameCanvasIncomingConnections } from '../../app/nodeServices/canvasConnectionIndex';
const node = (id: string, content: string): CanvasNode => ({ id, type: 'input-image', content, x: 0, y: 0, width: 100, height: 100, settings: {} });
const edge: Connection = { id: 'group', from: 'group-source', to: 'target', fromGroupNodeIds: ['a', 'b'] };
describe('参考来源映射及分组入边刷新', () => {
    it('分组成员替换、重排和重复次数变化均需刷新', () => {
        for (const fromGroupNodeIds of [['a', 'c'], ['b', 'a'], ['a', 'b', 'b']]) {
            expect(haveSameCanvasIncomingConnections([edge], [{ ...edge, fromGroupNodeIds }], 'target')).toBe(false);
        }
        expect(haveSameCanvasIncomingConnections([edge], [{ ...edge, fromGroupNodeIds: ['a', 'b'] }], 'target')).toBe(true);
    });
    it('空分组保持默认主来源，忽略其它目标连线', () => {
        const plain = { ...edge, from: 'a', fromGroupNodeIds: undefined };
        expect(haveSameCanvasIncomingConnections([plain], [{ ...plain, fromGroupNodeIds: [] }, { ...edge, to: 'other' }], 'target')).toBe(true);
    });
    it('同 URL 来源按连线及分组顺序覆盖，反向顺序可恢复原来源', () => {
        const nodes = [node('a', 'https://test.invalid/shared.png'), node('b', 'https://test.invalid/shared.png')];
        expect(buildReferenceImageSourceMap([edge], nodes, 'target').get(nodes[0].content!)).toBe('b');
        expect(buildReferenceImageSourceMap([{ ...edge, fromGroupNodeIds: ['b', 'a'] }], nodes, 'target').get(nodes[0].content!)).toBe('a');
    });
    it('特殊端口、悬空来源不注册；重复节点 ID 仍取首项', () => {
        const nodes = [node('a', 'https://test.invalid/first.png'), node('a', 'https://test.invalid/last.png')];
        const map = buildReferenceImageSourceMap([edge], nodes, 'target');
        expect(map.get('https://test.invalid/first.png')).toBe('a'); expect(map.has('https://test.invalid/last.png')).toBe(false);
        expect(buildReferenceImageSourceMap([{ ...edge, inputType: 'mask' }], nodes, 'target').size).toBe(0);
    });
    it('来源替换和删除使用新数组，旧别名不会残留', () => {
        const nodes = [node('a', 'https://test.invalid/old.png')];
        expect(buildReferenceImageSourceMap([edge], nodes, 'target').has('https://test.invalid/old.png')).toBe(true);
        const next = buildReferenceImageSourceMap([edge], [node('a', 'https://test.invalid/new.png')], 'target');
        expect(next.has('https://test.invalid/old.png')).toBe(false); expect(next.get('https://test.invalid/new.png')).toBe('a');
        expect(buildReferenceImageSourceMap([edge], [], 'target').size).toBe(0);
    });
});
