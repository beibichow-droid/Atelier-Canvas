import { beforeEach, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
const f = vi.hoisted(() => ({ saved: undefined as unknown, reply: '{}', request: vi.fn(), read: vi.fn(), key: vi.fn(() => 'fixture-key'), codex: false, completion: vi.fn() }));
vi.mock('../../utils/localSkillSessionDb', () => ({ readLocalSkillRecord: async () => f.saved, writeLocalSkillRecord: async (_key: string, value: unknown) => { f.saved = structuredClone(value); } }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: { getResolvedModelBaseUrl: () => 'https://fixture.invalid', getGlobalBaseUrl: () => '' } }));
vi.mock('./studioHomeChat', () => ({ getStudioHomeChat: () => ({ modelId: f.codex ? 'codex-chat:fixture' : 'fixture-model', effort: 'low' }), listStudioHomeChatModels: () => [{ id: f.codex ? 'codex-chat:fixture' : 'fixture-model', modelName: 'fixture-model', url: '' }], resolveStudioHomeApiKey: f.key }));
vi.mock('../../services/codexAgentCompletion', () => ({ completeCodexAgentTurn: f.completion }));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: f.request, readAgentChatStream: f.read }));
beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); f.codex = false; f.saved = undefined; f.reply = '{}'; f.completion.mockImplementation(async () => ({ message: { content: f.reply } })); f.request.mockResolvedValue({ ok: true }); f.read.mockImplementation(async () => f.reply); vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() }); });
async function setup() { const s = await import('./studioBots'), m = await import('./studioBotMemory'); await s.loadStudioBots(); return { s, m, owner: { id: 'image', name: '生图师' } }; }

it('stores all Bot reference images and repairs old text-only evidence without changing edited memories', async () => {
    const { s, m, owner } = await setup(), store = await import('../../stores/projectMemoryStore'), archive = await import('./studioBotMemoryArchive');
    const task = { id: 'visual-task', botId: 'image', prompt: '记住以后海报保留参考图配色', rootPath: '', outputDir: '', files: [
        { name: 'local.png', type: 'image/png', isImage: true, _assetId: 'original-id', preview: 'blob:expired' },
        { name: 'remote.png', type: 'image/png', isImage: true, _ossRemoteUrl: 'https://example.test/reference.png' },
    ], runs: [], status: 'completed' as const, createdAt: 1 };
    s.putBotTask(task);
    await m.botMemoryTools(s.getStudioBots().profiles.find(bot => bot.id === owner.id)!, undefined, task)('remember', { text: '海报保留参考图配色' });
    expect(store.getProjectMemoryState().items[0].evidence).toHaveLength(2);
    const item = store.getProjectMemoryState().items[0];
    expect(item.evidence[0]).toMatchObject({ assetId: 'original-id', thumbnailUrl: undefined });
    store.upsertProjectMemoryItem({ ...item, content: '用户修改后的配色约定', markUserEdited: true, evidence: [{ id: 'bot-chat:visual-task', type: 'bot_chat', sourceId: task.id, sessionId: 'direct:image', label: task.prompt }] });
    store.toggleProjectMemoryItemEnabled(item.id);
    archive.migrateBotMemoryArchive(s.getStudioBots());
    expect(store.getProjectMemoryState().items[0]).toMatchObject({ content: '用户修改后的配色约定', userEdited: true, enabled: false, evidence: [expect.objectContaining({ assetId: 'original-id' })] });
});

