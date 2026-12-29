/**
 * ProductionRun is the durable, production-oriented envelope above the legacy
 * creative project and one Canvas Agent turn.  It intentionally stores only
 * compact facts (ids, status and summaries), never media payloads or prompts.
 */

import type { SafeCanvasAgentState } from './canvasAgentBridgeState';
import type { ChatAgentCreativeProject, CreativeTaskStatus } from './chatAgentCreativeProject';
import type { ProductionJob } from './productionJobQueue';
import {
    canvasProductionMaxConcurrentJobs,
    loadCanvasProductionPermission,
} from './canvasProductionPermission';

export type ProductionRunStatus =
    | 'queued'
    | 'planning'
    | 'waiting_approval'
    | 'running'
    | 'waiting_generation'
    | 'reviewing'
    | 'paused'
    | 'completed'
    | 'failed';

export type ProductionScopeKind = 'selection' | 'group' | 'viewport' | 'project';
export type ProductionPermissionProfile = 'preview' | 'supervised' | 'production' | 'studio';

export type ProductionScope = {
    kind: ProductionScopeKind;
    projectId: string | null;
    nodeIds: string[];
    groupId?: string;
    label: string;
    capturedStateVersion: number;
};

export type ProductionRunTaskStatus =
    | 'queued'
    | 'pending'
    | 'ready'
    | 'running'
    | 'review'
    | 'completed'
    | 'blocked';

export type ProductionRunTask = {
    id: string;
    title: string;
    category: string;
    quantity: number;
    status: ProductionRunTaskStatus;
    nodeIds: string[];
    note?: string;
    priority?: 'high' | 'medium' | 'low';
    dependsOn?: string[];
};

export type ProductionArtifact = {
    nodeId: string;
    taskId?: string;
    kind: 'input' | 'output' | 'delivery';
    status: 'pending' | 'generating' | 'ready' | 'failed';
    fileName?: string;
    savedPath?: string;
    savedAt?: number;
    error?: string;
};

export type ProductionRunDeliveryConfig = {
    autoSave: boolean;
    directory: string;
    fileNameTemplate: string;
    collisionPolicy: 'increment' | 'skip' | 'overwrite';
};

export type ProductionRunDeliveryFile = {
    nodeId: string;
    sourceKey?: string;
    fileName: string;
    path: string;
    savedAt: number;
};

export type ProductionRunDelivery = {
    config: ProductionRunDeliveryConfig;
    status: 'disabled' | 'pending' | 'saving' | 'completed' | 'failed';
    files: ProductionRunDeliveryFile[];
    error?: string;
};

export type ProductionChangeSet = {
    id: string;
    beforeRevision: number;
    afterRevision: number;
    nodeIds: string[];
    destructive: boolean;
    createdAt: number;
};

export type ProductionApproval = {
    id: string;
    question: string;
    status: 'pending' | 'approved' | 'rejected';
    selectedId?: string;
    createdAt: number;
    resolvedAt?: number;
};

export type ProductionRunEventKind =
    | 'run.created'
    | 'run.resumed'
    | 'status.changed'
    | 'plan.updated'
    | 'tool.completed'
    | 'tool.aborted'
    | 'approval.requested'
    | 'approval.resolved'
    | 'permission.changed'
    | 'canvas.changed'
    | 'delivery.completed'
    | 'delivery.failed'
    | 'run.undone'
    | 'run.completed'
    | 'run.failed'
    | 'run.summary';

export type ProductionRunEvent = {
    id: string;
    sequence: number;
    at: number;
    kind: ProductionRunEventKind;
    summary: string;
    sourceId?: string;
    tool?: string;
    action?: string;
    ok?: boolean;
    nodeIds?: string[];
    beforeRevision?: number;
    afterRevision?: number;
};

export type ProductionExecutionLimits = {
    maxConcurrentJobs: number;
};

export type ProductionPreflight = {
    estimatedJobCount: number;
    inputNodeCount: number;
    riskLevel: 'low' | 'medium' | 'high';
    requiresApproval: string[];
    warnings: string[];
    summary: string;
};

export type ProductionPendingToolCall = {
    toolCallId: string;
    tool: string;
    action?: string;
    summary: string;
    abortReason?: 'ABORTED_BEFORE_DISPATCH' | 'interrupted';
};

export type ProductionRun = {
    version: 1;
    id: string;
    projectId: string | null;
    name: string;
    goal: string;
    status: ProductionRunStatus;
    scope: ProductionScope;
    permissionProfile: ProductionPermissionProfile;
    executionLimits: ProductionExecutionLimits;
    preflight: ProductionPreflight;
    tasks: ProductionRunTask[];
    artifacts: ProductionArtifact[];
    approvals: ProductionApproval[];
    changeSets: ProductionChangeSet[];
    events: ProductionRunEvent[];
    pendingToolCalls: ProductionPendingToolCall[];
    recipeId?: string;
    recipeVersion?: number;
    delivery?: ProductionRunDelivery;
    currentStateVersion: number;
    startedAt: number;
    updatedAt: number;
    completedAt?: number;
    lastError?: string;
};

type UnknownRecord = Record<string, unknown>;

