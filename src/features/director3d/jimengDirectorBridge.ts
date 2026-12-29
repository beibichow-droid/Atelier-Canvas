import { isJimengRejectedBeforeRun, requireReply, workbenchRequest, type WorkbenchReply, type WorkbenchRequest } from '../jimengWorkbench/jimengWorkbench';
import { compileJimengDirector, importJimengDirector, type DirectorCommand } from './jimengDirectorScene';
import type { Director3DPersistedState } from './director3dPersistence';
import type { JimengDirectorSource } from './types';

export interface DirectorBuildJob {
    projectId: string;
    title: string;
    batches: DirectorCommand[][];
    nextBatch: number;
    nodeId?: string;
    versionId?: string;
    operationRef?: string;
    awaiting?: 'create' | 'apply';
}
type Request = (request: WorkbenchRequest) => Promise<WorkbenchReply>;
export const DIRECTOR_JOB_KEY = 'atelier.jimeng-director.build.v1';

export function newDirectorBuild(scene: Director3DPersistedState, projectId: string, title: string): DirectorBuildJob {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(projectId)) throw new Error('请选择即梦画布');
    return { projectId, title: title.trim().slice(0, 100) || 'LLM 白模预演', batches: compileJimengDirector(scene), nextBatch: 0 };
}

export async function readJimengDirector(projectId: string, nodeId: string, base: Director3DPersistedState, workspace?: 'staging' | 'performance', request: Request = workbenchRequest, expectedVersion?: string) {
    const data = requireReply(await request({ action: 'director-show', projectId, nodeId }));
    if (data?.projectId !== projectId || data.nodeId !== nodeId || typeof data.versionId !== 'string' || !(data.savedDraftVersion > 0) || (expectedVersion && data.versionId !== expectedVersion)) throw new Error('即梦场景保存版本尚未核对，未修改本地导演台，请重新读取');
    const source: JimengDirectorSource = { projectId, nodeId, versionId: data.versionId, savedDraftVersion: data.savedDraftVersion,
        workspace: workspace ?? (data.document?.performance ? 'performance' : 'staging'),
        webUrl: typeof data.webUrl === 'string' && /^https:\/\/jimeng\.jianying\.com\//.test(data.webUrl) ? data.webUrl : undefined };
    return importJimengDirector(data.document, base, source);
}

/** Checkpoint before each write; an ambiguous write is recovered, never automatically repeated. */
export async function runDirectorBuild(job: DirectorBuildJob, base: Director3DPersistedState, save: (job: DirectorBuildJob) => void,
    signal: AbortSignal, request: Request = workbenchRequest, progress?: (text: string) => void) {
    // Older saved jobs tried to remove the CLI's mandatory main camera. The failed batch is atomic.
    const batches = job.batches.map((batch, index) => index < job.nextBatch ? batch
        : batch.filter(command => !(command.type === 'camera.delete' && command.id === 'scene-camera')));
    let current = { ...job, batches };
    if (batches.some((batch, index) => batch.length !== job.batches[index].length)) save(current);
    const checkpoint = (patch: Partial<DirectorBuildJob>) => { current = { ...current, ...patch }; save(current); };
    const receipt = (reply: WorkbenchReply) => {
        if (!reply.ok) {
            const ref = reply.operationRef || reply.partialData?.operationRef || reply.error?.operationRef;
            const rejected = !ref && !reply.partialData && isJimengRejectedBeforeRun(reply);
            checkpoint({ operationRef: typeof ref === 'string' ? ref : undefined, ...(rejected ? { awaiting: undefined } : {}) });
            requireReply(reply);
        }
        const data = reply.data;
        if (data?.projectId !== current.projectId || !/^node_[a-z0-9]+$/.test(data.nodeId) || !data.versionId || !(data.savedDraftVersion > 0)
            || (current.nodeId && current.nodeId !== data.nodeId)) throw new Error('即梦保存回执无效，请核对原任务');
        checkpoint({ nodeId: data.nodeId, versionId: data.versionId, operationRef: undefined,
            nextBatch: current.awaiting === 'apply' ? current.nextBatch + 1 : current.nextBatch, awaiting: undefined });
    };
    signal.throwIfAborted();
    if (current.awaiting) {
        if (!current.operationRef) throw new Error('上次请求结果不确定，禁止重复提交。请从即梦画布中选择已创建的导演台读取核对，再结束原任务记录');
        progress?.('正在恢复原保存…');
        receipt(await request({ action: 'director-recover', projectId: current.projectId, operationRef: current.operationRef }));
    }
    if (!current.nodeId) {
        signal.throwIfAborted();
        checkpoint({ awaiting: 'create', operationRef: undefined });
        progress?.('正在创建即梦导演台…');
        receipt(await request({ action: 'director-create', projectId: current.projectId, title: current.title }));
    }
    while (current.nextBatch < current.batches.length) {
        signal.throwIfAborted();
        progress?.(`正在保存白模与镜头 ${current.nextBatch + 1}/${current.batches.length}…`);
        checkpoint({ awaiting: 'apply', operationRef: undefined });
        receipt(await request({ action: 'director-apply', projectId: current.projectId, nodeId: current.nodeId, commands: current.batches[current.nextBatch] }));
    }
    signal.throwIfAborted();
    progress?.('正在读回并校验可编辑场景…');
    return readJimengDirector(current.projectId, current.nodeId!, base, 'performance', request, current.versionId);
}
