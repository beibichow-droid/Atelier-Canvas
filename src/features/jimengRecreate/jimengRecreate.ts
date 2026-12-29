import type { CanvasNode } from '../../types';
import { JIMENG_CANVAS_RECREATE_MODELS, getJimengCanvasRecreateModel } from '../../utils/jimengCanvasModels';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { applyMediaReply, createJimengNodeId, requireReply, workbenchRequest, type MediaJob } from '../jimengWorkbench/jimengWorkbench';

export type RecreateModelId = (typeof JIMENG_CANVAS_RECREATE_MODELS)[number]['model'];
export type RecreateSubMode = 'object_swap' | 'motion_transfer' | 'creative_recast';

export const RECREATE_SUB_MODE_LABELS: Record<RecreateSubMode, string> = {
    object_swap: '物体替换',
    motion_transfer: '动作迁移',
    creative_recast: '创意改写',
};

export type RecreateJob = MediaJob & {
    accountId: number;
    importId: string;
    importing: boolean;
    inspecting?: boolean;
    refResourceIds: string[];
    resultNodeId?: string;
};

const active = new Set<string>();
const storageKey = (key: string) => `atelier.jimeng-recreate:${key}`;

export function recreateSourceKey(source: CanvasNode, projectId: string, videoUrl: string): string {
    const identity = String(source.settings?._contentAssetId || source.settings?._assetId || source.settings?._ossRemoteUrl || source.content || videoUrl);
    let hash = 2166136261;
    for (let i = 0; i < identity.length; i++) hash = Math.imul(hash ^ identity.charCodeAt(i), 16777619);
    return `${projectId}:${source.id}:${hash >>> 0}`;
}

export function readRecreateJob(key: string): RecreateJob | undefined {
    try {
        const job = JSON.parse(localStorage.getItem(storageKey(key)) || 'null');
        return job?.request?.action === 'recreate' && job.request.submitId && job.request.projectId && job.accountId ? job : undefined;
    } catch { return undefined; }
}

export function saveRecreateJob(key: string, job: RecreateJob) {
    localStorage.setItem(storageKey(key), JSON.stringify(job));
}

export async function withRecreateLock<T>(key: string, action: () => Promise<T>): Promise<T> {
    if (active.has(key)) throw new Error('此视频的原片复刻请求仍在处理中，请稍后查询');
    active.add(key);
    try { return await action(); } finally { active.delete(key); }
}

export function validateRecreateOptions(params: {
    model: string;
    subMode: string;
    resolution: string;
    refCount: number;
}): void {
    const spec = getJimengCanvasRecreateModel(params.model);
    if (!spec) throw new Error('不支持的视频复刻模型');
    if (!spec.subModes.includes(params.subMode)) throw new Error(`${spec.provider} 不支持此复刻方式`);
    if (params.resolution && !spec.resolutions.includes(params.resolution)) {
        throw new Error(`${spec.provider} 仅支持 ${spec.resolutions.join(' / ')}`);
    }
    if (params.refCount < 1 || params.refCount > spec.maxImages) {
        throw new Error(`${spec.provider} 请选择 1–${spec.maxImages} 张参考图`);
    }
}

export async function prepareRecreate(params: {
    source: CanvasNode;
    videoFile: string;
    refFiles: string[];
    model: string;
    subMode: RecreateSubMode;
    resolution: string;
    prompt: string;
    save: (job: RecreateJob) => void;
    assertCurrent: () => void;
}): Promise<RecreateJob> {
    const { source, videoFile, refFiles, model, subMode, resolution, prompt, save, assertCurrent } = params;
    validateRecreateOptions({ model, subMode, resolution, refCount: refFiles.length });
    const account = await requestJimengCanvasAccount('status');
    assertCurrent();
    const project = requireReply(await workbenchRequest({ action: 'cutout-project' }));
    assertCurrent();
    let job: RecreateJob = {
        accountId: account.userId!,
        importId: crypto.randomUUID(),
        importing: true,
        inspecting: true,
        refResourceIds: [],
        request: {
            action: 'recreate',
            projectId: project.projectId,
            nodeId: createJimengNodeId(),
            submitId: crypto.randomUUID(),
            model,
            subMode,
            ...(resolution ? { resolution } : {}),
            ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
            refResourceIds: [],
        },
        label: '即梦原片复刻',
        kind: 'video',
        phase: 'submitted',
    };
    save(job);

    const imported = await workbenchRequest({
        action: 'import', projectId: job.request.projectId, nodeId: job.request.nodeId,
        submitId: job.importId, kind: 'video', file: videoFile, title: source.nodeName?.trim() || '原片',
    });
    if (!imported.ok && applyMediaReply(job, imported).phase === 'failed') {
        save({ ...job, importing: false, inspecting: false, phase: 'failed', error: imported.error?.message });
    }
    requireReply(imported);
    assertCurrent();
    job = { ...job, importing: false };
    save(job);

    const inspectReply = await workbenchRequest({
        action: 'recreate-inspect', projectId: job.request.projectId, nodeId: job.request.nodeId, model,
    });
    const inspected = requireReply(inspectReply);
    const status = inspected?.items?.[0]?.preflight?.status;
    if (status !== 'ready') {
        const detail = inspected?.items?.[0]?.diagnostics?.map((d: any) => d?.detail).filter(Boolean).join('；');
        const error = detail ? `原片暂不可复刻：${detail}` : `原片预检未就绪（${status || 'unknown'}）`;
        save({ ...job, inspecting: false, phase: 'failed', error });
        throw new Error(error);
    }
    assertCurrent();

    const refResourceIds: string[] = [];
    for (const file of refFiles) {
        const uploaded = requireReply(await workbenchRequest({
            action: 'recreate-upload-ref', projectId: job.request.projectId, file,
        }));
        if (!uploaded?.resourceId) throw new Error('参考图上传未返回资源编号');
        refResourceIds.push(uploaded.resourceId);
        assertCurrent();
    }
    job = {
        ...job,
        inspecting: false,
        refResourceIds,
        request: { ...job.request, refResourceIds },
    };
    // Persist exact submitId + refResourceIds before dispatch so credit retry never changes the digest.
    save(job);
    const next = { ...job, ...applyMediaReply(job, await workbenchRequest(job.request)) };
    save(next);
    return next;
}