const MAX_EVENTS = 200;
const MAX_NODE_IDS = 80;
const TERMINAL_STATUSES = new Set<ProductionRunStatus>(['completed', 'failed']);

function text(value: unknown, max = 300): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function stringList(value: unknown, max = MAX_NODE_IDS): string[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((item) => text(item, 128)).filter(Boolean))].slice(0, max);
}

function finiteInt(value: unknown, fallback = 0): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

export function productionRunMaxConcurrentJobs(value: unknown, fallback = 3): number {
    if (!value || typeof value !== 'object') return Math.max(1, Math.min(12, fallback));
    const raw = value as UnknownRecord;
    const executionLimits = raw.executionLimits && typeof raw.executionLimits === 'object'
        ? raw.executionLimits as UnknownRecord
        : {};
    const legacyBudget = raw.budget && typeof raw.budget === 'object'
        ? raw.budget as UnknownRecord
        : {};
    return Math.max(1, Math.min(
        12,
        Number(executionLimits.maxConcurrentJobs ?? legacyBudget.maxConcurrentJobs) || fallback,
    ));
}

function nextEventId(runId: string, sequence: number): string {
    return `${runId}:event:${sequence}`;
}

function appendEvent(
    run: ProductionRun,
    event: Omit<ProductionRunEvent, 'id' | 'sequence'>,
): ProductionRun {
    if (event.sourceId && run.events.some((item) => item.sourceId === event.sourceId && item.kind === event.kind)) {
        return run;
    }
    const sequence = (run.events[run.events.length - 1]?.sequence ?? 0) + 1;
    const events = [
        ...run.events,
        { ...event, id: nextEventId(run.id, sequence), sequence },
    ].slice(-MAX_EVENTS);
    return { ...run, events, updatedAt: Math.max(run.updatedAt, event.at) };
}

function normalizeRunStatus(value: unknown): ProductionRunStatus {
    const candidate = String(value) as ProductionRunStatus;
    return [
        'queued', 'planning', 'waiting_approval', 'running', 'waiting_generation',
        'reviewing', 'paused', 'completed', 'failed',
    ].includes(candidate) ? candidate : 'planning';
}

function normalizeTaskStatus(value: unknown): ProductionRunTaskStatus {
    const candidate = String(value) as ProductionRunTaskStatus;
    return ['queued', 'pending', 'ready', 'running', 'review', 'completed', 'blocked'].includes(candidate)
        ? candidate
        : 'pending';
}

function normalizePermissionProfile(value: unknown): ProductionPermissionProfile {
    const candidate = String(value) as ProductionPermissionProfile;
    return ['preview', 'supervised', 'production', 'studio'].includes(candidate)
        ? candidate
        : 'supervised';
}

