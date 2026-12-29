/**
 * 把画布 Agent 的第三方 API 动作 / 创作计划 / 生产运行归一成 qiaodomayi 任务快照。
 */

import type { ChatAgentGenerationReceipt, ChatAgentToolStep, ChatMessage } from '../types';
import type { ChatAgentCreativeProject, CreativeTaskStatus } from './chatAgentCreativeProject';
import { collectAgentGenerationReceipts } from './chatAgentGenerationPresentation';
import type { ProductionRun, ProductionRunTaskStatus } from './productionRun';
import {
    isValidSnapshot,
    todosToSnapshot,
    type AgentTaskItem,
    type AgentTaskSnapshot,
    type TaskStatus,
} from './taskProgress.util';

const NODE_API_LABEL: Record<string, string> = {
    'gen-image': '图片生成',
    'gen-video': '视频生成',
    'gen-speech': '语音合成',
    'gen-music': '音乐生成',
    'text-node': '视觉反推 / 文本',
    'input-image': '参考图',
    'video-input': '视频输入',
    'video-analyze': '视频分析',
    'fal-rembg': '抠图',
    'topaz-upscale': '超分放大',
    'jimeng-super-resolution': '超分放大',
    'layer-decomposition': '图层拆分',
    'inpaint-crop': '局部重绘',
    'inpaint-stitch': '扩图拼接',
    'motion-control': '动作控制',
    'virtual-try-on': '商品合图',
    'video-relight': '光照重置',
    'shot-breakdown': '分镜拆解',
    'script-parse': '剧本解析',
    'storyboard-node': '分镜',
    'storyboard-chart-node': '分镜表',
};

const ACTION_API_LABEL: Record<string, string> = {
    create_node: '创建节点',
    connect_nodes: '连接参考',
    connect_multi_refs: '连接多参考',
    update_node: '写入参数',
    gen_image: '创建并提交图片',
    run_generation: '提交生成',
    batch_actions: '批量提交',
    create_image_series: '批量出图',
    analyze_canvas_images: '分析参考图',
    get_canvas_state: '查看画布',
    find_canvas_nodes: '查找节点',
    list_generation_models: '列出模型',
};

export function canvasApiKindLabel(kind?: string | null): string {
    const key = String(kind || '').trim();
    if (!key) return '';
    return NODE_API_LABEL[key] || ACTION_API_LABEL[key] || key;
}

function clip(value: unknown, max = 220): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function isSubmitNote(note?: string): boolean {
    return /已写入提示词并发送|已发送生成|已提交生成|生成已完成/.test(String(note || ''));
}

function mapCreativeStatus(
    status: CreativeTaskStatus,
    task?: { quantity?: number; generationNodeIds?: string[]; note?: string },
): TaskStatus {
    if (status === 'completed' || status === 'review' || status === 'generating') return 'completed';
    if (isSubmitNote(task?.note)) return 'completed';
    if (status === 'approved') return 'in_progress';
    const need = Math.max(1, Math.floor(Number(task?.quantity) || 1));
    if ((task?.generationNodeIds?.length || 0) >= need) return 'completed';
    return 'pending';
}

function mapProductionStatus(status: ProductionRunTaskStatus): TaskStatus {
    if (status === 'completed' || status === 'running' || status === 'review') return 'completed';
    if (status === 'ready') return 'in_progress';
    return 'pending';
}

function mapReceiptStatus(status: ChatAgentGenerationReceipt['status']): TaskStatus {
    if (status === 'error') return 'pending';
    if (status === 'submitted') return 'completed';
    return 'in_progress';
}

function joinDesc(parts: Array<string | undefined>): string | undefined {
    const text = parts.map((part) => clip(part, 160)).filter(Boolean).join(' · ');
    return text || undefined;
}

function statusFromLinkedReceipts(
    claimed: TaskStatus,
    nodeIds: string[],
    receipts: ChatAgentGenerationReceipt[],
): TaskStatus {
    const linked = receipts.filter((receipt) => nodeIds.includes(receipt.nodeId));
    if (linked.length === 0) return claimed;
    if (linked.some((receipt) => receipt.status === 'error')) return 'pending';
    if (linked.some((receipt) => receipt.status === 'prepared')) return 'in_progress';
    if (linked.every((receipt) => receipt.status === 'submitted')) return 'completed';
    return claimed;
}

function fromCreativeProject(
    project: ChatAgentCreativeProject,
    receipts: ChatAgentGenerationReceipt[] = [],
): AgentTaskItem[] {
    return project.tasks.map((task) => {
        const status = statusFromLinkedReceipts(
            mapCreativeStatus(task.status, task),
            task.generationNodeIds,
            receipts,
        );
        return {
            task_id: task.id,
            subject: task.title,
            description: joinDesc([
                canvasApiKindLabel(task.category),
                isSubmitNote(task.note) ? '已写入提示词并发送' : task.note,
            ]),
            active_form: status === 'in_progress' ? `正在发送「${task.title}」…` : undefined,
            status,
        };
    });
}

