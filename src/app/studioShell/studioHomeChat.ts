import { createTaskCompletionNotifier } from '../../utils/taskCompletionNotification';
import { allowsLocalNoAuth } from '../../utils/localApiAuth';
import { isTeachingMode } from '../../utils/teachingMode';
import { useSyncExternalStore } from 'react';
import { createFrameCoalescer } from '../../utils/frameCoalescer';
import { apiConfigManager } from '../../config';
import type { ApiConfig } from '../../config/api.types';
import { isOpenRouterModel } from '../../config/openRouterModels';
import { isGoogleChatOfficialModel } from '../../config/googleOfficialModels';
import { supportsDeepSeekOfficialWebSearch } from '../../utils/deepseekAnthropicChat';
import type { ChatPanelAttachmentFile } from '../../components/panels/chatAttachmentFiles';
import { antigravityVariant, withAntigravityModels } from '../../config/antigravityModels';
import { GEMINI_WEB_MODELS, geminiWebMode } from '../../config/geminiWebModels';
import { completeAntigravityHarnessTurn } from '../../services/antigravityChat';
import { isCodexChatModel, withCodexChatModels } from '../../utils/codexChat';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { isGeminiChatModel, loadChatGeminiApiFormat, saveChatGeminiApiFormat, type AgentChatMessage, type GeminiChatApiFormat } from '../../utils/geminiChatApi';
import { generateId } from '../../utils/helpers';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { listEnhanceChatModels, resolveEnhanceChatModelId } from '../../utils/promptEnhance';
import { DEFAULT_REASONING_EFFORT, type ReasoningEffort } from '../../utils/reasoningEffort';
import { toastError } from '../../utils/toastStore';
import { buildPriorHistoryApiMessages, fetchMediaUrlAsBlobForChat } from '../../utils/chatLocalMedia';
import { isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';
import { resolveStudioComposerMedia, sendHomeGeminiWeb, studioComposerAttachmentText } from './studioHomeComposerMedia';
import { assertHarnessMediaInput } from '../../utils/harnessModelCapabilities';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { isDeepSeekOfficialChatModel, isDeepSeekOfficialUrl } from '../../utils/deepseekOfficial';
import { buildMimoOfficialSystemPrompt, isMimoOfficialChatModel, isMimoOfficialUrl } from '../../utils/mimoOfficial';
import { runCodexConversation } from '../../services/codexChat.service';
import type { ChatFile, ChatMessage } from '../../types';
import {
    STUDIO_HOME_CHAT_HISTORY_DEFAULT,
    STUDIO_HOME_CHAT_LS_KEY,
    STUDIO_HOME_CHAT_MODEL_LS_KEY,
    STUDIO_HOME_REASONING_LS_KEY,
    STUDIO_HOME_PLATFORM_GROUP_LS_KEY,
    buildStudioHomeApiMessages,
    buildStudioHomeChatSystemContent,
    isFailedStudioHomeChatMessage,
    studioHomeMessagesForMemory,
    normalizeStudioHomeHistoryCount,
    persistableMessages,
    persistablePreview,
    type StudioHomeChatAttachment,
    type StudioHomeChatMessage,
} from './studioHomeChatMessages';
import { getStudioHomeThreads, renameStudioHomeThread, STUDIO_HOME_CHAT_THREAD_ID, upsertStudioHomeThread } from './studioHomeThreads';
import { setStudioBusy } from './studioActivity';
import type { ChatContent } from './contentLibraryTypes';
import { touchLibrarySource } from './contentLibrarySource';

export {
    STUDIO_HOME_CHAT_LS_KEY,
    STUDIO_HOME_CHAT_MODEL_LS_KEY,
    STUDIO_HOME_PLATFORM_GROUP_LS_KEY,
    buildStudioHomeApiMessages,
    usesCanvasChatStorage,
} from './studioHomeChatMessages';
export type { StudioHomeChatAttachment, StudioHomeChatMessage } from './studioHomeChatMessages';

const STUDIO_HOME_HISTORY_LS_KEY = 'qiaodoumayi_studio_home_chat_history';

type HomeChatState = {
    threadId: string;
    messages: StudioHomeChatMessage[];
    modelId: string;
    effort: ReasoningEffort;
    geminiFormat: GeminiChatApiFormat;
    platformGroup: string;
    historyCount: number;
    webSearchEnabled: boolean;
    sending: boolean;
};

type Listener = () => void;

function readLs(key: string): string {
    try {
        return String(localStorage.getItem(key) || '').trim();
    } catch {
        return '';
    }
}

function writeLs(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        /* ignore */
    }
}

