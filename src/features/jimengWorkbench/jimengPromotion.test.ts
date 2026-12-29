import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('./jimengWorkbench', async original => ({ ...await original<typeof import('./jimengWorkbench')>(), workbenchRequest: vi.fn() }));
vi.mock('../../utils/jimengCanvasAccount', () => ({ requestJimengCanvasAccount: vi.fn() }));
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { workbenchRequest } from './jimengWorkbench';
import { continuePromotion, loadPromotionSource, preparePromotion, readPromotionJob, samplePromotionTask, savePromotionJob, withPromotionLock, type PromotionJob, type PromotionSource } from './jimengPromotion';
import type { CanvasNode } from '../../types';

const projectId = '00000000-0000-4000-8000-000000000001';
const taskId = `canvas-generation:video:${projectId}:00000000-0000-4000-8000-000000000002`;
const node = { id: 'sample', type: 'gen-video', settings: { model: 'jimeng-cli-canvas-seedance2.5-draft', jimengSubmitId: taskId, progress: 100 } } as CanvasNode;
const source: PromotionSource = { projectId, nodeId: 'node_abcdef1234', accountId: 123, resolutions: ['720p', '1080p'] };
const quote = { ok: false, error: { class: 'confirmation_required' }, creditConfirmation: { minimumCreditCeiling: 8 } };
let job: PromotionJob;
const save = (next: PromotionJob) => { job = next; savePromotionJob(taskId, next); };

beforeEach(() => {
    vi.resetAllMocks();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
    vi.mocked(requestJimengCanvasAccount).mockResolvedValue({ userId: 123 });
    vi.mocked(workbenchRequest).mockImplementation(async request => {
        if (request.action === 'promote') {
            expect(readPromotionJob(taskId)?.request.submitId).toBe(request.submitId);
            return quote;
        }
        return { ok: true, data: { status: 'pending' } };
    });
});

it('offers promotion only for completed CLI samples with a saved video task, including after changing the model picker', () => {
    expect(samplePromotionTask(node)).toBe(taskId);
    expect(samplePromotionTask({ ...node, settings: { ...node.settings, model: 'jimeng-cli-canvas-kling-4.5-preview-draft' } })).toBe(taskId);
    expect(samplePromotionTask({ ...node, isGenerating: true })).toBe('');
    expect(samplePromotionTask({ ...node, settings: { ...node.settings, jimengPending: true } })).toBe('');
    expect(samplePromotionTask({ ...node, settings: { ...node.settings, progress: 0 } })).toBe('');
    expect(samplePromotionTask({ ...node, settings: { ...node.settings, model: 'other' } })).toBe('');
    expect(samplePromotionTask({ ...node, settings: { ...node.settings, jimengSubmitId: 'unknown' } })).toBe('');
    expect(samplePromotionTask({ ...node, settings: { ...node.settings, model: 'other', jimengGenerationModel: node.settings!.model } })).toBe(taskId);
});

it('resolves the original project and sample operation and uses only the live model promotion resolutions', async () => {
    vi.mocked(workbenchRequest).mockImplementation(async request => request.action === 'sample-source'
        ? { ok: true, data: { nodes: [{ result: 'FOUND', node: { nodeId: source.nodeId, status: 'success', generation: { model: 'seedance_2.5_draft', mode: 'm2v' } } }] } }
        : { ok: true, data: { matches: [{ generation: { model: 'seedance_2.5_draft', mode: 'm2v', generationKind: 'sample', draftPromotion: { params: [{ name: 'resolution', rule: { stringValues: ['720p', '1080p'] } }] } } }] } });
    expect(await loadPromotionSource(taskId)).toEqual(source);
    expect(workbenchRequest).toHaveBeenCalledWith({ action: 'sample-source', projectId, submitId: taskId.split(':')[3] });
    expect(workbenchRequest).toHaveBeenCalledWith({ action: 'sample-model', model: 'seedance_2.5_draft' });
    vi.mocked(workbenchRequest).mockResolvedValue({ ok: true, data: { nodes: [] } });
    await expect(loadPromotionSource(taskId)).rejects.toThrow('过期');
});

it('saves identity before requesting a quote, retains resolution and submit ID for approval, and never imports the sample', async () => {
    await preparePromotion(source, '1080p', save, () => {});
    expect(job).toMatchObject({ phase: 'confirmation', ceiling: 8, request: { action: 'promote', projectId, nodeId: source.nodeId, resolution: '1080p' } });
    expect(job.request).not.toHaveProperty('creditCeiling');
    const submitId = job.request.submitId;
    await continuePromotion(job, save, () => {}, true);
    expect(workbenchRequest).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'promote', projectId, nodeId: source.nodeId, resolution: '1080p', submitId, creditCeiling: 8 }));
    expect(vi.mocked(workbenchRequest).mock.calls.every(([request]) => request.action === 'promote')).toBe(true);
});

it('recovers a lost submission response by querying the saved operation without submitting again', async () => {
    vi.mocked(workbenchRequest).mockRejectedValueOnce(new Error('connection lost'));
    await expect(preparePromotion(source, '720p', save, () => {})).rejects.toThrow('connection lost');
    expect(readPromotionJob(taskId)?.phase).toBe('submitted');
    const submitId = job.request.submitId;
    await continuePromotion(job, save, () => {});
    expect(workbenchRequest).toHaveBeenLastCalledWith({ action: 'query', projectId, submitId, kind: 'video' });
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { status: 'succeeded', urls: ['/output/formal.mp4'] } });
    await continuePromotion(job, save, () => {});
    expect(job).toMatchObject({ phase: 'succeeded', urls: ['/output/formal.mp4'] });
});

it('blocks invalid resolutions, stale canvases and switched accounts before further requests', async () => {
    await expect(preparePromotion(source, '8K', save, () => {})).rejects.toThrow('画质');
    await expect(preparePromotion(source, '720p', save, () => { throw new Error('stale'); })).rejects.toThrow('stale');
    expect(workbenchRequest).not.toHaveBeenCalled();
    await preparePromotion(source, '720p', save, () => {});
    vi.mocked(workbenchRequest).mockClear();
    vi.mocked(requestJimengCanvasAccount).mockResolvedValue({ userId: 456 });
    await expect(continuePromotion(job, save, () => {}, true)).rejects.toThrow('另一个即梦账号');
    expect(workbenchRequest).not.toHaveBeenCalled();
});

it('prevents duplicate promotion while a closed panel still has an active request', async () => {
    let finish!: () => void;
    const first = withPromotionLock(taskId, () => new Promise<void>(resolve => { finish = resolve; }));
    await expect(withPromotionLock(taskId, async () => {})).rejects.toThrow('仍在处理中');
    finish(); await first;
    await expect(withPromotionLock(taskId, async () => 'ready')).resolves.toBe('ready');
});
