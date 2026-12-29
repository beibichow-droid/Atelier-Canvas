import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import type { SkillToWorkflowResult } from '../../services/skillToWorkflow.service';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { insertSkillWorkflow } from '../externalInput/insertSkillWorkflow';

const result = { workflowName: '测试流程', steps: [{ name: '一', systemPrompt: '第一步' }, { name: '二', description: '第二步' }] } as SkillToWorkflowResult;
function fixture() {
    const document = createGenerationDocumentSession(); document.replace('A', false);
    let nodes: CanvasNode[] = [], connections: Connection[] = [], groups: NodeGroup[] = [], id = 0;
    const success = vi.fn(), close = vi.fn();
    const ports = { document, view: { x: 10, y: 20, zoom: 1 }, readNodes: () => nodes,
        setNodes: (fn: React.SetStateAction<CanvasNode[]>) => { nodes = typeof fn === 'function' ? fn(nodes) : fn; },
        setConnections: (fn: React.SetStateAction<Connection[]>) => { connections = typeof fn === 'function' ? fn(connections) : fn; },
        setGroups: (fn: React.SetStateAction<NodeGroup[]>) => { groups = typeof fn === 'function' ? fn(groups) : fn; },
        generateId: () => `node-${++id}`, success, close };
    return { ports, read: () => ({ nodes, connections, groups }) };
}
describe('Skill 工作流追加归属', () => {
    it('逐步创建间切换项目，停止后续节点连线分组和成功提示', async () => {
        const s = fixture();
        await insertSkillWorkflow(result, s.ports, async ms => {
            expect(ms).toBe(220); s.ports.document.replace('B', false); s.ports.setNodes([]);
        });
        expect(s.read()).toEqual({ nodes: [], connections: [], groups: [] });
        expect(s.ports.success).not.toHaveBeenCalled(); expect(s.ports.close).not.toHaveBeenCalled();
    });
    it('保持节点位置、提示词、连线和最终分组边界', async () => {
        const s = fixture(), delay = vi.fn(async () => {});
        await insertSkillWorkflow(result, s.ports, delay);
        const { nodes, connections, groups } = s.read();
        expect(nodes).toHaveLength(2); expect(nodes[0]).toMatchObject({ x: 90, y: 140, type: 'custom-agent' });
        expect(nodes[1].x).toBe(610); expect(connections).toHaveLength(1);
        expect(groups[0].nodeIds).toEqual(nodes.map(node => node.id)); expect(groups[0].frameWidth).toBeGreaterThan(520);
        expect(delay).toHaveBeenCalledExactlyOnceWith(220); expect(s.ports.close).toHaveBeenCalledOnce();
    });
});

it('解析前的会话已失效，即使当前文档就绪也不能开始追加', async () => {
    const s = fixture();
    await insertSkillWorkflow(result, { ...s.ports, isCurrent: () => false }, async () => {});
    expect(s.read()).toEqual({ nodes: [], connections: [], groups: [] });
    expect(s.ports.success).not.toHaveBeenCalled(); expect(s.ports.close).not.toHaveBeenCalled();
});

it('同项目关闭会话后停止后续追加，保留已经提交的节点', async () => {
    const s = fixture(); let active = true;
    await insertSkillWorkflow(result, { ...s.ports, isCurrent: () => active }, async () => { active = false; });
    expect(s.read().nodes).toHaveLength(1);
    expect(s.read().connections).toEqual([]); expect(s.read().groups).toEqual([]);
    expect(s.ports.success).not.toHaveBeenCalled(); expect(s.ports.close).not.toHaveBeenCalled();
});

it('延迟 updater 求值时再次检查会话', async () => {
    const s = fixture(); let active = true;
    const updates: Array<React.SetStateAction<CanvasNode[]>> = [];
    await insertSkillWorkflow(result, { ...s.ports, isCurrent: () => active, setNodes: update => { updates.push(update); } }, async () => {});
    active = false;
    for (const update of updates) s.ports.setNodes(update);
    expect(s.read().nodes).toEqual([]); expect(s.ports.success).not.toHaveBeenCalled();
});
