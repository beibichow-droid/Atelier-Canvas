import { useSyncExternalStore } from 'react';
import { generateId } from '../../utils/helpers';
import { DEFAULT_REASONING_EFFORT } from '../../utils/reasoningEffort';
import { resolveEnhanceChatModelId } from '../../utils/promptEnhance';
import { isAntigravityModel } from '../../config/antigravityModels';
import { isCodexChatModel } from '../../utils/codexChat';
import { toastError } from '../../utils/toastStore';
import type { HarnessAnswer } from '../../utils/studioHarnessInteraction';
import type { StudioHomeLocalSkillMessage } from '../../app/studioShell/studioHomeLocalSkillMessages';
import { persistableLocalSkillMessages } from '../../app/studioShell/studioHomeLocalSkillMessages';
import { listStudioHomeChatModels } from '../../app/studioShell/studioHomeChat';
import {
    deleteWorkspaceThread, loadWorkspaceIndex, loadWorkspaceThread, resolveWorkspaceRoot,
    saveWorkspaceIndex, saveWorkspaceThread, workspaceProjectKey,
} from './workspaceHarnessPersistence';
import type { WorkspaceChatSettings, WorkspaceIndex, WorkspaceThread, WorkspaceThreadBody, WorkspaceThreadView } from './workspaceHarnessTypes';

const MAX_OPEN_TABS = 6;
const SETTINGS_LS_KEY = 'qiaodoumayi_project_workspace_chat_settings';

export type WorkspaceHarnessState = {
    projectKey: string;
    rootPath: string | null;
    loading: boolean;
    error: string;
    index: WorkspaceIndex;
    threads: Record<string, WorkspaceThreadView>;
    /** 工作区文件变化计数：Agent 写文件或一轮结束时 +1，文件栏据此重读目录。 */
    filesRevision: number;
};

type Runtime = { abort: AbortController | null; answer?: (answers: HarnessAnswer[]) => void };

function readSettings(): WorkspaceChatSettings {
    try {
        const raw = JSON.parse(localStorage.getItem(SETTINGS_LS_KEY) || '{}') as Partial<WorkspaceChatSettings>;
        return {
            modelId: String(raw.modelId || '') || resolveEnhanceChatModelId(''),
            effort: raw.effort || DEFAULT_REASONING_EFFORT,
            canvasSkillId: raw.canvasSkillId || undefined,
            skillPackageId: raw.skillPackageId || undefined,
            askMode: raw.askMode === 'direct' || raw.askMode === 'before-generation' ? raw.askMode : 'when-needed',
            platformGroup: raw.platformGroup || undefined,
            preset: raw.preset || undefined,
        };
    } catch {
        return { modelId: resolveEnhanceChatModelId(''), effort: DEFAULT_REASONING_EFFORT, askMode: 'when-needed' };
    }
}

function emptyIndex(): WorkspaceIndex {
    return { threads: [], activeId: null, settings: readSettings(), updatedAt: 0 };
}

let state: WorkspaceHarnessState = { projectKey: '', rootPath: null, loading: false, error: '', index: emptyIndex(), threads: {}, filesRevision: 0 };
const listeners = new Set<() => void>();
const runtimes = new Map<string, Runtime>();
let openRevision = 0;
let frame = 0;

function emit(): void {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    listeners.forEach(listener => listener());
}

/** 流式输出每个 token 都会改消息，订阅方每帧最多通知一次。 */
function emitSoon(): void {
    if (frame || typeof requestAnimationFrame === 'undefined') return;
    frame = requestAnimationFrame(() => { frame = 0; listeners.forEach(listener => listener()); });
}

function set(patch: Partial<WorkspaceHarnessState>, streaming = false): void {
    state = { ...state, ...patch };
    if (streaming) emitSoon(); else emit();
}

