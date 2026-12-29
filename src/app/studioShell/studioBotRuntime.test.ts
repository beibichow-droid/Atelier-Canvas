import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HarnessImageRecord } from './studioHarnessImages';
import type { BotTask } from './studioBots';
const f = vi.hoisted(() => ({
    saved: undefined as unknown, rejectQuestionSave: false, records: [] as HarnessImageRecord[], listeners: new Set<() => void>(), host: vi.fn(), refresh: vi.fn(),
    rewrite: vi.fn(), retry: vi.fn(), loop: vi.fn(), quoted: vi.fn(async () => [] as object[]), paths: new Set<string>(), modelCalls: [] as string[], list: vi.fn(async () => [] as Array<{ kind: string; relPath: string }>),
    vision: false, modelName: '', readRefs: vi.fn(async () => [{ type: 'image_url', image_url: { url: 'data:image/png;base64,test' } }]), key: vi.fn(() => 'test-only'),
}));
vi.mock('./studioBotGenerationRecovery', async original => ({ ...await original<typeof import('./studioBotGenerationRecovery')>(), rewriteBotGenerationPrompt: f.rewrite }));
vi.mock('../../services/localSkillAgent.service', () => ({ runLocalSkillAgentLoop: f.loop }));
vi.mock('./studioBotVideo', () => ({ prepareBotVideoFiles: async (_root: string, files: Array<{ isVideo?: boolean; name: string }>) => files.filter(file => file.isVideo).map((file, index) => ({ index: index + 1, name: file.name, path: 'inputs/bot-videos/original.mp4' })) }));
vi.mock('./studioBotReferences', () => ({ prepareBotReferenceFiles: async (_root: string, files: Array<{ name: string; isImage?: boolean }>) => files.filter(file => file.isImage).map((file, index) => ({ index: index + 1, name: file.name, path: `inputs/bot-references/${index + 1}.png` })) }));
vi.mock('../../utils/studioHarnessSchedules', async original => ({ ...await original<typeof import('../../utils/studioHarnessSchedules')>(), clearHarnessScheduleError: vi.fn() }));
vi.mock('../../utils/localSkillSessionDb', () => ({ readLocalSkillRecord: async () => f.saved, writeLocalSkillRecord: async (_key: string, value: unknown) => {
    if (f.rejectQuestionSave && (value as { tasks?: BotTask[] }).tasks?.some(task => task.runs.some(run => run.questionAnswers?.length))) { f.rejectQuestionSave = false; throw new Error('答案保存失败'); }
    f.saved = structuredClone(value);
} }));
vi.mock('../../utils/harnessWorkspace', () => ({ createHarnessWorkspaceDirectory: async () => 'C:/bot-test' }));
vi.mock('../../utils/localSkillWorkspace', () => ({ ensureLocalSkillWorkspaceDirectory: async () => {}, listLocalSkillDir: f.list, probeLocalSkillPathKind: async (_root: string, path: string) => f.paths.has(path) ? 'file' : null }));
vi.mock('../../config/api.manager', () => ({ apiConfigManager: { getResolvedModelBaseUrl: () => 'https://test.invalid', getGlobalBaseUrl: () => '' } }));
vi.mock('./studioHomeChat', () => ({ getStudioHomeChat: () => ({ modelId: 'chief-model', effort: 'medium' }), resolveStudioHomeApiKey: f.key, listStudioHomeChatModels: (selected?: string) => selected === 'antigravity:claude-opus-5-5-low'
    ? [{ id: selected, modelName: 'claude-opus-5-5-low' }] : ['chief', 'image', 'ui'].map(id => ({ id: `${id}-model`, modelName: f.modelName || (f.vision && id === 'ui' ? 'gpt-5.5' : `wire-${id}`), chatCapabilities: { tools: true } })) }));
vi.mock('../../utils/harnessWorkspaceArtifacts', () => ({ requestHarnessWorkspaceSave: vi.fn() }));
vi.mock('./studioActivity', () => ({ setStudioBusy: vi.fn() }));
vi.mock('./studioHarnessImages', () => ({
    currentHarnessImagePrefs: () => ({ auto: true, mediaType: 'image' }),
    getHarnessImages: () => f.records,
    canRetrieveFlowResult: (item: { flowResultReceipt?: unknown }) => !!item.flowResultReceipt,
    subscribeHarnessImages: (fn: () => void) => { f.listeners.add(fn); return () => f.listeners.delete(fn); },
    hydrateHarnessImages: async () => {},
    refreshHarnessImage: f.refresh, retryHarnessPrompt: f.retry,
    ensureHarnessImageRuntime: f.host,
    loadHarnessQuotedImageFiles: f.quoted, readHarnessImageReferences: f.readRefs,
}));
beforeEach(async () => {
    vi.resetModules(); vi.clearAllMocks(); f.vision = false; f.modelName = ''; f.quoted.mockResolvedValue([]); f.list.mockResolvedValue([]); f.saved = undefined; f.rejectQuestionSave = false; f.records = []; f.listeners.clear(); f.paths.clear(); f.modelCalls = [];
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
});
afterEach(() => vi.unstubAllGlobals());
async function setup() {
    const store = await import('./studioBots');
    vi.spyOn(await import('./studioBotMemory'), 'reviewBotMemory').mockResolvedValue(undefined);
    const runtime = await import('./studioBotRuntime');
    await store.loadStudioBots();
    for (const id of ['chief', 'image', 'ui'] as const) store.configureStudioBot(id, { modelId: `${id}-model`, skills: [{ path: `canvas:${id}`, name: `${id} skill` }] });
    await store.persistStudioBots();
    return { store, runtime };
}
function savedImage(scope: string, save: 'pending' | 'saved' = 'pending') {
    return { saved: true, item: { id: 'image-1', status: 'completed', type: 'image', harnessImage: { scope, requestId: 'request-1', workspaceSaveState: save, workspaceFiles: save === 'saved' ? ['outputs/images/real.png'] : undefined } } } as HarnessImageRecord;
}
function publish() { f.listeners.forEach(fn => fn()); }
const success = { content: '完成', outcome: 'completed', toolSteps: [], edits: [] };

it('passes a Bot’s exact Antigravity variant into the tool loop without resolving a gateway key', async () => {
    const { store, runtime } = await setup();
    const modelId = 'antigravity:claude-opus-5-5-low';
    store.configureStudioBot('ui', { modelId });
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('ui', '继续检查', [], 'direct:ui', { automatic: true });
    expect(f.loop.mock.lastCall?.[0]).toMatchObject({ modelId, modelName: modelId, apiKey: '', baseUrl: '' });
    expect(f.key).not.toHaveBeenCalled();
});

it('admits only one concurrent send in the same chat before execution starts', async () => {
    const { store, runtime } = await setup();
    f.loop.mockResolvedValue(success);
    const results = await Promise.allSettled([
        runtime.sendBotTask('ui', '同一条需求', [], 'direct:ui', { automatic: true }),
        runtime.sendBotTask('ui', '同一条需求', [], 'direct:ui', { automatic: true }),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(store.getStudioBots().tasks).toHaveLength(1);
    expect(f.loop).toHaveBeenCalledTimes(1);
});

it('shares an in-flight delegation and does not retry a failed member until the user resumes', async () => {
    const { store, runtime } = await setup();
    store.configureStudioBot('ui', { kind: 'general' });
    let memberCalls = 0;
    f.loop.mockImplementation(async params => {
        if (params.modelId === 'chief-model') {
            const results = await Promise.all([params.bot.delegate('ui', '检查文件'), params.bot.delegate('ui', '检查文件')]);
            expect(results[0]).toEqual(results[1]);
            expect(await params.bot.delegate('ui', '恢复检查')).toEqual(results[0]);
        } else if (++memberCalls === 1) throw new Error('结果未知，请检查');
        return success;
    });
    await expect(runtime.sendBotTask('chief', '安排检查', [], 'direct:chief', { automatic: true })).rejects.toThrow('成员任务尚未完成');
    expect(memberCalls).toBe(1);
    const task = store.getStudioBots().tasks[0];
    expect(task.runs).toHaveLength(2);
    await runtime.resumeBotTask(task.id);
    expect(memberCalls).toBe(2);
    expect(store.getStudioBots().tasks[0].status).toBe('completed');
});

it('uses the current role and instructions on the next reply', async () => {
    const { store, runtime } = await setup();
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('ui', '第一轮', [], 'direct:ui', { automatic: true });
    store.configureStudioBot('ui', { role: '分镜审阅', instructions: '只检查已保存成片' });
    await runtime.sendBotTask('ui', '继续', [], 'direct:ui', { automatic: true });
    expect(f.loop.mock.calls.at(-1)![0].companionInstructions).toContain('当前职责：分镜审阅');
    expect(f.loop.mock.calls.at(-1)![0].companionInstructions).toContain('只检查已保存成片');
});

it('restores full user decisions after a restart and hands them to the delegated member', async () => {
    let { store, runtime } = await setup();
    store.configureStudioBot('ui', { kind: 'general' });
    const request = { id: 'decision', questions: [{ id: 'layout', question: '如何处理画面？', options: [{ label: '保留原图' }], multiSelect: false }] };
    const answers = [{ id: 'layout', selected: ['保留原图'], custom: '细节'.repeat(1900) + '最后决定：仅做排版' }];
    f.loop.mockImplementation(async params => { await params.callbacks.onUserQuestions(request); throw new Error('中断'); });
    const id = await runtime.sendBotTask('chief', '制作素材');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].runs[0].status).toBe('needs_input'));
    runtime.answerBotQuestions(store.getStudioBots().tasks[0].runs[0].id, answers, request.id);
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('failed'));
    vi.resetModules(); ({ store, runtime } = await setup());
    expect(store.getStudioBots().tasks[0].runs[0].questionAnswers?.[0].answers).toEqual(answers);
    f.loop.mockImplementation(async params => {
        expect(params.userText).toContain('如何处理画面？');
        expect(params.userText).toContain(answers[0].custom);
        expect(params.bot.generationRequest).toContain('仅做排版');
        if (params.modelId === 'chief-model') await params.bot.delegate('ui', '按确认后的要求排版');
        return success;
    });
    await runtime.resumeBotTask(id);
    expect(store.getStudioBots().tasks[0].status).toBe('completed');
    expect(store.getStudioBots().tasks[0].runs).toHaveLength(2);
});

