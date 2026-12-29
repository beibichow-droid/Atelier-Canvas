import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { bindCanvasDocumentIdentity, commitCanvasNodes } from '../nodeCommands/useCanvasDocumentState';
import { publishGenerationChartPreview } from './generationChartPreview';
import { beginGenerationRunWrites } from '../../hooks/useGeneration/generationRunWrites';
import { nodeWriteRuntime, writeNode } from '../__tests__/generationNodeWriteTestRuntime';
import type { Connection } from '../../types';

describe('分镜预览创建的文档身份', () => {
    it('当前会话追加预览并在回执后连线', () => {
        const s = nodeWriteRuntime();
        const writes = beginGenerationRunWrites('source', () => true, s.controller.bind);
        let connections: Connection[] = [];
        publishGenerationChartPreview({
            preview: writeNode('chart-preview', { type: 'preview' }),
            connection: { id: 'edge', from: 'source', to: 'chart-preview' },
            writes,
            setNodes: s.runtime.setNodes,
            setConnections: (action) => {
                connections = typeof action === 'function' ? action(connections) : action;
            },
        });
        expect(s.state.nodes.some((node) => node.id === 'chart-preview')).toBe(true);
        expect(connections).toEqual([{ id: 'edge', from: 'source', to: 'chart-preview' }]);
    });

    it('调用时会话已失效则不创建节点、不挂连线', () => {
        const s = nodeWriteRuntime();
        let current = true;
        const writes = beginGenerationRunWrites('source', () => current, s.controller.bind);
        current = false;
        const setConnections = vi.fn();
        publishGenerationChartPreview({
            preview: writeNode('chart-preview', { type: 'preview' }),
            connection: { id: 'edge', from: 'source', to: 'chart-preview' },
            writes,
            setNodes: s.runtime.setNodes,
            setConnections,
        });
        expect(s.state.nodes).toHaveLength(2);
        expect(s.state.nodes.some((node) => node.id === 'chart-preview')).toBe(false);
        expect(setConnections).not.toHaveBeenCalled();
    });

    it('文档 writer 在身份失效时既不写节点也不派发回执', () => {
        let nodes = [writeNode('source')];
        const raw = vi.fn((action: (previous: typeof nodes) => typeof nodes) => {
            nodes = typeof action === 'function' ? action(nodes) : action;
        });
        const receive = vi.fn();
        const writer = bindCanvasDocumentIdentity(raw, () => false);
        writer((previous) => [...previous, writeNode('chart-preview', { type: 'preview' })]);
        expect(raw).not.toHaveBeenCalled();
        expect(commitCanvasNodes(writer, (previous) => ({
            nodes: [...previous, writeNode('chart-preview', { type: 'preview' })],
            result: true,
        }), receive)).toBe(false);
        expect(receive).not.toHaveBeenCalled();
        expect(nodes).toHaveLength(1);
    });

    it('闸门只拦画布身份，Host 仍把带回执的文档 writer 交给发布函数', () => {
        const source = fs.readFileSync(path.resolve('src/app/generation/generationChartPreview.ts'), 'utf8');
        expect(source).toContain('bindCanvasDocumentIdentity');
        expect(source).not.toContain('beginGenerationRunWrites');
        expect(source).not.toContain('new FormData');
        const host = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
        expect(host).toContain('publishGenerationChartPreview');
        expect(host).toContain('setNodes: setNodesFromApp');
        expect(host).toContain("captureGenerationDocumentGuard(documentSession, isCanvasWriteCurrent, '启动分镜批量')");
        expect(host).toContain('beginGenerationRunWrites(nodeId, currentDocument, nodeWrites.bind');
        expect(host).toContain("requireCurrentGenerationDocument(currentDocument, '启动分镜批量')");
        expect(host).toContain("return { generate, generateMusic, generateSpeech, runExpandImage, runEditImage, generateChartBatch }");
    });
});