export function getWorkspaceHarness(): WorkspaceHarnessState { return state; }
export function subscribeWorkspaceHarness(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export function useWorkspaceHarness(): WorkspaceHarnessState {
    return useSyncExternalStore(subscribeWorkspaceHarness, getWorkspaceHarness, getWorkspaceHarness);
}

// —— 持久化 ——
const indexTimers = new Map<string, ReturnType<typeof setTimeout>>();
const threadTimers = new Map<string, ReturnType<typeof setTimeout>>();

function persistIndex(immediate = false): Promise<void> | void {
    const { projectKey, index } = state;
    if (!projectKey) return;
    const write = () => saveWorkspaceIndex(projectKey, { ...index, updatedAt: Date.now() })
        .catch(error => console.warn('[ProjectWorkspace] save index failed', error));
    clearTimeout(indexTimers.get(projectKey));
    indexTimers.delete(projectKey);
    if (immediate) return write();
    indexTimers.set(projectKey, setTimeout(() => { indexTimers.delete(projectKey); void write(); }, 300));
}

function threadBody(view: WorkspaceThreadView): WorkspaceThreadBody {
    return { messages: persistableLocalSkillMessages(view.messages), facts: view.facts, apiHistory: view.apiHistory, codexThreadId: view.codexThreadId, contextLog: view.contextLog, updatedAt: Date.now() };
}

function persistThread(threadId: string, immediate = false): Promise<void> | void {
    const { projectKey } = state;
    const view = state.threads[threadId];
    if (!projectKey || !view?.loaded) return;
    const write = () => saveWorkspaceThread(projectKey, threadId, threadBody(view))
        .catch(error => {
            console.warn('[ProjectWorkspace] save thread failed', error);
            toastError(`对话记录保存失败：${error instanceof Error ? error.message : String(error)}`.slice(0, 160));
        });
    const key = `${projectKey}:${threadId}`;
    clearTimeout(threadTimers.get(key));
    threadTimers.delete(key);
    if (immediate) return write();
    threadTimers.set(key, setTimeout(() => { threadTimers.delete(key); void write(); }, 800));
}

function patchIndex(patch: Partial<WorkspaceIndex>): void {
    set({ index: { ...state.index, ...patch, updatedAt: Date.now() } });
    persistIndex();
}

function patchThreadMeta(id: string, patch: Partial<WorkspaceThread>): void {
    patchIndex({ threads: state.index.threads.map(thread => (thread.id === id ? { ...thread, ...patch } : thread)) });
}

export function patchWorkspaceThread(id: string, patch: Partial<WorkspaceThreadView>, streaming = false): void {
    const current = state.threads[id];
    if (!current) return;
    set({ threads: { ...state.threads, [id]: { ...current, ...patch } } }, streaming);
}

export function patchWorkspaceMessage(threadId: string, messageId: string, patch: Partial<StudioHomeLocalSkillMessage>, streaming = false): void {
    const view = state.threads[threadId];
    if (!view) return;
    patchWorkspaceThread(threadId, { messages: view.messages.map(message => (message.id === messageId ? { ...message, ...patch } : message)) }, streaming);
}

export function bumpWorkspaceFiles(): void { set({ filesRevision: state.filesRevision + 1 }); }
export function workspaceRuntime(threadId: string): Runtime {
    const key = `${state.projectKey}:${threadId}`;
    let runtime = runtimes.get(key);
    if (!runtime) { runtime = { abort: null }; runtimes.set(key, runtime); }
    return runtime;
}
export function saveWorkspaceThreadNow(threadId: string): Promise<void> | void { return persistThread(threadId, true); }
export function scheduleWorkspaceThreadSave(threadId: string): void { void persistThread(threadId); }

// —— 项目与会话 ——
function newThread(): WorkspaceThread {
    const now = Date.now();
    return { id: `pw_${generateId()}`, title: '新对话', createdAt: now, updatedAt: now, open: true };
}

function emptyView(id: string, loaded = true): WorkspaceThreadView {
    return { id, messages: [], updatedAt: Date.now(), sending: false, statusDetail: '', loaded };
}

async function hydrateThread(id: string): Promise<void> {
    if (state.threads[id]?.loaded) return;
    const key = state.projectKey;
    const revision = openRevision;
    set({ threads: { ...state.threads, [id]: state.threads[id] ?? emptyView(id, false) } });
    const body = await loadWorkspaceThread(key, id).catch(() => undefined);
    if (revision !== openRevision || state.threads[id]?.loaded || !state.index.threads.some(thread => thread.id === id)) return;
    const current = state.threads[id];
    set({ threads: { ...state.threads, [id]: { ...(current ?? emptyView(id)), ...(body ?? {}), id, loaded: true, sending: current?.sending ?? false, statusDetail: current?.statusDetail ?? '' } } });
}

/** 打开工作台项目（与画布项目无关）：每个项目一份独立的会话列表、文件夹和画板布局。 */
export async function openWorkspaceProject(projectKey: string | null | undefined): Promise<void> {
    const key = workspaceProjectKey(projectKey);
    if (state.projectKey === key && (state.rootPath || state.loading)) return;
    const revision = ++openRevision;
    set({ projectKey: key, loading: true, error: '', rootPath: null, threads: {}, index: emptyIndex() });
    try {
        const [root, stored] = await Promise.all([resolveWorkspaceRoot(key), loadWorkspaceIndex(key)]);
        if (revision !== openRevision) return;
        const index = stored ? { ...stored, settings: { ...readSettings(), ...stored.settings } } : emptyIndex();
        if (!index.threads.some(thread => thread.open)) {
            const thread = newThread();
            index.threads = [thread, ...index.threads];
            index.activeId = thread.id;
        }
        if (!index.activeId || !index.threads.some(thread => thread.id === index.activeId && thread.open)) {
            index.activeId = index.threads.find(thread => thread.open)!.id;
        }
        set({ rootPath: root, loading: false, index });
        await hydrateThread(index.activeId!);
        if (revision === openRevision && !stored) void persistIndex(true);
    } catch (error) {
        if (revision !== openRevision) return;
        set({ loading: false, error: error instanceof Error ? error.message : String(error) });
    }
}

export function createWorkspaceThread(): void {
    const thread = newThread();
    const open = state.index.threads.filter(item => item.open);
    // 标签超出上限时收起最久没动的，会话仍在历史里。
    const overflow = open.length >= MAX_OPEN_TABS ? [...open].sort((a, b) => a.updatedAt - b.updatedAt)[0]?.id : undefined;
    set({ threads: { ...state.threads, [thread.id]: emptyView(thread.id) } });
    patchIndex({
        activeId: thread.id,
        threads: [thread, ...state.index.threads.map(item => (item.id === overflow ? { ...item, open: false } : item))],
    });
}

export function selectWorkspaceThread(id: string): void {
    if (!state.index.threads.some(thread => thread.id === id)) return;
    patchIndex({ activeId: id, threads: state.index.threads.map(thread => (thread.id === id ? { ...thread, open: true } : thread)) });
    void hydrateThread(id);
}

/** 关闭标签不删除会话；关的是当前标签时切到相邻标签，没有标签时新建一个。 */
export function closeWorkspaceThread(id: string): void {
    if (state.threads[id]?.sending) cancelWorkspaceThread(id);
    const open = state.index.threads.filter(thread => thread.open);
    const position = open.findIndex(thread => thread.id === id);
    const threads = state.index.threads.map(thread => (thread.id === id ? { ...thread, open: false } : thread));
    let activeId = state.index.activeId;
    if (activeId === id) {
        const neighbour = open[position + 1] ?? open[position - 1];
        activeId = neighbour && neighbour.id !== id ? neighbour.id : null;
    }
    if (!activeId) {
        const thread = newThread();
        threads.unshift(thread);
        activeId = thread.id;
        set({ threads: { ...state.threads, [thread.id]: emptyView(thread.id) } });
    }
    patchIndex({ threads, activeId });
    void hydrateThread(activeId);
}

export async function deleteWorkspaceThreadForever(id: string): Promise<void> {
    if (state.threads[id]?.sending) cancelWorkspaceThread(id);
    const key = state.projectKey;
    const timerKey = `${key}:${id}`;
    clearTimeout(threadTimers.get(timerKey));
    threadTimers.delete(timerKey);
    const rest = { ...state.threads };
    delete rest[id];
    set({ threads: rest });
    const remaining = state.index.threads.filter(thread => thread.id !== id);
    patchIndex({ threads: remaining });
    if (state.index.activeId === id || !remaining.some(thread => thread.open)) closeWorkspaceThread(id);
    await deleteWorkspaceThread(key, id).catch(error => toastError(error instanceof Error ? error.message : '删除失败'));
}

export function renameWorkspaceThread(id: string, title: string): void {
    const next = title.trim().slice(0, 40);
    if (next) patchThreadMeta(id, { title: next });
}

export function touchWorkspaceThread(id: string, firstUserText?: string): void {
    const thread = state.index.threads.find(item => item.id === id);
    if (!thread) return;
    const title = thread.title === '新对话' && firstUserText?.trim() ? firstUserText.trim().replace(/\s+/g, ' ').slice(0, 24) : thread.title;
    patchThreadMeta(id, { title, updatedAt: Date.now() });
}

export function setWorkspaceChatSettings(patch: Partial<WorkspaceChatSettings>): void {
    const settings = { ...state.index.settings, ...patch };
    try { localStorage.setItem(SETTINGS_LS_KEY, JSON.stringify(settings)); } catch { /* 存不下不影响本次会话 */ }
    patchIndex({ settings });
}

export function removeWorkspaceMessage(threadId: string, messageId: string): void {
    const view = state.threads[threadId];
    if (!view || view.sending) return;
    const index = view.messages.findIndex(message => message.id === messageId);
    if (index < 0) return;
    // 删用户消息时连同它的回复一起删，避免留下没有提问的回答。
    const end = view.messages[index].role === 'user' && view.messages[index + 1]?.role === 'assistant' ? index + 2 : index + 1;
    patchWorkspaceThread(threadId, { messages: [...view.messages.slice(0, index), ...view.messages.slice(end)], apiHistory: undefined, codexThreadId: undefined });
    void persistThread(threadId, true);
}

export function cancelWorkspaceThread(threadId: string): void {
    const runtime = runtimes.get(`${state.projectKey}:${threadId}`);
    runtime?.abort?.abort();
}

export function answerWorkspaceQuestions(threadId: string, answers: HarnessAnswer[]): void {
    runtimes.get(`${state.projectKey}:${threadId}`)?.answer?.(answers);
}

export function workspaceChatModels(selected?: string) {
    return listStudioHomeChatModels(selected);
}

export function resolveWorkspaceModelId(preferred: string): string {
    if (isAntigravityModel(preferred)) return preferred;
    return isCodexChatModel(preferred) && workspaceChatModels().some(item => item.id === preferred) ? preferred : resolveEnhanceChatModelId(preferred);
}