it('does not continue dependent work when the user answer cannot be saved', async () => {
    const { store, runtime } = await setup();
    const request = { id: 'decision', questions: [{ id: 'go', question: '生成？', options: [{ label: '确认' }], multiSelect: false }] };
    let continued = false;
    f.loop.mockImplementation(async params => { await params.callbacks.onUserQuestions(request); continued = true; return success; });
    await runtime.sendBotTask('ui', '先确认');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].runs[0].status).toBe('needs_input'));
    f.rejectQuestionSave = true;
    runtime.answerBotQuestions(store.getStudioBots().tasks[0].runs[0].id, [{ id: 'go', selected: ['确认'] }], request.id);
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('failed'));
    expect(continued).toBe(false);
    expect(store.getStudioBots().tasks[0].runs[0].detail).toContain('答案保存失败');
});

it('reuses each delegated phase and allows the same vision member to inspect the final film without regenerating', async () => {
    const { store, runtime } = await setup();
    f.vision = true;
    store.configureStudioBot('ui', { kind: 'general' });
    const group = await store.createBotConversation(['chief', 'ui'], 'chief');
    f.loop.mockImplementation(async params => {
        if (params.modelId === 'chief-model') {
            await params.bot.delegate('ui', '分析原片');
            await params.bot.delegate('ui', '恢复分析');
            await params.bot.delegate('ui', '检查已合成视频', undefined, 'review');
            await params.bot.delegate('ui', '恢复检查', undefined, 'review');
        } else if (params.bot.reviewOnly) {
            expect(params.companionInstructions).toContain('本轮仅验收');
        }
        return success;
    });
    await runtime.sendBotTask('chief', '复刻上传视频并交付成片', [], group, { automatic: true });
    expect(f.loop).toHaveBeenCalledTimes(3);
    expect(f.loop.mock.calls[2][0].bot.reviewOnly).toBe(true);
    expect(store.getStudioBots().tasks[0].runs.map(run => run.phase)).toEqual([undefined, undefined, 'review']);
});

it.each([undefined, 'review'] as const)('lets the manager summarize review findings while unfinished production still blocks completion: %s', async phase => {
    const {store,runtime}=await setup();store.configureStudioBot('ui',{kind:'general'});
    const group=await store.createBotConversation(['chief','ui'],'chief');
    f.loop.mockImplementation(async params=>{
        if(params.modelId==='chief-model') {const result=await params.bot.delegate('ui','检查现有文件',undefined,phase);expect(result.status).toBe('failed');return success;}
        params.callbacks.onTaskResult({status:'partial',kind:'answer',summary:'检查发现原片遮挡，已记录',evidence:['read'],artifacts:[],remaining:['部分像素被原字幕遮住']});
        return {...success,outcome:'partial'};
    });
    const task=runtime.sendBotTask('chief','交付素材并汇总限制',[],group,{automatic:true});
    if(phase==='review'){await task;expect(store.getStudioBots().tasks[0].status).toBe('completed');}
    else await expect(task).rejects.toThrow('成员任务尚未完成');
});

it('keeps a queued video waiting beyond the image timeout and finishes from the same saved receipt', async () => {
    const { runtime } = await setup();
    vi.useFakeTimers();
    try {
        const row = savedImage('video-wait');
        row.item.type = 'video'; row.item.status = 'generating'; f.records = [row];
        let finished = false;
        const pending = runtime.waitForBotImages('video-wait', [{ requestId: 'request-1', historyIds: ['image-1'] }], new AbortController().signal).then(files => { finished = true; return files; });
        await vi.advanceTimersByTimeAsync(21 * 60_000);
        expect(finished).toBe(false);
        row.item.status = 'completed'; row.item.harnessImage!.workspaceSaveState = 'saved'; row.item.harnessImage!.workspaceFiles = ['outputs/videos/real.mp4']; publish();
        expect(await pending).toEqual(['outputs/videos/real.mp4']);
    } finally { vi.useRealTimers(); }
});

it('hands off real screenshot composites without forcing paid generation or repeating the member files on the manager', async () => {
    const { store, runtime } = await setup();
    f.loop.mockImplementation(async params => {
        if (params.modelId === 'chief-model') {
            const result = await params.bot.delegate('image', '用原始截图排版，不能重绘');
            expect(result.status).toBe('completed'); expect(result.artifacts).toHaveLength(9);
        } else {
            expect(params.companionInstructions).toContain('不调用生图重绘');
            const directory = params.companionInstructions.match(/成果目录：([^。]+)。/)[1];
            const paths = Array.from({ length: 9 }, (_, i) => `${directory}/${i + 1}.png`);
            paths.forEach(path => f.paths.add(path)); f.list.mockResolvedValue(paths.map(relPath => ({ kind: 'file', relPath })));
            params.callbacks.onTaskResult({ status: 'completed', kind: 'artifact', summary: '原图排版完成', artifacts: [paths[0]], evidence: ['read'], remaining: [] });
        }
        return success;
    });
    await runtime.sendBotTask('chief', '按截图排版', [{ name: '原图.png', isImage: true, _assetId: 'original' }], 'direct:chief', { automatic: true });
    const task = store.getStudioBots().tasks[0];
    expect(task.status).toBe('completed'); expect(task.runs[0].artifacts).toEqual([]);
    expect(task.runs[1].images).toEqual([]); expect(task.runs[1].artifacts).toHaveLength(9);
});

it('recovers actual command outputs from this task directory when context fails before any file receipt', async () => {
    const { store, runtime } = await setup();
    let directory = '';
    f.loop.mockImplementation(async params => {
        directory = params.companionInstructions.match(/成果目录：([^。]+)。/)[1];
        const paths = [...Array.from({ length: 9 }, (_, i) => `${directory}/${i + 1}.png`), `${directory}/提示词.md`, `${directory}/internal.json`, `${directory}/not-written.png`];
        paths.slice(0, -1).forEach(path => f.paths.add(path));
        f.list.mockResolvedValue(paths.map(relPath => ({ kind: 'file', relPath })));
        params.callbacks.onTextUpdate('九图已做好。');
        throw new Error('上下文预算不足');
    });
    await expect(runtime.sendBotTask('ui', '按原图排版成九图', [], 'direct:ui', { automatic: true })).rejects.toThrow('上下文预算不足');
    expect(f.list).toHaveBeenCalledWith('C:/bot-test', directory, 'workspace', { coding: true });
    const task = store.getStudioBots().tasks[0];
    expect(task.status).toBe('failed');
    expect(task.runs[0].artifacts).toEqual([...Array.from({ length: 9 }, (_, i) => `${directory}/${i + 1}.png`), `${directory}/提示词.md`]);
    expect((f.saved as { tasks: BotTask[] }).tasks[0].runs[0].artifacts).toEqual(task.runs[0].artifacts);
});

it.each([
    { name: '原图.png', isImage: true, _assetId: 'local-original', url: 'blob:expired-preview' },
    { name: '原图.png', isImage: true, _ossRemoteUrl: 'https://oss.example.test/original.png', preview: 'https://oss.example.test/thumb.png' },
])('keeps uploaded originals visible to the manager, delegated member and subsequent turns: %j', async file => {
    const { store, runtime } = await setup();
    store.configureStudioBot('ui', { kind: 'general' });
    f.loop.mockImplementation(async params => {
        expect(params.harnessImages.files[0]).toEqual(file);
        expect(params.userText).toContain('已附参考图');
        expect(params.userText).toContain('原图.png');
        if (params.modelId === 'chief-model') await params.bot.delegate('ui', '用原图制作界面');
        return success;
    });
    await runtime.sendBotTask('chief', '按图安排', [file], 'direct:chief', { automatic: true });
    expect(f.loop).toHaveBeenCalledTimes(2);
    await runtime.sendBotTask('chief', '继续修改', [], 'direct:chief', { automatic: true });
    await runtime.sendBotTask('chief', '再改一下', [], 'direct:chief', { automatic: true });
    expect(f.loop).toHaveBeenCalledTimes(6);
    expect(f.readRefs).not.toHaveBeenCalled();
});