it('uses the Zhixu archive as authority and never reimports edited, paused or purged Bot facts from old backups', async () => {
    const storage = new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)||null,setItem:(key:string,value:string)=>storage.set(key,value)});
    const {s,m,owner}=await setup(),store=await import('../../stores/projectMemoryStore'),archive=await import('./studioBotMemoryArchive');
    await m.changeBotMemory(owner,{op:'add',text:'宠物背景用纯蓝幕'});
    const backup=structuredClone(s.getStudioBots().memories),item=store.getProjectMemoryState().items.find(item=>item.botMemory?.owner==='bot:image')!;
    expect(item.botMemory?.entryId).toBe(m.botMemoryView(owner).entries[0].id);
    store.upsertProjectMemoryItem({...item,content:'宠物背景改为整屏纯绿幕',markUserEdited:true});
    archive.migrateBotMemoryArchive({...s.getStudioBots(),memories:backup});
    expect(m.botMemoryPrompt('image')).toContain('整屏纯绿幕');expect(store.getProjectMemoryState().items).toHaveLength(1);
    store.toggleProjectMemoryItemEnabled(item.id);expect(m.botMemoryPrompt('image')).toBe('');
    expect((await m.botMemoryTools(s.getStudioBots().profiles.find(bot=>bot.id==='image')!)('recall',{}) as {total:number}).total).toBe(0);
    store.toggleProjectMemoryItemEnabled(item.id);store.removeProjectMemoryItem(item.id);archive.migrateBotMemoryArchive({...s.getStudioBots(),memories:backup});expect(m.botMemoryView(owner).entries).toHaveLength(0);
    store.restoreProjectMemoryItem(item.id);expect(m.botMemoryPrompt('image')).toContain('整屏纯绿幕');store.removeProjectMemoryItem(item.id);store.purgeProjectMemoryItem(item.id);
    await s.persistStudioBots();vi.resetModules();const reloaded=await import('./studioBots');await reloaded.loadStudioBots();
    expect((await import('./studioBotMemory')).botMemoryView(owner).entries).toHaveLength(0);expect((await import('../../stores/projectMemoryStore')).getProjectMemoryState().items).toHaveLength(0);
});

it('keeps the same fact separate for each Bot, group and team while allowing global personal memories',async()=>{
    const {s,m,owner}=await setup(),store=await import('../../stores/projectMemoryStore');
    const group=await s.createBotConversation(['chief','image'],'chief');
    await m.changeBotMemory(owner,{op:'add',text:'宠物背景采用整屏绿幕'});
    await m.changeBotMemory({id:'ui',name:'UI'},{op:'add',text:'宠物背景采用整屏绿幕'});
    await m.changeBotMemory({id:group,name:'群聊',group:true},{op:'add',text:'宠物背景采用整屏绿幕'});
    await m.changeBotMemory(owner,{op:'add',text:'团队使用一条完整旁白',scope:'team'});
    store.upsertProjectMemoryItem({scope:'personal',category:'user',content:'所有创作默认中文'});
    expect(store.getProjectMemoryState().items).toHaveLength(5);
    expect(store.retrieveProjectMemories({query:'宠物背景'}).map(item=>item.content)).toEqual(['所有创作默认中文']);
    const selected=store.retrieveProjectMemories({query:'宠物背景',botOwners:['team','bot:image',`group:${group}`]});
    expect(selected).toHaveLength(4);expect(selected.some(item=>item.botMemory?.owner==='bot:ui')).toBe(false);
    expect(selected.every(item=>(item.useCount||0)===0)).toBe(true);
    store.recordProjectMemoryUsage({items:selected,agent:'local-skill',runId:'bot:one-run'});store.recordProjectMemoryUsage({items:selected,agent:'local-skill',runId:'bot:one-run'});
    expect(store.getProjectMemoryState().usageRecords).toHaveLength(4);expect(store.getProjectMemoryState().items.filter(item=>selected.some(row=>row.id===item.id)).every(item=>item.useCount===1)).toBe(true);
    store.setProjectMemoryEnabled(false);expect(m.botMemoryPrompt('image',group)).toBe('');
});

