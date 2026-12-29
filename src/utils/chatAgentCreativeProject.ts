/** Persistent creative-project state used by the Canvas Chat Agent. */

import type { SafeCanvasAgentState } from './canvasAgentBridgeState';

export type CreativeProjectPhase = 'draft' | 'awaiting_approval' | 'producing' | 'review' | 'completed';
export type CreativeTaskStatus = 'pending' | 'approved' | 'generating' | 'review' | 'completed' | 'blocked';

export type CreativeStyleBible = {
    summary: string;
    visualLanguage?: string;
    palette?: string;
    composition?: string;
    materials?: string;
    atmosphere?: string;
    mustKeep: string[];
    avoid: string[];
    referenceNodeIds: string[];
    confidence?: 'low' | 'medium' | 'high';
};

export type CreativeProjectTask = {
    id: string;
    title: string;
    category: string;
    description: string;
    quantity: number;
    priority: 'high' | 'medium' | 'low';
    status: CreativeTaskStatus;
    dependsOn: string[];
    generationNodeIds: string[];
    note?: string;
};

export type ChatAgentCreativeProject = {
    version: 1;
    name: string;
    goal: string;
    phase: CreativeProjectPhase;
    styleBible: CreativeStyleBible;
    tasks: CreativeProjectTask[];
    updatedAt: number;
};

type UnknownRecord = Record<string, unknown>;

function cleanText(value: unknown, max = 400): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function cleanList(value: unknown, maxItems = 12, maxText = 120): string[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((item) => cleanText(item, maxText)).filter(Boolean))].slice(0, maxItems);
}

function normalizePriority(value: unknown): CreativeProjectTask['priority'] {
    return value === 'low' || value === 'medium' || value === 'high' ? value : 'medium';
}

function normalizeStatus(value: unknown): CreativeTaskStatus {
    return ['pending', 'approved', 'generating', 'review', 'completed', 'blocked'].includes(String(value))
        ? (value as CreativeTaskStatus)
        : 'pending';
}

function normalizePhase(value: unknown): CreativeProjectPhase {
    return ['draft', 'awaiting_approval', 'producing', 'review', 'completed'].includes(String(value))
        ? (value as CreativeProjectPhase)
        : 'draft';
}

function taskId(raw: UnknownRecord, index: number): string {
    const supplied = cleanText(raw.id, 48).replace(/[^a-zA-Z0-9_-]/g, '-');
    return supplied || `task-${index + 1}`;
}

export function normalizeCreativeProject(value: unknown): ChatAgentCreativeProject | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as UnknownRecord;
    const styleRaw = raw.styleBible && typeof raw.styleBible === 'object' ? (raw.styleBible as UnknownRecord) : {};
    const tasksRaw = Array.isArray(raw.tasks) ? raw.tasks : [];
    const tasks = tasksRaw
        .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
        .slice(0, 24)
        .map((item, index): CreativeProjectTask => ({
            id: taskId(item, index),
            title: cleanText(item.title || item.name, 100) || `资产 ${index + 1}`,
            category: cleanText(item.category, 48) || 'asset',
            description: cleanText(item.description, 360),
            quantity: Math.max(1, Math.min(20, Number(item.quantity) || 1)),
            priority: normalizePriority(item.priority),
            status: normalizeStatus(item.status),
            dependsOn: cleanList(item.dependsOn, 8, 48),
            generationNodeIds: cleanList(item.generationNodeIds, 20, 100),
            note: cleanText(item.note, 240) || undefined,
        }));
    const summary = cleanText(styleRaw.summary, 500);
    const goal = cleanText(raw.goal, 500);
    if (!goal && !summary && tasks.length === 0) return null;
    return {
        version: 1,
        name: cleanText(raw.name, 100) || '创作项目',
        goal,
        phase: normalizePhase(raw.phase),
        styleBible: {
            summary,
            visualLanguage: cleanText(styleRaw.visualLanguage, 280) || undefined,
            palette: cleanText(styleRaw.palette, 200) || undefined,
            composition: cleanText(styleRaw.composition, 200) || undefined,
            materials: cleanText(styleRaw.materials, 200) || undefined,
            atmosphere: cleanText(styleRaw.atmosphere, 160) || undefined,
            mustKeep: cleanList(styleRaw.mustKeep),
            avoid: cleanList(styleRaw.avoid),
            referenceNodeIds: cleanList(styleRaw.referenceNodeIds, 8, 100),
            confidence: ['low', 'medium', 'high'].includes(String(styleRaw.confidence))
                ? (styleRaw.confidence as CreativeStyleBible['confidence'])
                : undefined,
        },
        tasks,
        updatedAt: Number(raw.updatedAt) || Date.now(),
    };
}

