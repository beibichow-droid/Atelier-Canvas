import { beforeEach, expect, it, vi } from 'vitest';
import type { BotTask } from './studioBots';

const db = vi.hoisted(() => ({ records: new Map<string, unknown>(), fail: false }));
vi.mock('../../utils/localSkillSessionDb', () => ({
    readLocalSkillRecord: async (key: string) => db.records.get(key),
    writeLocalSkillRecord: async (key: string, value: unknown) => { if (db.fail) throw new Error('disk full'); db.records.set(key, structuredClone(value)); },
}));
beforeEach(() => { vi.resetModules(); db.records.clear(); db.fail = false; });
async function setup() { const store = await import('./studioBots'); await store.loadStudioBots(); return store; }
it('keeps Bot workspace registrations separate and retains old roots and ratio choices after reload', async () => {
    let s = await setup();
    s.configureStudioBot('image', { rootPath: 'D:/images', imageRatio: '9:16' });
    const room = await s.createBotConversation(['chief', 'image'], 'chief');
    s.configureBotConversation(room, { rootPath: 'D:/group', imageRatio: '16:9' });
    s.putBotTask({ ...task('old-task', 'direct:image', 1), rootPath: 'D:/previous' });
    s.registerStudioBotWorkspace('D:/new');
    s.registerStudioBotWorkspace('d:\\new\\');
    await s.persistStudioBots();
    expect(s.studioBotWorkspaceRoots()).toEqual(['d:\\new\\', 'D:/images', 'D:/group', 'D:/previous']);
    vi.resetModules(); s = await import('./studioBots'); await s.loadStudioBots();
    expect(s.studioBotWorkspaceRoots()).toEqual(['d:\\new\\', 'D:/images', 'D:/group', 'D:/previous']);
    expect(s.getStudioBots().profiles.find(bot => bot.id === 'image')?.imageRatio).toBe('9:16');
    expect(s.getStudioBots().conversations.find(chat => chat.id === room)?.imageRatio).toBe('16:9');
});
it('remembers when an existing Harness workspace is explicitly reused by a Bot', async () => {
    const roots = await import('../../utils/localSkillRoots');
    const known = vi.spyOn(roots, 'loadKnownLocalSkillWorkspaces').mockReturnValue(['C:/harness-existing']);
    try {
        let s = await setup();
        s.registerStudioBotWorkspace('C:/bot-private');
        s.registerStudioBotWorkspace('c:\\harness-existing');
        s.configureStudioBot('image', { rootPath: 'c:\\harness-existing' });
        await s.persistStudioBots();
        expect(s.getStudioBots().sharedWorkspaces).toEqual(['c:\\harness-existing']);
        vi.resetModules(); s = await import('./studioBots'); await s.loadStudioBots();
        expect(s.getStudioBots().sharedWorkspaces).toEqual(['c:\\harness-existing']);
    } finally { known.mockRestore(); }
});
function task(id: string, conversationId: string, createdAt: number, prompt = '第一条需求'): BotTask {
    return { id, conversationId, botId: 'chief', createdAt, prompt, rootPath: 'C:/test', outputDir: '', files: [], runs: [], status: 'completed' };
}
it('always opens the single Bot conversation even when it already has drafts and history', async () => {
    let s = await setup(); const id = s.directBotChatId('chief');
    s.updateStudioBots({ drafts: { [id]: '保留的草稿' } }); s.putBotTask(task('one', id, 1));
    expect(await s.createBotConversation(['chief'], 'chief')).toBe(id);
    expect(await s.openBotConversation('chief')).toBe(id);
    await s.persistStudioBots(); vi.resetModules(); s = await setup();
    expect(s.recentBotConversations('chief')).toHaveLength(1);
    expect(s.getStudioBots().drafts[id]).toBe('保留的草稿');
    expect(s.getStudioBots().tasks).toHaveLength(1);
});
it('merges legacy direct chats, retains every draft and attachment, and creates a recovery backup', async () => {
    let s = await setup(); const old = structuredClone(s.getStudioBots()), direct = s.directBotChatId('chief');
    old.conversations.push({ id: 'old-private', kind: 'direct', title: '原设计草稿', memberIds: ['chief'], adminId: 'chief', createdAt: 10, archived: true });
    old.conversations.push({ id: 'group', kind: 'group', title: '设计群', memberIds: ['chief', 'ui'], adminId: 'chief', createdAt: 20 });
    old.selectedChatId = 'old-private'; old.drafts = { [direct]: '保留 A', 'old-private': '保留 B', group: '群草稿' };
    old.draftFiles = { 'old-private': [{ name: 'ref.png', _assetId: 'original' }] };
    old.tasks = [task('two', 'old-private', 20), task('one', direct, 1), task('group-task', 'group', 30)];
    db.records.set('studio-bots:v1', old); vi.resetModules(); s = await setup();
    expect(s.getStudioBots().selectedChatId).toBe(direct);
    expect(s.recentBotConversations('chief')).toHaveLength(1);
    expect(s.getStudioBots().drafts[direct]).toBe('保留 A\n\n保留 B');
    expect(s.getStudioBots().draftFiles[direct]?.[0]._assetId).toBe('original');
    expect(s.getStudioBots().tasks.map(task => [task.id, task.conversationId])).toEqual([['one', direct], ['two', direct], ['group-task', 'group']]);
    expect(db.records.get('studio-bots:before-single-chat:v1')).toEqual(old);
    await s.persistStudioBots(); vi.resetModules(); s = await setup();
    expect(s.getStudioBots().drafts[direct]).toBe('保留 A\n\n保留 B');
    expect(db.records.get('studio-bots:before-single-chat:v1')).toEqual(old);
});
it('leaves the original record intact when migration cannot be saved', async () => {
    let s = await setup(); const old = structuredClone(s.getStudioBots());
    old.conversations.push({ ...old.conversations[0], id: 'old-chat' });
    db.records.set('studio-bots:v1', old); db.fail = true; vi.resetModules(); s = await setup();
    expect(s.getStudioBots().ready).toBe(false);
    expect(s.getStudioBots().error).toContain('disk full');
    expect(db.records.get('studio-bots:v1')).toEqual(old);
});
it('only snapshots explicitly referenced conversations, excludes self and keeps snapshots immutable', async () => {
    const s = await setup(), chief = s.directBotChatId('chief'), image = s.directBotChatId('image'), ui = s.directBotChatId('ui');
    s.putBotTask(task('image', image, 1, '图像对话内容'));
    s.putBotTask(task('private', ui, 2, '未引用的私聊'));
    const refs = s.snapshotBotReferences([image, image, chief], chief);
    expect(refs).toHaveLength(1); expect(refs[0].excerpt).toContain('图像对话内容');
    expect(JSON.stringify(refs)).not.toContain('未引用的私聊');
    s.patchBotTask('image', { prompt: '后来修改的内容' });
    expect(refs[0].excerpt).not.toContain('后来修改');
    expect(() => s.snapshotBotReferences(['missing'], chief)).toThrow('不存在');
});
it('persists and isolates reference drafts between Bots and groups', async () => {
    let s = await setup(); const room = await s.createBotConversation(['chief', 'image'], 'chief', '设计群');
    const chief = s.directBotChatId('chief'), image = s.directBotChatId('image');
    s.updateStudioBots({ draftReferences: { [chief]: [image], [room]: [chief] } }); await s.persistStudioBots();
    vi.resetModules(); s = await setup();
    expect(s.getStudioBots().draftReferences).toEqual({ [chief]: [image], [room]: [chief] });
});
it('retains the upload token until the shared attachment pipeline replaces it with a durable asset', async () => {
    const s = await setup();
    const pending = s.botAttachmentSnapshot({ name: 'reference.png', type: 'image/png', isImage: true, preview: 'blob:pending', _pendingToken: 'upload-one', _pendingEncode: true, _ephemeralPreview: true } as import('../../components/panels/chatAttachmentFiles').ChatPanelAttachmentFile);
    s.updateStudioBots({ draftFiles: { 'direct:chief': [pending] } });
    const files = s.getStudioBots().draftFiles['direct:chief']!;
    expect(files.findIndex(file => file._pendingToken === 'upload-one')).toBe(0);
    files[0] = s.botAttachmentSnapshot({ name: 'reference.png', isImage: true, _assetId: 'saved-image', preview: 'asset://preview/reference.png' } as import('../../components/panels/chatAttachmentFiles').ChatPanelAttachmentFile);
    s.updateStudioBots({ draftFiles: { 'direct:chief': files } });
    await s.persistStudioBots(); vi.resetModules(); const restored = await setup();
    expect(restored.getStudioBots().draftFiles['direct:chief']![0]).toMatchObject({ _assetId: 'saved-image', preview: 'asset://preview/reference.png' });
    expect(restored.getStudioBots().draftFiles['direct:chief']![0]._pendingToken).toBeUndefined();
});

