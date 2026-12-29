import { describe, expect, it, vi } from 'vitest';
import { applyKlingCanvasCompletion, klingCompletionTargetIds } from '../generation/klingCompletionWrites';
import { nodeWriteRuntime, writeNode } from './generationNodeWriteTestRuntime';
import { bindDocumentCanvasWrites } from '../generation/generationDocumentCanvasWrites';

describe('可灵兼容完成事件的画布发布', () => {
    it('缺少发送方写入身份的历史刷新事件不凭 ID 修改画布', () => {
        const updateNode = vi.fn();
        applyKlingCanvasCompletion({ taskId: 'history', videoUrl: 'video.mp4', sourceNodeId: 'source',
            previewNodeIds: ['preview'], updateNode });
        expect(updateNode).not.toHaveBeenCalled();
    });
    it('当前任务保持源节点和预览回填，切项目后的旧事件不影响同 ID 节点', () => {
        const s = nodeWriteRuntime();
        s.state.nodes[1] = writeNode('preview', { type: 'preview' });
        s.controller.observeNodes(s.state.nodes);
        let current = true;
        const writes = s.controller.bind(() => current, 'source'); writes.claimTarget('preview');
        const detail = { taskId: 'history', videoUrl: 'video.mp4', sourceNodeId: 'source',
            previewNodeIds: ['preview'], previewSourceModel: 'kling', updateNode: writes.updateNode };
        applyKlingCanvasCompletion(detail); s.frame();
        expect(s.state.nodes[0]).toMatchObject({ content: 'video.mp4', settings: { model: 'test', previewSourceModel: 'kling' } });
        expect(s.state.nodes[1].content).toBe('video.mp4');
        expect(s.state.nodes[1].settings).toMatchObject({ model: 'test', resolution: '4K', previewSourceModel: 'kling' });
        current = false; s.state.nodes = [writeNode('source'), writeNode('preview', { type: 'preview' })];
        applyKlingCanvasCompletion(detail); s.frame();
        expect(s.state.nodes.every(node => node.content === undefined)).toBe(true);
    });
    it('事件发布后 React 延迟求值仍拒绝已失效任务', () => {
        const s = nodeWriteRuntime();
        s.state.nodes[1] = writeNode('preview', { type: 'preview' });
        s.controller.observeNodes(s.state.nodes);
        s.state.delayedReact = true; let current = true;
        const writes = s.controller.bind(() => current, 'source'); writes.claimTarget('preview');
        applyKlingCanvasCompletion({ taskId: 'history', videoUrl: 'video.mp4', sourceNodeId: 'source',
            previewNodeIds: ['preview'], updateNode: writes.updateNode });
        s.frame(); current = false; s.commit();
        expect(s.state.nodes.every(node => node.content === undefined)).toBe(true);
    });
    it('连出目标若不是预览节点则不回填视频', () => {
        let nodes = [
            writeNode('source'),
            writeNode('preview', { type: 'preview' }),
            writeNode('other', { type: 'gen-image' }),
        ];
        const writes = bindDocumentCanvasWrites((action) => {
            nodes = typeof action === 'function' ? action(nodes) : action;
        }, () => true);
        applyKlingCanvasCompletion({
            taskId: 'history',
            videoUrl: 'video.mp4',
            sourceNodeId: 'source',
            previewNodeIds: klingCompletionTargetIds(
                [{ from: 'source', to: 'preview' }, { from: 'source', to: 'other' }],
                'source',
            ),
            updateNode: writes.updateNode,
        });
        expect(nodes.find((node) => node.id === 'preview')?.content).toBe('video.mp4');
        expect(nodes.find((node) => node.id === 'other')?.content).toBeUndefined();
        expect(nodes.find((node) => node.id === 'source')?.content).toBe('video.mp4');
    });
});
