import { describe, expect, it, vi } from 'vitest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { createProjectEmergencySave, registerProjectEmergencySave, type ProjectEmergencySaveRuntime, type ProjectSaveHost } from '../projectLifecycle/projectEmergencySave';

function setup() {
    const document = createGenerationDocumentSession(); document.commit('a', false);
    const r: ProjectEmergencySaveRuntime = { document, projectId: 'a', projectName: '当前项目', fallbackName: '',
        flushAutosave: vi.fn(async () => false), save: vi.fn(async () => 'a'), markClean: vi.fn(), report: vi.fn(),
        now: () => new Date('2026-09-05T00:00:00Z') };
    return { r, api: createProjectEmergencySave(() => r) };
}
describe('project emergency-save lifecycle', () => {
    it('lets receipt-aware persistence own clean acknowledgement', async () => {
        const s = setup(); s.r.markClean = undefined;
        expect(await s.api.save()).toBe('project:a');
    });
    it('flushes a bound project first and does not duplicate a successful save', async () => {
        const s = setup(); vi.mocked(s.r.flushAutosave).mockResolvedValue(true);
        expect(await s.api.save()).toBe('project:a'); expect(s.r.save).not.toHaveBeenCalled();
    });
    it('preserves workflow+assets fallback, silent mode, naming and clean notification', async () => {
        const s = setup(); expect(await s.api.save()).toBe('project:a');
        expect(s.r.save).toHaveBeenCalledWith('当前项目', 'a', { saveMode: 'workflow+assets', silent: true });
        expect(s.r.markClean).toHaveBeenCalledOnce();
    });
    it('names an unbound draft without attempting a bound autosave flush', async () => {
        const s = setup(); s.r.projectId = null; s.r.projectName = null; s.r.document.commit(null, false);
        await s.api.save(); expect(s.r.flushAutosave).not.toHaveBeenCalled();
        expect(s.r.save).toHaveBeenCalledWith('紧急保存_2026-09-05-00-00-00', undefined, expect.any(Object));
    });
    it.each(['loading', 'mismatch', 'unmount'])('does not save when document ownership is %s', async (kind) => {
        const s = setup();
        if (kind === 'loading') s.r.document.commit('a', true);
        else if (kind === 'mismatch') s.r.document.commit('b', false);
        else s.r.document.dispose();
        expect(await s.api.save()).toBeNull(); expect(s.r.save).not.toHaveBeenCalled();
        expect(s.r.flushAutosave).not.toHaveBeenCalled();
    });
    it('does not start the fallback if the project switches while autosave is pending', async () => {
        const s = setup(); let release!: (saved: boolean) => void;
        vi.mocked(s.r.flushAutosave).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
        const result = s.api.save(); s.r.document.commit('b', false); release(false);
        expect(await result).toBeNull(); expect(s.r.save).not.toHaveBeenCalled();
    });
    it('reports an already-submitted save result but cannot mark the new project clean', async () => {
        const s = setup(); let release!: (id: string) => void;
        vi.mocked(s.r.save).mockImplementation(() => new Promise((resolve) => { release = resolve; }));
        const result = s.api.save(); await Promise.resolve();
        s.r.document.commit('b', false); release('a');
        expect(await result).toBe('project:a'); expect(s.r.markClean).not.toHaveBeenCalled();
    });
    it('returns null on failure without losing the diagnostic reason', async () => {
        const s = setup(), error = new Error('disk unavailable'); vi.mocked(s.r.save).mockRejectedValue(error);
        expect(await s.api.save('exit')).toBeNull(); expect(s.r.report).toHaveBeenCalledWith('exit', error);
    });
    it('keeps the global names and does not let an old cleanup remove a newer registration', async () => {
        const s = setup(), newer = setup(), host: ProjectSaveHost = {};
        const oldCleanup = registerProjectEmergencySave(host, s.api);
        const newCleanup = registerProjectEmergencySave(host, newer.api);
        oldCleanup(); expect(host.__qdmEmergencySave).toBe(newer.api.save);
        newer.r.document.commit('a', true);
        expect(await host.__qdmFlushProjectAutosave?.()).toBe(false);
        expect(newer.r.flushAutosave).not.toHaveBeenCalled();
        newCleanup(); expect(host).toEqual({});
    });
});