it('runs all group members admin-first, honors explicit mentions and delivers shared context with real folder/permission overrides', async () => {
    const { store, runtime } = await setup();
    store.updateStudioBots({ rootPath: 'C:/fallback', permission: 'ask' });
    store.configureStudioBot('chief', { rootPath: 'C:/chief', permission: 'full' });
    store.configureStudioBot('ui', { rootPath: 'C:/ui', permission: 'ask' });
    const room = await store.createBotConversation(['chief', 'ui', 'image'], 'ui');
    store.configureBotConversation(room, { replyMode: 'everyone', announcement: '页面以蓝色为主', memory: '统一使用中文按钮' });
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('ui', '讨论', [], room, { automatic: true });
    expect(f.loop.mock.calls.map(([params]) => params.modelId)).toEqual(['ui-model', 'chief-model', 'image-model']);
    expect(f.loop.mock.calls[0][0]).toMatchObject({ rootPath: 'C:/ui', permission: 'ask' });
    expect(f.loop.mock.calls[1][0]).toMatchObject({ rootPath: 'C:/chief', permission: 'full' });
    for (const [params] of f.loop.mock.calls) {
        expect(params.companionInstructions).toContain('页面以蓝色为主');
        expect(params.companionInstructions).toContain('统一使用中文按钮');
        expect(params.bot.delegate).toBeUndefined();
    }
    f.loop.mockClear();
    store.configureBotConversation(room, { rootPath: 'C:/shared', permission: 'assist' });
    await runtime.sendBotTask('ui', '只请@UI 设计师 回复', [], room, { automatic: true });
    expect(f.loop).toHaveBeenCalledTimes(1);
    expect(f.loop.mock.calls[0][0]).toMatchObject({ rootPath: 'C:/shared', permission: 'assist' });
    expect(store.getStudioBots().profiles.find(bot => bot.id === 'ui')).toMatchObject({ rootPath: 'C:/ui', permission: 'ask' });
    store.configureBotConversation(room, { adminId: '', replyMode: 'admin', permission: undefined, rootPath: undefined });
    f.loop.mockClear(); await runtime.sendBotTask('', '没有管理员时继续讨论', [], room, { automatic: true });
    expect(f.loop).toHaveBeenCalledTimes(3);
});

it('retains each run folder and permission on retry even after group settings change', async () => {
    const { store, runtime } = await setup();
    const room = await store.createBotConversation(['chief', 'ui'], 'chief');
    store.configureBotConversation(room, { rootPath: 'C:/original-group', permission: 'ask', announcement: '原公告' });
    f.loop.mockRejectedValueOnce(new Error('临时错误'));
    await expect(runtime.sendBotTask('chief', '讨论方案', [], room, { automatic: true })).rejects.toThrow('临时错误');
    const task = store.getStudioBots().tasks[0];
    store.configureBotConversation(room, { rootPath: 'C:/changed-group', permission: 'full', announcement: '新公告' });
    f.loop.mockResolvedValue(success); await runtime.resumeBotTask(task.id);
    expect(f.loop.mock.calls.at(-1)![0]).toMatchObject({ rootPath: 'C:/original-group', permission: 'ask' });
    expect(f.loop.mock.calls.at(-1)![0].companionInstructions).toContain('原公告');
    expect(f.loop.mock.calls.at(-1)![0].companionInstructions).not.toContain('新公告');
});

it('passes each Bot effort and selected Key group through delegation, with conversational reply instructions', async () => {
    const { store, runtime } = await setup();
    store.configureStudioBot('chief', { effort: 'low', platformGroup: 'key:chief-fixture' });
    store.configureStudioBot('image', { effort: 'high', platformGroup: 'key:image-fixture' });
    f.loop.mockImplementation(async params => {
        expect(params.companionInstructions).toContain('不在回复中列工作区路径');
        expect(params.companionInstructions).toContain('不拆按钮头像等独立层');
        expect(params.companionInstructions).toContain('固定shot_id=narration-main');
        expect(params.companionInstructions).toContain('仅用户明确要求分段时才逐镜配音');
        if (params.modelId === 'chief-model') {
            expect(params.reasoningEffort).toBe('low');
            await params.bot.delegate('image', '生成背景');
        } else {
            expect(params.reasoningEffort).toBe('high');
            await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
            f.paths.add('outputs/images/real.png');
            f.records = [savedImage(params.harnessScope, 'saved')];
        }
        return success;
    });
    await runtime.sendBotTask('chief', '分配任务', [], 'direct:chief', { automatic: true });
    expect(f.key.mock.calls).toEqual([
        [expect.objectContaining({ id: 'chief-model' }), true, 'key:chief-fixture'],
        [expect.objectContaining({ id: 'image-model' }), true, 'key:image-fixture'],
    ]);
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('ui', '没有覆盖值时沿用文本对话的档位', [], 'direct:ui', { automatic: true });
    expect(f.loop.mock.calls.at(-1)![0].reasoningEffort).toBe('medium');
});

it('lets the chosen main Bot delegate while retaining its configured model, kind and Skills', async () => {
    const { store, runtime } = await setup();
    store.setPrimaryStudioBot('ui');
    f.loop.mockImplementation(async params => {
        if (params.modelId === 'ui-model') {
            expect(params.bot.skills).toEqual([{ path: 'canvas:ui', name: 'ui skill' }]);
            expect(params.companionInstructions).toContain('按 delegate_bot 列出的实际成员');
            await params.bot.delegate('chief', '检查任务需求');
        }
        return success;
    });
    await runtime.sendBotTask('ui', '请主 Bot 安排需求检查', [], 'direct:ui', { automatic: true });
    expect(store.getStudioBots().tasks[0].runs.map(run => run.botId)).toEqual(['ui', 'chief']);
    expect(store.getStudioBots().tasks[0].status).toBe('completed');
    expect(store.botKind(store.getStudioBots().profiles.find(bot => bot.id === 'ui')!)).toBe('ui');
});

it('does not retry or regenerate an unfinished task whose Bot was deleted', async () => {
    const { store, runtime } = await setup();
    store.putBotTask({ id: 'former', botId: 'chief', conversationId: 'direct:chief', prompt: '旧任务', rootPath: 'C:/original', outputDir: 'outputs', files: [], createdAt: 1, status: 'failed',
        runs: [{ id: 'removed', botId: 'removed-bot', status: 'failed', input: '', content: '', detail: '', modelId: 'ui-model', images: [], artifacts: ['outputs/saved.png'], edits: [], steps: [], startedAt: 1 }] });
    await expect(runtime.resumeBotTask('former')).rejects.toThrow('Bot 已被删除');
    expect(f.loop).not.toHaveBeenCalled();
    expect(store.getStudioBots().tasks[0].runs[0].artifacts).toEqual(['outputs/saved.png']);
});

it.each([false, true])('preserves task text and file context while respecting Bot image input capability (%s)', async vision => {
    const { runtime } = await setup(); f.vision = vision;
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('ui', '引用真实图片制作雾岛咖啡页面', [
        { name: 'hero.png', isImage: true, _assetId: 'real-asset' },
        { name: 'brief.txt', isImage: false, content: '按钮：预约一杯森林' },
    ], 'direct:ui', { automatic: true });
    const params = f.loop.mock.calls[0][0];
    expect(params.bot.canViewImages).toBe(vision);
    expect(params.harnessImages.files[0]._assetId).toBe('real-asset');
    if (vision) {
        expect(params.userParts[0]).toEqual({ type: 'text', text: params.userText });
        expect(params.userParts[0].text).toContain('雾岛咖啡');
        expect(params.userParts[0].text).toContain('预约一杯森林');
        expect(params.userParts[1].type).toBe('image_url');
    } else {
        expect(params.userParts).toBeUndefined();
        expect(f.readRefs).not.toHaveBeenCalled();
    }
});

