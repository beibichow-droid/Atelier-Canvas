import { useSyncExternalStore } from 'react';
import {
    cancelProductionJobs,
    countProductionOccupancy,
    createProductionJobId,
    enqueueProductionJob,
    pumpProductionQueue,
    productionRunStatusFromJobs,
    pauseProductionJobs,
    resumeProductionJobs,
    retryProductionJob,
    retryableFailedProductionJobs,
    setProductionJobStatus,
    PRODUCTION_JOB_QUEUE_LS_KEY,
    restoreProductionQueueState,
    serializeProductionQueueState,
    type ProductionJob,
    type ProductionJobPriority,
    type ProductionQueueOccupancy,
    type ProductionQueueState,
} from '../utils/productionJobQueue';
import { canvasProductionMaxConcurrentJobs, loadCanvasProductionPermission } from '../utils/canvasProductionPermission';
import { getActiveProductionRun, publishProductionRun } from './productionRunStore';
import { archiveProductionHistoryRecord } from '../utils/productionHistory';
import {
    productionRunMaxConcurrentJobs,
    reconcileProductionRunCompletionFromJobs,
    updateProductionRunStatus,
} from '../utils/productionRun';
import { saveProductionRunCheckpoint } from '../utils/productionRunCheckpoint';
import {
    clearMigratedProductionLegacyState,
    getPreloadedProductionState,
    persistProductionState,
    resetProductionStateDomainCacheForTests,
} from '../utils/productionStateSqlite';

type Listener = () => void;
type ProductionJobDispatcher = (job: ProductionJob) => Promise<void>;
type ProductionJobExecutor = () => Promise<unknown>;

function loadPersistedQueueState(): ProductionQueueState {
    const maxConcurrent = canvasProductionMaxConcurrentJobs(loadCanvasProductionPermission());
    const sqlite = getPreloadedProductionState<unknown>('job_queue');
    if (sqlite.ready && sqlite.value !== null) {
        clearMigratedProductionLegacyState(PRODUCTION_JOB_QUEUE_LS_KEY);
        return restoreProductionQueueState(sqlite.value, maxConcurrent);
    }
    try {
        if (typeof localStorage !== 'undefined') {
            const raw = localStorage.getItem(PRODUCTION_JOB_QUEUE_LS_KEY);
            if (raw) {
                const restored = restoreProductionQueueState(JSON.parse(raw), maxConcurrent);
                if (sqlite.ready) {
                    persistProductionState(
                        'job_queue',
                        PRODUCTION_JOB_QUEUE_LS_KEY,
                        serializeProductionQueueState(restored),
                    );
                }
                return restored;
            }
        }
    } catch {
        /* corrupted storage / private mode: start with an empty safe queue */
    }
    const empty = { jobs: [], maxConcurrent };
    if (sqlite.ready) {
        persistProductionState('job_queue', PRODUCTION_JOB_QUEUE_LS_KEY, serializeProductionQueueState(empty));
    }
    return empty;
}

function persistQueueState(next: ProductionQueueState): void {
    persistProductionState(
        'job_queue',
        PRODUCTION_JOB_QUEUE_LS_KEY,
        serializeProductionQueueState(next),
    );
}

let state: ProductionQueueState = loadPersistedQueueState();
let dispatcher: ProductionJobDispatcher | null = null;
let dispatcherOwner: object | null = null;
const dispatchedIds = new Set<string>();
const executorByJobId = new Map<string, ProductionJobExecutor>();
const rejectByJobId = new Map<string, (error: Error) => void>();
const inFlightByActionKey = new Map<string, Promise<unknown>>();
const listeners = new Set<Listener>();

function emit(): void {
    for (const listener of listeners) listener();
}

function syncRunStatus(): void {
    const run = getActiveProductionRun();
    if (!run) return;
    const runJobs = state.jobs.filter((job) => job.runId === run.id);
    const now = Date.now();
    const reconciled = reconcileProductionRunCompletionFromJobs(run, runJobs, now);
    const nextStatus = productionRunStatusFromJobs(reconciled.status, runJobs, state.maxConcurrent);
    const next = nextStatus === reconciled.status
        ? reconciled
        : { ...reconciled, status: nextStatus, updatedAt: now };
    if (next === run) return;
    publishProductionRun(next);
    saveProductionRunCheckpoint({ run: next });
    archiveProductionHistoryRecord(next, state.jobs);
}