it('persists sidebar flags and the main Bot, and opening a hidden conversation restores it as read', async () => {
    let s = await setup();
    s.configureBotSidebar('direct:ui', { pinned: true, unread: true, hidden: true });
    s.setPrimaryStudioBot('image');
    await s.persistStudioBots(); vi.resetModules(); s = await setup();
    expect(s.primaryStudioBotId()).toBe('image');
    expect(s.recentBotConversations()[0]).toMatchObject({ id: 'direct:ui', pinned: true, hidden: true, unread: true });
    s.selectBotConversation('direct:ui');
    expect(s.getStudioBots().conversations.find(chat => chat.id === 'direct:ui')).toMatchObject({ hidden: false, unread: false });
    expect(() => s.configureBotSidebar('direct:image', { hidden: true })).toThrow('主 Bot');
});

it('duplicates model and Skill configuration into an empty chat without memory, references or schedules', async () => {
    const s = await setup();
    s.configureStudioBot('ui', { memory: '旧记忆', modelId: 'my-model', effort: 'low', platformGroup: 'key:ui-fixture', skills: [{ path: 'canvas:ui', name: '页面设计' }] });
    s.updateStudioBots({ rootPath: 'C:/original', drafts: { 'direct:ui': '旧草稿' }, draftReferences: { 'direct:ui': ['direct:image'] } });
    s.putBotTask(task('old', 'direct:ui', 1));
    const first = await s.duplicateStudioBot('ui'), second = await s.duplicateStudioBot('ui');
    expect(s.getStudioBots().profiles.find(bot => bot.id === first)).toMatchObject({ name: 'UI 设计师 副本', modelId: 'my-model', effort: 'low', platformGroup: 'key:ui-fixture', skills: [{ path: 'canvas:ui', name: '页面设计' }] });
    expect(s.getStudioBots().profiles.find(bot => bot.id === first)?.memory).toBeUndefined();
    expect(s.getStudioBots().profiles.find(bot => bot.id === second)?.name).toBe('UI 设计师 副本 2');
    expect(s.getStudioBots().drafts[s.directBotChatId(first)]).toBeUndefined();
    expect(s.getStudioBots().draftReferences[s.directBotChatId(first)]).toBeUndefined();
    expect(s.getStudioBots().tasks).toHaveLength(1);
    expect(s.getStudioBots().rootPath).toBe('C:/original');
    await s.persistStudioBots(); vi.resetModules(); const reopened = await setup();
    expect(reopened.getStudioBots().profiles.find(bot => bot.id === first)).toMatchObject({ modelId: 'my-model', effort: 'low', platformGroup: 'key:ui-fixture' });
    expect(reopened.getStudioBots().profiles.find(bot => bot.id === 'image')?.platformGroup).toBeUndefined();
});