it('hands off only saved image files, uses each member model and skills, and persists actual UI output', async () => {
    const { store, runtime } = await setup();
    f.loop.mockImplementation(async params => {
        expect(params.bot.generationRequest).toBe('生成背景并制作 UI');
        f.modelCalls.push(params.modelId);
        if (params.modelId === 'chief-model') {
            const image = await params.bot.delegate('image', '生成背景');
            expect(image.artifacts).toContain('outputs/images/real.png');
            return await params.bot.delegate('ui', '制作页面'), success;
        }
        expect(params.bot.skills[0].path).toBe(`canvas:${params.modelId.split('-')[0]}`);
        if (params.modelId === 'image-model') {
            await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
            f.records = [savedImage(params.harnessScope)];
            return { ...success, outcome: 'submitted' };
        }
        expect(params.userText).toContain('outputs/images/real.png');
        expect(params.modelName).toBe('wire-ui');
        f.paths.add('outputs/page.html');
        params.callbacks.onTaskResult({ status: 'completed', kind: 'artifact', summary: '页面完成', artifacts: ['outputs/page.html'], evidence: ['read'], remaining: [] });
        return success;
    });
    const id = await runtime.sendBotTask('chief', '生成背景并制作 UI');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].runs[1]?.status).toBe('waiting'));
    expect(f.modelCalls).toEqual(['chief-model', 'image-model']);
    f.paths.add('outputs/images/real.png');
    f.records = [savedImage(f.records[0].item.harnessImage!.scope, 'saved')]; publish();
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('completed'));
    expect(f.modelCalls).toEqual(['chief-model', 'image-model', 'ui-model']);
    expect(store.getStudioBots().tasks[0].runs[2].artifacts).toEqual(['outputs/page.html']);
    expect((f.saved as { tasks: { id: string }[] }).tasks[0].id).toBe(id);
});

it('keeps text and image delivery running after the user leaves the originating conversation', async () => {
    const { store, runtime } = await setup();
    let finishText!: () => void;
    f.loop.mockImplementation(async params => {
        if (params.modelId === 'ui-model') {
            await new Promise<void>(resolve => { finishText = resolve; });
            expect(params.signal.aborted).toBe(false);
            f.paths.add('outputs/prompt.md');
            params.callbacks.onTaskResult({ status: 'completed', kind: 'artifact', artifacts: ['outputs/prompt.md'], evidence: [], remaining: [] });
            return success;
        }
        await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
        f.records = [savedImage(params.harnessScope)];
        return { ...success, outcome: 'submitted' };
    });
    const textId = await runtime.sendBotTask('ui', '写一份提示词文件');
    await vi.waitFor(() => expect(finishText).toBeDefined());
    store.selectBotConversation('direct:chief'); finishText();
    await vi.waitFor(() => expect(store.getStudioBots().tasks.find(task => task.id === textId)?.status).toBe('completed'));
    const imageId = await runtime.sendBotTask('image', '生成图片');
    await vi.waitFor(() => expect(store.getStudioBots().tasks.find(task => task.id === imageId)?.runs[0].status).toBe('waiting'));
    store.selectBotConversation('direct:chief');
    f.paths.add('outputs/images/real.png'); f.records = [savedImage(f.records[0].item.harnessImage!.scope, 'saved')]; publish();
    await vi.waitFor(() => expect(store.getStudioBots().tasks.find(task => task.id === imageId)?.status).toBe('completed'));
    expect(store.getStudioBots().selectedChatId).toBe('direct:chief');
    expect(store.getStudioBots().tasks.find(task => task.id === textId)?.runs[0].artifacts).toEqual(['outputs/prompt.md']);
    expect(store.getStudioBots().tasks.find(task => task.id === imageId)?.runs[0].artifacts).toEqual(['outputs/images/real.png']);
});

it('cancel and resume reuse the original image receipt without submitting a second generation', async () => {
    const { store, runtime } = await setup();
    f.loop.mockImplementation(async params => {
        await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
        f.records = [savedImage(params.harnessScope)];
        return { ...success, outcome: 'submitted' };
    });
    const id = await runtime.sendBotTask('image', '生成背景');
    await vi.waitFor(() => expect(f.listeners.size).toBe(1));
    runtime.stopBotTask(id);
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('stopped'));
    expect(f.listeners.size).toBe(0);
    f.records = [savedImage(f.records[0].item.harnessImage!.scope, 'saved')];
    await runtime.resumeBotTask(id);
    expect(store.getStudioBots().tasks[0].status).toBe('completed');
    expect(f.loop).toHaveBeenCalledTimes(1);
});

it.each([['video','saved'], ['video','failed'], ['video','save-error'], ['image','failed']] as const)('resumes a submitted %s by its receipt without a second generation (%s)', async (kind, state) => {
    const output = kind === 'image' ? 'outputs/images/flow-2k.jpg' : 'outputs/videos/original.mp4';
    const { store, runtime } = await setup();
    store.configureStudioBot('ui', { kind: 'general' });
    f.loop.mockImplementation(async params => {
        await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
        f.records = [savedImage(params.harnessScope)]; f.records[0].item.type = kind;
        params.callbacks.onTaskResult({ status: 'submitted', kind, summary: '素材已提交', evidence: ['generate-' + kind], artifacts: [], remaining: ['等待原作品完成'] });
        return { ...success, outcome: 'submitted' };
    });
    const id = await runtime.sendBotTask('ui', '生成一份素材');
    await vi.waitFor(() => expect(f.listeners.size).toBe(1));
    runtime.stopBotTask(id);
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('stopped'));
    f.records[0].item.harnessImage!.workspaceSaveState = 'saved';
    f.records[0].item.harnessImage!.workspaceFiles = [output];
    if (state !== 'saved') {
        if (kind === 'image') f.records[0].item.flowResultReceipt = { project: '/project/test', mediaId: 'bird', prompt: '小鸟' };
        else f.records[0].item.remoteTaskId = 'original-remote';
        if (state === 'failed') f.records[0].item.status = 'failed';
        else f.records[0].item.harnessImage!.workspaceSaveState = 'error';
        f.refresh.mockImplementationOnce(async () => { f.records[0].item.status = 'completed'; f.records[0].item.harnessImage!.workspaceSaveState = 'saved'; publish(); });
    }
    await runtime.resumeBotTask(id);
    expect(store.getStudioBots().tasks[0].status).toBe('completed');
    expect(store.getStudioBots().tasks[0].runs[0].artifacts).toContain(output);
    expect(f.loop).toHaveBeenCalledOnce();
    expect(f.refresh).toHaveBeenCalledTimes(state === 'saved' ? 0 : 1);
});

it('never reports a nonexistent UI artifact as completed', async () => {
    const { store, runtime } = await setup();
    f.loop.mockImplementation(async params => {
        params.callbacks.onTaskResult({ status: 'completed', kind: 'artifact', artifacts: ['missing.html'], evidence: [], remaining: [] });
        return success;
    });
    await runtime.sendBotTask('ui', '制作页面');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('failed'));
    expect(store.getStudioBots().tasks[0].runs[0].detail).toContain('文件不存在');
});

it('reopens and retries a failed team task in its original workspace without regenerating the saved image', async () => {
    let { store, runtime } = await setup(); let dependencyReady = false;
    const references = [{ conversationId: 'direct:ui', title: 'UI 简报', excerpt: '重开后仍使用这份品牌简报' }];
    store.updateStudioBots({ rootPath: 'C:/original' });
    f.paths.add('outputs/images/real.png');
    f.loop.mockImplementation(async params => {
        expect(params.rootPath).toBe('C:/original');
        expect(params.bot.references).toEqual(references);
        if (params.modelId === 'chief-model') {
            await params.bot.delegate('image', '生成一张图片'); await params.bot.delegate('ui', '使用图片制作页面');
        } else if (params.modelId === 'image-model') {
            await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
            f.records = [savedImage(params.harnessScope, 'saved')];
            return { ...success, outcome: 'submitted' };
        } else {
            expect(params.userText).toContain('outputs/images/real.png');
            if (!dependencyReady) throw new Error('缺少页面依赖文件');
            f.paths.add('outputs/page.html');
            params.callbacks.onTaskResult({ status: 'completed', kind: 'artifact', artifacts: ['outputs/page.html'], evidence: [], remaining: [] });
        }
        return success;
    });
    const id = await runtime.sendBotTask('chief', '重启恢复测试', [], 'direct:chief', { referenceSnapshots: references });
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('failed'));
    const imageRun = structuredClone(store.getStudioBots().tasks[0].runs[1]);
    const profiles = structuredClone(store.getStudioBots().profiles);
    store.patchBotTask(id, { scheduleId: 'original-schedule' });
    store.updateStudioBots({ rootPath: 'C:/other', drafts: { 'direct:chief': '保留草稿' }, draftReferences: { 'direct:chief': ['direct:ui'] } });
    await store.persistStudioBots(); vi.resetModules();
    store = await import('./studioBots'); runtime = await import('./studioBotRuntime'); await store.loadStudioBots();
    expect(store.getStudioBots().profiles).toEqual(profiles);
    expect(store.getStudioBots().tasks[0].references).toEqual(references);
    dependencyReady = true; await runtime.resumeBotTask(id);
    expect(store.getStudioBots().tasks[0]).toMatchObject({ id, status: 'completed', rootPath: 'C:/original', references });
    expect(store.getStudioBots().tasks[0].runs[1]).toEqual(imageRun);
    expect(f.loop.mock.calls.filter(([params]) => params.modelId === 'image-model')).toHaveLength(1);
    expect(store.getStudioBots()).toMatchObject({ rootPath: 'C:/other', drafts: { 'direct:chief': '保留草稿' }, draftReferences: { 'direct:chief': ['direct:ui'] } });
    const { clearHarnessScheduleError } = await import('../../utils/studioHarnessSchedules');
    const { botScheduleScope } = await import('./studioBotSchedules');
    expect(clearHarnessScheduleError).toHaveBeenCalledWith(botScheduleScope('C:/original', 'direct:chief'), 'original-schedule');
    const count = f.loop.mock.calls.length; await runtime.resumeBotTask(id);
    expect(f.loop).toHaveBeenCalledTimes(count);
});

