import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openPatternDraftStore, PatternDraftStore } from './patternDraftStore';
import { generators } from './engine';
import { renderPattern, restorePattern, serializePattern } from './patternRuntime';

const io = vi.hoisted(() => ({ invoke: vi.fn(), ensure: vi.fn(), native: true, changing: false, unavailable: null as string | null, root: 'D:/pattern-cache' }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: io.invoke }));
vi.mock('../../utils/productionStateSqlite', () => ({ ensureProductionStateSqlite: io.ensure }));
vi.mock('../../utils/tauriProxy', () => ({ isTauriEnvironment: () => io.native }));
vi.mock('../../utils/cacheStorageGuard', () => ({ isStorageTransactionActive: () => io.changing, getUnavailableCacheLocation: () => io.unavailable }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: { getDirectoryPathTauri: () => io.root } }));

let legacy: Map<string, string>;
beforeEach(() => {
    legacy = new Map();
    vi.stubGlobal('localStorage', { getItem: (key: string) => legacy.get(key) ?? null, setItem: vi.fn(() => { throw new Error('new localStorage writes are forbidden'); }), removeItem: (key: string) => legacy.delete(key) });
    io.native = true; io.changing = false; io.unavailable = null; io.root = 'D:/pattern-cache'; io.invoke.mockReset(); io.ensure.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('pattern draft persistence', () => {
    it('restores every tool independently through the SQLite command channel without localStorage writes', async () => {
        let sql: any = null;
        io.invoke.mockImplementation(async (command: string, args: any) => {
            expect(args.domain).toBe('pattern_tools');
            if (command === 'production_state_db_get') return structuredClone(sql);
            if (command === 'production_state_db_set') { sql = structuredClone(args.payload); return; }
            throw new Error(command);
        });
        const first = await openPatternDraftStore();
        const expected = new Map<string, string>();
        for (const generator of generators) {
            const state = restorePattern(generator);
            state.__transparent = true; state.__exportScale = 2; state.__panel = false;
            state.__view = { x: 81, y: -20, zoom: 1.25 }; state.__groups = { 色彩: false };
            expected.set(generator.meta.id, renderPattern(generator, state).toSvg());
            await first.save(generator.meta.id, serializePattern(state));
        }
        const reopened = await openPatternDraftStore();
        for (const generator of generators) {
            const restored = restorePattern(generator, reopened.get(generator.meta.id));
            expect(restored.__view).toEqual({ x: 81, y: -20, zoom: 1.25 });
            expect(restored.__exportScale).toBe(2); expect(restored.__panel).toBe(false);
            expect(renderPattern(generator, restored).toSvg()).toBe(expected.get(generator.meta.id));
        }
        expect(Object.keys(sql.tools)).toHaveLength(generators.length);
        expect(localStorage.setItem).not.toHaveBeenCalled();
    });

    it('coalesces rapid changes and waits for the newest edit to commit', async () => {
        const committed: any[] = []; let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        const store = await new PatternDraftStore({ read: async () => null, write: async snapshot => { if (!committed.length) await gate; committed.push(snapshot); } }).load();
        const first = store.save('concentric-circle', '{"count":21}');
        const second = store.save('concentric-circle', '{"count":22}');
        const third = store.save('concentric-circle', '{"count":23}');
        const fourth = store.save('hud-lines', '{"layers":[]}');
        release(); await Promise.all([first, second, third, fourth]);
        expect(committed).toHaveLength(2);
        expect(committed[1].tools['concentric-circle'].state).toBe('{"count":23}');
        expect(committed[1].tools['hud-lines'].state).toBe('{"layers":[]}');
    });

    it('retains legacy drafts until migration commits, and gives SQL precedence', async () => {
        const key = 'qiaodoumayi_pattern_studio_v1_concentric-circle';
        legacy.set(key, '{"count":29}');
        const write = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined);
        const failing = new PatternDraftStore({ read: async () => null, write });
        await expect(failing.load()).rejects.toThrow('disk full');
        expect(legacy.get(key)).toBe('{"count":29}');
        await failing.flush();
        const sql: any = write.mock.calls.at(-1)![0];
        sql.tools['concentric-circle'].state = '{"count":31}';
        const migrated = await new PatternDraftStore({ read: async () => sql, write }).load();
        expect(migrated.get('concentric-circle')).toBe('{"count":31}');
        expect(legacy.has(key)).toBe(false);
    });

    it('does not turn unreadable SQL into empty defaults or overwrite it', async () => {
        io.invoke.mockRejectedValue(new Error('database damaged'));
        await expect(openPatternDraftStore()).rejects.toThrow('database damaged');
        expect(io.invoke.mock.calls.every(([command]) => command === 'production_state_db_get')).toBe(true);
        const write = vi.fn();
        const invalid = new PatternDraftStore({ read: async () => ({ version: 99 }) as any, write });
        await expect(invalid.load()).rejects.toThrow('格式');
        await expect(invalid.save('contour', '{}')).rejects.toThrow('尚未读取');
        expect(write).not.toHaveBeenCalled();
    });

    it('reports failed writes and retries the latest snapshot without a stale reset overwriting it', async () => {
        const write = vi.fn().mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(undefined);
        const store = await new PatternDraftStore({ read: async () => null, write }).load();
        await expect(store.save('hud-lines', '{"layers":[1]}')).rejects.toThrow('disk full');
        await store.save('hud-lines', '{"layers":[]}');
        expect(write.mock.calls.at(-1)![0].tools['hud-lines'].state).toBe('{"layers":[]}');
    });

    it('blocks writes during cache moves and prevents old sessions writing into a new cache', async () => {
        io.invoke.mockResolvedValue(null);
        const store = await openPatternDraftStore();
        io.changing = true;
        await expect(store.save('contour', '{}')).rejects.toThrow('缓存目录');
        io.changing = false; io.root = 'E:/other-cache';
        await expect(store.flush()).rejects.toThrow('已变化');
        expect(io.invoke.mock.calls.every(([command]) => command === 'production_state_db_get')).toBe(true);
    });

    it('supports transactional browser-preview persistence without pretending the browser has SQLite', async () => {
        io.native = false; vi.stubGlobal('indexedDB', new IDBFactory());
        const store = await openPatternDraftStore();
        await store.save('halftone-dots', '{"spacing":42}');
        expect((await openPatternDraftStore()).get('halftone-dots')).toBe('{"spacing":42}');
        expect(io.invoke).not.toHaveBeenCalled();
        expect(localStorage.setItem).not.toHaveBeenCalled();
    });
});
