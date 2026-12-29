import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const records = vi.hoisted(() => new Map<string, unknown>());
const createWorkspace = vi.hoisted(() => vi.fn());
vi.mock('../../utils/harnessWorkspace', () => ({ createHarnessWorkspaceDirectory: createWorkspace }));
vi.mock('../../utils/localSkillSessionDb', () => ({
    readLocalSkillRecord: vi.fn(async (key: string) => records.get(key)),
    writeLocalSkillRecord: vi.fn(async (key: string, value: unknown) => { if (value === undefined) records.delete(key); else records.set(key, value); }),
}));
vi.mock('../../utils/localSkillWorkspaceRecord', () => ({ persistLocalSkillWorkspaceMarker: vi.fn(async () => {}), schedulePersistLocalSkillWorkspaceSessions: vi.fn() }));
vi.mock('../../services/localSkillAgent.service', () => ({ runLocalSkillAgentLoop: vi.fn() }));
vi.mock('../../config', () => ({ apiConfigManager: {} }));
vi.mock('../../utils/promptEnhance', () => ({ resolveEnhanceChatModelId: () => 'test-model' }));
vi.mock('./studioHomeChat', () => ({ listStudioHomeChatModels: () => [], getStudioHomeChat: () => ({ effort: 'medium' }), resolveStudioHomeApiKey: () => '' }));

const values = new Map<string, string>();
const cacheKey = 'qiaodoumayi_studio_home_local_skill';
const sharedRoot = 'D:/shared';
const canvas = {
    rootPath: sharedRoot, threadId: 'canvas-thread', modelId: 'test-model', permission: 'full', sending: false,
    binding: { surfaceKind: 'canvas', workspaceId: 'canvas-workspace', sessionId: 'canvas-thread', cwd: 'd:/shared' },
    messages: [{ id: 'canvas-message', role: 'user', content: '画布私有历史', timestamp: 1 }],
};