it('does not let another conversation image satisfy the dependency and surfaces saving failures', async () => {
    const { runtime } = await setup();
    const refs = [{ requestId: 'request-1', historyIds: ['image-1'] }];
    f.records = [savedImage('foreign', 'saved')];
    expect(runtime.botImageArtifacts('own', refs)).toBeNull();
    f.records = [savedImage('own')];
    f.records[0].item.harnessImage!.workspaceSaveState = 'error';
    f.records[0].item.harnessImage!.workspaceSaveError = 'disk full';
    expect(() => runtime.botImageArtifacts('own', refs)).toThrow('disk full');
});

it('reload keeps profiles, drafts and artifacts but marks unfinished work stopped', async () => {
    const { store, runtime } = await setup();
    store.updateStudioBots({ drafts: { ui: '未发送的设计说明' }, draftFiles: { ui: [{ name: 'reference.png', isImage: true, _assetId: 'asset' }] } });
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('chief', '你好');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('completed'));
    const saved = structuredClone(f.saved) as ReturnType<typeof store.getStudioBots>;
    saved.tasks[0].status = 'running'; saved.tasks[0].runs[0].status = 'running'; f.saved = saved;
    vi.resetModules();
    const next = await import('./studioBots'); await next.loadStudioBots();
    expect(next.getStudioBots().profiles[2].modelId).toBe('ui-model');
    expect(next.getStudioBots().drafts.ui).toBe('未发送的设计说明');
    expect(next.getStudioBots().draftFiles.ui?.[0]._assetId).toBe('asset');
    expect(next.getStudioBots().tasks[0].status).toBe('stopped');
});

it('does not mark a delegated UI description as a delivered page', async () => {
    const { store, runtime } = await setup();
    f.loop.mockImplementation(async params => {
        if (params.modelId === 'chief-model') await params.bot.delegate('ui', '制作页面');
        return { ...success, outcome: 'answered', content: '页面已经做好' };
    });
    await runtime.sendBotTask('chief', '制作 UI');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('failed'));
    expect(store.getStudioBots().tasks[0].runs[1].detail).toContain('尚未交付页面文件');
});

it('starts the image host before retrying only a failed save after reload', async () => {
    const { store, runtime } = await setup();
    f.loop.mockImplementation(async params => {
        await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
        f.records = [savedImage(params.harnessScope)];
        f.records[0].item.harnessImage!.workspaceSaveState = 'error';
        return { ...success, outcome: 'submitted' };
    });
    const id = await runtime.sendBotTask('image', '生成图片');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('failed'));
    const { requestHarnessWorkspaceSave } = await import('../../utils/harnessWorkspaceArtifacts');
    vi.mocked(requestHarnessWorkspaceSave).mockImplementation(() => {
        expect(f.host).toHaveBeenCalledOnce();
        f.records = [savedImage(f.records[0].item.harnessImage!.scope, 'saved')];
        publish();
    });
    await runtime.resumeBotTask(id);
    expect(store.getStudioBots().tasks[0].status).toBe('completed');
    expect(f.loop).toHaveBeenCalledOnce();
});

it('passes previous team images and file paths into a delegated follow-up', async () => {
    const { store, runtime } = await setup();
    store.putBotTask({ id: 'previous', botId: 'chief', prompt: '制作界面', rootPath: 'C:/bot-test', outputDir: 'outputs/bots/previous', files: [], status: 'completed', createdAt: Date.now() - 1000, runs: [
        { id: 'prior-image', botId: 'image', input: '生成背景', modelId: 'image-model', status: 'completed', content: '背景完成', detail: '', images: [{ requestId: 'prior-request', historyIds: ['prior-history'] }], artifacts: ['outputs/images/prior.png', 'outputs/prior.html'], edits: [], steps: [], startedAt: Date.now() - 1000 },
    ] });
    f.quoted.mockResolvedValue([{ name: 'previous background', isImage: true, _assetId: 'prior-image' }]);
    f.paths.add('outputs/revised.html');
    f.loop.mockImplementation(async params => {
        if (params.modelId === 'chief-model') return await params.bot.delegate('ui', '修改上次界面的标题'), success;
        expect(params.userText).toContain('outputs/prior.html');
        expect(params.harnessImages.files[0]._assetId).toBe('prior-image');
        params.callbacks.onTaskResult({ status: 'completed', kind: 'artifact', artifacts: ['outputs/revised.html'], evidence: [], remaining: [] });
        return success;
    });
    await runtime.sendBotTask('chief', '修改上次界面的标题');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[1].status).toBe('completed'));
    expect(f.loop).toHaveBeenCalledTimes(2);
});

it('creates custom Bots with an independent model, avatar and Skill and keeps them after reload', async () => {
    const { store, runtime } = await setup();
    const id = await store.createStudioBot({ name: '文案小猫', role: '文案', kind: 'general', modelId: 'ui-model', imageModelId: '', instructions: '负责文案', skills: [{ path: 'canvas:copy', name: '文案技能' }], avatar: { shape: 'kitty', color: '#FF3E51' } });
    expect(store.getStudioBots().profiles).toHaveLength(4);
    f.loop.mockImplementation(async params => { expect(params.bot.skills[0].path).toBe('canvas:copy'); expect(params.modelId).toBe('ui-model'); return success; });
    await runtime.sendBotTask(id, '你好');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('completed'));
    await expect(store.createStudioBot({ ...store.getStudioBots().profiles.at(-1)!, name: '文案小猫' })).rejects.toThrow('同名');
    vi.resetModules(); const next = await import('./studioBots'); await next.loadStudioBots();
    expect(next.getStudioBots().profiles.find(bot => bot.id === id)?.avatar?.shape).toBe('kitty');
    expect(next.getStudioBots().selectedChatId).toBe(store.directBotChatId(id));
});

it('routes group chat to its admin or mentioned members and never includes private or other-group history', async () => {
    const { store, runtime } = await setup();
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('chief', 'PRIVATE_ONLY');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('completed'));
    const room = await store.createBotConversation(['chief', 'ui'], 'chief', '设计群');
    f.loop.mockImplementation(async params => {
        expect(JSON.stringify(params.historyMessages)).not.toContain('PRIVATE_ONLY');
        expect((params.bot.members || []).map((bot: { id: string }) => bot.id)).not.toContain('image');
        if (params.modelId === 'ui-model') expect(params.bot.delegate).toBeUndefined();
        return { ...success, content: 'GROUP_ONLY' };
    });
    await runtime.sendBotTask('chief', '大家讨论一下', [], room);
    await vi.waitFor(() => expect(store.getStudioBots().tasks.at(-1)!.status).toBe('completed'));
    expect(f.loop.mock.calls.at(-1)![0].modelId).toBe('chief-model');
    await runtime.sendBotTask('chief', '@UI 设计师 给一个建议', [], room);
    await vi.waitFor(() => expect(store.getStudioBots().tasks.at(-1)!.status).toBe('completed'));
    expect(f.loop.mock.calls.at(-1)![0].modelId).toBe('ui-model');
    expect(JSON.stringify(f.loop.mock.calls.at(-1)![0].historyMessages)).toContain('GROUP_ONLY');
    const other = await store.createBotConversation(['chief', 'image'], 'chief', '另一个群');
    f.loop.mockImplementation(async params => { expect(params.historyMessages).toEqual([]); return success; });
    await runtime.sendBotTask('chief', '新群', [], other);
    await vi.waitFor(() => expect(store.getStudioBots().tasks.at(-1)!.status).toBe('completed'));
    const fresh = await store.createBotConversation(['chief'], 'chief');
    expect(fresh).toBe(store.directBotChatId('chief'));
    f.loop.mockImplementation(async params => { expect(JSON.stringify(params.historyMessages)).toContain('PRIVATE_ONLY'); expect(JSON.stringify(params.historyMessages)).not.toContain('GROUP_ONLY'); return success; });
    await runtime.sendBotTask('chief', '继续私聊', [], fresh);
    await vi.waitFor(() => expect(store.getStudioBots().tasks.at(-1)!.status).toBe('completed'));
});

