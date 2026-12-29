import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { newRepairLayer, type RepairProject } from './cutoutRepair';

const sql = vi.hoisted(() => ({ rows: new Map<string, any>(), invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: sql.invoke }));
vi.mock('../../utils/tauriProxy', () => ({ isTauriEnvironment: () => true }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: { getDirectoryPathTauri: () => '', isAvailable: () => false } }));
vi.mock('../../utils/creatorStatsStore', () => ({ recordCreatorHistory: vi.fn() }));
vi.mock('../../utils/historyPromptSidecar', () => ({ upsertHistoryPromptsToSidecar: async () => {} }));

import { persistHistoryToStorage } from '../../utils/historyPersistence';
import { historySqliteQueryPage, resetHistorySqliteClientState } from '../../utils/historySqlite';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';

afterEach(() => { vi.unstubAllGlobals(); resetHistorySqliteClientState(); });

describe('repair generation history', () => {
    it('saves each image through the SQLite bridge and retains the layer plan after cold packing and reload', async () => {
        const localWrite = vi.fn();
        vi.stubGlobal('window', {});
        vi.stubGlobal('localStorage', { getItem: () => null, setItem: localWrite });
        sql.rows.clear(); sql.invoke.mockReset();
        sql.invoke.mockImplementation(async (command, args) => {
            if (command === 'history_db_open') return { open: true, count: sql.rows.size };
            if (command === 'history_db_upsert') {
                for (const row of args.items) sql.rows.set(row.id, JSON.parse(JSON.stringify(row)));
                return args.items.length;
            }
            if (command === 'history_db_query_page') return { items: [...sql.rows.values()].map(row => row.payload), total: sql.rows.size, offset: 0, limit: 200, hasMore: false };
            throw new Error(`Unexpected SQL call: ${command}`);
        });
        const layers = [newRepairLayer([0, 0, .4, .8], '人物'), newRepairLayer([.5, 0, 1, 1], '物件')];
        layers.forEach(l => { l.output = { url: '', assetId: l.id }; });
        const project: RepairProject = { version: 1, id: 'repair', name: '分层', source: { url: '', assetId: 'source' }, width: 800, height: 600,
            layers, background: { url: '', assetId: 'background' }, backgroundVisible: false, instruction: '保留原色', extract: true, fill: true,
            imageModelId: 'gpt-image', chatModelId: 'vision', imageGroup: '', chatGroup: '', imageResolution: '4K', imageQuality: 'max' };
        for (const id of [...layers.map(l => l.id), 'background']) {
            const result: HistoryItem = { id, type: 'image', url: `blob:${id}`, _assetId: id, time: '12:00:00', timestamp: Date.now(),
                status: 'completed', progress: 100, prompt: `智能抠补 · ${id}`, modelName: 'gpt-image', studioTool: 'cutout-repair', cutoutRepairProject: project };
            await persistHistoryToStorage([result], { force: true });
            const [cold] = packHistoryForClosedPanelMemory([result]);
            expect(cold.url).toBe('');
            expect(cold.cutoutRepairProject).toEqual(project);
            expect(cold._assetId).toBe(id);
        }
        // A post-save review updates the same history entry, keeping the usable background.
        const savedBackground = sql.rows.get('background').payload as HistoryItem;
        await persistHistoryToStorage([{ ...savedBackground, cutoutRepairProject: {
            ...project, backgroundDirty: true, backgroundError: '请复查眼睛附近残留',
        } }], { force: true });
        resetHistorySqliteClientState();
        const restored = await historySqliteQueryPage({ storageMode: 'local' });
        expect(restored?.total).toBe(3);
        expect(restored?.items.every(h => h.cutoutRepairProject?.layers.length === 2 && h.cutoutRepairProject.backgroundVisible === false)).toBe(true);
        expect([...sql.rows.values()].every(row => row.isLocal === 1 && row.status === 'completed')).toBe(true);
        const background = restored?.items.find(h => h.id === 'background');
        expect(background?.cutoutRepairProject?.background).toEqual(project.background);
        expect(background?.cutoutRepairProject?.backgroundError).toBe('请复查眼睛附近残留');
        expect(background?.cutoutRepairProject?.backgroundDirty).toBe(true);
        expect(background?.cutoutRepairProject).toMatchObject({ imageResolution: '4K', imageQuality: 'max' });
        expect(localWrite).not.toHaveBeenCalled();
    });
});
