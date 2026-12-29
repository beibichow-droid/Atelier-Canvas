import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
    commitWorkflowAppend,
    prepareWorkflowAppend,
    WORKFLOW_APPEND_OFFSET_X,
    WORKFLOW_APPEND_OFFSET_Y,
} from './commitWorkflowAppend';

const ids = () => { let n = 0; return () => `new-${++n}`; };
const node = (id: string, extra: Record<string, unknown> = {}) => ({
    id, type: 'text', x: 0, y: 0, width: 200, height: 100, content: id, ...extra,
});

describe('工作流追加准备', () => {
    it('映射新 ID、偏移坐标并清除执行标记', () => {
        const prepared = prepareWorkflowAppend({
            nodes: [node('a', { settings: { _executeTrigger: 1, ratio: '1:1' } })],
            connections: [{ id: 'c', from: 'a', to: 'a' }],
            groups: [{ id: 'g', name: '组', nodeIds: ['a'], createdAt: 1, updatedAt: 1 }],
        }, ids());
        expect(prepared).toMatchObject({
            nodes: [{ id: 'new-1', x: WORKFLOW_APPEND_OFFSET_X, y: WORKFLOW_APPEND_OFFSET_Y, settings: { ratio: '1:1' } }],
        });
        expect(prepared?.connections[0]).toMatchObject({ id: 'new-2', from: 'new-1', to: 'new-1' });
        expect(prepared?.groups[0]).toMatchObject({ id: 'new-3', nodeIds: ['new-1'] });
    });
    it('缺节点数组时不准备，避免空对象被当成可追加文档', () => {
        expect(prepareWorkflowAppend(null, ids())).toBeNull();
        expect(prepareWorkflowAppend({}, ids())).toBeNull();
        expect(prepareWorkflowAppend({ nodes: {} }, ids())).toBeNull();
    });
    it('去掉 Agent 生成中标记，避免导入后自动显示进行中', () => {
        const prepared = prepareWorkflowAppend({
            nodes: [{ ...node('a'), type: 'custom-agent', isGenerating: true, generationProgress: 40 }],
        }, ids());
        expect(prepared?.nodes[0]).not.toHaveProperty('isGenerating');
        expect(prepared?.nodes[0]).not.toHaveProperty('generationProgress');
    });
    it('imports a retired workflow node as a text record and preserves generated media links', () => {
        const prepared = prepareWorkflowAppend({ nodes: [node('old', { type: 'harness-node', settings: { outputContent: '保留对话结果', _executeTrigger: 1 } }), node('image', { type: 'gen-image', content: 'https://media.test/result.png' })],
            connections: [{ id: 'edge', from: 'old', to: 'image' }] }, ids())!;
        expect(prepared.nodes[0]).toMatchObject({ type: 'text-node', content: '保留对话结果', settings: { text: '保留对话结果' } });
        expect(prepared.nodes[0].settings).not.toHaveProperty('_executeTrigger');
        expect(prepared.nodes[1].content).toBe('https://media.test/result.png');
        expect(prepared.connections[0]).toMatchObject({ from: prepared.nodes[0].id, to: prepared.nodes[1].id });
    });
});

describe('工作流追加提交', () => {
    it('只追加当前文档，不清空已有节点', () => {
        const setNodes = vi.fn(), setConnections = vi.fn(), setGroups = vi.fn();
        const prepared = prepareWorkflowAppend({
            nodes: [node('a')],
            connections: [{ id: 'c', from: 'a', to: 'a' }],
            groups: [{ id: 'g', name: '组', nodeIds: ['a'], createdAt: 1, updatedAt: 1 }],
        }, ids())!;
        commitWorkflowAppend(prepared, { setNodes, setConnections, setGroups }, () => true);
        expect(setNodes.mock.calls[0][0]([node('keep')])).toEqual([node('keep'), ...prepared.nodes]);
        expect(setConnections.mock.calls[0][0]([])).toEqual(prepared.connections);
        expect(setGroups.mock.calls[0][0]([])).toEqual(prepared.groups);
    });
    it('租约失效时不调用 setter，延迟 updater 也保持原数组', () => {
        const setNodes = vi.fn(), setConnections = vi.fn(), setGroups = vi.fn();
        commitWorkflowAppend({ nodes: [node('late')], connections: [], groups: [] }, { setNodes, setConnections, setGroups }, () => false);
        expect(setNodes).not.toHaveBeenCalled();
        let current = true;
        commitWorkflowAppend({ nodes: [node('late')], connections: [], groups: [] }, { setNodes, setConnections, setGroups }, () => current);
        current = false;
        const previous = [node('keep')];
        expect(setNodes.mock.calls[0][0](previous)).toBe(previous);
    });
    it('无分组时不写 groups，避免空追加触发无关渲染', () => {
        const setGroups = vi.fn();
        commitWorkflowAppend({ nodes: [node('a')], connections: [], groups: [] }, {
            setNodes: vi.fn(), setConnections: vi.fn(), setGroups,
        }, () => true);
        expect(setGroups).not.toHaveBeenCalled();
    });
});

describe('追加与替换边界隔离', () => {
    it('协议模块不替换文档、不碰历史、不引用 App 或文件导入提交', () => {
        const source = readFileSync(resolve(__dirname, 'commitWorkflowAppend.ts'), 'utf8');
        expect(source).not.toContain('document.replace');
        expect(source).not.toContain('ports.clear');
        expect(source).not.toContain('setHistory');
        expect(source).not.toContain('commitProjectImport');
        expect(source).not.toContain("from '../../App'");
        expect(source).not.toContain('generate()');
        expect(source).not.toContain('countUrls');
        expect(source).not.toContain('convertUrlsToDataURLs');
        expect(source).not.toContain('mergeCharacterLibrary');
    });
    it('文件导入提交仍走 clear/replace，且不复用追加协议', () => {
        const replace = readFileSync(resolve(__dirname, 'commitProjectImport.ts'), 'utf8');
        expect(replace).toContain('ports.clear');
        expect(replace).not.toContain('commitWorkflowAppend');
        expect(replace).not.toContain('[...prev, ...');
    });
});