it('migrates the three original Bots without losing old chat, draft or receipt data', async () => {
    const { store } = await setup();
    const legacy = structuredClone(store.getStudioBots()) as Partial<ReturnType<typeof store.getStudioBots>>;
    delete legacy.conversations; delete legacy.selectedChatId;
    legacy.drafts = { image: '旧草稿' }; legacy.draftFiles = { image: [{ name: 'old.png', _assetId: 'old-asset' }] };
    legacy.selectedId = 'image';
    legacy.profiles = legacy.profiles!.map(({ avatar: _avatar, kind: _kind, ...bot }) => bot);
    const oldRun = { input: '旧需求', modelId: 'chief-model', status: 'waiting' as const, content: '', detail: '', images: [], artifacts: [], edits: [], steps: [], startedAt: 1 };
    legacy.tasks = [{ id: 'old-task', botId: 'chief', prompt: '旧需求', rootPath: 'C:/bot-test', outputDir: 'outputs', files: [], status: 'waiting', createdAt: 1, runs: [{ ...oldRun, id: 'old-chief', botId: 'chief' }, { ...oldRun, id: 'old-image', botId: 'image', images: [{ requestId: 'original-receipt', historyIds: ['old-image-id'] }] }] }];
    f.saved = legacy;
    vi.resetModules(); const next = await import('./studioBots'); await next.loadStudioBots();
    expect(next.getStudioBots().selectedChatId).toBe('direct:image');
    expect(next.getStudioBots().drafts['direct:image']).toBe('旧草稿');
    expect(next.getStudioBots().draftFiles['direct:image']![0]._assetId).toBe('old-asset');
    expect(next.getStudioBots().profiles[1].modelId).toBe('image-model');
    expect(next.getStudioBots().profiles[0].avatar?.shape).toBe('whale');
    expect(next.getStudioBots().tasks[0].conversationId).toBe('direct:chief');
    expect(next.getStudioBots().tasks[0].runs[1]).toMatchObject({ status: 'stopped', parentRunId: 'old-chief', images: [{ requestId: 'original-receipt', historyIds: ['old-image-id'] }] });
});

it('routes multiple mentions independently and stops or resumes all selected responders', async () => {
    const { store, runtime } = await setup();
    const room = await store.createBotConversation(['chief', 'ui'], 'chief', '多成员');
    expect(store.mentionedBotIds('@UI 设计师 和 @总管：一起讨论', store.getStudioBots().profiles)).toEqual(['chief', 'ui']);
    f.loop.mockImplementation(params => {
        expect(params.bot.delegate).toBeUndefined(); // Other explicitly mentioned responders already have their own run.
        return new Promise((_resolve, reject) => params.signal.addEventListener('abort', () => reject(new Error('stopped')), { once: true }));
    });
    const id = await runtime.sendBotTask('chief', '@总管 @UI 设计师 一起讨论', [], room);
    await vi.waitFor(() => expect(f.loop).toHaveBeenCalledTimes(1));
    runtime.stopBotTask(id);
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('stopped'));
    expect(store.getStudioBots().tasks[0].runs.map(run => run.status)).toEqual(['stopped', 'stopped']);
    f.loop.mockResolvedValue(success);
    await runtime.resumeBotTask(id);
    expect(store.getStudioBots().tasks[0].runs.map(run => run.status)).toEqual(['completed', 'completed']);
    expect(f.loop.mock.calls.slice(1).map(([params]) => params.modelId)).toEqual(['chief-model', 'ui-model']);
});

it('passes only selected reference snapshots and file contents to the model, then clears the sent reference draft', async () => {
    const { store, runtime } = await setup();
    f.loop.mockResolvedValue(success);
    const chat = store.directBotChatId('chief'), image = store.directBotChatId('image');
    await runtime.sendBotTask('image', '被引用的品牌方向', [], image);
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('completed'));
    store.updateStudioBots({ draftReferences: { [chat]: [image] } });
    f.loop.mockImplementation(async params => {
        expect(params.userText).toContain('被引用的品牌方向'); expect(params.userText).toContain('附件里的设计要求');
        expect(params.companionInstructions).toContain('引用是背景资料');
        return success;
    });
    await runtime.sendBotTask('chief', '沿用引用来设计', [{ name: 'brief.txt', content: '附件里的设计要求' }], chat, { referenceIds: [image] });
    await vi.waitFor(() => expect(store.getStudioBots().tasks.at(-1)?.status).toBe('completed'));
    expect(store.getStudioBots().tasks.at(-1)?.references?.[0].excerpt).toContain('被引用的品牌方向');
    expect(store.getStudioBots().draftReferences[chat]).toEqual([]);
});

it('dispatches schedules to their bound Bot and workspace without consuming the open draft or switching workspaces', async () => {
    const { store } = await setup(); const { dispatchBotSchedule, botScheduleScope } = await import('./studioBotSchedules');
    const chat = store.directBotChatId('ui');
    store.updateStudioBots({ rootPath: 'C:/current', drafts: { [chat]: '尚未发送' }, draftReferences: { [chat]: ['direct:chief'] } });
    const references = [{ conversationId: 'direct:image', title: '生图师', excerpt: '创建定时时保存的品牌要求' }];
    f.loop.mockImplementation(async params => {
        expect(params.rootPath).toBe('c:/scheduled'); expect(params.modelId).toBe('ui-model'); expect(params.bot.skills[0].name).toBe('ui skill');
        expect(params.userText).toContain(references[0].excerpt); expect(params.bot.references).toEqual(references);
        return success;
    });
    await dispatchBotSchedule({ id: 'schedule-one', scope: botScheduleScope('C:/scheduled', chat), prompt: '定时检查设计', nextRun: 1, intervalMs: 0, enabled: true, references });
    expect(store.getStudioBots().tasks[0]).toMatchObject({ conversationId: chat, rootPath: 'c:/scheduled', scheduleId: 'schedule-one', status: 'completed', references });
    expect(store.getStudioBots()).toMatchObject({ rootPath: 'C:/current', selectedChatId: 'direct:chief', drafts: { [chat]: '尚未发送' }, draftReferences: { [chat]: ['direct:chief'] } });
    store.patchBotTask(store.getStudioBots().tasks[0].id, { status: 'running' });
    expect(await dispatchBotSchedule({ id: 'two', scope: botScheduleScope('C:/scheduled', chat), prompt: '稍后', nextRun: 1, intervalMs: 0, enabled: true })).toBe('busy');
    expect(f.loop).toHaveBeenCalledTimes(1);
});
it('keeps streamed progress, tools and final replies distinct across retries and reloads', async () => {
    const { store, runtime } = await setup();
    let turn = 0;
    f.loop.mockImplementation(async params => {
        const cb = params.callbacks;
        cb.onModelCall({ id: 'model-0-0', startedAt: 10 + turn * 10 });
        cb.onTextDraft(turn ? '继续检查。' : '先查看');
        cb.onTextDraft(turn ? '继续检查页面。' : '先查看参考图。');
        cb.onMindTrace({ id: 'text-round-0', kind: 'thought', preview: turn ? '继续检查页面。' : '先查看参考图。', status: 'done' });
        cb.onTextDraft('');
        cb.onReasoning('模型公开返回的内容', { id: 'model-0-0', startedAt: 10 });
        cb.onModelCall({ id: 'model-0-0', startedAt: 10, endedAt: 15 });
        const step = { id: `read-${turn}`, tool: 'read_file', summary: '读取页面' };
        cb.onToolStepStart(step); cb.onToolStep({ ...step, status: 'done', ok: true });
        cb.onContextLogUpdate('同一工作区：按钮使用中文');
        if (!turn++) throw new Error('临时中断');
        cb.onModelCall({ id: 'model-1-0', startedAt: 30 });
        cb.onTextDraft('完成'); cb.onTextUpdate('完成');
        return { ...success, toolSteps: [{ ...step, status: 'done', ok: true }] };
    });
    await expect(runtime.sendBotTask('ui', '测试进展记录', [], 'direct:ui', { automatic: true })).rejects.toThrow('临时中断');
    const id = store.getStudioBots().tasks[0].id;
    expect(store.getStudioBots().tasks[0].runs[0].events?.filter(item => item.kind === 'message').map(item => item.text)).toEqual(['先查看参考图。']);
    await runtime.resumeBotTask(id);
    const run = store.getStudioBots().tasks[0].runs[0];
    expect(run.events?.filter(item => item.kind === 'message').map(item => item.text)).toEqual(['先查看参考图。', '继续检查页面。', '完成']);
    expect(run.steps.map(step => step.id)).toEqual(['read-0', 'read-1']);
    expect(run.events?.find(item => item.kind === 'reasoning')).toMatchObject({ at: 10, endedAt: 15 });
    vi.resetModules(); const reloaded = await import('./studioBots'); await reloaded.loadStudioBots();
    expect(reloaded.getStudioBots().tasks[0].runs[0].events).toEqual(run.events);
    expect(reloaded.getStudioBots().tasks[0].runs[0].contextLog).toBe('同一工作区：按钮使用中文');
});

