import { expect, it } from 'vitest';
import { applyMediaReply, directorCommands, promotionResolutions, requireReply, type MediaJob } from './jimengWorkbench';
const job: MediaJob = { request: { action: 'upscale-video', projectId: 'project', nodeId: 'node_source', submitId: 'submit', resolution: '4K' }, label: '视频超清', kind: 'video', phase: 'submitted' };
it('keeps the exact request through quotation and partial acceptance without claiming completion', () => {
    const quoted = applyMediaReply(job, { ok: false, error: { class: 'confirmation_required' }, creditConfirmation: { minimumCreditCeiling: 20 } });
    expect(quoted).toMatchObject({ phase: 'confirmation', ceiling: 20, request: job.request });
    expect(applyMediaReply(quoted, { ok: true, data: { items: [{ state: 'accepted' }] } })).toMatchObject({ phase: 'submitted', request: job.request });
    expect(applyMediaReply(job, { ok: false, partialData: { items: [{}] }, error: { message: 'timeout' } }).phase).toBe('submitted');
    expect(applyMediaReply(job, { ok: true, data: { status: 'pending', urls: ['source.mp4'] } }).phase).toBe('submitted');
    expect(applyMediaReply(job, { ok: true, data: { status: 'succeeded', urls: ['output.mp4'] } })).toMatchObject({ phase: 'succeeded', urls: ['output.mp4'] });
    expect(applyMediaReply({ ...job, request: { ...job.request, action: 'promote' } }, { ok: true, data: { state: 'failed', error: { message: '样片已过期' } } }))
        .toMatchObject({ phase: 'failed', error: '样片已过期' });
});
it('rejects unknown credit quotes instead of treating missing values as free', () => {
    expect(() => applyMediaReply(job, { ok: false, error: { class: 'confirmation_required' } })).toThrow('积分报价');
    expect(applyMediaReply(job, { ok: false, error: { class: 'confirmation_required' }, creditConfirmation: { minimumCreditCeiling: 0 } }).ceiling).toBe(0);
});
it('offers only the live matching sample model and mode promotion values', () => {
    const detail = { nodes: [{ result: 'FOUND', node: { status: 'success', generation: { model: 'draft', mode: 'm2v' } } }] };
    const models = { matches: [{ generation: { model: 'draft', mode: 'm2v', generationKind: 'sample', draftPromotion: { params: [{ name: 'resolution', rule: { stringValues: ['1080p'] } }] } } }] };
    expect(promotionResolutions(detail, models)).toEqual(['1080p']);
    expect(promotionResolutions(detail, { matches: [] })).toEqual([]);
    expect(promotionResolutions({ nodes: [{ result: 'FOUND', node: { status: 'success', generation: { model: 'regular', mode: 'm2v' } } }] }, models)).toEqual([]);
});
it('targets the selected director workspace before any scene mutation', () => {
    expect(directorCommands('performance', [{ type: 'timeline.set', fps: 30 }])).toEqual([{ type: 'workspace.select', workspace: 'performance' }, { type: 'timeline.set', fps: 30 }]);
});
it('shows the actionable director reason instead of losing it behind the generic CLI message', () => {
    const reply = { ok: false, error: { code: 'cli.director_engine_failed', reason: 'director.main_camera_required', message: 'The Director Stage operation failed. Check the structured reason and input.' } };
    expect(() => requireReply(reply)).toThrow('内置主机位必须保留');
    expect(() => requireReply(reply)).toThrow('director.main_camera_required');
    expect(() => requireReply({ ...reply, error: { ...reply.error, reason: 'director.other_reason' } })).toThrow('director.other_reason');
});
it('handles schemaVersion 2 numeric confirmation, rejection, ambiguous codes, diagnostics, and invocationId', () => {
    expect(applyMediaReply(job, { ok: false, error: { code: 40018, message: 'Approval required.' }, creditConfirmation: { minimumCreditCeiling: 16 } }))
        .toMatchObject({ phase: 'confirmation', ceiling: 16 });
    const rejected = applyMediaReply(job, { ok: false, error: { code: 20053, message: 'Invalid ratio.', diagnostics: [{ detail: 'Image is 10:1', suggestion: 'Crop' }] }, meta: { invocationId: 'inv-1' } });
    expect(rejected.phase).toBe('failed');
    expect(rejected.error).toContain('Image is 10:1');
    expect(rejected.error).toContain('排查编号：inv-1');
    expect(applyMediaReply(job, { ok: false, error: { code: 40012, message: 'Unconfirmed.' } }).phase).toBe('submitted');
    expect(applyMediaReply(job, { ok: false, error: { code: 20089, message: 'Unknown outcome.' } }).phase).toBe('submitted');
});
