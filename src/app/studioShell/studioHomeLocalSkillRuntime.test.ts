import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
vi.mock('../../utils/localSkillWorkspaceRecord', () => ({ persistLocalSkillWorkspaceMarker: async () => {}, schedulePersistLocalSkillWorkspaceSessions: vi.fn() }));
vi.mock('../../services/localSkillAgent.service', () => ({ runLocalSkillAgentLoop: vi.fn() }));
vi.mock('./studioHomeChat', () => ({ listStudioHomeChatModels: () => [{ id: 'codex-chat:test' }], getStudioHomeChat: () => ({ effort: 'medium' }), resolveStudioHomeApiKey: () => '' }));
import { runLocalSkillAgentLoop } from '../../services/localSkillAgent.service';
import { generateGeminiWebText } from '../workspaceBrowser/geminiWebChat';
vi.mock('../workspaceBrowser/geminiWebChat', () => ({ generateGeminiWebText: vi.fn() }));
import { bindStudioHomeLocalSkillRoot, createStudioHomeLocalSkillThread, getStudioHomeLocalSkill, sendStudioHomeLocalSkill, setStudioHomeLocalSkillModel, cancelStudioHomeLocalSkill, setStudioHomeLocalSkillPermission, setStudioHomeCanvasSkill } from './studioHomeLocalSkill';
import { answerStudioHomeLocalSkillQuestions, dispatchStudioHomeSchedule, getStudioHomeLocalSkillNavigation, setStudioHomeLocalSkillPreset } from './studioHomeLocalSkill';
import { bindConversation, conversationScopeKey } from '../../utils/conversationBinding';
import { DESIGN_ASSISTANT_PRESET, saveStudioSessionPreset } from '../../utils/sessionHarness';
import { createHarnessGoal } from '../../utils/studioHarnessGoal';
import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import { readLocalSkillRecord, writeLocalSkillRecord } from '../../utils/localSkillSessionDb';
import { archiveStudioHomeThread, getStudioHomeThreads } from './studioHomeThreads';
import { quoteStudioLocalSkillMessage, type StudioHomeLocalSkillMessage } from './studioHomeLocalSkillMessages';
import { removeStudioHomeLocalSkillMessage, resumeStudioHomeLocalSkillQueue, subscribeStudioHomeLocalSkill } from './studioHomeLocalSkill';
import { editAndForkStudioHomeLocalSkill } from './studioHomeLocalSkill';
import { getHarnessImages, observeHarnessImageHistory } from './studioHarnessImages';
vi.mock('../../utils/historySqlite', () => ({ historySqliteGetById: vi.fn(async () => null) }));

it('keeps Gemini web replies in the workspace thread without dispatching local tools', async () => {
    await bindStudioHomeLocalSkillRoot('C:/web-chat', 'web-chat');
    setStudioHomeLocalSkillModel('gemini-web:carbon');
    vi.mocked(generateGeminiWebText).mockResolvedValueOnce('网页回复');
    await sendStudioHomeLocalSkill('能收到吗');
    expect(generateGeminiWebText).toHaveBeenCalledWith(expect.objectContaining({ mode: 'carbon', prompt: expect.stringContaining('能收到吗') }));
    expect(getStudioHomeLocalSkill().messages.at(-1)).toMatchObject({ content: '网页回复', outcome: 'answered' });
    expect(runLocalSkillAgentLoop).not.toHaveBeenCalled();
});

it.each(['local', 'oss'])('edits once in a new branch, retaining the %s prefix assets and excluding every future turn', async mode => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    const rootPath = `C:/fork-${mode}`, threadId = `fork-${mode}`;
    const image = { name: 'reference.png', type: 'image/png', isImage: true, _assetId: `original-${mode}`, ...(mode === 'local' ? { content: 'data:image/png;base64,ORIGINAL' } : { _ossRemoteUrl: 'https://example.test/original.png' }) };
    const messages: StudioHomeLocalSkillMessage[] = [
        { id: 'before', role: 'user', content: '按附件工作', timestamp: 1, files: [image, { name: 'brief.txt', content: '保留缩进\n  正文' }] },
        { id: 'answer', role: 'assistant', content: '已完成第一步', timestamp: 2, toolSteps: [{ id: 'old-read', tool: 'read_file', summary: '读取原始材料', ok: true }], localSkillEdits: [{ undoId: 'original-undo', relPath: 'keep.txt', path: `${rootPath}/keep.txt`, created: true, added: 1, removed: 0 }] },
        { id: 'edit', role: 'user', content: '旧要求', timestamp: 3 },
        { id: 'future', role: 'assistant', content: '禁止泄漏的后续信息', timestamp: 4 },
    ];
    await writeLocalSkillRecord(`thread:${threadId}`, { rootPath, threadId, binding: bindConversation('studio-home', rootPath, threadId), modelId: 'codex-chat:test', preset: 'standard', permission: 'ask', messages, codexThreadId: 'old-native-thread', contextLog: '包含未来信息的压缩记录', apiHistory: [{ role: 'user', content: 'future-only' }], goal: createHarnessGoal('原目标', 2) });
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    await writeLocalSkillRecord(`result:${threadId}:answer/old-read`, '此前真实工具结果');
    await writeLocalSkillRecord(`result:${threadId}:future/future-read`, '不得复制的未来工具结果');
    const original = structuredClone(getStudioHomeLocalSkill());
    vi.mocked(runLocalSkillAgentLoop).mockReset().mockResolvedValue({ content: '分支已完成', edits: [], toolSteps: [] });
    const branch = await editAndForkStudioHomeLocalSkill('edit', '新要求', threadId);
    await vi.waitFor(() => expect(runLocalSkillAgentLoop).toHaveBeenCalledOnce());
    const args = vi.mocked(runLocalSkillAgentLoop).mock.calls[0][0];
    expect(branch).not.toBe(threadId);
    expect(args).toMatchObject({ userText: '新要求', codexThreadId: undefined, contextLog: undefined, goal: undefined });
    expect(JSON.stringify(args.apiHistory)).not.toContain('禁止泄漏');
    expect(JSON.stringify(args.apiHistory)).not.toContain('旧要求');
    expect(JSON.stringify(args.apiHistory)).toContain('保留缩进\\n  正文');
    expect(args.apiHistory?.[0]).toMatchObject({ role: 'user', content: expect.arrayContaining([{ type: 'image_url', image_url: { url: mode === 'local' ? image.content : image._ossRemoteUrl } }]) });
    expect(args.harnessImages?.files[0]).toMatchObject(image);
    expect(getStudioHomeLocalSkill().messages[1]).toMatchObject({ inherited: true });
    expect(await readLocalSkillRecord(`result:${branch}:answer/old-read`)).toBe('此前真实工具结果');
    expect(await readLocalSkillRecord(`result:${branch}:future/future-read`)).toBeUndefined();
    await vi.waitFor(() => expect(getStudioHomeLocalSkill().sending).toBe(false));
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    expect(getStudioHomeLocalSkill().messages).toEqual(original.messages);
    expect(getStudioHomeLocalSkill().codexThreadId).toBe('old-native-thread');
    vi.mocked(runLocalSkillAgentLoop).mockReset();
});