export function normalizeProductionRun(value: unknown): ProductionRun | null {
    if (!value || typeof value !== 'object') return null;
    const raw = value as UnknownRecord;
    const id = text(raw.id, 128);
    const goal = text(raw.goal, 600);
    if (!id || !goal) return null;
    const scopeRaw = raw.scope && typeof raw.scope === 'object' ? raw.scope as UnknownRecord : {};
    const stateVersion = finiteInt(raw.currentStateVersion, finiteInt(scopeRaw.capturedStateVersion));
    const scopeKind = ['selection', 'group', 'viewport', 'project'].includes(String(scopeRaw.kind))
        ? scopeRaw.kind as ProductionScopeKind
        : 'project';
    const eventsRaw = Array.isArray(raw.events) ? raw.events : [];
    const events: ProductionRunEvent[] = eventsRaw
        .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
        .slice(-MAX_EVENTS)
        .map((item, index) => ({
            id: text(item.id, 160) || nextEventId(id, index + 1),
            sequence: finiteInt(item.sequence, index + 1),
            at: finiteInt(item.at, Date.now()),
            kind: String(item.kind || 'status.changed') as ProductionRunEventKind,
            summary: text(item.summary, 300),
            sourceId: text(item.sourceId, 160) || undefined,
            tool: text(item.tool, 80) || undefined,
            action: text(item.action, 80) || undefined,
            ok: typeof item.ok === 'boolean' ? item.ok : undefined,
            nodeIds: stringList(item.nodeIds),
            beforeRevision: Number.isFinite(Number(item.beforeRevision)) ? Number(item.beforeRevision) : undefined,
            afterRevision: Number.isFinite(Number(item.afterRevision)) ? Number(item.afterRevision) : undefined,
        }));
    const tasks: ProductionRunTask[] = (Array.isArray(raw.tasks) ? raw.tasks : [])
        .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
        .slice(0, 48)
        .map((item, index) => ({
            id: text(item.id, 80) || `task-${index + 1}`,
            title: text(item.title, 120) || `任务 ${index + 1}`,
            category: text(item.category, 64) || 'asset',
            quantity: Math.max(1, Math.min(100, Number(item.quantity) || 1)),
            status: normalizeTaskStatus(item.status),
            nodeIds: stringList(item.nodeIds, 40),
            note: text(item.note, 240) || undefined,
            priority: item.priority === 'high' || item.priority === 'low' ? item.priority : item.priority === 'medium' ? 'medium' : undefined,
            dependsOn: stringList(item.dependsOn, 16),
        }));
    const approvals: ProductionApproval[] = (Array.isArray(raw.approvals) ? raw.approvals : [])
        .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
        .slice(-40)
        .map((item, index) => ({
            id: text(item.id, 160) || `${id}:approval:${index + 1}`,
            question: text(item.question, 300),
            status: ['pending', 'approved', 'rejected'].includes(String(item.status))
                ? item.status as ProductionApproval['status']
                : 'pending',
            selectedId: text(item.selectedId, 100) || undefined,
            createdAt: finiteInt(item.createdAt, Date.now()),
            resolvedAt: Number.isFinite(Number(item.resolvedAt)) ? Number(item.resolvedAt) : undefined,
        }));
    const artifacts: ProductionArtifact[] = (Array.isArray(raw.artifacts) ? raw.artifacts : [])
        .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
        .slice(-160)
        .map((item) => ({
            nodeId: text(item.nodeId, 128),
            taskId: text(item.taskId, 80) || undefined,
            kind: ['input', 'output', 'delivery'].includes(String(item.kind))
                ? item.kind as ProductionArtifact['kind']
                : 'output',
            status: ['pending', 'generating', 'ready', 'failed'].includes(String(item.status))
                ? item.status as ProductionArtifact['status']
                : 'pending',
            fileName: text(item.fileName, 240) || undefined,
            savedPath: text(item.savedPath, 1000) || undefined,
            savedAt: Number.isFinite(Number(item.savedAt)) ? Number(item.savedAt) : undefined,
            error: text(item.error, 300) || undefined,
        }))
        .filter((item) => item.nodeId);
    const changeSets: ProductionChangeSet[] = (Array.isArray(raw.changeSets) ? raw.changeSets : [])
        .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
        .slice(-40)
        .map((item, index) => ({
            id: text(item.id, 160) || `${id}:change:${index + 1}`,
            beforeRevision: finiteInt(item.beforeRevision),
            afterRevision: finiteInt(item.afterRevision),
            nodeIds: stringList(item.nodeIds),
            destructive: item.destructive === true,
            createdAt: finiteInt(item.createdAt, Date.now()),
        }));
    const executionLimitsRaw = raw.executionLimits && typeof raw.executionLimits === 'object'
        ? raw.executionLimits as UnknownRecord
        : {};
    // 旧项目仅迁移真正影响执行的并发值；金额字段不会再进入运行模型。
    const legacyBudgetRaw = raw.budget && typeof raw.budget === 'object' ? raw.budget as UnknownRecord : {};
    const preflightRaw = raw.preflight && typeof raw.preflight === 'object' ? raw.preflight as UnknownRecord : {};
    const deliveryRaw = raw.delivery && typeof raw.delivery === 'object' ? raw.delivery as UnknownRecord : null;
    const deliveryConfigRaw = deliveryRaw?.config && typeof deliveryRaw.config === 'object'
        ? deliveryRaw.config as UnknownRecord
        : {};
    const deliveryStatus = String(deliveryRaw?.status || 'disabled');
    const deliveryFiles: ProductionRunDeliveryFile[] = (Array.isArray(deliveryRaw?.files) ? deliveryRaw.files : [])
        .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
        .slice(-160)
        .flatMap((item): ProductionRunDeliveryFile[] => {
            const nodeId = text(item.nodeId, 128);
            const fileName = text(item.fileName, 240);
            const path = text(item.path, 1000);
            if (!nodeId || !fileName || !path) return [];
            return [{
                nodeId,
                sourceKey: text(item.sourceKey, 200) || undefined,
                fileName,
                path,
                savedAt: finiteInt(item.savedAt, Date.now()),
            }];
        });
    return {
        version: 1,
        id,
        projectId: raw.projectId == null || text(raw.projectId, 128) === '' ? null : text(raw.projectId, 128),
        name: text(raw.name, 120) || '生产任务',
        goal,
        status: normalizeRunStatus(raw.status),
        scope: {
            kind: scopeKind,
            projectId: scopeRaw.projectId == null || text(scopeRaw.projectId, 128) === ''
                ? null
                : text(scopeRaw.projectId, 128),
            nodeIds: stringList(scopeRaw.nodeIds),
            groupId: text(scopeRaw.groupId, 128) || undefined,
            label: text(scopeRaw.label, 120) || '整个项目',
            capturedStateVersion: finiteInt(scopeRaw.capturedStateVersion, stateVersion),
        },
        permissionProfile: normalizePermissionProfile(raw.permissionProfile),
        executionLimits: {
            maxConcurrentJobs: productionRunMaxConcurrentJobs({ executionLimits: executionLimitsRaw, budget: legacyBudgetRaw }),
        },
        preflight: {
            estimatedJobCount: finiteInt(preflightRaw.estimatedJobCount),
            inputNodeCount: finiteInt(preflightRaw.inputNodeCount),
            riskLevel: ['low', 'medium', 'high'].includes(String(preflightRaw.riskLevel))
                ? preflightRaw.riskLevel as ProductionPreflight['riskLevel']
                : 'low',
            requiresApproval: stringList(preflightRaw.requiresApproval, 12),
            warnings: stringList(preflightRaw.warnings, 12),
            summary: text(preflightRaw.summary, 300) || '等待生产计划',
        },
        tasks,
        artifacts,
        approvals,
        changeSets,
        events,
        pendingToolCalls: (Array.isArray(raw.pendingToolCalls) ? raw.pendingToolCalls : [])
            .filter((item): item is UnknownRecord => Boolean(item) && typeof item === 'object')
            .slice(0, 48)
            .map((item): ProductionPendingToolCall => ({
                toolCallId: text(item.toolCallId, 160),
                tool: text(item.tool, 80) || 'execute_canvas_action',
                action: text(item.action, 80) || undefined,
                summary: text(item.summary, 300) || text(item.tool, 80) || '待执行步骤',
                abortReason: item.abortReason === 'ABORTED_BEFORE_DISPATCH' || item.abortReason === 'interrupted'
                    ? item.abortReason
                    : undefined,
            }))
            .filter((item) => item.toolCallId),
        recipeId: text(raw.recipeId, 128) || undefined,
        recipeVersion: Number.isFinite(Number(raw.recipeVersion))
            ? Math.max(1, finiteInt(raw.recipeVersion, 1))
            : undefined,
        delivery: deliveryRaw ? {
            config: {
                autoSave: deliveryConfigRaw.autoSave === true,
                directory: text(deliveryConfigRaw.directory, 1000),
                fileNameTemplate: text(deliveryConfigRaw.fileNameTemplate, 240) || '{{recipeName}}_{{date}}_{{index}}',
                collisionPolicy: ['increment', 'skip', 'overwrite'].includes(String(deliveryConfigRaw.collisionPolicy))
                    ? deliveryConfigRaw.collisionPolicy as ProductionRunDeliveryConfig['collisionPolicy']
                    : 'increment',
            },
            // “saving” 只代表当前进程正在写盘；应用重启后必须回到 pending 精准续跑。
            status: deliveryStatus === 'saving'
                ? 'pending'
                : ['disabled', 'pending', 'completed', 'failed'].includes(deliveryStatus)
                ? deliveryStatus as ProductionRunDelivery['status']
                : 'disabled',
            files: deliveryFiles,
            error: text(deliveryRaw.error, 300) || undefined,
        } : undefined,
        currentStateVersion: stateVersion,
        startedAt: finiteInt(raw.startedAt, Date.now()),
        updatedAt: finiteInt(raw.updatedAt, Date.now()),
        completedAt: Number.isFinite(Number(raw.completedAt)) ? Number(raw.completedAt) : undefined,
        lastError: text(raw.lastError, 300) || undefined,
    };
}