beforeEach(() => {
    vi.resetModules(); values.clear(); records.clear(); vi.clearAllMocks();
    createWorkspace.mockReset().mockResolvedValue('D:/automatic-workspace');
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

it('backfills saved Harness conversations without changing selection or restoring forgotten facts', async () => {
    const bucket = { rootPath: 'D:/memory-fixture', threadId: 'memory-thread', messages: [{ id: 'fact', role: 'user', content: '以后角色海报默认用蓝色背景', timestamp: 1 }], modelId: 'test-model' };
    const legacy = { rootPath: 'D:/legacy-memory', messages: [{ id: 'legacy-fact', role: 'user', content: '以后所有文案默认使用中文', timestamp: 1 }], modelId: 'test-model' };
    values.set(cacheKey, JSON.stringify({ activeRoot: bucket.rootPath, activeThread: bucket.threadId, byRoot: { [bucket.threadId]: bucket, 'd:/legacy-memory': legacy } }));
    const runtime = await import('./studioHomeLocalSkill');
    const memory = await import('../../stores/projectMemoryStore');
    const before = runtime.getStudioHomeLocalSkill();
    expect(await runtime.learnStudioHomeHarnessMemory()).toBe(2);
    expect(await runtime.learnStudioHomeHarnessMemory()).toBe(0);
    expect(runtime.getStudioHomeLocalSkill()).toBe(before);
    const item = memory.getProjectMemoryState().items.find(item => item.content === bucket.messages[0].content)!;
    expect(item.evidence[0]).toMatchObject({ type: 'harness_chat', sessionId: bucket.threadId });
    memory.removeProjectMemoryItem(item.id);
    expect(await runtime.learnStudioHomeHarnessMemory()).toBe(0);
    expect(memory.retrieveProjectMemories({ query: '角色海报' }).some(row => row.id === item.id)).toBe(false);
    vi.resetModules();
    const reloaded = await import('../../stores/projectMemoryStore');
    expect(reloaded.getProjectMemoryState().items.find(row => row.id === item.id)?.status).toBe('deleted');
    expect(reloaded.getProjectMemoryState().items.find(row => row.content === legacy.messages[0].content)?.evidence[0].type).toBe('harness_chat');
});

it('keeps workspace conversation order and activity times when opening saved threads', async () => {
    const rootPath = 'D:/order-fixture';
    const older = { rootPath, threadId: 'order-older', messages: [{ id: 'old', role: 'user', content: '旧对话', timestamp: 10 }] };
    const newer = { rootPath, threadId: 'order-newer', messages: [{ id: 'new', role: 'user', content: '新对话', timestamp: 20 }] };
    values.set(cacheKey, JSON.stringify({ activeRoot: rootPath, activeThread: newer.threadId, byRoot: { [older.threadId]: older, [newer.threadId]: newer } }));
    values.set('qiaodoumayi_studio_home_threads', JSON.stringify([
        { id: newer.threadId, kind: 'local-skill', rootPath, title: '新对话', updatedAt: 20 },
        { id: older.threadId, kind: 'local-skill', rootPath, title: '旧对话', updatedAt: 10 },
    ]));
    const runtime = await import('./studioHomeLocalSkill');
    const threads = await import('./studioHomeThreads');
    const before = threads.getStudioHomeThreads().map(({ id, updatedAt }) => ({ id, updatedAt }));
    await runtime.bindStudioHomeLocalSkillRoot(rootPath, older.threadId);
    await runtime.bindStudioHomeLocalSkillRoot(rootPath, newer.threadId);
    expect(threads.getStudioHomeThreads().map(({ id, updatedAt }) => ({ id, updatedAt }))).toEqual(before);
});

it('prepares one automatic workspace for concurrent sends, registers it, and reuses the selected workspace', async () => {
    const runtime = await import('./studioHomeLocalSkill');
    const [first, second] = await Promise.all([runtime.prepareStudioHomeLocalSkillWorkspace(), runtime.prepareStudioHomeLocalSkillWorkspace()]);
    expect(first).toBe(second);
    expect(runtime.getStudioHomeLocalSkill()).toMatchObject({ rootPath: 'D:/automatic-workspace', threadId: first });
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toContain('D:/automatic-workspace');
    expect(await runtime.prepareStudioHomeLocalSkillWorkspace()).toBe(first);
    expect(createWorkspace).toHaveBeenCalledOnce();
});

it('leaves the original selection on creation failure and never redirects a new directory over a later user selection', async () => {
    const runtime = await import('./studioHomeLocalSkill');
    const original = runtime.getStudioHomeLocalSkill();
    createWorkspace.mockRejectedValueOnce(new Error('disk full'));
    await expect(runtime.prepareStudioHomeLocalSkillWorkspace()).rejects.toThrow('disk full');
    expect(runtime.getStudioHomeLocalSkill()).toBe(original);
    let finish!: (path: string) => void;
    createWorkspace.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
    const pending = runtime.prepareStudioHomeLocalSkillWorkspace();
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    runtime.createStudioHomeLocalSkillThread('D:/user-selected');
    finish('D:/automatic-workspace');
    await expect(pending).rejects.toThrow('工作区已切换');
    expect(runtime.getStudioHomeLocalSkill().rootPath.startsWith('D:/user-selected/')).toBe(true);
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).not.toContain('D:/automatic-workspace');
});

it('starts teaching with no old workspace or messages and keeps same-path conversations separate', async () => {
    const old = { rootPath: sharedRoot, threadId: 'old-home', modelId: 'test-model', messages: [{ id: 'old-msg', role: 'user', content: '原始私有内容', timestamp: 10 }] };
    values.set(cacheKey, JSON.stringify({ activeRoot: sharedRoot, activeThread: old.threadId, byRoot: { [old.threadId]: old } }));
    values.set('qiaodoumayi_studio_home_threads', JSON.stringify([{ id: old.threadId, kind: 'local-skill', title: '旧会话', rootPath: sharedRoot, updatedAt: 10 }]));
    values.set('qiaodoumayi_studio_home_workspaces_isolated_v1', '1');
    values.set('qiaodoumayi_studio_home_local_skill_workspaces', JSON.stringify([sharedRoot]));
    values.set('qiaodoumayi_teaching_mode', '1');
    const runtime = await import('./studioHomeLocalSkill');
    expect(runtime.getStudioHomeLocalSkill().rootPath).toBe('');
    expect(runtime.getStudioHomeLocalSkill().messages).toEqual([]);
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toEqual([]);
    runtime.createStudioHomeLocalSkillThread(sharedRoot);
    const lessonId = runtime.getStudioHomeLocalSkill().threadId;
    expect(lessonId).not.toBe(old.threadId);
    expect(JSON.parse(values.get(cacheKey)!).byRoot[old.threadId]).toEqual(old);
    expect(JSON.parse(values.get(cacheKey)!).byRoot[lessonId].teaching).toBe(true);
    values.set('qiaodoumayi_teaching_mode', '0'); vi.resetModules();
    const threads = await import('./studioHomeThreads');
    expect(threads.getStudioHomeThreads().some(thread => thread.id === old.threadId)).toBe(true);
});

it('removes only a deleted image reference from its owning conversation after switching threads', async () => {
    const home = { rootPath: 'D:/home', threadId: 'delete-home', modelId: 'test-model', messages: [
        { id: 'reply', role: 'assistant', content: '已提交', timestamp: 2, imageGenerations: [
            { requestId: 'batch', historyIds: ['failed-image', 'good-image'] },
            { requestId: 'retry', historyIds: ['retried-image'] },
        ] },
    ] };
    values.set(cacheKey, JSON.stringify({ activeRoot: home.rootPath, activeThread: home.threadId, byRoot: { [home.threadId]: home } }));
    const runtime = await import('./studioHomeLocalSkill');
    const harness = await import('./studioHarnessImages');
    const remove = vi.spyOn(harness, 'deleteHarnessImage').mockImplementation(async () => { runtime.createStudioHomeLocalSkillThread('D:/other'); });
    await runtime.deleteStudioHomeHarnessImage(home.threadId, 'failed-image');
    expect((records.get('thread:delete-home') as typeof home).messages[0].imageGenerations).toEqual([
        { requestId: 'batch', historyIds: ['good-image'] }, { requestId: 'retry', historyIds: ['retried-image'] },
    ]);
    expect(runtime.getStudioHomeLocalSkill().messages).toEqual([]);
    await runtime.deleteStudioHomeHarnessImage(home.threadId, 'good-image');
    expect((records.get('thread:delete-home') as typeof home).messages[0].imageGenerations).toEqual([{ requestId: 'retry', historyIds: ['retried-image'] }]);
    await expect(runtime.deleteStudioHomeHarnessImage(home.threadId, 'foreign-image')).rejects.toThrow('移除');
    expect(remove).toHaveBeenCalledTimes(2);
    remove.mockRestore();
});

it('checkpoints a manual image retry into its original reply even after switching conversations', async () => {
    const reference = { requestId: 'original', historyIds: ['original-image'] };
    const files = [{ name: '参考猫咪', url: 'https://example.test/cat.png', isImage: true }];
    const home = { rootPath: 'D:/home', threadId: 'retry-home', messages: [
        { id: 'question', role: 'user', content: '生成头像', timestamp: 1, files },
        { id: 'first-reply', role: 'assistant', content: '已生成首版', timestamp: 2 },
        { id: 'follow-up', role: 'user', content: '换一下', timestamp: 3 },
        { id: 'reply', role: 'assistant', content: '已提交', timestamp: 2, imageGenerations: [reference] },
        { id: 'later-upload', role: 'user', content: '新任务', timestamp: 5, files: [{ name: 'other', url: 'https://example.test/other.png', isImage: true }] },
    ], modelId: 'test-model' };
    values.set(cacheKey, JSON.stringify({ activeRoot: home.rootPath, activeThread: home.threadId, byRoot: { [home.threadId]: home } }));
    const runtime = await import('./studioHomeLocalSkill');
    const harness = await import('./studioHarnessImages');
    const next = { requestId: 'retried', historyIds: ['retried-image'] };
    const retry = vi.spyOn(harness, 'retryHarnessImage').mockImplementation(async context => {
        expect(context.files).toEqual(files);
        expect(context.messageId).toBe('reply');
        runtime.createStudioHomeLocalSkillThread('D:/other');
        await context.onCreated(next);
        return next;
    });
    await runtime.retryStudioHomeHarnessImage(home.threadId, 'reply', 'original-image', { auto: false, mediaType: 'image', modelId: 'test-image' });
    expect((records.get('thread:retry-home') as typeof home).messages[3].imageGenerations).toEqual([reference, next]);
    expect(runtime.getStudioHomeLocalSkill().rootPath.startsWith('D:/other/')).toBe(true);
    expect(runtime.getStudioHomeLocalSkill().messages).toEqual([]);
    await expect(runtime.retryStudioHomeHarnessImage(home.threadId, 'reply', 'foreign-image', { auto: false, mediaType: 'image' })).rejects.toThrow('移除');
    expect(retry).toHaveBeenCalledOnce();
    retry.mockRestore();
});

it('does not restore a stale active directory without an owned home conversation or registration', async () => {
    const raw = JSON.stringify({ activeRoot: sharedRoot, byRoot: {} });
    values.set(cacheKey, raw);
    values.set('qiaodoumayi_local_skill_workspaces', JSON.stringify([sharedRoot]));
    values.set('qiaodoumayi_studio_home_local_skill_workspaces', JSON.stringify([sharedRoot]));
    values.set('qiaodoumayi_studio_home_local_skill_last_root', sharedRoot);
    const runtime = await import('./studioHomeLocalSkill');
    expect(runtime.getStudioHomeLocalSkill()).toMatchObject({ rootPath: '', messages: [] });
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toEqual([]);
    expect(values.get(cacheKey)).toBe(raw);
});

it('preserves home conversations on an unregistered shared directory without re-registering it on file preview', async () => {
    const legacy = { rootPath: sharedRoot, threadId: 'legacy-home', messages: [{ id: 'home-message', role: 'user', content: '首页历史', timestamp: 1 }], modelId: 'test-model' };
    const raw = JSON.stringify({ activeRoot: sharedRoot, activeThread: legacy.threadId, byRoot: { [legacy.threadId]: legacy } });
    values.set(cacheKey, raw);
    values.set('qiaodoumayi_local_skill_workspaces', JSON.stringify([sharedRoot]));
    values.set('qiaodoumayi_studio_home_local_skill_workspaces', JSON.stringify([sharedRoot]));
    const runtime = await import('./studioHomeLocalSkill');
    const threads = await import('./studioHomeThreads');
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toEqual([]);
    expect(threads.getStudioHomeThreads().map(thread => thread.id)).toEqual([legacy.threadId]);
    await runtime.bindStudioHomeLocalSkillRoot(sharedRoot, legacy.threadId, false);
    await runtime.previewStudioHomeLocalSkillPath(sharedRoot, 'index.html');
    expect(runtime.getStudioHomeLocalSkill()).toMatchObject({ rootPath: sharedRoot, messages: legacy.messages, codePreview: { relPath: 'index.html' } });
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toEqual([]);
    expect(values.get(cacheKey)).toBe(raw);
});

it('does not adopt an active canvas cache into homepage workspace selection or its conversation index', async () => {
    const raw = JSON.stringify({ activeRoot: sharedRoot, activeThread: canvas.threadId, byRoot: { [canvas.threadId]: canvas } });
    values.set(cacheKey, raw);
    values.set('qiaodoumayi_local_skill_workspaces', JSON.stringify([sharedRoot]));
    const runtime = await import('./studioHomeLocalSkill');
    const threads = await import('./studioHomeThreads');
    expect(runtime.getStudioHomeLocalSkill()).toMatchObject({ rootPath: '', messages: [] });
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toEqual([]);
    expect(threads.getStudioHomeThreads()).toEqual([]);
    expect(await runtime.bindStudioHomeLocalSkillRoot(sharedRoot, canvas.threadId)).toBeNull();
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toEqual([]);
    expect(values.get(cacheKey)).toBe(raw);
    expect(values.get('qiaodoumayi_local_skill_workspaces')).toBe(JSON.stringify([sharedRoot]));
    await expect(runtime.removeStudioHomeLocalSkillThread(sharedRoot, canvas.threadId)).rejects.toThrow('属于画布');
    expect(values.get(cacheKey)).toBe(raw);
});

it('rejects a canvas checkpoint even on the same physical path and leaves both surface records intact', async () => {
    records.set('thread:canvas-thread', canvas);
    const runtime = await import('./studioHomeLocalSkill');
    const current = runtime.getStudioHomeLocalSkill();
    expect(await runtime.bindStudioHomeLocalSkillRoot(sharedRoot, canvas.threadId)).toBeNull();
    expect(runtime.getStudioHomeLocalSkill()).toBe(current);
    expect(runtime.listStudioHomeLocalSkillWorkspaces()).toEqual([]);
    expect(records.get('thread:canvas-thread')).toBe(canvas);
    expect(await runtime.getStudioHomeLocalSkillCreatedFiles(sharedRoot, canvas.threadId)).toEqual([]);
    await expect(runtime.removeStudioHomeLocalSkillThread(sharedRoot, canvas.threadId)).rejects.toThrow('属于画布');
    expect(records.get('thread:canvas-thread')).toBe(canvas);
    expect(values.has(cacheKey)).toBe(false);
});

it('loads legacy homepage-only caches but refuses a home binding for a different workspace', async () => {
    const foreign = { ...canvas, threadId: 'mismatched-home', binding: { ...canvas.binding, surfaceKind: 'studio-home', sessionId: 'mismatched-home', cwd: 'd:/other' } };
    const legacy = { rootPath: 'D:/home', threadId: 'legacy-home', messages: [{ id: 'home-message', role: 'user', content: '首页历史', timestamp: 1 }], modelId: 'test-model' };
    const raw = JSON.stringify({ activeRoot: legacy.rootPath, activeThread: legacy.threadId, byRoot: { [legacy.threadId]: legacy, [foreign.threadId]: foreign } });
    values.set(cacheKey, raw);
    const runtime = await import('./studioHomeLocalSkill');
    const threads = await import('./studioHomeThreads');
    expect(runtime.getStudioHomeLocalSkill()).toMatchObject({ rootPath: legacy.rootPath, threadId: legacy.threadId, messages: legacy.messages });
    expect(threads.getStudioHomeThreads().map(thread => thread.id)).toEqual([legacy.threadId]);
    const current = runtime.getStudioHomeLocalSkill();
    expect(await runtime.bindStudioHomeLocalSkillRoot(sharedRoot, foreign.threadId)).toBeNull();
    expect(runtime.getStudioHomeLocalSkill()).toBe(current);
    await expect(runtime.removeStudioHomeLocalSkillThread(sharedRoot, foreign.threadId)).rejects.toThrow('归属不一致');
    expect(await runtime.getStudioHomeLocalSkillCreatedFiles(sharedRoot, foreign.threadId)).toEqual([]);
    expect(values.get(cacheKey)).toBe(raw);
});
