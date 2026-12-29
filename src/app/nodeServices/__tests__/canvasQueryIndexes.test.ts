import { expect, it } from 'vitest';
import type { CanvasNode, Connection } from '../../../types';
import { createCanvasNodeIndex } from '../canvasNodeIndex';
import { getCanvasIncomingConnections, haveSameCanvasIncomingConnections } from '../canvasConnectionIndex';
const node = (id: string, content = ''): CanvasNode => ({ id, type: 'input-image', x: 0, y: 0, width: 100, height: 100, content, settings: {} });
it('同一不可变数组只扫描一次，多个消费者共享结果', () => {
    let reads = 0;
    const nodes = Array.from({ length: 500 }, (_, i) => ({ ...node(String(i)), get id() { reads++; return String(i); } }));
    const first = createCanvasNodeIndex(nodes);
    for (let i = 0; i < 500; i++) expect(createCanvasNodeIndex(nodes)).toBe(first);
    expect(reads).toBe(500); expect(first.firstById).toBe(first.byId);
});
it('替换、删除与新项目同 ID 数组均使用新对象', () => {
    const old = node('a', '旧'), next = node('a', '新');
    expect(createCanvasNodeIndex([old]).byId.get('a')).toBe(old);
    expect(createCanvasNodeIndex([next]).firstById.get('a')).toBe(next);
    expect(createCanvasNodeIndex([]).byId.size).toBe(0);
});
it('重复 ID 分别保持 find 首项与 Map 末项，后续唯一项仍完整', () => {
    const a = node('a', '首'), b = node('a', '末'), c = node('c');
    const index = createCanvasNodeIndex([a, b, c]);
    expect(index.firstById.get('a')).toBe(a); expect(index.byId.get('a')).toBe(b);
    expect(index.firstById.get('c')).toBe(c); expect(index.byId.get('c')).toBe(c);
});
it('入边保留原始顺序、重复边与特殊端口，不扫描无关边多次', () => {
    let reads = 0;
    const edges: Connection[] = Array.from({ length: 500 }, (_, i) => ({ id: String(i), from: String(i), get to() { reads++; return String(i % 2); } }));
    const first = getCanvasIncomingConnections(edges, '0'); const scanned = reads;
    for (let i = 0; i < 500; i++) expect(getCanvasIncomingConnections(edges, '0')).toBe(first);
    expect(reads).toBe(scanned); expect(first.map(e => e.id)).toEqual(edges.filter((_, i) => i % 2 === 0).map(e => e.id));
    const duplicate: Connection = { id: 'd', from: 'a', to: 'b', inputType: 'mask' };
    expect(getCanvasIncomingConnections([duplicate, duplicate], 'b')).toEqual([duplicate, duplicate]);
});
it('连线增删重排按新数组派生，缺失目标共享只读空结果', () => {
    const a: Connection = { id: 'a', from: 'a', to: 'target' }, b: Connection = { id: 'b', from: 'b', to: 'target' };
    expect(getCanvasIncomingConnections([a, b], 'target')).toEqual([a, b]);
    expect(getCanvasIncomingConnections([b, a], 'target')).toEqual([b, a]);
    expect(getCanvasIncomingConnections([b], 'target')).toEqual([b]);
    expect(getCanvasIncomingConnections([], 'target')).toEqual([]);
});

it('有序入边比较识别重排与端口变化，但忽略无关连线', () => {
    const a: Connection = { id: 'a', from: 'a', to: 'target' }, b: Connection = { id: 'b', from: 'b', to: 'target' };
    expect(haveSameCanvasIncomingConnections([a, b], [b, a], 'target')).toBe(false);
    expect(haveSameCanvasIncomingConnections([a], [{ ...a, inputType: 'mask' }], 'target')).toBe(false);
    expect(haveSameCanvasIncomingConnections([a], [{ ...a, inputType: 'default' }, { ...b, to: 'other' }], 'target')).toBe(true);
});