it('rejects attachment messages, stale sessions and busy sessions without creating a branch', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    await bindStudioHomeLocalSkillRoot('C:/fork-guard', 'fork-guard');
    getStudioHomeLocalSkill().messages = [{ id: 'image', role: 'user', content: '附件', files: [{ name: 'image.png', isImage: true }], timestamp: 1 }];
    await expect(editAndForkStudioHomeLocalSkill('image', '修改')).rejects.toThrow('纯文本');
    await expect(editAndForkStudioHomeLocalSkill('image', '修改', 'wrong-thread')).rejects.toThrow('已切换');
    getStudioHomeLocalSkill().sending = true;
    await expect(editAndForkStudioHomeLocalSkill('image', '修改')).rejects.toThrow('结束');
    getStudioHomeLocalSkill().sending = false;
});

it('persists prepared attachments before the model starts and keeps image bytes out of user text', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    await bindStudioHomeLocalSkillRoot('C:/attachment-send', 'attachment-send');
    setStudioHomeLocalSkillModel('codex-chat:test');
    const image = { name: 'inline.png', type: 'image/png', isImage: true, content: 'data:image/png;base64,PIXELS' } as ChatPanelAttachmentFile;
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(async args => {
        const saved = await readLocalSkillRecord<{ messages: StudioHomeLocalSkillMessage[] }>('thread:attachment-send');
        expect(saved?.messages.find(message => message.role === 'user')?.files?.[0]).toMatchObject({ name: image.name, content: image.content });
        expect(args.userText).toBe('按简报分析\n\n【附件 brief.txt】\n用户简报');
        expect(args.userParts).toContainEqual({ type: 'image_url', image_url: { url: image.content } });
        return { content: '已分析', edits: [], toolSteps: [] };
    });
    await sendStudioHomeLocalSkill('按简报分析', [image, { name: 'brief.txt', type: 'text/plain', content: '用户简报' } as ChatPanelAttachmentFile]);
    expect(getStudioHomeLocalSkill().messages.at(-1)?.content).toBe('已分析');
    expect(image).not.toHaveProperty('url');
    vi.mocked(runLocalSkillAgentLoop).mockReset();
});

it('withholds the model request when any image in a batch has only an OSS thumbnail', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    await bindStudioHomeLocalSkillRoot('C:/attachment-reject', 'attachment-reject');
    setStudioHomeLocalSkillModel('codex-chat:test');
    vi.mocked(runLocalSkillAgentLoop).mockReset();
    await sendStudioHomeLocalSkill('看这两张', [
        { name: 'valid.png', type: 'image/png', content: 'data:image/png;base64,PIXELS' } as ChatPanelAttachmentFile,
        { name: 'lost.png', type: 'image/png', url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/lost-list.webp' } as ChatPanelAttachmentFile,
    ]);
    expect(runLocalSkillAgentLoop).not.toHaveBeenCalled();
    expect(getStudioHomeLocalSkill().messages.at(-1)?.content).toContain('lost.png 无法读取');
    expect(getStudioHomeLocalSkill().sending).toBe(false);
});

it('sends a selected long saved skill to the runtime without rejecting or embedding its entire body in user text', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    const content = `开头\n${'长技能规则\n'.repeat(50000)}末尾规则`;
    localStorage.setItem('qiaodoumayi_saved_skills', JSON.stringify([{ id: 'long-skill', name: '长技能', content }]));
    await bindStudioHomeLocalSkillRoot('C:/long-skill-send', 'long-skill-send');
    setStudioHomeLocalSkillModel('codex-chat:test');
    setStudioHomeCanvasSkill('long-skill');
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValueOnce({ content: '已读取技能', edits: [], toolSteps: [] });
    try {
        await sendStudioHomeLocalSkill('按这个技能执行');
        const args = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
        expect(args.boundSkill).toMatchObject({ path: 'canvas:long-skill', content });
        expect(args.userText).toBe('按这个技能执行');
        expect(getStudioHomeLocalSkill().messages.at(-1)?.content).toBe('已读取技能');
        expect(getStudioHomeLocalSkill().sending).toBe(false);
    } finally { setStudioHomeCanvasSkill(null); vi.mocked(runLocalSkillAgentLoop).mockReset(); }
});

