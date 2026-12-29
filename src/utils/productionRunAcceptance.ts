import type { CanvasNode, Connection, HistoryItem } from '../types';
import type { ProductionJob } from './productionJobQueue';
import { canvasNodeHasCreativeOutput } from './chatAgentCreativeProject';
import {
    updateProductionRunStatus,
    type ProductionArtifact,
    type ProductionRun,
    type ProductionRunTask,
} from './productionRun';

export type ProductionAcceptanceTransition = 'none' | 'progress' | 'reviewing' | 'failed';

export type ProductionRunAcceptanceResult = {
    run: ProductionRun;
    changed: boolean;
    transition: ProductionAcceptanceTransition;
    completedNodeIds: string[];
    failedNodeIds: string[];
    message?: string;
    recheckAfterMs?: number;
};

const ACTIVE_JOB_STATUSES = new Set<ProductionJob['status']>(['queued', 'running']);
const GENERATION_ACTIONS = new Set<ProductionJob['action']>(['run_generation', 'execute_node', 'retry_step']);
const ACCEPTANCE_SETTLE_MS = 2_000;

function historyTime(item: HistoryItem): number {
    return Number(item.timestamp || item.startTime || 0);
}

function latestFreshHistory(
    history: HistoryItem[],
    nodeId: string,
    startedAt: number,
    requireTimestamp: boolean,
): HistoryItem | undefined {
    return history
        .filter((item) => {
            if (String(item.sourceNodeId || '') !== nodeId) return false;
            const at = historyTime(item);
            return at <= 0 ? !requireTimestamp : at >= startedAt;
        })
        .sort((a, b) => historyTime(b) - historyTime(a))[0];
}

function historyHasOutput(item: HistoryItem | undefined): boolean {
    if (!item || item.status !== 'completed') return false;
    return Boolean(
        String(item.url || item.originalUrl || item.audioUrl || '').trim()
        || (Array.isArray(item.mjImages) && item.mjImages.length > 0),
    );
}

function requiredInputs(run: ProductionRun): string[] {
    return [...new Set(run.artifacts
        .filter((artifact) => artifact.kind === 'input' && artifact.status !== 'failed')
        .map((artifact) => artifact.nodeId)
        .filter(Boolean))];
}

function missingInputConnections(
    inputNodeIds: string[],
    outputNodeId: string,
    connections: Connection[],
): string[] {
    return inputNodeIds.filter((inputId) => !connections.some((connection) =>
        connection.from === inputId
        && connection.to === outputNodeId
        && (!connection.inputType || connection.inputType === 'default')));
}

function taskState(input: {
    run: ProductionRun;
    task: ProductionRunTask;
    node: CanvasNode | undefined;
    connections: Connection[];
    history: HistoryItem[];
    jobs: ProductionJob[];
    inputNodeIds: string[];
    now: number;
}): { status: ProductionRunTask['status']; artifactStatus: ProductionArtifact['status']; error?: string; recheckAfterMs?: number } {
    const { run, task, node, connections, history, jobs, inputNodeIds } = input;
    const nodeId = task.nodeIds[0];
    const taskJobs = jobs.filter((job) => job.taskId === task.id || job.nodeId === nodeId);
    const generationJobs = taskJobs.filter((job) => GENERATION_ACTIONS.has(job.action));
    const latestGenerationJob = generationJobs
        .slice()
        .sort((a, b) => (b.createdAt - a.createdAt) || b.id.localeCompare(a.id))[0];
    const activeGeneration = Boolean(latestGenerationJob && ACTIVE_JOB_STATUSES.has(latestGenerationJob.status));
    const failedGeneration = latestGenerationJob?.status === 'failed' ? latestGenerationJob : undefined;
    const cancelledGeneration = latestGenerationJob?.status === 'cancelled' ? latestGenerationJob : undefined;
    const generationStarted = generationJobs.length > 0 || task.status === 'running';
    const isNewOutput = task.note === 'recipe-output:new';
    const latestHistory = latestFreshHistory(history, nodeId, run.startedAt, !isNewOutput);

    if (!generationStarted) {
        return { status: task.status === 'queued' ? 'queued' : 'ready', artifactStatus: 'pending' };
    }
    if (!node) {
        return activeGeneration
            ? { status: 'running', artifactStatus: 'generating' }
            : { status: 'blocked', artifactStatus: 'failed', error: `输出节点 ${nodeId} 已不存在` };
    }
    const missingConnections = missingInputConnections(inputNodeIds, nodeId, connections);
    if (missingConnections.length > 0) {
        return {
            status: 'blocked',
            artifactStatus: 'failed',
            error: `输出节点 ${node.nodeName || node.id} 缺少 ${missingConnections.length} 条输入连线`,
        };
    }
    if (latestHistory?.status === 'generating' || activeGeneration || node.isGenerating) {
        return { status: 'running', artifactStatus: 'generating' };
    }
    const nodeError = String(node.errorMsg || '').trim();
    if (latestHistory?.status === 'failed' || failedGeneration || cancelledGeneration || nodeError) {
        return {
            status: 'blocked',
            artifactStatus: 'failed',
            error: String(latestHistory?.errorMsg || failedGeneration?.lastError || nodeError || '生成任务失败'),
        };
    }

    const hasVerifiedOutput = historyHasOutput(latestHistory)
        || (latestHistory?.status === 'completed' && canvasNodeHasCreativeOutput(node))
        || (isNewOutput && canvasNodeHasCreativeOutput(node));
    if (hasVerifiedOutput) {
        return { status: 'completed', artifactStatus: 'ready' };
    }
    const latestFinishedAt = latestGenerationJob?.finishedAt || 0;
    const settleRemaining = latestFinishedAt > 0
        ? ACCEPTANCE_SETTLE_MS - Math.max(0, input.now - latestFinishedAt)
        : 0;
    if (settleRemaining > 0) {
        return {
            status: 'running',
            artifactStatus: 'generating',
            recheckAfterMs: settleRemaining,
        };
    }
    return {
        status: 'blocked',
        artifactStatus: 'failed',
        error: `输出节点 ${node.nodeName || node.id} 的生成已结束，但没有可用产物`,
    };
}

