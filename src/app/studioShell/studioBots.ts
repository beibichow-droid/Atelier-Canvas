import { useSyncExternalStore } from 'react';
import type { ChatAgentToolStep, ChatLocalSkillFileEdit } from '../../types';
import type { LocalSkillTaskResult } from '../../services/localSkillAgent.service';
import type { HarnessAnswer, HarnessQuestionRequest } from '../../utils/studioHarnessInteraction';
import type { LocalSkillPermissionMode } from '../../utils/localSkillPermission';
import { readLocalSkillRecord, writeLocalSkillRecord } from '../../utils/localSkillSessionDb';
import { createFrameCoalescer } from '../../utils/frameCoalescer';
import type { StudioHomeChatAttachment } from './studioHomeChatMessages';
import type { HarnessImageReference } from './studioHarnessImages';
import type { BotAvatarLook } from './StudioBotAvatar';
import type { HarnessModelCall } from './studioHarnessProgress';
import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import type { ReasoningEffort } from '../../utils/reasoningEffort';
import type { BotMemoryState } from './studioBotMemory';
import { loadKnownLocalSkillWorkspaces, sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { migrateBotMemoryArchive } from './studioBotMemoryArchive';
import { ensureProjectMemoryHydrated } from '../../stores/projectMemoryStore';

export type BotAttachment = StudioHomeChatAttachment & Pick<ChatPanelAttachmentFile, '_pendingToken' | '_pendingEncode' | '_ephemeralPreview'>;
export function botAttachmentSnapshot(file: ChatPanelAttachmentFile): BotAttachment {
    return { name: file.name, type: file.type, size: file.size, content: file.content, isImage: file.isImage, isVideo: file.isVideo, url: file.url || file.preview, preview: file.preview, _assetId: file._assetId, _documentAssetId: file._documentAssetId, _ossRemoteUrl: file._ossRemoteUrl, _pendingToken: file._pendingToken, _pendingEncode: file._pendingEncode, _ephemeralPreview: file._ephemeralPreview };
}

type BotWebMediaSettings = { musicPrefs?: import('../../config/geminiWebMusic').GeminiMusicPreferences; geminiImageFormat?: string; imageReasoningEffort?: string; videoReasoningEffort?: string; videoRatio?: string };

export type BotProfile = BotWebMediaSettings & {
    id: string; name: string; role: string; instructions: string;
    kind?: 'chief' | 'image' | 'ui' | 'general'; avatar?: BotAvatarLook;
    modelId: string; imageModelId: string; skills: Array<{ path: string; name: string }>;
    effort?: ReasoningEffort; platformGroup?: string; imageRatio?: string; videoModelId?: string;
    imageQuality?: string; imageResolution?: string; imageBackground?: string; imageModeration?: string; imagePlatformGroup?: string; videoPlatformGroup?: string;
    videoDuration?: string; videoResolution?: string;
    memory?: string; subagentEnabled?: boolean;
    rootPath?: string; permission?: LocalSkillPermissionMode;
};
export type BotRunEvent = { id: string; kind: 'message' | 'reasoning' | 'tool'; at: number; text?: string; stepId?: string; endedAt?: number };
export type BotRunStatus = 'running' | 'waiting' | 'needs_input' | 'completed' | 'failed' | 'stopped';
export type BotRun = {
    id: string; botId: BotProfile['id']; input: string; modelId: string; status: BotRunStatus;
    formerBot?: Pick<BotProfile, 'name' | 'avatar'>;
    content: string; detail: string; images: HarnessImageReference[]; artifacts: string[];
    edits: ChatLocalSkillFileEdit[]; steps: ChatAgentToolStep[]; startedAt: number;
    result?: LocalSkillTaskResult; questions?: HarnessQuestionRequest;
    questionAnswers?: Array<HarnessQuestionRequest & { answers: HarnessAnswer[]; at: number }>;
    parentRunId?: string; phase?: 'review'; memoryContext?: string;
    events?: BotRunEvent[]; modelCalls?: HarnessModelCall[]; contextLog?: string; finishedAt?: number;
    rootPath?: string; permission?: LocalSkillPermissionMode;
};
export type BotTask = BotWebMediaSettings & {
    id: string; botId: BotProfile['id']; prompt: string; rootPath: string; outputDir: string;
    files: StudioHomeChatAttachment[]; runs: BotRun[]; status: BotRunStatus; createdAt: number;
    conversationId?: string; targetBotIds?: string[];
    references?: BotChatReference[]; scheduleId?: string; imageRatio?: string; imageModelId?: string; videoModelId?: string;
    imageQuality?: string; imageResolution?: string; imageBackground?: string; imageModeration?: string; imagePlatformGroup?: string; videoPlatformGroup?: string;
    videoDuration?: string; videoResolution?: string;
    groupContext?: Pick<BotConversation, 'announcement' | 'memory' | 'replyMode' | 'permission' | 'rootPath'>;
};
export type BotChatReference = { conversationId: string; title: string; excerpt: string };
export type BotConversation = BotWebMediaSettings & { id: string; kind: 'direct' | 'group'; title: string; memberIds: string[]; adminId: string; createdAt: number; lastOpenedAt?: number; customTitle?: boolean; archived?: boolean; pinned?: boolean; unread?: boolean; hidden?: boolean;
    announcement?: string; memory?: string; replyMode?: 'admin' | 'everyone'; rootPath?: string; permission?: LocalSkillPermissionMode; imageRatio?: string; imageModelId?: string; videoModelId?: string;
    imageQuality?: string; imageResolution?: string; imageBackground?: string; imageModeration?: string; imagePlatformGroup?: string; videoPlatformGroup?: string;
    videoDuration?: string; videoResolution?: string;
};
export type BotState = {
    ready: boolean; error: string; selectedId: BotProfile['id']; rootPath: string;
    permission: LocalSkillPermissionMode; profiles: BotProfile[]; tasks: BotTask[];
    drafts: Partial<Record<BotProfile['id'], string>>;
    draftFiles: Partial<Record<BotProfile['id'], BotAttachment[]>>;
    draftReferences: Record<string, string[]>;
    conversations: BotConversation[]; selectedChatId: string;
    primaryBotId?: string;
    memories?: BotMemoryState; workspaces?: string[]; sharedWorkspaces?: string[];
};
export const botKind = (bot: BotProfile) => bot.kind || (['chief', 'image', 'ui'].includes(bot.id) ? bot.id as 'chief' | 'image' | 'ui' : 'general');
export const directBotChatId = (id: string) => `direct:${id}`;
export const botTaskChatId = (task: BotTask) => task.conversationId || directBotChatId(task.botId);
export const botIsRunning = (status: string) => ['running', 'waiting', 'needs_input'].includes(status);
export const botIsWorking = (status: string) => status === 'running' || status === 'waiting';
export const primaryStudioBotId = () => state.primaryBotId || 'chief';
export function upsertBotRunEvent(events: BotRunEvent[] = [], event: BotRunEvent): BotRunEvent[] {
    const previous = events.find(item => item.id === event.id);
    return previous ? events.map(item => item.id === event.id ? { ...item, ...event, at: item.at } : item) : [...events, event];
}
export const BOT_DEFAULTS: BotProfile[] = [
    { id: 'chief', name: '总管', role: '拆解需求 · 分配任务', instructions: '理解需求，安排生图师与 UI 设计师完成工作，检查交付结果。简单问答直接回答。', modelId: '', imageModelId: '', skills: [] },
    { id: 'image', name: '生图师', role: '视觉创作 · 参考改图', instructions: '根据需求和参考图生成实际图片，保持主体、画风、文字和比例一致。使用已配置的生图服务。', modelId: '', imageModelId: '', skills: [] },
    { id: 'ui', name: 'UI 设计师', role: '界面设计 · 页面交付', instructions: '制作可以直接打开预览的界面。尊重参考风格与现有项目。优先交付完整 HTML/CSS/JS；用户指定 React 时沿用项目。', modelId: '', imageModelId: '', skills: [] },
];
const initialLooks = [{ shape: 'whale', color: '#4D6BFE' }, { shape: 'gumdrop', color: '#FFAF38' }, { shape: 'star', color: 'aurora' }];
BOT_DEFAULTS.forEach((bot, index) => { bot.kind = botKind(bot); bot.avatar = initialLooks[index]; });
function directChat(bot: BotProfile): BotConversation {
    return { id: directBotChatId(bot.id), kind: 'direct', title: bot.name, memberIds: [bot.id], adminId: bot.id, createdAt: Date.now() };
}
const KEY = 'studio-bots:v1';
let state: BotState = { ready: false, error: '', selectedId: 'chief', selectedChatId: directBotChatId('chief'), conversations: BOT_DEFAULTS.map(directChat), rootPath: '', permission: 'ask', profiles: structuredClone(BOT_DEFAULTS), tasks: [], drafts: {}, draftFiles: {}, draftReferences: {} };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
const stream = createFrameCoalescer(emit);
let loading: Promise<void> | undefined;
let saving = Promise.resolve();

export function recoverBotTasks(tasks: BotTask[]): BotTask[] {
    return tasks.map(task => ({ ...task,
        status: ['running', 'waiting', 'needs_input'].includes(task.status) ? 'stopped' : task.status,
        runs: task.runs.map(run => ['running', 'waiting', 'needs_input'].includes(run.status)
            ? { ...run, status: 'stopped', questions: undefined, detail: '上次任务已中断，继续时先核对已有成果。', steps: run.steps.map(step => step.status === 'running' ? { ...step, status: 'error', ok: false, meta: '执行已中断，结果待核实' } : step) }
            : run),
    }));
}
/** A Bot is a contact with one lasting chat; retain every former thread's work and unsent input. */
export function mergeBotConversations(input: BotState): BotState {
    const ids = new Map(input.conversations.map(chat => [chat.id, chat.kind === 'direct' ? directBotChatId(chat.adminId) : chat.id]));
    const drafts: BotState['drafts'] = {}, draftFiles: BotState['draftFiles'] = {}, draftReferences: BotState['draftReferences'] = {};
    for (const [id, text] of Object.entries(input.drafts)) {
        const target = ids.get(id) || id;
        if (text) drafts[target] = [drafts[target], text].filter(Boolean).join('\n\n');
    }
    for (const [id, files] of Object.entries(input.draftFiles)) {
        const target = ids.get(id) || id;
        draftFiles[target] = [...(draftFiles[target] || []), ...(files || [])];
    }
    for (const [id, references] of Object.entries(input.draftReferences || {})) {
        const target = ids.get(id) || id;
        draftReferences[target] = [...new Set([...(draftReferences[target] || []), ...references.map(ref => ids.get(ref) || ref)])].filter(ref => ref !== target);
    }
    const conversations = [...input.profiles.map(bot => {
        const old = input.conversations.filter(chat => chat.kind === 'direct' && chat.adminId === bot.id);
        const canonical = old.find(chat => chat.id === directBotChatId(bot.id));
        return { ...directChat(bot), pinned: canonical?.pinned, unread: canonical?.unread, hidden: canonical?.hidden, lastOpenedAt: canonical?.lastOpenedAt, createdAt: old.length ? Math.min(...old.map(chat => chat.createdAt)) : Date.now() };
    }), ...input.conversations.filter(chat => chat.kind === 'group')];
    return { ...input, conversations, selectedChatId: ids.get(input.selectedChatId) || input.selectedChatId, drafts, draftFiles, draftReferences,
        tasks: input.tasks.map(task => ({ ...task, conversationId: ids.get(botTaskChatId(task)) || botTaskChatId(task) })).sort((a, b) => a.createdAt - b.createdAt) };
}
export function snapshotBotReferences(ids: string[], currentChatId: string): BotChatReference[] {
    return [...new Set(ids)].filter(id => id !== currentChatId).slice(0, 4).map(id => {
        const chat = state.conversations.find(item => item.id === id);
        if (!chat || chat.archived) throw new Error('引用的对话已不存在，请移除后重试');
        const messages = state.tasks.filter(task => botTaskChatId(task) === id).slice(-8).map(task => [
            `工作区：${task.rootPath}\n用户：${task.prompt}`,
            ...task.runs.map(run => `${state.profiles.find(bot => bot.id === run.botId)?.name || run.botId}：${run.content}\n${run.detail}\n文件：${run.artifacts.join('、')}`),
        ].join('\n')).join('\n\n');
        return { conversationId: id, title: botConversationTitle(chat), excerpt: messages ? messages.slice(-12000) : '这段对话还没有已发送的消息。' };
    });
}
export function loadStudioBots(): Promise<void> {
    return loading ||= readLocalSkillRecord<Omit<BotState, 'ready' | 'error'>>(KEY).then(async saved => {
        if (saved) {
            const profiles = saved.profiles.map(profile => ({ ...BOT_DEFAULTS.find(item => item.id === profile.id), ...profile }));
            const primaryBotId = profiles.some(bot => bot.id === (saved.primaryBotId || 'chief')) ? saved.primaryBotId || 'chief' : profiles[0].id;
            const conversations = saved.conversations?.length ? [...saved.conversations] : profiles.map(directChat);
            for (const bot of profiles) if (!conversations.some(chat => chat.id === directBotChatId(bot.id))) conversations.push(directChat(bot));
            const migrateDrafts = <T,>(values: Record<string, T> = {}) => Object.fromEntries(Object.entries(values).map(([id, value]) => [saved.conversations ? id : directBotChatId(id), value]));
            const selectedChatId = saved.selectedChatId || directBotChatId(saved.selectedId || 'chief');
            const selected = conversations.find(chat => chat.id === selectedChatId && (chat.kind === 'direct' || !chat.archived)) || conversations.find(chat => chat.kind === 'direct')!;
            const next = mergeBotConversations({ ...state, ...saved, profiles, conversations, primaryBotId, selectedChatId: selected.id, selectedId: selected.adminId || selected.memberIds[0],
                drafts: migrateDrafts(saved.drafts), draftFiles: migrateDrafts(saved.draftFiles), tasks: recoverBotTasks(saved.tasks || []).map(task => ({ ...task, conversationId: botTaskChatId(task), runs: task.runs.map((run, index) => ({ ...run, parentRunId: run.parentRunId || (!task.conversationId && index ? task.runs[0].id : undefined) })) }))
            });
            if (conversations.some(chat => chat.kind === 'direct' && (chat.id !== directBotChatId(chat.adminId) || chat.archived))) {
                const backupKey = 'studio-bots:before-single-chat:v1';
                if (!await readLocalSkillRecord(backupKey)) await writeLocalSkillRecord(backupKey, saved);
                const { ready: _ready, error: _error, ...data } = next;
                await writeLocalSkillRecord(KEY, data);
            }
            state = next;
        }
        await ensureProjectMemoryHydrated();
        migrateBotMemoryArchive(state);
        state = { ...state, ready: true, error: '' }; emit();
    }).catch(error => { loading = undefined; state = { ...state, error: `无法读取 Bot 数据：${String(error)}` }; emit(); });
}
export function persistStudioBots(): Promise<void> {
    if (!state.ready) return Promise.reject(new Error('Bot 数据尚未载入'));
    const { ready: _ready, error: _error, ...data } = state;
    const snapshot = structuredClone(data);
    saving = saving.catch(() => {}).then(() => writeLocalSkillRecord(KEY, snapshot));
    return saving.catch(error => { state = { ...state, error: `Bot 保存失败：${String(error)}` }; emit(); throw error; });
}
export function getStudioBots() { return state; }
export function studioBotWorkspaceRoots(bots: BotState = state): string[] {
    const paths = [...(bots.workspaces || []), bots.rootPath, ...bots.profiles.map(bot => bot.rootPath), ...bots.conversations.map(chat => chat.rootPath), ...bots.tasks.flatMap(task => [task.rootPath, ...task.runs.map(run => run.rootPath)])];
    return paths.filter((path): path is string => !!path).filter((path, index, all) => all.findIndex(other => sameLocalSkillRoot(other, path)) === index);
}
export function registerStudioBotWorkspace(path: string): void {
    const roots = studioBotWorkspaceRoots();
    const shared = !roots.some(root => sameLocalSkillRoot(root, path)) && loadKnownLocalSkillWorkspaces(undefined, 'studio-home').some(root => sameLocalSkillRoot(root, path));
    updateStudioBots({ workspaces: [path, ...roots.filter(root => !sameLocalSkillRoot(root, path))],
        ...(shared ? { sharedWorkspaces: [path, ...(state.sharedWorkspaces || []).filter(root => !sameLocalSkillRoot(root, path))] } : {}),
    });
}
export function updateStudioBots(patch: Partial<Pick<BotState, 'selectedId' | 'selectedChatId' | 'rootPath' | 'permission' | 'drafts' | 'draftFiles' | 'draftReferences' | 'error' | 'memories' | 'workspaces' | 'sharedWorkspaces'>>) {
    state = { ...state, ...patch }; emit();
    if (state.ready) void persistStudioBots().catch(() => {});
}
export function botNameProblem(name: string, exceptId?: string): string {
    if (!name.trim() || name.trim().length > 40 || /[@\r\n]/.test(name)) return '名称为 1–40 个字符，不含 @ 或换行';
    if (state.profiles.some(bot => bot.id !== exceptId && bot.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())) return '已有同名 Bot，请换一个名称';
    return '';
}
export function configureStudioBot(id: BotProfile['id'], patch: Partial<Omit<BotProfile, 'id'>>) {
    if (patch.name !== undefined) { const problem = botNameProblem(patch.name, id); if (problem) throw new Error(problem); patch = { ...patch, name: patch.name.trim() }; }
    state = { ...state, profiles: state.profiles.map(profile => profile.id === id ? { ...profile, ...patch } : profile) };
    if (patch.memory !== undefined) migrateBotMemoryArchive(state);
    emit();
    void persistStudioBots().catch(() => {});
}
export function selectBotConversation(id: string) {
    const chat = state.conversations.find(chat => chat.id === id && !chat.archived);
    if (chat) {
        state = { ...state, conversations: state.conversations.map(item => item.id === id ? { ...item, lastOpenedAt: Date.now(), unread: false, hidden: false } : item) };
        updateStudioBots({ selectedChatId: id, selectedId: chat.adminId || chat.memberIds[0] });
    }
}
export function botConversationTitle(chat: BotConversation): string {
    return chat.kind === 'group' ? chat.customTitle === false ? chat.memberIds.map(id => state.profiles.find(bot => bot.id === id)?.name).filter(Boolean).join('、') : chat.title : `与 ${state.profiles.find(bot => bot.id === chat.adminId)?.name || chat.title} 的对话`;
}
export function botConversationTime(chat: BotConversation): number {
    return state.tasks.reduce((time, task) => botTaskChatId(task) === chat.id ? Math.max(time, task.createdAt) : time, chat.createdAt);
}
export function recentBotConversations(botId?: string): BotConversation[] {
    return state.conversations.filter(chat => !chat.archived && (!botId || chat.kind === 'direct' && chat.adminId === botId))
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || botConversationTime(b) - botConversationTime(a));
}
export function configureBotSidebar(id: string, patch: Pick<BotConversation, 'pinned' | 'unread' | 'hidden'>) {
    const chat = state.conversations.find(chat => chat.id === id && !chat.archived);
    if (!state.ready || !chat) throw new Error('对话不存在');
    if (patch.hidden && chat.kind === 'direct' && chat.adminId === primaryStudioBotId()) throw new Error('请先设置其他主 Bot');
    state = { ...state, conversations: state.conversations.map(item => item.id === id ? { ...item, ...patch } : item) };
    if (patch.hidden && state.selectedChatId === id) selectBotConversation(directBotChatId(primaryStudioBotId()));
    else { emit(); void persistStudioBots().catch(() => {}); }
}
export function setPrimaryStudioBot(id: string) {
    if (!state.ready || !state.profiles.some(bot => bot.id === id)) throw new Error('Bot 不存在');
    if (state.tasks.some(task => botIsRunning(task.status))) throw new Error('请先完成或停止当前任务');
    state = { ...state, primaryBotId: id, conversations: state.conversations.map(chat => chat.id === directBotChatId(id) ? { ...chat, hidden: false } : chat) }; emit();
    void persistStudioBots().catch(() => {});
}
export async function duplicateStudioBot(id: string): Promise<string> {
    const original = state.profiles.find(bot => bot.id === id);
    if (!original) throw new Error('Bot 不存在');
    let suffix = ' 副本', number = 2;
    while (botNameProblem(original.name.slice(0, 40 - suffix.length) + suffix)) suffix = ` 副本 ${number++}`;
    const { id: _id, memory: _memory, ...profile } = structuredClone(original);
    return createStudioBot({ ...profile, name: original.name.slice(0, 40 - suffix.length) + suffix });
}
export async function deleteBotConversation(id: string): Promise<void> {
    const chat = state.conversations.find(chat => chat.id === id);
    if (!state.ready || !chat) throw new Error('对话不存在');
    if (chat.kind === 'direct' && chat.adminId === primaryStudioBotId()) throw new Error('请先设置其他主 Bot');
    if (state.tasks.some(task => botIsRunning(task.status))) throw new Error('请先完成或停止当前任务');
    const removedBot = chat.kind === 'direct' ? state.profiles.find(bot => bot.id === chat.adminId) : undefined;
    const removedChats = new Set([id, ...state.conversations.filter(item => removedBot && item.kind === 'group' && item.memberIds.every(member => member === removedBot.id)).map(item => item.id)]);
    const previous = state;
    try {
        const strip = <T,>(values: Record<string, T>) => Object.fromEntries(Object.entries(values).filter(([key]) => !removedChats.has(key)));
        const fallback = state.conversations.find(item => item.id === directBotChatId(primaryStudioBotId()))!;
        state = { ...state, profiles: state.profiles.filter(bot => bot.id !== removedBot?.id),
            conversations: state.conversations.filter(item => !removedChats.has(item.id)).map(item => {
                if (!removedBot || !item.memberIds.includes(removedBot.id)) return item;
                const memberIds = item.memberIds.filter(member => member !== removedBot.id);
                return { ...item, memberIds, adminId: item.adminId === removedBot.id ? memberIds[0] : item.adminId };
            }),
            tasks: state.tasks.filter(task => !removedChats.has(botTaskChatId(task))).map(task => ({ ...task, runs: task.runs.map(run => removedBot && run.botId === removedBot.id ? { ...run, formerBot: { name: removedBot.name, avatar: removedBot.avatar } } : run) })),
            drafts: strip(state.drafts), draftFiles: strip(state.draftFiles), draftReferences: Object.fromEntries(Object.entries(strip(state.draftReferences)).map(([key, refs]) => [key, refs.filter(ref => !removedChats.has(ref))])),
            ...(removedChats.has(state.selectedChatId) ? { selectedChatId: fallback.id, selectedId: fallback.adminId } : {}),
        };
        await persistStudioBots(); emit();
    } catch (error) {
        state = { ...previous, error: `删除未完成：${String(error)}` }; emit(); throw error;
    }
    // Persist the removal first; missing conversations cannot dispatch queued schedules.
    try {
        const { readBotSchedules } = await import('./studioBotSchedules');
        const { runHarnessScheduleTool } = await import('../../utils/studioHarnessSchedules');
        for (const chatId of removedChats) for (const row of await readBotSchedules(chatId)) await runHarnessScheduleTool(row.scope, 'schedule_delete', { id: row.id });
    } catch (error) {
        state = { ...state, error: `对话已删除，但定时任务清理失败（不会继续执行）：${String(error)}` }; emit(); throw error;
    }
}
export async function openBotConversation(botId: string): Promise<string> {
    await loadStudioBots();
    const chat = state.conversations.find(chat => chat.id === directBotChatId(botId));
    if (!chat) throw new Error('Bot 不存在');
    selectBotConversation(chat.id); return chat.id;
}
export async function createStudioBot(profile: Omit<BotProfile, 'id'>): Promise<string> {
    if (!state.ready) throw new Error('Bot 数据尚未载入');
    const problem = botNameProblem(profile.name); if (problem) throw new Error(problem);
    const bot = { ...profile, name: profile.name.trim(), id: crypto.randomUUID() }, chat = directChat(bot);
    state = { ...state, profiles: [...state.profiles, bot], conversations: [...state.conversations, chat] }; emit();
    try { await persistStudioBots(); }
    catch (error) { state = { ...state, profiles: state.profiles.filter(item => item.id !== bot.id), conversations: state.conversations.filter(item => item.id !== chat.id) }; emit(); throw error; }
    selectBotConversation(chat.id); return bot.id;
}
export async function createBotConversation(memberIds: string[], adminId: string, title = ''): Promise<string> {
    const members = [...new Set(memberIds)].filter(id => state.profiles.some(bot => bot.id === id));
    if (!state.ready || !members.length || !members.includes(adminId)) throw new Error('请选择成员及管理员');
    if (members.length === 1) return openBotConversation(adminId);
    const chat: BotConversation = { id: crypto.randomUUID(), kind: 'group', title: title.trim() || members.map(id => state.profiles.find(bot => bot.id === id)!.name).join('、'), customTitle: !!title.trim(), memberIds: members, adminId, createdAt: Date.now() };
    state = { ...state, conversations: [...state.conversations, chat] }; emit();
    try { await persistStudioBots(); }
    catch (error) { state = { ...state, conversations: state.conversations.filter(item => item.id !== chat.id) }; emit(); throw error; }
    selectBotConversation(chat.id); return chat.id;
}
export function configureBotConversation(id: string, patch: Partial<Pick<BotConversation, 'title' | 'memberIds' | 'adminId' | 'announcement' | 'memory' | 'replyMode' | 'rootPath' | 'permission' | 'imageRatio' | 'imageModelId' | 'videoModelId' | 'imageQuality' | 'imageResolution' | 'imageBackground' | 'imageModeration' | 'geminiImageFormat' | 'imageReasoningEffort' | 'videoReasoningEffort' | 'videoRatio' | 'musicPrefs' | 'imagePlatformGroup' | 'videoPlatformGroup' | 'videoDuration' | 'videoResolution'>>) {
    if (state.tasks.some(task => botTaskChatId(task) === id && botIsRunning(task.status))) throw new Error('请先完成或停止群聊当前任务');
    const current = state.conversations.find(chat => chat.id === id);
    if (!current) throw new Error('群聊不存在');
    const members = [...new Set(patch.memberIds || current.memberIds)], admin = patch.adminId ?? current.adminId;
    if ((patch.title?.trim().length || 0) > 60 || patch.memberIds && members.length < 2 || admin && !members.includes(admin) || members.some(id => !state.profiles.some(bot => bot.id === id))) throw new Error('请选择至少两位成员，管理员须在群内，群名不超过 60 字');
    state = { ...state, conversations: state.conversations.map(chat => chat.id === id ? { ...chat, ...patch, memberIds: members,
        ...(patch.title !== undefined ? { title: patch.title.trim(), customTitle: !!patch.title.trim() } : {}) } : chat) };
    if (patch.memory !== undefined) migrateBotMemoryArchive(state);
    emit();
    void persistStudioBots().catch(() => {});
}
export function mentionedBotIds(text: string, bots: BotProfile[]): string[] {
    return bots.filter(bot => new RegExp(`@${bot.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s，。,:：;；!！?？])`, 'i').test(text)).map(bot => bot.id);
}
export function putBotTask(task: BotTask) {
    state = { ...state, tasks: state.tasks.some(item => item.id === task.id) ? state.tasks.map(item => item.id === task.id ? task : item) : [...state.tasks, task] }; emit();
}
export function patchBotTask(id: string, patch: Partial<BotTask>) {
    state = { ...state, tasks: state.tasks.map(task => task.id === id ? { ...task, ...patch } : task) }; emit();
}
export function patchBotRun(taskId: string, runId: string, patch: Partial<BotRun>, streaming = false) {
    state = { ...state, tasks: state.tasks.map(task => task.id === taskId ? { ...task, runs: task.runs.map(run => run.id === runId ? { ...run, ...patch } : run) } : task) };
    if (streaming) stream.schedule(); else { stream.cancel(); emit(); }
}
export const useStudioBots = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, getStudioBots, getStudioBots);