export function createCreativeProjectFromPlan(payload: unknown, existing?: ChatAgentCreativeProject | null): ChatAgentCreativeProject | null {
    const raw = payload && typeof payload === 'object' ? payload as UnknownRecord : {};
    const incomingStyleBible = raw.styleBible && typeof raw.styleBible === 'object'
        ? raw.styleBible as UnknownRecord
        : {};
    const candidate = normalizeCreativeProject({
        ...existing,
        ...raw,
        version: 1,
        phase: 'awaiting_approval',
        updatedAt: Date.now(),
        styleBible: { ...(existing?.styleBible ?? {}), ...incomingStyleBible },
    });
    return candidate;
}

export function approveCreativeProject(
    project: ChatAgentCreativeProject,
    options?: { allPending?: boolean },
): ChatAgentCreativeProject {
    return {
        ...project,
        phase: 'producing',
        updatedAt: Date.now(),
        tasks: project.tasks.map((task, index) => {
            if (task.status !== 'pending') return task;
            if (options?.allPending || index === 0) return { ...task, status: 'approved' };
            return task;
        }),
    };
}

export function continueCreativeProjectAfterSubmit(
    project: ChatAgentCreativeProject,
): ChatAgentCreativeProject {
    const hasActive = project.tasks.some(
        (task) => (task.status === 'approved' || task.status === 'generating')
            && task.generationNodeIds.length < Math.max(1, task.quantity),
    );
    if (hasActive) return project;
    const nextPending = project.tasks.find((task) => task.status === 'pending');
    if (!nextPending) return project;
    return {
        ...project,
        phase: 'producing',
        updatedAt: Date.now(),
        tasks: project.tasks.map((task) =>
            task.id === nextPending.id ? { ...task, status: 'approved' } : task,
        ),
    };
}

/**
 * 提交只进入生成中；达到提交数量后可推进下一项，完成状态由真实产物对账。
 */
export function markCreativeProjectTaskSubmitted(
    project: ChatAgentCreativeProject,
    taskId: string,
    nodeId: string,
): ChatAgentCreativeProject {
    const task = project.tasks.find((item) => item.id === taskId);
    if (!task || !nodeId) return project;
    const generationNodeIds = [...new Set([...(task.generationNodeIds || []), nodeId])];
    const submitted = generationNodeIds.length >= Math.max(1, Math.floor(Number(task.quantity) || 1));
    const next = updateCreativeProjectTask(project, {
        taskId: task.id,
        status: 'generating',
        generationNodeIds,
        note: submitted ? '已写入提示词并发送' : '已写入部分提示词并发送',
    });
    return next ? continueCreativeProjectAfterSubmit(next) : project;
}

