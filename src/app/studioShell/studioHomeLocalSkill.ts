import { createTaskCompletionNotifier } from '../../utils/taskCompletionNotification';
import { supportsDeepSeekOfficialWebSearch } from '../../utils/deepseekAnthropicChat';
import { allowsLocalNoAuth } from '../../utils/localApiAuth';
import { bindConversation, canonicalWorkspaceRoot, conversationScopeKey, ownsConversation, type ConversationBinding } from '../../utils/conversationBinding';
import { currentHarnessImagePrefs, currentHarnessVideoPrefs, deleteHarnessImage, getHarnessImages, loadHarnessQuotedImageFiles, retryHarnessImage } from './studioHarnessImages';
import type { ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { createHarnessGoal, nextHarnessGoalRound, type HarnessGoal } from '../../utils/studioHarnessGoal';
import { normalizeHarnessFacts, type HarnessFact } from '../../utils/harnessFacts';
import { validateHarnessAnswers, type HarnessQuestionRequest, type HarnessAnswer } from '../../utils/studioHarnessInteraction';
import { contextWindowForModel } from '../../utils/harnessModelCapabilities';
import { getStudioHarnessSettings } from '../../utils/studioHarnessSettings';
import { readHarnessPluginConfig } from '../../utils/studioHarnessPlugins';
import { compactLocalSkillApiMessages, mergeLocalSkillContextLog } from '../../utils/localSkillContext';
import { getLocalSkillProcesses, localSkillProcessUrl, stopLocalSkillThreadProcesses } from '../../utils/localSkillProcesses';
import { resolveStudioComposerMedia, sendHomeGeminiWeb, studioComposerAttachmentText } from './studioHomeComposerMedia';
import { GEMINI_WEB_MODELS, geminiWebMode } from '../../config/geminiWebModels';
import { formatChatMessageWithQuote } from '../../utils/chatMessageQuote';
import { loadCanvasLibrarySkill } from '../../utils/localSkillInstructions';
import { harnessSkillPackageTurn } from '../../utils/harnessSkillPackages';
import { historySqliteGetById } from '../../utils/historySqlite';
import { deleteLocalSkillThreadRecords, readLocalSkillRecord, writeLocalSkillRecord } from '../../utils/localSkillSessionDb';
import { harnessExecutionArchive } from '../../utils/harnessExecutionArchive';
import type { LocalSkillApiMessage, LocalSkillUserPart } from '../../utils/localSkillContext';
import { useSyncExternalStore } from 'react';
import { createFrameCoalescer } from '../../utils/frameCoalescer';
import { apiConfigManager } from '../../config';
import type { ChatLocalSkillFileEdit, ChatMessage } from '../../types';
import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import { runLocalSkillAgentLoop } from '../../services/localSkillAgent.service';
import { startHarnessScheduleTimer, type HarnessSchedule } from '../../utils/studioHarnessSchedules';
import { hasRunningHarnessAgents, stopHarnessAgents } from '../../utils/studioHarnessAgents';
import { agentWorkspaceSourceId } from '../../utils/agentRuntimePermission';
import { isCodexChatModel } from '../../utils/codexChat';
import { antigravityVariant, isAntigravityModel } from '../../config/antigravityModels';
import { isMimoOfficialChatModel, isMimoOfficialUrl } from '../../utils/mimoOfficial';
import { generateId } from '../../utils/helpers';
import {
    loadLocalSkillPermission,
    localSkillPathAccess,
    saveLocalSkillPermission,
    type LocalSkillPermissionMode,
} from '../../utils/localSkillPermission';
import { loadStudioSessionPreset, presetPlugins, resolveSessionPreset } from '../../utils/sessionHarness';
import { accumulateHarnessUsage } from './studioHarnessProgress';
import { forgetLocalSkillWorkspace, isHiddenLocalSkillWorkspace, loadKnownLocalSkillWorkspaces, loadLastLocalSkillRoot, localSkillWorkspaceName, rememberLocalSkillWorkspace, sameLocalSkillRoot, type LocalSkillRootScope } from '../../utils/localSkillRoots';
import { persistLocalSkillWorkspaceMarker, schedulePersistLocalSkillWorkspaceSessions } from '../../utils/localSkillWorkspaceRecord';
import { ensureLocalSkillWorkspaceDirectory, mkdirLocalSkillPath, pickLocalSkillDirectory, readLocalSkillWrittenContent, localSkillPathExists, localSkillGeneratedFileStamp, isAbsoluteLocalPath, canUseNativeWorkspaceFs, removeLocalSkillOutputFiles, undoLocalSkillWrite, writeLocalSkillText, type LocalSkillCreatedFile } from '../../utils/localSkillWorkspace';
import { resolveEnhanceChatModelId } from '../../utils/promptEnhance';
import { toastError } from '../../utils/toastStore';
import { listStudioHomeChatModels, getStudioHomeChat, resolveStudioHomeApiKey } from './studioHomeChat';
import { persistablePreview, studioHomeMessagesForMemory } from './studioHomeChatMessages';
import { setStudioBusy } from './studioActivity';
import {
    persistableLocalSkillMessages,
    continuingHarnessWork,
    collectStudioThreadCreatedFiles,
    STUDIO_HOME_LOCAL_SKILL_LS_KEY,
    STUDIO_HOME_LOCAL_SKILL_MODEL_LS_KEY,
    toLocalSkillHistory,
    latestUserImageReferences,
    studioLocalSkillUserContent,
    type StudioHomeLocalSkillQuote,
    type StudioHomeLocalSkillMessage,
} from './studioHomeLocalSkillMessages';
import { getStudioHomeThreads, isStudioHomeConversation, localSkillThreadId, removeStudioHomeThread, renameStudioHomeThread, upsertStudioHomeThread } from './studioHomeThreads';
import { owningConversationWorkspace, threadWorkspacePath } from './studioConversationListState';
import { setStudioHomeProductMode } from './studioHomeMode';
import type { HarnessContent } from './contentLibraryTypes';
import { touchLibrarySource } from './contentLibrarySource';
import { isTeachingMode, isTeachingVisible, teachingTag } from '../../utils/teachingMode';
import { canEditHarnessMessage } from './studioHomeLocalSkillMessages';
import { ensureProjectMemoryHydrated, getProjectMemoryState } from '../../stores/projectMemoryStore';
import { captureStudioHarnessMemory } from './studioHarnessMemory';

const HOME_SCOPE: LocalSkillRootScope = 'studio-home';

type CodePreview = { path: string; relPath: string; content: string; diff?: string; previewUrl?: string; openedAt: number } | null;

type LocalSkillState = {
    rootPath: string;
    threadId: string;
    binding?: ConversationBinding;
    apiHistory?: LocalSkillApiMessage[];
    codexThreadId?: string;
    contextLog?: string;
    forkedFrom?: { threadId: string; messageId: string };
    goal?: HarnessGoal;
    /** fact_register 钉住的关键事实；分叉和新对话不继承。 */
    facts?: HarnessFact[];
    questions?: HarnessQuestionRequest;
    queuedCount?: number;
    pendingInputs?: Array<{ id: string; text: string; files: ReturnType<typeof toAttachment>[]; quotedFrom?: StudioHomeLocalSkillQuote }>;
    permission: LocalSkillPermissionMode;
    preset: string;
    /** 画布 Skill 库里选中的技能。发送时读正文，仍走 Harness 工具。 */
    canvasSkillId?: string;
    /** 选用的技能包；与 canvasSkillId 互斥，制作文件夹按会话建立。 */
    skillPackageId?: string;
    modelId: string;
    sending: boolean;
    statusDetail: string;
    messages: StudioHomeLocalSkillMessage[];
    codePreview: CodePreview;
};

type Listener = () => void;
type DiskStore = {
    activeRoot: string;
    activeThread?: string;
    byRoot: Record<string, { teaching?: boolean; messages: StudioHomeLocalSkillMessage[]; modelId: string; rootPath?: string; threadId?: string; preset?: string; canvasSkillId?: string; skillPackageId?: string; goal?: HarnessGoal; facts?: HarnessFact[]; binding?: ConversationBinding; surfaceKind?: 'studio-home' | 'canvas' }>;
};

function readLs(key: string): string {
    try {
        return String(localStorage.getItem(key) || '').trim();
    } catch {
        return '';
    }
}

function writeLs(key: string, value: string): boolean {
    try {
        if (key === STUDIO_HOME_LOCAL_SKILL_LS_KEY && isTeachingMode()) {
            const previous = readDisk(true);
            const next = JSON.parse(value) as DiskStore;
            const hidden = Object.fromEntries(Object.entries(previous.byRoot).filter(([, bucket]) => !isTeachingVisible(bucket)));
            value = JSON.stringify({ ...next, byRoot: { ...hidden, ...next.byRoot } });
        }
        localStorage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

function rootKey(path: string): string {
    return canonicalWorkspaceRoot(path);
}

function containerKey(path: string): string {
    return rootKey(owningConversationWorkspace(path, listStudioHomeLocalSkillWorkspaces()) || path);
}

function readDisk(includeHidden = false): DiskStore {
    try {
        const parsed = JSON.parse(readLs(STUDIO_HOME_LOCAL_SKILL_LS_KEY) || '{}') as Partial<DiskStore>;
        if (!includeHidden && isTeachingMode()) {
            parsed.byRoot = Object.fromEntries(Object.entries(parsed.byRoot || {}).filter(([, bucket]) => isTeachingVisible(bucket)));
            if (!Object.values(parsed.byRoot).some(bucket => bucket.threadId === parsed.activeThread)) {
                parsed.activeRoot = ''; parsed.activeThread = undefined;
            }
        }
        return {
            activeRoot: String(parsed.activeRoot || ''),
            activeThread: parsed.activeThread,
            byRoot: parsed.byRoot && typeof parsed.byRoot === 'object' ? parsed.byRoot : {},
        };
    } catch {
        return { activeRoot: '', byRoot: {} };
    }
}

function ownsDiskBucket(bucket: DiskStore['byRoot'][string] | undefined, root: string, threadId = bucket?.threadId || localSkillThreadId(root)): boolean {
    return !!bucket && isStudioHomeConversation(bucket) && (!bucket.rootPath || rootKey(bucket.rootPath) === rootKey(root))
        && (!bucket.threadId || bucket.threadId === threadId)
        && (!bucket.binding || ownsConversation({ ...bucket, rootPath: bucket.rootPath || root, threadId: bucket.threadId || threadId }, root, threadId));
}

const disk: DiskStore = typeof window === 'undefined' ? { activeRoot: '', byRoot: {} } : readDisk();
const registeredRoots = typeof window === 'undefined' ? [] : loadKnownLocalSkillWorkspaces(undefined, HOME_SCOPE);
const lastRoot = typeof window === 'undefined' ? '' : loadLastLocalSkillRoot(HOME_SCOPE) || '';
const selectedRoot = disk.activeRoot || lastRoot;
const initialCandidate = (disk.activeThread && disk.byRoot[disk.activeThread]) || disk.byRoot[rootKey(selectedRoot)];
const initialRoot = (initialCandidate && !ownsDiskBucket(initialCandidate, selectedRoot, disk.activeThread || initialCandidate.threadId))
    || (!initialCandidate && !registeredRoots.some(path => rootKey(path) === rootKey(selectedRoot)))
    ? registeredRoots.find(path => rootKey(path) === rootKey(lastRoot)) || '' : selectedRoot;
const initialBucket = ownsDiskBucket(initialCandidate, initialRoot, disk.activeThread || initialCandidate?.threadId) ? initialCandidate : undefined;

let state: LocalSkillState = {
    rootPath: initialRoot,
    threadId: initialBucket?.threadId || localSkillThreadId(initialRoot),
    permission: typeof window === 'undefined' ? 'ask' : loadLocalSkillPermission(HOME_SCOPE, rootKey(initialRoot)),
    preset: typeof window === 'undefined' ? 'standard' : resolveSessionPreset(initialBucket ? initialBucket.preset || 'standard' : loadStudioSessionPreset()).id,
    goal: initialBucket?.goal ? { ...initialBucket.goal, ...(initialBucket.goal.phase === 'active' ? { phase: 'paused' as const, blockedReason: '会话恢复后需要确认继续目标' } : {}) } : undefined,
    modelId: initialBucket?.modelId || readLs(STUDIO_HOME_LOCAL_SKILL_MODEL_LS_KEY) || resolveEnhanceChatModelId(),
    canvasSkillId: initialBucket?.canvasSkillId,
    skillPackageId: initialBucket?.skillPackageId,
    facts: normalizeHarnessFacts(initialBucket?.facts),
    sending: false,
    statusDetail: '',
    messages: initialBucket?.messages || [],
    codePreview: null,
};
const listeners = new Set<Listener>();
type QueuedInput = { id: string; text: string; files: ChatPanelAttachmentFile[]; quotedFrom?: StudioHomeLocalSkillQuote; resolve: () => void };
type Runtime = { snapshot: LocalSkillState; abort: AbortController | null; queue: QueuedInput[]; steering: QueuedInput[]; answerQuestions?: (answers: HarnessAnswer[]) => void; removed?: boolean };
const runtimes = new Map<string, Runtime>();
const cleaningRoots = new Set<string>();
let selectionRevision = 0;
function runtimeFor(snapshot = state): Runtime {
    let runtime = runtimes.get(snapshot.threadId);
    if (!runtime) {
        runtime = { snapshot, abort: null, queue: [], steering: [] };
        runtimes.set(snapshot.threadId, runtime);
    }
    runtime.steering ??= [];
    return runtime;
}
function stopRuntime(runtime?: Runtime): void {
    if (!runtime) return;
    runtime.queue.splice(0).forEach(item => item.resolve());
    runtime.steering ??= [];
    runtime.steering.splice(0).forEach(item => item.resolve());
    runtime.snapshot = { ...runtime.snapshot, queuedCount: 0, pendingInputs: [] };
    runtime.abort?.abort();
    void stopHarnessAgents(conversationScopeKey('studio-home', runtime.snapshot.rootPath, runtime.snapshot.threadId)).catch(console.error);
}
function upsertTrace<T extends { id: string }>(items: T[], item: T): T[] {
    return items.some(previous => previous.id === item.id) ? items.map(previous => previous.id === item.id ? item : previous) : [...items, item];
}
function recovered(snapshot: LocalSkillState): LocalSkillState {
    return { ...snapshot, permission: loadLocalSkillPermission(HOME_SCOPE, rootKey(snapshot.rootPath)), preset: resolveSessionPreset(snapshot.preset || 'standard').id, goal: snapshot.goal?.phase === 'active' ? { ...snapshot.goal, phase: 'paused', blockedReason: '会话恢复后需要确认继续目标' } : snapshot.goal, questions: undefined, sending: false, queuedCount: snapshot.pendingInputs?.length || 0, statusDetail: '', codePreview: null,
        messages: snapshot.messages.map(message => message.outcome === 'running' || message.toolSteps?.some(step => step.status === 'running')
            ? { ...message, outcome: 'interrupted', statusDetail: '上次运行已中断；未确认的命令或写入不会自动重跑。', codeDrafts: [], endedAt: message.endedAt || Date.now(),
                agentMindTrace: message.agentMindTrace?.map(trace => trace.status === 'running' ? { ...trace, status: 'error', endedAt: trace.endedAt || Date.now() } : trace),
                toolSteps: message.toolSteps?.map(step => step.status === 'running' ? { ...step, ok: false, status: 'error', meta: '结果未知，继续前需核实' } : step) }
            : message) };
}
function completedHistory(history?: LocalSkillApiMessage[]): LocalSkillApiMessage[] | undefined {
    if (!history) return undefined;
    const result: LocalSkillApiMessage[] = [];
    for (let index = 0; index < history.length; index++) {
        const message = history[index];
        result.push(message);
        if (message.role !== 'assistant' || !message.tool_calls?.length) continue;
        const results: LocalSkillApiMessage[] = [];
        while (history[index + 1]?.role === 'tool') results.push(history[++index]);
        for (const call of message.tool_calls) result.push(results.find(item => item.role === 'tool' && item.tool_call_id === call.id)
            || { role: 'tool', tool_call_id: call.id, content: '执行中断，结果未知。先检查实际文件或进程状态，禁止假定成功或直接重跑写入/命令。' });
    }
    return result;
}

function threadTitleFromMessages(messages: StudioHomeLocalSkillMessage[], rootPath: string): string {
    const first = messages.find((item) => item.role === 'user' && item.content.trim());
    return first?.content.trim().replace(/\s+/g, ' ').slice(0, 32) || localSkillWorkspaceName(rootPath);
}

function rememberLocalSkillThread(rootPath: string, messages: StudioHomeLocalSkillMessage[], threadId = localSkillThreadId(rootPath)): void {
    if (!rootPath) return;
    upsertStudioHomeThread({
        id: threadId,
        kind: 'local-skill',
        title: messages.length ? threadTitleFromMessages(messages, rootPath) : '新对话',
        rootPath,
        updatedAt: messages.reduce((latest, message) => Math.max(latest, message.timestamp), 0) || undefined,
    });
}

if (state.rootPath && initialBucket && !getStudioHomeThreads().some(thread => thread.id === state.threadId)) rememberLocalSkillThread(state.rootPath, state.messages, state.threadId);
for (const bucket of Object.values(disk.byRoot)) {
    if (!bucket?.rootPath || !ownsDiskBucket(bucket, bucket.rootPath)) continue;
    if (getStudioHomeThreads().some(thread => thread.id === (bucket.threadId || localSkillThreadId(bucket.rootPath!)))) continue;
    rememberLocalSkillThread(bucket.rootPath, bucket.messages || [], bucket.threadId);
}

let navigation = { threadId: state.threadId, rootPath: state.rootPath, workspaces: registeredRoots };

// Streaming text arrives once per token; listeners only need it once per frame.
const streamEmit = createFrameCoalescer(() => emit());

function emit(navigationChanged = false): void {
    streamEmit.cancel();
    if (navigationChanged) {
        const workspaces = listStudioHomeLocalSkillWorkspaces();
        const sameWorkspaces = workspaces.length === navigation.workspaces.length && workspaces.every((path, index) => path === navigation.workspaces[index]);
        if (navigation.threadId !== state.threadId || navigation.rootPath !== state.rootPath || !sameWorkspaces) {
            navigation = { threadId: state.threadId, rootPath: state.rootPath, workspaces: sameWorkspaces ? navigation.workspaces : workspaces };
        }
    }
    listeners.forEach((listener) => listener());
}

function setState(patch: Partial<LocalSkillState>): void {
    state = { ...state, ...patch };
    state.binding = bindConversation('studio-home', state.rootPath, state.threadId);
    const runtime = runtimes.get(state.threadId);
    if (runtime) runtime.snapshot = state;
    emit(true);
}

function persist(snapshot = state, required = false): Promise<void> {
    touchLibrarySource('harness', snapshot.threadId);
    const key = !isTeachingMode() && snapshot.threadId === localSkillThreadId(snapshot.rootPath) ? rootKey(snapshot.rootPath) : snapshot.threadId;
    // Parse the index once; it holds every conversation's messages and is rewritten on each save.
    const byRoot = readDisk().byRoot;
    if (snapshot.rootPath) byRoot[key] = { ...(byRoot[key] ? { teaching: byRoot[key].teaching } : teachingTag()), messages: persistableLocalSkillMessages(snapshot.messages), modelId: snapshot.modelId, rootPath: snapshot.rootPath, threadId: snapshot.threadId, preset: snapshot.preset, canvasSkillId: snapshot.canvasSkillId, skillPackageId: snapshot.skillPackageId, goal: snapshot.goal, facts: snapshot.facts?.length ? snapshot.facts : undefined, binding: snapshot.binding, surfaceKind: 'studio-home' as const };
    const indexSaved = writeLs(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ activeRoot: state.rootPath, activeThread: state.threadId, byRoot } satisfies DiskStore));
    if (snapshot.modelId) writeLs(STUDIO_HOME_LOCAL_SKILL_MODEL_LS_KEY, snapshot.modelId);
    if (snapshot.rootPath) {
        rememberLocalSkillThread(snapshot.rootPath, snapshot.messages, snapshot.threadId);
        schedulePersistLocalSkillWorkspaceSessions(snapshot.rootPath, getStudioHomeThreads().filter((thread) => thread.kind === 'local-skill' && rootKey(thread.rootPath || '') === rootKey(snapshot.rootPath)), HOME_SCOPE);
    }
    const saved = writeLocalSkillRecord(`thread:${snapshot.threadId}`, { ...snapshot, codePreview: null }).then(() => { if (!indexSaved) throw new Error('会话索引保存失败，请检查本地存储空间；本轮检查点已保留。'); });
    return required ? saved : saved.catch(() => { if (typeof indexedDB !== 'undefined') toastError('任务记录保存失败，请检查本地存储空间'); });
}

export function subscribeStudioHomeLocalSkill(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getStudioHomeLocalSkill(): LocalSkillState {
    return state;
}

export async function learnStudioHomeHarnessMemory(): Promise<number> {
    await ensureProjectMemoryHydrated();
    const before = new Set(getProjectMemoryState().items.map(item => item.id));
    const saved = readDisk().byRoot;
    for (const thread of getStudioHomeThreads().filter(thread => thread.kind === 'local-skill' && thread.rootPath)) {
        const snapshot = (state.threadId === thread.id ? state : runtimes.get(thread.id)?.snapshot)
            || await readLocalSkillRecord<LocalSkillState>(`thread:${thread.id}`)
            || saved[thread.id] || saved[rootKey(thread.rootPath!)]
            || Object.values(saved).find(bucket => bucket.threadId === thread.id);
        if (snapshot && ownsDiskBucket(snapshot, thread.rootPath!, thread.id)) captureStudioHarnessMemory(snapshot.messages, thread.id);
    }
    return getProjectMemoryState().items.filter(item => !before.has(item.id)).length;
}

export async function exportStudioHomeHarness(threadId: string): Promise<HarnessContent> {
    const member = getStudioHomeThreads().find(thread => thread.id === threadId && thread.kind === 'local-skill');
    const root = member?.rootPath || (state.threadId === threadId ? state.rootPath : '');
    const saved = (state.threadId === threadId ? state : runtimes.get(threadId)?.snapshot)
        || await readLocalSkillRecord<LocalSkillState>(`thread:${threadId}`)
        || Object.values(readDisk().byRoot).find(bucket => bucket.threadId === threadId);
    if (!saved || !root || !ownsDiskBucket(saved, root, threadId)) throw new Error('会话记录不存在或工作区归属不一致');
    const full = saved as LocalSkillState;
    const { readLocalSkillRecords } = await import('../../utils/localSkillSessionDb');
    return JSON.parse(JSON.stringify({ kind: 'harness', threadId, rootPath: root, messages: full.messages, modelId: full.modelId, preset: full.preset || 'standard', apiHistory: full.apiHistory, contextLog: full.contextLog, goal: full.goal, facts: full.facts, history: [], files: [], executions: await readLocalSkillRecords<string>(`result:${threadId}:`) }));
}

export async function importStudioHomeHarness(content: HarnessContent, title: string, rootPath: string): Promise<string> {
    const threadId = `ls_${generateId()}`;
    const snapshot = recovered({ rootPath, threadId, binding: bindConversation('studio-home', rootPath, threadId),
        messages: content.messages.map(message => ({ ...message, codeDrafts: [], localSkillEdits: [] })),
        modelId: content.modelId, preset: content.preset, apiHistory: completedHistory(content.apiHistory), contextLog: content.contextLog,
        goal: content.goal, facts: normalizeHarnessFacts(content.facts), permission: loadLocalSkillPermission(HOME_SCOPE, rootKey(rootPath)), sending: false, statusDetail: '', codePreview: null, pendingInputs: [], queuedCount: 0 });
    const { restoreHarnessLibraryImages } = await import('./contentLibraryCapture');
    await restoreHarnessLibraryImages(content, snapshot.messages, rootPath, threadId);
    for (const [reference, result] of Object.entries(content.executions)) await writeLocalSkillRecord(`result:${threadId}:${reference}`, result);
    await persist(snapshot, true);
    selectionRevision++;
    rememberLocalSkillWorkspace(rootPath, HOME_SCOPE);
    setState({ ...snapshot, codexThreadId: undefined, canvasSkillId: undefined, skillPackageId: undefined, questions: undefined }); runtimeFor();
    upsertStudioHomeThread({ id: threadId, kind: 'local-skill', title, rootPath });
    renameStudioHomeThread(threadId, title);
    setStudioHomeProductMode('local-skill');
    return threadId;
}

export function setStudioHomeLocalSkillModel(modelId: string): void {
    const id = String(modelId || '').trim();
    if (!id) return;
    setState({ modelId: id, codexThreadId: id === state.modelId ? state.codexThreadId : undefined });
    persist();
}

export function setStudioHomeCanvasSkill(id: string | null): void {
    setState({ canvasSkillId: id || undefined, ...(id ? { skillPackageId: undefined } : {}) });
    void persist();
}

export function setStudioHomeSkillPackage(id: string | null): void {
    setState({ skillPackageId: id || undefined, ...(id ? { canvasSkillId: undefined } : {}) });
    void persist();
}

export function setStudioHomeLocalSkillPreset(id: string): void {
    const next = resolveSessionPreset(id).id;
    if (state.sending) return;
    if (state.preset === next) return;
    setState({ preset: next });
    persist();
}

export function setStudioHomeLocalSkillPermission(mode: LocalSkillPermissionMode): void {
    if (state.permission === mode) return;
    for (const runtime of runtimes.values()) {
        if (rootKey(runtime.snapshot.rootPath) !== rootKey(state.rootPath)) continue;
        if (runtime.abort) stopRuntime(runtime);
        else void stopHarnessAgents(conversationScopeKey('studio-home', runtime.snapshot.rootPath, runtime.snapshot.threadId)).catch(console.error);
        runtime.snapshot = { ...runtime.snapshot, permission: mode };
    }
    saveLocalSkillPermission(mode, HOME_SCOPE, rootKey(state.rootPath));
    setState({ ...runtimes.get(state.threadId)?.snapshot, permission: mode });
    persist();
}

export async function bindStudioHomeLocalSkillRoot(path?: string, threadId?: string, registerWorkspace = true): Promise<string | null> {
    if (threadId && getStudioHomeThreads().some(thread => thread.id === threadId && thread.archived)) {
        toastError('这条对话已归档，请先恢复后再打开。');
        return null;
    }
    const revision = ++selectionRevision;
    const next = String(path || '').trim() || await pickLocalSkillDirectory();
    if (!next || revision !== selectionRevision || cleaningRoots.has(containerKey(next))) return null;
    try {
        await ensureLocalSkillWorkspaceDirectory(next);
    } catch (error) {
        toastError(error instanceof Error ? error.message : '无法创建工作区文件夹');
        return null;
    }
    const member = threadId ? getStudioHomeThreads().find(thread => thread.id === threadId) : undefined;
    if (member && (member.kind !== 'local-skill' || rootKey(member.rootPath || '') !== rootKey(next))) { toastError('该会话属于其他工作区'); return null; }
    const stored = readDisk();
    const candidate = threadId ? stored.byRoot[threadId] || Object.values(stored.byRoot).find(item => item?.threadId === threadId) : stored.byRoot[isTeachingMode() ? localSkillThreadId(next) : rootKey(next)];
    const bucket = ownsDiskBucket(candidate, next, threadId || candidate?.threadId) ? candidate : undefined;
    if (candidate && !bucket) { toastError('会话工作区归属不一致；原记录已保留'); return null; }
    const id = bucket?.threadId || threadId || localSkillThreadId(next);
    if (!threadId && getStudioHomeThreads().some(thread => thread.id === id && thread.archived)) {
        createStudioHomeLocalSkillThread(next);
        return next;
    }
    if (rootKey(next) === rootKey(state.rootPath) && (!threadId || threadId === state.threadId)
        && !getStudioHomeThreads().some(thread => thread.id === state.threadId && thread.archived)) {
        if (registerWorkspace) { rememberLocalSkillWorkspace(next, HOME_SCOPE); emit(true); }
        return next;
    }
    const existing = runtimes.get(id)?.snapshot;
    const saved = existing || await readLocalSkillRecord<LocalSkillState>(`thread:${id}`).catch(() => undefined);
    if (revision !== selectionRevision) return null;
    if (saved && (!isStudioHomeConversation(saved) || !ownsConversation(saved, next, id))) { toastError('持久会话属于其他工作区或画布；原记录已保留'); return null; }
    if (getStudioHomeThreads().some(thread => thread.id === id && thread.archived)) return null;
    if (registerWorkspace) {
        rememberLocalSkillWorkspace(next, HOME_SCOPE);
        void persistLocalSkillWorkspaceMarker(next, HOME_SCOPE);
    }
    setState({
        rootPath: next,
        permission: loadLocalSkillPermission(HOME_SCOPE, rootKey(next)),
        binding: undefined,
        threadId: bucket?.threadId || threadId || localSkillThreadId(next),
        messages: bucket?.messages || [],
        apiHistory: undefined,
        codexThreadId: undefined,
        forkedFrom: undefined,
        contextLog: undefined,
        queuedCount: 0,
        pendingInputs: [],
        preset: resolveSessionPreset(bucket ? bucket.preset || 'standard' : loadStudioSessionPreset()).id,
        goal: bucket?.goal ? { ...bucket.goal, ...(bucket.goal.phase === 'active' ? { phase: 'paused' as const, blockedReason: '会话恢复后需要确认继续目标' } : {}) } : undefined,
        facts: normalizeHarnessFacts(bucket?.facts),
        questions: undefined,
        modelId: bucket?.modelId || state.modelId,
        sending: false,
        statusDetail: '',
        codePreview: null,
        ...(saved ? existing || recovered(saved) : {}),
    });
    runtimeFor();
    persist();
    return next;
}

let creatingWorkspace: Promise<string> | undefined;
export function createStudioHomeLocalSkillWorkspace(name?: string): Promise<string> {
    if (creatingWorkspace) return creatingWorkspace;
    const revision = selectionRevision;
    creatingWorkspace = (async () => {
        const { createHarnessWorkspaceDirectory } = await import('../../utils/harnessWorkspace');
        const path = await createHarnessWorkspaceDirectory(name);
        if (selectionRevision !== revision) throw new Error('工作区已切换，请重新操作；新文件夹已保留。');
        const root = await bindStudioHomeLocalSkillRoot(path);
        if (!root) throw new Error('工作区未能打开，请重试；输入内容已保留。');
        return root;
    })().finally(() => { creatingWorkspace = undefined; });
    return creatingWorkspace;
}

export async function prepareStudioHomeLocalSkillWorkspace(): Promise<string> {
    if (!state.rootPath) await createStudioHomeLocalSkillWorkspace();
    return state.threadId;
}

export function openStudioHomeLocalSkillRoot(path: string, threadId?: string, registerWorkspace = true): void {
    void bindStudioHomeLocalSkillRoot(path, threadId, registerWorkspace);
}

let forking = false;
export async function editAndForkStudioHomeLocalSkill(messageId: string, text: string, sourceThreadId = state.threadId): Promise<string> {
    const source = state;
    const index = source.messages.findIndex(message => message.id === messageId);
    if (source.threadId !== sourceThreadId || !source.rootPath || index < 0 || !isStudioHomeConversation(source) || !ownsConversation(source, source.rootPath, sourceThreadId)) throw new Error('原对话或消息已切换，请重新选择。');
    if (cleaningRoots.has(containerKey(source.rootPath))) throw new Error('工作区正在清理，请稍后创建分支。');
    if (forking) throw new Error('正在创建分支，请勿重复提交。');
    forking = true;
    const revision = selectionRevision;
    try {
        if (source.sending || runtimes.get(sourceThreadId)?.abort || source.queuedCount || source.questions || await hasRunningHarnessAgents(conversationScopeKey('studio-home', source.rootPath, sourceThreadId))) throw new Error('请先等待原对话及子任务结束，再编辑并分叉。');
        if (state !== source) throw new Error('原对话状态已变化，请重新选择。');
        if (getStudioHomeThreads().some(thread => thread.id === sourceThreadId && thread.archived)) throw new Error('原对话已归档，请先恢复。');
        if (!canEditHarnessMessage(source.messages[index]) || !text.trim()) throw new Error('仅支持编辑非空纯文本用户消息。');
        const threadId = `ls_${generateId()}`;
        const scope = conversationScopeKey('studio-home', source.rootPath, sourceThreadId);
        const messages = structuredClone(source.messages.slice(0, index)).map(message => ({ ...message, inherited: true,
            imageSourceScope: message.imageSourceScope || (message.imageGenerations?.length ? scope : undefined) }));
        const snapshot: LocalSkillState = { rootPath: source.rootPath, threadId, binding: bindConversation('studio-home', source.rootPath, threadId),
            messages, modelId: source.modelId, preset: source.preset, canvasSkillId: source.canvasSkillId, skillPackageId: source.skillPackageId, permission: source.permission,
            apiHistory: undefined, codexThreadId: undefined, contextLog: undefined, goal: undefined, facts: undefined, questions: undefined,
            forkedFrom: { threadId: sourceThreadId, messageId }, sending: false, statusDetail: '', codePreview: null, pendingInputs: [], queuedCount: 0 };
        for (const reference of messages.flatMap(message => (message.toolSteps || []).map(step => `${message.id}/${step.id}`))) {
            const result = await readLocalSkillRecord<string>(`result:${sourceThreadId}:${reference}`);
            if (result !== undefined) await writeLocalSkillRecord(`result:${threadId}:${reference}`, result);
        }
        await persist(snapshot, true);
        runtimes.set(threadId, { snapshot, abort: null, queue: [], steering: [] });
        if (revision === selectionRevision && state.threadId === sourceThreadId) { selectionRevision++; setState(snapshot); }
        renameStudioHomeThread(threadId, `${text.trim().replace(/\s+/g, ' ').slice(0, 25)} · 分支`);
        void sendStudioHomeLocalSkill(text, [], threadId);
        return threadId;
    } finally { forking = false; }
}

/** 还停在工作区根目录上的对话，在文件列表里补一个「标题_日期/对话.md」。已经单独建夹的对话，把正文写在该夹的「对话.md」。 */
export function conversationRecordRel(rootPath: string, messages: readonly { role: string; content?: string; timestamp?: number }[], workspaces: readonly string[]): string | undefined {
    const first = messages.find(message => message.role === 'user' && message.content?.trim());
    if (!rootPath.trim() || !first?.content) return undefined;
    const file = '对话.md';
    if (!workspaces.some(workspace => sameLocalSkillRoot(workspace, rootPath)) && !isHiddenLocalSkillWorkspace(rootPath, HOME_SCOPE)) return file;
    return `${conversationFolderName(first.content, new Date(first.timestamp || Date.now()))}/${file}`;
}

export function conversationTranscript(messages: readonly { role: string; content?: string }[]): string {
    return messages.flatMap(message => {
        if (message.role !== 'user' && message.role !== 'assistant') return [];
        const text = message.content?.trim();
        return text ? [`${message.role === 'user' ? '用户' : '回复'}\n\n${text}`] : [];
    }).join('\n\n---\n\n');
}

/** 底部工作区名称用用户登记的目录，不用对话文件夹名。 */
export function studioHomeWorkspaceRoot(rootPath: string): string {
    return threadWorkspacePath(rootPath, listStudioHomeLocalSkillWorkspaces()) || rootPath;
}

/** 资源管理器要打开的对话目录。根目录上的旧对话打开「标题_日期」，新建对话打开它自己的文件夹。 */
export function conversationDirectoryPath(rootPath: string, messages: readonly { role: string; content?: string; timestamp?: number }[]): string {
    return directoryFromRecord(rootPath, conversationRecordRel(rootPath, messages, listStudioHomeLocalSkillWorkspaces()));
}

function directoryFromRecord(path: string, rel: string | undefined): string {
    const base = path.replace(/\\/g, '/').replace(/\/+$/, '');
    const slash = rel?.lastIndexOf('/') ?? -1;
    return rel && slash > 0 ? base + '/' + rel.slice(0, slash) : base;
}

async function storedConversationRel(path: string, messages: readonly StudioHomeLocalSkillMessage[], workspaces: string[]) {
    const rel = conversationRecordRel(path, messages, workspaces);
    if (rel !== '对话.md' || !canUseNativeWorkspaceFs()) return rel;
    // The legacy workspace list is capped. Its title/date transcript can outlive its registration.
    const legacy = conversationRecordRel(path, messages, [path]);
    if (legacy && await localSkillPathExists(`${path}/${legacy}`)) return legacy;
    return rel;
}

export async function getStudioHomeConversationDirectory(rootPath: string, threadId: string, restoreMissingTranscript = false): Promise<string> {
    const record = await homeConversationRecord(rootPath, threadId);
    const workspaces = listStudioHomeLocalSkillWorkspaces();
    const rel = await storedConversationRel(rootPath, record?.messages || [], workspaces);
    const directory = directoryFromRecord(rootPath, rel);
    if (rel?.includes('/')) {
        if (restoreMissingTranscript && record && canUseNativeWorkspaceFs() && !await localSkillPathExists(directory) && await localSkillPathExists(rootPath)) {
            publishedConversation.delete(rootKey(rootPath));
            await publishStudioHomeConversationFile(rootPath, record.messages, threadId);
        }
        return directory;
    }
    if (!workspaces.some(workspace => sameLocalSkillRoot(workspace, rootPath)) && !isHiddenLocalSkillWorkspace(rootPath, HOME_SCOPE)
        && (owningConversationWorkspace(rootPath, workspaces) || (rel && (!canUseNativeWorkspaceFs() || await localSkillPathExists(directory + '/' + rel))))) return directory;
    throw new Error('这条对话尚无独立的本地存档目录');
}

export async function revealStudioHomeConversationFolder(target: string): Promise<void> {
    if (!target) throw new Error('这条对话尚无独立的本地存档目录');
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_folder_in_explorer', { path: target });
}

const publishedConversation = new Map<string, string>();
const publishing = new Map<string, Promise<void>>();

export async function publishStudioHomeConversationFile(rootPath: string, messages: readonly StudioHomeLocalSkillMessage[], threadId: string): Promise<void> {
    const body = conversationTranscript(messages);
    if (!body || cleaningRoots.has(containerKey(rootPath)) || !getStudioHomeThreads().some(thread => thread.id === threadId)) return;
    const key = rootKey(rootPath);
    const write: Promise<void> = (publishing.get(key) || Promise.resolve()).then(async () => {
        if (publishing.get(key) !== write) return;
        const rel = await storedConversationRel(rootPath, messages, listStudioHomeLocalSkillWorkspaces());
        if (!rel) return;
        const signature = `${rel}\n${body}`;
        if (publishedConversation.get(key) === signature || cleaningRoots.has(containerKey(rootPath))) return;
        const slash = rel.lastIndexOf('/');
        if (slash > 0) await mkdirLocalSkillPath(rootPath, rel.slice(0, slash));
        await writeLocalSkillText(rootPath, rel, body, 'workspace', { preservePath: true });
        publishedConversation.set(key, signature);
    }).catch(() => { /* Browser-only conversations remain in local storage. */ });
    publishing.set(key, write);
    await write;
    if (publishing.get(key) === write) publishing.delete(key);
}

/** 对话文件夹：标题_日期，和资源管理器里一个对话一个目录一致。 */
export function conversationFolderName(title: string, at = new Date()): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`;
    const safe = title.replace(/[\\/:*?"<>|\r\n]+/g, '').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^[_.]+|[_.]+$/g, '').slice(0, 48) || '新对话';
    return `${safe}_${stamp}`;
}

function conversationContainer(path: string): string {
    const roots = listStudioHomeLocalSkillWorkspaces();
    if (roots.some(root => sameLocalSkillRoot(root, path))) return path;
    return owningConversationWorkspace(path, roots) || path;
}

function uniqueConversationPath(parent: string, title: string): string {
    const base = parent.replace(/[\\/]+$/, '');
    const taken = new Set(getStudioHomeThreads().map(thread => rootKey(thread.rootPath || '')));
    const name = conversationFolderName(title);
    let path = `${base}/${name}`;
    if (!taken.has(rootKey(path))) return path;
    for (let index = 2; index < 100; index++) {
        path = `${base}/${name}-${index}`;
        if (!taken.has(rootKey(path))) return path;
    }
    return `${base}/${name}-${generateId().slice(0, 4)}`;
}

export function createStudioHomeLocalSkillThread(path = state.rootPath): void {
    if (!path.trim()) return;
    const container = conversationContainer(path);
    const rootPath = uniqueConversationPath(container, '新对话');
    selectionRevision++;
    if (state.messages.length) persist();
    rememberLocalSkillWorkspace(container, HOME_SCOPE);
    void ensureLocalSkillWorkspaceDirectory(rootPath);
    setState({ rootPath, permission: loadLocalSkillPermission(HOME_SCOPE, rootKey(container)), binding: undefined, threadId: `ls_${generateId()}`, forkedFrom: undefined, preset: loadStudioSessionPreset(), canvasSkillId: undefined, skillPackageId: undefined, goal: undefined, facts: undefined, questions: undefined, messages: [], sending: false, statusDetail: '', codePreview: null, apiHistory: undefined, codexThreadId: undefined, contextLog: undefined, queuedCount: 0, pendingInputs: [] });
    setStudioHomeProductMode('local-skill');
    persist();
}

export function clearStudioHomeLocalSkill(): void {
    createStudioHomeLocalSkillThread();
}

async function homeConversationRecord(path: string, threadId: string, strict = true) {
    const buckets = readDisk().byRoot;
    const saved = runtimes.get(threadId)?.snapshot || (state.threadId === threadId ? state : undefined)
        || await readLocalSkillRecord<LocalSkillState>(`thread:${threadId}`).catch(error => { if (typeof indexedDB !== 'undefined') throw error; return undefined; })
        || buckets[threadId] || Object.values(buckets).find(bucket => bucket.threadId === threadId)
        || (threadId === localSkillThreadId(path) ? buckets[rootKey(path)] : undefined);
    if (!strict && !ownsDiskBucket(saved, path, threadId)) return undefined;
    if (saved && !isStudioHomeConversation(saved)) throw new Error('该会话属于画布，不能从首页操作。');
    if (saved && !ownsDiskBucket(saved, path, threadId)) throw new Error('会话工作区归属不一致；原记录已保留。');
    return saved;
}

function otherHomeConversationRecords(threadId: string) {
    return Object.entries(readDisk(true).byRoot).flatMap(([key, bucket]) => {
        const path = bucket.rootPath || (isAbsoluteLocalPath(key) ? key : '');
        const id = bucket.threadId || (isAbsoluteLocalPath(key) ? localSkillThreadId(key) : key);
        return path && id !== threadId ? [{ path, messages: bucket.messages || [] }] : [];
    });
}

export type StudioThreadOutput = LocalSkillCreatedFile | { relPath: string; historyId: string } | { relPath: string; stamp: string };

export async function getStudioHomeLocalSkillCreatedFiles(path: string, threadId: string): Promise<StudioThreadOutput[]> {
    const record = await homeConversationRecord(path, threadId, false);
    if (!record) return [];
    const messages = record.messages;
    const files: StudioThreadOutput[] = collectStudioThreadCreatedFiles(messages);
    const scope = conversationScopeKey('studio-home', path, threadId);
    const live = getHarnessImages().filter(row => row.item.harnessImage?.scope === scope);
    const ids = new Set([...live.map(row => row.item.id), ...messages.filter(message => !message.inherited && (!message.imageSourceScope || message.imageSourceScope === scope)).flatMap(message => (message.imageGenerations || []).flatMap(ref => ref.historyIds))]);
    for (const id of ids) {
        const current = live.find(row => row.item.id === id)?.item;
        const item = current?.harnessImage?.workspaceFiles?.length ? current : await historySqliteGetById(id) || current;
        const meta = item?.harnessImage;
        if (!meta || meta.scope !== scope || (meta.workspaceRoot && !sameLocalSkillRoot(meta.workspaceRoot, path))) continue;
        if (item.status === 'generating' || item.status === 'completed' && meta.workspaceSaveState === 'pending') throw new Error('作品正在生成或保存，请完成后再删除。');
        for (const relPath of meta.workspaceFiles || []) files.push({ relPath, historyId: id });
    }
    const fileKey = (rel: string) => rootKey(path + '/' + rel);
    const declared = new Set(messages.flatMap(message => (message.localSkillEdits || []).map(edit => fileKey(edit.relPath))));
    const workspaces = listStudioHomeLocalSkillWorkspaces();
    if (owningConversationWorkspace(path, workspaces) && !workspaces.some(workspace => sameLocalSkillRoot(workspace, path))) {
        for (const message of messages) {
            if (message.inherited || !message.endedAt || !message.toolSteps?.some(step => step.ok && ['run_command', 'win_bash', 'run_code'].includes(step.tool))) continue;
            for (const relPath of message.taskResult?.artifacts || []) {
                if (declared.has(fileKey(relPath)) || files.some(file => sameLocalSkillRoot(file.relPath, relPath))) continue;
                const stamp = await localSkillGeneratedFileStamp(path, relPath, message.timestamp, message.endedAt);
                if (stamp) files.push({ relPath, stamp });
            }
        }
    }
    const peers = otherHomeConversationRecords(threadId).filter(peer => sameLocalSkillRoot(peer.path, path)).flatMap(peer => peer.messages);
    const usedFiles = new Set(peers.flatMap(message => [...(message.taskResult?.artifacts || []), ...(message.localSkillEdits || []).filter(edit => !edit.undone).map(edit => edit.relPath)]).map(fileKey));
    const usedMedia = new Set(peers.flatMap(message => (message.imageGenerations || []).flatMap(ref => ref.historyIds)));
    return files.filter(file => !usedFiles.has(fileKey(file.relPath)) && !('historyId' in file && usedMedia.has(file.historyId)));
}

export function removeStudioHomeLocalSkillMessage(id: string): void {
    const runtime = runtimeFor();
    if (runtime.abort || state.sending || !state.messages.some(message => message.id === id)) return;
    setState({
        messages: state.messages.filter(message => message.id !== id).map(message => message.quotedFrom?.messageId === id
            ? { ...message, quotedFrom: undefined } : message),
        pendingInputs: state.pendingInputs?.map(input => input.quotedFrom?.messageId === id ? { ...input, quotedFrom: undefined } : input),
        // Cached tool history, summaries and native sessions cannot be mapped back to a single UI message.
        // Rebuild context from the remaining messages on the next send.
        apiHistory: undefined,
        contextLog: undefined,
        codexThreadId: undefined,
    });
    void persist();
}

export async function removeStudioHomeLocalSkillThread(path: string, threadId: string, files?: StudioThreadOutput[]): Promise<string[]> {
    const record = await homeConversationRecord(path, threadId);
    const root = containerKey(path);
    if (cleaningRoots.has(root)) throw new Error('此工作区正在清理文件，请稍后重试。');
    cleaningRoots.add(root);
    try {
        const peers = [...runtimes.values()].filter(runtime => containerKey(runtime.snapshot.rootPath) === root);
        if (peers.some(runtime => runtime.abort) || getLocalSkillProcesses().some(process => containerKey(process.rootPath) === root && ['starting', 'running'].includes(process.status))
            || (await Promise.all(peers.map(runtime => hasRunningHarnessAgents(conversationScopeKey('studio-home', runtime.snapshot.rootPath, runtime.snapshot.threadId))))).some(Boolean)) {
            throw new Error('此工作区仍有任务或后台进程运行，请停止或等待结束后清理文件。');
        }
        await publishing.get(rootKey(path));
        const messages = record?.messages || [];
        const workspaces = listStudioHomeLocalSkillWorkspaces();
        const rel = await storedConversationRel(path, messages, workspaces);
        const folder = directoryFromRecord(path, rel);
        const shared = otherHomeConversationRecords(threadId).some(peer => {
            if (sameLocalSkillRoot(peer.path, folder)) return true;
            const siblingRel = conversationRecordRel(peer.path, peer.messages, [peer.path]);
            return siblingRel && sameLocalSkillRoot(directoryFromRecord(peer.path, siblingRel), folder);
        });
        const transcript = rel && !shared ? { relPath: rel, content: conversationTranscript(messages) } : undefined;
        const registered = [...workspaces, ...loadKnownLocalSkillWorkspaces()].some(workspace => sameLocalSkillRoot(workspace, folder));
        const pruneFolder = record && !shared && !registered && !isHiddenLocalSkillWorkspace(folder, HOME_SCOPE)
            && (rel?.includes('/') || (owningConversationWorkspace(path, workspaces) && /_\d{8}(?:-\w+)?$/.test(folder))) ? folder : undefined;
        const edits = files?.filter((file): file is LocalSkillCreatedFile => 'createdUndoId' in file) || [];
        if (files) {
            const currentFiles = await getStudioHomeLocalSkillCreatedFiles(path, threadId);
            if (JSON.stringify(files) !== JSON.stringify(currentFiles)) throw new Error('文件记录已变化，请重新打开删除对话框确认。');
        }
        const outputs = (files || []).filter(file => !('createdUndoId' in file)).map(file => file.relPath);
        const retained = await removeLocalSkillOutputFiles(path, { paths: outputs, edits, transcript, pruneFolder });
        publishedConversation.delete(rootKey(path));
        if (typeof indexedDB !== 'undefined') await deleteLocalSkillThreadRecords(threadId);
        stopLocalSkillThreadProcesses(threadId);
        await stopHarnessAgents(conversationScopeKey('studio-home', path, threadId));
        void import('@tauri-apps/api/core').then(({ invoke }) => invoke('close_win_bash', { sessionId: conversationScopeKey('studio-home', path, threadId) })).catch(() => undefined);
        const runtime = runtimes.get(threadId);
        if (runtime) { runtime.removed = true; stopRuntime(runtime); runtimes.delete(threadId); }
        const current = readDisk();
        for (const [key, bucket] of Object.entries(current.byRoot)) {
            if ((bucket.threadId === threadId || key === threadId || (!bucket.threadId && key === rootKey(path) && threadId === localSkillThreadId(path))) && ownsDiskBucket(bucket, path, threadId)) delete current.byRoot[key];
        }
        if (state.threadId === threadId) {
            selectionRevision++;
            const fallback = Object.values(current.byRoot).find(bucket => sameLocalSkillRoot(path, bucket.rootPath) && ownsDiskBucket(bucket, path));
            const nextRoot = fallback?.rootPath || '';
            state = { ...SERVER_SNAPSHOT, modelId: state.modelId, preset: state.preset, ...fallback,
                rootPath: nextRoot, threadId: fallback?.threadId || localSkillThreadId(nextRoot),
                ...(fallback?.threadId ? runtimes.get(fallback.threadId)?.snapshot : {}) };
            setState({});
            current.activeRoot = state.rootPath;
            current.activeThread = state.threadId;
        }
        if (!writeLs(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify(current))) throw new Error('本地对话索引删除失败，请重试。');
        removeStudioHomeThread(threadId);
        schedulePersistLocalSkillWorkspaceSessions(path, getStudioHomeThreads().filter(thread => thread.kind === 'local-skill' && sameLocalSkillRoot(thread.rootPath, path)), HOME_SCOPE);
        return retained;
    } finally { cleaningRoots.delete(root); }
}

export function removeStudioHomeLocalSkillRoot(path: string): void {
    const key = rootKey(path);
    if (!key) return;
    for (const [id, runtime] of runtimes) if (isStudioHomeConversation(runtime.snapshot) && rootKey(runtime.snapshot.rootPath) === key) {
        runtime.removed = true;
        stopRuntime(runtime);
        runtimes.delete(id);
        void writeLocalSkillRecord(`thread:${id}`, undefined).catch(() => undefined);
    }
    forgetLocalSkillWorkspace(path, HOME_SCOPE);
    const current = readDisk();
    const rest = { ...current.byRoot };
    for (const [id, bucket] of Object.entries(rest)) {
        if ((id === key || rootKey(bucket.rootPath || '') === key) && ownsDiskBucket(bucket, path)) {
            delete rest[id];
            void writeLocalSkillRecord(`thread:${bucket.threadId || localSkillThreadId(path)}`, undefined).catch(() => undefined);
            stopLocalSkillThreadProcesses(bucket.threadId || localSkillThreadId(path));
            removeStudioHomeThread(bucket.threadId || localSkillThreadId(path));
        }
    }
    const leaving = rootKey(state.rootPath) === key;
    if (leaving) {

        const fallback = Object.values(rest).find((bucket) => bucket?.rootPath && ownsDiskBucket(bucket, bucket.rootPath));
        const nextRoot = fallback?.rootPath || '';
        writeLs(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ activeRoot: nextRoot, activeThread: fallback?.threadId, byRoot: rest }));
        setState({
            rootPath: nextRoot,
            threadId: fallback?.threadId || localSkillThreadId(nextRoot),
            messages: fallback?.messages || [],
            apiHistory: undefined, codexThreadId: undefined, contextLog: undefined, queuedCount: 0,
            modelId: fallback?.modelId || state.modelId,
            sending: false,
            statusDetail: '',
            codePreview: null,
            ...(fallback?.threadId ? runtimes.get(fallback.threadId)?.snapshot : {}),
        });
        if (nextRoot) {
            upsertStudioHomeThread({
                id: fallback?.threadId || localSkillThreadId(nextRoot),
                kind: 'local-skill',
                title: localSkillWorkspaceName(nextRoot),
                rootPath: nextRoot,
            });
        } else {
            setStudioHomeProductMode('chat');
        }
    } else {
        writeLs(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ ...current, byRoot: rest }));
        emit(true);
    }
    removeStudioHomeThread(localSkillThreadId(path));
}

export function cancelStudioHomeLocalSkill(threadId = state.threadId): void {
    const runtime = runtimes.get(threadId);
    const snapshot = runtime?.snapshot || (threadId === state.threadId ? state : undefined);
    if (snapshot) void stopHarnessAgents(conversationScopeKey('studio-home', snapshot.rootPath, threadId)).catch(console.error);
    if (!snapshot || (!snapshot.sending && !snapshot.queuedCount)) return;
    stopRuntime(runtime);
    const patch = { queuedCount: 0, pendingInputs: [], questions: undefined, goal: snapshot.goal?.phase === 'active' ? { ...snapshot.goal, phase: 'paused' as const, revision: snapshot.goal.revision + 1 } : snapshot.goal };
    if (threadId === state.threadId) { setState(patch); persist(); }
    else if (runtime) { runtime.snapshot = { ...runtime.snapshot, ...patch }; persist(runtime.snapshot); }
}

function patchQueueState(threadId: string, runtime: Runtime, pendingInputs: NonNullable<LocalSkillState['pendingInputs']>): void {
    const patch = { queuedCount: pendingInputs.length, pendingInputs };
    if (threadId === state.threadId) { setState(patch); persist(); }
    else { runtime.snapshot = { ...runtime.snapshot, ...patch }; persist(runtime.snapshot); }
}

export function removeStudioHomeLocalSkillQueued(id: string, threadId = state.threadId): void {
    const runtime = runtimes.get(threadId);
    if (!runtime) return;
    const index = runtime.queue.findIndex(item => item.id === id);
    if (index >= 0) runtime.queue.splice(index, 1)[0].resolve();
    const source = threadId === state.threadId ? state.pendingInputs : runtime.snapshot.pendingInputs;
    patchQueueState(threadId, runtime, (source || []).filter(item => item.id !== id));
}

export function sendNowStudioHomeLocalSkillQueued(id: string, threadId = state.threadId): void {
    const runtime = runtimes.get(threadId);
    if (!runtime) return;
    const index = runtime.queue.findIndex(item => item.id === id);
    if (index > 0) runtime.queue.unshift(...runtime.queue.splice(index, 1));
    const source = (threadId === state.threadId ? state.pendingInputs : runtime.snapshot.pendingInputs) || [];
    const target = source.find(item => item.id === id);
    if (target) patchQueueState(threadId, runtime, [target, ...source.filter(item => item.id !== id)]);
    // 运行中：中断当前轮，finally 会按队首顺序取出这条；未运行（恢复的待处理）：走继续处理。
    if (runtime.abort) runtime.abort.abort();
    else if (threadId === state.threadId) resumeStudioHomeLocalSkillQueue();
}

export function resumeStudioHomeLocalSkillQueue(): void {
    const pending = state.pendingInputs || [];
    if (state.sending || !pending.length) return;
    setState({ pendingInputs: [], queuedCount: 0 });
    for (const item of pending) void sendStudioHomeLocalSkill(item.text, item.files as ChatPanelAttachmentFile[], state.threadId, { quotedFrom: item.quotedFrom });
}

export async function deleteStudioHomeHarnessImage(threadId: string, historyId: string): Promise<void> {
    const runtime = runtimes.get(threadId) || (threadId === state.threadId ? runtimeFor() : undefined);
    if (!runtime || runtime.removed) throw new Error('会话已关闭，请重新打开原会话');
    if (!runtime.snapshot.messages.some(message => message.imageGenerations?.some(ref => ref.historyIds.includes(historyId)))) throw new Error('原生成记录已移除');
    await deleteHarnessImage(conversationScopeKey('studio-home', runtime.snapshot.rootPath, threadId), historyId);
    if (runtime.removed) return;
    runtime.snapshot = { ...runtime.snapshot, messages: runtime.snapshot.messages.map(message => message.imageGenerations ? { ...message,
        imageGenerations: message.imageGenerations.map(ref => ({ ...ref, historyIds: ref.historyIds.filter(id => id !== historyId) })).filter(ref => ref.historyIds.length),
    } : message) };
    if (state.threadId === threadId) { state = runtime.snapshot; emit(); }
    await persist(runtime.snapshot, true);
}

export async function retryStudioHomeHarnessImage(threadId: string, messageId: string, historyId: string, prefs: ChatAgentGenPrefs): Promise<void> {
    const runtime = runtimes.get(threadId) || (threadId === state.threadId ? runtimeFor() : undefined);
    if (!runtime || runtime.removed) throw new Error('会话已关闭，请重新打开原会话后重试');
    const index = runtime.snapshot.messages.findIndex(message => message.id === messageId && message.imageGenerations?.some(ref => ref.historyIds.includes(historyId)));
    if (index < 0) throw new Error('原始图片任务已从会话中移除');
    const references = latestUserImageReferences(runtime.snapshot.messages.slice(0, index));
    await retryHarnessImage({
        workspaceRoot: runtime.snapshot.rootPath,
        referenceAccess: runtime.snapshot.permission === 'full' ? 'full' : undefined,
        scope: conversationScopeKey('studio-home', runtime.snapshot.rootPath, threadId), messageId, ...references, prefs,
        onCreated: async reference => {
            if (runtime.removed || !runtime.snapshot.messages.some(message => message.id === messageId)) throw new Error('原始对话已移除，尚未重新提交');
            runtime.snapshot = { ...runtime.snapshot, messages: runtime.snapshot.messages.map(message => message.id === messageId ? { ...message,
                imageGenerations: [...(message.imageGenerations || []).filter(ref => ref.requestId !== reference.requestId), reference],
            } : message) };
            if (state.threadId === threadId) { state = runtime.snapshot; emit(); }
            await persist(runtime.snapshot, true);
        },
    }, historyId);
}

export async function undoStudioHomeLocalSkillEdits(edits: ChatLocalSkillFileEdit[]): Promise<void> {
    const runtime = runtimeFor();
    if ([...runtimes.values()].some(item => rootKey(item.snapshot.rootPath) === rootKey(runtime.snapshot.rootPath) && item.abort)) {
        toastError('此工作区仍有任务运行，请停止或等待结束后撤销');
        return;
    }
    try {
        for (const edit of [...edits].reverse()) {
            if (edit.undone || !edit.undoId) continue;
            await undoLocalSkillWrite(edit.undoId);
            runtime.snapshot = { ...runtime.snapshot, codexThreadId: undefined, messages: runtime.snapshot.messages.map(message => ({ ...message,
                ...(message.localSkillEdits?.some(item => item.undoId === edit.undoId) ? { taskResult: undefined, outcome: 'partial' as const } : {}),
                localSkillEdits: message.localSkillEdits?.map(item => item.undoId === edit.undoId ? { ...item, undone: true } : item),
            })), apiHistory: runtime.snapshot.apiHistory ? [...runtime.snapshot.apiHistory, { role: 'user', content: `用户已撤销 ${edit.relPath} 的这次修改。后续操作先确认当前文件，不要自动重做被撤销的改动。` }] : undefined };
            if (state.threadId === runtime.snapshot.threadId) { state = runtime.snapshot; emit(); }
            await persist(runtime.snapshot, true);
        }
    } catch (error) { toastError(error instanceof Error ? error.message : '撤销失败'); }
}

export function previewStudioHomeLocalSkillProcess(url: string): void {
    const safe = localSkillProcessUrl(url);
    if (safe) setState({ codePreview: { path: safe, relPath: safe, content: '', previewUrl: safe, openedAt: Date.now() } });
}

function editForPreviewPath(root: string, relPath: string, messages: { localSkillEdits?: ChatLocalSkillFileEdit[] }[]): ChatLocalSkillFileEdit | undefined {
    const want = relPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    const rootKey = root.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const edits = messages.flatMap((message) => message.localSkillEdits || []).filter((edit) => !edit.undone && edit.undoId);
    return [...edits].reverse().find((edit) => {
        const rel = String(edit.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
        const abs = String(edit.path || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        const absRel = abs.startsWith(`${rootKey}/`) ? abs.slice(rootKey.length + 1) : abs;
        return rel === want || absRel === want;
    });
}

export async function reviewStudioHomeLocalSkillFile(edit: ChatLocalSkillFileEdit): Promise<void> {
    if (!state.rootPath) return;
    const rel = String(edit.relPath || edit.path || '').trim();
    if (!rel) return;
    const content = edit.undoId ? await readLocalSkillWrittenContent(edit.undoId).catch(() => undefined) : undefined;
    setState({
        codePreview: {
            path: edit.path || rel,
            relPath: rel,
            content: content || '',
            diff: edit.preview,
            openedAt: Date.now(),
        },
    });
}

export async function previewStudioHomeLocalSkillPath(rootPath: string, relPath: string): Promise<void> {
    const selectedId = state.threadId;
    if (rootKey(rootPath) !== rootKey(state.rootPath)) return;
    const root = await bindStudioHomeLocalSkillRoot(rootPath, selectedId, false);
    if (!root || state.threadId !== selectedId) return;
    await reviewStudioHomeLocalSkillFile(editForPreviewPath(root, relPath, state.messages) || {
        undoId: '',
        path: relPath,
        relPath,
        added: 0,
        removed: 0,
    });
}

export function closeStudioHomeLocalSkillCode(): void {
    setState({ codePreview: null });
}

function toAttachment(file: ChatPanelAttachmentFile) {
    return {
        name: file.displayName || file.name || '附件',
        _documentAssetId: file._documentAssetId,
        type: file.type,
        size: file.size,
        content: file.content,
        _assetId: file._assetId,
        preview: file.preview || file.url || persistablePreview(file.preview),
        url: file.url,
        _ossRemoteUrl: file._ossRemoteUrl,
        isImage: Boolean(file.isImage || file.type?.startsWith('image/')),
        isVideo: Boolean(file.isVideo || file.type?.startsWith('video/')),
    };
}

export function answerStudioHomeLocalSkillQuestions(answers: HarnessAnswer[]): void {
    const runtime = runtimes.get(state.threadId);
    if (!runtime?.snapshot.questions || !runtime.answerQuestions) return;
    try { runtime.answerQuestions(validateHarnessAnswers(runtime.snapshot.questions.questions, answers)); }
    catch (error) { toastError(error instanceof Error ? error.message : '回答无效'); }
}

export function pauseStudioHomeLocalSkillGoal(): void { cancelStudioHomeLocalSkill(); }
export function resumeStudioHomeLocalSkillGoal(): void {
    if (!state.goal || state.sending || state.goal.phase === 'complete') return;
    setState({ goal: { ...state.goal, phase: 'active', revision: state.goal.revision + 1, roundsStarted: 0, blockedReason: undefined, blockedStreak: 0, lastBlockedRound: undefined } });
    void sendStudioHomeLocalSkill('继续当前持续目标，先检查已有执行结果，避免重复操作。');
}

export async function compactStudioHomeLocalSkillContext(): Promise<void> {
    if (!presetPlugins(state.preset, conversationScopeKey('studio-home', state.rootPath, state.threadId)).includes('command-compact')) { toastError('当前预设未启用 /compact'); return; }
    if (state.sending) { toastError('请在当前轮结束后压缩上下文'); return; }
    const history = completedHistory(state.apiHistory) || [];
    if (!history.length) { toastError('当前还没有需要压缩的上下文'); return; }
    try {
        const budget = Math.max(16000, Math.floor(JSON.stringify(history).length * 0.65));
        const packed = compactLocalSkillApiMessages(history, budget);
        setState({ apiHistory: packed.messages, codexThreadId: undefined, contextLog: mergeLocalSkillContextLog(state.contextLog, packed.droppedSummary), messages: [...state.messages, { id: generateId(), role: 'assistant', content: packed.droppedSummary ? '已压缩对话上下文，保留当前请求、最近执行与验证记录。' : '已检查上下文，当前记录无需进一步压缩。', timestamp: Date.now(), outcome: 'answered' }] });
        await persist(state, true);
    } catch (error) { toastError(error instanceof Error ? error.message : '压缩失败'); }
}

export async function sendStudioHomeLocalSkill(text: string, files: ChatPanelAttachmentFile[] = [], targetThreadId = state.threadId, options: { automatic?: boolean; interrupt?: boolean; quotedFrom?: StudioHomeLocalSkillQuote; reuseUserMessageId?: string } = {}): Promise<void> {
    if (getStudioHomeThreads().some(thread => thread.id === targetThreadId && thread.archived)) {
        toastError('这条对话已归档，请先恢复后再发送。');
        return;
    }
    const runtime = runtimes.get(targetThreadId) || (targetThreadId === state.threadId ? runtimeFor() : undefined);
    if (!runtime) { toastError('这条对话尚未打开，请先打开后再发送。'); return; }
    if (!isStudioHomeConversation(runtime.snapshot)) { toastError('该会话属于画布，不能从首页发送。'); return; }
    if (cleaningRoots.has(containerKey(runtime.snapshot.rootPath))) {
        toastError('此工作区正在清理文件，请完成后再发送。');
        return;
    }
    const update = (patch: Partial<LocalSkillState>) => {
        runtime.snapshot = { ...runtime.snapshot, ...patch };
        setStudioBusy('skill', runtime.snapshot.threadId, !!runtime.snapshot.sending);
        if (state.threadId === targetThreadId) { state = runtime.snapshot; emit(); }
    };
    const patchAssistant = (id: string, patch: Partial<StudioHomeLocalSkillMessage>) => update({
        messages: runtime.snapshot.messages.map(message => message.id === id ? { ...message, ...patch } : message),
    });
    // Same as patchAssistant, but subscribers are notified at most once per frame.
    const streamAssistant = (id: string, patch: Partial<StudioHomeLocalSkillMessage>) => {
        runtime.snapshot = { ...runtime.snapshot, messages: runtime.snapshot.messages.map(message => message.id === id ? { ...message, ...patch } : message) };
        if (state.threadId === targetThreadId) { state = runtime.snapshot; streamEmit.schedule(); }
    };
    const save = (required = false) => persist(runtime.snapshot, required);
    const trimmed = text.trim();
    if (!trimmed && files.length === 0) return;
    if (options.quotedFrom && !runtime.snapshot.messages.some(message => message.id === options.quotedFrom!.messageId && message.role === options.quotedFrom!.role)) {
        toastError('引用的回复不在当前对话中，请重新选择');
        return;
    }
    if (trimmed === '/compact' && files.length === 0 && targetThreadId === state.threadId) { await compactStudioHomeLocalSkillContext(); return; }
    if (runtime.abort) {
        if (options.automatic) return;
        const interrupt = options.interrupt ?? getStudioHarnessSettings().busySend === 'interrupt';
        if (!interrupt) {
            const id = generateId();
            const userMessage: StudioHomeLocalSkillMessage = {
                id, role: 'user', content: trimmed, quotedFrom: options.quotedFrom,
                files: files.length ? files.map(toAttachment) : undefined, timestamp: Date.now(),
            };
            update({ messages: [...runtime.snapshot.messages, userMessage], statusDetail: '已并入当前任务' });
            save();
            return new Promise(resolve => runtime.steering.push({ id, text, files, quotedFrom: options.quotedFrom, resolve }));
        }
        stopRuntime(runtime);
        const id = generateId();
        update({ queuedCount: runtime.queue.length + 1, pendingInputs: [...(runtime.snapshot.pendingInputs || []), { id, text, files: files.map(toAttachment), quotedFrom: options.quotedFrom }] });
        save();
        return new Promise(resolve => runtime.queue.push({ id, text, files, quotedFrom: options.quotedFrom, resolve }));
    }
    if (!runtime.snapshot.rootPath) {
        toastError('选择一个本地工作区以继续');
        return;
    }
    const folderName = runtime.snapshot.rootPath.split(/[/\\]/).pop() || '';
    if (/^新对话_\d{8}(?:-\d+)?$/.test(folderName) && !runtime.snapshot.messages.some(message => message.role === 'user' && message.content.trim())) {
        const parent = runtime.snapshot.rootPath.replace(/[/\\][^/\\]+$/, '');
        const next = uniqueConversationPath(parent, trimmed);
        if (rootKey(next) !== rootKey(runtime.snapshot.rootPath)) {
            await ensureLocalSkillWorkspaceDirectory(next);
            update({ rootPath: next, binding: bindConversation('studio-home', next, runtime.snapshot.threadId) });
        }
    }

    const preferred = String(runtime.snapshot.modelId || '').trim();
    const webMode = geminiWebMode(preferred);
    if (!webMode && !options.automatic && /^\/goal\s+/.test(trimmed)) {
        if (!presetPlugins(runtime.snapshot.preset, conversationScopeKey('studio-home', runtime.snapshot.rootPath, runtime.snapshot.threadId)).includes('command-goal')) { toastError('当前预设未启用 /goal'); return; }
        try { update({ goal: createHarnessGoal(trimmed.replace(/^\/goal\s+/, ''), 8, runtime.snapshot.goal) }); }
        catch (error) { toastError(error instanceof Error ? error.message : '目标创建失败'); return; }
    }
    if (!webMode && runtime.snapshot.goal?.phase === 'active' && !options.automatic && !/^\/goal\s+/.test(trimmed)) update({ goal: nextHarnessGoalRound(runtime.snapshot.goal) });
    const models = listStudioHomeChatModels();
    const isAntigravity = isAntigravityModel(preferred);
    const modelId = webMode || isAntigravity || (isCodexChatModel(preferred) && models.some((item) => item.id === preferred))
        ? preferred
        : resolveEnhanceChatModelId(preferred);
    const config = GEMINI_WEB_MODELS.find(item => item.id === modelId) ?? antigravityVariant(modelId)?.config ?? models.find((item) => item.id === modelId);
    const existingUser = options.reuseUserMessageId
        ? runtime.snapshot.messages.find(message => message.id === options.reuseUserMessageId && message.role === 'user')
        : undefined;
    const userId = existingUser?.id || generateId();
    const assistantId = generateId();
    const { plan: turnPlan, checks: turnChecks } = continuingHarnessWork(runtime.snapshot.messages, trimmed, options.automatic || runtime.snapshot.goal?.phase === 'active');
    const userMessage: StudioHomeLocalSkillMessage = existingUser || {
        id: userId,
        role: 'user',
        content: trimmed,
        quotedFrom: options.quotedFrom,
        automatic: options.automatic,
        files: files.length ? files.map(toAttachment) : undefined,
        timestamp: Date.now(),
    };
    const assistantMessage: StudioHomeLocalSkillMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        timestamp: Date.now(),
        statusDetail: '正在思考…',
        presetId: runtime.snapshot.preset,
        presetTitle: resolveSessionPreset(runtime.snapshot.preset).title,
        presetPlugins: presetPlugins(runtime.snapshot.preset, conversationScopeKey('studio-home', runtime.snapshot.rootPath, runtime.snapshot.threadId)),
        automatic: options.automatic,
        outcome: 'running',
        toolSteps: [],
        plan: turnPlan || [],
        checks: turnChecks,
        localSkillEdits: [],
        agentMindTrace: [],
    };

    runtime.abort = new AbortController();
    const signal = runtime.abort.signal;
    const requestThreadId = runtime.snapshot.threadId;
    const isCurrent = () => !runtime.removed && runtime.abort?.signal === signal;
    update({
        modelId,
        sending: true,
        statusDetail: '正在思考…',
        messages: existingUser ? [...runtime.snapshot.messages, assistantMessage] : [...runtime.snapshot.messages, userMessage, assistantMessage],
    });
    save();

    if (!config) {
        patchAssistant(assistantId, { content: '发送失败：请先在设置里配置 Chat 模型', statusDetail: '', outcome: 'failed' });
        runtime.abort = null;
        update({ sending: false });
        save();
        toastError('请先在设置里配置 Chat 模型');
        return;
    }

    const notifyCompletion = createTaskCompletionNotifier('agent', {
        id: assistantId, label: 'Agent', modelName: config.modelName || modelId,
        startTime: assistantMessage.timestamp, signal,
    });
    const prior = runtime.snapshot.messages.filter(message => message.id !== userId && message.id !== assistantId);

    try {
        if (webMode) {
            if (runtime.snapshot.goal?.phase === 'active' || /^\/goal\s+/.test(trimmed)) throw new Error('Gemini 网页对话不支持持续目标，请切换到支持工具的模型。');
            const chat = getStudioHomeChat();
            const quote = options.quotedFrom;
            const text = formatChatMessageWithQuote(trimmed, quote);
            const content = await sendHomeGeminiWeb({
                mode: webMode, effort: chat.effort, historyCount: chat.historyCount,
                messages: prior.filter(item => item.outcome !== 'failed' && item.outcome !== 'cancelled'),
                text, files: [...(quote?.files || []).map(file => ({ ...file, type: file.type || 'image/png' })), ...files], signal,
                onStatus: statusDetail => { if (isCurrent() && !signal.aborted) patchAssistant(assistantId, { statusDetail }); },
                onText: content => { if (isCurrent() && !signal.aborted) streamAssistant(assistantId, { content }); },
            });
            if (!isCurrent()) return;
            signal.throwIfAborted();
            patchAssistant(assistantId, { modelName: modelId, content: content.trim() || '模型没有返回内容', outcome: 'answered', statusDetail: '', endedAt: Date.now() });
            if (runtime.snapshot.apiHistory) update({ apiHistory: [...runtime.snapshot.apiHistory, { role: 'user', content: text }, { role: 'assistant', content }] });
            return;
        }
        const history: ChatMessage[] = toLocalSkillHistory(prior);
        const isCodex = isCodexChatModel(config.id);
        const modelCapabilities = { ...config.chatCapabilities, ...getStudioHarnessSettings().inputCapabilities[config.id] };
        const modelName = isCodex || isAntigravity ? config.id : (config.modelName || config.id);
        patchAssistant(assistantId, { modelName, contextWindow: getStudioHarnessSettings().contextWindows[config.id] || config.chatCapabilities?.contextWindow || contextWindowForModel(modelName) });
        const baseUrl = isAntigravity ? '' : (
            apiConfigManager.getResolvedModelBaseUrl(config.id) ||
            config.url ||
            apiConfigManager.getGlobalBaseUrl()
        ).replace(/\/+$/, '');
        const apiKey = isAntigravity ? '' : isCodex ? 'codex' : resolveStudioHomeApiKey(config, true);
        if (!isAntigravity && !isCodex && !apiKey && !allowsLocalNoAuth(config, baseUrl)) throw new Error('请先在模型接口配置里填写 API Key');

        const extra = studioComposerAttachmentText(files);
        const skillPackage = runtime.snapshot.skillPackageId && runtime.snapshot.rootPath
            ? await harnessSkillPackageTurn(conversationScopeKey('studio-home', runtime.snapshot.rootPath, requestThreadId), runtime.snapshot.rootPath, runtime.snapshot.skillPackageId,
                runtime.snapshot.messages.some(message => message.role === 'assistant' && message.id !== assistantId))
            : null;
        const boundSkill = skillPackage?.boundSkill ?? (runtime.snapshot.canvasSkillId
            ? await loadCanvasLibrarySkill(`canvas:${runtime.snapshot.canvasSkillId}`)
            : null);
        const quotedFrom = options.quotedFrom ? { ...options.quotedFrom } : undefined;
        if (quotedFrom) {
            const source = runtime.snapshot.messages.find(message => message.id === quotedFrom.messageId)!;
            quotedFrom.imageGenerations = source.imageGenerations;
            quotedFrom.files = source.imageGenerations?.length
                ? await loadHarnessQuotedImageFiles(source.imageSourceScope || conversationScopeKey('studio-home', runtime.snapshot.rootPath, requestThreadId), source.imageGenerations)
                : undefined;
        }
        const userText = [studioLocalSkillUserContent(trimmed, quotedFrom), extra].filter(Boolean).join('\n\n');
        const userParts: LocalSkillUserPart[] = [{ type: 'text', text: userText || '请查看附件' }];
        const officialMimo = !isCodex && (
            isMimoOfficialChatModel(config.id) ||
            isMimoOfficialUrl(config.url) ||
            isMimoOfficialUrl(baseUrl)
        );
        const quoteFiles = (quotedFrom?.files || []).map(file => Object.assign(new File([], file.name, { type: file.type }), {
            isImage: true, _assetId: file._assetId, _ossRemoteUrl: file._ossRemoteUrl, url: file.url, preview: file.preview,
        }));
        const mediaOptions = { apiKey, baseUrl, mimoVideo: officialMimo, codex: isCodex, antigravity: isAntigravity, capabilities: modelCapabilities };
        const media = await resolveStudioComposerMedia([...quoteFiles, ...files], mediaOptions);
        if (quotedFrom?.files) quotedFrom.files = media.files.slice(0, quoteFiles.length).map(toAttachment);
        update({ messages: runtime.snapshot.messages.map(message => message.id === userId ? { ...message, quotedFrom, files: media.files.slice(quoteFiles.length).map(toAttachment) } : message) });
        if (media.files.length) await save(true);
        await ensureProjectMemoryHydrated();
        captureStudioHarnessMemory(runtime.snapshot.messages, requestThreadId);
        for (const part of media.parts) {
            if (part.type === 'video_url') {
                userParts.push({
                    type: 'video_url',
                    video_url: { url: part.video_url.url },
                    fps: part.fps,
                    media_resolution: part.media_resolution,
                });
                continue;
            }
            if (part.image_url?.url) userParts.push({ type: 'image_url', image_url: { url: part.image_url.url } });
        }
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        // Homepage conversations do not write to the canvas personal-memory store.

        let apiHistory = completedHistory(runtime.snapshot.apiHistory);
        if (!apiHistory && runtime.snapshot.forkedFrom) {
            apiHistory = [];
            for (const message of history) {
                if (message.role === 'user') {
                    const attachments = message.files || [];
                    const previousMedia = await resolveStudioComposerMedia(attachments.map(file => ({ ...file, type: file.type || '' })), mediaOptions);
                    const content = [message.content, studioComposerAttachmentText(attachments.map(file => ({ ...file, type: file.type || '' })))].filter(Boolean).join('\n\n');
                    apiHistory.push({ role: 'user', content: previousMedia.parts.length ? [{ type: 'text', text: content || '请查看附件' }, ...previousMedia.parts] : content });
                } else if (message.role === 'assistant') apiHistory.push({ role: 'assistant', content: message.content + (message.toolSteps?.length ? `\n历史工具记录（仅供回查，不自动重放）：${JSON.stringify(message.toolSteps.map(step => ({ reference: `${message.id}/${step.id}`, tool: step.tool, summary: step.summary, ok: step.ok })))}` : '') });
            }
        }
        const result = await runLocalSkillAgentLoop({
            boundSkill,
            boundSkillIntro: skillPackage?.boundSkillIntro,
            codexThreadId: runtime.snapshot.codexThreadId,
            onCodexThread: async codexThreadId => { if (!isCurrent() || signal.aborted) throw new DOMException('Aborted', 'AbortError'); update({ codexThreadId }); await persist(runtime.snapshot, true); },
            coding: true,
            harnessImages: {
                workspaceRoot: runtime.snapshot.rootPath,
                scope: conversationScopeKey('studio-home', runtime.snapshot.rootPath, requestThreadId),
                messageId: assistantId,
                ...latestUserImageReferences(runtime.snapshot.messages),
                prefs: currentHarnessImagePrefs(),
                videoPrefs: currentHarnessVideoPrefs(),
                onCreated: async reference => {
                    const message = runtime.snapshot.messages.find(message => message.id === assistantId);
                    if (!message) throw new Error('原始对话消息已移除，尚未提交生图');
                    patchAssistant(assistantId, { imageGenerations: [...(message.imageGenerations || []).filter(item => item.requestId !== reference.requestId), reference] });
                    await save(true);
                },
            },
            harnessScope: conversationScopeKey('studio-home', runtime.snapshot.rootPath, requestThreadId),
            harnessLimits: readHarnessPluginConfig(conversationScopeKey('studio-home', runtime.snapshot.rootPath, requestThreadId)),
            goal: runtime.snapshot.goal,
            facts: runtime.snapshot.facts,
            plan: turnPlan,
            checks: turnChecks,
            automatic: options.automatic,
            rootPath: runtime.snapshot.rootPath,
            baseUrl,
            apiKey,
            modelId: config.id,
            modelName,
            apiProtocol: config.chatProtocol,
            nativeChat: config.nativeChat,
            modelCapabilities: { ...modelCapabilities, contextWindow: getStudioHarnessSettings().contextWindows[config.id] || config.chatCapabilities?.contextWindow || contextWindowForModel(modelName) },
            channelGroups: config.channelGroups,
            userText,
            requestText: trimmed,
            userParts,
            apiHistory,
            contextLog: runtime.snapshot.contextLog,
            historyMessages: history,
            memorySessionId: requestThreadId,
            permission: runtime.snapshot.permission,
            preset: runtime.snapshot.preset,
            skillId: agentWorkspaceSourceId(runtime.snapshot.rootPath),
            projectId: null,
            reasoningEffort: getStudioHomeChat().effort,
            webSearchEnabled: (config.id.startsWith('openrouter:') || supportsDeepSeekOfficialWebSearch(config.id, baseUrl, config.modelName)) && getStudioHomeChat().webSearchEnabled,
            signal,
            callbacks: {
                onGoal: goal => { if (isCurrent() && !signal.aborted) update({ goal }); },
                onFacts: facts => { if (isCurrent() && !signal.aborted) update({ facts }); },
                onUserQuestions: (request, questionSignal = signal) => {
                    if (!isCurrent() || questionSignal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
                    if (runtime.snapshot.questions) return Promise.reject(new Error('已有问题等待回答，请在同一次调用中组合问题'));
                    update({ questions: request });
                    return new Promise<HarnessAnswer[]>((resolve, reject) => {
                        const abort = () => reject(new DOMException('Aborted', 'AbortError'));
                        runtime.answerQuestions = answers => { questionSignal.removeEventListener('abort', abort); resolve(answers); };
                        questionSignal.addEventListener('abort', abort, { once: true });
                    }).finally(() => { runtime.answerQuestions = undefined; if (isCurrent() && !signal.aborted) update({ questions: undefined }); });
                },
                onModelCall: call => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find(item => item.id === assistantId);
                    patchAssistant(assistantId, { modelCalls: [...(current?.modelCalls || []).filter(item => item.id !== call.id), call],
                        ...(call.endedAt ? { agentMindTrace: current?.agentMindTrace?.map(trace => trace.id === `reasoning-${call.id}` ? { ...trace, endedAt: call.endedAt, status: call.failed ? 'error' as const : 'done' as const } : trace) } : {}) });
                },
                ...harnessExecutionArchive(requestThreadId, assistantId),
                onPlan: plan => { if (isCurrent() && !signal.aborted) patchAssistant(assistantId, { plan }); },
                onTaskResult: taskResult => { if (isCurrent() && !signal.aborted) patchAssistant(assistantId, { taskResult }); },
                onChecks: checks => { if (isCurrent() && !signal.aborted) patchAssistant(assistantId, { checks }); },
                drainSteering: async () => {
                    const batch = runtime.steering.splice(0);
                    if (!batch.length || !isCurrent() || signal.aborted) {
                        runtime.steering.unshift(...batch);
                        return [];
                    }
                    const deferred = batch.filter(item => item.files.length > 0);
                    const ready = batch.filter(item => item.files.length === 0);
                    runtime.steering.unshift(...deferred);
                    if (!ready.length) return [];
                    ready.forEach(item => item.resolve());
                    update({ statusDetail: '已并入当前任务' });
                    return ready.map(item => ({ role: 'user' as const, requestText: item.text, content: studioLocalSkillUserContent(item.text.trim(), item.quotedFrom) || item.text }));
                },
                onCheckpoint: async (apiHistory) => {
                    if (!isCurrent() || signal.aborted) throw new DOMException('Aborted', 'AbortError');
                    update({ apiHistory: structuredClone(apiHistory) });
                    await save(true);
                },
                onContextLogUpdate: contextLog => { if (isCurrent() && !signal.aborted) update({ contextLog }); },
                onOpenRouterInfo: openRouterReply => { if (isCurrent() && !signal.aborted) patchAssistant(assistantId, { openRouterReply }); },
                onCodexUsage: (usage) => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find((item) => item.id === assistantId);
                    patchAssistant(assistantId, { usage, usageLedger: accumulateHarnessUsage(current?.usageLedger, usage) });
                },
                onContextParts: (contextParts) => { if (isCurrent() && !signal.aborted) patchAssistant(assistantId, { contextParts }); },
                onReasoning: (text, block) => {
                    if (!isCurrent() || signal.aborted) return;
                    const preview = text;
                    if (!preview) return;
                    const current = runtime.snapshot.messages.find((item) => item.id === assistantId);
                    const trace = { id: block ? `reasoning-${block.id}` : 'reasoning-live', kind: 'thought' as const, label: '模型公开思考', preview, startedAt: block?.startedAt || Date.now(), status: 'running' as const };
                    streamAssistant(assistantId, {
                        firstTokenAt: current?.firstTokenAt || Date.now(),
                        agentMindTrace: upsertTrace(current?.agentMindTrace || [], trace),
                    });
                },
                onDiscardDraft: () => { if (isCurrent() && !signal.aborted) patchAssistant(assistantId, { codeDrafts: [] }); },
                onCodeDraft: (draft) => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find(item => item.id === assistantId);
                    const drafts = current?.codeDrafts || [];
                    const previous = drafts.find(item => item.id === draft.id);
                    if (previous?.content === draft.content && previous.path === draft.path) return;
                    streamAssistant(assistantId, { codeDrafts: [...drafts.filter(item => item.id !== draft.id), draft] });
                },
                onStatus: (_status, detail) => {
                    if (!isCurrent() || signal.aborted) return;
                    update({ statusDetail: detail || '' });
                    patchAssistant(assistantId, { statusDetail: detail || '' });
                },
                onTextUpdate: (content) => { if (isCurrent() && !signal.aborted) streamAssistant(assistantId, { content }); },
                onTextDraft: (content) => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find((item) => item.id === assistantId);
                    streamAssistant(assistantId, { content, firstTokenAt: current?.firstTokenAt || (content ? Date.now() : undefined) });
                },
                onToolStepStart: (step) => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find((item) => item.id === assistantId);
                    patchAssistant(assistantId, {
                        toolSteps: [...(current?.toolSteps || []).filter((item) => item.id !== step.id), { ...step, ok: true, status: 'running' }],
                        statusDetail: step.summary,
                    });
                },
                onToolStep: (step) => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find((item) => item.id === assistantId);
                    patchAssistant(assistantId, {
                        toolSteps: [...(current?.toolSteps || []).filter((item) => item.id !== step.id), step],
                    });
                },
                onFileEdit: (edit) => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find((item) => item.id === assistantId);
                    patchAssistant(assistantId, {
                        codeDrafts: current?.codeDrafts?.filter(draft => draft.id !== edit.toolCallId),
                        localSkillEdits: [...(current?.localSkillEdits || []).filter((item) => item.undoId !== edit.undoId), edit],
                    });
                },
                onMindTrace: (item) => {
                    if (!isCurrent() || signal.aborted) return;
                    const current = runtime.snapshot.messages.find((msg) => msg.id === assistantId);
                    patchAssistant(assistantId, {
                        agentMindTrace: upsertTrace(current?.agentMindTrace || [], item),
                    });
                },
            },
        });
        if (!isCurrent()) return;
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        patchAssistant(assistantId, {
            content: result.content || '模型没有返回最终说明。',
            outcome: result.outcome || 'answered',
            codeDrafts: [],
            toolSteps: result.toolSteps,
            localSkillEdits: result.edits,
            statusDetail: '',
            endedAt: Date.now(),
        });
        save();
    } catch (error) {
        if (!isCurrent()) return;
        patchAssistant(assistantId, { outcome: signal.aborted ? 'cancelled' : 'failed', endedAt: Date.now(), statusDetail: signal.aborted ? '已停止 · 未确认的执行结果需核实' : '执行失败' });
        if (signal.aborted) {
            patchAssistant(assistantId, { statusDetail: '' });
        } else {
            const message = error instanceof Error ? error.message : '发送失败';
            const current = runtime.snapshot.messages.find((item) => item.id === assistantId);
            const prior = current?.content?.trim() || '';
            const failure = `发送失败：${message}`;
            patchAssistant(assistantId, { content: prior && !prior.includes(failure) ? `${prior}\n\n${failure}` : failure, statusDetail: '' });
            toastError(message);
        }
        save();
    } finally {
        if (isCurrent()) {
            const current = runtime.snapshot.messages.find(item => item.id === assistantId);
            patchAssistant(assistantId, { codeDrafts: [], agentMindTrace: current?.agentMindTrace?.map(trace => trace.status === 'running' ? { ...trace, status: signal.aborted || current.outcome === 'failed' ? 'error' : 'done', endedAt: Date.now() } : trace) });
            await save();
            void publishStudioHomeConversationFile(runtime.snapshot.rootPath, runtime.snapshot.messages, runtime.snapshot.threadId);
            runtime.abort = null;
            update({ sending: false, statusDetail: '' });
            const queued = runtime.queue.shift();
            update({ queuedCount: runtime.queue.length, pendingInputs: runtime.snapshot.pendingInputs?.filter(item => item.id !== queued?.id) });
            runtime.steering ??= [];
            const steered = queued || signal.aborted ? [] : runtime.steering.splice(0);
            if (signal.aborted) runtime.steering.splice(0).forEach(item => item.resolve());
            const nextSteer = steered.shift();
            if (nextSteer) runtime.queue.push(...steered);
            if (queued) void sendStudioHomeLocalSkill(queued.text, queued.files, targetThreadId, { quotedFrom: queued.quotedFrom }).finally(queued.resolve);
            else if (nextSteer) void sendStudioHomeLocalSkill(nextSteer.text, nextSteer.files, targetThreadId, { quotedFrom: nextSteer.quotedFrom, reuseUserMessageId: nextSteer.id }).finally(nextSteer.resolve);
            else if (!signal.aborted && runtime.snapshot.goal?.phase === 'active') {
                const last = runtime.snapshot.messages.find(message => message.id === assistantId);
                if (!['failed', 'cancelled', 'interrupted', 'needs_input'].includes(last?.outcome || '')) {
                    const next = nextHarnessGoalRound(runtime.snapshot.goal);
                    update({ goal: next });
                    try { await save(true); }
                    catch { update({ goal: next ? { ...next, phase: 'paused', blockedReason: '目标记录保存失败，请检查本地存储后继续' } : undefined }); toastError('目标记录保存失败，自动继续已暂停'); return; }
                    if (next?.phase === 'active') void sendStudioHomeLocalSkill(`【持续目标自动继续】${next.objective}\n这是同一目标的自动继续，不是新的用户指令。先核对已有结果，继续未完成工作；完成后登记 task_result 并更新目标。`, [], targetThreadId, { automatic: true });
                } else { update({ goal: { ...runtime.snapshot.goal, phase: 'paused', revision: runtime.snapshot.goal.revision + 1 } }); await save(); }
            }
            if (!queued && !runtime.abort && (!runtime.snapshot.goal || runtime.snapshot.goal.phase === 'complete')) {
                const imageIds = current?.imageGenerations?.flatMap(reference => reference.historyIds) || [];
                const imageNodes = imageIds.map(id => getHarnessImages().find(record => record.item.id === id)?.item.sourceNodeId).filter((id): id is string => !!id);
                if (imageNodes.length === imageIds.length && (['completed', 'answered'].includes(current?.outcome || '') ||
                    (current?.outcome === 'submitted' && imageNodes.length > 0))) notifyCompletion(imageNodes);
            }
        }
    }
}

export function listStudioHomeLocalSkillWorkspaces(): string[] {
    return loadKnownLocalSkillWorkspaces(undefined, HOME_SCOPE);
}

/** Share a directory with other Studio tools without changing the active conversation. */
export function registerStudioHomeLocalSkillWorkspace(path: string): void {
    rememberLocalSkillWorkspace(path, HOME_SCOPE);
    emit(true);
}

/** Unregister the homepage workspace without removing its conversations or files. */
export function unregisterStudioHomeLocalSkillWorkspace(path: string): void {
    forgetLocalSkillWorkspace(path, HOME_SCOPE);
    emit(true);
}

/** Sidebar selection and workspace membership do not change with streamed output. */
export function getStudioHomeLocalSkillNavigation() { return navigation; }
export function useStudioHomeLocalSkillNavigation() {
    return useSyncExternalStore(subscribeStudioHomeLocalSkill, getStudioHomeLocalSkillNavigation, getStudioHomeLocalSkillNavigation);
}

const SERVER_SNAPSHOT: LocalSkillState = {
    rootPath: '',
    threadId: '',
    permission: 'ask',
    preset: 'standard',
    modelId: '',
    sending: false,
    statusDetail: '',
    messages: [],
    codePreview: null,
};

export function useStudioHomeLocalSkill(): LocalSkillState {
    return useSyncExternalStore(subscribeStudioHomeLocalSkill, () => state, () => SERVER_SNAPSHOT);
}

export async function dispatchStudioHomeSchedule(schedule: HarnessSchedule): Promise<void | 'busy'> {
    if (schedule.scope.startsWith('studio-bot:')) return (await import('./studioBotSchedules')).dispatchBotSchedule(schedule);
    const [surface, rootKey, threadKey] = schedule.scope.split(':');
    if (surface !== 'studio-home' || !rootKey || !threadKey) throw new Error('定时任务不是首页对话');
    const root = decodeURIComponent(rootKey), threadId = decodeURIComponent(threadKey);
    const thread = getStudioHomeThreads().find(row => row.id === threadId);
    if (!thread || thread.archived) throw new Error('所属对话已移除或归档');
    const saved = runtimes.get(threadId)?.snapshot || await readLocalSkillRecord<LocalSkillState>(`thread:${threadId}`);
    if (!saved || !isStudioHomeConversation(saved) || !ownsConversation(saved, root, threadId)) throw new Error('定时任务与工作区归属不一致');
    if (runtimes.get(threadId)?.abort) return 'busy';
    runtimeFor(runtimes.has(threadId) ? saved : recovered(saved));
    await sendStudioHomeLocalSkill(schedule.prompt, [], threadId, { automatic: true });
    const messages = runtimes.get(threadId)?.snapshot.messages || [];
    const last = messages[messages.length - 1];
    // 'submitted' means background generation was accepted; it finishes outside this run.
    if (!last || !['completed', 'answered', 'submitted'].includes(last.outcome || '')) throw new Error(last?.content || last?.statusDetail || '定时执行未完成');
}

if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
    const stopScheduleTimer = startHarnessScheduleTimer(dispatchStudioHomeSchedule);
    import.meta.hot?.dispose(stopScheduleTimer);
}

if (typeof indexedDB !== 'undefined' && state.threadId) {
    const initial = state;
    void readLocalSkillRecord<LocalSkillState>(`thread:${initial.threadId}`).then(saved => {
        if (saved && isStudioHomeConversation(saved) && ownsConversation(saved, initial.rootPath, initial.threadId) && state === initial) { setState(recovered(saved)); runtimeFor(); }
    }).catch(() => undefined);
}
