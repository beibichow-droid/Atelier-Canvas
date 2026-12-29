import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { createClipboardPromptInput } from '../externalInput/clipboardPromptInput';

const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; };
function fixture() {
    const document = createGenerationDocumentSession(); document.replace('A', false);
    const node = { id: 'n', type: 'gen-image', prompt: '原提示词' } as CanvasNode;
    let nodes = [node];
    const text = deferred<string>(), updates: Array<(previous: CanvasNode[]) => CanvasNode[]> = [];
    const applied = vi.fn(), error = vi.fn();
    const input = createClipboardPromptInput(() => ({ document, readNodes: () => nodes,
        setNodes: action => { updates.push(action as (previous: CanvasNode[]) => CanvasNode[]); },
        readText: () => text.promise, applied, error }));
    return { document, node, text, updates, applied, error, input, read: () => nodes,
        publish(next: CanvasNode[]) { nodes = next; input.observe(nodes); },
        flush() { for (const update of updates) nodes = update(nodes); updates.length = 0; } };
}

describe('剪贴板提示词提交归属', () => {
    it('切换项目后不写同 ID 节点，也不显示成功提示', async () => {
        const s = fixture(), task = s.input.replace(s.node);
        s.document.replace('B', false); s.publish([{ ...s.node, prompt: '新项目' }]);
        s.text.resolve('旧剪贴板'); await task; s.flush();
        expect(s.read()[0].prompt).toBe('新项目'); expect(s.applied).not.toHaveBeenCalled();
    });
    it('React 延迟求值时再次检查项目，提示不先于提交', async () => {
        const s = fixture(), task = s.input.replace(s.node);
        s.text.resolve('新提示词'); await task;
        expect(s.applied).not.toHaveBeenCalled();
        s.document.replace('B', false); s.flush(); expect(s.read()[0].prompt).toBe('原提示词');
    });
    it('删除后同 ID 恢复不能承接旧剪贴板', async () => {
        const s = fixture(), task = s.input.replace(s.node);
        s.publish([]); s.publish([{ ...s.node }]); s.text.resolve('迟到'); await task; s.flush();
        expect(s.read()[0].prompt).toBe('原提示词');
    });
    it('普通移动保留输入，读取期间的新提示词编辑不被覆盖', async () => {
        const moved = fixture(), task = moved.input.replace(moved.node);
        moved.publish([{ ...moved.node, x: 90 }]); moved.text.resolve('已粘贴'); await task; moved.flush();
        expect(moved.read()[0]).toMatchObject({ x: 90, prompt: '已粘贴' });
        const edited = fixture(), next = edited.input.replace(edited.node);
        edited.publish([{ ...edited.node, prompt: '用户新输入' }]); edited.text.resolve('旧剪贴板'); await next; edited.flush();
        expect(edited.read()[0].prompt).toBe('用户新输入');
    });
    it('同 ID 同提示词切项目后释放请求，不再反复读取目标', async () => {
        const s = fixture(), task = s.input.replace(s.node), prompt = vi.fn(() => '原提示词');
        const next = { ...s.node }; Object.defineProperty(next, 'prompt', { get: prompt });
        s.document.replace('B', false); s.publish([next]); s.publish([next]);
        expect(prompt).not.toHaveBeenCalled();
        s.text.resolve('迟到'); await task; expect(s.updates).toHaveLength(0);
    });
});