export function resolveProductionScope(state: SafeCanvasAgentState): ProductionScope {
    const stateVersion = finiteInt(state.stateVersion, state.updatedAt);
    const selected = [...new Set([
        ...(state.selectedNodeIds ?? []),
        ...(state.selectedNodeId ? [state.selectedNodeId] : []),
    ])].slice(0, MAX_NODE_IDS);
    if (selected.length > 0) {
        const groups = [...new Set(selected
            .map((id) => state.nodes.find((node) => node.id === id)?.projectVersionGroup)
            .filter(Boolean))] as string[];
        if (selected.length > 1 && groups.length === 1) {
            return {
                kind: 'group', projectId: state.projectId, nodeIds: selected,
                groupId: groups[0], label: `方案组 · ${groups[0]}`, capturedStateVersion: stateVersion,
            };
        }
        return {
            kind: 'selection', projectId: state.projectId, nodeIds: selected,
            label: `当前选择 · ${selected.length} 个节点`, capturedStateVersion: stateVersion,
        };
    }
    const viewportIds = state.nodes.filter((node) => node.isInViewport).map((node) => node.id).slice(0, MAX_NODE_IDS);
    if (viewportIds.length > 0 && viewportIds.length < state.nodes.length) {
        return {
            kind: 'viewport', projectId: state.projectId, nodeIds: viewportIds,
            label: `当前视口 · ${viewportIds.length} 个节点`, capturedStateVersion: stateVersion,
        };
    }
    return {
        kind: 'project', projectId: state.projectId, nodeIds: [],
        label: '整个项目', capturedStateVersion: stateVersion,
    };
}

function createRunId(now: number): string {
    const random = Math.random().toString(36).slice(2, 8);
    return `production-${now.toString(36)}-${random}`;
}