const STUDIO_HOME_CHAT_THREADS_LS_KEY = 'qiaodoumayi_studio_home_chat_threads';

function normalizeMessages(raw: unknown): StudioHomeChatMessage[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string')
        .map((item) => ({
            id: String(item.id || generateId()),
            role: item.role,
            content: String(item.content || ''),
            files: Array.isArray(item.files) ? item.files : undefined,
            quotedFrom: item.quotedFrom,
            ...(Array.isArray(item.imageGenerations) && {
                imageGenerations: item.imageGenerations.filter((ref: {requestId?: string; historyIds?: string[]}) => ref && typeof ref.requestId === 'string' && Array.isArray(ref.historyIds)),
                imageSourceScope: typeof item.imageSourceScope === 'string' ? item.imageSourceScope : undefined,
            }),
            failed: typeof item.failed === 'boolean' ? item.failed : undefined,
            timestamp: Number(item.timestamp) || Date.now(),
            openRouterReply: item.openRouterReply,
        }));
}

function readPersistedMessages(): StudioHomeChatMessage[] {
    try {
        return normalizeMessages(JSON.parse(readLs(STUDIO_HOME_CHAT_LS_KEY) || '[]'));
    } catch {
        return [];
    }
}

function readExtraThreads(): Record<string, StudioHomeChatMessage[]> {
    try {
        const raw = JSON.parse(readLs(STUDIO_HOME_CHAT_THREADS_LS_KEY) || '{}');
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
        return raw as Record<string, StudioHomeChatMessage[]>;
    } catch {
        return {};
    }
}

function readThreadMessages(id: string): StudioHomeChatMessage[] {
    if (id === STUDIO_HOME_CHAT_THREAD_ID) return readPersistedMessages();
    return normalizeMessages(readExtraThreads()[id]);
}

function writeThreadMessages(id: string, messages: StudioHomeChatMessage[]): void {
    const body = persistableMessages(messages);
    if (id === STUDIO_HOME_CHAT_THREAD_ID) {
        writeLs(STUDIO_HOME_CHAT_LS_KEY, JSON.stringify(body));
        return;
    }
    const extra = readExtraThreads();
    extra[id] = body;
    writeLs(STUDIO_HOME_CHAT_THREADS_LS_KEY, JSON.stringify(extra));
}

function readPersistedModelId(): string {
    return readLs(STUDIO_HOME_CHAT_MODEL_LS_KEY) || resolveEnhanceChatModelId();
}

function readPersistedEffort(): ReasoningEffort {
    const raw = readLs(STUDIO_HOME_REASONING_LS_KEY);
    return raw ? raw as ReasoningEffort : DEFAULT_REASONING_EFFORT;
}

function readPersistedPlatformGroup(): string {
    return readLs(STUDIO_HOME_PLATFORM_GROUP_LS_KEY) || PLATFORM_GROUP_AUTO;
}

function readPersistedHistoryCount(): number {
    return normalizeStudioHomeHistoryCount(readLs(STUDIO_HOME_HISTORY_LS_KEY));
}

let activeThreadId = isTeachingMode() ? 'studio-home-chat-teaching' : STUDIO_HOME_CHAT_THREAD_ID;
let state: HomeChatState = {
    threadId: activeThreadId,
    messages: typeof window === 'undefined' ? [] : readThreadMessages(activeThreadId),
    modelId: typeof window === 'undefined' ? '' : readPersistedModelId(),
    effort: typeof window === 'undefined' ? DEFAULT_REASONING_EFFORT : readPersistedEffort(),
    geminiFormat: typeof window === 'undefined' ? 'openai' : loadChatGeminiApiFormat(),
    platformGroup: typeof window === 'undefined' ? PLATFORM_GROUP_AUTO : readPersistedPlatformGroup(),
    historyCount: typeof window === 'undefined' ? STUDIO_HOME_CHAT_HISTORY_DEFAULT : readPersistedHistoryCount(),
    webSearchEnabled: typeof window !== 'undefined' && readLs('qiaodoumayi_studio_home_openrouter_web_search') === 'true',
    sending: false,
};
const listeners = new Set<Listener>();
type ChatRuntime = { messages: StudioHomeChatMessage[]; sending: boolean; abort: AbortController | null };
const chatRuntimes = new Map<string, ChatRuntime>();

