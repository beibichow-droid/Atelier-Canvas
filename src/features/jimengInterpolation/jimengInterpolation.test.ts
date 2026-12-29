import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
vi.mock('../jimengWorkbench/jimengWorkbench', async original => ({
    ...await original<typeof import('../jimengWorkbench/jimengWorkbench')>(), workbenchRequest: vi.fn(),
}));
vi.mock('../../utils/jimengCanvasAccount', () => ({ requestJimengCanvasAccount: vi.fn() }));
vi.mock('../videoDepth/convertDepthVideo', () => ({ resolveDepthVideoSource: vi.fn() }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: vi.fn(), blobToDataURL: vi.fn() }));
vi.mock('../../utils/image', () => ({ getVideoMetadata: vi.fn() }));
import { workbenchRequest } from '../jimengWorkbench/jimengWorkbench';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { continueInterpolation, interpolationSourceFile, interpolationSourceKey, prepareInterpolation, readInterpolationJob, readInterpolationTarget, saveInterpolationJob, withInterpolationLock, type InterpolationJob } from './jimengInterpolation';
import { resolveDepthVideoSource } from '../videoDepth/convertDepthVideo';
import { getBlobFromUrl, blobToDataURL } from '../../hooks/useGeneration/helpers';
import { getVideoMetadata } from '../../utils/image';

const source = { id: 'source', nodeName: '测试视频', type: 'gen-video', content: 'original.mp4' } as CanvasNode;
const projectId = '11111111-1111-4111-8111-111111111111';
const quote = { ok: false, error: { class: 'confirmation_required' }, creditConfirmation: { minimumCreditCeiling: 2 } };
const assertCurrent = () => {};
let job: InterpolationJob;
const save = (next: InterpolationJob) => { job = next; };
beforeEach(() => {
    vi.resetAllMocks();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
    vi.mocked(requestJimengCanvasAccount).mockResolvedValue({ userId: 123 });
    vi.mocked(workbenchRequest).mockImplementation(async request => {
        if (request.action === 'cutout-project') return { ok: true, data: { projectId } };
        if (request.action === 'import') {
            expect(job.importing).toBe(true);
            expect(job.importId).toBe(request.submitId);
            return { ok: true };
        }
        if (request.action === 'interpolate') {
            expect(job.request.submitId).toBe(request.submitId);
            expect(job.importing).toBe(false);
            return quote;
        }
        return { ok: true, data: { status: 'pending' } };
    });
});

it('imports video once and sends 30/60 FPS through official CLI with the saved identity and no invented credit approval', async () => {
    for (const fps of ['30', '60'] as const) {
        vi.mocked(workbenchRequest).mockClear();
        await prepareInterpolation(source, 'data:video/mp4;base64,original', fps, save, assertCurrent);
        expect(job).toMatchObject({ phase: 'confirmation', ceiling: 2, kind: 'video', request: { fps } });
        expect(vi.mocked(workbenchRequest).mock.calls.map(([r]) => r.action)).toEqual(['cutout-project', 'import', 'interpolate']);
        expect(vi.mocked(workbenchRequest).mock.calls[1][0]).toMatchObject({ kind: 'video', file: 'data:video/mp4;base64,original' });
        expect(job.request.nodeId).toMatch(/^node_[a-z0-9]{10}$/);
        expect(job.request).not.toHaveProperty('creditCeiling');
        const submitId = job.request.submitId;
        await continueInterpolation(job, save, assertCurrent, true);
        expect(workbenchRequest).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'interpolate', fps, submitId, creditCeiling: 2 }));
    }
});

it('queries the saved video task after an ambiguous paid response without submitting or importing again', async () => {
    await prepareInterpolation(source, 'video', '60', save, assertCurrent);
    vi.mocked(workbenchRequest).mockRejectedValueOnce(new Error('connection lost'));
    await expect(continueInterpolation(job, save, assertCurrent, true)).rejects.toThrow('connection lost');
    expect(job.phase).toBe('submitted');
    await continueInterpolation(job, save, assertCurrent);
    expect(workbenchRequest).toHaveBeenLastCalledWith({ action: 'query', projectId, submitId: job.request.submitId, kind: 'video' });
});