export function beginProductionRun(input: {
    goal: string;
    state: SafeCanvasAgentState;
    existing?: ProductionRun | null;
    reuseActive?: boolean;
    now?: number;
    permissionProfile?: ProductionPermissionProfile;
}): ProductionRun {
    const now = input.now ?? Date.now();
    const existing = normalizeProductionRun(input.existing);
    if (
        input.reuseActive && existing && !TERMINAL_STATUSES.has(existing.status) &&
        existing.projectId === input.state.projectId
    ) {
        const resumed = reconcileProductionRunPermission(
            existing,
            input.permissionProfile ?? loadCanvasProductionPermission(),
            now,
        );
        return appendEvent(
            { ...resumed, goal: text(input.goal, 600) || resumed.goal, status: 'planning', updatedAt: now },
            { kind: 'run.resumed', at: now, summary: '继续当前生产任务' },
        );
    }
    const id = createRunId(now);
    const goal = text(input.goal, 600) || '继续当前画布生产';
    const scope = resolveProductionScope(input.state);
    const permissionProfile = input.permissionProfile ?? loadCanvasProductionPermission();
    const run: ProductionRun = {
        version: 1,
        id,
        projectId: input.state.projectId,
        name: goal.slice(0, 36),
        goal,
        status: 'planning',
        scope,
        permissionProfile,
        executionLimits: {
            maxConcurrentJobs: canvasProductionMaxConcurrentJobs(permissionProfile),
        },
        preflight: {
            estimatedJobCount: 0,
            inputNodeCount: scope.nodeIds.length,
            riskLevel: /删除|清理|覆盖|发布|上传|导出|delete|remove|publish|upload|overwrite/i.test(goal)
                ? 'high'
                : scope.kind === 'project'
                  ? 'medium'
                  : 'low',
            requiresApproval: [
                ...(/删除|清理|覆盖|delete|remove|overwrite/i.test(goal) ? ['破坏性画布操作'] : []),
                ...(/发布|上传|发送|publish|upload|send/i.test(goal) ? ['外部发布或上传'] : []),
            ],
            warnings: scope.kind === 'project' ? ['当前作用范围是整个项目，将优先渐进读取。'] : [],
            summary: `检查 ${scope.label}，等待 Agent 生成生产计划`,
        },
        tasks: [], artifacts: [], approvals: [], changeSets: [], events: [], pendingToolCalls: [],
        currentStateVersion: scope.capturedStateVersion,
        startedAt: now,
        updatedAt: now,
    };
    return appendEvent(run, {
        kind: 'run.created', at: now,
        summary: `创建生产任务，范围：${scope.label}`,
        beforeRevision: scope.capturedStateVersion,
    });
}

export function updateProductionRunPermission(
    run: ProductionRun,
    permissionProfile: ProductionPermissionProfile,
    now = Date.now(),
): ProductionRun {
    const next = reconcileProductionRunPermission(run, permissionProfile, now);
    if (next === run) return run;
    return appendEvent(next, {
        kind: 'permission.changed',
        at: now,
        summary: `权限档位切换为 ${permissionProfile}`,
    });
}

export function reconcileProductionRunPermission(
    run: ProductionRun,
    permissionProfile = loadCanvasProductionPermission(),
    now = Date.now(),
): ProductionRun {
    const maxConcurrentJobs = canvasProductionMaxConcurrentJobs(permissionProfile);
    if (
        run.permissionProfile === permissionProfile &&
        productionRunMaxConcurrentJobs(run) === maxConcurrentJobs
    ) return run;
    const next: ProductionRun = {
        ...run,
        permissionProfile,
        executionLimits: { ...run.executionLimits, maxConcurrentJobs },
        updatedAt: now,
    };
    return { ...next, preflight: deriveProductionPreflight(next) };
}

function mapCreativeTaskStatus(status: CreativeTaskStatus): ProductionRunTaskStatus {
    return ({
        pending: 'pending', approved: 'ready', generating: 'running', review: 'review',
        completed: 'completed', blocked: 'blocked',
    } as const)[status];
}

function statusFromCreativeProject(project: ChatAgentCreativeProject): ProductionRunStatus {
    if (project.phase === 'awaiting_approval') return 'waiting_approval';
    if (project.phase === 'completed') return 'completed';
    if (project.phase === 'review') return 'reviewing';
    if (project.tasks.some((task) => task.status === 'generating')) return 'waiting_generation';
    if (project.phase === 'producing') return 'running';
    return 'planning';
}

export function syncProductionRunFromCreativeProject(
    runValue: ProductionRun,
    project: ChatAgentCreativeProject,
    now = Date.now(),
): ProductionRun {
    // 已结束的生产任务是终态，避免较晚到达的 Agent 项目快照把它重新写回“生成中”。
    if (runValue.status === 'completed' || runValue.status === 'failed') return runValue;
    const tasks: ProductionRunTask[] = project.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        category: task.category,
        quantity: task.quantity,
        status: mapCreativeTaskStatus(task.status),
        nodeIds: [...task.generationNodeIds],
        note: task.note,
        priority: task.priority,
        dependsOn: [...task.dependsOn],
    }));
    const artifacts: ProductionArtifact[] = tasks.flatMap((task) => task.nodeIds.map((nodeId) => ({
        nodeId,
        taskId: task.id,
        kind: 'output' as const,
        status: task.status === 'completed'
            ? 'ready' as const
            : task.status === 'blocked'
              ? 'failed' as const
              : task.status === 'running'
                ? 'generating' as const
                : 'pending' as const,
    })));
    const status = statusFromCreativeProject(project);
    const changed = JSON.stringify(runValue.tasks) !== JSON.stringify(tasks) || runValue.status !== status;
    let run: ProductionRun = {
        ...runValue,
        name: project.name || runValue.name,
        goal: project.goal || runValue.goal,
        status,
        tasks,
        artifacts,
        preflight: deriveProductionPreflight({ ...runValue, tasks, artifacts }),
        updatedAt: now,
        completedAt: status === 'completed' ? now : undefined,
    };
    if (changed) {
        run = appendEvent(run, {
            kind: 'plan.updated', at: now,
            summary: `生产计划已同步：${tasks.length} 个任务`,
            sourceId: `plan:${project.updatedAt}`,
        });
    }
    return run;
}