export async function continueRecreate(
    job: RecreateJob,
    save: (job: RecreateJob) => void,
    assertCurrent: () => void,
    approve = false,
): Promise<RecreateJob> {
    const account = await requestJimengCanvasAccount('status');
    if (account.userId !== job.accountId) throw new Error('此任务属于另一个即梦账号，请切回提交任务时的账号');
    assertCurrent();
    let reply;
    if (job.importing) {
        const detail = requireReply(await workbenchRequest({ action: 'show', projectId: job.request.projectId, nodeId: job.request.nodeId }));
        if (detail?.nodes?.some((item: any) => item.result === 'NOT_FOUND')) {
            const error = '来源视频未导入成功，请重新提交';
            save({ ...job, importing: false, phase: 'failed', error });
            throw new Error(error);
        }
        const source = detail?.nodes?.find((item: any) => item.result === 'FOUND')?.node;
        if (source?.nodeId !== job.request.nodeId || source.type !== 'video' || source.status !== 'success') {
            throw new Error('即梦来源视频尚未就绪，请稍后查询导入结果');
        }
        const error = '来源视频已导入，请重新点击开始以完成预检与参考图上传';
        save({ ...job, importing: false, phase: 'failed', error });
        throw new Error(error);
    } else if (approve && job.phase === 'confirmation') {
        if (!Number.isSafeInteger(job.ceiling) || job.ceiling! < 0) throw new Error('官方未返回有效积分报价');
        job = { ...job, phase: 'submitted', error: undefined };
        save(job);
        reply = await workbenchRequest({ ...job.request, creditCeiling: job.ceiling });
    } else {
        reply = await workbenchRequest({ action: 'query', projectId: job.request.projectId, submitId: job.request.submitId, kind: 'video' });
    }
    const next = { ...job, ...applyMediaReply({ ...job, error: undefined }, reply) };
    save(next);
    return next;
}

export async function recreateSourceFile(source: CanvasNode, videoUrl: string): Promise<string> {
    const { resolveDepthVideoSource } = await import('../videoDepth/convertDepthVideo');
    const resolved = await resolveDepthVideoSource(source, videoUrl);
    try {
        const { getBlobFromUrl, blobToDataURL } = await import('../../hooks/useGeneration/helpers');
        const blob = await getBlobFromUrl(resolved.url, { compressForApi: false });
        return await blobToDataURL(blob);
    } finally { resolved.revoke?.(); }
}

export async function imageUrlToDataUrl(url: string): Promise<string> {
    const { getBlobFromUrl, blobToDataURL } = await import('../../hooks/useGeneration/helpers');
    const blob = await getBlobFromUrl(url, { compressForApi: false });
    return await blobToDataURL(blob);
}

export function collectRecreateCandidateImages(nodes: CanvasNode[], excludeId: string): Array<{ id: string; label: string; url: string }> {
    const items: Array<{ id: string; label: string; url: string }> = [];
    for (const n of nodes) {
        if (n.id === excludeId) continue;
        if (!['input-image', 'gen-image', 'preview', 'fal-rembg', 'topaz-upscale', 'jimeng-super-resolution'].includes(n.type)) continue;
        if (n.settings?.mediaType === 'video' || n.type === 'gen-video') continue;
        const url = typeof n.content === 'string' ? n.content.trim() : '';
        if (!url) continue;
        items.push({ id: n.id, label: n.nodeName?.trim() || '图片', url });
    }
    return items;
}