it('proposes repeated Bot corrections with real conversation evidence and recalls them only after scoped confirmation',async()=>{
    const {s,m}=await setup(),store=await import('../../stores/projectMemoryStore');
    const task={botId:'image',rootPath:'',outputDir:'',files:[],runs:[],status:'completed' as const,createdAt:1};
    for(const [id,prompt] of [['brief','制作宠物海报'],['fix-1','背景不要出现文字、水印或装饰花边'],['fix-2','背景不要出现文字、水印或装饰花边']])s.putBotTask({...task,id,prompt});
    s.putBotTask({...task,id:'other-bot',botId:'ui',prompt:'背景不要出现文字、水印或装饰花边'});
    expect(m.learnBotMemoryExperiences()).toBe(1);expect(m.learnBotMemoryExperiences()).toBe(0);
    const item=store.getProjectMemoryState().items[0];expect(item).toMatchObject({status:'candidate',botMemory:{owner:'bot:image'},experience:{kind:'correction'}});
    expect(item.evidence.every(e=>e.type==='bot_chat'&&e.sessionId==='direct:image')).toBe(true);
    expect(store.retrieveProjectMemories({query:'宠物海报',botOwners:['bot:image']})).toHaveLength(0);
    store.confirmProjectMemoryCandidate(item.id);expect(store.retrieveProjectMemories({query:'宠物海报',botOwners:['bot:image']})).toHaveLength(1);
    expect(store.retrieveProjectMemories({query:'宠物海报',botOwners:['bot:ui']})).toHaveLength(0);expect(store.retrieveProjectMemories({query:'宠物海报'})).toHaveLength(0);
    store.setProjectMemoryLearning('workflowEvolution',false);expect(m.learnBotMemoryExperiences()).toBe(0);
});

it.each([false,true])('requires confirmation for concrete corrections even during automatic memory review: group=%s',async group=>{
    const {s,m}=await setup(),store=await import('../../stores/projectMemoryStore');
    const chatId=group?await s.createBotConversation(['chief','image'],'chief'):'direct:image',botId=group?'chief':'image';
    const owner=group?`group:${chatId}`:'bot:image';
    const task={botId,conversationId:chatId,rootPath:'',outputDir:'',files:[],runs:[],status:'completed' as const,createdAt:1};
    s.putBotTask({...task,id:'old-task',prompt:'仅测试提问面板第二次'});
    for(const id of ['correction-1','correction-2']){
        const turn={...task,id,prompt:'宠物出场复刻提示词。不要把下一只宠物的镜头写进来，改成在下一只宠物出现前结束并保留原片节奏。'};
        s.putBotTask(turn);
        const bot=s.getStudioBots().profiles.find(bot=>bot.id===botId)!;
        expect(await m.botMemoryTools(bot,group?chatId:undefined,turn)('remember',{text:'宠物出场片尾截到下一只宠物前',scope:group?'group':'own'})).toMatchObject({saved:false,pendingConfirmation:true});
        await m.reviewBotMemory(turn);
        expect(store.getProjectMemoryState().items.some(item=>item.botMemory?.owner===owner&&!item.experience&&item.content.includes('下一只宠物'))).toBe(false);
    }
    expect(f.request).not.toHaveBeenCalled();
    const candidate=store.getProjectMemoryState().items.find(item=>item.experience)!;
    expect(candidate).toMatchObject({status:'candidate',botMemory:{owner},experience:{task:'宠物出场复刻提示词',signals:expect.any(Array)}});
    expect(candidate.experience!.signals).toHaveLength(2);
    expect(store.retrieveProjectMemories({query:'宠物出场复刻提示词',botOwners:[owner]}).some(item=>item.id===candidate.id)).toBe(false);
    store.confirmProjectMemoryCandidate(candidate.id);
    expect(store.retrieveProjectMemories({query:'宠物出场复刻提示词',botOwners:[owner]}).some(item=>item.id===candidate.id)).toBe(true);
});