it('deletes a Harness message and its quotes, persists the removal and rebuilds model context without deleting generated assets', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    const rootPath = 'C:/message-delete', threadId = 'message-delete';
    const scope = conversationScopeKey('studio-home', rootPath, threadId);
    const source: StudioHomeLocalSkillMessage = { id: 'delete-source', role: 'assistant', content: '待删除的回复', timestamp: 2,
        localSkillEdits: [{ undoId: 'keep-file', relPath: 'output.txt', path: `${rootPath}/output.txt`, created: true, added: 1, removed: 0, preview: '+result' }],
        imageGenerations: [{ requestId: 'keep-generation', historyIds: ['keep-asset'] }] };
    observeHarnessImageHistory([{ id: 'keep-asset', type: 'image', status: 'completed', url: 'https://example.test/keep.png', time: '',
        harnessImage: { scope, requestId: 'keep-generation', messageId: source.id, modelId: 'test', ratio: '16:9', resolution: '2K', phase: 'running' } }], true);
    const quotedFrom = quoteStudioLocalSkillMessage(source, scope)!;
    await writeLocalSkillRecord(`thread:${threadId}`, {
        rootPath, threadId, modelId: 'codex-chat:test', permission: 'ask', messages: [
            { id: 'delete-image', role: 'user', content: '原图', timestamp: 1, files: [{ name: 'reference.png', isImage: true, url: 'https://example.test/reference.png' }] },
            source, { id: 'keep-question', role: 'user', content: '保留的问题', timestamp: 3, quotedFrom },
            { id: 'delete-error', role: 'assistant', content: '发送失败：错误记录', timestamp: 4, outcome: 'failed' },
        ],
        apiHistory: [{ role: 'assistant', content: '待删除的回复' }], contextLog: '已压缩的待删除回复', codexThreadId: 'old-native-session',
        pendingInputs: [{ id: 'pending', text: '待处理要求', files: [], quotedFrom }],
    });
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    removeStudioHomeLocalSkillMessage(source.id);
    expect(getStudioHomeLocalSkill().messages.map(message => message.id)).toEqual(['delete-image', 'keep-question', 'delete-error']);
    expect(getStudioHomeLocalSkill()).toMatchObject({ apiHistory: undefined, contextLog: undefined, codexThreadId: undefined });
    expect(getStudioHomeLocalSkill().messages[1]).toMatchObject({ content: '保留的问题', quotedFrom: undefined });
    expect(getStudioHomeLocalSkill().pendingInputs?.[0]).toMatchObject({ text: '待处理要求', quotedFrom: undefined });
    expect(getHarnessImages().find(record => record.item.id === 'keep-asset')?.item.url).toBe('https://example.test/keep.png');
    removeStudioHomeLocalSkillMessage('delete-image');
    removeStudioHomeLocalSkillMessage('delete-error');
    await vi.waitFor(async () => {
        const saved = await readLocalSkillRecord<any>(`thread:${threadId}`);
        expect(saved.messages.map((message: StudioHomeLocalSkillMessage) => message.id)).toEqual(['keep-question']);
        expect(saved).toMatchObject({ apiHistory: undefined, contextLog: undefined, codexThreadId: undefined });
    });
    expect(JSON.parse(values.get('qiaodoumayi_studio_home_local_skill')!).byRoot[threadId].messages).toHaveLength(1);
    createStudioHomeLocalSkillThread(rootPath);
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ content: '继续成功', outcome: 'answered', edits: [], toolSteps: [] });
    await sendStudioHomeLocalSkill('继续讨论');
    const args = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
    expect(args.apiHistory).toBeUndefined();
    expect(args.contextLog).toBeUndefined();
    expect(args.codexThreadId).toBeUndefined();
    expect(args.historyMessages.map(message => message.id)).toEqual(['keep-question']);
    expect(args.harnessImages?.files).toEqual([]);
});

it('disables Harness message deletion during generation and ignores stale ids after switching conversations', async () => {
    const rootPath = 'C:/message-delete-busy', threadId = 'message-delete-busy';
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    setStudioHomeLocalSkillModel('codex-chat:test');
    let finish!: () => void;
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ content: '完成', edits: [], toolSteps: [] }); }));
    const run = sendStudioHomeLocalSkill('正在执行');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const busy = getStudioHomeLocalSkill();
    const messageId = busy.messages[0].id;
    removeStudioHomeLocalSkillMessage(messageId);
    expect(getStudioHomeLocalSkill()).toBe(busy);
    finish(); await run;
    createStudioHomeLocalSkillThread(rootPath);
    const other = getStudioHomeLocalSkill();
    removeStudioHomeLocalSkillMessage(messageId);
    expect(getStudioHomeLocalSkill()).toBe(other);
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    removeStudioHomeLocalSkillMessage(messageId);
    expect(getStudioHomeLocalSkill().messages).toHaveLength(1);
    removeStudioHomeLocalSkillMessage(messageId);
    expect(getStudioHomeLocalSkill().messages).toHaveLength(1);
});

it('sends quoted generated images before new uploads and retains their reference numbers after reload', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    const rootPath = 'C:/quote-images', threadId = 'quote-images';
    const scope = conversationScopeKey('studio-home', rootPath, threadId);
    const source: StudioHomeLocalSkillMessage = { id: 'image-reply', role: 'assistant', content: '保留水墨风格，只改大鱼。', timestamp: 1,
        imageGenerations: [{ requestId: 'quote-generation', historyIds: ['quote-image'] }] };
    observeHarnessImageHistory([{ id: 'quote-image', type: 'image', status: 'completed', url: 'https://example.test/generated.png', time: '',
        harnessImage: { scope, requestId: 'quote-generation', messageId: source.id, modelId: 'test', ratio: '16:9', resolution: '2K', phase: 'running' } }], true);
    await writeLocalSkillRecord(`thread:${threadId}`, { rootPath, threadId, modelId: 'codex-chat:test', permission: 'ask', messages: [
        { id: 'old-upload', role: 'user', content: '原始参考', timestamp: 0, files: [{ name: 'old.png', isImage: true, url: 'https://example.test/old.png' }] }, source,
    ] });
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(async () => {
        const saved = await readLocalSkillRecord<{ messages: StudioHomeLocalSkillMessage[] }>(`thread:${threadId}`);
        expect(saved?.messages.find(message => message.quotedFrom)?.quotedFrom?.files?.[0].url).toBe('https://example.test/generated.png');
        return { content: '已按图修改', edits: [], toolSteps: [] };
    });
    await sendStudioHomeLocalSkill('把大鱼改成鲨鱼', [{ name: 'extra.png', isImage: true, url: 'https://example.test/extra.png' } as ChatPanelAttachmentFile], threadId,
        { quotedFrom: quoteStudioLocalSkillMessage(source)! });
    const args = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
    expect(args.userParts?.filter(part => part.type === 'image_url')).toEqual([
        { type: 'image_url', image_url: { url: 'https://example.test/generated.png' } },
        { type: 'image_url', image_url: { url: 'https://example.test/extra.png' } },
    ]);
    expect(args.harnessImages?.files.map(file => file.url)).toEqual(['https://example.test/generated.png', 'https://example.test/extra.png']);
    expect(args.userText).toContain('参考图 1');
    const sent = getStudioHomeLocalSkill().messages.at(-2)!;
    expect(sent.files).toHaveLength(1);
    expect(sent.quotedFrom?.files?.[0].url).toBe('https://example.test/generated.png');
    await vi.waitFor(async () => expect((await readLocalSkillRecord<{ messages: StudioHomeLocalSkillMessage[] }>(`thread:${threadId}`))?.messages.at(-2)?.quotedFrom?.files).toEqual(sent.quotedFrom?.files));
    createStudioHomeLocalSkillThread(rootPath);
    await bindStudioHomeLocalSkillRoot(rootPath, threadId);
    await sendStudioHomeLocalSkill('再改得凶一点');
    const next = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
    expect(next.harnessImages?.files).toEqual(args.harnessImages?.files);
    expect(next.harnessImages?.referenceMessageId).toBe(sent.id);
});

