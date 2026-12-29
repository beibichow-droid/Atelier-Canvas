import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { createCanvasNodeIndex, getCanvasNodeLayoutFallback as read } from './canvasNodeIndex';
const node = (id: string, x = 0): CanvasNode => ({ id, type: 'gen-image', x, y: 20, width: 300, height: 200 });
describe('连线文档几何查询', () => {
    it('保留默认尺寸和首个重复 ID 的 find 语义', () => {
        expect(read([{ ...node('a', 10), width: 0, height: -1 }, node('a', 99)], 'a')).toEqual({ x: 10, y: 20, width: 260, height: 260 });
        expect(read([], 'missing')).toBeNull();
    });
    it('最新不可变快照覆盖移动、删除和同 ID 重建', () => {
        let current = [node('a')]; const getter = (id: string) => read(current, id);
        expect(getter('a')?.x).toBe(0);
        current = [{ ...current[0], x: 50 }]; expect(getter('a')?.x).toBe(50);
        current = []; expect(getter('a')).toBeNull();
        current = [node('a', 100)]; expect(getter('a')?.x).toBe(100);
    });
    it('共享索引建立后大量端点查询不重复读取节点 ID', () => {
        let reads = 0;
        const nodes = Array.from({ length: 500 }, (_, i) => ({ ...node(String(i)), get id() { reads++; return String(i); } }));
        createCanvasNodeIndex(nodes); const baseline = reads;
        for (let i = 0; i < 2000; i++) expect(read(nodes, String(i % 500))?.width).toBe(300);
        expect(reads).toBe(baseline);
    });
    it('多个文档索引隔离，返回值修改不污染节点', () => {
        const first = [node('a', 1)], second = [node('a', 2)];
        read(first, 'a')!.x = 999;
        expect(read(first, 'a')?.x).toBe(1);
        expect(read(second, 'a')?.x).toBe(2);
    });
});