it('binds feedback on Bot outputs to the original Bot instead of the currently open canvas',async()=>{
    const {s}=await setup(),feedback=await import('../projectMemory/projectMemoryFeedback'),store=await import('../../stores/projectMemoryStore');
    const run={id:'output-run',botId:'image',input:'',content:'已生成',modelId:'',status:'completed' as const,detail:'',images:[],artifacts:[],edits:[],steps:[],startedAt:1};
    s.putBotTask({id:'output-task',botId:'image',prompt:'制作宠物海报',rootPath:'',outputDir:'',files:[],runs:[run],status:'completed',createdAt:1});
    const history={id:'output-image',status:'completed',modelName:'fixture',prompt:'宠物海报',harnessImage:{scope:'studio-home:workspace:bot-output-run'}} as HistoryItem;
    const result=feedback.memoryFeedbackResult({url:'https://fixture.invalid/pet.png',history,projectId:'unrelated-canvas'})!;
    expect(result).toMatchObject({botMemory:{owner:'bot:image'},projectId:undefined});expect(result.evidence.some(e=>e.type==='bot_chat'&&e.sourceId==='output-task')).toBe(true);
    const item=feedback.saveProjectMemoryFeedback({result,kind:'approved',task:'宠物海报',rule:'角色保持完整轮廓，脚下留白',reuse:'similar'})!;
    expect(item.status).toBe('active');expect(store.retrieveProjectMemories({query:'宠物海报',projectId:'unrelated-canvas'})).toHaveLength(0);
    expect(store.retrieveProjectMemories({query:'宠物海报',botOwners:['bot:image']})).toHaveLength(1);
    expect(feedback.memoryFeedbackResult({url:'https://fixture.invalid/pet.png',history:{...history,harnessImage:{...history.harnessImage!,scope:'studio-home:workspace:bot-missing'}}})).toBeNull();
});

it('migrates old notes without losing text, supports CRUD and keeps deletion after reload', async () => {
    let { s, m, owner } = await setup(); s.configureStudioBot('image', { memory: '只用中文按钮' }); s.configureStudioBot('ui', { memory: '另一位 Bot 私有偏好' });
    expect(m.botMemoryView(owner).entries[0].text).toBe('只用中文按钮');
    await m.changeBotMemory(owner, { op: 'add', text: '每张图保留原画风' });
    expect(m.botMemoryView(owner).entries).toHaveLength(2);
    const entry = m.botMemoryView(owner).entries.find(entry => entry.source === '记忆面板')!;
    await m.changeBotMemory(owner, { op: 'edit', id: entry.id, text: '每张图保持同一套光影' });
    await m.changeBotMemory(owner, { op: 'remove', id: 'legacy:image' });
    vi.resetModules(); s = await import('./studioBots'); m = await import('./studioBotMemory'); await s.loadStudioBots();
    expect(m.botMemoryView(owner).entries.map(entry => entry.text)).toEqual(['每张图保持同一套光影']);
    expect(m.botMemoryView({ id: 'ui', name: 'UI 设计师' }).entries[0].text).toBe('另一位 Bot 私有偏好');
});

it('isolates private and group memory, shares only team entries, and enforces writers', async () => {
    const { s, m, owner } = await setup(), groupId = await s.createBotConversation(['chief', 'image'], 'chief');
    await m.changeBotMemory(owner, { op: 'add', text: '私有画风偏好' });
    await m.changeBotMemory(owner, { op: 'add', text: '团队统一中文', scope: 'team' });
    const group = { id: groupId, name: '图像组', group: true };
    await m.changeBotMemory(group, { op: 'add', text: '本群使用蓝色' });
    expect(m.botMemoryPrompt('ui')).toContain('团队统一中文');
    expect(m.botMemoryPrompt('ui')).not.toContain('私有画风偏好');
    expect(m.botMemoryPrompt('image')).not.toContain('本群使用蓝色');
    expect(m.botMemoryPrompt('image', groupId)).toContain('本群使用蓝色');
    const tools = m.botMemoryTools(s.getStudioBots().profiles.find(bot => bot.id === 'image')!, groupId);
    await tools('remember', { text: '默认保存到本群' });
    expect(m.botMemoryView(group).entries).toHaveLength(2);
    await expect(tools('remember', { text: '私自修改团队', scope: 'team' })).rejects.toThrow('只有主 Bot');
    await expect(tools('remember', { text: '串到别的群', scope: 'other' })).rejects.toThrow('请选择');
    expect((await tools('recall', { query: '私有画风' }) as { entries: unknown[] }).entries).toHaveLength(1);
});