export function updateCreativeProjectTask(
    project: ChatAgentCreativeProject,
    payload: unknown,
): ChatAgentCreativeProject | null {
    if (!payload || typeof payload !== 'object') return null;
    const raw = payload as UnknownRecord;
    const taskIdValue = cleanText(raw.taskId, 48);
    if (!taskIdValue) return null;
    let matched = false;
    const tasks = project.tasks.map((task) => {
        if (task.id !== taskIdValue) return task;
        matched = true;
        const status = raw.status === undefined ? task.status : normalizeStatus(raw.status);
        return {
            ...task,
            status,
            note: cleanText(raw.note, 240) || task.note,
            generationNodeIds: raw.generationNodeIds === undefined
                ? task.generationNodeIds
                : cleanList(raw.generationNodeIds, 20, 100),
        };
    });
    if (!matched) return null;
    const allDone = tasks.length > 0 && tasks.every((task) => task.status === 'completed');
    const hasReview = tasks.some((task) => task.status === 'review');
    return {
        ...project,
        tasks,
        phase: allDone ? 'completed' : hasReview ? 'review' : 'producing',
        updatedAt: Date.now(),
    };
}

export function buildCreativeProjectContext(project?: ChatAgentCreativeProject | null): string {
    if (!project) return '当前没有已保存的创作计划。';
    const taskLines = project.tasks.map((task) =>
        `- ${task.id}｜${task.title}｜${task.category}｜${task.quantity}项｜${task.status}${task.description ? `｜${task.description}` : ''}`,
    );
    return [
        `项目：${project.name}；阶段：${project.phase}`,
        `目标：${project.goal || '未补充'}`,
        `风格基准：${project.styleBible.summary || '未补充'}`,
        project.styleBible.mustKeep.length ? `必须保留：${project.styleBible.mustKeep.join('；')}` : '',
        project.styleBible.avoid.length ? `避免：${project.styleBible.avoid.join('；')}` : '',
        project.styleBible.referenceNodeIds.length ? `参考节点：${project.styleBible.referenceNodeIds.join(', ')}` : '',
        '任务：',
        ...taskLines,
    ].filter(Boolean).join('\n');
}

export function isCreativeReviewOrganizeTask(task: CreativeProjectTask): boolean {
    const blob = `${task.title} ${task.category} ${task.description}`;
    return /整理|检查|验收|对账|review|qa/i.test(blob);
}

/** 「建立参考图节点」一类准备任务，不能把后续出图提交记到它头上 */
export function isCreativeReferenceSetupTask(task: CreativeProjectTask): boolean {
    const blob = `${task.title} ${task.category} ${task.description}`;
    if (/变体|生成|出图|提交生成/.test(blob)) return false;
    return /参考图节点|建立.{0,8}节点|插入参考|创建参考|input-image/.test(blob);
}

export function isCreativeGenerationTask(task: CreativeProjectTask): boolean {
    if (isCreativeReviewOrganizeTask(task) || isCreativeReferenceSetupTask(task)) return false;
    const blob = `${task.title} ${task.category} ${task.description}`;
    return /生成|变体|出图|提交|海报|插画|立绘|主视觉|封面|详情页/.test(blob)
        || /^(image|video|poster|illustration|ui)$/i.test(task.category);
}

/** 用户原话指定了生成张数时，把创作计划里的「出图/变体」任务 quantity 压到该上限（参考节点任务不动）。 */
export function clampCreativeProjectGenerationQuantity(
    project: ChatAgentCreativeProject,
    maxGenQuantity: number,
): ChatAgentCreativeProject {
    const cap = Math.max(1, Math.min(20, Math.floor(maxGenQuantity)));
    let changed = false;
    const cn: Record<number, string> = {
        1: '一', 2: '两', 3: '三', 4: '四', 5: '五', 6: '六', 7: '七', 8: '八', 9: '九', 10: '十',
    };
    const tasks = project.tasks.map((task) => {
        if (!isCreativeGenerationTask(task) || task.quantity <= cap) return task;
        changed = true;
        const label = `${cn[cap] || String(cap)}张`;
        return {
            ...task,
            quantity: cap,
            title: task.title.replace(/[一二三四五六七八九十两\d]+\s*张/g, label),
            description: task.description.replace(/[一二三四五六七八九十两\d]+\s*张/g, label),
        };
    });
    if (!changed) return project;
    return { ...project, tasks, updatedAt: Date.now() };
}