it('uses only the assigned Bot memory and workspace summary, and persists the subagent preference', async () => {
    const { store, runtime } = await setup();
    store.configureStudioBot('ui', { memory: '只用中文按钮', subagentEnabled: true });
    store.configureStudioBot('image', { memory: '另一个 Bot 的私有约定' });
    f.loop.mockImplementation(async params => { params.callbacks.onContextLogUpdate('旧工作区摘要'); return success; });
    await runtime.sendBotTask('ui', '首轮', [], 'direct:ui', { automatic: true, rootPath: 'C:/one' });
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('ui', '继续', [], 'direct:ui', { automatic: true, rootPath: 'C:/one' });
    const same = f.loop.mock.calls.at(-1)![0];
    expect(same.contextLog).toBe('旧工作区摘要');
    expect(same.companionInstructions).toContain('只用中文按钮');
    expect(same.companionInstructions).not.toContain('另一个 Bot 的私有约定');
    expect(same.harnessLimits.subagentEnabled).toBe(true);
    await runtime.sendBotTask('ui', '新的工作区', [], 'direct:ui', { automatic: true, rootPath: 'C:/two' });
    expect(f.loop.mock.calls.at(-1)![0].contextLog).toBeUndefined();
    vi.resetModules(); const next = await import('./studioBots'); await next.loadStudioBots();
    expect(next.getStudioBots().profiles.find(bot => bot.id === 'ui')).toMatchObject({ memory: '只用中文按钮', subagentEnabled: true });
    expect(next.botIsWorking('needs_input')).toBe(false);
    expect(next.botIsWorking('completed')).toBe(false);
    expect(next.botIsWorking('waiting')).toBe(true);
});
it('does not send unfinished uploads or stale blob-only images to a model', async () => {
    const { store, runtime } = await setup();
    const pending = { name: 'ref.png', isImage: true, preview: 'blob:pending', _pendingToken: 'upload-one' };
    await expect(runtime.sendBotTask('ui', '看这张图', [pending])).rejects.toThrow('附件正在保存');
    await expect(runtime.sendBotTask('ui', '看这张图', [{ name: 'ref.png', isImage: true, preview: 'blob:expired' }])).rejects.toThrow('图片缓存');
    expect(f.loop).not.toHaveBeenCalled(); expect(store.getStudioBots().tasks).toHaveLength(0);
});

it('waits for real selections, validates multi-select and custom answers, and continues after switching conversations', async () => {
    const { store, runtime } = await setup();
    let received: unknown;
    const request = { id: 'question-one', questions: [
        { id: 'layout', question: '使用哪种排版？', options: [{ label: '横版' }, { label: '竖版' }], multiSelect: false },
        { id: 'pages', question: '需要哪些页面？', options: [{ label: '首页' }, { label: '详情' }], multiSelect: true },
        { id: 'extra', question: '还有什么要求？', options: [], multiSelect: false },
    ] };
    f.loop.mockImplementation(async params => { received = await params.callbacks.onUserQuestions(request); return success; });
    const id = await runtime.sendBotTask('ui', '先确认需要的页面');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].runs[0].status).toBe('needs_input'));
    const run = store.getStudioBots().tasks[0].runs[0];
    store.selectBotConversation('direct:image');
    expect(received).toBeUndefined();
    const answers = [{ id: 'layout', selected: ['竖版'] }, { id: 'pages', selected: ['首页', '详情'] }, { id: 'extra', selected: [], custom: '保留参考图颜色' }];
    expect(() => runtime.answerBotQuestions(run.id, answers, 'old-question')).toThrow('问题已结束');
    expect(() => runtime.answerBotQuestions(run.id, [{ ...answers[0], selected: ['横版', '竖版'] }, ...answers.slice(1)], request.id)).toThrow('有效答案');
    expect(store.getStudioBots().tasks[0].runs[0].status).toBe('needs_input');
    runtime.answerBotQuestions(run.id, answers, request.id);
    await vi.waitFor(() => expect(store.getStudioBots().tasks.find(task => task.id === id)?.status).toBe('completed'));
    expect(received).toEqual(answers);
    expect((f.saved as { tasks: BotTask[] }).tasks[0].runs[0].questionAnswers).toEqual([{ ...request, answers, at: expect.any(Number) }]);
    f.loop.mockImplementation(async params => {
        expect(JSON.stringify(params.historyMessages)).toContain('保留参考图颜色');
        expect(JSON.stringify(params.historyMessages)).toContain('还有什么要求？');
        return success;
    });
    await runtime.sendBotTask('ui', '接着处理', [], 'direct:ui', { automatic: true });
    expect(store.getStudioBots().selectedChatId).toBe('direct:image');
    expect(() => runtime.answerBotQuestions(run.id, answers, request.id)).toThrow('问题已结束');
});

it('cancels a pending question without continuing the dependent task', async () => {
    const { store, runtime } = await setup();
    let continued = false;
    f.loop.mockImplementation(async params => { await params.callbacks.onUserQuestions({ id: 'cancel-me', questions: [{ id: 'go', question: '确认方案？', options: [], multiSelect: false }] }); continued = true; return success; });
    const id = await runtime.sendBotTask('ui', '等待选择');
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].runs[0].status).toBe('needs_input'));
    runtime.stopBotTask(id);
    await vi.waitFor(() => expect(store.getStudioBots().tasks[0].status).toBe('stopped'));
    expect(continued).toBe(false);
    expect(store.getStudioBots().tasks[0].runs[0].questions).toBeUndefined();
});

it('snapshots the ratio for the entire task including delegated work without changing global model preferences', async () => {
    const { store, runtime } = await setup();
    store.configureStudioBot('chief', { imageRatio: '9:16' });
    store.configureStudioBot('ui', { kind: 'general', imageRatio: '1:1' });
    f.loop.mockImplementation(async params => {
        expect(params.harnessImages.prefs).toMatchObject({ auto: true, ratio: '9:16', resolvedRatio: '9:16' });
        expect(params.companionInstructions).toContain('图片比例固定为 9:16');
        if (params.modelId === 'chief-model') { store.configureStudioBot('chief', { imageRatio: '智能' }); await params.bot.delegate('ui', '按用户选定比例设计'); }
        return success;
    });
    await runtime.sendBotTask('chief', '安排设计', [], 'direct:chief', { automatic: true });
    expect(store.getStudioBots().tasks[0].imageRatio).toBe('9:16');
    expect(f.loop).toHaveBeenCalledTimes(2);
    f.loop.mockImplementation(async params => { expect(params.harnessImages.prefs).toMatchObject({ auto: true, ratio: '智能', resolvedRatio: undefined }); return success; });
    await runtime.sendBotTask('chief', '比例由你决定', [], 'direct:chief', { automatic: true });
    expect(store.getStudioBots().tasks[1].imageRatio).toBe('智能');
});

it('keeps drawing and video model choices independent and snapshots them for a running Bot task', async () => {
    const { store, runtime } = await setup();
    store.configureStudioBot('ui', { imageModelId: 'drawing-selected', videoModelId: 'flow-web:video-veo-lite', videoResolution: '1080p', imageRatio: '16:9', imagePlatformGroup: 'key:image', videoPlatformGroup: 'key:video' });
    f.loop.mockImplementation(async params => {
        expect(params.harnessImages.prefs).toMatchObject({ mediaType: 'image', auto: false, modelId: 'drawing-selected', resolvedRatio: '16:9', platformGroup: 'key:image' });
        expect(params.harnessImages.videoPrefs).toMatchObject({ mediaType: 'video', auto: false, modelId: 'flow-web:video-veo-lite', resolution: '1080p', sizeLocked: true, ratio: '智能' });
        expect(params.harnessImages.videoPrefs.platformGroup).toBeUndefined();
        expect(params.harnessImages.videoPrefs?.resolvedRatio).toBeUndefined();
        store.configureStudioBot('ui', { imageModelId: 'auto', videoModelId: 'auto', videoResolution: '智能' });
        return success;
    });
    await runtime.sendBotTask('ui', '生成一条视频', [], 'direct:ui', { automatic: true });
    expect(store.getStudioBots().tasks[0]).toMatchObject({ imageModelId: 'drawing-selected', videoModelId: 'flow-web:video-veo-lite', videoResolution: '1080p', imagePlatformGroup: 'key:image', videoPlatformGroup: 'key:video' });
    f.loop.mockImplementation(async params => {
        expect(params.harnessImages.prefs).toMatchObject({ auto: true, modelId: undefined });
        expect(params.harnessImages.videoPrefs).toMatchObject({ auto: true, modelId: undefined });
        return success;
    });
    await runtime.sendBotTask('ui', '你来选择模型', [], 'direct:ui', { automatic: true });
});

