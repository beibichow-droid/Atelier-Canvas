import type { CanvasNode } from '../../types';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { applyMediaReply, promotionResolutions, requireReply, workbenchRequest, type MediaJob } from './jimengWorkbench';

export type PromotionSource = { projectId: string; nodeId: string; accountId: number; resolutions: string[] };
export type PromotionJob = MediaJob & { accountId: number; resultNodeId?: string };
const active = new Set<string>();
const storageKey = (taskId: string) => `atelier.jimeng-promotion:${taskId}`;

const SAMPLE_MODEL_IDS = new Set([
    'jimeng-cli-canvas-seedance2.5-draft',
    'jimeng-cli-canvas-kling-4.5-preview-draft',
]);

export function samplePromotionTask(node: CanvasNode): string {
    const model = String(node.settings?.jimengGenerationModel || node.settings?.model || '');
    const task = String(node.settings?.jimengSubmitId || '');
    return SAMPLE_MODEL_IDS.has(model) && Number(node.settings?.progress) === 100 &&
        !node.isGenerating && !node.settings?.isGenerating && !node.settings?.jimengPending &&
        /^canvas-generation:video:[\da-f-]{36}:[\da-f-]{36}$/i.test(task) ? task : '';
}

export function readPromotionJob(taskId: string): PromotionJob | undefined {
    try {
        const job = JSON.parse(localStorage.getItem(storageKey(taskId)) || 'null');
        return job?.request?.action === 'promote' && job.request.projectId && job.request.nodeId && job.request.submitId && job.accountId ? job : undefined;
    } catch { return undefined; }
}
export function savePromotionJob(taskId: string, job: PromotionJob) {
    localStorage.setItem(storageKey(taskId), JSON.stringify(job));
}
export async function withPromotionLock<T>(taskId: string, action: () => Promise<T>): Promise<T> {
    if (active.has(taskId)) throw new Error('此样片的转正请求仍在处理中，请稍后查询');
    active.add(taskId);
    try { return await action(); } finally { active.delete(taskId); }
}

export async function loadPromotionSource(taskId: string): Promise<PromotionSource> {
    const match = /^canvas-generation:video:([\da-f-]{36}):([\da-f-]{36})$/i.exec(taskId);
    if (!match) throw new Error('缺少原始即梦样片任务编号');
    const account = await requestJimengCanvasAccount('status');
    const detail = await workbenchRequest({ action: 'sample-source', projectId: match[1], submitId: match[2] }).then(requireReply);
    const node = detail?.nodes?.find((entry: any) => entry.result === 'FOUND')?.node;
    if (!node?.nodeId) throw new Error('此样片没有可用的转正规格，可能已过期或被删除');
    const model = typeof node.generation?.model === 'string' && node.generation.model ? node.generation.model : undefined;
    const models = await workbenchRequest({ action: 'sample-model', ...(model ? { model } : {}) }).then(requireReply);
    const resolutions = promotionResolutions(detail, models);
    if (!resolutions.length) throw new Error('此样片没有可用的转正规格，可能已过期或被删除');
    return { projectId: match[1], nodeId: node.nodeId, accountId: account.userId!, resolutions };
}

export async function preparePromotion(source: PromotionSource, resolution: string, save: (job: PromotionJob) => void, assertCurrent: () => void): Promise<PromotionJob> {
    if (!source.resolutions.includes(resolution)) throw new Error('请选择此样片支持的正片画质');
    const account = await requestJimengCanvasAccount('status');
    if (account.userId !== source.accountId) throw new Error('即梦账号已切换，请重新打开样片转正');
    assertCurrent();
    const job: PromotionJob = { accountId: source.accountId, label: '样片转正', kind: 'video', phase: 'submitted',
        request: { action: 'promote', projectId: source.projectId, nodeId: source.nodeId, submitId: crypto.randomUUID(), resolution } };
    save(job);
    const next = { ...job, ...applyMediaReply(job, await workbenchRequest(job.request)) };
    save(next);
    return next;
}

export async function continuePromotion(job: PromotionJob, save: (job: PromotionJob) => void, assertCurrent: () => void, approve = false): Promise<PromotionJob> {
    const account = await requestJimengCanvasAccount('status');
    if (account.userId !== job.accountId) throw new Error('此任务属于另一个即梦账号，请切回提交任务时的账号');
    assertCurrent();
    let reply;
    if (approve && job.phase === 'confirmation') {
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