export function deriveProductionPreflight(
    run: Pick<ProductionRun, 'goal' | 'scope' | 'tasks' | 'artifacts' | 'permissionProfile'>,
): ProductionPreflight {
    const estimatedJobCount = run.tasks.reduce(
        (sum, task) => sum + Math.max(1, Number(task.quantity) || 1),
        0,
    );
    const destructive = /删除|清理|覆盖|delete|remove|overwrite/i.test(run.goal);
    const external = /发布|上传|发送|publish|upload|send/i.test(run.goal);
    const highVolume = estimatedJobCount >= 8;
    const riskLevel: ProductionPreflight['riskLevel'] = destructive || external
        ? 'high'
        : highVolume || run.scope.kind === 'project'
          ? 'medium'
          : 'low';
    const requiresApproval = [
        ...(destructive ? ['破坏性画布操作'] : []),
        ...(external ? ['外部发布或上传'] : []),
        ...(highVolume ? ['高批量生成'] : []),
    ];
    const warnings = [
        ...(run.scope.kind === 'project' ? ['当前作用范围是整个项目，将优先渐进读取。'] : []),
        ...(estimatedJobCount === 0 ? ['生产计划尚未生成，任务量待确认。'] : []),
        ...(run.permissionProfile === 'preview' ? ['预览模式不会修改画布。'] : []),
    ];
    return {
        estimatedJobCount,
        inputNodeCount: run.scope.nodeIds.length,
        riskLevel,
        requiresApproval,
        warnings,
        summary: estimatedJobCount > 0
            ? `${run.scope.label} · 预计 ${estimatedJobCount} 项生产任务 · ${requiresApproval.length ? '含审批门' : '可按计划执行'}`
            : `检查 ${run.scope.label}，等待 Agent 生成生产计划`,
    };
}

export function updateProductionRunStatus(
    run: ProductionRun,
    status: ProductionRunStatus,
    summary: string,
    now = Date.now(),
): ProductionRun {
    if (run.status === status) return run;
    const next: ProductionRun = {
        ...run,
        status,
        updatedAt: now,
        completedAt: status === 'completed' ? now : run.completedAt,
    };
    return appendEvent(next, {
        kind: status === 'completed' ? 'run.completed' : status === 'failed' ? 'run.failed' : 'status.changed',
        at: now,
        summary: text(summary, 300) || `状态更新为 ${status}`,
    });
}

/** 用户确认画布产物已经就绪时，结束遗留的运行态并同步任务进度。 */
export function completeProductionRunManually(
    run: ProductionRun,
    summary = '用户手动确认本次生产已完成',
    now = Date.now(),
): ProductionRun {
    if (run.status === 'completed') return run;
    return updateProductionRunStatus({
        ...run,
        tasks: run.tasks.map((task) => ({
            ...task,
            status: 'completed' as const,
            note: task.note || '用户已确认产物完成。',
        })),
        artifacts: run.artifacts.map((artifact) => artifact.kind === 'output'
            ? { ...artifact, status: 'ready' as const, error: undefined }
            : artifact),
        pendingToolCalls: [],
        lastError: undefined,
    }, 'completed', summary, now);
}

/**
 * 生成 API 对应的队列 Promise 已成功返回时，把关联任务和产物一并收口。
 * 只有全部关联任务完成才结束整次生产；无法建立关联的旧任务仍可由用户手动完成。
 */
export function reconcileProductionRunCompletionFromJobs(
    run: ProductionRun,
    jobs: ProductionJob[],
    now = Date.now(),
): ProductionRun {
    if (run.status === 'completed' || run.status === 'failed' || jobs.length === 0) return run;
    const runJobs = jobs.filter((job) => (
        job.runId === run.id
        && (job.action === 'run_generation' || job.action === 'execute_node' || job.action === 'retry_step')
    ));
    if (runJobs.length === 0) return run;
    const isBusy = (job: ProductionJob) => job.status === 'queued' || job.status === 'running' || job.status === 'paused';
    if (runJobs.some(isBusy)) return run;

    const jobsForTask = (task: ProductionRunTask) => runJobs.filter((job) => (
        job.taskId === task.id || task.nodeIds.includes(job.nodeId)
    ));
    const tasks = run.tasks.map((task) => {
        const related = jobsForTask(task);
        if (related.length === 0) return task;
        if (related.every((job) => job.status === 'completed')) {
            return { ...task, status: 'completed' as const, note: task.note || '生成 API 已返回产物。' };
        }
        if (related.some((job) => job.status === 'failed' || job.status === 'cancelled')) {
            return { ...task, status: 'blocked' as const, note: related.find((job) => job.lastError)?.lastError || '生成步骤未完成。' };
        }
        return task;
    });
    const artifacts = run.artifacts.map((artifact) => {
        if (artifact.kind !== 'output') return artifact;
        const related = runJobs.filter((job) => job.nodeId === artifact.nodeId);
        if (related.length === 0) return artifact;
        if (related.every((job) => job.status === 'completed')) {
            return { ...artifact, status: 'ready' as const, error: undefined };
        }
        const failed = related.find((job) => job.status === 'failed' || job.status === 'cancelled');
        return failed ? { ...artifact, status: 'failed' as const, error: failed.lastError || '生成步骤未完成。' } : artifact;
    });
    const changed = JSON.stringify(tasks) !== JSON.stringify(run.tasks)
        || JSON.stringify(artifacts) !== JSON.stringify(run.artifacts);
    const next = changed ? { ...run, tasks, artifacts, updatedAt: now } : run;
    const failedJobs = runJobs.filter((job) => job.status === 'failed');
    if (failedJobs.length > 0) {
        return updateProductionRunStatus(
            { ...next, lastError: failedJobs[0].lastError || '生成任务失败' },
            'failed',
            failedJobs[0].lastError || '生成任务失败',
            now,
        );
    }
    const allJobsCompleted = runJobs.every((job) => job.status === 'completed');
    // 没有计划任务的旧运行无法判断“这是最后一次生成”，保留运行态给手动完成兜底。
    const allTasksCompleted = tasks.length > 0 && tasks.every((task) => task.status === 'completed');
    return allJobsCompleted && allTasksCompleted
        ? updateProductionRunStatus(next, 'completed', '生成 API 已返回，生产任务自动完成', now)
        : next;
}

