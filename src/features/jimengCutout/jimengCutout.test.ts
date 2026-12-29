import { beforeEach, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
vi.mock('../jimengWorkbench/jimengWorkbench', async importOriginal => ({
    ...await importOriginal<typeof import('../jimengWorkbench/jimengWorkbench')>(), workbenchRequest: vi.fn(),
}));
vi.mock('../../utils/jimengCanvasAccount', () => ({ requestJimengCanvasAccount: vi.fn() }));
import { workbenchRequest } from '../jimengWorkbench/jimengWorkbench';
import { requestJimengCanvasAccount } from '../../utils/jimengCanvasAccount';
import { continueCutout, prepareCutout, readCutoutJob, withCutoutLock, type CutoutJob } from './jimengCutout';

const source = { id: 'source', nodeName: '合照', type: 'input-image' } as CanvasNode;
const projectId = '11111111-1111-4111-8111-111111111111';
const quote = { ok: false, error: { class: 'confirmation_required' }, creditConfirmation: { minimumCreditCeiling: 1 } };
const assertCurrent = () => {};
let job: CutoutJob;
const save = (next: CutoutJob) => { job = next; };
beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requestJimengCanvasAccount).mockResolvedValue({ userId: 123 });
    vi.mocked(workbenchRequest).mockImplementation(async request => {
        if (request.action === 'cutout-project') return { ok: true, data: { projectId } };
        if (request.action === 'import') {
            expect(job.importing).toBe(true);
            expect(job.importId).toBe(request.submitId);
            return { ok: true };
        }
        if (request.action === 'cutout') {
            expect(job.request.submitId).toBe(request.submitId);
            expect(job.importing).toBe(false);
            return quote;
        }
        return { ok: true, data: { status: 'pending' } };
    });
});

it('imports the original once, uses only official cutout, saves identity before requests and waits for a real quote', async () => {
    const result = await prepareCutout(source, 'data:image/png;base64,original', save, assertCurrent);
    expect(result).toMatchObject({ phase: 'confirmation', ceiling: 1 });
    expect(vi.mocked(workbenchRequest).mock.calls.map(([r]) => r.action)).toEqual(['cutout-project', 'import', 'cutout']);
    expect(vi.mocked(workbenchRequest).mock.calls[2][0]).not.toHaveProperty('creditCeiling');
    expect(result.request.nodeId).toMatch(/^node_[a-z0-9]{10}$/);
    const id = job.request.submitId;
    await continueCutout(job, save, assertCurrent, true);
    expect(workbenchRequest).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'cutout', submitId: id, creditCeiling: 1 }));
});

it('after an ambiguous paid submission queries the original task instead of importing or submitting again', async () => {
    await prepareCutout(source, 'data:image/png;base64,x', save, assertCurrent);
    vi.mocked(workbenchRequest).mockRejectedValueOnce(new Error('connection lost'));
    await expect(continueCutout(job, save, assertCurrent, true)).rejects.toThrow('connection lost');
    expect(job.phase).toBe('submitted');
    await continueCutout(job, save, assertCurrent);
    expect(workbenchRequest).toHaveBeenLastCalledWith({ action: 'query', projectId, submitId: job.request.submitId, kind: 'image' });
});

it('recovers an ambiguous import by reading the original node before the first cutout submission', async () => {
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { projectId } }).mockRejectedValueOnce(new Error('timeout'));
    await expect(prepareCutout(source, 'data:image/png;base64,x', save, assertCurrent)).rejects.toThrow('timeout');
    expect(job.importing).toBe(true);
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { nodes: [{ result: 'FOUND', node: { nodeId: job.request.nodeId, type: 'image', status: 'success' } }] } });
    await continueCutout(job, save, assertCurrent);
    expect(vi.mocked(workbenchRequest).mock.calls.map(([r]) => r.action)).toEqual(['cutout-project', 'import', 'show', 'cutout']);
});

it('rejects account switches and stale documents before sending a billable request', async () => {
    await prepareCutout(source, 'data:image/png;base64,x', save, assertCurrent);
    vi.mocked(workbenchRequest).mockClear();
    vi.mocked(requestJimengCanvasAccount).mockResolvedValueOnce({ userId: 456 });
    await expect(continueCutout(job, save, assertCurrent, true)).rejects.toThrow('另一个即梦账号');
    await expect(continueCutout(job, save, () => { throw new Error('stale'); }, true)).rejects.toThrow('stale');
    expect(workbenchRequest).not.toHaveBeenCalled();
});

it('does not invent a price and preserves the submitted identity on a malformed quote', async () => {
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { projectId } }).mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ...quote, creditConfirmation: {} });
    await expect(prepareCutout(source, 'data:image/png;base64,x', save, assertCurrent)).rejects.toThrow('有效积分报价');
    expect(job).toMatchObject({ importing: false, phase: 'submitted' });
});

it('blocks duplicate runs even when a panel is reopened', async () => {
    let finish!: () => void;
    const first = withCutoutLock(source.id, () => new Promise<void>(resolve => { finish = resolve; }));
    await expect(withCutoutLock(source.id, async () => {})).rejects.toThrow('仍在处理中');
    finish(); await first;
    await expect(withCutoutLock(source.id, async () => 'ok')).resolves.toBe('ok');
});

it('replaces legacy invalid import IDs without querying or retrying a paid task', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ accountId: 123, importing: true, phase: 'submitted',
        request: { action: 'cutout', projectId, submitId: 'original', nodeId: 'node_' + 'a'.repeat(32) } }) });
    expect(readCutoutJob('source')).toMatchObject({ importing: false, phase: 'failed' });
    vi.unstubAllGlobals();
});

it('stops querying an explicitly missing import and allows a new import on the next user action', async () => {
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { projectId } }).mockRejectedValueOnce(new Error('connection lost'));
    await expect(prepareCutout(source, 'data:image/png;base64,x', save, assertCurrent)).rejects.toThrow('connection lost');
    vi.mocked(workbenchRequest).mockResolvedValueOnce({ ok: true, data: { nodes: [{ result: 'NOT_FOUND' }] } });
    await expect(continueCutout(job, save, assertCurrent)).rejects.toThrow('重新导入');
    expect(job).toMatchObject({ importing: false, phase: 'failed' });
    expect(workbenchRequest).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'show' }));
});