it('sends and persists a full reply quote through the model text, media parts and history fallback', async () => {
    const source: StudioHomeLocalSkillMessage = { id: 'quoted-reply', role: 'assistant', content: '保留布局\n只改中央公园', timestamp: 1 };
    await writeLocalSkillRecord('thread:quote-owner', { rootPath: 'C:/quote-test', threadId: 'quote-owner', modelId: 'codex-chat:test', permission: 'ask', messages: [source] });
    await bindStudioHomeLocalSkillRoot('C:/quote-test', 'quote-owner');
    const quotedFrom = quoteStudioLocalSkillMessage(source)!;
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ content: '已修改文案', edits: [], toolSteps: [] });
    await sendStudioHomeLocalSkill('把这段改得简短', [], 'quote-owner', { quotedFrom });
    const args = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
    expect(args.userText).toContain('> 保留布局\n> 只改中央公园');
    expect(args.userText).toContain('【提问】\n把这段改得简短');
    expect(args.userParts).toContainEqual({ type: 'text', text: args.userText });
    expect(getStudioHomeLocalSkill().messages.at(-2)).toMatchObject({ content: '把这段改得简短', quotedFrom });
    await vi.waitFor(async () => expect((await readLocalSkillRecord<{ messages: StudioHomeLocalSkillMessage[] }>('thread:quote-owner'))?.messages.at(-2)?.quotedFrom).toEqual(quotedFrom));
    await sendStudioHomeLocalSkill('继续精简');
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].historyMessages?.find(message => message.role === 'user')?.content).toContain('> 只改中央公园');
    createStudioHomeLocalSkillThread('C:/quote-test');
    vi.mocked(runLocalSkillAgentLoop).mockClear();
    await sendStudioHomeLocalSkill('不能带入别的对话', [], getStudioHomeLocalSkill().threadId, { quotedFrom });
    expect(runLocalSkillAgentLoop).not.toHaveBeenCalled();
    expect(getStudioHomeLocalSkill().messages).toEqual([]);
});

it('retains quoted context in busy queues and recovered pending input', async () => {
    const source: StudioHomeLocalSkillMessage = { id: 'queue-source', role: 'assistant', content: '需要修改的原文', timestamp: 1 };
    const quotedFrom = quoteStudioLocalSkillMessage(source)!;
    await writeLocalSkillRecord('thread:quote-queue', { rootPath: 'C:/quote-queue', threadId: 'quote-queue', modelId: 'codex-chat:test', permission: 'ask', messages: [source] });
    await bindStudioHomeLocalSkillRoot('C:/quote-queue', 'quote-queue');
    let finish!: () => void;
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ content: '完成', edits: [], toolSteps: [] }); }));
    const first = sendStudioHomeLocalSkill('当前任务');
    await vi.waitFor(() => expect(finish).toBeDefined());
    const queued = sendStudioHomeLocalSkill('改成两句', [], 'quote-queue', { quotedFrom, interrupt: false });
    expect(getStudioHomeLocalSkill().messages.at(-1)).toMatchObject({ role: 'user', content: '改成两句', quotedFrom });
    expect(getStudioHomeLocalSkill().pendingInputs || []).toEqual([]);
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ content: '两句正文', edits: [], toolSteps: [] });
    finish();
    await first;
    await queued;
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].userText).toContain('> 需要修改的原文');
    await writeLocalSkillRecord('thread:quote-recovered', { rootPath: 'C:/quote-queue', threadId: 'quote-recovered', modelId: 'codex-chat:test', permission: 'ask', messages: [source], pendingInputs: [{ id: 'queued', text: '恢复后改成三句', files: [], quotedFrom }] });
    await bindStudioHomeLocalSkillRoot('C:/quote-queue', 'quote-recovered');
    vi.mocked(runLocalSkillAgentLoop).mockClear();
    resumeStudioHomeLocalSkillQueue();
    await vi.waitFor(() => expect(runLocalSkillAgentLoop).toHaveBeenCalledOnce());
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls[0][0].userText).toContain('> 需要修改的原文');
    await vi.waitFor(() => expect(getStudioHomeLocalSkill().sending).toBe(false));
});

it('uses design for new conversations without changing an existing or legacy conversation', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    createStudioHomeLocalSkillThread('C:/design-default');
    expect(getStudioHomeLocalSkill().preset).toBe(DESIGN_ASSISTANT_PRESET);
    const owner = getStudioHomeLocalSkill().threadId;
    const ownerRoot = getStudioHomeLocalSkill().rootPath;
    setStudioHomeLocalSkillPreset('ptc');
    saveStudioSessionPreset('minimal');
    createStudioHomeLocalSkillThread('C:/design-default');
    expect(getStudioHomeLocalSkill().preset).toBe('minimal');
    await bindStudioHomeLocalSkillRoot(ownerRoot, owner);
    expect(getStudioHomeLocalSkill().preset).toBe('ptc');
    await writeLocalSkillRecord('thread:legacy-design', { rootPath: 'C:/legacy-design', threadId: 'legacy-design', surfaceKind: 'studio-home', messages: [], modelId: 'codex-chat:test', permission: 'ask' });
    await bindStudioHomeLocalSkillRoot('C:/legacy-design', 'legacy-design');
    expect(getStudioHomeLocalSkill().preset).toBe('standard');
});

