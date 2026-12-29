import type { CanvasNode } from '../../types';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { applyMediaReply, createJimengNodeId, requireReply, workbenchRequest, type MediaJob } from '../jimengWorkbench/jimengWorkbench';

export type InterpolationJob = MediaJob & { accountId: number; importId: string; importing: boolean; resultNodeId?: string };
const active = new Set<string>();
const storageKey = (key: string) => `atelier.jimeng-interpolation:${key}`;

export function interpolationSourceKey(source: CanvasNode, projectId: string, videoUrl: string): string {
    const identity = String(source.settings?._contentAssetId || source.settings?._assetId || source.settings?._ossRemoteUrl || source.content || videoUrl);
    let hash = 2166136261;
    for (let i = 0; i < identity.length; i++) hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
    return `${projectId}:${source.id}:${hash >>> 0}`;
}
export function readInterpolationJob(key: string): InterpolationJob | undefined {
    try {
        const job = JSON.parse(localStorage.getItem(storageKey(key)) || 'null');
        return job?.request?.action === 'interpolate' && job.request.submitId && job.request.projectId && job.accountId ? job : undefined;
    } catch { return undefined; }
}
export function saveInterpolationJob(key: string, job: InterpolationJob) {
    localStorage.setItem(storageKey(key), JSON.stringify(job));
    localStorage.setItem(storageKey(`${key.slice(0, -3)}:target`), String(job.request.fps));
}
export function readInterpolationTarget(sourceKey: string): '30' | '60' {
    return localStorage.getItem(storageKey(`${sourceKey}:target`)) === '60' ? '60' : '30';
}
export async function withInterpolationLock<T>(key: string, action: () => Promise<T>): Promise<T> {
    if (active.has(key)) throw new Error('此视频的即梦补帧请求仍在处理中，请稍后查询');
    active.add(key);
    try { return await action(); } finally { active.delete(key); }
}

export async function prepareInterpolation(source: CanvasNode, file: string, fps: '30' | '60', save: (job: InterpolationJob) => void, assertCurrent: () => void): Promise<InterpolationJob> {
    if (fps !== '30' && fps !== '60') throw new Error('补帧仅支持 30 或 60 FPS');
    const account = await requestJimengCanvasAccount('status');
    assertCurrent();
    const project = requireReply(await workbenchRequest({ action: 'cutout-project' }));
    assertCurrent();
    let job: InterpolationJob = {
        accountId: account.userId!, importId: crypto.randomUUID(), importing: true,
        request: { action: 'interpolate', projectId: project.projectId, nodeId: createJimengNodeId(), submitId: crypto.randomUUID(), fps },
        label: '即梦 CLI 补帧', kind: 'video', phase: 'submitted',
    };
    save(job);
    const imported = await workbenchRequest({ action: 'import', projectId: job.request.projectId, nodeId: job.request.nodeId,
        submitId: job.importId, kind: 'video', file, title: source.nodeName?.trim() || '视频' });
    if (!imported.ok && applyMediaReply(job, imported).phase === 'failed') save({ ...job, importing: false, phase: 'failed', error: imported.error?.message });
    requireReply(imported);
    assertCurrent();
    job = { ...job, importing: false };
    // Keep the identity before dispatch; an uncertain submission can only be queried.
    save(job);
    const next = { ...job, ...applyMediaReply(job, await workbenchRequest(job.request)) };
    save(next);
    return next;
}

export async function continueInterpolation(job: InterpolationJob, save: (job: InterpolationJob) => void, assertCurrent: () => void, approve = false): Promise<InterpolationJob> {
    const account = await requestJimengCanvasAccount('status');
    if (account.userId !== job.accountId) throw new Error('此任务属于另一个即梦账号，请切回提交任务时的账号');
    assertCurrent();
    let reply;
    if (job.importing) {
        const detail = requireReply(await workbenchRequest({ action: 'show', projectId: job.request.projectId, nodeId: job.request.nodeId }));
        if (detail?.nodes?.some((item: any) => item.result === 'NOT_FOUND')) {
            const error = '来源视频未导入成功，请重试';
            save({ ...job, importing: false, phase: 'failed', error });
            throw new Error(error);
        }
        const source = detail?.nodes?.find((item: any) => item.result === 'FOUND')?.node;
        if (source?.nodeId !== job.request.nodeId || source.type !== 'video' || source.status !== 'success') throw new Error('即梦来源视频尚未就绪，请稍后查询导入结果');
        assertCurrent();
        job = { ...job, importing: false }; save(job);
        reply = await workbenchRequest(job.request);
    } else if (approve && job.phase === 'confirmation') {
        if (!Number.isSafeInteger(job.ceiling) || job.ceiling! < 0) throw new Error('官方未返回有效积分报价');
        job = { ...job, phase: 'submitted', error: undefined }; save(job);
        reply = await workbenchRequest({ ...job.request, creditCeiling: job.ceiling });
    } else {
        reply = await workbenchRequest({ action: 'query', projectId: job.request.projectId, submitId: job.request.submitId, kind: 'video' });
    }
    const next = { ...job, ...applyMediaReply({ ...job, error: undefined }, reply) };
    save(next);
    return next;
}

export async function interpolationSourceFile(source: CanvasNode, videoUrl: string): Promise<string> {
    const { resolveDepthVideoSource } = await import('../videoDepth/convertDepthVideo');
    const resolved = await resolveDepthVideoSource(source, videoUrl);
    try {
        const { getBlobFromUrl, blobToDataURL } = await import('../../hooks/useGeneration/helpers');
        const blob = await getBlobFromUrl(resolved.url, { compressForApi: false });
        const url = URL.createObjectURL(blob);
        try {
            const { getVideoMetadata } = await import('../../utils/image');
            const meta = await getVideoMetadata(url);
            if (!Number.isFinite(meta.duration) || meta.duration <= 0) throw new Error('无法读取视频时长');
            if (meta.duration > 30) throw new Error('即梦补帧暂不支持 30 秒以上的视频');
        } finally { URL.revokeObjectURL(url); }
        return await blobToDataURL(blob);
    } finally { resolved.revoke?.(); }
}