function launchStartedJobs(): void {
    for (const job of state.jobs) {
        if (job.status !== 'running' || dispatchedIds.has(job.id)) continue;
        const attachedExecutor = executorByJobId.get(job.id);
        const generationFallback = (
            job.action === 'run_generation' || job.action === 'execute_node' || job.action === 'retry_step'
        ) ? dispatcher : null;
        const execute = attachedExecutor ?? (generationFallback ? () => generationFallback(job) : null);
        // Restored canvas mutations intentionally remain paused/unexecuted until the
        // resumed Agent reattaches the exact action payload.
        if (!execute) continue;
        dispatchedIds.add(job.id);
        const runningJob = job;
        void Promise.resolve(execute())
            .then(() => {
                const latest = state.jobs.find((item) => item.id === runningJob.id);
                if (latest?.status !== 'running') return;
                if (latest.lastError === 'cancel_requested') {
                    applyJobStatus(runningJob.id, 'cancelled');
                    return;
                }
                applyJobStatus(runningJob.id, 'completed');
            })
            .catch((error) => {
                applyJobStatus(runningJob.id, 'failed', error instanceof Error ? error.message : String(error));
            })
            .finally(() => {
                executorByJobId.delete(runningJob.id);
                rejectByJobId.delete(runningJob.id);
            });
    }
}

function applyState(next: ProductionQueueState): void {
    state = {
        jobs: next.jobs.slice(-240),
        maxConcurrent: Math.max(1, Math.min(12, Math.floor(next.maxConcurrent) || 1)),
    };
    persistQueueState(state);
    occupancyCache.clear();
    jobsCache.clear();
    emit();
    syncRunStatus();
    launchStartedJobs();
}

function applyJobStatus(jobId: string, status: ProductionJob['status'], error?: string): void {
    applyState(setProductionJobStatus(state, jobId, status, { error }));
}

export function setProductionJobDispatcher(next: ProductionJobDispatcher | null): void {
    dispatcher = next;
    dispatcherOwner = {};
    launchStartedJobs();
}

/** A stale React cleanup must not unregister a newer owner. */
export function hasProductionJobDispatcher(): boolean {
    return dispatcher !== null;
}

export function registerProductionJobDispatcher(next: ProductionJobDispatcher): () => void {
    const owner = {};
    dispatcher = next; dispatcherOwner = owner;
    launchStartedJobs();
    return () => { if (dispatcherOwner === owner) { dispatcher = null; dispatcherOwner = null; } };
}

export function setProductionQueueMaxConcurrent(maxConcurrent: number): void {
    applyState(pumpProductionQueue({ jobs: state.jobs, maxConcurrent }).state);
}

export function getProductionQueueState(): ProductionQueueState {
    return state;
}

let occupancyCache = new Map<string, ProductionQueueOccupancy>();
let jobsCache = new Map<string, ProductionJob[]>();

function cacheKey(runId?: string): string {
    return `${runId || '*'}:${state.maxConcurrent}:${state.jobs.map((job) => `${job.id}:${job.status}:${job.currentStep}`).join('|')}`;
}

export function getProductionQueueOccupancy(runId?: string): ProductionQueueOccupancy {
    const key = cacheKey(runId);
    const cached = occupancyCache.get(key);
    if (cached) return cached;
    const jobs = runId ? state.jobs.filter((job) => job.runId === runId) : state.jobs;
    const value = countProductionOccupancy(jobs, state.maxConcurrent);
    occupancyCache.set(key, value);
    return value;
}

export function getProductionQueueJobs(runId?: string): ProductionJob[] {
    const key = cacheKey(runId);
    const cached = jobsCache.get(key);
    if (cached) return cached;
    const value = runId ? state.jobs.filter((job) => job.runId === runId) : state.jobs;
    jobsCache.set(key, value);
    return value;
}

export function enqueueActiveProductionJob(input: {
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
    preserveGenerationSettings?: boolean;
}): ProductionJob {
    const run = getActiveProductionRun();
    const maxConcurrent = run ? productionRunMaxConcurrentJobs(run, state.maxConcurrent) : state.maxConcurrent;
    const result = enqueueProductionJob({ jobs: state.jobs, maxConcurrent }, {
        ...input,
        projectId: input.projectId ?? run?.projectId ?? null,
    });
    applyState(result.state);
    archiveProductionHistoryRecord(run ?? undefined, result.state.jobs);
    return result.state.jobs.find((job) => job.id === result.job.id) ?? result.job;
}