export function updateProductionRunDelivery(
    run: ProductionRun,
    delivery: ProductionRunDelivery,
    now = Date.now(),
): ProductionRun {
    const next = { ...run, delivery, updatedAt: Math.max(now, run.updatedAt + 1) };
    if (delivery.status !== 'completed' && delivery.status !== 'failed') return next;
    return appendEvent(next, {
        kind: delivery.status === 'completed' ? 'delivery.completed' : 'delivery.failed',
        at: next.updatedAt,
        sourceId: `${run.id}:delivery:${delivery.status}`,
        summary: delivery.status === 'completed'
            ? `已保存 ${delivery.files.length} 个成品到 ${delivery.config.directory}`
            : `成品保存失败：${delivery.error || '未知错误'}`,
        ok: delivery.status === 'completed',
        nodeIds: delivery.files.map((file) => file.nodeId),
    });
}

export function recordProductionToolStep(
    run: ProductionRun,
    step: {
        id: string;
        tool: string;
        action?: string;
        summary: string;
        ok: boolean;
        targetNodeId?: string;
        submittedNodeIds?: string[];
    },
    stateVersion?: number,
    now = Date.now(),
): ProductionRun {
    const nodeIds = [...new Set([
        ...(step.targetNodeId ? [step.targetNodeId] : []),
        ...(step.submittedNodeIds ?? []),
    ])];
    const next = appendEvent(run, {
        kind: 'tool.completed', at: now, sourceId: step.id,
        summary: text(step.summary, 300) || step.tool,
        tool: text(step.tool, 80), action: text(step.action, 80) || undefined,
        ok: step.ok, nodeIds,
        afterRevision: stateVersion,
    });
    return stateVersion == null ? next : { ...next, currentStateVersion: Math.max(next.currentStateVersion, stateVersion) };
}

export function requestProductionApproval(
    run: ProductionRun,
    request: { toolCallId: string; question: string },
    now = Date.now(),
): ProductionRun {
    const existing = run.approvals.find((item) => item.id === request.toolCallId);
    const approvals = existing
        ? run.approvals
        : [...run.approvals, {
            id: request.toolCallId,
            question: text(request.question, 300),
            status: 'pending' as const,
            createdAt: now,
        }].slice(-40);
    const next = appendEvent({ ...run, status: 'waiting_approval', approvals, updatedAt: now }, {
        kind: 'approval.requested', at: now, sourceId: request.toolCallId,
        summary: text(request.question, 300) || '等待用户批准',
    });
    return next;
}

export function resolveProductionApproval(
    run: ProductionRun,
    approvalId: string,
    selectedId: string,
    now = Date.now(),
): ProductionRun {
    const normalizedSelection = text(selectedId, 100);
    const rejected = /cancel|reject|取消|拒绝/i.test(normalizedSelection);
    const approvals = run.approvals.map((item) => item.id === approvalId ? {
        ...item,
        status: rejected ? 'rejected' as const : 'approved' as const,
        selectedId: normalizedSelection,
        resolvedAt: now,
    } : item);
    return appendEvent({ ...run, status: rejected ? 'paused' : 'running', approvals, updatedAt: now }, {
        kind: 'approval.resolved', at: now, sourceId: approvalId,
        summary: rejected ? '用户未批准本次操作' : '用户已批准，继续生产',
    });
}

