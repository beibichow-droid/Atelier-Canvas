import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { commitStoryboardSplit } from '../externalInput/commitStoryboardSplit';

describe('分镜裁切结果实际提交', () => {
    it('排队后源操作失效，延迟 updater 不写同 ID 分镜', () => {
        const source = { id: 'board', type: 'storyboard-node', content: '', settings: { shots: [] } } as CanvasNode;
        let current = true, write!: (nodes: CanvasNode[]) => CanvasNode[];
        commitStoryboardSplit(action => { write = action as typeof write; }, source, () => current, () => ({ shots: ['旧结果'] }));
        current = false; const previous = [{ ...source }]; expect(write(previous)).toBe(previous);
    });
    it('相同目标追加时读取最新镜头，保留用户期间的设置修改', () => {
        const source = { id: 'board', type: 'storyboard-node', content: '', settings: { shots: [] } } as CanvasNode;
        let write!: (nodes: CanvasNode[]) => CanvasNode[];
        commitStoryboardSplit(action => { write = action as typeof write; }, source, () => true,
            node => ({ shots: [...(node.settings.shots as unknown[]), '新结果'] }));
        expect(write([{ ...source, settings: { shots: ['原镜头'], keep: true } }])[0].settings)
            .toEqual({ shots: ['原镜头', '新结果'], keep: true });
    });
});