export function enqueueActiveProductionAction<T>(input: {
    action: ProductionJob['action'];
    actionKey: string;
    nodeId: string;
    requestId?: string;
    label?: string;
}, execute: () => Promise<T>): Promise<T> {
    const run = getActiveProductionRun();
    if (!run) return execute();
    const actionKey = String(input.actionKey || '').trim();
    const inFlight = actionKey ? inFlightByActionKey.get(actionKey) : undefined;
    if (inFlight) return inFlight as Promise<T>;

    const existing = actionKey
        ? state.jobs.find((job) =>
              job.runId === run.id
              && job.actionKey === actionKey
              && (job.status === 'queued' || job.status === 'running' || job.status === 'paused'),
          )
        : undefined;
    const jobId = existing?.id ?? createProductionJobId();
    let promise!: Promise<T>;
    promise = new Promise<T>((resolve, reject) => {
        rejectByJobId.set(jobId, reject);
        executorByJobId.set(jobId, async () => {
            try {
                const value = await execute();
                resolve(value);
                return value;
            } catch (error) {
                reject(error);
                throw error;
            }
        });

        if (existing) {
            dispatchedIds.delete(jobId);
            const resumed = existing.status === 'paused'
                ? resumeProductionJobs(state, { jobId })
                : pumpProductionQueue(state).state;
            applyState(resumed);
            return;
        }

        const task = run.tasks.find((item) => item.nodeIds.includes(input.nodeId));
        const maxConcurrent = productionRunMaxConcurrentJobs(run, state.maxConcurrent);
        const queued = enqueueProductionJob({ jobs: state.jobs, maxConcurrent }, {
            id: jobId,
            runId: run.id,
            projectId: run.projectId,
            taskId: task?.id,
            nodeId: input.nodeId,
            action: input.action,
            actionKey,
            requestId: input.requestId,
            label: input.label,
            priority: task?.priority,
            dependsOn: task?.dependsOn,
        });
        applyState(queued.state);
        archiveProductionHistoryRecord(run, queued.state.jobs);
    });
    if (actionKey) {
        inFlightByActionKey.set(actionKey, promise);
        void promise.finally(() => {
            if (inFlightByActionKey.get(actionKey) === promise) inFlightByActionKey.delete(actionKey);
        }).catch(() => undefined);
    }
    return promise;
}

export function isNodeInActiveProductionQueue(nodeId: string): boolean {
    const run = getActiveProductionRun();
    return state.jobs.some((job) =>
        job.nodeId === nodeId
        && (!run || job.runId === run.id)
        && (job.status === 'queued' || job.status === 'running' || job.status === 'paused'),
    );
}

export function tryEnqueueActiveProductionGeneration(input: {
    nodeId: string;
    requestId?: string;
    preserveGenerationSettings?: boolean;
}): ProductionJob | null {
    const run = getActiveProductionRun();
    if (!run) return null;
    const task = run.tasks.find((item) => item.nodeIds.includes(input.nodeId));
    return enqueueActiveProductionJob({
        runId: run.id,
        projectId: run.projectId,
        nodeId: input.nodeId,
        taskId: task?.id,
        requestId: input.requestId,
        priority: task?.priority,
        dependsOn: task?.dependsOn,
        preserveGenerationSettings: input.preserveGenerationSettings,
    });
}

export function pauseProductionQueue(match: { jobId?: string; taskId?: string; runId?: string }): void {
    applyState(pauseProductionJobs(state, match));
}

export function resumeProductionQueue(match: { jobId?: string; taskId?: string; runId?: string }): void {
    applyState(resumeProductionJobs(state, match));
}

export function cancelProductionQueue(match: { jobId?: string; taskId?: string; runId?: string }): void {
    const before = new Map(state.jobs.map((job) => [job.id, job.status]));
    const next = cancelProductionJobs(state, match);
    applyState(next);
    for (const job of next.jobs) {
        if (job.status !== 'cancelled' || before.get(job.id) === 'cancelled') continue;
        rejectByJobId.get(job.id)?.(new Error('production_job_cancelled'));
        rejectByJobId.delete(job.id);
        executorByJobId.delete(job.id);
        dispatchedIds.delete(job.id);
    }
}

/**
 * 永久移除匹配任务的队列元数据。调用方应先清除对应 active run，
 * 已经发出的远程生成可能仍会完成，但不会重新写回被删除的队列项。
 */