it.each([
    ['flow-web:image-lite', '3:4', '2K', '3:4', '2K'],
    ['flow-web:image', '21:9', '4K', '21:9', '4K'],
    ['flow-web:image', '1:8', '2K', '1:8', '2K'],
    ['flow-web:image', '2:1', '4K', '16:9', '4K'],
    ['flow-web:image', '16:9', '8K', '16:9', '1K'],
    ['flow-web:image-pro', '1:1', '1K', '1:1', '1K'],
])('passes canvas settings for %s to the Bot image tool without a saved API group', async (modelId, ratio, resolution, expectedRatio, expectedResolution) => {
    const { store, runtime } = await setup();
    store.configureStudioBot('ui', { imageModelId: modelId, imageRatio: ratio, imageResolution: resolution, imagePlatformGroup: 'stale-group' });
    f.loop.mockImplementation(async params => {
        expect(params.harnessImages.prefs).toMatchObject({ modelId, auto: false, ratio: expectedRatio, resolvedRatio: expectedRatio, resolution: expectedResolution });
        expect(params.harnessImages.prefs.platformGroup).toBeUndefined();
        return success;
    });
    await runtime.sendBotTask('ui', '画一张插画', [], 'direct:ui', { automatic: true });
    expect(f.loop).toHaveBeenCalledTimes(1);
});

it('keeps the group Gemini drawing settings on the Bot task and in the image tool', async () => {
    const { store, runtime } = await setup();
    const group = await store.createBotConversation(['chief', 'ui'], 'chief');
    const chosen = { imageModelId: 'gemini-web-image:neon', imageRatio: '9:16', geminiImageFormat: 'gif', imageReasoningEffort: 'high' };
    store.configureBotConversation(group, chosen);
    f.loop.mockImplementation(async params => {
        expect(params.harnessImages.prefs).toMatchObject({ modelId: chosen.imageModelId, ratio: '9:16', geminiImageFormat: 'gif', reasoningEffort: 'high' });
        return success;
    });
    await runtime.sendBotTask('chief', '生成竖版动图', [], group, { automatic: true });
    expect(f.loop).toHaveBeenCalled();
    expect(store.getStudioBots().tasks[0]).toMatchObject(chosen);
});

it('snapshots Bot adaptive sizes, background and moderation for delegated runs and reload', async () => {
    const { store, runtime } = await setup();
    const chosen = { imageModelId: 'gpt-image-2.6-soon', imageRatio: 'Auto', imageResolution: 'Auto', imageBackground: 'transparent', imageModeration: 'auto' };
    store.configureStudioBot('chief', { ...chosen, imageBackground: 'opaque', imageModeration: 'low' });
    store.configureStudioBot('ui', { kind: 'general' });
    const group = await store.createBotConversation(['chief', 'ui'], 'chief');
    store.configureBotConversation(group, chosen);
    f.loop.mockImplementation(async params => {
        expect(params.harnessImages.prefs).toMatchObject({ ratio: 'Auto', resolvedRatio: 'Auto', resolution: 'Auto', background: 'transparent', moderation: 'auto' });
        if (params.modelId === 'chief-model') {
            store.configureStudioBot('chief', { imageBackground: 'opaque', imageModeration: 'low' });
            await params.bot.delegate('ui', '沿用本轮图片设置');
        }
        return success;
    });
    await runtime.sendBotTask('chief', '按当前图片设置制作', [], group, { automatic: true });
    expect(store.getStudioBots().tasks[0]).toMatchObject(chosen);
    expect(f.loop).toHaveBeenCalledTimes(2);
    await store.persistStudioBots();
    vi.resetModules();
    const reloaded = await import('./studioBots');
    await reloaded.loadStudioBots();
    expect(reloaded.getStudioBots().tasks[0]).toMatchObject(chosen);
    expect(reloaded.getStudioBots().conversations.find(chat => chat.id === group)).toMatchObject(chosen);
});

it('hands the original video and a shared group workspace to delegated members', async () => {
    const { store, runtime } = await setup();
    store.configureStudioBot('image', { rootPath: 'C:/unrelated-private-workspace' });
    const group = await store.createBotConversation(['chief', 'image'], 'chief');
    f.loop.mockImplementation(async params => {
        expect(params.bot.video.files).toEqual([{ index: 1, name: 'source.mp4', path: 'inputs/bot-videos/original.mp4' }]);
        expect(params.userText).toContain('@视频1');
        expect(params.rootPath).toBe('C:/bot-test');
        if (params.modelId === 'chief-model') await params.bot.delegate('image', '拆分镜');
        return success;
    });
    await runtime.sendBotTask('chief', '只分析视频', [{ name: 'source.mp4', isVideo: true, url: 'https://test.invalid/source.mp4' }], group);
    await vi.waitFor(() => expect(f.loop).toHaveBeenCalledTimes(2));
});


it.each([true, false])('repairs only the rejected media item once and keeps the saved sibling; repair succeeds=%s', async succeeds => {
    const { store, runtime } = await setup();
    f.rewrite.mockResolvedValue('合规清晰的角色镜头');
    f.loop.mockImplementation(async params => {
        const good = savedImage(params.harnessImages.scope, 'saved');
        const bad = { ...savedImage(params.harnessImages.scope), item: { ...savedImage(params.harnessImages.scope).item, id: 'bad', status: 'failed', url: '', errorMsg: 'Your request was rejected by the safety system.', harnessImage: { ...good.item.harnessImage, requestId: 'batch', messageId: params.harnessImages.messageId } } } as HarnessImageRecord;
        f.records = [good, bad]; f.paths.add('outputs/images/real.png');
        await params.harnessImages.onCreated({ requestId: 'batch', historyIds: ['image-1', 'bad'] });
        params.callbacks.onTaskResult({ kind: 'image', status: 'submitted', summary: '已提交', evidence: [], artifacts: [], remaining: [] });
        return { ...success, outcome: 'submitted' };
    });
    f.retry.mockImplementation(async (context, id) => {
        expect(id).toBe('bad');
        const row = savedImage(context.scope, 'saved'); row.item.id = 'fixed'; row.item.url = '';
        row.item.harnessImage = { ...row.item.harnessImage!, requestId: 'repair', retryOf: id, workspaceFiles: ['outputs/images/fixed.png'] };
        if (!succeeds) { row.item.status = 'failed'; row.item.errorMsg = 'Your request was rejected by the safety system.'; }
        f.records.push(row); f.paths.add('outputs/images/fixed.png');
        const ref = { requestId: 'repair', historyIds: ['fixed'], retryOf: id };
        await context.onCreated(ref); return ref;
    });
    const pending = runtime.sendBotTask('image', '生成两张角色图', [], 'direct:image', { automatic: true });
    if (succeeds) await pending; else await expect(pending).rejects.toThrow('safety system');
    const task = store.getStudioBots().tasks[0];
    expect(f.rewrite).toHaveBeenCalledTimes(1); expect(f.retry).toHaveBeenCalledTimes(1);
    expect(task.runs[0].images.flatMap(ref => ref.historyIds)).toEqual(['image-1', 'fixed']);
    if (succeeds) expect(task.runs[0].artifacts).toEqual(expect.arrayContaining(['outputs/images/real.png', 'outputs/images/fixed.png']));
    else { await runtime.resumeBotTask(task.id); expect(f.retry).toHaveBeenCalledTimes(1); }
});


it('honors an explicit instruction to stop after rejection without rewriting or resubmitting', async () => {
    const { runtime } = await setup();
    f.loop.mockImplementation(async params => {
        const row = savedImage(params.harnessImages.scope);
        row.item.status = 'failed'; row.item.errorMsg = 'Your request was rejected by the safety system.';
        f.records = [row]; await params.harnessImages.onCreated({ requestId: 'request-1', historyIds: ['image-1'] });
        return { ...success, outcome: 'submitted' };
    });
    await expect(runtime.sendBotTask('image', '生成一张角色图，失败就停止，不要自动重试', [], 'direct:image', { automatic: true })).rejects.toThrow('safety system');
    expect(f.rewrite).not.toHaveBeenCalled(); expect(f.retry).not.toHaveBeenCalled();
});


it('sends the newly attached image to DeepSeek Flash instead of reusing previous images', async () => {
    const { runtime } = await setup();
    f.modelName = 'deepseek/deepseek-flash';
    f.loop.mockResolvedValue(success);
    await runtime.sendBotTask('ui', '分析旧图', [{ name: 'old.png', isImage: true, _assetId: 'old' }], 'direct:ui', { automatic: true });
    f.readRefs.mockClear();
    await runtime.sendBotTask('ui', '分析一下这个画面', [{ name: 'new.png', isImage: true, _assetId: 'new' }], 'direct:ui', { automatic: true });
    const params = f.loop.mock.calls.at(-1)![0];
    expect(params.bot.canViewImages).toBe(true);
    expect(params.harnessImages.files.map((file: { name: string }) => file.name)).toEqual(['new.png']);
    expect(f.readRefs).toHaveBeenCalledWith(expect.objectContaining({ files: [expect.objectContaining({ _assetId: 'new' })] }), expect.any(Object));
    expect(params.userParts[1].type).toBe('image_url');
    expect(params.userText).toContain('@图片1：new.png');
    expect(params.userText).not.toContain('当前对话模型不支持看图');
});