function chatRuntime(id: string): ChatRuntime {
    let runtime = chatRuntimes.get(id);
    if (!runtime) {
        const current = id === state.threadId;
        runtime = { messages: current ? state.messages : [], sending: current ? state.sending : false, abort: null };
        chatRuntimes.set(id, runtime);
    }
    return runtime;
}

function commitChatThread(threadId: string, patch: { messages?: StudioHomeChatMessage[]; sending?: boolean }, streaming = false): void {
    const runtime = chatRuntime(threadId);
    if (patch.messages) runtime.messages = patch.messages;
    if (patch.sending !== undefined) runtime.sending = patch.sending;
    setStudioBusy('chat', threadId, runtime.sending);
    if (state.threadId !== threadId) return;
    state = { ...state, threadId, messages: runtime.messages, sending: runtime.sending };
    if (streaming) streamEmit.schedule(); else emit();
}

if (state.messages.length && !getStudioHomeThreads().some(thread => thread.id === activeThreadId)) {
    const first = state.messages.find((item) => item.role === 'user' && item.content.trim());
    upsertStudioHomeThread({
        id: activeThreadId,
        kind: 'chat',
        title: first?.content.trim().slice(0, 32) || '新对话',
    });
}

// Streaming deltas arrive once per token; listeners only need them once per frame.
const streamEmit = createFrameCoalescer(() => emit());

function emit(): void {
    streamEmit.cancel();
    listeners.forEach((listener) => listener());
}

function setState(patch: Partial<HomeChatState>): void {
    state = { ...state, ...patch };
    emit();
}

function persist(threadId = activeThreadId): void {
    touchLibrarySource('chat', threadId);
    const runtime = chatRuntimes.get(threadId);
    const messages = threadId === activeThreadId ? state.messages : (runtime?.messages ?? []);
    writeThreadMessages(threadId, messages);
    if (state.modelId) writeLs(STUDIO_HOME_CHAT_MODEL_LS_KEY, state.modelId);
    if (state.effort) writeLs(STUDIO_HOME_REASONING_LS_KEY, state.effort);
    if (state.platformGroup) writeLs(STUDIO_HOME_PLATFORM_GROUP_LS_KEY, state.platformGroup);
    writeLs(STUDIO_HOME_HISTORY_LS_KEY, String(state.historyCount || STUDIO_HOME_CHAT_HISTORY_DEFAULT));
    const first = messages.find((item) => item.role === 'user' && item.content.trim());
    upsertStudioHomeThread({
        id: threadId,
        kind: 'chat',
        title: first?.content.trim().slice(0, 32) || '新对话',
        updatedAt: messages.reduce((latest, message) => Math.max(latest, message.timestamp), 0) || undefined,
    });
}

