import { describe, expect, it, vi } from 'vitest';
import { applyPendingCacheDirectorySwitch, CACHE_BROWSER_STATE_FILE, CACHE_CONFIG_KEY, flushCacheDirectoryState, isCacheDirectoryContentKey, PENDING_CACHE_SWITCH_KEY, registerCacheDirectorySaver } from '../cacheDirectorySwitch';

function setup() {
    const data = new Map<string, string>();
    const storage = {
        get length() { return data.size; },
        key: (index: number) => [...data.keys()][index] ?? null,
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        removeItem: (key: string) => { data.delete(key); },
        clear: () => data.clear(),
    } satisfies Storage;
    const disk = new Map<string, string>();
    const files = {
        read: vi.fn(async (path: string) => disk.get(path) ?? null),
        write: vi.fn(async (path: string, body: string) => { disk.set(path, body); }),
    };
    const choose = (source: string, target: string) => storage.setItem(PENDING_CACHE_SWITCH_KEY, JSON.stringify({ source, target }));
    return { storage, disk, files, choose };
}

describe('cache directory isolation', () => {
    it('leaves A content in A, opens empty B, and restores each directory on repeat switches', async () => {
        const { storage, disk, files, choose } = setup();
        const chat = 'qiaodoumayi_studio_home_chat_threads';
        const draft = 'qiaodoumayi_generation_draft:studio-generation-workspace:session-1';
        storage.setItem(chat, 'old conversations');
        storage.setItem(draft, 'old draft');
        storage.setItem('qiaodoumayi_chat_sessions_index', 'old canvas chats');
        storage.setItem('qiaodoumayi_theme', 'dark');
        storage.setItem('qiaodoumayi_api_configs', '__QDMY_DISK_V1__');
        disk.set('A/localStorage/qiaodoumayi_api_configs.json', 'shared configuration');
        disk.set('A/Chat/chat.sqlite', 'old database');
        disk.set('A/images/original.png', 'old image');
        choose('A', 'B');
        await applyPendingCacheDirectorySwitch(storage, files);
        expect(storage.getItem(chat)).toBeNull();
        expect(storage.getItem(draft)).toBeNull();
        expect(storage.getItem('qiaodoumayi_chat_sessions_index')).toBeNull();
        expect(storage.getItem('qiaodoumayi_api_configs')).toBe('shared configuration');
        expect(storage.getItem('qiaodoumayi_theme')).toBe('dark');
        expect(JSON.parse(storage.getItem(CACHE_CONFIG_KEY)!).directoryPath).toBe('B');
        expect(files.write).toHaveBeenCalledExactlyOnceWith(`A/${CACHE_BROWSER_STATE_FILE}`, expect.any(String));
        expect([...disk.keys()].some(path => path.startsWith('B/'))).toBe(false);
        storage.setItem(chat, 'new conversations');
        choose('B', 'A');
        await applyPendingCacheDirectorySwitch(storage, files);
        expect(storage.getItem(chat)).toBe('old conversations');
        expect(storage.getItem(draft)).toBe('old draft');
        expect(disk.get('A/Chat/chat.sqlite')).toBe('old database');
        expect(disk.get('A/images/original.png')).toBe('old image');
        choose('A', 'B');
        await applyPendingCacheDirectorySwitch(storage, files);
        expect(storage.getItem(chat)).toBe('new conversations');
        expect(storage.getItem(draft)).toBeNull();
    });

    it('retains old data and configuration if saving or reading fails', async () => {
        const { storage, disk, files, choose } = setup();
        storage.setItem(CACHE_CONFIG_KEY, 'original configuration');
        storage.setItem('qiaodoumayi_history', '__QDMY_DISK_V1__');
        choose('A', 'B');
        files.write.mockRejectedValueOnce(new Error('disk full'));
        await expect(applyPendingCacheDirectorySwitch(storage, files)).rejects.toThrow('disk full');
        disk.set(`B/${CACHE_BROWSER_STATE_FILE}`, 'invalid JSON');
        await expect(applyPendingCacheDirectorySwitch(storage, files)).rejects.toThrow();
        expect(storage.getItem(CACHE_CONFIG_KEY)).toBe('original configuration');
        expect(storage.getItem('qiaodoumayi_history')).toBe('__QDMY_DISK_V1__');
    });

    it('switches past missing shared-setting files without losing available settings or directory content', async () => {
        const { storage, disk, files, choose } = setup();
        const stale = 'qiaodoumayi_platform_pricing_cache';
        const settings = 'qiaodoumayi_api_configs';
        const chat = 'qiaodoumayi_studio_home_chat';
        storage.setItem(CACHE_CONFIG_KEY, JSON.stringify({ enabled: true, directoryPath: 'A' }));
        storage.setItem(stale, '__QDMY_DISK_V1__');
        storage.setItem(settings, '__QDMY_DISK_V1__');
        storage.setItem(chat, 'A conversation');
        disk.set(`A/localStorage/${settings}.json`, 'shared configuration');
        disk.set(`B/${CACHE_BROWSER_STATE_FILE}`, JSON.stringify({ [chat]: 'B conversation' }));
        choose('A', 'B');

        await expect(applyPendingCacheDirectorySwitch(storage, files)).resolves.toBe(true);
        expect(JSON.parse(storage.getItem(CACHE_CONFIG_KEY)!).directoryPath).toBe('B');
        expect(storage.getItem(PENDING_CACHE_SWITCH_KEY)).toBeNull();
        expect(storage.getItem(stale)).toBeNull();
        expect(storage.getItem(settings)).toBe('shared configuration');
        expect(storage.getItem(chat)).toBe('B conversation');
        expect(disk.get(`A/localStorage/${settings}.json`)).toBe('shared configuration');
        expect(JSON.parse(disk.get(`A/${CACHE_BROWSER_STATE_FILE}`)!)[chat]).toBe('A conversation');
        await expect(applyPendingCacheDirectorySwitch(storage, files)).resolves.toBe(false);

        choose('B', 'A');
        await applyPendingCacheDirectorySwitch(storage, files);
        expect(storage.getItem(chat)).toBe('A conversation');
        expect(storage.getItem(settings)).toBe('shared configuration');
    });

    it('keeps the original directory when a shared-setting file exists but cannot be read', async () => {
        const { storage, files, choose } = setup();
        const key = 'qiaodoumayi_api_configs';
        storage.setItem(CACHE_CONFIG_KEY, 'A config');
        storage.setItem(key, '__QDMY_DISK_V1__');
        storage.setItem('qiaodoumayi_studio_home_chat', 'A conversation');
        const read = files.read.getMockImplementation()!;
        files.read.mockImplementation(async path => {
            if (path === `A/localStorage/${key}.json`) throw new Error('access denied');
            return read(path);
        });
        choose('A', 'B');

        await expect(applyPendingCacheDirectorySwitch(storage, files)).rejects.toThrow('access denied');
        expect(storage.getItem(CACHE_CONFIG_KEY)).toBe('A config');
        expect(storage.getItem(key)).toBe('__QDMY_DISK_V1__');
        expect(storage.getItem('qiaodoumayi_studio_home_chat')).toBe('A conversation');
    });

    it('rolls back a failed browser-storage commit without changing the selected directory', async () => {
        const { storage, disk, files, choose } = setup();
        const key = 'qiaodoumayi_studio_home_chat';
        storage.setItem(key, 'A');
        storage.setItem(CACHE_CONFIG_KEY, 'A config');
        storage.setItem('qiaodoumayi_platform_pricing_cache', '__QDMY_DISK_V1__');
        disk.set(`B/${CACHE_BROWSER_STATE_FILE}`, JSON.stringify({ [key]: 'B' }));
        choose('A', 'B');
        const set = storage.setItem;
        storage.setItem = (key, value) => { if (value === 'B') throw new Error('quota'); set(key, value); };
        await expect(applyPendingCacheDirectorySwitch(storage, files)).rejects.toThrow('quota');
        expect(storage.getItem(key)).toBe('A');
        expect(storage.getItem(CACHE_CONFIG_KEY)).toBe('A config');
        expect(storage.getItem('qiaodoumayi_platform_pricing_cache')).toBe('__QDMY_DISK_V1__');
    });

    it('awaits pending content saves and stops on a save failure', async () => {
        let complete!: () => void;
        const pending = new Promise<void>(resolve => { complete = resolve; });
        const unregister = registerCacheDirectorySaver(() => pending);
        const done = vi.fn();
        const flush = flushCacheDirectoryState().then(done);
        await Promise.resolve();
        expect(done).not.toHaveBeenCalled();
        complete(); await flush; unregister();
        const remove = registerCacheDirectorySaver(async () => { throw new Error('save failed'); });
        await expect(flushCacheDirectoryState()).rejects.toThrow('save failed');
        remove();
    });

    it('separates workspace records while keeping account settings and interface preferences shared', () => {
        for (const key of ['qiaodoumayi_chat_sessions', 'qiaodoumayi_script_projects', 'qiaodoumayi_studio_home_local_skill_roots', 'qiaodoumayi_canvas_state_compact', 'qiaodoumayi_project_memory_v1']) {
            expect(isCacheDirectoryContentKey(key), key).toBe(true);
        }
        for (const key of [CACHE_CONFIG_KEY, PENDING_CACHE_SWITCH_KEY, 'qiaodoumayi_api_configs', 'qiaodoumayi_ui_language', 'qiaodoumayi_studio_home_chat_model']) {
            expect(isCacheDirectoryContentKey(key), key).toBe(false);
        }
    });
});
