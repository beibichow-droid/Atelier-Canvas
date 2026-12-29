import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';

const mocks = vi.hoisted(() => ({ ready: vi.fn(), upsert: vi.fn() }));
vi.mock('../historySqlite', async importOriginal => ({
    ...await importOriginal<typeof import('../historySqlite')>(),
    ensureHistorySqlite: mocks.ready,
    historySqliteUpsert: mocks.upsert,
}));
vi.mock('../creatorStatsStore', () => ({ recordCreatorHistory: vi.fn() }));
vi.mock('../historyPromptSidecar', () => ({ upsertHistoryPromptsToSidecar: vi.fn().mockResolvedValue(undefined) }));
import { persistHistoryToStorage } from '../historyPersistence';

const items = [{ id: 'ps-save', type: 'image', status: 'completed', url: 'preview', photoCraftProjectAssetId: 'local_photocraft_test' }] as HistoryItem[];
beforeEach(() => { vi.clearAllMocks(); mocks.ready.mockResolvedValue(true); });
describe('desktop editor SQL commit acknowledgement', () => {
    it('acknowledges a committed editable history row', async () => {
        mocks.upsert.mockResolvedValue(1);
        await expect(persistHistoryToStorage(items, { force: true, requireSql: true })).resolves.toBeUndefined();
        expect(mocks.upsert).toHaveBeenCalledWith(items);
    });
    it.each([0, 1])('rejects a failed or partial two-row write (%i rows)', async count => {
        mocks.upsert.mockResolvedValue(count);
        await expect(persistHistoryToStorage([...items, { ...items[0], id: 'ps-save-2' }], { force: true, requireSql: true })).rejects.toThrow('未能写入 SQL');
    });
    it('rejects an unavailable database without confirming the document as saved', async () => {
        mocks.ready.mockResolvedValue(false);
        await expect(persistHistoryToStorage(items, { force: true, requireSql: true })).rejects.toThrow('未能写入 SQL');
        expect(mocks.upsert).not.toHaveBeenCalled();
    });
});