it('keeps topics behind recall and rejects secrets, oversized entries and stale edits', async () => {
    const { s, m, owner } = await setup();
    await m.changeBotMemory(owner, { op: 'add', text: '头发必须是橙色', topic: '角色设定' });
    expect(m.botMemoryPrompt('image')).toContain('角色设定'); expect(m.botMemoryPrompt('image')).not.toContain('头发必须是橙色');
    const tools = m.botMemoryTools(s.getStudioBots().profiles.find(bot => bot.id === 'image')!);
    expect(JSON.stringify(await tools('recall', { query: '角色设定' }))).toContain('头发必须是橙色');
    await expect(m.changeBotMemory(owner, { op: 'add', text: 'API Key: secret-key-for-test' })).rejects.toThrow('不保存密码');
    await expect(m.changeBotMemory(owner, { op: 'add', text: '长'.repeat(301) })).rejects.toThrow('300');
    await expect(m.changeBotMemory(owner, { op: 'edit', id: 'missing', text: '失效' })).rejects.toThrow('不存在');
    expect(m.botMemoryView(owner).entries).toHaveLength(1);
});

it('uses the Bot model and Key to answer/update memory and caches real summaries without inventing entries', async () => {
    const { s, m, owner } = await setup(); s.configureStudioBot('image', { modelId: 'fixture-model', effort: 'high', platformGroup: 'key:chosen' });
    f.reply = JSON.stringify({ reply: '已记住', changes: [{ op: 'add', text: '此 Bot 负责游戏 UI', scope: 'own' }] });
    await m.askBotMemory(owner, '记住：负责游戏 UI');
    expect(m.botMemoryView(owner).entries[0].text).toBe('此 Bot 负责游戏 UI');
    expect(f.key).toHaveBeenCalledWith(expect.objectContaining({ id: 'fixture-model' }), true, 'key:chosen');
    expect(f.request.mock.calls[0][0]).toMatchObject({ reasoningEffort: 'high', modelId: 'fixture-model' });
    f.reply = '## 概览\n负责游戏 UI。'; await m.summarizeBotMemory(owner);
    expect(m.botMemoryView(owner)).toMatchObject({ fresh: true, summary: { text: f.reply } });
    const count = f.request.mock.calls.length; await m.summarizeBotMemory(owner); expect(f.request).toHaveBeenCalledTimes(count);
    expect(m.botMemoryView(owner).entries).toHaveLength(1);
    f.reply = '格式错误'; await expect(m.askBotMemory(owner, '修改职责')).rejects.toThrow(); expect(m.botMemoryView(owner).entries).toHaveLength(1);
});

it('automatically reviews a completed turn once and keeps group discussion out of private memory', async () => {
    const { s, m } = await setup(), groupId = await s.createBotConversation(['chief', 'image'], 'chief');
    f.reply = JSON.stringify({ changes: [{ op: 'add', text: '长期使用中文按钮', scope: 'own' }] });
    const task = { id: 'turn', botId: 'chief', conversationId: groupId, prompt: '以后都用中文按钮', rootPath: 'C:/fixture', outputDir: 'outputs', files: [], runs: [], status: 'completed' as const, createdAt: 1 };
    await m.reviewBotMemory(task); await m.reviewBotMemory(task);
    expect(f.request).toHaveBeenCalledTimes(1);
    expect(m.botMemoryPrompt('chief')).not.toContain('长期使用中文按钮'); expect(m.botMemoryPrompt('chief', groupId)).toContain('长期使用中文按钮');
    expect((await m.askBotMemory({ id: groupId, name: '本群', group: true }, '保存到其他地方')).changes[0]).toMatchObject({ saved: false, error: expect.stringContaining('只作用于本群') });
});

