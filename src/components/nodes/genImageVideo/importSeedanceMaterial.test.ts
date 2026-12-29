import { describe, expect, it, vi } from 'vitest';
import { importSeedanceMaterial, type MaterialImportState } from './importSeedanceMaterial';
import { createGenerationDocumentSession } from '../../../app/generation/generationDocumentSession';
import type { SeedanceMaterialItem } from './types/genImageVideoNodeTypes';
const old: SeedanceMaterialItem = { id: 'old', url: 'blob:shared', type: 'image', name: 'old' };
const file = { name: 'new.png', type: 'image/png' } as File;
function setup() {
    const document = createGenerationDocumentSession(); document.replace('a', false);
    let state: MaterialImportState | null = { document, model: 'seedance', max: 12,
        node: { id: 'n', type: 'gen-video', x: 0, y: 0, width: 100, height: 100, settings: { seedanceMaterials: [old] } } };
    let finish!: () => void;
    const io = { createUrl: vi.fn(() => 'blob:new'), revokeUrl: vi.fn(), persist: vi.fn(() => new Promise<void>(resolve => { finish = resolve; })) };
    const commit = vi.fn((settings) => { state = { ...state!, node: { ...state!.node, settings } }; });
    return { document, io, commit, get: () => state, set: (next: MaterialImportState | null) => { state = next; }, finish: () => finish() };
}
describe('Seedance material import receipts', () => {
    it('merges concurrent edits into current settings', async () => {
        const s = setup(), task = importSeedanceMaterial(file, null, s.get, s.commit, s.io);
        s.set({ ...s.get()!, node: { ...s.get()!.node, settings: { custom: 'latest', seedanceMaterials: [old, { ...old, id: 'other' }] } } });
        s.finish(); expect(await task).toBe('saved');
        expect(s.get()!.node.settings?.custom).toBe('latest');
        expect(s.get()!.node.settings?.seedanceMaterials).toHaveLength(3);
        expect(s.io.revokeUrl).not.toHaveBeenCalled();
    });
    it('replaces by identity after reordering and does not revoke shared prior media', async () => {
        const s = setup(), task = importSeedanceMaterial(file, 0, s.get, s.commit, s.io);
        s.set({ ...s.get()!, node: { ...s.get()!.node, settings: { seedanceMaterials: [{ ...old, id: 'other' }, old] } } });
        s.finish(); expect(await task).toBe('saved');
        expect((s.get()!.node.settings?.seedanceMaterials as SeedanceMaterialItem[])[0].id).toBe('other');
        expect(s.io.revokeUrl).not.toHaveBeenCalled();
    });
    it.each(['project', 'unmount', 'model', 'target'] as const)('discards %s invalidation and releases exclusive URL once', async kind => {
        const s = setup(), task = importSeedanceMaterial(file, 0, s.get, s.commit, s.io);
        if (kind === 'project') s.document.replace('b', false);
        if (kind === 'unmount') s.set(null);
        if (kind === 'model') s.set({ ...s.get()!, model: 'other' });
        if (kind === 'target') s.set({ ...s.get()!, node: { ...s.get()!.node, settings: { seedanceMaterials: [{ ...old, url: 'changed' }] } } });
        s.finish(); expect(await task).toBe('stale'); expect(s.commit).not.toHaveBeenCalled();
        expect(s.io.revokeUrl).toHaveBeenCalledExactlyOnceWith('blob:new');
    });
    it('rechecks capacity after concurrent imports', async () => {
        const s = setup(), task = importSeedanceMaterial(file, null, s.get, s.commit, s.io);
        s.set({ ...s.get()!, max: 1 }); s.finish(); expect(await task).toBe('full');
        expect(s.commit).not.toHaveBeenCalled(); expect(s.io.revokeUrl).toHaveBeenCalledTimes(1);
    });
    it('keeps the memory fallback when persistence fails', async () => {
        const s = setup(); s.io.persist.mockRejectedValueOnce(new Error('offline'));
        expect(await importSeedanceMaterial(file, null, s.get, s.commit, s.io)).toBe('saved');
        expect(s.io.revokeUrl).not.toHaveBeenCalled();
    });
    it('does not allocate a URL for an invalid replacement index', async () => {
        const s = setup(); expect(await importSeedanceMaterial(file, 5, s.get, s.commit, s.io)).toBe('stale');
        expect(s.io.createUrl).not.toHaveBeenCalled();
    });
});