export function finalizeProductionRun(input: {
    run: ProductionRun;
    runContext: {
        initialStateVersion: number;
        latestStateVersion: number;
        toolCalls: Array<{
            toolCallId: string;
            tool: string;
            action?: string;
            nodeIds: string[];
            ok: boolean;
            error?: string;
            beforeRevision?: number;
            afterRevision?: number;
        }>;
        completion: { status: 'pending' | 'verified' | 'waiting' | 'incomplete' | 'error'; condition?: string };
        executionSummary?: {
            referenceNodeIds: string[];
            memoryIds: string[];
            submittedNodeIds: string[];
            completedTaskIds: string[];
            failedActionCount: number;
            retryActionCount: number;
        };
    };
    project?: ChatAgentCreativeProject | null;
    now?: number;
}): ProductionRun {
    const now = input.now ?? Date.now();
    let run = input.project
        ? syncProductionRunFromCreativeProject(input.run, input.project, now)
        : input.run;
    for (const call of input.runContext.toolCalls) {
        run = appendEvent(run, {
            kind: 'tool.completed', at: now, sourceId: call.toolCallId,
            summary: call.error ? `${call.tool}: ${call.error}` : call.tool,
            tool: call.tool, action: call.action, ok: call.ok, nodeIds: call.nodeIds,
            beforeRevision: call.beforeRevision, afterRevision: call.afterRevision,
        });
    }
    const executionSummary = input.runContext.executionSummary;
    if (executionSummary) {
        const summaryId = `${run.id}:summary:${input.runContext.latestStateVersion}:${executionSummary.submittedNodeIds.join(',')}`;
        if (!run.events.some((event) => event.kind === 'run.summary' && event.sourceId === summaryId)) {
            const failure = executionSummary.failedActionCount
                ? `；失败 ${executionSummary.failedActionCount} 项`
                : '';
            const retry = executionSummary.retryActionCount
                ? `；重试 ${executionSummary.retryActionCount} 次`
                : '';
            run = appendEvent(run, {
                kind: 'run.summary',
                at: now,
                sourceId: summaryId,
                nodeIds: [...new Set([
                    ...executionSummary.referenceNodeIds,
                    ...executionSummary.submittedNodeIds,
                ])],
                summary: `采用 ${executionSummary.referenceNodeIds.length} 个参考，使用 ${executionSummary.memoryIds.length} 条记忆，已发送 ${executionSummary.submittedNodeIds.length} 个生成任务，完成 ${executionSummary.completedTaskIds.length} 个执行项${failure}${retry}`,
            });
        }
    }
    const beforeRevision = finiteInt(input.runContext.initialStateVersion, run.scope.capturedStateVersion);
    const afterRevision = finiteInt(input.runContext.latestStateVersion, run.currentStateVersion);
    if (afterRevision > beforeRevision) {
        const nodeIds = [...new Set(input.runContext.toolCalls.flatMap((call) => call.nodeIds))].slice(0, MAX_NODE_IDS);
        const destructive = input.runContext.toolCalls.some((call) =>
            call.action === 'delete_node' || call.action === 'cleanup_orphan_nodes',
        );
        const changeSet: ProductionChangeSet = {
            id: `${run.id}:change:${afterRevision}`,
            beforeRevision, afterRevision, nodeIds, destructive, createdAt: now,
        };
        if (!run.changeSets.some((item) => item.id === changeSet.id)) {
            run = appendEvent({ ...run, changeSets: [...run.changeSets, changeSet].slice(-40) }, {
                kind: 'canvas.changed', at: now, sourceId: changeSet.id,
                summary: `画布从版本 ${beforeRevision} 更新到 ${afterRevision}`,
                nodeIds, beforeRevision, afterRevision,
            });
        }
    }
    run = { ...run, currentStateVersion: Math.max(run.currentStateVersion, afterRevision), updatedAt: now };
    const completion = input.runContext.completion;
    if (completion.status === 'error') {
        return updateProductionRunStatus(
            { ...run, lastError: text(completion.condition, 300) || '生产任务执行失败' },
            'failed', completion.condition || '生产任务执行失败', now,
        );
    }
    if (completion.status === 'waiting') {
        return run.status === 'waiting_approval'
            ? run
            : updateProductionRunStatus(run, 'paused', completion.condition || '生产任务等待继续', now);
    }
    if (run.status === 'completed') return run;
    if (run.tasks.some((task) => task.status === 'running')) {
        return updateProductionRunStatus(run, 'waiting_generation', '生成任务已提交，等待结果', now);
    }
    if (completion.status === 'verified') {
        return updateProductionRunStatus(run, run.tasks.length > 0 ? 'reviewing' : 'completed', '本轮执行已验证', now);
    }
    return updateProductionRunStatus(run, 'running', completion.condition || '生产任务仍在进行', now);
}

export function productionRunProgress(run: ProductionRun): { completed: number; total: number; percent: number } {
    const total = run.tasks.reduce((sum, task) => sum + Math.max(1, task.quantity), 0);
    const completed = run.tasks.reduce(
        (sum, task) => sum + (task.status === 'completed' ? Math.max(1, task.quantity) : 0),
        0,
    );
    return { completed, total, percent: total > 0 ? Math.round((completed / total) * 100) : 0 };
}

export function markProductionRunUndone(
    run: ProductionRun,
    changedCount: number,
    now = Date.now(),
): ProductionRun {
    return appendEvent({
        ...run,
        status: 'paused',
        changeSets: [],
        updatedAt: now,
        completedAt: undefined,
        lastError: undefined,
    }, {
        kind: 'run.undone',
        at: now,
        sourceId: `${run.id}:undo`,
        summary: `已撤销本次生产变化（${Math.max(0, Math.floor(changedCount))} 项）`,
    });
}
