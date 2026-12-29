/**
 * Production 硬并发队列：真正使用 queued，按优先级 / 依赖派发，
 * 单任务可暂停、继续、取消、重试。不涉及金额或 Token。
 */

export type ProductionJobStatus =
    | 'queued'
    | 'running'
    | 'paused'
    | 'completed'
    | 'failed'
    | 'cancelled';

export type ProductionJobPriority = 'high' | 'medium' | 'low';

export type ProductionJobAction =
    | 'create_node'
    | 'gen_image'
    | 'create_gen_image'
    | 'create_image_series'
    | 'update_node'
    | 'delete_node'
    | 'cleanup_orphan_nodes'
    | 'connect_nodes'
    | 'connect_multi_refs'
    | 'batch_actions'
    | 'run_generation'
    | 'execute_node'
    | 'retry_step';

const PRODUCTION_JOB_ACTIONS = new Set<ProductionJobAction>([
    'create_node', 'gen_image', 'create_gen_image', 'create_image_series', 'update_node', 'delete_node', 'cleanup_orphan_nodes',
    'connect_nodes', 'connect_multi_refs', 'batch_actions', 'run_generation', 'execute_node', 'retry_step',
]);

export type ProductionJob = {
    id: string;
    runId: string;
    projectId: string | null;
    taskId?: string;
    nodeId: string;
    action: ProductionJobAction;
    actionKey?: string;
    label?: string;
    requestId?: string;
    priority: ProductionJobPriority;
    dependsOn: string[];
    status: ProductionJobStatus;
    currentStep: string;
    createdAt: number;
    startedAt?: number;
    finishedAt?: number;
    lastError?: string;
    retryOf?: string;
    preserveGenerationSettings?: boolean;
};

export type ProductionQueueOccupancy = {
    running: number;
    queued: number;
    paused: number;
    maxConcurrent: number;
};

export type ProductionQueueState = {
    jobs: ProductionJob[];
    maxConcurrent: number;
};

export const PRODUCTION_JOB_QUEUE_LS_KEY = 'qiaodoumayi_production_job_queue_v1';

type ProductionQueueDiskState = {
    version: 1;
    savedAt: number;
    projects: Record<string, ProductionJob[]>;
};

const PRIORITY_RANK: Record<ProductionJobPriority, number> = {
    high: 0,
    medium: 1,
    low: 2,
};

const STEP_LABEL: Record<ProductionJobStatus, string> = {
    queued: '排队等待并发槽',
    running: '生成中',
    paused: '已暂停',
    completed: '已完成',
    failed: '失败，可单独重跑',
    cancelled: '已取消',
};

function text(value: unknown, max = 160): string {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function stringList(value: unknown, max = 24): string[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map((item) => text(item, 80)).filter(Boolean))].slice(0, max);
}

function finiteTime(value: unknown, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function normalizePersistedJob(value: unknown, now: number): ProductionJob | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;
    const id = text(raw.id, 128);
    const runId = text(raw.runId, 128);
    const nodeId = text(raw.nodeId, 128);
    if (!id || !runId || !nodeId) return null;
    const rawStatus = text(raw.status, 24) as ProductionJobStatus;
    const status: ProductionJobStatus = (
        rawStatus === 'running' || rawStatus === 'queued'
            ? 'paused'
            : rawStatus === 'paused' || rawStatus === 'completed' || rawStatus === 'failed' || rawStatus === 'cancelled'
                ? rawStatus
                : 'paused'
    );
    const interrupted = rawStatus === 'running' || rawStatus === 'queued';
    return {
        id,
        runId,
        projectId: text(raw.projectId, 128) || null,
        taskId: text(raw.taskId, 80) || undefined,
        nodeId,
        action: PRODUCTION_JOB_ACTIONS.has(raw.action as ProductionJobAction)
            ? raw.action as ProductionJobAction
            : 'run_generation',
        actionKey: text(raw.actionKey, 240) || undefined,
        label: text(raw.label, 160) || undefined,
        requestId: text(raw.requestId, 200) || undefined,
        priority: normalizeJobPriority(raw.priority),
        dependsOn: stringList(raw.dependsOn),
        status,
        currentStep: interrupted
            ? `应用已重启，等待继续${text(raw.label, 160) ? ` · ${text(raw.label, 160)}` : ''}`
            : text(raw.currentStep, 180) || STEP_LABEL[status],
        createdAt: finiteTime(raw.createdAt, now),
        startedAt: Number.isFinite(Number(raw.startedAt)) ? finiteTime(raw.startedAt, now) : undefined,
        finishedAt: Number.isFinite(Number(raw.finishedAt)) ? finiteTime(raw.finishedAt, now) : undefined,
        lastError: interrupted ? 'interrupted_by_restart' : text(raw.lastError, 300) || undefined,
        retryOf: text(raw.retryOf, 128) || undefined,
        ...(raw.preserveGenerationSettings === true ? { preserveGenerationSettings: true } : {}),
    };
}