it('deletes only the chosen Bot chat and schedules, retains shared history and never resurrects defaults on reload', async () => {
    let s = await setup();
    const room = await s.createBotConversation(['image', 'ui'], 'image', '设计协作');
    const shared = task('shared', room, 1);
    shared.runs = [{ id: 'run', botId: 'image', content: '交付', artifacts: ['outputs/hero.png'], images: [], edits: [], steps: [], startedAt: 1, input: '', modelId: '', detail: '', status: 'completed' }];
    s.putBotTask(shared); s.putBotTask(task('private', 'direct:image', 2));
    s.updateStudioBots({ rootPath: 'C:/original', drafts: { 'direct:image': '删除', 'direct:ui': '保留' }, draftReferences: { 'direct:ui': ['direct:image', room] } });
    db.records.set('studio-harness-schedules', [{ id: 'remove', scope: 'studio-bot:root:direct%3Aimage' }, { id: 'keep', scope: 'studio-bot:root:direct%3Aui' }]);
    await s.deleteBotConversation('direct:image');
    expect(db.records.get('studio-harness-schedules')).toEqual([{ id: 'keep', scope: 'studio-bot:root:direct%3Aui' }]);
    vi.resetModules(); s = await setup();
    expect(s.getStudioBots().profiles.some(bot => bot.id === 'image')).toBe(false);
    expect(s.getStudioBots().tasks).toHaveLength(1);
    expect(s.getStudioBots().tasks[0].runs[0]).toMatchObject({ formerBot: { name: '生图师' }, artifacts: ['outputs/hero.png'] });
    expect(s.getStudioBots().conversations.find(chat => chat.id === room)).toMatchObject({ memberIds: ['ui'], adminId: 'ui' });
    s.configureBotConversation(room, { title: '保留群聊' });
    expect(s.getStudioBots().drafts).toEqual({ 'direct:ui': '保留' });
    expect(s.getStudioBots().draftReferences['direct:ui']).toEqual([room]);
    expect(s.getStudioBots().rootPath).toBe('C:/original');
});