export function subscribeStudioHomeChat(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getStudioHomeChat(): HomeChatState {
    return state;
}

export function exportStudioHomeChat(threadId: string): ChatContent {
    const member = getStudioHomeThreads().find(thread => thread.id === threadId && thread.kind === 'chat');
    if (!member && threadId !== state.threadId) throw new Error('这条对话已不存在');
    const messages = threadId === state.threadId ? state.messages : chatRuntimes.get(threadId)?.messages || readThreadMessages(threadId);
    return JSON.parse(JSON.stringify({ kind: 'chat', threadId, messages, modelId: state.modelId, effort: state.effort, platformGroup: state.platformGroup, historyCount: state.historyCount }));
}

export function importStudioHomeChat(content: ChatContent, title: string): string {
    const id = `chat_${generateId()}`;
    const messages = normalizeMessages(content.messages);
    // Write the new bucket before changing the active conversation. Quota errors are actionable.
    localStorage.setItem(STUDIO_HOME_CHAT_THREADS_LS_KEY, JSON.stringify({ ...readExtraThreads(), [id]: persistableMessages(messages) }));
    if (state.messages.length) persist();
    activeThreadId = id;
    chatRuntimes.set(id, { messages, sending: false, abort: null });
    state = { threadId: id, messages, modelId: content.modelId, effort: content.effort, geminiFormat: state.geminiFormat, platformGroup: content.platformGroup, historyCount: normalizeStudioHomeHistoryCount(content.historyCount), webSearchEnabled: state.webSearchEnabled, sending: false };
    upsertStudioHomeThread({ id, kind: 'chat', title });
    renameStudioHomeThread(id, title);
    emit();
    return id;
}

export function listStudioHomeChatModels(selected?: string): ApiConfig[] {
    return withAntigravityModels(withCodexChatModels(listEnhanceChatModels()), selected);
}

export function setStudioHomeChatModel(modelId: string): void {
    const id = String(modelId || '').trim();
    if (!id) return;
    setState({ modelId: id });
    writeLs(STUDIO_HOME_CHAT_MODEL_LS_KEY, id);
}

export function setStudioHomeReasoningEffort(effort: ReasoningEffort): void {
    setState({ effort });
    writeLs(STUDIO_HOME_REASONING_LS_KEY, effort);
}

export function setStudioHomeGeminiApiFormat(format: GeminiChatApiFormat): void {
    const next = format === 'gemini-official' ? 'gemini-official' : 'openai';
    setState({ geminiFormat: next });
    saveChatGeminiApiFormat(next);
}

export function setStudioHomeWebSearch(enabled: boolean): void {
    setState({ webSearchEnabled: enabled });
    writeLs('qiaodoumayi_studio_home_openrouter_web_search', String(enabled));
}

export function setStudioHomeHistoryCount(count: number): void {
    const next = normalizeStudioHomeHistoryCount(count);
    setState({ historyCount: next });
    writeLs(STUDIO_HOME_HISTORY_LS_KEY, String(next));
}

export function setStudioHomePlatformGroup(group: string): void {
    const next = String(group || '').trim() || PLATFORM_GROUP_AUTO;
    setState({ platformGroup: next });
    writeLs(STUDIO_HOME_PLATFORM_GROUP_LS_KEY, next);
}

export function resolveStudioHomeApiKey(config: ApiConfig, localSkill = false, platformGroup = state.platformGroup): string {
    const baseUrl = (
        apiConfigManager.getResolvedModelBaseUrl(config.id) ||
        config.url ||
        apiConfigManager.getGlobalBaseUrl()
    ).replace(/\/+$/, '');
    return resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), undefined, {
        platformGroup,
        modelId: config.id,
        modelName: config.modelName,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
        allowPlatformGroupOverride: localSkill,
    });
}

export function clearStudioHomeChat(): void {
    const runtime = chatRuntime(activeThreadId);
    runtime.abort?.abort();
    runtime.abort = null;
    commitChatThread(activeThreadId, { messages: [], sending: false });
    persist();
}

export function removeStudioHomeChatMessage(id: string): void {
    const runtime = chatRuntime(activeThreadId);
    if (runtime.sending || !runtime.messages.some(message => message.id === id)) return;
    commitChatThread(activeThreadId, { messages: runtime.messages.filter(message => message.id !== id) });
    persist();
}

export function startStudioHomeChat(): void {
    const runtime = chatRuntime(activeThreadId);
    runtime.abort?.abort();
    runtime.abort = null;
    runtime.messages = [];
    runtime.sending = false;
    setStudioBusy('chat', activeThreadId, false);
    setState({ messages: [], sending: false });
}

export function beginNewStudioHomeChat(): void {
    const current = chatRuntime(activeThreadId);
    if (!state.messages.length && !current.sending) return;
    persist();
    activeThreadId = `chat_${generateId()}`;
    const runtime = chatRuntime(activeThreadId);
    runtime.messages = [];
    runtime.sending = false;
    runtime.abort = null;
    state = { ...state, threadId: activeThreadId, messages: [], sending: false };
    emit();
}