it('does not resurrect a forgotten fact when an older model response arrives late', async () => {
    const { m, owner } = await setup(); await m.changeBotMemory(owner, { op: 'add', text: '旧偏好' });
    const entry = m.botMemoryView(owner).entries[0]; let resolve!: (text: string) => void;
    f.read.mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
    const pending = m.askBotMemory(owner, '更新记忆'); await vi.waitFor(() => expect(f.read).toHaveBeenCalled());
    await m.changeBotMemory(owner, { op: 'remove', id: entry.id });
    resolve(JSON.stringify({ reply: '更新', changes: [{ op: 'add', text: '旧偏好' }] }));
    await expect(pending).rejects.toThrow('刚刚发生了变化'); expect(m.botMemoryView(owner).entries).toHaveLength(0);
});

it('records an automatic-review failure for its owner and deduplicates concurrent reviews', async () => {
    const { m, owner } = await setup(); let resolve!: (text: string) => void;
    f.read.mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
    const task = { id: 'failed-review', botId: 'image', prompt: '使用中文按钮', rootPath: 'C:/fixture', outputDir: 'outputs', files: [], runs: [], status: 'completed' as const, createdAt: 1 };
    const first = m.reviewBotMemory(task), second = m.reviewBotMemory(task);
    await vi.waitFor(() => expect(f.read).toHaveBeenCalledOnce()); resolve('无效 JSON'); await Promise.all([first, second]);
    expect(f.request).toHaveBeenCalledOnce(); expect(m.botMemoryView(owner).error).toContain('自动整理未完成'); expect(m.botMemoryView(owner).entries.map(entry => entry.source)).toEqual(['Bot 职责设置']);
});

it('recovers skipped group preferences from partial replies once, keeping other chats private', async () => {
    const { s, m } = await setup(), groupId = await s.createBotConversation(['chief', 'image'], 'chief');
    const run = { id: 'partial-run', botId: 'chief', input: '', content: '方案已保留，等你确认。', modelId: '', status: 'failed' as const, detail: '', images: [], artifacts: [], edits: [], steps: [], startedAt: 1 };
    s.putBotTask({ id: 'partial-history', botId: 'chief', conversationId: groupId, prompt: '以后使用中文按钮，喜欢明亮的游戏界面', rootPath: '', outputDir: '', files: [], runs: [run], status: 'failed', createdAt: 1 });
    s.putBotTask({ id: 'private-history', botId: 'image', prompt: '私有信息不要进入群聊', rootPath: '', outputDir: '', files: [], runs: [], status: 'completed', createdAt: 2 });
    f.reply = JSON.stringify({ changes: [{ op: 'add', text: '偏好中文按钮和明亮的游戏界面' }] });
    const owner = { id: groupId, name: '本群', group: true };
    await m.reviewBotMemoryHistory(owner); await m.reviewBotMemoryHistory(owner);
    expect(f.request).toHaveBeenCalledOnce();
    const input = f.request.mock.calls[0][0].messages[1].content;
    expect(input).toContain('中文按钮'); expect(input).not.toContain('私有信息');
    expect(f.request.mock.calls[0][0].messages[0].content).not.toContain('明确要求记住、修改或忘记时才执行变更');
    expect(m.botMemoryView(owner).entries).toHaveLength(1);
    expect(m.botMemoryView({ id: 'chief', name: '总管' }).entries).toHaveLength(0);
});

it('does not collect stopped turns or mutate memory after history review is cancelled', async () => {
    const { s, m, owner } = await setup();
    s.putBotTask({ id: 'stopped-history', botId: 'image', prompt: '未完成的发言', rootPath: '', outputDir: '', files: [], runs: [], status: 'stopped', createdAt: 1 });
    await m.reviewBotMemoryHistory(owner); expect(f.request).not.toHaveBeenCalled();
    s.putBotTask({ id: 'complete-history', botId: 'image', prompt: '以后使用中文', rootPath: '', outputDir: '', files: [], runs: [], status: 'completed', createdAt: 2 });
    let resolve!: (text: string) => void;
    f.read.mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
    const controller = new AbortController(), pending = m.reviewBotMemoryHistory(owner, controller.signal);
    await vi.waitFor(() => expect(f.read).toHaveBeenCalled()); controller.abort();
    resolve(JSON.stringify({ changes: [{ op: 'add', text: '以后使用中文' }] }));
    await expect(pending).rejects.toThrow(); expect(m.botMemoryView(owner).entries.map(entry => entry.source)).toEqual(['Bot 职责设置']);
});