export function isOpenCreativeProductionTask(task: CreativeProjectTask): boolean {
    return (
        !isCreativeReviewOrganizeTask(task) &&
        !isCreativeReferenceSetupTask(task) &&
        task.status !== 'completed' &&
        (task.status === 'blocked' || task.generationNodeIds.length < Math.max(1, task.quantity))
    );
}

type CreativeCanvasNodeLike = {
    id: string;
    type?: string;
    hasOutput?: boolean;
    hasMedia?: boolean;
    content?: string;
    isGenerating?: boolean;
    errorMsg?: string;
    previewMjImages?: unknown[];
    previewMjVideos?: unknown[];
    settings?: { generatedImages?: unknown[] };
    outputPreview?: string;
};

/** 画布节点没有 hasOutput 字段，需用 content / 预览图判断是否已出图 */
export function canvasNodeHasCreativeOutput(node: CreativeCanvasNodeLike | undefined | null): boolean {
    if (!node) return false;
    if (node.hasOutput) return true;
    if (String(node.content || '').trim()) return true;
    if (String(node.outputPreview || '').trim()) return true;
    if (Array.isArray(node.previewMjImages) && node.previewMjImages.length > 0) return true;
    if (Array.isArray(node.previewMjVideos) && node.previewMjVideos.length > 0) return true;
    if (Array.isArray(node.settings?.generatedImages) && node.settings.generatedImages.length > 0) {
        return true;
    }
    return false;
}

function creativeTaskOutputCount(
    task: CreativeProjectTask,
    nodeById: Map<string, CreativeCanvasNodeLike>,
): { nodes: CreativeCanvasNodeLike[]; outputCount: number; generating: boolean } {
    const nodes = task.generationNodeIds
        .map((id) => nodeById.get(id))
        .filter((n): n is CreativeCanvasNodeLike => Boolean(n));
    return {
        nodes,
        outputCount: nodes.filter((n) => canvasNodeHasCreativeOutput(n)).length,
        generating: nodes.some((n) => n.isGenerating),
    };
}

/**
 * 收尾对账：Agent 跑完后，用画布真实节点状态（hasOutput / isGenerating / errorMsg）
 * 修正创作计划任务与阶段，让「已完成」如实显示。
 * - 有 generationNodeIds 的任务：始终按真实结果对账，修正旧版提前标记的 completed。
 * - submittedThisRun：本轮提交过但尚未归属任何任务的节点，整批挂到数量匹配的生成任务。
 * - 整理/检查类任务：其它生产任务都完成后打勾。
 */
