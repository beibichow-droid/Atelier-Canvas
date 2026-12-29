import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { beginGenerationIdentity, beginGenerationRunWrites } from './generationRunWrites';
import { isStaleGenerationTask } from './generationTaskLifecycle';
import { nodeWriteRuntime, writeNode } from '../../app/__tests__/generationNodeWriteTestRuntime';
import { runGenerationNodeEffect } from '../../app/generation/generationNodeWriteTypes';
import { publishGenerationChartPreview } from '../../app/generation/generationChartPreview';

describe('主生成和分镜批量共享尝试身份', () => {
    it('批量全部格子记录同一 epoch，后续主生成使旧回填及 finally 失效', () => {
        const s = nodeWriteRuntime();
        const chart = beginGenerationRunWrites('source', () => true, s.controller.bind, ['preview']);
        chart.recordTask('chart-cell-1'); chart.recordTask('chart-cell-2');
        expect(isStaleGenerationTask('source', 'chart-cell-1')).toBe(false);
        const next = beginGenerationRunWrites('source', () => true, s.controller.bind, ['preview']);
        expect(isStaleGenerationTask('source', 'chart-cell-1')).toBe(true);
        expect(isStaleGenerationTask('source', 'chart-cell-2')).toBe(true);
        const effect = vi.fn(); chart.updateNode('preview', { isGenerating: false, content: '旧宫格' });
        runGenerationNodeEffect(chart.updateNode, 'source', effect); s.frame();
        expect(effect).not.toHaveBeenCalled(); expect(s.state.nodes[1].content).toBeUndefined();
        next.updateNode('preview', { isGenerating: false, content: '新结果' }); s.frame();
        expect(s.state.nodes[1].content).toBe('新结果');
    });

    it.each(['gen-image', 'gen-music', 'gen-speech'] as const)('%s 来源删除重建后，旧回调不能复活节点或视觉', (type) => {
        const s = nodeWriteRuntime(); s.state.nodes[0] = writeNode('source', { type });
        const task = beginGenerationRunWrites('source', () => true, s.controller.bind, ['preview']);
        s.state.nodes = [writeNode('preview')]; s.controller.observeNodes(s.state.nodes);
        s.state.nodes.unshift(writeNode('source', { type })); s.controller.observeNodes(s.state.nodes);
        const effect = vi.fn(); task.updateNode('source', { isGenerating: false, content: '旧媒体' });
        runGenerationNodeEffect(task.updateNode, 'source', effect); s.frame();
        expect(s.state.nodes[0].content).toBeUndefined(); expect(effect).not.toHaveBeenCalled();
    });

    it('普通 setter 的分镜创建保持兼容，排队期间失效则不增加节点', () => {
        const s = nodeWriteRuntime(); s.state.delayedReact = true; let current = true;
        const writes = beginGenerationRunWrites('source', () => current, s.controller.bind);
        const connectionActions: Array<(nodes: unknown[]) => unknown[]> = [];
        const setConnections = vi.fn((action: any) => connectionActions.push(action));
        publishGenerationChartPreview({ preview: writeNode('chart-preview', { type: 'preview' }),
            connection: { id: 'edge', from: 'source', to: 'chart-preview' }, writes,
            setNodes: s.runtime.setNodes, setConnections });
        current = false; s.commit();
        expect(s.state.nodes).toHaveLength(2); expect(connectionActions[0]([])).toEqual([]);
    });

    it('文档失效时不启动，也不占用节点 epoch', () => {
        expect(() => beginGenerationIdentity('codex-source', () => false)).toThrow('画布会话已失效，未启动生成。');
        const first = beginGenerationIdentity('codex-source', () => true);
        expect(first.isCurrent()).toBe(true);
        expect(() => beginGenerationIdentity('codex-source', () => false)).toThrow('未启动生成');
        expect(first.isCurrent()).toBe(true);
    });

    it('Codex 旁路与主生成共用 epoch，后一次尝试使旧写回失效', () => {
        const s = nodeWriteRuntime();
        let canvas = '';
        const first = beginGenerationIdentity('source', () => true);
        const writeCodex = (value: string) => { if (first.isCurrent()) canvas = value; };
        writeCodex('codex');
        expect(canvas).toBe('codex');

        const next = beginGenerationRunWrites('source', () => true, s.controller.bind, ['preview']);
        writeCodex('旧Codex');
        expect(canvas).toBe('codex');
        next.updateNode('preview', { isGenerating: false, content: '主生成' }); s.frame();
        expect(s.state.nodes[1].content).toBe('主生成');
    });

    it('主生成之后的 Codex 同样使旧回调失效，且不走第二套队列', () => {
        const s = nodeWriteRuntime();
        const live = beginGenerationRunWrites('source', () => true, s.controller.bind, ['preview']);
        const later = beginGenerationIdentity('source', () => true);
        live.updateNode('preview', { isGenerating: false, content: '旧主生成' }); s.frame();
        expect(s.state.nodes[1].content).toBeUndefined();
        expect(later.isCurrent()).toBe(true);
        const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/generationRunWrites.ts'), 'utf8');
        expect(source).not.toContain('createDeferredGenerationQueue');
        expect(source).not.toContain('new FormData');
        const deferred = fs.readFileSync(path.resolve('src/app/useDeferredGeneration.tsx'), 'utf8');
        expect(deferred).toContain('beginGenerationIdentity');
        expect(deferred).toContain('generateCodexImageForCanvas');
        expect(deferred).not.toContain('beginGenerationRunWrites');
        expect(deferred).not.toContain('bindDocumentCanvasWrites');
    });

    it('尚未提交的标注来源及预览可以在本次任务中合法完成', () => {
        const s = nodeWriteRuntime();
        const task = beginGenerationRunWrites('annotation', () => true, s.controller.bind, ['pending-preview']);
        task.setNodes(previous => [...previous, writeNode('annotation'), writeNode('pending-preview')]);
        s.controller.observeNodes(s.state.nodes);
        task.updateNode('pending-preview', { isGenerating: false, content: '标注结果' }); s.frame();
        expect(s.state.nodes.find(node => node.id === 'pending-preview')?.content).toBe('标注结果');
        const effect = vi.fn(); expect(runGenerationNodeEffect(task.updateNode, 'annotation', effect)).toBe(true);
    });
});
