import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createGenerationDocumentSession } from './generationDocumentSession';
import {
    bindDocumentCanvasWrites,
    captureRefreshCanvasWrites,
} from './generationDocumentCanvasWrites';
import { applyKlingCanvasCompletion } from './klingCompletionWrites';
import { writeNode } from '../__tests__/generationNodeWriteTestRuntime';

describe('文档租约下的刷新画布写回', () => {
    it('当前会话允许回填，切项目后同 ID 节点不再被改', () => {
        const documentSession = createGenerationDocumentSession();
        documentSession.replace('项目甲', false);
        let nodes = [writeNode('source'), writeNode('preview', { type: 'preview' })];
        const writes = captureRefreshCanvasWrites((action) => {
            nodes = typeof action === 'function' ? action(nodes) : action;
        }, documentSession);

        writes.setNodes((previous) => previous.map((node) => (
            node.id === 'source' ? { ...node, content: 'video.mp4' } : node
        )));
        expect(nodes[0].content).toBe('video.mp4');

        documentSession.replace('项目乙', false);
        const other = [writeNode('source', { content: '乙项目' }), writeNode('preview', { type: 'preview' })];
        nodes = other;
        writes.setNodes((previous) => previous.map((node) => (
            node.id === 'source' ? { ...node, content: '旧刷新' } : node
        )));
        writes.updateNode('preview', { content: '旧预览' });
        expect(nodes).toEqual(other);
    });

    it('无文档会话时保持兼容放行', () => {
        let nodes = [writeNode('source')];
        const writes = captureRefreshCanvasWrites((action) => {
            nodes = typeof action === 'function' ? action(nodes) : action;
        });
        writes.updateNode('source', { content: 'ok', isGenerating: false });
        expect(nodes[0].content).toBe('ok');
    });

    it('带租约的 updateNode 可供可灵完成事件写画布，失效后拒绝', () => {
        let current = true;
        let nodes = [writeNode('source'), writeNode('preview', { type: 'preview' })];
        const writes = bindDocumentCanvasWrites((action) => {
            nodes = typeof action === 'function' ? action(nodes) : action;
        }, () => current);

        applyKlingCanvasCompletion({
            taskId: 'history',
            videoUrl: 'video.mp4',
            sourceNodeId: 'source',
            previewNodeIds: ['preview'],
            previewSourceModel: 'kling',
            updateNode: writes.updateNode,
        });
        expect(nodes[0].content).toBe('video.mp4');
        expect(nodes[1].content).toBe('video.mp4');
        expect(nodes[0].settings).toMatchObject({ model: 'test', previewSourceModel: 'kling' });

        current = false;
        nodes = [writeNode('source'), writeNode('preview', { type: 'preview' })];
        applyKlingCanvasCompletion({
            taskId: 'history',
            videoUrl: 'stale.mp4',
            sourceNodeId: 'source',
            previewNodeIds: ['preview'],
            updateNode: writes.updateNode,
        });
        expect(nodes.every((node) => node.content === undefined)).toBe(true);
    });

    it('闸门只拦画布身份，不写历史、不另开队列', () => {
        const source = fs.readFileSync(path.resolve('src/app/generation/generationDocumentCanvasWrites.ts'), 'utf8');
        expect(source).not.toContain('setHistory');
        expect(source).not.toContain('beginGenerationRunWrites');
        expect(source).not.toContain('new FormData');
        const refresh = fs.readFileSync(path.resolve('src/hooks/useTaskRefresh.ts'), 'utf8');
        expect(refresh).toContain('captureRefreshCanvasWrites');
        expect(refresh).toContain('documentSession');
        expect(refresh).toContain('applyKlingCanvasCompletion');
        expect(refresh).toContain('klingCompletionTargetIds');
        const app = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
        expect(app).toContain('documentSession: generationDocument');
        const mj = fs.readFileSync(path.resolve('src/app/useRefreshMjImage.ts'), 'utf8');
        expect(mj).toContain('captureRefreshCanvasWrites');
        expect(mj).toContain('documentSession');
        expect(mj).not.toContain('beginGenerationRunWrites');
        expect(mj).not.toContain('beginGenerationIdentity');
        expect(mj).not.toContain('bumpNodeGenerationEpoch');
        expect(mj).not.toContain('mergeGenerationTerminalNode');
        for (const file of [
            'src/components/nodes/InputImageNode.tsx',
            'src/components/nodes/genImageVideo/useGenMediaExpandTools.ts',
            'src/components/menus/PreviewContextMenu.tsx',
        ]) {
            const rembg = fs.readFileSync(path.resolve(file), 'utf8');
            expect(rembg).toContain('captureRefreshCanvasWrites');
            expect(rembg).toContain('xianyiRemoveBackgroundHttp');
            expect(rembg).toContain('writes.setNodes((prev) => [...prev, newNode])');
        }
    });

    it('MJ 刷新切项目后仍更新历史；预览回填保持原 setter 语义', () => {
        const documentSession = createGenerationDocumentSession();
        documentSession.replace('项目甲', false);
        let nodes = [writeNode('preview', { type: 'preview', isGenerating: true, settings: { isGenerating: true } })];
        let history = [{ id: 'h', url: 'old' }];
        const writes = captureRefreshCanvasWrites((action) => {
            nodes = typeof action === 'function' ? action(nodes) : action;
        }, documentSession);
        const setHistory = (action: typeof history | ((prev: typeof history) => typeof history)) => {
            history = typeof action === 'function' ? action(history) : action;
        };

        writes.setNodes((previous) => previous.map((node) => (
            node.id === 'preview' ? { ...node, content: 'a.png', previewMjImages: ['a.png'] } : node
        )));
        setHistory((previous) => previous.map((item) => item.id === 'h' ? { ...item, url: 'a.png' } : item));
        expect(nodes[0].content).toBe('a.png');
        expect(nodes[0].isGenerating).toBe(true);
        expect(nodes[0].previewMjImages).toEqual(['a.png']);

        documentSession.replace('项目乙', false);
        const other = [writeNode('preview', { type: 'preview', content: '乙项目' })];
        nodes = other;
        writes.setNodes((previous) => previous.map((node) => (
            node.id === 'preview' ? { ...node, content: '旧切图' } : node
        )));
        setHistory((previous) => previous.map((item) => item.id === 'h' ? { ...item, url: '新历史' } : item));
        expect(nodes).toEqual(other);
        expect(history[0].url).toBe('新历史');
    });

    it('失效租约的 generationEffect 不派发 DOM 事件', () => {
        const effect = vi.fn();
        const writes = bindDocumentCanvasWrites(vi.fn(), () => false);
        expect(writes.updateNode.generationEffect('source', effect)).toBe(false);
        expect(effect).not.toHaveBeenCalled();
    });

    it('点击时捕获租约，React 延迟求值时切项目不再追加节点', () => {
        const documentSession = createGenerationDocumentSession();
        documentSession.replace('项目甲', false);
        let nodes = [writeNode('source')];
        const delayed: Array<(previous: typeof nodes) => typeof nodes> = [];
        const writes = captureRefreshCanvasWrites((action) => {
            delayed.push(typeof action === 'function' ? action : () => action);
        }, documentSession);
        writes.setNodes((previous) => [...previous, writeNode('cutout', { type: 'input-image' })]);
        expect(delayed).toHaveLength(1);
        documentSession.replace('项目乙', false);
        nodes = delayed.splice(0).reduce((previous, updater) => updater(previous), nodes);
        expect(nodes).toEqual([writeNode('source')]);
    });
});
