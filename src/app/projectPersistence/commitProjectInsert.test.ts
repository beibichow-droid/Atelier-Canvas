import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
    commitProjectInsert,
    prepareProjectInsertPlacement,
    PROJECT_INSERT_GAP,
    projectInsertOffset,
} from './commitProjectInsert';
import { WORKFLOW_APPEND_OFFSET_X } from '../projectLifecycle/commitWorkflowAppend';
import { createProjectSaveSession } from '../projectLifecycle/projectSaveSession';

const ids = () => { let n = 0; return () => `ins-${++n}`; };
const node = (id: string, extra: Record<string, unknown> = {}) => ({
    id, type: 'text', x: 10, y: 20, width: 200, height: 100, content: id, ...extra,
});

describe('插入项目落点', () => {
    it('空画布使用 80 间距，不走工作流 +20', () => {
        expect(projectInsertOffset([])).toEqual({ x: PROJECT_INSERT_GAP, y: PROJECT_INSERT_GAP });
        expect(PROJECT_INSERT_GAP).not.toBe(WORKFLOW_APPEND_OFFSET_X);
        const placed = prepareProjectInsertPlacement({
            nodes: [node('a')],
            connections: [{ id: 'c', from: 'a', to: 'a' }],
            groups: [{ id: 'g', name: '组', nodeIds: ['a'], createdAt: 1, updatedAt: 1 }],
        }, ids(), []);
        expect(placed.nodes[0]).toMatchObject({ id: 'ins-1', x: 10 + PROJECT_INSERT_GAP, y: 20 + PROJECT_INSERT_GAP });
        expect(placed.connections[0]).toMatchObject({ id: 'ins-2', from: 'ins-1', to: 'ins-1' });
        expect(placed.groups[0]).toMatchObject({ id: 'ins-3', nodeIds: ['ins-1'] });
    });
    it('已有节点时靠右侧排列，Y 仍为 0 偏移', () => {
        const live = [node('keep', { x: 100, width: 50 })];
        expect(projectInsertOffset(live)).toEqual({ x: 100 + 50 + PROJECT_INSERT_GAP, y: 0 });
        const placed = prepareProjectInsertPlacement({
            nodes: [node('a', { x: 5, y: 9 })], connections: [], groups: [],
        }, ids(), live);
        expect(placed.nodes[0]).toMatchObject({ x: 5 + 100 + 50 + PROJECT_INSERT_GAP, y: 9 });
    });
    it('丢掉对端不在本次插入里的连线，并丢掉空分组', () => {
        const placed = prepareProjectInsertPlacement({
            nodes: [node('a')],
            connections: [{ id: 'keep', from: 'a', to: 'a' }, { id: 'drop', from: 'a', to: 'missing' }],
            groups: [
                { id: 'empty', name: '空', nodeIds: ['missing'], createdAt: 1, updatedAt: 1 },
                { id: 'ok', name: '组', nodeIds: ['a', 'missing'], createdAt: 1, updatedAt: 1 },
            ],
        }, ids(), []);
        expect(placed.connections).toHaveLength(1);
        expect(placed.groups).toHaveLength(1);
        expect(placed.groups[0].nodeIds).toEqual(['ins-1']);
        expect(placed.groups[0].collapsedX).toBeUndefined();
    });
    it('折叠分组坐标跟节点用同一偏移', () => {
        const placed = prepareProjectInsertPlacement({
            nodes: [node('a')],
            connections: [],
            groups: [{ id: 'g', name: '组', nodeIds: ['a'], createdAt: 1, updatedAt: 1, collapsedX: 3, collapsedY: 4 }],
        }, ids(), [node('keep', { x: 0, width: 10 })]);
        expect(placed.groups[0]).toMatchObject({
            collapsedX: 3 + 10 + PROJECT_INSERT_GAP,
            collapsedY: 4,
        });
    });
});

