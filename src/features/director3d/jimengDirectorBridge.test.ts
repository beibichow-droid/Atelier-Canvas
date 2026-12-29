import { describe, expect, it, vi } from 'vitest';
vi.mock('../jimengWorkbench/jimengWorkbench', () => ({ workbenchRequest: vi.fn(), requireReply: (r: any) => { if (!r.ok) throw new Error(r.error?.message); return r.data; } }));
import { readJimengDirector, runDirectorBuild, type DirectorBuildJob } from './jimengDirectorBridge';
import type { Director3DPersistedState } from './director3dPersistence';

const projectId = '6416e918-df10-4050-aa5e-a05194ff1787', nodeId = 'node_af6wzst400';
const job = (): DirectorBuildJob => ({ projectId, title: '白模', batches: [[{ type: 'workspace.select', workspace: 'staging' }]], nextBatch: 0 });
const base = { settings: {} } as Director3DPersistedState;
const receipt = { ok: true, data: { projectId, nodeId, versionId: 'v1', savedDraftVersion: 1, file: 'private-work-file' } };
const shown = { ok: true, data: { ...receipt.data, document: { schema: 'director-stage-document', space: { upAxis: '+Y', linearUnit: 'meter', rotation: 'degrees-xyz' }, performance: {
    objects: [], cameras: { outputCameraId: 'cam', cameras: [{ id: 'cam', transform: { position: { x: 0, y: 2, z: 7 } }, target: { position: { x: 0, y: 1, z: 0 } }, lens: { fov: 50, aspectRatio: '16:9' } }] }, timeline: { fps: 24, durationFrames: 24 },
} } } };

describe('Jimeng director build recovery', () => {
    it('checkpoints each write, reads the saved version, and only then returns a local scene', async () => {
        const request = vi.fn().mockResolvedValueOnce(receipt).mockResolvedValueOnce(receipt).mockResolvedValueOnce(shown);
        const checkpoints: DirectorBuildJob[] = [];
        const result = await runDirectorBuild(job(), base, j => checkpoints.push(j), new AbortController().signal, request);
        expect(checkpoints.map(j => j.awaiting)).toEqual(['create', undefined, 'apply', undefined]);
        expect(checkpoints.at(-1)?.nextBatch).toBe(1);
        expect(request.mock.calls.map(c => c[0].action)).toEqual(['director-create', 'director-apply', 'director-show']);
        expect(result.scene.jimengDirector?.nodeId).toBe(nodeId);
    });
    it('never repeats an ambiguous create after a transport failure or restart', async () => {
        const request = vi.fn().mockRejectedValue(new Error('connection lost'));
        let saved = job();
        await expect(runDirectorBuild(saved, base, j => { saved = j; }, new AbortController().signal, request)).rejects.toThrow('connection lost');
        expect(saved.awaiting).toBe('create');
        request.mockClear();
        await expect(runDirectorBuild(saved, base, () => {}, new AbortController().signal, request)).rejects.toThrow('禁止重复提交');
        expect(request).not.toHaveBeenCalled();
    });
    it('repairs the rejected main-camera deletion in an existing saved job without recreating its node', async () => {
        const pending = { ...job(), nodeId, batches: [[{ type: 'workspace.select', workspace: 'staging' }, { type: 'camera.delete', id: 'scene-camera' }, { type: 'workspace.performance', copyStaging: true }]] };
        const request = vi.fn().mockResolvedValueOnce(receipt).mockResolvedValueOnce(shown);
        const saved: DirectorBuildJob[] = [];
        await runDirectorBuild(pending, base, j => saved.push(j), new AbortController().signal, request);
        expect(request.mock.calls.map(c => c[0].action)).toEqual(['director-apply', 'director-show']);
        expect(request.mock.calls[0][0].nodeId).toBe(nodeId);
        expect(request.mock.calls[0][0].commands).toEqual([{ type: 'workspace.select', workspace: 'staging' }, { type: 'workspace.performance', copyStaging: true }]);
        expect(saved[0].batches[0]).toHaveLength(2);
    });
    it('recovers the original operation and advances only its saved batch', async () => {
        const pending = { ...job(), nodeId, awaiting: 'apply' as const, operationRef: 'original-operation' };
        const request = vi.fn().mockResolvedValueOnce(receipt).mockResolvedValueOnce(shown);
        await runDirectorBuild(pending, base, () => {}, new AbortController().signal, request);
        expect(request.mock.calls.map(c => c[0].action)).toEqual(['director-recover', 'director-show']);
        expect(request.mock.calls[0][0].operationRef).toBe('original-operation');
    });
    it('stops between mutations after cancellation and rejects a mismatched read-back', async () => {
        const abort = new AbortController();
        const request = vi.fn().mockImplementation(async () => { abort.abort(); return receipt; });
        await expect(runDirectorBuild(job(), base, () => {}, abort.signal, request)).rejects.toThrow();
        expect(request).toHaveBeenCalledTimes(1);
        await expect(readJimengDirector(projectId, nodeId, base, 'performance', async () => ({ ...shown, data: { ...shown.data, versionId: 'other' } }), 'v1')).rejects.toThrow('保存版本');
    });
});