function persistedProjectKey(projectId?: string | null): string {
    return text(projectId, 128) || '__unscoped__';
}

/** Serialize by project so one canvas cannot overwrite another canvas' pending work. */
export function serializeProductionQueueState(
    state: ProductionQueueState,
    now = Date.now(),
): ProductionQueueDiskState {
    const projects: Record<string, ProductionJob[]> = {};
    for (const job of state.jobs.slice(-240)) {
        const key = persistedProjectKey(job.projectId);
        (projects[key] ??= []).push(job);
    }
    return { version: 1, savedAt: now, projects };
}

/**
 * Restore persisted jobs without auto-running network work. Jobs that were queued or
 * running when the app exited become paused and must be explicitly resumed.
 */
export function restoreProductionQueueState(
    value: unknown,
    maxConcurrent: number,
    now = Date.now(),
): ProductionQueueState {
    const raw = value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
    const projects = raw.version === 1 && raw.projects && typeof raw.projects === 'object' && !Array.isArray(raw.projects)
        ? raw.projects as Record<string, unknown>
        : {};
    const seen = new Set<string>();
    const jobs: ProductionJob[] = [];
    for (const group of Object.values(projects)) {
        if (!Array.isArray(group)) continue;
        for (const item of group) {
            const job = normalizePersistedJob(item, now);
            if (!job || seen.has(job.id)) continue;
            seen.add(job.id);
            jobs.push(job);
        }
    }
    return {
        jobs: jobs.sort((a, b) => a.createdAt - b.createdAt).slice(-240),
        maxConcurrent: Math.max(1, Math.min(12, Math.floor(maxConcurrent) || 1)),
    };
}

export function normalizeJobPriority(value: unknown): ProductionJobPriority {
    return value === 'high' || value === 'low' ? value : 'medium';
}