it('dispatches schedules only into their saved owner and defers active conversations', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ content: 'scheduled result', outcome: 'answered', edits: [], toolSteps: [] });
    await bindStudioHomeLocalSkillRoot('C:/schedule-owner', 'schedule-owner');
    setStudioHomeLocalSkillModel('codex-chat:test');
    await sendStudioHomeLocalSkill('save owner');
    await bindStudioHomeLocalSkillRoot('C:/other-schedule', 'schedule-other');
    const schedule = { id: 'schedule', scope: conversationScopeKey('studio-home', 'C:/schedule-owner', 'schedule-owner'), prompt: 'scheduled task', nextRun: Date.now(), enabled: true, intervalMs: 0 };
    vi.mocked(runLocalSkillAgentLoop).mockClear();
    await dispatchStudioHomeSchedule(schedule);
    expect(runLocalSkillAgentLoop).toHaveBeenLastCalledWith(expect.objectContaining({ rootPath: 'C:/schedule-owner', userText: 'scheduled task', automatic: true }));
    expect(getStudioHomeLocalSkill().threadId).toBe('schedule-other');
    archiveStudioHomeThread('schedule-owner');
    await expect(dispatchStudioHomeSchedule(schedule)).rejects.toThrow('归档');
    expect(runLocalSkillAgentLoop).toHaveBeenCalledOnce();
});

it('rejects archived or unknown target sends without modifying the current conversation or invoking the model', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    vi.mocked(runLocalSkillAgentLoop).mockClear();
    await bindStudioHomeLocalSkillRoot('C:/archive-gate', 'archived-target');
    archiveStudioHomeThread('archived-target');
    createStudioHomeLocalSkillThread('C:/archive-gate');
    const current = getStudioHomeLocalSkill();
    await sendStudioHomeLocalSkill('不得继续已归档任务', [], 'archived-target');
    await sendStudioHomeLocalSkill('不得误发到当前对话', [], 'unknown-target');
    expect(getStudioHomeLocalSkill()).toBe(current);
    expect(runLocalSkillAgentLoop).not.toHaveBeenCalled();
    archiveStudioHomeThread(current.threadId);
    await sendStudioHomeLocalSkill('/goal 不得在归档会话新建目标');
    expect(getStudioHomeLocalSkill()).toBe(current);
    expect(runLocalSkillAgentLoop).not.toHaveBeenCalled();
});

it('continues in background, routes queued input to its own thread and retains multimodal checkpoints', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    const runs: Array<Parameters<typeof runLocalSkillAgentLoop>[0]> = [];
    const finish: Array<() => void> = [];
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(args => {
        runs.push(args);
        return new Promise(resolve => finish.push(() => resolve({ content: `done ${runs.length}`, edits: [], toolSteps: [] })));
    });
    await bindStudioHomeLocalSkillRoot('C:/runtime-test', 'first');
    setStudioHomeLocalSkillModel('codex-chat:test');
    const first = sendStudioHomeLocalSkill('按图编写', [{ name: 'reference.png', isImage: true, preview: 'data:image/png;base64,dGVzdA==' } as ChatPanelAttachmentFile]);
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    const navigation = getStudioHomeLocalSkillNavigation();
    for (let index = 0; index < 100; index++) runs[0].callbacks.onTextDraft!(`流式消息 ${index}`);
    expect(getStudioHomeLocalSkill().messages.at(-1)?.content).toBe('流式消息 99');
    expect(getStudioHomeLocalSkillNavigation()).toBe(navigation);
    expect(runs[0].userParts).toContainEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,dGVzdA==' } });
    const history = [{ role: 'user' as const, content: runs[0].userParts! }, { role: 'assistant' as const, content: '已读取参考图' }];
    await runs[0].callbacks.onCheckpoint!(history);
    await runs[0].onCodexThread!('native-first');
    const queued = sendStudioHomeLocalSkill('再改为蓝色');
    expect(getStudioHomeLocalSkill().queuedCount).toBe(0);
    expect(getStudioHomeLocalSkill().messages.some(message => message.role === 'user' && message.content === '再改为蓝色')).toBe(true);
    expect(runs[0].signal?.aborted).toBe(false);
    createStudioHomeLocalSkillThread('C:/runtime-test');
    expect(getStudioHomeLocalSkillNavigation()).not.toBe(navigation);
    expect(getStudioHomeLocalSkillNavigation().threadId).toBe(getStudioHomeLocalSkill().threadId);
    expect(getStudioHomeLocalSkill().codexThreadId).toBeUndefined();
    expect(runs[0].signal?.aborted).toBe(false);
    runs[0].callbacks.onTextDraft!('后台进展');
    expect(getStudioHomeLocalSkill().messages).toEqual([]);
    finish[0]();
    await first;
    await vi.waitFor(() => expect(runs).toHaveLength(2));
    expect(runs[1].apiHistory).toEqual(history);
    expect(runs[1].codexThreadId).toBe('native-first');
    expect(runs[1].userText).toBe('再改为蓝色');
    expect(runs[1].harnessImages?.files).toEqual(runs[0].harnessImages?.files);
    expect(runs[1].harnessImages?.referenceMessageId).toBe(runs[0].harnessImages?.referenceMessageId);
    await bindStudioHomeLocalSkillRoot('C:/runtime-test', 'first');
    expect(getStudioHomeLocalSkill().sending).toBe(true);
    cancelStudioHomeLocalSkill();
    expect(runs[1].signal?.aborted).toBe(true);
    finish[1]();
    await queued;
    const saved = await readLocalSkillRecord<{ apiHistory: unknown }>('thread:first');
    expect(saved?.apiHistory).toEqual(history);
});