it('records configured private duties once, updates changed duties, and does not resurrect a deleted role', async () => {
    let { s, m, owner } = await setup();
    await m.reviewBotMemoryHistory(owner);
    expect(m.botMemoryView(owner).entries[0]).toMatchObject({ source: 'Bot 职责设置', text: expect.stringContaining('视觉创作') });
    expect(f.request).not.toHaveBeenCalled();
    const role = m.botMemoryView(owner).entries[0]; await m.changeBotMemory(owner, { op: 'remove', id: role.id });
    await m.reviewBotMemoryHistory(owner); expect(m.botMemoryView(owner).entries).toHaveLength(0);
    s.configureStudioBot('image', { instructions: '只处理商品实拍图，不重绘原图' });
    await m.reviewBotMemoryHistory(owner); expect(m.botMemoryView(owner).entries[0].text).toContain('不重绘原图');
    await s.persistStudioBots(); vi.resetModules(); s = await import('./studioBots'); m = await import('./studioBotMemory'); await s.loadStudioBots();
    await m.reviewBotMemoryHistory(owner); expect(m.botMemoryView(owner).entries).toHaveLength(1);
});

it('uses an independent Codex text call for private memory and retries incomplete JSON without advancing the cursor', async () => {
    const { s, m, owner } = await setup(); f.codex = true;
    const task = { id: 'codex-memory', botId: 'image', prompt: '以后交付图片都显示在对话里', rootPath: 'C:/workspace', outputDir: '', files: [], runs: [], status: 'completed' as const, createdAt: 1 };
    await m.reviewBotMemory(task);
    expect(s.getStudioBots().memories?.reviewed).not.toContain(task.id);
    expect(m.botMemoryView(owner).error).toContain('changes');
    expect(f.completion.mock.calls[0][0]).toMatchObject({ modelName: 'codex-chat:fixture', tools: [] });
    expect(f.completion.mock.calls[0][0].studioContext).toBeUndefined();
    f.reply = '整理如下：\n```json\n{"changes":[{"op":"add","text":"交付图片需要在对话里展示"}]}\n```';
    await m.reviewBotMemory(task);
    expect(s.getStudioBots().memories?.reviewed).toContain(task.id);
    expect(m.botMemoryView(owner).entries.some(entry => entry.text.includes('在对话里展示'))).toBe(true);
    expect(m.botMemoryView(owner).error).toBe('');
});

it('serializes separate turns for the same Bot so both preferences are saved', async () => {
    const { m, owner } = await setup(); let finish!: (text: string) => void;
    f.read.mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }));
    const task = { botId: 'image', prompt: '以后用简约样式', rootPath: '', outputDir: '', files: [], runs: [], status: 'completed' as const, createdAt: 1 };
    const first = m.reviewBotMemory({ ...task, id: 'first' });
    await vi.waitFor(() => expect(f.read).toHaveBeenCalledOnce());
    f.reply = '{"changes":[{"op":"add","text":"最终图片在对话显示"}]}';
    const second = m.reviewBotMemory({ ...task, id: 'second' });
    expect(f.read).toHaveBeenCalledOnce();
    finish('{"changes":[{"op":"add","text":"喜欢简约样式"}]}'); await Promise.all([first, second]);
    expect(m.botMemoryView(owner).entries.map(entry => entry.text)).toEqual(expect.arrayContaining(['喜欢简约样式', '最终图片在对话显示']));
    expect(f.request.mock.calls[1][0].messages[1].content).toContain('喜欢简约样式');
});