export function syncCreativeProjectWithCanvas(
    project: ChatAgentCreativeProject,
    state: Pick<SafeCanvasAgentState, 'nodes'> | { nodes?: CreativeCanvasNodeLike[] },
    submittedThisRun?: Set<string>,
): ChatAgentCreativeProject {
    const nodeById = new Map((state.nodes ?? []).map((n) => [n.id, n as CreativeCanvasNodeLike]));
    const attributed = new Set<string>();
    const inputImageReady = (state.nodes ?? []).filter((raw) => {
        const n = raw as CreativeCanvasNodeLike;
        if (n.type !== 'input-image' && n.type !== 'preview') return false;
        return Boolean(n.hasMedia || canvasNodeHasCreativeOutput(n));
    }).length;

    let tasks = project.tasks.map((task) => {
        if (
            isCreativeReferenceSetupTask(task) &&
            task.status !== 'completed' &&
            inputImageReady >= Math.max(1, task.quantity)
        ) {
            return { ...task, status: 'completed' as const, note: '参考图节点已就绪。' };
        }
        const { nodes, outputCount, generating } = creativeTaskOutputCount(task, nodeById);
        for (const node of nodes) attributed.add(node.id);
        if (nodes.length === 0) return task.generationNodeIds.length > 0 && !isCreativeReviewOrganizeTask(task) && !isCreativeReferenceSetupTask(task)
            ? { ...task, status: 'blocked' as const, note: '生成节点已不存在，请重新创建或恢复。' }
            : task;
        if (isCreativeReviewOrganizeTask(task) || isCreativeReferenceSetupTask(task)) return task;
        const needed = Math.max(1, task.quantity);
        if (outputCount >= needed && !generating) {
            return { ...task, status: 'completed' as const, note: '已写入提示词并发送' };
        }
        if (generating) {
            return { ...task, status: 'generating' as const };
        }
        const anyError = nodes.some((n) => n.errorMsg);
        if (anyError && !generating) {
            return { ...task, status: 'blocked' as const };
        }
        return { ...task, status: 'generating' as const, note: '已写入提示词并发送' };
    });

    const generatingUnattributed = (state.nodes ?? [])
        .filter((raw) => {
            const n = raw as CreativeCanvasNodeLike;
            return (
                (n.type === 'gen-image' || n.type === 'gen-video') &&
                Boolean(n.isGenerating) &&
                !attributed.has(n.id)
            );
        })
        .map((n) => n.id);
    const submittedIds = new Set<string>([...(submittedThisRun ?? []), ...generatingUnattributed]);
    if (submittedIds.size > 0) {
        const unattributed = [...submittedIds].filter(
            (id) => !attributed.has(id) && nodeById.has(id),
        );
        if (unattributed.length > 0) {
            const openTasks = tasks.filter(isOpenCreativeProductionTask);
            const target =
                openTasks.find(
                    (task) => isCreativeGenerationTask(task) && task.quantity === unattributed.length,
                ) ||
                openTasks.find(
                    (task) =>
                        isCreativeGenerationTask(task) &&
                        (task.status === 'approved' || task.status === 'generating'),
                ) ||
                openTasks.find((task) => task.quantity === unattributed.length) ||
                openTasks.find((task) => task.status === 'approved' || task.status === 'generating') ||
                openTasks[0];
            if (target) {
                tasks = tasks.map((task) => {
                    if (task.id !== target.id) return task;
                    const generationNodeIds = [...new Set([...task.generationNodeIds, ...unattributed])];
                    const { nodes, outputCount, generating } = creativeTaskOutputCount(
                        { ...task, generationNodeIds },
                        nodeById,
                    );
                    const needed = Math.max(1, task.quantity);
                    const status: CreativeTaskStatus =
                        outputCount >= needed && !generating
                            ? 'completed'
                            : 'generating';
                    return {
                        ...task,
                        generationNodeIds,
                        status,
                        note: '已写入提示词并发送',
                    };
                });
            }
        }
    }

    const productionTasks = tasks.filter((task) => !isCreativeReviewOrganizeTask(task));
    const productionDone =
        productionTasks.length > 0 && productionTasks.every((task) => task.status === 'completed');
    if (productionDone) {
        tasks = tasks.map((task) =>
            isCreativeReviewOrganizeTask(task) && task.status !== 'completed'
                ? { ...task, status: 'completed' as const, note: '输出已就绪，请查看画布。' }
                : task,
        );
    }

    const allDone = tasks.length > 0 && tasks.every((task) => task.status === 'completed');
    const hasAnySubmitted = tasks.some(
        (task) => task.status === 'generating' || task.status === 'completed' || task.generationNodeIds.length > 0,
    );
    const phase: CreativeProjectPhase = allDone
        ? 'completed'
        : hasAnySubmitted
          ? 'producing'
          : project.phase;
    if (phase === project.phase && tasks.every((task, index) => task === project.tasks[index])) {
        return project;
    }
    return { ...project, tasks, phase, updatedAt: Date.now() };
}
