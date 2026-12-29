import type { CanvasNode } from '../../types';
import { applyMediaReply, createJimengNodeId, requireReply, workbenchRequest, type MediaJob } from '../jimengWorkbench/jimengWorkbench';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';

export type CutoutJob = MediaJob & { accountId: number; importId: string; importing: boolean };
const key = (sourceId: string) => `atelier.jimeng-cutout:${sourceId}`;
const active = new Set<string>();

export function readCutoutJob(sourceId: string): CutoutJob | undefined {
    try {
        const job = JSON.parse(localStorage.getItem(key(sourceId)) || 'null');
        // Older clients persisted UUID-shaped node IDs before import; those cannot have been submitted.
        if (job?.request?.action === 'cutout' && job.importing && !/^node_[a-z0-9]{10}$/.test(job.request.nodeId || '')) {
            return { ...job, importing: false, phase: 'failed', error: '旧版导入编号无效，请点击生成重新导入' };
        }
        return job?.request?.action === 'cutout' && job.request.projectId && job.request.submitId && job.accountId ? job : undefined;
    } catch { return undefined; }
}
export function saveCutoutJob(sourceId: string, job: CutoutJob) {
    localStorage.setItem(key(sourceId), JSON.stringify(job));
}

/** Lock survives closing/reopening the editor. Recovery only queries the saved identity. */
export async function withCutoutLock<T>(sourceId: string, action: () => Promise<T>): Promise<T> {
    if (active.has(sourceId)) throw new Error('此图片的即梦请求仍在处理中，请稍后查询');
    active.add(sourceId);
    try { return await action(); } finally { active.delete(sourceId); }
}

export async function prepareCutout(source: CanvasNode, file: string, save: (job: CutoutJob) => void, assertCurrent: () => void): Promise<CutoutJob> {
    const account = await requestJimengCanvasAccount('status');
    assertCurrent();
    const project = requireReply(await workbenchRequest({ action: 'cutout-project' }));
    assertCurrent();
    let job: CutoutJob = {
        accountId: account.userId!, importId: crypto.randomUUID(), importing: true,
        request: { action: 'cutout', projectId: project.projectId, nodeId: createJimengNodeId(), submitId: crypto.randomUUID() },
        label: '即梦抠图', kind: 'image', phase: 'submitted',
    };
    save(job);
    const imported = await workbenchRequest({ action: 'import', projectId: job.request.projectId, nodeId: job.request.nodeId,
        submitId: job.importId, kind: 'image', file, title: source.nodeName?.trim() || '图片' });
    if (!imported.ok && applyMediaReply(job, imported).phase === 'failed') save({ ...job, importing: false, phase: 'failed', error: imported.error?.message });
    requireReply(imported);
    assertCurrent();
    job = { ...job, importing: false };
    // Save before sending: on an ambiguous response the next action must query, never submit again.
    save(job);
    const next = { ...job, ...applyMediaReply(job, await workbenchRequest(job.request)) };
    save(next);
    return next;
}

export async function continueCutout(job: CutoutJob, save: (job: CutoutJob) => void, assertCurrent: () => void, approve = false): Promise<CutoutJob> {
    const account = await requestJimengCanvasAccount('status');
    if (account.userId !== job.accountId) throw new Error('此任务属于另一个即梦账号，请切回提交任务时的账号');
    assertCurrent();
    let reply;
    if (job.importing) {
        const detail = requireReply(await workbenchRequest({ action: 'show', projectId: job.request.projectId, nodeId: job.request.nodeId }));
        if (detail?.nodes?.some((item: any) => item.result === 'NOT_FOUND')) {
            save({ ...job, importing: false, phase: 'failed', error: '原图未导入成功，请点击生成重新导入' });
            throw new Error('原图未导入成功，请点击生成重新导入');
        }
        const source = detail?.nodes?.find((item: any) => item.result === 'FOUND')?.node;
        if (source?.nodeId !== job.request.nodeId || source.type !== 'image' || source.status !== 'success') {
            throw new Error('即梦来源图片尚未就绪，请稍后查询导入结果');
        }
        assertCurrent();
        job = { ...job, importing: false };
        save(job);
        reply = await workbenchRequest(job.request);
    } else if (approve && job.phase === 'confirmation') {
        if (!Number.isSafeInteger(job.ceiling) || job.ceiling! < 0) throw new Error('官方未返回有效积分报价');
        job = { ...job, phase: 'submitted' };
        save(job);
        reply = await workbenchRequest({ ...job.request, creditCeiling: job.ceiling });
    } else {
        reply = await workbenchRequest({ action: 'query', projectId: job.request.projectId, submitId: job.request.submitId, kind: 'image' });
    }
    const next = { ...job, ...applyMediaReply(job, reply) };
    save(next);
    return next;
}

export async function cutoutSourceData(source: CanvasNode, displayUrl?: string): Promise<string> {
    const url = source.type === 'input-image'
        ? await (await import('../../utils/globalOssMaterial')).resolveInputImageNodeContentForCrop(source)
        : (await (await import('../../components/nodes/genImageVideo/resolveGenMediaToolOriginalUrl')).resolveGenMediaToolOriginalUrl(source, displayUrl)).url;
    const { getBlobFromUrl } = await import('../../hooks/useGeneration/helpers');
    const blob = await getBlobFromUrl(url, { compressForApi: false });
    const bitmap = await createImageBitmap(blob);
    const tooLarge = bitmap.width > 8192 || bitmap.height > 8192;
    bitmap.close();
    if (tooLarge) throw new Error('即梦抠图暂不支持超过 8K 的图片');
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('无法读取原图'));
        reader.readAsDataURL(blob);
    });
}