export function createProductionJobId(now = Date.now()): string {
    return `job-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function productionJobStepLabel(status: ProductionJobStatus): string {
    return STEP_LABEL[status];
}

export function countProductionOccupancy(
    jobs: ProductionJob[],
    maxConcurrent: number,
): ProductionQueueOccupancy {
    return {
        running: jobs.filter((job) => job.status === 'running').length,
        queued: jobs.filter((job) => job.status === 'queued').length,
        paused: jobs.filter((job) => job.status === 'paused').length,
        maxConcurrent: Math.max(1, Math.min(12, Math.floor(maxConcurrent) || 1)),
    };
}

export function productionDependenciesSatisfied(
    job: ProductionJob,
    jobs: ProductionJob[],
): boolean {
    if (job.dependsOn.length === 0) return true;
    for (const dep of job.dependsOn) {
        const related = jobs.filter((item) => item.id === dep || item.taskId === dep);
        if (related.length === 0) return false;
        if (related.some((item) => item.status !== 'completed' && item.status !== 'cancelled')) {
            return false;
        }
    }
    return true;
}

export function sortProductionQueue(jobs: ProductionJob[]): ProductionJob[] {
    return [...jobs].sort((a, b) => {
        const rank = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (rank !== 0) return rank;
        return a.createdAt - b.createdAt;
    });
}

export function pickNextProductionJobs(
    jobs: ProductionJob[],
    maxConcurrent: number,
    now = Date.now(),
): ProductionJob[] {
    const occupancy = countProductionOccupancy(jobs, maxConcurrent);
    const slots = Math.max(0, occupancy.maxConcurrent - occupancy.running);
    if (slots === 0) return [];
    const ready = sortProductionQueue(jobs).filter((job) =>
        job.status === 'queued' && productionDependenciesSatisfied(job, jobs),
    );
    return ready.slice(0, slots).map((job) => ({
        ...job,
        status: 'running' as const,
        currentStep: job.label ? `${STEP_LABEL.running} · ${job.label}` : STEP_LABEL.running,
        startedAt: job.startedAt ?? now,
    }));
}

export function enqueueProductionJob(
    state: ProductionQueueState,
    input: {
        runId: string;
        projectId?: string | null;
        taskId?: string;
        nodeId: string;
        action?: ProductionJob['action'];
        actionKey?: string;
        label?: string;
        requestId?: string;
        priority?: ProductionJobPriority;
        dependsOn?: string[];
        retryOf?: string;
        preserveGenerationSettings?: boolean;
        now?: number;
        id?: string;
    },
): { state: ProductionQueueState; job: ProductionJob; started: boolean } {
    const nodeId = text(input.nodeId, 128);
    const runId = text(input.runId, 128);
    const action = PRODUCTION_JOB_ACTIONS.has(input.action as ProductionJobAction)
        ? input.action as ProductionJobAction
        : 'run_generation';
    const actionKey = text(input.actionKey, 240);
    const existing = state.jobs.find((job) => {
        if (job.runId !== runId || (job.status !== 'queued' && job.status !== 'running' && job.status !== 'paused')) {
            return false;
        }
        if (actionKey) return job.actionKey === actionKey;
        return (
            (action === 'run_generation' || action === 'execute_node' || action === 'retry_step')
            && job.nodeId === nodeId
            && (job.action === 'run_generation' || job.action === 'execute_node' || job.action === 'retry_step')
        );
    });
    if (existing) {
        return { state, job: existing, started: existing.status === 'running' };
    }
    const now = input.now ?? Date.now();
    const job: ProductionJob = {
        id: text(input.id, 128) || createProductionJobId(now),
        runId,
        projectId: input.projectId ?? null,
        taskId: text(input.taskId, 80) || undefined,
        nodeId,
        action,
        actionKey: actionKey || undefined,
        label: text(input.label, 160) || undefined,
        requestId: text(input.requestId, 200) || undefined,
        priority: normalizeJobPriority(input.priority),
        dependsOn: stringList(input.dependsOn),
        status: 'queued',
        currentStep: text(input.label, 160) ? `${STEP_LABEL.queued} · ${text(input.label, 160)}` : STEP_LABEL.queued,
        createdAt: now,
        retryOf: text(input.retryOf, 128) || undefined,
        ...(input.preserveGenerationSettings === true ? { preserveGenerationSettings: true } : {}),
    };
    return pumpProductionQueue({
        jobs: [...state.jobs, job],
        maxConcurrent: state.maxConcurrent,
    }, now, job.id);
}

export function pumpProductionQueue(
    state: ProductionQueueState,
    now = Date.now(),
    focusId?: string,
): { state: ProductionQueueState; job: ProductionJob; started: boolean } {
    const started = pickNextProductionJobs(state.jobs, state.maxConcurrent, now);
    const startedIds = new Set(started.map((job) => job.id));
    const jobs = state.jobs.map((job) => started.find((item) => item.id === job.id) ?? job);
    const next = { jobs, maxConcurrent: state.maxConcurrent };
    const focus = jobs.find((job) => job.id === focusId) ?? jobs[jobs.length - 1];
    return {
        state: next,
        job: focus ?? started[0] ?? jobs[0],
        started: Boolean(focusId && startedIds.has(focusId)),
    };
}

export function setProductionJobStatus(
    state: ProductionQueueState,
    jobId: string,
    status: ProductionJobStatus,
    extra?: { error?: string; now?: number },
): ProductionQueueState {
    const now = extra?.now ?? Date.now();
    const jobs = state.jobs.map((job) => {
        if (job.id !== jobId) return job;
        const terminal = status === 'completed' || status === 'failed' || status === 'cancelled';
        return {
            ...job,
            status,
            currentStep: extra?.error
                ? text(extra.error, 180)
                : job.label ? `${STEP_LABEL[status]} · ${job.label}` : STEP_LABEL[status],
            lastError: extra?.error ? text(extra.error, 300) : job.lastError,
            startedAt: status === 'running' ? job.startedAt ?? now : job.startedAt,
            finishedAt: terminal ? now : job.finishedAt,
        };
    });
    return pumpProductionQueue({ jobs, maxConcurrent: state.maxConcurrent }, now).state;
}

export function pauseProductionJobs(
    state: ProductionQueueState,
    match: { jobId?: string; taskId?: string; runId?: string },
    now = Date.now(),
): ProductionQueueState {
    const jobs = state.jobs.map((job) => {
        if (job.status !== 'queued' && job.status !== 'running') return job;
        const hit = (match.jobId && job.id === match.jobId)
            || (match.taskId && job.taskId === match.taskId)
            || (match.runId && !match.jobId && !match.taskId && job.runId === match.runId);
        if (!hit) return job;
        if (job.status === 'running') {
            return { ...job, currentStep: '生成中（已请求暂停，待当前请求结束）' };
        }
        return { ...job, status: 'paused' as const, currentStep: STEP_LABEL.paused };
    });
    return { jobs, maxConcurrent: state.maxConcurrent };
}

export function resumeProductionJobs(
    state: ProductionQueueState,
    match: { jobId?: string; taskId?: string; runId?: string },
    now = Date.now(),
): ProductionQueueState {
    const jobs = state.jobs.map((job) => {
        if (job.status !== 'paused') return job;
        const hit = (match.jobId && job.id === match.jobId)
            || (match.taskId && job.taskId === match.taskId)
            || (match.runId && !match.jobId && !match.taskId && job.runId === match.runId);
        if (!hit) return job;
        return {
            ...job,
            status: 'queued' as const,
            currentStep: job.label ? `${STEP_LABEL.queued} · ${job.label}` : STEP_LABEL.queued,
            lastError: undefined,
            finishedAt: undefined,
        };
    });
    return pumpProductionQueue({ jobs, maxConcurrent: state.maxConcurrent }, now).state;
}

export function cancelProductionJobs(
    state: ProductionQueueState,
    match: { jobId?: string; taskId?: string; runId?: string },
    now = Date.now(),
): ProductionQueueState {
    const jobs = state.jobs.map((job) => {
        if (job.status === 'completed' || job.status === 'cancelled') return job;
        const hit = (match.jobId && job.id === match.jobId)
            || (match.taskId && job.taskId === match.taskId)
            || (match.runId && !match.jobId && !match.taskId && job.runId === match.runId);
        if (!hit) return job;
        if (job.status === 'running') {
            return { ...job, currentStep: '生成中（已请求取消，待当前请求结束）', lastError: 'cancel_requested' };
        }
        return {
            ...job,
            status: 'cancelled' as const,
            currentStep: STEP_LABEL.cancelled,
            finishedAt: now,
        };
    });
    return pumpProductionQueue({ jobs, maxConcurrent: state.maxConcurrent }, now).state;
}

export function retryProductionJob(
    state: ProductionQueueState,
    jobId: string,
    now = Date.now(),
): { state: ProductionQueueState; job: ProductionJob | null } {
    const source = state.jobs.find((job) => job.id === jobId);
    if (!source || (source.status !== 'failed' && source.status !== 'cancelled')) {
        return { state, job: null };
    }
    if (source.action !== 'run_generation' && source.action !== 'execute_node' && source.action !== 'retry_step') {
        // Canvas mutations need their original payload reattached by the resumed Agent.
        // A blind retry here could execute a different/stale mutation.
        return { state, job: null };
    }
    return enqueueProductionJob(state, {
        runId: source.runId,
        projectId: source.projectId,
        taskId: source.taskId,
        nodeId: source.nodeId,
        action: 'retry_step',
        actionKey: source.actionKey ? `${source.actionKey}:retry:${now}` : undefined,
        label: source.label,
        requestId: source.requestId,
        priority: source.priority,
        dependsOn: source.dependsOn,
        retryOf: source.id,
        preserveGenerationSettings: source.preserveGenerationSettings,
        now,
    });
}

export function isProductionJobRetryable(job: Pick<ProductionJob, 'status'> & { action?: ProductionJob['action'] }): boolean {
    return (job.status === 'failed' || job.status === 'cancelled')
        && (job.action === 'run_generation' || job.action === 'execute_node' || job.action === 'retry_step');
}

/** 每个任务/节点只返回最新失败，避免旧失败在后续成功后再次被重复提交。 */
export function retryableFailedProductionJobs(jobs: ProductionJob[]): ProductionJob[] {
    const latestByTarget = new Map<string, ProductionJob>();
    for (const job of jobs) {
        const key = job.taskId || job.nodeId || job.id;
        const previous = latestByTarget.get(key);
        if (!previous || job.createdAt > previous.createdAt || (job.createdAt === previous.createdAt && job.id > previous.id)) {
            latestByTarget.set(key, job);
        }
    }
    return [...latestByTarget.values()].filter(isProductionJobRetryable);
}

export function overlayProductionRunStatus(
    current: 'queued' | 'planning' | 'waiting_approval' | 'running' | 'waiting_generation' | 'reviewing' | 'paused' | 'completed' | 'failed',
    occupancy: ProductionQueueOccupancy,
): typeof current {
    if (
        current === 'completed' || current === 'failed' || current === 'paused'
        || current === 'waiting_approval' || current === 'reviewing' || current === 'planning'
    ) return current;
    if (occupancy.running > 0) return 'waiting_generation';
    if (occupancy.queued > 0) return 'queued';
    return current;
}

export function productionRunStatusFromJobs(
    current: 'queued' | 'planning' | 'waiting_approval' | 'running' | 'waiting_generation' | 'reviewing' | 'paused' | 'completed' | 'failed',
    jobs: ProductionJob[],
    maxConcurrent: number,
): typeof current {
    if (
        current === 'completed' || current === 'failed' || current === 'paused'
        || current === 'waiting_approval' || current === 'reviewing' || current === 'planning'
    ) return current;
    const occupancy = countProductionOccupancy(jobs, maxConcurrent);
    const running = jobs.filter((job) => job.status === 'running');
    if (running.some((job) =>
        job.action === 'run_generation' || job.action === 'execute_node' || job.action === 'retry_step',
    )) return 'waiting_generation';
    if (running.length > 0) return 'running';
    if (occupancy.queued > 0) return 'queued';
    return current === 'waiting_generation' ? 'running' : current;
}

export function formatProductionDuration(ms: number): string {
    const safe = Math.max(0, Math.floor(ms));
    const seconds = Math.floor(safe / 1000);
    if (seconds < 60) return `${seconds}秒`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}分${seconds % 60}秒`;
    const hours = Math.floor(minutes / 60);
    return `${hours}小时${minutes % 60}分`;
}
