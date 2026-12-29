import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { nodeWriteRuntime, writeNode } from './generationNodeWriteTestRuntime';
import { bindGenerationMediaCanvasWrites, bindGenerationMediaNodeUpdate, runGenerationNodeEffect } from '../generation/generationNodeWriteTypes';

describe('生成任务的节点与界面写入共用归属', () => {
    it('旧任务的 finally、异步预览通知不能清除新任务状态', () => {
        const s = nodeWriteRuntime(); let epoch = 1;
        const first = s.controller.bind(() => epoch === 1, 'source');
        first.claimTarget('preview');
        epoch = 2;
        const second = s.controller.bind(() => epoch === 2, 'source');
        second.claimTarget('preview');
        const effect = vi.fn();
        expect(runGenerationNodeEffect(first.updateNode, 'source', effect)).toBe(false);
        expect(runGenerationNodeEffect(first.updateNode, 'preview', effect)).toBe(false);
        expect(effect).not.toHaveBeenCalled();
        expect(runGenerationNodeEffect(second.updateNode, 'source', effect)).toBe(true);
        expect(effect).toHaveBeenCalledOnce();
    });

    it('来源仍存在时，旧预览删除后同 ID 重建也不能接收内容或事件', () => {
        const s = nodeWriteRuntime(), writes = s.controller.bind(() => true, 'source');
        writes.claimTarget('preview');
        s.state.nodes = [writeNode('source')]; s.controller.observeNodes(s.state.nodes);
        s.state.nodes.push(writeNode('preview')); s.controller.observeNodes(s.state.nodes);
        const effect = vi.fn();
        writes.updateNode('preview', { content: '旧结果' });
        expect(runGenerationNodeEffect(writes.updateNode, 'preview', effect)).toBe(false);
        expect(s.state.nodes[1].content).toBeUndefined();
        expect(effect).not.toHaveBeenCalled();
    });

    it('两个来源共用预览时，后来开始的任务拥有预览发布权', () => {
        const s = nodeWriteRuntime(); s.state.nodes.push(writeNode('second'));
        const first = s.controller.bind(() => true, 'source'); first.claimTarget('preview');
        const second = s.controller.bind(() => true, 'second'); second.claimTarget('preview');
        first.updateNode('preview', { content: '旧结果' });
        second.updateNode('preview', { content: '新结果' });
        const effect = vi.fn();
        expect(runGenerationNodeEffect(first.updateNode, 'preview', effect)).toBe(false);
        expect(s.state.nodes.find(node => node.id === 'preview')?.content).toBe('新结果');
    });

    it('换项目后拒绝新建预览及延迟求值的连线写入', () => {
        const s = nodeWriteRuntime(); s.state.delayedReact = true; let current = true;
        const writes = s.controller.bind(() => current, 'source');
        const connectionActions: Array<(previous: string[]) => string[]> = [];
        const setConnections = writes.guardSetter<string[]>((action) => {
            connectionActions.push(typeof action === 'function' ? action : () => action);
        });
        writes.setNodes(previous => [...previous, writeNode('result')]);
        setConnections(previous => [...previous, 'source-result']);
        current = false; s.commit();
        expect(s.state.nodes).toHaveLength(2);
        expect(connectionActions[0]([])).toEqual([]);
        expect(writes.isCurrent()).toBe(false);
    });

    it('没有归属的任意 updater 不能执行生成界面副作用', () => {
        const effect = vi.fn();
        expect(runGenerationNodeEffect(vi.fn(), 'source', effect)).toBe(false);
        expect(effect).not.toHaveBeenCalled();
    });

    it('无 scope 的媒体回写在 live 失效后不再改节点；有 scope 的 setter 原样返回', () => {
        const unscoped = vi.fn();
        let live = true;
        const gated = bindGenerationMediaNodeUpdate(unscoped, () => live);
        gated('preview', { content: 'ok' });
        live = false;
        gated('preview', { content: '旧结果' });
        expect(unscoped).toHaveBeenCalledOnce();
        expect(unscoped).toHaveBeenCalledWith('preview', { content: 'ok' }, undefined);

        const s = nodeWriteRuntime();
        const scoped = s.controller.bind(() => true, 'source').updateNode;
        expect(bindGenerationMediaNodeUpdate(scoped, () => false)).toBe(scoped);
        let nodes = [writeNode('source')];
        const rawSet = vi.fn((action: (previous: typeof nodes) => typeof nodes) => {
            nodes = typeof action === 'function' ? action(nodes) : action;
        });
        live = true;
        const writes = bindGenerationMediaCanvasWrites(unscoped, rawSet, () => live);
        writes.setNodes((previous) => [...previous, writeNode('out')]);
        expect(nodes).toHaveLength(2);
        live = false;
        writes.setNodes((previous) => [...previous, writeNode('stale')]);
        writes.updateNode('source', { content: '旧侧输出' });
        expect(nodes).toHaveLength(2);
        expect(unscoped).toHaveBeenCalledTimes(1);
        expect(bindGenerationMediaCanvasWrites(scoped, rawSet, () => false).updateNode).toBe(scoped);

        const host = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
        expect(host).toContain('bindGenerationMediaNodeUpdate');
        expect(host).toContain('syncCompactGenImageNodeAfterGeneration');
        expect(host).toContain('updateAllConnectedPreviewsForSourceNode');
        expect(host).toContain('live: () => !isStaleGenerationTask');
        expect(host).toContain('applyGenBatchSideOutputToSourceNode');
        expect(host).toContain("return { generate, generateMusic, generateSpeech, runExpandImage, runEditImage, generateChartBatch }");
        const batch = fs.readFileSync(path.resolve('src/utils/genBatchOutputInputImages.ts'), 'utf8');
        expect(batch).toContain('bindGenerationMediaCanvasWrites');
        const helper = fs.readFileSync(path.resolve('src/app/generation/generationNodeWriteTypes.ts'), 'utf8');
        expect(helper).not.toContain('beginGenerationRunWrites');
        expect(helper).not.toContain('new FormData');
    });
});