describe('插入项目提交', () => {
    it('只追加当前文档，不替换已有节点', () => {
        const setNodes = vi.fn(), setConnections = vi.fn(), setGroups = vi.fn();
        const placed = prepareProjectInsertPlacement({
            nodes: [node('a')],
            connections: [{ id: 'c', from: 'a', to: 'a' }],
            groups: [{ id: 'g', name: '组', nodeIds: ['a'], createdAt: 1, updatedAt: 1 }],
        }, ids(), []);
        expect(commitProjectInsert(placed, { setNodes, setConnections, setGroups }, () => true)).toBe(true);
        expect(setNodes.mock.calls[0][0]([node('keep')])).toEqual([node('keep'), ...placed.nodes]);
        expect(setConnections.mock.calls[0][0]([])).toEqual(placed.connections);
        expect(setGroups.mock.calls[0][0]([])).toEqual(placed.groups);
    });
    it('租约失效时不写画布，延迟 updater 也保持原数组', () => {
        const setNodes = vi.fn(), setConnections = vi.fn(), setGroups = vi.fn();
        const placed = { nodes: [node('late')], connections: [], groups: [] };
        expect(commitProjectInsert(placed, { setNodes, setConnections, setGroups }, () => false)).toBe(false);
        expect(setNodes).not.toHaveBeenCalled();
        let current = true;
        commitProjectInsert(placed, { setNodes, setConnections, setGroups }, () => current);
        current = false;
        const previous = [node('keep')];
        expect(setNodes.mock.calls[0][0](previous)).toBe(previous);
    });
    it('无节点时不提交，避免空追加', () => {
        const setNodes = vi.fn();
        expect(commitProjectInsert({ nodes: [], connections: [], groups: [] }, {
            setNodes, setConnections: vi.fn(), setGroups: vi.fn(),
        }, () => true)).toBe(false);
        expect(setNodes).not.toHaveBeenCalled();
    });
    it('打开或清空 replace 保存会话后，迟到插入不能写另一份画布', () => {
        const session = createProjectSaveSession();
        session.activate();
        const submission = session.capture({
            nodes: [], connections: [], view: { x: 0, y: 0, zoom: 1 }, groups: [],
            canvasTextBoxes: [], canvasDoodleStrokes: [],
        });
        expect(submission).toBeTruthy();
        const setNodes = vi.fn();
        session.replace(false);
        expect(commitProjectInsert({ nodes: [node('late')], connections: [], groups: [] }, {
            setNodes, setConnections: vi.fn(), setGroups: vi.fn(),
        }, submission!.isCurrent)).toBe(false);
        expect(setNodes).not.toHaveBeenCalled();
    });
});

describe('插入与打开/工作流边界', () => {
    it('协议模块不替换文档、不改项目身份、不引用 App', () => {
        const source = readFileSync(resolve(__dirname, 'commitProjectInsert.ts'), 'utf8');
        const prepare = readFileSync(resolve(__dirname, 'prepareProjectInsert.ts'), 'utf8');
        const hook = readFileSync(resolve(__dirname, 'useProjectInsert.ts'), 'utf8');
        const manager = readFileSync(resolve(__dirname, '../../hooks/useProjectManager.ts'), 'utf8');
        const open = readFileSync(resolve(__dirname, 'useProjectOpening.ts'), 'utf8');
        const replace = readFileSync(resolve(__dirname, '../projectLifecycle/commitProjectImport.ts'), 'utf8');
        for (const text of [source, prepare, hook]) {
            expect(text).not.toContain('document.replace');
            expect(text).not.toContain('setCurrentProjectId');
            expect(text).not.toContain('markClean');
            expect(text).not.toContain('setView');
            expect(text).not.toContain('setHistory');
            expect(text).not.toContain('commitProjectImport');
            expect(text).not.toContain('prepareProjectOpen');
            expect(text).not.toContain("from '../../App'");
            expect(text).not.toContain('generate()');
        }
        expect(source).toContain('commitWorkflowAppend');
        expect(source).toContain('PROJECT_INSERT_GAP');
        expect(source).not.toContain('WORKFLOW_APPEND_OFFSET');
        expect(prepare).toContain('if (!isCurrent()) return null');
        expect(prepare).not.toContain('setNodes');
        expect(hook).toContain('saveSession.capture()');
        expect(hook).toContain('nodesRef.current');
        expect(manager).toContain('useProjectInsert');
        expect(manager).not.toContain('prepareProjectInsertPlacement');
        expect(open).not.toContain('useProjectInsert');
        expect(open).not.toContain('commitProjectInsert');
        expect(replace).not.toContain('commitProjectInsert');
        expect(replace).toContain('ports.clear');
    });
});