export function openStudioHomeChat(id = activeThreadId): void {
    const existing = chatRuntimes.get(id);
    if (existing?.sending) {
        if (id !== activeThreadId) persist(activeThreadId);
        activeThreadId = id;
        state = { ...state, threadId: id, messages: existing.messages, sending: true };
        emit();
        return;
    }
    if (id === activeThreadId && state.messages.length) return;
    const messages = readThreadMessages(id);
    if (!messages.length) {
        toastError('这条对话的历史内容未找到，可能已被清空');
        return;
    }
    if (state.messages.length && id !== activeThreadId) persist();
    activeThreadId = id;
    const runtime = chatRuntime(id);
    runtime.messages = messages;
    runtime.sending = false;
    state = { ...state, threadId: id, messages, sending: false };
    emit();
}

export function removeStudioHomeChatThread(id: string): void {
    if (id === STUDIO_HOME_CHAT_THREAD_ID) writeLs(STUDIO_HOME_CHAT_LS_KEY, '[]');
    else {
        const extra = readExtraThreads();
        delete extra[id];
        writeLs(STUDIO_HOME_CHAT_THREADS_LS_KEY, JSON.stringify(extra));
    }
    const runtime = chatRuntimes.get(id);
    runtime?.abort?.abort();
    chatRuntimes.delete(id);
    setStudioBusy('chat', id, false);
    if (activeThreadId !== id) return;
    activeThreadId = `chat_${generateId()}`;
    setState({ threadId: activeThreadId, messages: [], sending: false });
}

export function cancelStudioHomeChat(threadId = activeThreadId): void {
    const runtime = chatRuntimes.get(threadId);
    if (!runtime?.sending) return;
    runtime.abort?.abort();
}

function toAttachment(file: ChatPanelAttachmentFile): StudioHomeChatAttachment {
    return {
        name: file.displayName || file.name || '附件',
        _assetId: file._assetId,
        _documentAssetId: file._documentAssetId,
        type: file.type,
        size: file.size,
        content: file.content,
        preview: file.preview || file.url || persistablePreview(file.preview),
        url: file.url,
        _ossRemoteUrl: file._ossRemoteUrl,
        isImage: Boolean(file.isImage || file.type?.startsWith('image/')),
        isVideo: Boolean(file.isVideo || file.type?.startsWith('video/')),
    };
}

function toCodexChatFile(file: StudioHomeChatAttachment): ChatFile {
    return {
        name: file.name,
        content: file.content,
        type: file.isImage ? 'image/png' : file.isVideo ? 'video/mp4' : 'text/plain',
        isImage: file.isImage,
        isVideo: file.isVideo,
        preview: file.preview,
        url: file.url || file._ossRemoteUrl,
        _assetId: file._assetId,
        _ossRemoteUrl: file._ossRemoteUrl,
    };
}

function toHistoryChatMessage(message: StudioHomeChatMessage): ChatMessage {
    return {
        id: message.id,
        role: message.role,
        content: message.content,
        timestamp: message.timestamp,
        files: message.files?.map((file) => ({
            name: file.name,
            type: file.isImage ? 'image/png' : file.isVideo ? 'video/mp4' : 'text/plain',
            isImage: file.isImage,
            isVideo: file.isVideo,
            url: file.url || file._ossRemoteUrl || file.preview,
            preview: file.preview,
            _assetId: file._assetId,
            _ossRemoteUrl: file._ossRemoteUrl,
            content: file.content,
        })),
    };
}

function toCodexChatMessages(messages: StudioHomeChatMessage[]): ChatMessage[] {
    return messages.filter(message => !isFailedStudioHomeChatMessage(message)).map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        timestamp: message.timestamp,
        files: message.files?.map(toCodexChatFile),
    }));
}

function resolveStudioHomeModelId(preferred: string): string {
    const id = String(preferred || '').trim();
    if (geminiWebMode(id) || antigravityVariant(id) || (isCodexChatModel(id) && listStudioHomeChatModels().some((item) => item.id === id))) return id;
    return resolveEnhanceChatModelId(id);
}

