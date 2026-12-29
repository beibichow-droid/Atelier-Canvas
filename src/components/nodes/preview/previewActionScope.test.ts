import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../types';
import { createGenerationDocumentSession } from '../../../app/generation/generationDocumentSession';
import { createPreviewActionScope } from './previewActionScope';

function fixture() {
    const document = createGenerationDocumentSession(); document.replace('A', false);
    const node = { id: 'preview', type: 'preview', content: 'original', settings: { keep: true } } as CanvasNode;
    let nodes = [node]; const writes: Array<(nodes: CanvasNode[]) => CanvasNode[]> = [];
    const scope = createPreviewActionScope(() => ({ document, node: nodes[0] ?? node, nodes,
        setNodes: action => writes.push(action as (nodes: CanvasNode[]) => CanvasNode[]) }));
    return { scope, document, node, writes, read: () => nodes,
        publish(next: CanvasNode[]) { nodes = next; scope.observe(next); },
        flush() { for (const write of writes) nodes = write(nodes); writes.length = 0; } };
}
describe('预览异步操作归属', () => {
    it('拼接发布在 React 求值前换项目，不得修改同 ID 预览', () => {
        const s = fixture(), action = s.scope.begin('stitch'); action.patch({ content: 'stitched' });
        s.document.replace('B', false); s.flush(); expect(s.read()[0].content).toBe('original');
    });
    it('发送解析后换项目不能追加节点', () => {
        const s = fixture(), action = s.scope.begin(); s.document.replace('B', false);
        action.append({ id: 'sent', type: 'input-image' } as CanvasNode); s.flush(); expect(s.read()).toHaveLength(1);
    });
    it('删除恢复、媒体替换和新拼接都使旧操作失效', () => {
        for (const scenario of ['restore', 'media', 'retry']) {
            const s = fixture(), action = s.scope.begin('stitch');
            if (scenario === 'restore') { s.publish([]); s.publish([{ ...s.node }]); }
            if (scenario === 'media') s.publish([{ ...s.node, content: 'fresh' }]);
            if (scenario === 'retry') s.scope.begin('stitch');
            action.patch({ content: 'old' }); s.flush(); expect(s.read()[0].content).not.toBe('old');
        }
    });
    it('普通移动不取消发送，拼接设置合并保留其他字段', () => {
        const s = fixture(), action = s.scope.begin(); s.publish([{ ...s.node, x: 10 }]);
        action.patch({ settings: { _gridStitchProgress: undefined, done: true } }); s.flush();
        expect(s.read()[0]).toMatchObject({ x: 10, settings: { keep: true, done: true } });
    });
    it('普通延迟 setter 在 finish 后仍保护删除恢复，确认追加才触发连接回调', () => {
        const s = fixture(), action = s.scope.begin(), connected = vi.fn();
        action.append({ id: 'sent', type: 'input-image' } as CanvasNode, connected); action.finish();
        s.publish([]); s.publish([{ ...s.node }]); s.flush();
        expect(s.read()).toHaveLength(1); expect(connected).not.toHaveBeenCalled();
        const next = s.scope.begin(); next.append({ id: 'ok', type: 'input-image' } as CanvasNode, connected); next.finish();
        s.flush(); s.publish(s.read()); s.publish(s.read()); expect(connected).toHaveBeenCalledOnce();
    });
    it('同 ID 同媒体切项目后释放请求，不再遍历旧操作目标', () => {
        const s = fixture(), action = s.scope.begin('stitch'), content = vi.fn(() => 'original');
        const next = { ...s.node }; Object.defineProperty(next, 'content', { get: content });
        s.document.replace('B', false); s.publish([next]); s.publish([next]);
        expect(content).not.toHaveBeenCalled(); action.patch({ content: '迟到' });
        expect(s.writes).toHaveLength(0);
    });
});