it('restores image references from the owning conversation after context compaction and replaces them on new uploads', async () => {
    await writeLocalSkillRecord('thread:reference-owner', {
        rootPath: 'C:/reference-owner', threadId: 'reference-owner', surfaceKind: 'studio-home', permission: 'full', modelId: 'codex-chat:test',
        messages: [
            { id: 'upload', role: 'user', content: '参考这两张图', timestamp: 1, files: [1, 2].map(index => ({ name: `参考${index}.png`, isImage: true, _assetId: `asset-${index}`, _ossRemoteUrl: `https://example.test/ref-${index}.png` })) },
            { id: 'result', role: 'assistant', content: '已生成', timestamp: 2 },
            { id: 'follow-up', role: 'user', content: '换一下', timestamp: 3 },
        ], apiHistory: [{ role: 'user', content: '压缩后的文字摘要' }, { role: 'assistant', content: '已生成' }],
    });
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ content: '已提交', outcome: 'submitted', edits: [], toolSteps: [] });
    await bindStudioHomeLocalSkillRoot('C:/reference-owner', 'reference-owner');
    await sendStudioHomeLocalSkill('再换一个构图');
    const args = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
    expect(args.harnessImages).toMatchObject({ referenceMessageId: 'upload', files: [{ _assetId: 'asset-1', _ossRemoteUrl: 'https://example.test/ref-1.png' }, { _assetId: 'asset-2', _ossRemoteUrl: 'https://example.test/ref-2.png' }] });
    expect(getStudioHomeLocalSkill().messages.filter(message => message.role === 'user').at(-1)?.files).toEqual([]);
    await sendStudioHomeLocalSkill('改用这张', [{ name: '新参考.png', isImage: true, preview: 'data:image/png;base64,dGVzdA==' } as ChatPanelAttachmentFile]);
    await sendStudioHomeLocalSkill('继续换一下');
    const next = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
    expect(next.harnessImages?.files).toHaveLength(1);
    expect(next.harnessImages?.files[0].name).toBe('新参考.png');
    createStudioHomeLocalSkillThread('C:/reference-owner');
    setStudioHomeLocalSkillModel('codex-chat:test');
    await sendStudioHomeLocalSkill('独立的新对话');
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].harnessImages?.files).toEqual([]);
});

it('stops a background Local Skill thread and its queue without changing the active thread', async () => {
    const runs: Array<Parameters<typeof runLocalSkillAgentLoop>[0]> = [];
    const finish: Array<() => void> = [];
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(args => {
        runs.push(args);
        return new Promise(resolve => finish.push(() => resolve({ content: 'done', edits: [], toolSteps: [] })));
    });
    await bindStudioHomeLocalSkillRoot('C:/cancel-isolation', 'cancel-owner');
    setStudioHomeLocalSkillModel('codex-chat:test');
    const first = sendStudioHomeLocalSkill('后台任务');
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    const queued = sendStudioHomeLocalSkill('后台追加任务');
    expect(getStudioHomeLocalSkill().queuedCount).toBe(0);
    expect(getStudioHomeLocalSkill().messages.some(message => message.content === '后台追加任务')).toBe(true);
    expect(runs[0].signal?.aborted).toBe(false);
    createStudioHomeLocalSkillThread('C:/cancel-isolation');
    const activeId = getStudioHomeLocalSkill().threadId;
    const second = sendStudioHomeLocalSkill('当前任务');
    await vi.waitFor(() => expect(runs).toHaveLength(2));
    cancelStudioHomeLocalSkill('missing');
    expect(runs.every(run => !run.signal?.aborted)).toBe(true);
    cancelStudioHomeLocalSkill('cancel-owner');
    await queued;
    expect(runs[0].signal?.aborted).toBe(true);
    expect(runs[1].signal?.aborted).toBe(false);
    expect(getStudioHomeLocalSkill()).toMatchObject({ threadId: activeId, sending: true, queuedCount: 0 });
    finish[0]();
    await first;
    expect(runs).toHaveLength(2);
    const saved = await readLocalSkillRecord<{ queuedCount: number; pendingInputs: unknown[] }>('thread:cancel-owner');
    expect(saved).toMatchObject({ queuedCount: 0, pendingInputs: [] });
    cancelStudioHomeLocalSkill();
    expect(runs[1].signal?.aborted).toBe(true);
    finish[1]();
    await second;
});

it('recovers an interrupted step as unknown instead of silently replaying its write', async () => {
    await writeLocalSkillRecord('thread:interrupted', {
        rootPath: 'C:/runtime-test', threadId: 'interrupted', permission: 'ask', modelId: 'codex-chat:test', sending: true,
        messages: [{ id: 'a', role: 'assistant', content: '正在保存', timestamp: 1, outcome: 'running', toolSteps: [{ id: 'write', tool: 'write_file', summary: '写入', ok: true, status: 'running' }] }],
        apiHistory: [{ role: 'user', content: 'create file' }, { role: 'assistant', content: null, tool_calls: [{ id: 'write', function: { name: 'write_file', arguments: '{}' } }] }],
    });
    await bindStudioHomeLocalSkillRoot('C:/runtime-test', 'interrupted');
    expect(getStudioHomeLocalSkill().sending).toBe(false);
    expect(getStudioHomeLocalSkill().messages[0]).toMatchObject({ outcome: 'interrupted', toolSteps: [{ ok: false, status: 'error', meta: '结果未知，继续前需核实' }] });
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ content: '先核实文件', edits: [], toolSteps: [] });
    await sendStudioHomeLocalSkill('继续');
    const args = vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0];
    expect(args.apiHistory).toContainEqual(expect.objectContaining({ role: 'tool', tool_call_id: 'write', content: expect.stringContaining('结果未知') }));
});

it('stops an active turn and clears queued actions when permissions change', async () => {
    createStudioHomeLocalSkillThread('C:/runtime-permission');
    setStudioHomeLocalSkillModel('codex-chat:test');
    setStudioHomeLocalSkillPermission('full');
    let args: Parameters<typeof runLocalSkillAgentLoop>[0] | undefined;
    let finish!: () => void;
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(input => {
        args = input;
        return new Promise(resolve => { finish = () => resolve({ content: '', edits: [], toolSteps: [] }); });
    });
    const active = sendStudioHomeLocalSkill('创建文件');
    await vi.waitFor(() => expect(args).toBeDefined());
    const queued = sendStudioHomeLocalSkill('继续执行');
    setStudioHomeLocalSkillPermission('ask');
    expect(args!.signal?.aborted).toBe(true);
    expect(getStudioHomeLocalSkill()).toMatchObject({ permission: 'ask', queuedCount: 0, pendingInputs: [] });
    await queued;
    finish(); await active;
});