export async function regenerateStudioHomeChat(assistantId: string): Promise<void> {
    const snapshot = state.messages;
    const answer = snapshot[snapshot.length - 1];
    const user = snapshot[snapshot.length - 2];
    if (state.sending || answer?.id !== assistantId || answer.role !== 'assistant' || user?.role !== 'user') return;
    try {
        const files = await Promise.all((user.files || []).map(async (attachment) => {
            const media = attachment.isImage || attachment.isVideo;
            const mediaUrl = attachment._ossRemoteUrl || attachment.url || attachment.preview;
            if (media && !mediaUrl) throw new Error(attachment.isVideo ? '原视频已不可用，请重新添加后再发送' : '原图片已不可用，请重新添加图片后发送');
            const blob = media
                ? await fetchMediaUrlAsBlobForChat(mediaUrl!)
                : new Blob([attachment.content || ''], { type: 'text/plain' });
            const { name, type, size: _size, ...metadata } = attachment;
            return Object.assign(new File([blob], name, { type: type || blob.type }), metadata);
        }));
        if (state.messages !== snapshot || state.sending) return;
        await sendStudioHomeChat(user.content, files, assistantId);
    } catch (error) {
        toastError(error instanceof Error ? error.message : '无法重新回答，请重试');
    }
}

export async function sendStudioHomeChat(text: string, files: ChatPanelAttachmentFile[] = [], retryAssistantId?: string): Promise<void> {
    const trimmed = text.trim();
    const threadId = state.threadId;
    if (getStudioHomeThreads().some(thread => thread.id === threadId && thread.archived)) {
        toastError('这条对话已归档，请先恢复后再发送。');
        return;
    }
    const runtime = chatRuntime(threadId);
    if ((!trimmed && files.length === 0) || runtime.sending) return;

    const modelId = resolveStudioHomeModelId(state.modelId);
    const models = listStudioHomeChatModels(modelId);
    const config = GEMINI_WEB_MODELS.find(item => item.id === modelId) ?? models.find((item) => item.id === modelId);

    const previousUser = retryAssistantId ? runtime.messages[runtime.messages.length - 2] : undefined;
    if (retryAssistantId && (runtime.messages[runtime.messages.length - 1]?.id !== retryAssistantId || previousUser?.role !== 'user')) return;
    const userId = previousUser?.id || generateId();
    const assistantId = generateId();
    const userMessage: StudioHomeChatMessage = {
        id: userId,
        role: 'user',
        content: trimmed,
        files: files.length ? files.map(toAttachment) : undefined,
        timestamp: Date.now(),
    };
    const assistantMessage: StudioHomeChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        failed: false,
        requestStatus: files.length ? '正在准备附件…' : '等待模型响应…',
        timestamp: Date.now(),
    };

    runtime.abort?.abort();
    const controller = new AbortController();
    runtime.abort = controller;
    const signal = controller.signal;
    if (modelId) setState({ modelId });
    commitChatThread(threadId, {
        sending: true,
        messages: retryAssistantId
            ? [...runtime.messages.slice(0, -1), assistantMessage]
            : [...runtime.messages, userMessage, assistantMessage],
    });
    persist(threadId);

    const failBeforeRequest = (message: string) => {
        commitChatThread(threadId, {
            sending: false,
            messages: runtime.messages.map((item) => (
                item.id === assistantId ? { ...item, content: `发送失败：${message}`, failed: true, requestStatus: undefined } : item
            )),
        });
        runtime.abort = null;
        persist(threadId);
        toastError(message);
    };

    if (!config) {
        failBeforeRequest('请先在设置里配置 Chat 模型');
        return;
    }

    const notifyCompletion = createTaskCompletionNotifier('chat', {
        id: assistantId, label: '对话', modelName: config.modelName || modelId,
        startTime: assistantMessage.timestamp, signal,
    });
    const stillThisSend = () => runtime.abort === controller;
    const patchStatus = (requestStatus: string) => {
        if (!stillThisSend()) return;
        commitChatThread(threadId, {
            messages: runtime.messages.map(message => message.id === assistantId ? { ...message, requestStatus } : message),
        });
    };
    const patchAssistant = (content: string, failed = false, streaming = false) => {
        if (!stillThisSend()) return;
        commitChatThread(threadId, {
            messages: runtime.messages.map((message) => (
                message.id === assistantId ? { ...message, content, failed } : message
            )),
        }, streaming);
    };
    const streamAssistant = (content: string) => patchAssistant(content, false, true);

    try {
        // Keep homepage history out of the canvas personal-memory store.
        const systemContent = buildStudioHomeChatSystemContent(trimmed);
        for (const file of files) assertHarnessMediaInput(config?.chatCapabilities, { images: file.isImage || file.type?.startsWith('image/'), videos: file.isVideo || file.type?.startsWith('video/') });
        const webMode = geminiWebMode(modelId);
        if (webMode) {
            const content = await sendHomeGeminiWeb({
                mode: webMode, effort: state.effort, messages: runtime.messages.slice(0, -2), historyCount: state.historyCount,
                text: trimmed, files, signal, onStatus: patchStatus, onText: streamAssistant,
            });
            if (!stillThisSend()) return;
            signal.throwIfAborted();
            patchAssistant(content.trim() || '模型没有返回内容');
            persist(threadId);
            if (content.trim()) notifyCompletion();
            return;
        }
        if (isCodexChatModel(modelId)) {
            patchStatus('等待模型响应…');
            const result = await runCodexConversation({
                messages: toCodexChatMessages(runtime.messages),
                modelId,
                effort: state.effort,
                instructions: systemContent,
                webSearch: false,
                placeholder: {
                    id: assistantId,
                    role: 'assistant',
                    content: '',
                    timestamp: assistantMessage.timestamp,
                },
                signal,
                onUpdate: (message) => streamAssistant(message.content),
                onFiles: () => undefined,
            });
            if (!stillThisSend()) return;
            patchAssistant(result.content.trim() || '模型没有返回内容');
            persist(threadId);
            if (result.content.trim()) notifyCompletion();
            return;
        }

        const antigravity = !!antigravityVariant(modelId);
        const baseUrl = antigravity ? '' : (
            apiConfigManager.getResolvedModelBaseUrl(config.id) ||
            config.url ||
            apiConfigManager.getGlobalBaseUrl()
        ).replace(/\/+$/, '');
        const apiKey = antigravity ? '' : resolveStudioHomeApiKey(config);
        if (!antigravity && !apiKey && !allowsLocalNoAuth(config, baseUrl)) throw new Error('请先在模型接口配置里填写 API Key');

        const officialDeepSeekChat = isDeepSeekOfficialChatModel(config.id) || isDeepSeekOfficialUrl(baseUrl);
        const officialMimoChat = isMimoOfficialChatModel(config.id) || isMimoOfficialUrl(baseUrl);
        const officialPrefixChat = officialDeepSeekChat || officialMimoChat;
        const media = await resolveStudioComposerMedia(files, {
            apiKey,
            baseUrl,
            mimoVideo: officialMimoChat,
            codex: false, antigravity,
            capabilities: config.chatCapabilities,
        });
        if (media.files.some((file, index) => file !== files[index])) {
            commitChatThread(threadId, {
                messages: runtime.messages.map((message) => (
                    message.id === userId ? { ...message, files: media.files.map(toAttachment) } : message
                )),
            });
        }
        const prior = await buildPriorHistoryApiMessages({
            messages: runtime.messages
                .filter((message) => message.id !== userId && message.id !== assistantId && !isFailedStudioHomeChatMessage(message))
                .map(toHistoryChatMessage),
            historyLimit: officialPrefixChat ? Number.MAX_SAFE_INTEGER : state.historyCount,
            composeUserText: (content) => content,
            includeVideo: true,
            videoPart: antigravity || officialMimoChat ? 'video_url' : 'image_url',
            resolveImageUrl: async (file) => {
                const media = await resolveStudioComposerMedia([{
                    name: file.name || '图片',
                    type: file.type || (file.isVideo ? 'video/mp4' : 'image/jpeg'),
                    content: file.content,
                    url: file.url,
                    preview: file.preview,
                    _assetId: file._assetId,
                    _ossRemoteUrl: file._ossRemoteUrl,
                    isImage: file.isImage,
                    isVideo: file.isVideo,
                }], { apiKey, baseUrl, mimoVideo: officialMimoChat, codex: false, antigravity, capabilities: config.chatCapabilities });
                const part = media.parts[0];
                const url = part?.type === 'video_url' ? part.video_url.url : part?.type === 'image_url' ? part.image_url.url : '';
                if (!url || (!antigravity && (isTauriAssetProtocolUrl(url) || url.startsWith('asset:')))) return null;
                return url;
            },
            ...(officialPrefixChat && !isCanvasLocalCacheMode() ? { mediaBudget: 64 } : {}),
        });
        const homeMessages = buildStudioHomeApiMessages({
            history: [],
            prior: prior as AgentChatMessage[],
            text: trimmed,
            extraText: studioComposerAttachmentText(files),
            mediaParts: media.parts,
            systemContent: officialMimoChat
                ? buildStudioHomeChatSystemContent(trimmed, buildMimoOfficialSystemPrompt())
                : systemContent,
        });
        patchStatus('等待接口响应…');
        if (antigravity) {
            const { message } = await completeAntigravityHarnessTurn({ modelName: modelId, messages: homeMessages, tools: [], signal,
                onStreamDelta: delta => streamAssistant(delta.content) });
            if (!stillThisSend()) return;
            patchAssistant(message.content);
            persist(threadId);
            if (message.content.trim()) notifyCompletion();
            return;
        }
        const geminiOfficial = !config.nativeChat && isGeminiChatModel(config.id, config.modelName) && state.geminiFormat === 'gemini-official';
        const response = await postAgentChatRequest({
            format: geminiOfficial ? 'gemini-official' : 'openai',
            apiProtocol: config.chatProtocol,
            baseUrl,
            apiKey,
            modelId: config.id,
            modelName: config.modelName || config.id,
            messages: homeMessages,
            stream: true,
            temperature: 0.7,
            maxTokens: 16000,
            reasoningEffort: state.effort,
            webSearchEnabled: (isOpenRouterModel(config.id) || isGoogleChatOfficialModel(config.id) || supportsDeepSeekOfficialWebSearch(config.id, baseUrl, config.modelName)) && state.webSearchEnabled,
            signal,
        });
        if (!response.ok) {
            const body = await response.text().catch(() => '');
            throw new Error(body?.slice(0, 180) || `发送失败 HTTP ${response.status}`);
        }
        patchStatus('已连接，等待模型输出…');
        const raw = await readAgentChatStream({
            response,
            format: geminiOfficial ? 'gemini-official' : config.chatProtocol === 'responses' && !config.nativeChat ? 'openai-responses' : 'openai',
            onDelta: streamAssistant,
            onReasoning: () => patchStatus('模型正在思考…'),
            logPrefix: '[StudioHomeChat]',
            onOpenRouterInfo: isOpenRouterModel(config.id) ? openRouterReply => {
                if (stillThisSend()) commitChatThread(threadId, { messages: runtime.messages.map(message => message.id === assistantId ? { ...message, openRouterReply } : message) });
            } : undefined,
        });
        if (!stillThisSend()) return;
        patchAssistant(raw.trim() || '模型没有返回内容');
        persist(threadId);
        if (raw.trim()) notifyCompletion();
    } catch (error) {
        if (!stillThisSend()) return;
        if (signal.aborted) {
            if (!runtime.messages.find((message) => message.id === assistantId)?.content.trim()) {
                patchAssistant('已停止');
            }
        } else {
            const message = error instanceof Error ? error.message : '发送失败';
            const partial = runtime.messages.find(item => item.id === assistantId)?.content.trim();
            patchAssistant([partial, `发送失败：${message}`].filter(Boolean).join('\n\n'), true);
            toastError(message);
        }
        persist(threadId);
    } finally {
        if (runtime.abort === controller) {
            runtime.abort = null;
            commitChatThread(threadId, { sending: false });
        }
    }
}

const SERVER_SNAPSHOT: HomeChatState = {
    threadId: STUDIO_HOME_CHAT_THREAD_ID,
    messages: [],
    modelId: '',
    effort: DEFAULT_REASONING_EFFORT,
    geminiFormat: 'openai',
    platformGroup: PLATFORM_GROUP_AUTO,
    historyCount: STUDIO_HOME_CHAT_HISTORY_DEFAULT,
    webSearchEnabled: false,
    sending: false,
};

export function useStudioHomeChat(): HomeChatState {
    return useSyncExternalStore(subscribeStudioHomeChat, () => state, () => SERVER_SNAPSHOT);
}

export function useStudioHomeChatThreadId(): string {
    return useSyncExternalStore(subscribeStudioHomeChat, () => state.threadId, () => SERVER_SNAPSHOT.threadId);
}