export function isRecipeProductionRun(run: ProductionRun | null | undefined): boolean {
    return Boolean(run?.tasks.some((task) => task.category === 'recipe'));
}

export function reconcileProductionRunAcceptance(input: {
    run: ProductionRun;
    nodes: CanvasNode[];
    connections: Connection[];
    history: HistoryItem[];
    jobs: ProductionJob[];
    now?: number;
}): ProductionRunAcceptanceResult {
    const { run } = input;
    if (
        !isRecipeProductionRun(run)
        || run.status === 'completed'
        || run.status === 'paused'
        || run.status === 'waiting_approval'
    ) {
        return { run, changed: false, transition: 'none', completedNodeIds: [], failedNodeIds: [] };
    }

    const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
    const inputNodeIds = requiredInputs(run);
    const states = new Map<string, ReturnType<typeof taskState>>();
    const tasks = run.tasks.map((task) => {
        if (task.category !== 'recipe' || task.nodeIds.length === 0) return task;
        const state = taskState({
            run,
            task,
            node: nodeById.get(task.nodeIds[0]),
            connections: input.connections,
            history: input.history,
            jobs: input.jobs.filter((job) => job.runId === run.id),
            inputNodeIds,
            now: input.now ?? Date.now(),
        });
        states.set(task.id, state);
        return task.status === state.status ? task : { ...task, status: state.status };
    });
    const artifacts = run.artifacts.map((artifact) => {
        if (artifact.kind !== 'output') return artifact;
        const task = tasks.find((item) => item.id === artifact.taskId || item.nodeIds.includes(artifact.nodeId));
        const state = task ? states.get(task.id) : undefined;
        return state && artifact.status !== state.artifactStatus
            ? { ...artifact, status: state.artifactStatus }
            : artifact;
    });
    const completedNodeIds = tasks
        .filter((task) => task.category === 'recipe' && task.status === 'completed')
        .flatMap((task) => task.nodeIds);
    const failedTasks = tasks.filter((task) => task.category === 'recipe' && task.status === 'blocked');
    const failedNodeIds = failedTasks.flatMap((task) => task.nodeIds);
    const recipeTasks = tasks.filter((task) => task.category === 'recipe');
    const recheckAfterMs = [...states.values()]
        .map((state) => state.recheckAfterMs)
        .filter((value): value is number => typeof value === 'number' && value > 0)
        .sort((a, b) => a - b)[0];
    const taskChanged = run.tasks.some((task, index) => task.status !== tasks[index]?.status);
    const artifactChanged = run.artifacts.some((artifact, index) => artifact.status !== artifacts[index]?.status);
    let next: ProductionRun = taskChanged || artifactChanged
        ? { ...run, tasks, artifacts, updatedAt: Math.max(input.now ?? Date.now(), run.updatedAt + 1) }
        : run;
    let transition: ProductionAcceptanceTransition = taskChanged || artifactChanged ? 'progress' : 'none';
    let message: string | undefined;

    if (failedTasks.length > 0) {
        message = states.get(failedTasks[0].id)?.error || `${failedTasks.length} 个输出未通过验收`;
        const withError = next.lastError === message ? next : {
            ...next, lastError: message, updatedAt: Math.max(input.now ?? Date.now(), next.updatedAt + 1),
        };
        next = updateProductionRunStatus(withError, 'failed', message, input.now);
        transition = run.status === 'failed' ? transition : 'failed';
    } else if (recipeTasks.length > 0 && recipeTasks.every((task) => task.status === 'completed')) {
        message = `${completedNodeIds.length} 个配方产物已生成并通过结构检查`;
        next = updateProductionRunStatus(next, 'reviewing', message, input.now);
        transition = run.status === 'reviewing' ? transition : 'reviewing';
    } else if (recipeTasks.some((task) => task.status === 'running') && next.status !== 'waiting_generation') {
        next = updateProductionRunStatus({ ...next, lastError: undefined }, 'waiting_generation', '等待配方产物生成', input.now);
    }

    return {
        run: next,
        changed: next !== run,
        transition,
        completedNodeIds,
        failedNodeIds,
        message,
        recheckAfterMs,
    };
}