it('stores task delivery callbacks in the owning conversation checkpoint', async () => {
    await bindStudioHomeLocalSkillRoot('C:/runtime-delivery', 'delivery');
    setStudioHomeLocalSkillModel('codex-chat:test');
    const taskResult = { status: 'partial' as const, kind: 'artifact' as const, summary: '已生成汇报', evidence: ['read'], artifacts: ['outputs/report.docx'], remaining: ['待检查排版'] };
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(async args => {
        args.callbacks.onTaskResult?.(taskResult);
        return { content: '汇报已保存，排版待检查', outcome: 'partial', edits: [], toolSteps: [{ id: 'read', tool: 'read_file', summary: '读取汇报', ok: true }] };
    });
    await sendStudioHomeLocalSkill('制作汇报');
    expect(getStudioHomeLocalSkill().messages.at(-1)?.taskResult).toEqual(taskResult);
    await vi.waitFor(async () => {
        const saved = await readLocalSkillRecord<{ messages: Array<{ taskResult?: unknown }> }>('thread:delivery');
        expect(saved?.messages.at(-1)?.taskResult).toEqual(taskResult);
    });
});

it('starts a fresh task list for a new request and carries pending steps only when continuing the task', async () => {
    createStudioHomeLocalSkillThread('C:/runtime-plan');
    setStudioHomeLocalSkillModel('codex-chat:test');
    const plan = [{ text: '验证动画', status: 'pending' as const }];
    const checks = [{ command: 'npm test', status: 'failed' as const, exitCode: 1 }];
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(async args => {
        args.callbacks.onPlan?.(plan);
        args.callbacks.onChecks?.(checks);
        return { content: '文件已写入，验证待完成', outcome: 'partial', edits: [], toolSteps: [] };
    }).mockResolvedValue({ content: '已回答', outcome: 'answered', edits: [], toolSteps: [] });
    await sendStudioHomeLocalSkill('制作动画');
    await sendStudioHomeLocalSkill('继续');
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].plan).toEqual(plan);
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].checks).toEqual(checks);
    await sendStudioHomeLocalSkill('你好');
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].plan).toBeUndefined();
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].checks).toBeUndefined();
    expect(getStudioHomeLocalSkill().messages.at(-1)?.plan).toEqual([]);
});


it('keeps presets and waiting questions in the owning thread, with no answer from defaults', async () => {
    createStudioHomeLocalSkillThread('C:/harness-questions');
    const owner = getStudioHomeLocalSkill().threadId;
    setStudioHomeLocalSkillModel('codex-chat:test');
    setStudioHomeLocalSkillPreset('ptc');
    saveStudioSessionPreset('minimal');
    let answered = false;
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(async args => {
        const answers = await args.callbacks.onUserQuestions!({ id: 'question', questions: [{ id: 'format', question: '选什么？', options: [{ label: 'HTML' }], multiSelect: false }] }, args.signal);
        answered = true;
        expect(answers).toEqual([{ id: 'format', selected: ['HTML'] }]);
        return { content: '已回答', edits: [], toolSteps: [] };
    });
    const active = sendStudioHomeLocalSkill('需要选项');
    await vi.waitFor(() => expect(getStudioHomeLocalSkill().questions).toBeDefined());
    createStudioHomeLocalSkillThread('C:/harness-questions');
    expect(getStudioHomeLocalSkill()).toMatchObject({ preset: 'minimal', questions: undefined, goal: undefined });
    answerStudioHomeLocalSkillQuestions([{ id: 'format', selected: ['HTML'] }]);
    expect(answered).toBe(false);
    await bindStudioHomeLocalSkillRoot(getStudioHomeThreads().find(thread => thread.id === owner)!.rootPath!, owner);
    expect(getStudioHomeLocalSkill()).toMatchObject({ preset: 'ptc', questions: { id: 'question' } });
    answerStudioHomeLocalSkillQuestions([{ id: 'format', selected: [] }]);
    expect(answered).toBe(false);
    answerStudioHomeLocalSkillQuestions([{ id: 'format', selected: ['HTML'] }]);
    await active;
    expect(answered).toBe(true);
    expect(getStudioHomeLocalSkill().questions).toBeUndefined();
    saveStudioSessionPreset('standard');
});

it('interrupts first and starts queued work only after the old execution settles', async () => {
    createStudioHomeLocalSkillThread('C:/harness-interrupt');
    setStudioHomeLocalSkillModel('codex-chat:test');
    let release!: () => void;
    let firstSignal: AbortSignal | undefined;
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(args => {
        firstSignal = args.signal;
        return new Promise(resolve => { release = () => resolve({ content: 'old', edits: [], toolSteps: [] }); });
    }).mockResolvedValueOnce({ content: 'new', edits: [], toolSteps: [] });
    const old = sendStudioHomeLocalSkill('旧任务');
    await vi.waitFor(() => expect(firstSignal).toBeDefined());
    const count = vi.mocked(runLocalSkillAgentLoop).mock.calls.length;
    const next = sendStudioHomeLocalSkill('新任务', [], getStudioHomeLocalSkill().threadId, { interrupt: true });
    expect(firstSignal!.aborted).toBe(true);
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.length).toBe(count);
    release(); await old; await next;
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.length).toBe(count + 1);
    expect(getStudioHomeLocalSkill().queuedCount).toBe(0);
});

it('disarms an active persistent goal on restore and retains its preset and metrics', async () => {
    const goal = createHarnessGoal('交付页面', 4);
    const ledger = { uncachedInput: 70, cacheRead: 30, output: 20, latestPrompt: 100, cacheReported: true };
    await writeLocalSkillRecord('thread:harness-recover', { rootPath: 'C:/harness-recover', threadId: 'harness-recover', permission: 'ask', preset: 'ptc', modelId: 'codex-chat:test', sending: true, goal,
        questions: { id: 'stale', questions: [] }, messages: [{ id: 'm', role: 'assistant', timestamp: 1, content: '已执行', outcome: 'running', usageLedger: ledger, modelCalls: [{ id: 'c', startedAt: 1, endedAt: 2 }] }] });
    const count = vi.mocked(runLocalSkillAgentLoop).mock.calls.length;
    await bindStudioHomeLocalSkillRoot('C:/harness-recover', 'harness-recover');
    expect(getStudioHomeLocalSkill()).toMatchObject({ preset: 'ptc', sending: false, questions: undefined, goal: { phase: 'paused', objective: '交付页面' } });
    expect(getStudioHomeLocalSkill().messages[0].usageLedger).toEqual(ledger);
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.length).toBe(count);
});

