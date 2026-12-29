import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../../types';
import { GROUP_COLORS } from '../../types';
import type { SkillToWorkflowResult } from '../../services/skillToWorkflow.service';
import { createNode } from '../../utils/nodeFactory';
import { calculateGroupBounds, generateGroupId } from '../../utils/groupHelpers';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { commitCanvasNodes } from '../nodeCommands/useCanvasDocumentState';

type Ports = {
    document: GenerationDocumentSession; view: ViewState; readNodes: () => CanvasNode[];
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>; setConnections: Dispatch<SetStateAction<Connection[]>>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>; generateId: () => string;
    success: (message: string) => void; close: () => void;
    isCurrent?: () => boolean;
};

/** 保留逐节点追加和 220 毫秒展示节奏，不替换既有画布文档。 */
export async function insertSkillWorkflow(result: SkillToWorkflowResult, ports: Ports,
    delay: (ms: number) => Promise<void> = ms => new Promise(resolve => window.setTimeout(resolve, ms))) {
    const ids: string[] = [], lease = ports.document.lease();
    const current = () => lease.isCurrent() && (ports.isCurrent?.() ?? true);
    const surviving = (nodes: CanvasNode[]) => ids.every(id => nodes.some(node => node.id === id));
    const commitNode = (reduce: (nodes: CanvasNode[]) => { nodes: CanvasNode[]; result: boolean }) => new Promise<boolean>(resolve => {
        let finished = false;
        const off = ports.document.subscribe(() => { if (!current()) finish(false); });
        const finish = (applied: boolean) => { if (finished) return; finished = true; off(); resolve(applied && current()); };
        if (!current()) { finish(false); return; }
        // 原 writer 的回执在提交后交付，避免用固定等待猜测最后一个节点是否已经存在。
        if (!commitCanvasNodes(ports.setNodes, reduce, finish)) {
            ports.setNodes(nodes => reduce(nodes).nodes);
            finish(current() && surviving(ports.readNodes()));
        }
    });
    for (let index = 0; index < result.steps.length; index++) {
        if (!current() || !surviving(ports.readNodes())) return;
        const step = result.steps[index], id = ports.generateId(), earlierIds = [...ids];
        // Skill 始终提供显式名称，不依赖提交时编号；工厂在 updater 外执行一次。
        const node = createNode(id, 'custom-agent', ports.view.x + 80 + index * 520, ports.view.y + 120,
            step.name || `步骤${index + 1}`, { systemPrompt: step.systemPrompt || step.description || '' }, ports.readNodes());
        const applied = await commitNode(previous => {
            if (!current() || !earlierIds.every(key => previous.some(node => node.id === key))) return { nodes: previous, result: false };
            return { nodes: [...previous, node], result: true };
        });
        if (!applied) return;
        ids.push(id);
        if (index > 0) {
            const edge = { id: ports.generateId(), from: ids[index - 1], to: id };
            ports.setConnections(previous => current() && surviving(ports.readNodes()) ? [...previous, edge] : previous);
        }
        if (index < result.steps.length - 1) await delay(220);
    }
    if (!current() || !surviving(ports.readNodes())) return;
    if (ids.length) {
        const frame = calculateGroupBounds(ids, ports.readNodes()), now = Date.now();
        const group: NodeGroup = { id: generateGroupId(), name: result.workflowName || '未命名工作流',
            color: GROUP_COLORS[0], nodeIds: ids, frameX: frame.x, frameY: frame.y,
            frameWidth: frame.width, frameHeight: frame.height, createdAt: now, updatedAt: now };
        ports.setGroups(previous => current() && surviving(ports.readNodes()) ? [...previous, group] : previous);
    }
    if (!await commitNode(nodes => ({ nodes, result: current() && surviving(nodes) }))) return;
    ports.success(`已根据 Skill 创建 ${result.steps.length} 个节点，已放入分组「${result.workflowName || '未命名工作流'}」`);
    ports.close();
}