it('recovers an ambiguous video import by reading its original node before the first submission', async () => {
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { projectId } }).mockRejectedValueOnce(new Error('timeout'));
    await expect(prepareInterpolation(source, 'video', '30', save, assertCurrent)).rejects.toThrow('timeout');
    expect(job.importing).toBe(true);
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { nodes: [{ result: 'FOUND', node: { nodeId: job.request.nodeId, type: 'video', status: 'success' } }] } });
    await continueInterpolation(job, save, assertCurrent);
    expect(vi.mocked(workbenchRequest).mock.calls.map(([r]) => r.action)).toEqual(['cutout-project', 'import', 'show', 'interpolate']);
});

it('blocks account switches and stale canvas sessions before any further requests', async () => {
    await prepareInterpolation(source, 'video', '30', save, assertCurrent);
    vi.mocked(workbenchRequest).mockClear();
    vi.mocked(requestJimengCanvasAccount).mockResolvedValueOnce({ userId: 456 });
    await expect(continueInterpolation(job, save, assertCurrent, true)).rejects.toThrow('另一个即梦账号');
    await expect(continueInterpolation(job, save, () => { throw new Error('stale'); }, true)).rejects.toThrow('stale');
    expect(workbenchRequest).not.toHaveBeenCalled();
});

it('retains an uncertain initial submission and rejects malformed credit quotes', async () => {
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { projectId } }).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ...quote, creditConfirmation: {} });
    await expect(prepareInterpolation(source, 'video', '60', save, assertCurrent)).rejects.toThrow('有效积分报价');
    expect(job).toMatchObject({ importing: false, phase: 'submitted' });
});

it('keeps free submissions asynchronous until the original operation returns a completed output', async () => {
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { projectId } }).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: true, data: { items: [{ state: 'accepted' }] } });
    await prepareInterpolation(source, 'video', '60', save, assertCurrent);
    expect(job.phase).toBe('submitted');
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { status: 'succeeded', urls: ['/output/result.mp4'] } });
    await continueInterpolation({ ...job, error: 'old timeout' }, save, assertCurrent);
    expect(job).toMatchObject({ phase: 'succeeded', urls: ['/output/result.mp4'], error: undefined });
});

it('restores the selected 60 FPS task across panel reopening and isolates source versions and documents', async () => {
    const key = interpolationSourceKey(source, 'document', 'blob:lease1');
    expect(interpolationSourceKey(source, 'document', 'blob:lease2')).toBe(key);
    expect(interpolationSourceKey(source, 'other', '')).not.toBe(key);
    expect(interpolationSourceKey({ ...source, content: 'other.mp4' }, 'document', '')).not.toBe(key);
    expect(readInterpolationTarget(key)).toBe('30');
    await prepareInterpolation(source, 'video', '60', save, assertCurrent);
    saveInterpolationJob(`${key}:60`, job);
    expect(readInterpolationTarget(key)).toBe('60');
    expect(readInterpolationJob(`${key}:60`)).toEqual(job);
    expect(readInterpolationJob(`${key}:30`)).toBeUndefined();
});

it('prevents duplicate requests while a closed panel still has an active call', async () => {
    let finish!: () => void;
    const first = withInterpolationLock('source', () => new Promise<void>(resolve => { finish = resolve; }));
    await expect(withInterpolationLock('source', async () => {})).rejects.toThrow('仍在处理中');
    finish(); await first;
    await expect(withInterpolationLock('source', async () => 'ok')).resolves.toBe('ok');
});

it('reads the original video, permits exactly 30 seconds and releases temporary URLs', async () => {
    const revoke = vi.fn();
    vi.mocked(resolveDepthVideoSource).mockResolvedValue({ url: 'asset:original', revoke });
    vi.mocked(getBlobFromUrl).mockResolvedValue(new Blob(['video'], { type: 'video/mp4' }));
    vi.mocked(getVideoMetadata).mockResolvedValue({ duration: 30, w: 1920, h: 1080 });
    vi.mocked(blobToDataURL).mockResolvedValue('data:video/mp4;base64,original');
    await expect(interpolationSourceFile(source, 'preview')).resolves.toBe('data:video/mp4;base64,original');
    expect(getBlobFromUrl).toHaveBeenCalledWith('asset:original', { compressForApi: false });
    expect(revoke).toHaveBeenCalledOnce();
    vi.mocked(getVideoMetadata).mockResolvedValue({ duration: 30.1, w: 1920, h: 1080 });
    await expect(interpolationSourceFile(source, 'preview')).rejects.toThrow('30 秒以上');
    expect(revoke).toHaveBeenCalledTimes(2);
    expect(workbenchRequest).not.toHaveBeenCalled();
});