it('continues a goal within its visible budget and pauses without starting an extra model turn', async () => {
    createStudioHomeLocalSkillThread('C:/harness-budget');
    setStudioHomeLocalSkillModel('codex-chat:test');
    const count = vi.mocked(runLocalSkillAgentLoop).mock.calls.length;
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(async args => {
        if (!args.goal) args.callbacks.onGoal?.(createHarnessGoal('完成检查', 2));
        return { content: '还需继续', outcome: 'limit', edits: [], toolSteps: [] };
    });
    await sendStudioHomeLocalSkill('持续完成检查');
    await vi.waitFor(() => expect(getStudioHomeLocalSkill()).toMatchObject({ sending: false, goal: { phase: 'paused', roundsStarted: 2 } }));
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.length).toBe(count + 2);
    expect(vi.mocked(runLocalSkillAgentLoop).mock.calls.at(-1)![0].automatic).toBe(true);
});

it('rejects a different root for an already registered session without touching its history', async () => {
    await bindStudioHomeLocalSkillRoot('C:/bound-a', 'explicit-member-a');
    const before = getStudioHomeLocalSkill();
    expect(await bindStudioHomeLocalSkillRoot('C:/bound-b', 'explicit-member-a')).toBeNull();
    expect(getStudioHomeLocalSkill()).toBe(before);
});
it('isolates concurrent workspaces, full reasoning snapshots, permission changes and late callbacks', async () => {
    const runs: Array<Parameters<typeof runLocalSkillAgentLoop>[0]> = [], finish: Array<() => void> = [];
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(args => { runs.push(args); return new Promise(resolve => finish.push(() => resolve({ content: 'answer', edits: [], toolSteps: [] }))); });
    await bindStudioHomeLocalSkillRoot('C:/parallel-a', 'parallel-a'); setStudioHomeLocalSkillModel('codex-chat:test');
    const a = sendStudioHomeLocalSkill('A任务'); await vi.waitFor(() => expect(runs).toHaveLength(1));
    const block = { id: 'model-0-0', startedAt: 1000 };
    runs[0].callbacks.onReasoning?.('first', block); runs[0].callbacks.onReasoning?.('first + second', block);
    runs[0].callbacks.onMindTrace?.({ id: 'read-1', kind: 'observe', label: '读取', status: 'running' });
    runs[0].callbacks.onModelCall?.({ ...block, endedAt: 3000 });
    expect(getStudioHomeLocalSkill().messages.at(-1)?.agentMindTrace?.map(trace => trace.id)).toEqual(['reasoning-model-0-0', 'read-1']);
    expect(getStudioHomeLocalSkill().messages.at(-1)?.agentMindTrace?.[0]).toMatchObject({ preview: 'first + second', status: 'done', endedAt: 3000 });
    await bindStudioHomeLocalSkillRoot('C:/parallel-b', 'parallel-b'); setStudioHomeLocalSkillModel('codex-chat:test');
    const b = sendStudioHomeLocalSkill('B任务'); await vi.waitFor(() => expect(runs).toHaveLength(2));
    expect(runs[0].harnessScope).not.toBe(runs[1].harnessScope);
    setStudioHomeLocalSkillPermission('full');
    expect(runs[0].signal?.aborted).toBe(false); expect(runs[1].signal?.aborted).toBe(true);
    const before = getStudioHomeLocalSkill().messages;
    runs[1].callbacks.onReasoning?.('迟到摘要', { id: 'late', startedAt: 5000 });
    runs[1].callbacks.onTextUpdate?.('迟到回复');
    await expect(runs[1].onCodexThread?.('late-native')).rejects.toMatchObject({ name: 'AbortError' });
    expect(getStudioHomeLocalSkill().messages).toBe(before); expect(getStudioHomeLocalSkill().codexThreadId).toBeUndefined();
    finish[1](); await b; finish[0](); await a;
    await bindStudioHomeLocalSkillRoot('C:/parallel-a', 'parallel-a');
    expect(getStudioHomeLocalSkill().messages.at(-1)?.agentMindTrace?.[0].preview).toBe('first + second');
    expect(getStudioHomeLocalSkill().permission).toBe('ask');
});

it('coalesces streamed text into one store notification per frame and flushes on the next real update', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    const runs: Array<Parameters<typeof runLocalSkillAgentLoop>[0]> = [];
    let finish = () => {};
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(args => {
        runs.push(args);
        return new Promise(resolve => { finish = () => resolve({ content: '完成', edits: [], toolSteps: [] }); });
    });
    await bindStudioHomeLocalSkillRoot('C:/stream-batch', 'stream-batch');
    setStudioHomeLocalSkillModel('codex-chat:test');
    const sent = sendStudioHomeLocalSkill('流式测试');
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    const listener = vi.fn();
    const unsubscribe = subscribeStudioHomeLocalSkill(listener);
    try {
        for (let index = 0; index < 200; index++) runs[0].callbacks.onTextDraft!(`片段 ${index}`);
        // Snapshot is current immediately; only the notification is deferred.
        expect(getStudioHomeLocalSkill().messages.at(-1)?.content).toBe('片段 199');
        expect(listener.mock.calls.length).toBeLessThanOrEqual(1);
        await new Promise(resolve => setTimeout(resolve, 40));
        expect(listener).toHaveBeenCalledTimes(1);
        listener.mockClear();
        finish();
        await sent;
        expect(listener).toHaveBeenCalled();
        expect(getStudioHomeLocalSkill().messages.at(-1)?.content).toBe('完成');
        expect(getStudioHomeLocalSkill().sending).toBe(false);
    } finally { unsubscribe(); vi.mocked(runLocalSkillAgentLoop).mockReset(); }
});
