import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { runLocalMattingToNode } from './convertMatting';

export type MattingJobStatus = 'running' | 'done' | 'error' | 'cancelled';

export type MattingJobState = {
    nodeId: string;
    percent: number;
    text: string;
    status: MattingJobStatus;
    error?: string;
};

type Job = {
    state: MattingJobState;
    controller: AbortController;
};

// 任务不挂在面板组件上：面板关掉（点画布、切节点）不会中断下载或推理。
// 只有用户点「停止」或任务自己结束时才清掉。
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();

function emit() {
    listeners.forEach((listener) => listener());
}

export function subscribeMattingJobs(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function getMattingJob(nodeId: string): MattingJobState | null {
    return jobs.get(nodeId)?.state ?? null;
}

function patch(nodeId: string, next: Partial<MattingJobState>) {
    const job = jobs.get(nodeId);
    if (!job) return;
    job.state = { ...job.state, ...next };
    emit();
}

export function cancelMattingJob(nodeId: string) {
    const job = jobs.get(nodeId);
    if (!job) return;
    job.controller.abort();
}

export function clearMattingJob(nodeId: string) {
    if (jobs.delete(nodeId)) emit();
}

/** 启动抠图任务。同一节点已有未结束任务时直接复用，不会重复下载或重复推理。 */
export function startMattingJob(opts: {
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
}): MattingJobState {
    const nodeId = opts.sourceNode.id;
    const existing = jobs.get(nodeId);
    if (existing && existing.state.status === 'running') return existing.state;

    const controller = new AbortController();
    const job: Job = {
        controller,
        state: { nodeId, percent: 2, text: '正在准备...', status: 'running' },
    };
    jobs.set(nodeId, job);
    emit();

    void runLocalMattingToNode({
        sourceNode: opts.sourceNode,
        nodes: opts.nodes,
        generateId: opts.generateId,
        setNodes: opts.setNodes,
        setSelectedNodeId: opts.setSelectedNodeId,
        signal: controller.signal,
        onProgress: ({ percent, text }) => patch(nodeId, { percent, text }),
    })
        .then(() => {
            if (controller.signal.aborted) {
                patch(nodeId, { status: 'cancelled' });
            } else {
                patch(nodeId, { status: 'done', percent: 100 });
            }
        })
        .catch((err: unknown) => {
            console.error('[localMatting] job failed:', err);
            const cancelled = Boolean((err as { cancelled?: boolean })?.cancelled) || controller.signal.aborted;
            patch(nodeId, {
                status: cancelled ? 'cancelled' : 'error',
                error: err instanceof Error ? err.message : String(err),
            });
        });

    return job.state;
}