export function deleteProductionQueueJobs(match: { jobId?: string; taskId?: string; runId?: string }): number {
    const hit = (job: ProductionJob) => Boolean(
        (match.jobId && job.id === match.jobId)
        || (match.taskId && job.taskId === match.taskId)
        || (match.runId && !match.jobId && !match.taskId && job.runId === match.runId),
    );
    const removed = state.jobs.filter(hit);
    if (removed.length === 0) return 0;
    for (const job of removed) {
        rejectByJobId.get(job.id)?.(new Error('production_task_deleted'));
        rejectByJobId.delete(job.id);
        executorByJobId.delete(job.id);
        dispatchedIds.delete(job.id);
        if (job.actionKey) inFlightByActionKey.delete(job.actionKey);
    }
    applyState({
        ...state,
        jobs: state.jobs.filter((job) => !hit(job)),
    });
    return removed.length;
}

export function retryProductionQueueJob(jobId: string): ProductionJob | null {
    const result = retryProductionJob(state, jobId);
    applyState(result.state);
    if (result.job) markProductionRunRetrying([result.job]);
    return result.job;
}

function markProductionRunRetrying(jobs: ProductionJob[]): void {
    if (jobs.length === 0) return;
    const run = getActiveProductionRun();
    if (!run || !jobs.some((job) => job.runId === run.id)) return;
    const taskIds = new Set(jobs.map((job) => job.taskId).filter(Boolean));
    const nodeIds = new Set(jobs.map((job) => job.nodeId));
    const retrying = updateProductionRunStatus({
        ...run,
        lastError: undefined,
        tasks: run.tasks.map((task) => taskIds.has(task.id) || task.nodeIds.some((id) => nodeIds.has(id))
            ? { ...task, status: 'running' as const }
            : task),
        artifacts: run.artifacts.map((artifact) => nodeIds.has(artifact.nodeId) && artifact.kind === 'output'
            ? { ...artifact, status: 'generating' as const, error: undefined }
            : artifact),
    }, 'waiting_generation', `正在重试 ${jobs.length} 个失败步骤`);
    publishProductionRun(retrying);
    archiveProductionHistoryRecord(retrying, state.jobs);
}

export function retryFailedProductionQueueJobs(runId: string): ProductionJob[] {
    const retryable = retryableFailedProductionJobs(state.jobs.filter((job) => job.runId === runId));
    if (retryable.length === 0) return [];
    let nextState = state;
    const retried: ProductionJob[] = [];
    const base = Date.now();
    for (const [index, source] of retryable.entries()) {
        const result = retryProductionJob(nextState, source.id, base + index);
        nextState = result.state;
        if (result.job) retried.push(result.job);
    }
    applyState(nextState);
    markProductionRunRetrying(retried);
    return retried;
}

export function completeProductionQueueJob(jobId: string, error?: string): void {
    applyJobStatus(jobId, error ? 'failed' : 'completed', error);
}

export function subscribeProductionQueue(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useProductionQueueOccupancy(runId?: string): ProductionQueueOccupancy {
    return useSyncExternalStore(
        subscribeProductionQueue,
        () => getProductionQueueOccupancy(runId),
        () => getProductionQueueOccupancy(runId),
    );
}

export function useProductionQueueJobs(runId?: string): ProductionJob[] {
    return useSyncExternalStore(
        subscribeProductionQueue,
        () => getProductionQueueJobs(runId),
        () => getProductionQueueJobs(runId),
    );
}

export function resetProductionQueueForTests(): void {
    state = { jobs: [], maxConcurrent: 3 };
    dispatcher = null;
    dispatcherOwner = null;
    dispatchedIds.clear();
    executorByJobId.clear();
    rejectByJobId.clear();
    inFlightByActionKey.clear();
    occupancyCache.clear();
    jobsCache.clear();
    resetProductionStateDomainCacheForTests('job_queue');
    try {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(PRODUCTION_JOB_QUEUE_LS_KEY);
    } catch {
        /* ignore */
    }
}

/** Re-read the preloaded SQLite snapshot before React mounts. */
export function hydrateProductionQueueFromPreloadedState(): void {
    if (!getPreloadedProductionState('job_queue').ready) return;
    state = loadPersistedQueueState();
    occupancyCache.clear();
    jobsCache.clear();
    emit();
}

if (typeof window !== 'undefined') {
    window.addEventListener('productionRunPermissionChanged', () => {
        const run = getActiveProductionRun();
        if (run) setProductionQueueMaxConcurrent(productionRunMaxConcurrentJobs(run));
    });
}
