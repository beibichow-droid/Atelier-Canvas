import { expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { createCanvasNodeIndex } from './canvasNodeIndex';
import {
    createCanvasNodeDocumentProjection,
    retainCanvasNodeIdList,
    EMPTY_CANVAS_NODE_IDS,
} from './canvasNodeDocumentProjection';

const node = (id: string, content = ''): CanvasNode => ({
    id, type: 'novel-input', x: 0, y: 0, width: 100, height: 100, content,
});

it('keeps the same id list when only payloads change', () => {
    const a = node('a'), b = node('b');
    const first = retainCanvasNodeIdList(null, [a, b]);
    expect(retainCanvasNodeIdList(first, [{ ...a, content: 'next' }, b])).toBe(first);
    expect(retainCanvasNodeIdList(first, [b, a])).not.toBe(first);
    expect(retainCanvasNodeIdList(first, [])).toBe(EMPTY_CANVAS_NODE_IDS);
});

it('publish does not notify; flush notifies only changed node ids', () => {
    const projection = createCanvasNodeDocumentProjection();
    const a = node('a'), b = node('b');
    projection.publish([a, b]);
    const hits = { a: 0, b: 0, list: 0 };
    projection.subscribeNode('a', () => { hits.a += 1; });
    projection.subscribeNode('b', () => { hits.b += 1; });
    projection.subscribeList(() => { hits.list += 1; });
    projection.flush();
    expect(hits).toEqual({ a: 1, b: 1, list: 1 });
    expect(projection.getNode('a')).toBe(a);

    const ids = projection.getIds();
    const nextA = { ...a, content: 'fresh' };
    projection.publish([nextA, b]);
    expect(hits).toEqual({ a: 1, b: 1, list: 1 });
    expect(projection.getNode('a')).toBe(nextA);
    projection.flush();
    expect(hits).toEqual({ a: 2, b: 1, list: 1 });
    expect(projection.getIds()).toBe(ids);
});

it('same array is a no-op and deleted ids notify once after flush', () => {
    const projection = createCanvasNodeDocumentProjection();
    const a = node('a'), b = node('b');
    const nodes = [a, b];
    projection.publish(nodes);
    projection.flush();
    const hits = { a: 0, b: 0, list: 0 };
    projection.subscribeNode('a', () => { hits.a += 1; });
    projection.subscribeNode('b', () => { hits.b += 1; });
    projection.subscribeList(() => { hits.list += 1; });
    projection.publish(nodes);
    projection.flush();
    expect(hits).toEqual({ a: 0, b: 0, list: 0 });
    projection.publish([a]);
    projection.flush();
    expect(hits).toEqual({ a: 0, b: 1, list: 1 });
    expect(projection.getNode('b')).toBeUndefined();
    expect(projection.getNodes()).toEqual([a]);
});

it('reuses the shared query index and does not clone node objects', () => {
    const nodes = [node('a', 'src'), node('b')];
    const index = createCanvasNodeIndex(nodes);
    const projection = createCanvasNodeDocumentProjection();
    projection.publish(nodes, index);
    expect(projection.getNode('a')).toBe(nodes[0]);
    expect(projection.getNode('a')).toBe(index.byId.get('a'));
});

it('notifies one of 256 siblings on a payload patch and keeps the id list', () => {
    const nodes = Array.from({ length: 256 }, (_, i) => node(String(i)));
    const projection = createCanvasNodeDocumentProjection();
    projection.publish(nodes);
    projection.flush();
    const hits = Array.from({ length: 256 }, () => 0);
    nodes.forEach((item, i) => projection.subscribeNode(item.id, () => { hits[i] += 1; }));
    let listHits = 0;
    projection.subscribeList(() => { listHits += 1; });
    const next = nodes.map((item, i) => i === 7 ? { ...item, content: 'only' } : item);
    const ids = projection.getIds();
    projection.publish(next);
    projection.flush();
    expect(hits[7]).toBe(1);
    expect(hits.filter((n) => n === 0).length).toBe(255);
    expect(listHits).toBe(0);
    expect(projection.getIds()).toBe(ids);
    expect(projection.getNode('7')).toBe(next[7]);
    expect(projection.getNode('8')).toBe(nodes[8]);
});