it('blocks deleting the main or working Bot and retains chat and schedules when saving fails', async () => {
    const s = await setup();
    await expect(s.deleteBotConversation('direct:chief')).rejects.toThrow('主 Bot');
    s.putBotTask({ ...task('working', 'direct:ui', 1), status: 'running' });
    await expect(s.deleteBotConversation('direct:ui')).rejects.toThrow('当前任务');
    expect(() => s.setPrimaryStudioBot('ui')).toThrow('当前任务');
    s.patchBotTask('working', { status: 'completed' });
    await s.persistStudioBots();
    db.records.set('studio-harness-schedules', [{ id: 'keep', scope: 'studio-bot:root:direct%3Aui' }]);
    db.fail = true;
    await expect(s.deleteBotConversation('direct:ui')).rejects.toThrow('disk full');
    expect(s.getStudioBots().profiles.some(bot => bot.id === 'ui')).toBe(true);
    expect(s.getStudioBots().tasks).toHaveLength(1);
    expect(db.records.get('studio-harness-schedules')).toEqual([{ id: 'keep', scope: 'studio-bot:root:direct%3Aui' }]);
});

it('persists group settings, automatically names blank groups and lets an admin be removed without deleting its Bot', async () => {
    const s = await setup(), room = await s.createBotConversation(['chief', 'image', 'ui'], 'chief');
    const chat = () => s.getStudioBots().conversations.find(chat => chat.id === room)!;
    expect(s.botConversationTitle(chat())).toBe('总管、生图师、UI 设计师');
    s.configureBotConversation(room, { title: '设计团队', announcement: '以原图为准', memory: '中文', rootPath: 'C:/shared', permission: 'assist', replyMode: 'everyone' });
    expect(s.botConversationTitle(chat())).toBe('设计团队');
    s.configureBotConversation(room, { title: '', memberIds: ['chief', 'ui'], adminId: '' });
    expect(s.botConversationTitle(chat())).toBe('总管、UI 设计师');
    expect(s.getStudioBots().profiles).toHaveLength(3);
    expect(() => s.configureBotConversation(room, { memberIds: ['chief'] })).toThrow('至少两位');
    expect(() => s.configureBotConversation(room, { adminId: 'image' })).toThrow('管理员须在群内');
    await s.persistStudioBots(); vi.resetModules(); const reopened = await setup();
    expect(reopened.getStudioBots().conversations.find(chat => chat.id === room)).toMatchObject({ customTitle: false, adminId: '', announcement: '以原图为准', memory: '中文', rootPath: 'C:/shared', permission: 'assist', replyMode: 'everyone' });
    reopened.configureBotConversation(room, { rootPath: undefined, permission: undefined });
    expect(reopened.getStudioBots().conversations.find(chat => chat.id === room)?.permission).toBeUndefined();
});