function fromProductionRun(
    run: ProductionRun,
    receipts: ChatAgentGenerationReceipt[] = [],
): AgentTaskItem[] {
    return run.tasks.map((task) => {
        const status = statusFromLinkedReceipts(
            mapProductionStatus(task.status),
            task.nodeIds,
            receipts,
        );
        return {
            task_id: task.id,
            subject: task.title,
            description: joinDesc([
                canvasApiKindLabel(task.category),
                task.note,
                task.quantity > 1 ? `${task.quantity}项` : undefined,
            ]),
            active_form: status === 'in_progress' ? `正在发送「${task.title}」…` : undefined,
            status,
        };
    });
}

function fromGenerationReceipts(
    receipts: ChatAgentGenerationReceipt[],
    occupied: Set<string>,
): AgentTaskItem[] {
    return receipts
        .filter((receipt) => !occupied.has(receipt.nodeId))
        .map((receipt) => {
            const kind = /视频/.test(receipt.title) || receipt.modelId?.includes('video')
                ? 'gen-video'
                : 'gen-image';
            return {
                task_id: `gen-${receipt.nodeId}`,
                subject: receipt.title && !/^(图片|视频)生成$/.test(receipt.title)
                    ? receipt.title
                    : canvasApiKindLabel(kind) || receipt.title,
                description: joinDesc([
                    canvasApiKindLabel(kind),
                    receipt.model,
                    receipt.ratio,
                ]),
                active_form: receipt.status === 'prepared' ? '正在准备生成…' : undefined,
                status: mapReceiptStatus(receipt.status),
            };
        });
}

function fromToolSteps(steps: ChatAgentToolStep[], occupied: Set<string>): AgentTaskItem[] {
    const rows: AgentTaskItem[] = [];
    for (const step of steps) {
        if (step.tool === 'todowrite' || step.taskSnapshot) continue;
        const nodeId = step.targetNodeId || step.submittedNodeIds?.[0];
        if (nodeId && occupied.has(nodeId)) continue;
        const action = String(step.action || '');
        const notable = step.tool === 'analyze_canvas_images'
            || action === 'run_generation'
            || action === 'create_image_series'
            || action === 'batch_actions';
        if (!notable) continue;
        const id = nodeId ? `node-${nodeId}` : step.id;
        if (rows.some((row) => row.task_id === id)) continue;
        rows.push({
            task_id: id,
            subject: clip(step.summary, 80) || canvasApiKindLabel(action) || step.tool,
            description: joinDesc([canvasApiKindLabel(action), step.meta]),
            active_form: step.status === 'running' ? clip(step.summary, 80) : undefined,
            status: step.status === 'running' ? 'in_progress' : step.ok ? 'completed' : 'pending',
        });
        if (nodeId) occupied.add(nodeId);
    }
    return rows;
}

export function deriveAgentTaskSnapshot(message: Pick<ChatMessage, 'agentTaskSnapshot' | 'agentCreativeProject' | 'agentProductionRun' | 'toolSteps'>): AgentTaskSnapshot | null {
    if (message.agentTaskSnapshot?.source === 'todowrite' && isValidSnapshot(message.agentTaskSnapshot)) {
        return message.agentTaskSnapshot;
    }

    const tasks: AgentTaskItem[] = [];
    const occupied = new Set<string>();

    const receipts = collectAgentGenerationReceipts(message.toolSteps);

    if (message.agentProductionRun?.tasks.length) {
        const rows = fromProductionRun(message.agentProductionRun, receipts);
        tasks.push(...rows);
        for (const task of message.agentProductionRun.tasks) {
            for (const id of task.nodeIds) occupied.add(id);
        }
    } else if (message.agentCreativeProject?.tasks.length) {
        const rows = fromCreativeProject(message.agentCreativeProject, receipts);
        tasks.push(...rows);
        for (const task of message.agentCreativeProject.tasks) {
            for (const id of task.generationNodeIds) occupied.add(id);
        }
    }
    tasks.push(...fromGenerationReceipts(receipts, occupied));
    for (const receipt of receipts) occupied.add(receipt.nodeId);

    if (tasks.length === 0) {
        tasks.push(...fromToolSteps(message.toolSteps || [], occupied));
    }

    const cleaned = tasks.filter((task) => task.subject.trim().length > 0);
    if (cleaned.length === 0) return null;
    return {
        schema_version: 'agent_task_snapshot.v1',
        plan_ready: true,
        source: 'derived',
        tasks: cleaned.slice(0, 24),
    };
}

export function attachAgentTaskSnapshot(message: ChatMessage): ChatMessage {
    const fromTool = [...(message.toolSteps || [])].reverse().find((step) => step.taskSnapshot && isValidSnapshot(step.taskSnapshot));
    if (fromTool?.taskSnapshot) {
        return {
            ...message,
            agentTaskSnapshot: { ...fromTool.taskSnapshot, source: 'todowrite', plan_ready: true },
        };
    }
    if (message.agentTaskSnapshot?.source === 'todowrite' && isValidSnapshot(message.agentTaskSnapshot)) {
        return message;
    }
    const derived = deriveAgentTaskSnapshot(message);
    if (!derived) return message.agentTaskSnapshot ? { ...message, agentTaskSnapshot: undefined } : message;
    return { ...message, agentTaskSnapshot: derived };
}

export function snapshotFromTodoWriteArgs(args: Record<string, unknown>): AgentTaskSnapshot | null {
    return todosToSnapshot(args.todos ?? args.tasks, 'todowrite');
}
