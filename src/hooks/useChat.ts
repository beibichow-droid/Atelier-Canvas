import { createTaskCompletionNotifier } from '../utils/taskCompletionNotification';
import { registerCacheDirectorySaver } from '../utils/cacheDirectorySwitch';
import { isTeachingVisible, markTeachingRecords, teachingTag } from '../utils/teachingMode';
import { allowsLocalNoAuth, localChatOutputLimit } from '../utils/localApiAuth';
import { getStudioActiveCanvasId, useStudioShell } from '../app/studioShell/studioShellStore';
import type { GenerationDocumentSession } from '../app/generation/generationDocumentSession';
import { recordCreatorResponseUsage } from '../utils/creatorStatsStore';
import { readAgentToolUsage } from '../utils/chatCompletionStream';
import { mergeOpenRouterReplyInfo, type OpenRouterReplyInfo } from '../utils/openRouterResponse';
import { appendRequestHeaders } from '../config/providerHeaders';
import { fetchNativeChatOrCompatible } from '../features/apiAccess/nativeChatTransport';
import { desktopPetImageGenInstructions, desktopPetInstructions, isDesktopPetChatOpen, isDesktopPetImageGenRequest, setDesktopPetThinking, subscribeDesktopPetChatVisibility } from '../features/desktopPet/desktopPetChatStore';
import { getDesktopPetSettings } from '../features/desktopPet/desktopPetStore';
/**
 * useChat - 聊天功能 Hook
 * 从 App.tsx 抽取的聊天相关逻辑
 */

import { useState, useCallback, useEffect, useMemo, useRef, type Dispatch, type SetStateAction, type MutableRefObject } from 'react';
import type { ChatSession, ChatMessage, ChatFile, ChatSessionMode, ChatMessageQuote, ChatAgentMindTraceItem, ChatAgentToolStep, ChatAgentStatus, ChatLocalSkillFileEdit } from '../types';
import { debounce, generateId } from '../utils/helpers';
import { apiConfigManager } from '../config';
import { isOpenRouterModel } from '../config/openRouterModels';
import { isSoonStudioOpenRouterSend, openRouterSoonChatHeaders, resolveOpenRouterSoonChatCompletionsUrl } from '../utils/openRouterSoon';
import type { ApiConfig as ModelApiConfig } from '../config/api.types';
import { normalizeCustomModelBaseUrl, resolveCustomChatProtocol } from '../config/customModelTemplates';
import {
    buildChatConversationPromptLayers,
    buildChatConversationSystemPrompt,
    buildSkillConversationPromptLayers,
    buildSkillConversationSystemPrompt,
} from '../utils/chatConversationPrompt';
import { localCacheManager } from './useCacheDirectory';
import { buildChatAgentMemoryFiles } from '../utils/chatAgentMemoryFiles';
import {
    CHAT_API_IMAGE_COMPRESS_DEFAULTS,
    clearChatApiImageUrlCache,
    resolveAgentImageUrlForApi,
    resolveChatReferenceVideoUrlForApi,
} from '../utils/agentAliyunOssMedia';
import { isGlobalOssUploadEnabled } from '../utils/mediaHostingOss';
import { isCanvasLocalCacheMode } from '../utils/canvasStorageMode';
import { isOssBareOriginalImageUrl, isOssPublicHttpUrl } from '../utils/globalOssMaterial';
import {
    buildResponsesBody,
    buildResponsesWebSearchBody,
    collapseExactDuplicatedText,
    convertChatMessagesToResponsesInput,
    extractResponsesStreamTextDelta,
    extractResponsesText,
    isResponsesWebSearchUnsupportedError,
    loadChatApiProtocol,
    mergeResponsesStreamText,
    normalizeChatApiProtocol,
    saveChatApiProtocol,
    shouldRetryWithLegacyWebSearchTool,
    supportsWebSearchForModel,
    type ChatApiProtocol,
} from '../utils/webSearchChat';
import {
    applyReasoningEffortToChatCompletionsBody,
    loadChatReasoningEffort,
    resolveMergedChatModelSelection,
    resolveReasoningEffortForModel,
    saveChatReasoningEffort,
    usesMimoOfficialThinking,
    type ReasoningEffort,
} from '../utils/reasoningEffort';
import { postAgentChatRequest, readAgentChatStream } from '../utils/agentChatStream';
import {
    isGeminiChatModel,
    loadChatGeminiApiFormat,
    saveChatGeminiApiFormat,
    type AgentChatMessage,
    type GeminiChatApiFormat,
} from '../utils/geminiChatApi';
import { fetchWithTauriProxy } from '../utils/tauriProxy';
import {
    isDeepSeekOfficialChatModel,
    isDeepSeekOfficialUrl,
    parseDeepSeekOfficialUsage,
    resolveOpenAiCompatChatCompletionsUrl,
    resolveOpenAiCompatResponsesUrl,
} from '../utils/deepseekOfficial';
import {
    buildMimoOfficialSystemPrompt,
    loadMimoOfficialVideoSendMode,
    mimoOfficialAuthHeaders,
    mimoOfficialVideoShouldInline,
    parseMimoOfficialUsage,
    toMimoOfficialMediaPart,
    toMimoOfficialMessages,
} from '../utils/mimoOfficial';
import { isCodexChatModel, CODEX_CHAT_MODELS, withCodexChatModels } from '../utils/codexChat';
import {
    modelIdFromChatMessages,
    resolveComposerChatModel,
} from '../utils/chatSessionModel';
import { antigravityVariant } from '../config/antigravityModels';
import { completeAntigravityHarnessTurn } from '../services/antigravityChat';
import { runCodexConversation, videoInputs } from '../services/codexChat.service';
import { PLATFORM_GROUP_AUTO, PLATFORM_GROUP_MODEL_KEY } from '../utils/platformGroupTokens';
import { getLastUsedModel, getModelSettings, saveLastUsedModel } from '../utils/modelSettingsMemory';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { formatCustomProviderAuthError } from './useGeneration/generationRequestSupport';
import { isJevChatModel, newApiGroupHeaders, pickNewApiModelGroup, readSupportedModelGroupsFromError, resolveProviderChatGroup, withNewApiModelGroup } from '../features/apiAccess/providerModelGroup';
import { ensureBuiltinArkProxy, isSeedanceArkBuiltinProxyUrl, resolveModelRequestBaseUrl } from '../utils/seedanceArkUrl';
import {
    runCanvasChatAgentLoop,
    slimHistoryMessagesForAgentApi,
    type AgentUserChoiceRequest,
    type CanvasChatAgentBridge,
    type CanvasChatAgentUserPart,
} from '../services/canvasChatAgent.service';
import {
    runLocalSkillAgentLoop,
} from '../services/localSkillAgent.service';
import { runSkillCreatorAgentLoop } from '../services/skillCreatorAgent.service';
import {
    SKILL_CREATE_PROMPT,
    buildSkillCreatorTranscript,
    isSkillCreatePrompt,
    isSkillCreatorAnswerText,
    parseSkillMarkdownFallback,
    type ChatSkillArtifact,
} from '../utils/skillCreator';
import { SKILL_PACKAGE_FOLDER_PROMPT } from '../config/skillCreatorPrompt';
import { toastError } from '../utils/toastStore';
import {
    applyLocalSkillRootsToSessions,
    loadKnownLocalSkillWorkspaces,
    loadLastLocalSkillRoot,
    rememberLocalSkillWorkspace,
    forgetLocalSkillWorkspace,
    resolveLocalSkillRootPath,
    sameLocalSkillRoot,
    saveLocalSkillRootForSession,
} from '../utils/localSkillRoots';
import { schedulePersistLocalSkillWorkspaceSessions } from '../utils/localSkillWorkspaceRecord';
import { extractLocalAbsolutePaths } from '../utils/localSkillContext';
import {
    pickLocalSkillDirectory,
    revealLocalSkillPath,
    readLocalSkillText,
    undoLocalSkillWrite,
    ensureLocalSkillAssetProtocolScope,
    ensureLocalSkillWorkspaceDirectory,
} from '../utils/localSkillWorkspace';
import {
    loadLocalSkillPermission,
    saveLocalSkillPermission,
    type LocalSkillPermissionMode,
} from '../utils/localSkillPermission';
import { agentWorkspaceSourceId } from '../utils/agentRuntimePermission';
import { resetCanvasAgentAutoLayout } from '../utils/canvasAgentAutoLayout';
import { getSavedSkills } from '../config/savedSkills';
import {
    LOCAL_FILE_SKILL_CATALOG_LIMIT,
    ensureLocalFileSkillIndex,
    getLocalFileSkillIndex,
    hydrateSkillLibraryItem,
    isLocalFileSkillId,
    resolveSkillLibraryItem,
} from '../config/localFileSkills';
import {
    loadChatAgentGenPrefs,
    saveChatAgentGenPrefs,
    type ChatAgentGenPrefs,
} from '../utils/chatAgentGenPrefs';
import { isChatAgentContinuationText } from '../utils/chatAgentQuickReplies';
import { detectChatAgentCreativeIntent } from '../utils/chatAgentCreativeIntent';
import { resolveChatAgentReferencePlan, stripChatAgentReasoningMarkup } from '../utils/chatAgentReferenceSemantics';
import { attachAgentTaskSnapshot } from '../utils/chatAgentTaskSnapshot';
import {
    applyReferencePlanRolesToAssets,
    collectChatAgentReferenceAssetsForUi,
} from '../utils/chatAgentReferenceAssets';
import { buildChatAgentContextLog } from '../utils/chatAgentContextLog';
import { compileResolvedAskMemory, insertAskMemoryUserMessage } from '../utils/chatAgentAskEngine';
import {
    beginProductionRun,
    finalizeProductionRun,
    markProductionRunUndone,
    normalizeProductionRun,
    reconcileProductionRunPermission,
    recordProductionToolStep,
    requestProductionApproval,
    resolveProductionApproval,
    syncProductionRunFromCreativeProject,
    updateProductionRunStatus,
} from '../utils/productionRun';
import {
    messageNeedsAgentQuickReply,
    messageHasPendingAgentConfirmation,
} from '../utils/chatAgentQuickReplies';
import type { ChatAgentImageAssetHint } from '../utils/codexImageBridge';
import { composeChatApiMessageContent } from '../utils/chatMessageQuote';
import { composeShotBreakdownIntoChatMessage, isShotBreakdownChatChip } from '../utils/shotBreakdownChat';
import {
    acquireChatMediaIo,
    buildPriorHistoryApiMessages,
    cacheChatMediaBlobPreviewLocally,
    cacheChatMediaFileLocally,
    collectChatImageAssetsForAgent,
    isChatEditImageIntent,
    isInlineChatDataUrl,
    latestChatImageFileFromHistory,
    pickTrustedChatPublicUrl,
    resolveChatFileMediaSource,
    restoreCanvasChatImageForRetry,
    revokeChatComposerEphemeralPreviews,
    scrubChatApiMessageInlineImages,
    snapshotChatApiMessagesForSend,
    toChatFileStoredWithResolvedUrl,
} from '../utils/chatLocalMedia';
import {
    applyAutoChatSessionTitle,
    applyAutoChatSessionTitles,
    collectChatSessionLastTimestamps,
    emptyChatSessionTitle,
    excludeDeletedChatSessions,
    lastChatSessionMessageTimestamp,
    mergeChatSessionsForPersist,
    mergeHydratedSessionsIntoDisk,
    packChatSessionsForOpenMemory,
    seedChatSessionLastTimestampsFromIndex,
} from '../utils/chatSessionMemory';
import {
    chatSqliteListSessions,
    chatSqliteLoadAllSessions,
    chatSqliteLoadSessionsForOpenMemory,
    chatSqlitePersistSessions,
    ensureChatSqliteMigrated,
} from '../utils/chatSqlite';
import {
    CHAT_SIDEBAR_DEFAULT_WIDTH,
    CHAT_SIDEBAR_MIN_WIDTH,
    getIsChatOpen,
    setChatSidebarWidthPx,
    setIsChatOpen,
    subscribeIsChatOpen,
} from '../utils/chatPanelOpenStore';
import { markPanelHydrateGrace } from '../utils/panelHydrateGrace';
import { yieldToMain } from '../utils/yieldToMain';
import { setLiveStreamMessage, getLiveStreamMessage, findLiveStreamByMessageId } from '../utils/chatStreamingStore';
import { publishProductionRun } from '../stores/productionRunStore';
import { pauseProductionQueue, resumeProductionQueue } from '../stores/productionJobQueueStore';
import {
    loadProductionRunCheckpoint,
    saveProductionRunCheckpoint,
} from '../utils/productionRunCheckpoint';
import { activateChatComposerScope, setChatComposerInput, getChatComposerFiles, setChatComposerFiles, getChatComposerQuote, setChatComposerQuote } from '../utils/chatComposerStore';
import { tUi } from '../i18n/uiLanguage';


export type ChatPanelMode = ChatSessionMode;
export { CHAT_SIDEBAR_DEFAULT_WIDTH, CHAT_SIDEBAR_MIN_WIDTH };

function mergeResolvedAgentChoice(
    next: ChatMessage['agentPendingChoice'],
    stored: ChatMessage['agentPendingChoice'],
    nextStatus?: ChatMessage['agentStatus'],
): ChatMessage['agentPendingChoice'] {
    if (nextStatus === 'done') return next;
    if (!next) {
        if (stored && !stored.resolvedChoiceId) return stored;
        return next;
    }
    if (next.resolvedChoiceId) return next;
    if (stored?.resolvedChoiceId) {
        return {
            ...next,
            resolvedChoiceId: stored.resolvedChoiceId,
            resolvedLabel: stored.resolvedLabel,
        };
    }
    return next;
}

interface ApiConfig extends Pick<ModelApiConfig, 'isCustom' | 'templateId' | 'customProtocol' | 'chatProtocol' | 'nativeChat' | 'chatCapabilities' | 'channelGroups' | 'apiProviderId' | 'enabled' | 'requestHeaders'> {
    id: string;
    type: ModelApiConfig['type'];
    provider?: string;
    modelName?: string;
    key?: string;
    url?: string;
    savedApiKeyId?: string;
}

interface UseChatParams {
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    /** Chat Agent 模式：读取画布状态并执行 handleCanvasAgentAction */
    canvasChatAgentBridgeRef?: MutableRefObject<CanvasChatAgentBridge | null>;
    /** Chat Agent 本轮用户图片附件（本地 assetId），供画布 input-image 优先读取 */
    chatAgentImageAssetsRef?: MutableRefObject<ChatAgentImageAssetHint[]>;
    /** 多图按序分配给 input-image 节点的游标 */
    chatAgentImageAssetCursorRef?: MutableRefObject<number>;
    /** Agent 本轮节点自动排版状态 */
    chatAgentLayoutRef?: MutableRefObject<import('../utils/canvasAgentAutoLayout').CanvasAgentAutoLayoutState>;
    /** Agent 重新设计轮：禁止自动复用旧 gen-image */
    chatAgentForceNewGenImageRef?: MutableRefObject<boolean>;
    /** 本轮 Agent 新建的 gen 节点，允许 update_node 写 prompt */
    chatAgentSessionCreatedGenNodeIdsRef?: MutableRefObject<Set<string>>;
    canvasDocument?: GenerationDocumentSession;
}

const DEFAULT_CHAT_MODEL_ID = 'gemini-3.1-pro';
const LEGACY_CHAT_MODEL_ID_MAP: Record<string, string> = {
    'gemini-3-pro': DEFAULT_CHAT_MODEL_ID,
    'gpt-5.4-pro': 'gpt-5.4',
    'gpt-5-4-pro': 'gpt-5.4',
    'gpt-5.5-pro': 'gpt-5.5',
    'claude-opus-4-8-thinking': 'claude-opus-4-8',
    'claude-opus-5-5-thinking': 'claude-opus-5-5',
    'claude-sonnet-5-5-thinking': 'claude-sonnet-5-5',
    'claude-sonnet-5-6-thinking': 'claude-sonnet-5-6',
    'claude-haiku-5-5-thinking': 'claude-haiku-5-5',
    'deepseek-v4-exp-official': 'deepseek-v4-flash-official',
    'deepseek-v4-flash': 'deepseek-v4-pro',
    'deepseek-v4-exp': 'deepseek-v4-pro',
    'claude-opus-4-5': 'claude-opus-5-5',
    'kimi-k2.5': 'kimi-k3',
    'grok-4': 'grok-4.7',
    'grok-4-fast-non-reasoning': 'grok-4.7',
    'minimax-m2.5-highspeed': DEFAULT_CHAT_MODEL_ID,
    'minimax-m2.7': DEFAULT_CHAT_MODEL_ID,
    'openrouter:openai/gpt-5.4-nano': 'openrouter:openai/gpt-6-luna',
    'openrouter:anthropic/claude-opus-4.5': 'openrouter:anthropic/claude-opus-5.5',
    'openrouter:anthropic/claude-sonnet-4.5': 'openrouter:anthropic/claude-sonnet-5.5',
    'openrouter:anthropic/claude-opus-4.1': 'openrouter:anthropic/claude-opus-5.5',
    'openrouter:deepseek/deepseek-v4-flash': 'openrouter:deepseek/deepseek-v4.1-flash',
    'openrouter:deepseek/deepseek-v4-flash-0731': 'openrouter:deepseek/deepseek-v4.1-flash',
    'openrouter:xiaomi/mimo-v2.5-pro': 'openrouter:xiaomi/mimo-v2.6-pro',
    'openrouter:xiaomi/mimo-v2.5': 'openrouter:xiaomi/mimo-v2.6-flash',
    'openrouter:moonshotai/kimi-k2.5': 'openrouter:moonshotai/kimi-k3',
    'openrouter:moonshotai/kimi-k2.6': 'openrouter:moonshotai/kimi-k3',
    'openrouter:minimax/minimax-m2.5': 'openrouter:minimax/minimax-m3',
    'openrouter:minimax/minimax-m2.7': 'openrouter:minimax/minimax-m3',
    'openrouter:minimax/minimax-m2-her': 'openrouter:minimax/minimax-m3',
    'openrouter:mistralai/devstral-2512': 'openrouter:mistralai/mistral-medium-3-5',
    'openrouter:amazon/nova-premier-v1': 'openrouter:amazon/nova-2-lite-v1',
    'openrouter:thinkingmachines/inkling-small:free': 'openrouter:thinkingmachines/inkling-small',
    'openrouter:thinkingmachines/inkling:free': 'openrouter:thinkingmachines/inkling',
    'openrouter:nvidia/nemotron-3-super-120b-a12b:free': 'openrouter:nvidia/nemotron-3-super-120b-a12b',
    'openrouter:stepfun/step-3.5-flash': 'openrouter:stepfun/step-3.7-flash',
    'openrouter:upstage/solar-pro-3': 'openrouter:upstage/solar-pro4',
    'rh:llm:google/gemini-2.5-pro': 'rh:llm:google/gemini-3.8-flash',
    'rh:llm:google/gemini-2.5-flash': 'rh:llm:google/gemini-3.5-flash-lite',
    'rh:llm:anthropic/claude-sonnet-4.5': 'rh:llm:anthropic/claude-sonnet-5.5',
    'rh:llm:anthropic/claude-opus-4.5': 'rh:llm:anthropic/claude-opus-5.5',
    'rh:llm:deepseek/deepseek-v4-flash': 'rh:llm:deepseek/deepseek-v4.1-flash',
    'rh:llm:deepseek/deepseek-v4-flash-vision-exp': 'rh:llm:deepseek/deepseek-v4.1-flash',
    'rh:llm:openai/gpt-5.3-codex': 'rh:llm:openai/gpt-6.1-sol',
    'rh:llm:openai/gpt-5.4-nano': 'rh:llm:openai/gpt-6-luna',
    'runware:minimax-m2-7': 'runware:minimax-m3',
    'runware:openai-gpt-5-4-nano': 'runware:openai-gpt-5-4-mini',
};

const normalizeChatModelId = (modelId: string) =>
    resolveMergedChatModelSelection(LEGACY_CHAT_MODEL_ID_MAP[modelId] || modelId).id;

function readRememberedChatModelId(lsKey: string, lastUsedType: string): string {
    try {
        const saved = localStorage.getItem(lsKey);
        if (saved?.trim()) return normalizeChatModelId(saved.trim());
    } catch {
        /* ignore */
    }
    const lastUsed = getLastUsedModel(lastUsedType);
    return lastUsed?.trim() ? normalizeChatModelId(lastUsed.trim()) : '';
}

function persistRememberedChatModelId(lsKey: string, lastUsedType: string, modelId: string): void {
    const id = String(modelId || '').trim();
    if (!id) return;
    try {
        localStorage.setItem(lsKey, id);
    } catch {
        /* ignore */
    }
    saveLastUsedModel(lastUsedType, id);
}

const IMAGE_FILE_NAME_RE = /\.(png|jpe?g|webp|gif|bmp|svg)$/i;
const VIDEO_FILE_NAME_RE = /\.(mp4|webm|mov|m4v)$/i;

function isChatSendImageFile(file: { isImage?: boolean; type?: string; name?: string; _chipKind?: string }): boolean {
    if (isShotBreakdownChatChip(file)) return false;
    return Boolean(
        file.isImage ||
            String(file.type || '').startsWith('image/') ||
            IMAGE_FILE_NAME_RE.test(String(file.name || '')),
    );
}

function isChatSendVideoFile(file: { isVideo?: boolean; type?: string; name?: string; _chipKind?: string }): boolean {
    if (isShotBreakdownChatChip(file)) return false;
    return Boolean(
        file.isVideo ||
            String(file.type || '').startsWith('video/') ||
            VIDEO_FILE_NAME_RE.test(String(file.name || '')),
    );
}
const CHAT_SEND_USER_CANCEL = 'user-cancel';
const CHAT_SESSIONS_LS_KEY = 'qiaodoumayi_chat_sessions';
const CHAT_SESSIONS_INDEX_LS_KEY = 'qiaodoumayi_chat_sessions_index';
const CHAT_MODEL_LS_KEY = 'qiaodoumayi_chat_model';
const LOCAL_SKILL_CHAT_MODEL_LS_KEY = 'qiaodoumayi_local_skill_chat_model';
const CHAT_LAST_USED_TYPE = 'chat-panel';
const LOCAL_SKILL_CHAT_LAST_USED_TYPE = 'local-skill-chat';
const LOCAL_SKILL_PLATFORM_GROUP_LS_KEY = 'qiaodoumayi_local_skill_platform_group';
const CHAT_PANEL_MODE_LS_KEY = 'qiaodoumayi_chat_panel_mode';
/** Agent 思维链在内存中保留的上限，避免长任务撑爆会话状态 */
const MAX_AGENT_MIND_TRACE_ITEMS = 120;
/** 与普通 Chat 流式一致：Agent UI 合并刷新间隔 */
const AGENT_UI_FLUSH_MS = 80;
const MAX_PERSIST_MIND_PREVIEW_CHARS = 200;
const MAX_PERSIST_AGENT_REASONING_CHARS = 2000;
/** Agent 模式历史回读下限：自然语言需求往往横跨多轮，默认 3 条不够模型做完整需求分析；
 * 按你的要求 Agent 模式至少回读 50 条（日志还额外提供了蒸馏后的会话上下文，双保险） */
const AGENT_HISTORY_LIMIT = 50;

function syncLocalSkillWorkspaceDisk(sessions: ChatSession[], rootPath?: string | null): void {
    const root = String(rootPath || '').trim();
    if (!root) return;
    const items = sessions
        .filter(
            (session) =>
                (session.mode === 'local-skill' || (session.mode !== 'skill' && session.localSkillRootPath)) &&
                sameLocalSkillRoot(session.localSkillRootPath, root),
        )
        .map((session) => ({
            id: session.id,
            title: session.title,
            updatedAt: lastChatSessionMessageTimestamp(session) || Date.now(),
        }));
    schedulePersistLocalSkillWorkspaceSessions(root, items);
}

function freezeStoppedAgentMessage(msg: ChatMessage, fallbackContent = '已停止。'): ChatMessage {
    return {
        ...msg,
        content: msg.content?.trim() ? msg.content : fallbackContent,
        agentStatus: 'done',
        agentPendingChoice: undefined,
        agentPendingStep: undefined,
        agentStatusDetail: undefined,
        agentEndedAt: msg.agentEndedAt || Date.now(),
        agentMindCollapsed: true,
        agentMindTrace: msg.agentMindTrace?.map((item) =>
            item.status === 'running'
                ? { ...item, status: 'error', ok: false, endedAt: item.endedAt || Date.now() }
                : item,
        ),
        toolSteps: msg.toolSteps?.map((step) =>
            step.status === 'running' ? { ...step, status: 'error', ok: false } : step,
        ),
    };
}

/** 落盘前剥掉 mind 全文 / 超长 reasoning，UI 内存仍可保留较完整副本 */
function slimChatSessionsForPersist(sessions: ChatSession[]): ChatSession[] {
    return stripLegacyMoveObjectChatReceipts(sessions).map((session) => ({
        ...session,
        messages: session.messages.map((message) => {
            const isLocalSkill = session.mode === 'local-skill';
            const needsSlim =
                (message.agentMindTrace && message.agentMindTrace.length > 0) ||
                (typeof message.agentReasoning === 'string' &&
                    message.agentReasoning.length > MAX_PERSIST_AGENT_REASONING_CHARS) ||
                (isLocalSkill && (message.toolSteps?.length || 0) > 40);
            if (!needsSlim && !isLocalSkill) return message;
            const toolSteps = isLocalSkill
                ? message.toolSteps?.slice(-40).map((step) => ({
                      id: step.id,
                      tool: step.tool,
                      summary: step.summary,
                      ok: step.ok,
                      status: step.status,
                      command: step.command,
                      meta: step.meta,
                  }))
                : message.toolSteps;
            return {
                ...message,
                agentReasoning:
                    typeof message.agentReasoning === 'string'
                        ? message.agentReasoning.slice(0, MAX_PERSIST_AGENT_REASONING_CHARS)
                        : message.agentReasoning,
                agentMindTrace: message.agentMindTrace?.slice(0, MAX_AGENT_MIND_TRACE_ITEMS).map((item) =>
                    item.preview && item.preview.length > MAX_PERSIST_MIND_PREVIEW_CHARS
                        ? { ...item, preview: `${item.preview.slice(0, MAX_PERSIST_MIND_PREVIEW_CHARS)}…` }
                        : item,
                ),
                toolSteps,
                localSkillEdits: message.localSkillEdits?.map((edit) => ({
                    undoId: edit.undoId,
                    transactionId: edit.transactionId,
                    atomic: edit.atomic,
                    path: edit.path,
                    relPath: edit.relPath,
                    added: edit.added,
                    removed: edit.removed,
                    created: edit.created,
                    undone: edit.undone,
                })),
            };
        }),
    }));
}

function markAgentRunFinished(message: ChatMessage): ChatMessage {
    if (message.agentEndedAt) return message;
    return { ...message, agentEndedAt: Date.now() };
}

const DEFAULT_CHAT_SESSION: ChatSession = { id: 'default', title: '新对话', messages: [], mode: 'normal' };

/** 旧版「移动对象确认」误写入 Chat 的本地回执，不再展示 / 落盘 */
const MOVE_OBJECT_CHAT_RECEIPT_PREFIX = '【移动对象】已写入图片节点参数';

function isLegacyMoveObjectChatReceipt(
    message: Pick<ChatMessage, 'role' | 'content'> | null | undefined,
): boolean {
    if (!message || message.role !== 'assistant') return false;
    const content = typeof message.content === 'string' ? message.content : '';
    return content.startsWith(MOVE_OBJECT_CHAT_RECEIPT_PREFIX);
}

function stripLegacyMoveObjectChatReceipts(sessions: ChatSession[]): ChatSession[] {
    let changed = false;
    const next = sessions.map((session) => {
        const messages = (session.messages || []).filter((m) => !isLegacyMoveObjectChatReceipt(m));
        if (messages.length !== (session.messages || []).length) {
            changed = true;
            return { ...session, messages };
        }
        return session;
    });
    return changed ? next : sessions;
}

function normalizeChatPanelMode(mode: unknown): ChatPanelMode {
    if (mode === 'skill' || mode === 'agent' || mode === 'local-skill') return mode;
    return 'normal';
}

function sessionLooksLikeLocalSkill(session?: ChatSession | null): boolean {
    if (!session) return false;
    // Skill 模式可绑定本机文件夹做技能包，仍属于 Skill 模式
    if (session.mode === 'skill') return false;
    if (session.mode === 'local-skill' || session.localSkillRootPath) return true;
    return (session.messages || []).some(
        (m) => Array.isArray(m.localSkillEdits) && m.localSkillEdits.length > 0,
    );
}

/** 技能包写完后读回最后写入的 SKILL.md，生成对话里的 Skill 卡片。 */
async function readSkillPackageArtifact(
    rootPath: string,
    edits: ChatLocalSkillFileEdit[],
): Promise<ChatSkillArtifact | undefined> {
    const edit = [...edits].reverse().find((item) => !item.undone && /(^|[\\/])SKILL\.md$/i.test(item.relPath));
    if (!edit) return undefined;
    try {
        const read = await readLocalSkillText(rootPath, edit.relPath, { full: true, fresh: true });
        const artifact = parseSkillMarkdownFallback(read.content);
        if (!artifact) return undefined;
        const packagePath = read.absPath.replace(/[\\/]SKILL\.md$/i, '');
        return { ...artifact, packagePath };
    } catch (error) {
        console.warn('[skill] read package SKILL.md:', error);
        return undefined;
    }
}

function sessionPanelMode(session: ChatSession): ChatPanelMode {
    if (sessionLooksLikeLocalSkill(session)) return 'local-skill';
    return normalizeChatPanelMode(session.mode);
}

function loadChatPanelMode(): ChatPanelMode {
    try {
        const raw = localStorage.getItem(CHAT_PANEL_MODE_LS_KEY);
        return normalizeChatPanelMode(raw);
    } catch {
        /* ignore */
    }
    return 'normal';
}

function createEmptyChatSession(mode: ChatPanelMode, projectId: string | null): ChatSession {
    const session: ChatSession = {
        ...teachingTag(),
        id: generateId(),
        title: emptyChatSessionTitle(mode),
        projectId,
        messages: [],
        mode,
    };
    return session;
}

/** 助手错误消息前缀，用于识别失败轮次并展示「重新发送」 */
export const CHAT_ERROR_MESSAGE_PREFIX = '❌ 错误:';

export function isChatErrorMessage(message: Pick<ChatMessage, 'role' | 'content'>): boolean {
    return message.role === 'assistant' && message.content.startsWith(CHAT_ERROR_MESSAGE_PREFIX);
}

const buildChatSessionIndex = (sessions: ChatSession[]): ChatSession[] =>
    (sessions.length ? sessions : [DEFAULT_CHAT_SESSION]).map((s) => ({
        ...s,
        id: s.id,
        title: s.title || '新对话',
        messages: [],
        mode: normalizeChatPanelMode(s.mode),
        localSkillRootPath: s.localSkillRootPath,
    }));

const loadChatSessionIndexFromStorage = (): ChatSession[] => {
    try {
        const raw = localStorage.getItem(CHAT_SESSIONS_INDEX_LS_KEY);
        if (!raw) return [DEFAULT_CHAT_SESSION];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [DEFAULT_CHAT_SESSION];
        return buildChatSessionIndex(parsed as ChatSession[]);
    } catch {
        return [DEFAULT_CHAT_SESSION];
    }
};

const saveChatSessionIndexToStorage = (sessions: ChatSession[]): void => {
    try {
        localStorage.setItem(CHAT_SESSIONS_INDEX_LS_KEY, JSON.stringify(buildChatSessionIndex(sessions)));
    } catch {
        /* ignore */
    }
};

export const useChat = ({ apiConfigs, globalApiKey, canvasChatAgentBridgeRef, chatAgentImageAssetsRef, chatAgentImageAssetCursorRef, chatAgentLayoutRef, chatAgentForceNewGenImageRef, chatAgentSessionCreatedGenNodeIdsRef, canvasDocument }: UseChatParams) => {
    const { activeCanvasId: canvasScopeId } = useStudioShell();
    const ownsCanvasSession = (session: ChatSession) => (session.projectId || null) === canvasScopeId && isTeachingVisible(session);
    const canvasScopeRef = useRef(canvasScopeId);
    canvasScopeRef.current = canvasScopeId;
    // Preserve all records on disk; visible/selected sessions must belong to this canvas.
    const [chatSessions, setChatSessionsState] = useState<ChatSession[]>(() => loadChatSessionIndexFromStorage());
    const [chatSessionsLoaded, setChatSessionsLoaded] = useState(false);
    const chatSessionsLoadedRef = useRef(false);
    const chatSessionsLoadingRef = useRef<Promise<ChatSession[]> | null>(null);
    const latestChatSessionsRef = useRef<ChatSession[]>(chatSessions);
    /**
     * 打开态内存：仅当前会话带 messages，其余为空壳索引。
     * 完整正文以磁盘为准，切换时 flush + 再读盘（避免全部会话常驻顶 Moderate 线）。
     */
    const fullChatSessionsRef = useRef<ChatSession[]>([]);
    const hydratedChatIdRef = useRef<string | null>(null);
    /** 删除中的会话 id：异步 flush/hydrate 读盘时不得复活 */
    const deletedChatSessionIdsRef = useRef<Set<string>>(new Set());
    const sessionLastTsRef = useRef<Map<string, number>>(new Map());

    /** 用消息 timestamp 刷新索引；缺省再用 SQLite 会话活动时间填补（避免全员「刚刚」） */
    const refreshSessionLastTimestamps = useCallback(async (sessions: ChatSession[]) => {
        sessionLastTsRef.current = collectChatSessionLastTimestamps(
            sessions,
            sessionLastTsRef.current,
        );
        try {
            const index = await chatSqliteListSessions();
            if (index?.length) {
                sessionLastTsRef.current = seedChatSessionLastTimestampsFromIndex(
                    sessionLastTsRef.current,
                    index,
                );
            }
        } catch {
            /* ignore */
        }
    }, []);

    const [currentChatId, setCurrentChatId] = useState('default');
    const currentChatIdRef = useRef(currentChatId);
    currentChatIdRef.current = currentChatId;
    const [chatWidth, setChatWidth] = useState(() => {
        try {
            const w = localStorage.getItem('qiaodoumayi_chat_width');
            if (w != null) {
                const n = parseInt(w, 10);
                if (!Number.isNaN(n) && n >= 300 && n <= 1200) {
                    return Math.max(n, CHAT_SIDEBAR_MIN_WIDTH);
                }
            }
        } catch {}
        return CHAT_SIDEBAR_DEFAULT_WIDTH;
    });
    const [chatFontSize, setChatFontSize] = useState<'small' | 'medium' | 'large'>('medium');
    const [chatModel, setChatModelState] = useState(() => {
        return readRememberedChatModelId(CHAT_MODEL_LS_KEY, CHAT_LAST_USED_TYPE) || DEFAULT_CHAT_MODEL_ID;
    });
    const [chatPlatformGroup, setChatPlatformGroupState] = useState(PLATFORM_GROUP_AUTO);
    const [localSkillChatModel, setLocalSkillChatModelState] = useState(() => {
        return (
            readRememberedChatModelId(LOCAL_SKILL_CHAT_MODEL_LS_KEY, LOCAL_SKILL_CHAT_LAST_USED_TYPE) ||
            readRememberedChatModelId(CHAT_MODEL_LS_KEY, CHAT_LAST_USED_TYPE) ||
            DEFAULT_CHAT_MODEL_ID
        );
    });
    const [localSkillPlatformGroup, setLocalSkillPlatformGroupState] = useState(() => {
        try {
            const saved = localStorage.getItem(LOCAL_SKILL_PLATFORM_GROUP_LS_KEY);
            if (saved?.trim()) return saved.trim();
        } catch {}
        return PLATFORM_GROUP_AUTO;
    });
    const [composerModelChoices, setComposerModelChoices] = useState<Record<string, string>>({});
    const composerScope = JSON.stringify([canvasScopeId, currentChatId]);
    const composerChoice = composerModelChoices[composerScope];
    const selectComposerModel = useCallback((modelId: string, localSkill: boolean) => {
        const next = normalizeChatModelId(modelId);
        const session = latestChatSessionsRef.current.find(s => s.id === currentChatId && (s.projectId || null) === canvasScopeId);
        if (session && (sessionPanelMode(session) === 'local-skill') === localSkill) {
            if (resolveComposerChatModel(next, session, next) !== next) return;
            setComposerModelChoices(previous => ({ ...previous, [composerScope]: next }));
        }
        if (localSkill) setLocalSkillChatModelState(next);
        else setChatModelState(next);
    }, [canvasScopeId, currentChatId, composerScope]);
    const setChatModel = useCallback((modelId: string) => {
        selectComposerModel(modelId, false);
    }, [selectComposerModel]);
    const setChatPlatformGroup = useCallback((group: string) => {
        setChatPlatformGroupState(group);
    }, []);
    const setLocalSkillChatModel = useCallback((modelId: string) => {
        selectComposerModel(modelId, true);
    }, [selectComposerModel]);
    const setLocalSkillPlatformGroup = useCallback((group: string) => {
        setLocalSkillPlatformGroupState(group);
    }, []);
    const [chatWebSearchEnabled, setChatWebSearchEnabled] = useState<boolean>(() => {
        try {
            return localStorage.getItem('qiaodoumayi_chat_web_search_enabled') === 'true';
        } catch {
            return false;
        }
    });
    /** Chat Completions（默认）或 Responses API；用户可切换 */
    const [chatApiProtocol, setChatApiProtocolState] = useState<ChatApiProtocol>(() => loadChatApiProtocol());
    const [chatGeminiApiFormat, setChatGeminiApiFormatState] = useState<GeminiChatApiFormat>(() => loadChatGeminiApiFormat());
    const [chatReasoningEffort, setChatReasoningEffortState] = useState<ReasoningEffort>(() => {
        try {
            const saved = localStorage.getItem(CHAT_MODEL_LS_KEY);
            const effort = resolveMergedChatModelSelection(saved?.trim() || '').effort;
            if (effort) return effort;
        } catch {}
        return loadChatReasoningEffort();
    });
    const setChatReasoningEffort = useCallback((effort: ReasoningEffort) => {
        setChatReasoningEffortState(effort);
    }, []);
    /** 勾选后：附件图片/视频先上传图床 OSS，以公网 URL 调用 Chat（与绘画节点 genUseAliyunOss 一致） */
    const [chatUseAliyunOss, setChatUseAliyunOss] = useState<boolean>(() => {
        try {
            return localStorage.getItem('qiaodoumayi_chat_use_aliyun_oss') === 'true';
        } catch {
            return false;
        }
    });
    /** OSS URL 模式下图片改发 Base64；视频仍走 OSS URL */
    const [chatOssImageBase64, setChatOssImageBase64] = useState<boolean>(() => {
        try {
            return localStorage.getItem('qiaodoumayi_chat_oss_image_base64') === 'true';
        } catch {
            return false;
        }
    });
    const sendingSessionIdsRef = useRef(new Set<string>());
    const abortBySessionRef = useRef(new Map<string, AbortController>());
    const choiceResolverBySessionRef = useRef(new Map<string, (choiceId: string) => void>());
    const [sendingSessionIds, setSendingSessionIds] = useState<string[]>([]);
    const isChatSending = sendingSessionIds.includes(currentChatId);
    const anyChatSending = sendingSessionIds.length > 0;
    useEffect(() => {
        // Canvas actions are bound to the canvas where the turn began.
        for (const controller of abortBySessionRef.current.values()) controller.abort(CHAT_SEND_USER_CANCEL);
    }, [canvasScopeId]);
    useEffect(() => {
        activateChatComposerScope(`canvas:${canvasScopeId || 'unassigned'}:${currentChatId}`);
    }, [canvasScopeId, currentChatId]);
    const wasChatSendingRef = useRef(false);
    const chatMediaMigrationRunningRef = useRef(false);
    const chatMediaMigrationAttemptedRef = useRef(false);
    const [isResizingChat, setIsResizingChat] = useState(false);
    const chatResizeCleanupRef = useRef<(() => void) | null>(null);
    const [historyMessageCount, setHistoryMessageCount] = useState(50); // 历史消息回读数量，默认50条（Agent 多轮需求分析需要更长的上下文）
    const [chatPanelMode, setChatPanelModeState] = useState<ChatPanelMode>(() => loadChatPanelMode());
    const chatPanelModeRef = useRef<ChatPanelMode>(chatPanelMode);
    chatPanelModeRef.current = chatPanelMode;
    const currentComposerSession = chatSessions.find((session) => session.id === currentChatId);
    const composerSessionIsLocalSkill = Boolean(
        currentComposerSession && sessionPanelMode(currentComposerSession) === 'local-skill',
    );
    const displayedChatModel = composerSessionIsLocalSkill
        ? chatModel
        : resolveComposerChatModel(chatModel, currentComposerSession, composerChoice);
    const displayedLocalSkillChatModel = composerSessionIsLocalSkill
        ? resolveComposerChatModel(localSkillChatModel, currentComposerSession, composerChoice)
        : localSkillChatModel;
    const selectedChatConfig = apiConfigs.find((c) => c.id === (
        chatPanelMode === 'local-skill' ? displayedLocalSkillChatModel : displayedChatModel
    ));
    const selectedChatProtocol = resolveCustomChatProtocol(selectedChatConfig, chatApiProtocol);
    const setChatApiProtocol = useCallback((protocol: ChatApiProtocol) => {
        const normalized = normalizeChatApiProtocol(protocol);
        if (selectedChatConfig?.isCustom && selectedChatConfig.type === 'Chat') {
            apiConfigManager.updateConfig(selectedChatConfig.id, { chatProtocol: normalized });
        } else {
            setChatApiProtocolState(normalized);
        }
    }, [selectedChatConfig]);
    const setChatGeminiApiFormat = useCallback((format: GeminiChatApiFormat) => {
        setChatGeminiApiFormatState(format === 'gemini-official' ? 'gemini-official' : 'openai');
    }, []);
    const [chatAgentGenPrefs, setChatAgentGenPrefsState] = useState<ChatAgentGenPrefs>(() => loadChatAgentGenPrefs());
    const [localSkillPermission, setLocalSkillPermissionState] = useState<LocalSkillPermissionMode>(() =>
        loadLocalSkillPermission(),
    );
    const localSkillPermissionRef = useRef(localSkillPermission);
    localSkillPermissionRef.current = localSkillPermission;
    const bumpSendingSessionIds = useCallback(() => {
        setSendingSessionIds(Array.from(sendingSessionIdsRef.current));
        setDesktopPetThinking(sendingSessionIdsRef.current.size > 0);
    }, []);
    useEffect(() => {
        saveChatAgentGenPrefs(chatAgentGenPrefs);
    }, [chatAgentGenPrefs]);

    useEffect(() => {
        try {
            localStorage.setItem(CHAT_PANEL_MODE_LS_KEY, chatPanelMode);
        } catch {
            /* ignore */
        }
    }, [chatPanelMode]);

    const bindSessionSkillRef = useRef<(skillId?: string) => void>(() => undefined);
    const setChatAgentGenPrefs = useCallback((next: ChatAgentGenPrefs | ((prev: ChatAgentGenPrefs) => ChatAgentGenPrefs)) => {
        setChatAgentGenPrefsState((prev) => {
            const resolved = typeof next === 'function' ? next(prev) : next;
            if (resolved.activeSkillId !== prev.activeSkillId) {
                bindSessionSkillRef.current(String(resolved.activeSkillId || '').trim() || undefined);
            }
            return resolved;
        });
    }, []);

    const agentSkillCatalog = useMemo(() => {
        if (chatPanelMode !== 'agent') return [];
        try {
            return getSavedSkills()
                .slice(0, 12)
                .map((s) => ({
                    id: s.id,
                    name: s.name,
                    summary: s.content.replace(/\s+/g, ' ').slice(0, 80),
                }));
        } catch {
            return [];
        }
    }, [chatPanelMode, chatAgentGenPrefs.activeSkillId, chatSessions]);

    const agentSkillHints = useMemo(() => {
        return agentSkillCatalog.map((s) => `${s.name}：${s.summary}`);
    }, [agentSkillCatalog]);

    const activeSessionSkillId = useMemo(() => {
        const session = chatSessions.find((item) => item.id === currentChatId);
        return String(session?.agentActiveSkillId || '').trim();
    }, [chatSessions, currentChatId]);
    const activeAgentSkill = useMemo(() => {
        if (chatPanelMode !== 'agent' || !activeSessionSkillId) return null;
        try {
            return resolveSkillLibraryItem(activeSessionSkillId);
        } catch {
            return null;
        }
    }, [activeSessionSkillId, chatPanelMode]);
    const normalizeChatSessions = useCallback((list: any[]): ChatSession[] => {
        try {
            const normalized = stripLegacyMoveObjectChatReceipts(
                (Array.isArray(list) ? list : []).map((s: any) => {
                    const messages = Array.isArray(s?.messages) ? s.messages : [];
                    const messageRun = [...messages].reverse().find((m: ChatMessage) => m?.agentProductionRun)?.agentProductionRun;
                    return {
                        ...s,
                        messages,
                        mode: normalizeChatPanelMode(s?.mode),
                        projectId: s?.projectId == null || String(s.projectId).trim() === '' ? null : String(s.projectId),
                        projectMessageStartIndex:
                            Number.isFinite(Number(s?.projectMessageStartIndex)) && Number(s.projectMessageStartIndex) >= 0
                                ? Math.floor(Number(s.projectMessageStartIndex))
                                : undefined,
                        agentProductionRun: normalizeProductionRun(s?.agentProductionRun ?? messageRun) ?? undefined,
                    };
                }) as ChatSession[],
            );
            return applyLocalSkillRootsToSessions(
                normalized.length ? normalized : [DEFAULT_CHAT_SESSION],
            );
        } catch {
            return [DEFAULT_CHAT_SESSION];
        }
    }, []);

    useEffect(() => {
        latestChatSessionsRef.current = chatSessions;
    }, [chatSessions]);

    const markChatSessionsLoaded = useCallback((loaded: boolean) => {
        chatSessionsLoadedRef.current = loaded;
        setChatSessionsLoaded(loaded);
    }, []);

    const setChatSessions: Dispatch<SetStateAction<ChatSession[]>> = useCallback((value) => {
        markChatSessionsLoaded(true);
        // 必须走 React 函数式更新，保证同 tick 多次 set 时 prev 链正确
        setChatSessionsState((prevDisplay) => {
            const activeId = currentChatIdRef.current;
            const nextDisplay = typeof value === 'function' ? value(prevDisplay) : value;
            const packed = packChatSessionsForOpenMemory(nextDisplay, activeId);
            fullChatSessionsRef.current = packed;
            sessionLastTsRef.current = collectChatSessionLastTimestamps(
                nextDisplay,
                sessionLastTsRef.current,
            );
            hydratedChatIdRef.current = activeId;
            return packed;
        });
    }, [markChatSessionsLoaded]);
    bindSessionSkillRef.current = (skillId) => {
        const chatId = currentChatIdRef.current;
        setChatSessions((sessions) => sessions.map((session) => (
            session.id === chatId
                ? { ...session, agentActiveSkillId: skillId || undefined }
                : session
        )));
    };

    useEffect(() => {
        const handleProductionRunUndoApplied = (event: Event) => {
            const detail = (event as CustomEvent<{ runId?: string; changedCount?: number }>).detail;
            const runId = String(detail?.runId || '').trim();
            if (!runId) return;
            const changedCount = Math.max(0, Number(detail?.changedCount) || 0);
            const sourceSessions = fullChatSessionsRef.current.length > 0
                ? fullChatSessionsRef.current
                : latestChatSessionsRef.current;
            const sourceRun = sourceSessions
                .flatMap((session) => [
                    session.agentProductionRun,
                    ...session.messages.map((message) => message.agentProductionRun),
                ])
                .find((run) => run?.id === runId);
            if (sourceRun) publishProductionRun(markProductionRunUndone(sourceRun, changedCount));
            setChatSessions((prev) => prev.map((session) => {
                const sessionRun = session.agentProductionRun?.id === runId
                    ? markProductionRunUndone(session.agentProductionRun, changedCount)
                    : session.agentProductionRun;
                const messages = session.messages.map((message) => {
                    if (message.agentProductionRun?.id !== runId) return message;
                    const nextRun = markProductionRunUndone(message.agentProductionRun, changedCount);
                    return { ...message, agentProductionRun: nextRun };
                });
                return { ...session, agentProductionRun: sessionRun, messages };
            }));
        };
        window.addEventListener('productionRunUndoApplied', handleProductionRunUndoApplied);
        return () => window.removeEventListener('productionRunUndoApplied', handleProductionRunUndoApplied);
    }, [setChatSessions]);

    const resolveAgentChoice = useCallback((messageId: string, choiceId: string, choiceLabel?: string) => {
        const patchAskMemory = (m: ChatMessage): ChatMessage => {
            if (m.id !== messageId || !m.agentPendingChoice) return m;
            const agentAskAnswerText = compileResolvedAskMemory({
                question: m.agentPendingChoice.question,
                questions: m.agentPendingChoice.questions,
                selectedId: choiceId,
                selectedLabel: choiceLabel,
            });
            return {
                ...m,
                agentPendingChoice: {
                    ...m.agentPendingChoice,
                    resolvedChoiceId: choiceId,
                    resolvedLabel: choiceLabel,
                },
                agentAskAnswerText: agentAskAnswerText || m.agentAskAnswerText,
                agentStatus: 'thinking' as const,
            };
        };
        setChatSessions((prev) =>
            prev.map((session) => {
                const messages = session.messages.map(patchAskMemory);
                const memory = messages.find((item) => item.id === messageId)?.agentAskAnswerText || '';
                return {
                    ...session,
                    messages: insertAskMemoryUserMessage(messages, messageId, memory, (content) => ({
                        id: generateId(),
                        role: 'user',
                        content,
                        timestamp: Date.now(),
                    })),
                };
            }),
        );
        const live = findLiveStreamByMessageId(messageId);
        if (live && live.message.agentPendingChoice) {
            setLiveStreamMessage({
                ...live,
                message: patchAskMemory(live.message),
            });
        }
        const sessionId =
            live?.sessionId ||
            latestChatSessionsRef.current.find((s) => s.messages.some((m) => m.id === messageId))?.id;
        if (sessionId) {
            const resolve = choiceResolverBySessionRef.current.get(sessionId);
            choiceResolverBySessionRef.current.delete(sessionId);
            resolve?.(choiceId);
        }
    }, [setChatSessions]);

    const patchChatMessage = useCallback((messageId: string, patch: Partial<ChatMessage>) => {
        setChatSessions((prev) =>
            prev.map((session) => ({
                ...session,
                messages: session.messages.map((m) =>
                    m.id === messageId ? { ...m, ...patch } : m,
                ),
            })),
        );
        const live = findLiveStreamByMessageId(messageId);
        if (live) {
            setLiveStreamMessage({ ...live, message: { ...live.message, ...patch } });
        }
    }, [setChatSessions]);

    /** 仅 JSON / 本地缓存文件（不含 SQLite），供迁移与降级 */
    const loadChatSessionsFromJson = useCallback(async (): Promise<ChatSession[]> => {
        if (localCacheManager.isAvailable()) {
            try {
                const cached = await localCacheManager.loadChatSessions();
                if (cached) return normalizeChatSessions(cached as any[]);
            } catch (e) {
                console.warn('[Chat] loadChatSessions from cache failed:', e);
            }
        }

        try {
            const saved = localStorage.getItem(CHAT_SESSIONS_LS_KEY);
            const parsed = saved ? JSON.parse(saved) : [];
            return normalizeChatSessions(parsed);
        } catch {
            return [DEFAULT_CHAT_SESSION];
        }
    }, [normalizeChatSessions]);

    const loadChatSessionsFromStorage = useCallback(async (
        activeId = currentChatIdRef.current,
        projectId = canvasScopeRef.current,
    ): Promise<ChatSession[]> => {
        try {
            await ensureChatSqliteMigrated(() => loadChatSessionsFromJson());
            // 只载「会话索引 + 当前 active 正文」，避免把全部会话正文反序列化进 JS 再被丢弃。
            const fromSql = await chatSqliteLoadSessionsForOpenMemory(activeId, { projectId });
            if (fromSql && fromSql.length > 0) {
                return normalizeChatSessions(fromSql);
            }
        } catch (e) {
            console.warn('[Chat] loadChatSessions from sqlite failed:', e);
        }
        return loadChatSessionsFromJson();
    }, [loadChatSessionsFromJson, normalizeChatSessions]);

    /**
     * 落盘合并用的磁盘快照：只取「会话索引 + 当前 active 正文」，避免每次 flush 全量读盘
     * （chatSqliteLoadAllSessions 会把所有会话的全部消息反序列化进 JS，再被 merge 丢弃）。
     * 合并逻辑以 memory 的 id 列表为权威、正文以 memory 为准，磁盘侧仅需 title/mode（索引里就有）。
     * 非 Tauri 或索引为空时回退到全量 JSON，行为与旧逻辑一致。
     */
    const loadChatSessionsIndexForFlush = useCallback(async (): Promise<ChatSession[]> => {
        try {
            await ensureChatSqliteMigrated(() => loadChatSessionsFromJson());
            const index = await chatSqliteListSessions();
            if (index && index.length > 0) {
                return index
                    .map((row) => {
                        const mode: ChatSessionMode = normalizeChatPanelMode(row?.mode);
                        return {
                            ...(row.metadata || {}),
                            id: String(row?.id || '').trim(),
                            title: String(row?.title || '').trim() || '新对话',
                            mode,
                            messages: [] as ChatMessage[],
                        };
                    })
                    .filter((s) => s.id);
            }
        } catch (e) {
            console.warn('[Chat] flush index load failed, fallback full JSON:', e);
        }
        return loadChatSessionsFromJson();
    }, [loadChatSessionsFromJson]);

    /** 与磁盘合并后落盘（内存仅当前会话有正文时也不会写穿其它会话） */
    const flushChatSessionsToStorage = useCallback(async (
        sessions?: ChatSession[],
        persistActiveId?: string | null,
        options?: { activeHydrated?: boolean; replaceAllMessageBodies?: boolean },
    ) => {
        const memory =
            sessions && sessions.length
                ? sessions
                : fullChatSessionsRef.current.length
                  ? fullChatSessionsRef.current
                  : latestChatSessionsRef.current;
        let disk: ChatSession[] = [DEFAULT_CHAT_SESSION];
        try {
            disk = await loadChatSessionsIndexForFlush();
        } catch {
            /* ignore */
        }
        const activeId = persistActiveId ?? currentChatIdRef.current;
        const activeHydrated =
            options?.activeHydrated ?? (activeId === hydratedChatIdRef.current);
        const merged = mergeChatSessionsForPersist(
            disk,
            memory,
            activeId,
            deletedChatSessionIdsRef.current,
            {
                // 显式传入时尊重；默认：仅当 active 与已 hydrate 一致才允许空壳落盘
                activeHydrated,
            },
        );
        const slimmed = slimChatSessionsForPersist(merged);
        // 轻量索引仍写 LS（仅标题/id，体积小）
        saveChatSessionIndexToStorage(slimmed);
        // SQLite 权威：成功则跳过 chat_sessions.json + 整表 LS 正文
        try {
            const sqlOk = await chatSqlitePersistSessions(slimmed, {
                activeId,
                activeHydrated,
                replaceAllMessageBodies: options?.replaceAllMessageBodies,
            });
            if (sqlOk) return;
        } catch (e) {
            console.warn('[Chat] flush chatSqlite failed, fallback JSON:', e);
        }
        try {
            const forLs = slimmed.map((session) => {
                if (session.mode !== 'local-skill') return session;
                return {
                    ...session,
                    messages: session.messages.map((message) => ({
                        ...message,
                        agentMindTrace: undefined,
                        toolSteps: undefined,
                        agentReasoning: undefined,
                        localSkillEdits: message.localSkillEdits,
                    })),
                };
            });
            localStorage.setItem(CHAT_SESSIONS_LS_KEY, JSON.stringify(forLs));
        } catch {
            /* quota：Local Skill 长对话不堵 LS */
        }
        if (localCacheManager.isAvailable()) {
            try {
                await localCacheManager.saveChatSessions(slimmed);
            } catch (e) {
                console.warn('[Chat] flush saveChatSessions failed:', e);
            }
            try {
                const memorySource = [...slimmed].reverse().find((session) =>
                    session.mode === 'agent' && Boolean(session.agentCreativeProject || session.agentContextLog),
                );
                if (memorySource) {
                    const files = buildChatAgentMemoryFiles({
                        project: memorySource.agentCreativeProject,
                        contextLog: memorySource.agentContextLog,
                    }).filter((file) => file.ready);
                    if (files.length > 0) {
                        await localCacheManager.saveProjectMemoryMarkdownFiles(
                            files.map((file) => ({ name: file.name, markdown: file.markdown })),
                        );
                    }
                }
            } catch (e) {
                console.warn('[Chat] flush project memory files failed:', e);
            }
        }
    }, [loadChatSessionsIndexForFlush]);

    const ensureChatSessionsLoaded = useCallback(async (): Promise<ChatSession[]> => {
        if (
            chatSessionsLoadedRef.current &&
            fullChatSessionsRef.current.length &&
            hydratedChatIdRef.current === currentChatIdRef.current
        ) {
            return fullChatSessionsRef.current;
        }
        if (chatSessionsLoadingRef.current) return chatSessionsLoadingRef.current;

        const loading = (async () => {
            markPanelHydrateGrace(15_000);
            const activeId = currentChatIdRef.current;
            const projectId = canvasScopeRef.current;
            const loadedRaw = await loadChatSessionsFromStorage(activeId, projectId);
            const loaded = applyAutoChatSessionTitles(
                excludeDeletedChatSessions(
                    loadedRaw,
                    deletedChatSessionIdsRef.current,
                ),
            );
            await refreshSessionLastTimestamps(loaded);
            // 解析后立刻窗口化，丢掉非当前会话正文引用，便于 GC
            const packed = packChatSessionsForOpenMemory(loaded, activeId);
            fullChatSessionsRef.current = packed;
            // 跨画布只读取了索引，不能把空正文当成已加载并在切换时写回。
            hydratedChatIdRef.current = loaded.some((s) => s.id === activeId && (s.projectId || null) === projectId)
                ? activeId : null;
            setChatSessionsState(packed);
            saveChatSessionIndexToStorage(loaded);
            markChatSessionsLoaded(true);
            return packed;
        })().finally(() => {
            chatSessionsLoadingRef.current = null;
        });
        chatSessionsLoadingRef.current = loading;
        return loading;
    }, [loadChatSessionsFromStorage, markChatSessionsLoaded, refreshSessionLastTimestamps]);

    // 清掉已在内存/界面里的旧「移动对象」回执，并刷盘
    useEffect(() => {
        if (!chatSessionsLoaded) return;
        const src =
            fullChatSessionsRef.current.length > 0
                ? fullChatSessionsRef.current
                : chatSessions;
        const hasReceipt = src.some((s) =>
            (s.messages || []).some((m) => isLegacyMoveObjectChatReceipt(m)),
        );
        if (!hasReceipt) return;
        const cleaned = stripLegacyMoveObjectChatReceipts(src);
        const activeId = currentChatIdRef.current;
        const packed = packChatSessionsForOpenMemory(cleaned, activeId);
        fullChatSessionsRef.current = packed;
        hydratedChatIdRef.current = activeId;
        setChatSessionsState(packed);
        void flushChatSessionsToStorage(cleaned, activeId, { activeHydrated: true });
    }, [chatSessions, chatSessionsLoaded, flushChatSessionsToStorage]);

    // 已 hydrate 且仍是占位名的会话，用第一句用户提问前 8 个字符补齐标题
    useEffect(() => {
        if (!chatSessionsLoaded) return;
        const src =
            fullChatSessionsRef.current.length > 0
                ? fullChatSessionsRef.current
                : chatSessions;
        const titled = applyAutoChatSessionTitles(src);
        if (titled === src) return;
        const activeId = currentChatIdRef.current;
        const packed = packChatSessionsForOpenMemory(titled, activeId);
        fullChatSessionsRef.current = packed;
        hydratedChatIdRef.current = activeId;
        setChatSessionsState(packed);
        void flushChatSessionsToStorage(titled, activeId, { activeHydrated: true });
    }, [chatSessions, chatSessionsLoaded, flushChatSessionsToStorage]);

    useEffect(() => registerCacheDirectorySaver(async () => {
        if (anyChatSending) throw new Error(tUi("请等待对话和生成任务完成后再更换缓存目录。"));
        if (chatSessionsLoadingRef.current) await chatSessionsLoadingRef.current;
        if (chatSessionsLoadedRef.current) await flushChatSessionsToStorage();
    }), [anyChatSending, flushChatSessionsToStorage]);

    // 保存聊天会话（防抖）— 与磁盘合并，勿把空壳 messages 写穿
    const debouncedSaveChatSessions = useMemo(() => debounce((sessions: ChatSession[]) => {
        if (!chatSessionsLoadedRef.current) {
            saveChatSessionIndexToStorage(sessions);
            return;
        }
        void flushChatSessionsToStorage(sessions);
    }, 1000), [flushChatSessionsToStorage]);

    useEffect(() => {
        if (!chatSessionsLoaded) return;
        debouncedSaveChatSessions(
            fullChatSessionsRef.current.length
                ? fullChatSessionsRef.current
                : chatSessions,
        );
    }, [chatSessions, chatSessionsLoaded, debouncedSaveChatSessions]);

    // 切换当前会话：先把已 hydrate 会话刷盘，再只灌新会话正文
    useEffect(() => {
        if (!chatSessionsLoadedRef.current) return;
        if (hydratedChatIdRef.current === currentChatId) return;
        const previousHydratedId = hydratedChatIdRef.current;
        let cancelled = false;
        void (async () => {
            try {
                markPanelHydrateGrace(12_000);
                // 刷盘仍按「上一已 hydrate 会话」为 active，避免新会话空壳写穿磁盘
                await flushChatSessionsToStorage(
                    fullChatSessionsRef.current,
                    previousHydratedId,
                    { activeHydrated: previousHydratedId != null },
                );
                if (cancelled) return;
                const loaded = await loadChatSessionsFromStorage();
                if (cancelled) return;
                const withMemory = applyAutoChatSessionTitles(
                    excludeDeletedChatSessions(
                        mergeHydratedSessionsIntoDisk(
                            loaded,
                            fullChatSessionsRef.current,
                            deletedChatSessionIdsRef.current,
                        ),
                        deletedChatSessionIdsRef.current,
                    ),
                );
                await refreshSessionLastTimestamps(withMemory);
                if (cancelled || currentChatIdRef.current !== currentChatId || hydratedChatIdRef.current === currentChatId) return;
                const packed = packChatSessionsForOpenMemory(withMemory, currentChatId);
                fullChatSessionsRef.current = packed;
                hydratedChatIdRef.current = currentChatId;
                setChatSessionsState(packed);
            } catch (e) {
                console.warn('[Chat] 切换会话 hydrate 失败:', e);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [currentChatId, flushChatSessionsToStorage, loadChatSessionsFromStorage, refreshSessionLastTimestamps]);

    // 后台迁移旧 Chat 媒体：把历史消息里的 base64 图片/视频外置到本地资源缓存。
    useEffect(() => {
        if (!chatSessionsLoaded) return;
        if (chatMediaMigrationRunningRef.current || chatMediaMigrationAttemptedRef.current) return;
        const sessionsForMigrate =
            fullChatSessionsRef.current.length > 0 ? fullChatSessionsRef.current : chatSessions;
        const hasInlineMedia = sessionsForMigrate.some((session) =>
            session.messages.some((message) =>
                (message.files || []).some((file) =>
                    !file._assetId &&
                    (file.isImage || file.isVideo) &&
                    isInlineChatDataUrl(file.content || file.url)
                )
            )
        );
        if (!hasInlineMedia) return;

        chatMediaMigrationRunningRef.current = true;
        let started = false;
        let cancelled = false;
        const timer = window.setTimeout(() => {
            started = true;
            void (async () => {
                if (cancelled) {
                    chatMediaMigrationRunningRef.current = false;
                    return;
                }
                let changed = false;
                const migratedSessions: ChatSession[] = [];
                const sourceSessions =
                    fullChatSessionsRef.current.length > 0
                        ? fullChatSessionsRef.current
                        : sessionsForMigrate;
                for (const session of sourceSessions) {
                    const messages: ChatMessage[] = [];
                    for (const message of session.messages) {
                        if (!message.files?.length) {
                            messages.push(message);
                            continue;
                        }
                        const files: ChatFile[] = [];
                        for (let i = 0; i < message.files.length; i += 1) {
                            const file = message.files[i];
                            if (
                                !file._assetId &&
                                (file.isImage || file.isVideo) &&
                                isInlineChatDataUrl(file.content || file.url)
                            ) {
                                const assetId = await cacheChatMediaFileLocally(file, i);
                                if (assetId) {
                                    files.push(toChatFileStoredWithResolvedUrl(file, '', assetId));
                                    changed = true;
                                    continue;
                                }
                            }
                            files.push(file);
                        }
                        messages.push({ ...message, files });
                    }
                    migratedSessions.push({ ...session, messages });
                }

                chatMediaMigrationAttemptedRef.current = true;
                chatMediaMigrationRunningRef.current = false;
                if (changed) {
                    setChatSessions(migratedSessions);
                    void flushChatSessionsToStorage(migratedSessions, undefined, {
                        replaceAllMessageBodies: true,
                    });
                }
            })().catch((err) => {
                chatMediaMigrationRunningRef.current = false;
                chatMediaMigrationAttemptedRef.current = true;
                console.warn('[Chat] 历史附件本地迁移失败:', err);
            });
        }, 1500);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
            if (!started) {
                chatMediaMigrationRunningRef.current = false;
            }
        };
    }, [chatSessionsLoaded, chatSessions, flushChatSessionsToStorage]);

    // 强制落盘：避免导出发生在防抖写入完成之前，导致导出的对话缺最后一条
    useEffect(() => {
        const justFinished = chatSessionsLoaded && wasChatSendingRef.current && !anyChatSending;
        wasChatSendingRef.current = anyChatSending;
        if (!justFinished) return undefined;
        void flushChatSessionsToStorage(fullChatSessionsRef.current);
        // 【内存优化】chat 对话结束：清 Chat 图片 API URL 缓存，并在堆偏高时做一次轻量回收。
        // chat 流式期间会产生大量临时 base64 / blob URL，不主动回收会一直涨到
        // MemoryMonitor 巡检（30s 一次）才处理；对话刚结束时机正好，GC 效果最好。
        const timer = window.setTimeout(() => {
            clearChatApiImageUrlCache();
            void (async () => {
                // 发送时若 IndexedDB 尚未就绪，base64 附件可能没能外置成 assetId；
                // 延迟重试一次，成功后从会话 JSON 里摘掉 base64（堆快照里的大字符串即此类）。
                try {
                    const sessionsForMigrate =
                        fullChatSessionsRef.current.length > 0
                            ? fullChatSessionsRef.current
                            : chatSessions;
                    const activeSession = sessionsForMigrate.find((s) => s.id === currentChatId);
                    if (activeSession) {
                        let changed = false;
                        const messages: ChatMessage[] = [];
                        for (const message of activeSession.messages) {
                            if (!message.files?.length) {
                                messages.push(message);
                                continue;
                            }
                            const files: ChatFile[] = [];
                            for (let i = 0; i < message.files.length; i += 1) {
                                const file = message.files[i];
                                if (
                                    file._assetId ||
                                    !(file.isImage || file.isVideo) ||
                                    !isInlineChatDataUrl(file.content || file.url)
                                ) {
                                    files.push(file);
                                    continue;
                                }
                                const assetId = await cacheChatMediaFileLocally(file, i);
                                if (assetId) {
                                    files.push(toChatFileStoredWithResolvedUrl(file, '', assetId));
                                    changed = true;
                                } else {
                                    files.push(file);
                                }
                            }
                            messages.push({ ...message, files });
                        }
                        if (changed) {
                            setChatSessions((prev) => {
                                const next = prev.map((s) =>
                                    s.id === currentChatId ? { ...s, messages } : s,
                                );
                                fullChatSessionsRef.current = next;
                                return next;
                            });
                        }
                    }
                } catch {
                    /* ignore */
                }
                try {
                    const { memoryMonitor } = await import('../utils/memoryMonitor');
                    const usage = memoryMonitor.getMemoryUsage();
                    if (!usage) return;
                    const usedMB = usage.used / 1024 / 1024;
                    // 堆 > ~750MB 才动手，避免频繁清缓存导致缩略图回填抖动
                    if (usedMB >= 750) {
                        await memoryMonitor.manualCleanup();
                    }
                } catch {
                    /* ignore */
                }
            })();
        }, 4000);
        return () => window.clearTimeout(timer);
    }, [chatSessionsLoaded, anyChatSending, chatSessions, flushChatSessionsToStorage]);

    // Chat 首次打开时再加载完整消息，避免默认常驻大体积对话内容。
    // 开合走模块 store：此处订阅而不在 App 根 useSyncExternalStore，避免整树随开合重渲染。
    useEffect(() => {
        let cancelled = false;
        const loadIfOpen = () => {
            if (!(getIsChatOpen() || isDesktopPetChatOpen())) return;
            void (async () => {
                // 先让 Chat 壳层上屏，再灌完整 sessions，减轻打开掉帧
                await yieldToMain();
                if (cancelled || !(getIsChatOpen() || isDesktopPetChatOpen())) return;
                // 当前会话由下方画布/模式校验统一选择，避免异步回调选回其它画布。
                await ensureChatSessionsLoaded();
            })();
        };
        loadIfOpen();
        const unsub = subscribeIsChatOpen(loadIfOpen);
        const unsubPet = subscribeDesktopPetChatVisibility(loadIfOpen);
        return () => {
            cancelled = true;
            unsub();
            unsubPet();
        };
    }, [ensureChatSessionsLoaded]);

    // Chat 关闭后卸载完整 messages，仅保留轻量索引，降低未打开时的 JS 常驻内存。
    useEffect(() => {
        const unloadIfClosed = () => {
            if ((getIsChatOpen() || isDesktopPetChatOpen()) || anyChatSending || !chatSessionsLoaded) return;
            // 关面板：释放 Composer 临时 blob:（稳态 _assetId 附件可保留，体积很小）
            setChatComposerFiles((prev) => {
                const light = (prev as Array<{
                    preview?: string;
                    _ephemeralPreview?: boolean;
                    _pendingEncode?: boolean;
                    _assetId?: string;
                    name?: string;
                    displayName?: string;
                    type?: string;
                    isImage?: boolean;
                    isVideo?: boolean;
                    isAudio?: boolean;
                    fileExt?: string;
                }>).map((f) => {
                    if (f.preview?.startsWith('blob:') || f._ephemeralPreview || f._pendingEncode) {
                        revokeChatComposerEphemeralPreviews([f]);
                        if (!f._assetId) return null;
                        return {
                            name: f.name || f.displayName || 'media',
                            displayName: f.displayName || f.name,
                            type: f.type || '',
                            _assetId: f._assetId,
                            isImage: f.isImage,
                            isVideo: f.isVideo,
                            isAudio: f.isAudio,
                            fileExt: f.fileExt,
                        } as unknown as File;
                    }
                    return f as unknown as File;
                }).filter(Boolean) as File[];
                return light;
            });
            const mem =
                fullChatSessionsRef.current.length > 0
                    ? fullChatSessionsRef.current
                    : latestChatSessionsRef.current;
            void (async () => {
                try {
                    await flushChatSessionsToStorage(mem);
                } catch {
                    /* ignore */
                }
                if (sendingSessionIdsRef.current.size || getIsChatOpen() || isDesktopPetChatOpen() || fullChatSessionsRef.current !== mem) return;
                setChatSessionsState(buildChatSessionIndex(mem));
                fullChatSessionsRef.current = [];
                hydratedChatIdRef.current = null;
                clearChatApiImageUrlCache();
                markChatSessionsLoaded(false);
                chatMediaMigrationAttemptedRef.current = false;
            })();
        };
        unloadIfClosed();
        const unsub = subscribeIsChatOpen(unloadIfClosed);
        const unsubPet = subscribeDesktopPetChatVisibility(unloadIfClosed);
        return () => { unsub(); unsubPet(); };
    }, [anyChatSending, chatSessionsLoaded, flushChatSessionsToStorage, markChatSessionsLoaded]);

    // MemoryMonitor / SessionMemoryReclaim：顺带清 Composer 临时 blob:
    useEffect(() => {
        const onReclaim = () => {
            setChatComposerFiles((prev) => {
                const next = (prev as Array<{
                    preview?: string;
                    _ephemeralPreview?: boolean;
                    _pendingEncode?: boolean;
                    _assetId?: string;
                    name?: string;
                    displayName?: string;
                    type?: string;
                    isImage?: boolean;
                    isVideo?: boolean;
                    isAudio?: boolean;
                    fileExt?: string;
                }>).map((f) => {
                    if (!(f.preview?.startsWith('blob:') || f._ephemeralPreview)) return f as unknown as File;
                    revokeChatComposerEphemeralPreviews([f]);
                    if (!f._assetId) {
                        // 转码中占位可保留灰圈；仅去掉 blob 预览
                        if (f._pendingEncode) {
                            return {
                                name: f.name || f.displayName || 'media',
                                displayName: f.displayName || f.name,
                                type: f.type || '',
                                isImage: f.isImage,
                                isVideo: f.isVideo,
                                _pendingEncode: true,
                            } as unknown as File;
                        }
                        return null;
                    }
                    return {
                        name: f.name || f.displayName || 'media',
                        displayName: f.displayName || f.name,
                        type: f.type || '',
                        _assetId: f._assetId,
                        isImage: f.isImage,
                        isVideo: f.isVideo,
                        isAudio: f.isAudio,
                        fileExt: f.fileExt,
                    } as unknown as File;
                }).filter(Boolean) as File[];
                return next;
            });
        };
        window.addEventListener('canvasSessionMemoryReclaimed', onReclaim);
        return () => window.removeEventListener('canvasSessionMemoryReclaimed', onReclaim);
    }, []);

    // 面板可见才做消息缩略图 resolve（对齐生产历史 media I/O 闸门）
    useEffect(() => {
        let release: (() => void) | undefined;
        const sync = () => {
            release?.();
            release = undefined;
            if ((getIsChatOpen() || isDesktopPetChatOpen())) {
                release = acquireChatMediaIo();
            }
        };
        sync();
        const unsub = subscribeIsChatOpen(sync);
        const unsubPet = subscribeDesktopPetChatVisibility(sync);
        return () => {
            unsub();
            unsubPet();
            release?.();
        };
    }, []);

    // 监听云端恢复事件，自动更新 UI
    useEffect(() => {
        const handleChatRestored = () => {
            void (async () => {
                try {
                    if ((getIsChatOpen() || isDesktopPetChatOpen())) {
                        markPanelHydrateGrace(15_000);
                        const loaded = applyAutoChatSessionTitles(await loadChatSessionsFromStorage());
                        const activeId = currentChatIdRef.current;
                        await refreshSessionLastTimestamps(loaded);
                        const packed = packChatSessionsForOpenMemory(loaded, activeId);
                        fullChatSessionsRef.current = packed;
                        hydratedChatIdRef.current = loaded.some((s) => s.id === activeId && (s.projectId || null) === canvasScopeRef.current)
                            ? activeId : null;
                        setChatSessionsState(packed);
                        saveChatSessionIndexToStorage(loaded);
                        markChatSessionsLoaded(true);
                    } else {
                        fullChatSessionsRef.current = [];
                        hydratedChatIdRef.current = null;
                        setChatSessionsState(loadChatSessionIndexFromStorage());
                        markChatSessionsLoaded(false);
                    }
                } catch (e) {
                    console.warn('[Chat] Failed to reload restored chat sessions:', e);
                }
            })();
        };
        window.addEventListener('qiaodoumayi-chat-restored', handleChatRestored);
        return () => {
            window.removeEventListener('qiaodoumayi-chat-restored', handleChatRestored);
        };
    }, [loadChatSessionsFromStorage, markChatSessionsLoaded, refreshSessionLastTimestamps]);

    useEffect(() => {
        if (chatWidth < CHAT_SIDEBAR_MIN_WIDTH) {
            setChatWidth(CHAT_SIDEBAR_MIN_WIDTH);
        }
    }, [chatWidth]);

    // 拖拽改宽时同步 CSS 变量，顶栏/画布让位不依赖 App 再算一遍 layout props
    useEffect(() => {
        setChatSidebarWidthPx(chatWidth);
    }, [chatWidth]);

    useEffect(() => {
        try {
            localStorage.setItem('qiaodoumayi_chat_width', String(chatWidth));
        } catch {}
    }, [chatWidth]);


    useEffect(() => {
        try {
            localStorage.setItem('qiaodoumayi_chat_font_size', chatFontSize);
        } catch {}
    }, [chatFontSize]);
    useEffect(() => {
        try {
            localStorage.setItem('qiaodoumayi_chat_web_search_enabled', String(chatWebSearchEnabled));
        } catch {}
    }, [chatWebSearchEnabled]);
    useEffect(() => {
        saveChatApiProtocol(chatApiProtocol);
    }, [chatApiProtocol]);
    useEffect(() => {
        saveChatGeminiApiFormat(chatGeminiApiFormat);
    }, [chatGeminiApiFormat]);
    useEffect(() => {
        saveChatReasoningEffort(chatReasoningEffort);
    }, [chatReasoningEffort]);
    useEffect(() => {
        try {
            localStorage.setItem('qiaodoumayi_chat_use_aliyun_oss', String(chatUseAliyunOss));
        } catch {}
    }, [chatUseAliyunOss]);
    useEffect(() => {
        try {
            localStorage.setItem('qiaodoumayi_chat_oss_image_base64', String(chatOssImageBase64));
        } catch {}
    }, [chatOssImageBase64]);

    useEffect(() => {
        persistRememberedChatModelId(CHAT_MODEL_LS_KEY, CHAT_LAST_USED_TYPE, chatModel);
    }, [chatModel]);

    useEffect(() => {
        persistRememberedChatModelId(LOCAL_SKILL_CHAT_MODEL_LS_KEY, LOCAL_SKILL_CHAT_LAST_USED_TYPE, localSkillChatModel);
    }, [localSkillChatModel]);

    useEffect(() => {
        try {
            localStorage.setItem(LOCAL_SKILL_PLATFORM_GROUP_LS_KEY, localSkillPlatformGroup);
        } catch {}
    }, [localSkillPlatformGroup]);

    useEffect(() => {
        const chatConfigs = withCodexChatModels(apiConfigs.filter(c => c.type === 'Chat'));
        if (chatConfigs.length === 0) return;

        const normalizedModel = normalizeChatModelId(chatModel);
        if (normalizedModel === chatModel) return;
        if (!chatConfigs.some(c => c.id === normalizedModel)) return;

        setChatModelState(normalizedModel);
        const effort = resolveMergedChatModelSelection(chatModel).effort;
        if (effort) setChatReasoningEffortState(effort);
    }, [apiConfigs, chatModel]);

    useEffect(() => {
        const chatConfigs = withCodexChatModels(apiConfigs.filter(c => c.type === 'Chat'));
        if (chatConfigs.length === 0) return;

        const normalizedModel = normalizeChatModelId(localSkillChatModel);
        if (normalizedModel === localSkillChatModel) return;
        if (!chatConfigs.some(c => c.id === normalizedModel)) return;

        setLocalSkillChatModelState(normalizedModel);
        const effort = resolveMergedChatModelSelection(localSkillChatModel).effort;
        if (effort) setChatReasoningEffortState(effort);
    }, [apiConfigs, localSkillChatModel]);

    useEffect(() => {
        const normalizedModel = normalizeChatModelId(chatModel);
        const mem = getModelSettings(normalizedModel);
        setChatPlatformGroupState(mem?.platformGroup || PLATFORM_GROUP_AUTO);
    }, [chatModel]);

    // 按当前模式过滤会话；确保 currentChatId 指向当前模式下的有效会话
    const sessionsForCurrentMode = useMemo(() => {
        const mode = chatPanelMode;
        return chatSessions.filter(s => ownsCanvasSession(s) && sessionPanelMode(s) === mode);
    }, [chatSessions, chatPanelMode, canvasScopeId]);

    /** 历史下拉：全部模式会话，按最近消息时间倒序（仅索引；点选后再 hydrate 正文） */
    const chatSessionsForHistory = useMemo(() => {
        const lastTs = (s: ChatSession) => {
            const fromMsg = lastChatSessionMessageTimestamp(s);
            if (typeof fromMsg === 'number' && fromMsg > 0) return fromMsg;
            return sessionLastTsRef.current.get(s.id) ?? 0;
        };
        return chatSessions.filter(ownsCanvasSession).sort((a, b) => lastTs(b) - lastTs(a));
    }, [chatSessions, canvasScopeId]);

    /** 供历史列表显示日期：窗口化后 messages 为空，需用索引补时间 */
    const chatSessionLastTsById = useMemo(() => {
        const map: Record<string, number> = {};
        for (const [id, ts] of sessionLastTsRef.current.entries()) {
            if (typeof ts === 'number' && ts > 0) map[id] = ts;
        }
        for (const session of chatSessions) {
            const t = lastChatSessionMessageTimestamp(session);
            if (typeof t === 'number' && t > 0) map[session.id] = t;
        }
        return map;
    }, [chatSessions]);

    /**
     * 同步提交会话列表 + 当前 id（空会话可直接标 hydrated，避免切 id 时异步读盘把新建冲掉）。
     * 落盘用完整 sessions，内存再 window 化，避免把其它模式会话正文冲成空壳。
     */
    const commitChatSessionsWithActive = useCallback(
        (sessions: ChatSession[], activeId: string, options?: { alreadyHydrated?: boolean }) => {
            currentChatIdRef.current = activeId;
            if (options?.alreadyHydrated !== false) {
                hydratedChatIdRef.current = activeId;
            }
            const packed = packChatSessionsForOpenMemory(sessions, activeId);
            fullChatSessionsRef.current = packed;
            latestChatSessionsRef.current = packed;
            markChatSessionsLoaded(true);
            setChatSessionsState(packed);
            setCurrentChatId(activeId);
            void flushChatSessionsToStorage(sessions);
        },
        [flushChatSessionsToStorage, markChatSessionsLoaded],
    );

    /** 用户切换面板模式：目标模式无会话时立刻建空会话，避免 sync effect 把 mode 打回 */
    const setChatPanelMode = useCallback(
        (mode: ChatPanelMode) => {
            chatPanelModeRef.current = mode;
            setChatPanelModeState(mode);
            const sessions =
                fullChatSessionsRef.current.length > 0
                    ? fullChatSessionsRef.current
                    : latestChatSessionsRef.current;
            const forMode = sessions.filter((s) => ownsCanvasSession(s) && sessionPanelMode(s) === mode);
            if (forMode.length === 0) {
                const fresh = createEmptyChatSession(mode, canvasScopeId);
                commitChatSessionsWithActive([...sessions, fresh], fresh.id);
                setChatComposerQuote(null);
                return;
            }
            if (!forMode.some((s) => s.id === currentChatIdRef.current)) {
                // 交给下方 hydrate effect 从磁盘灌正文
                hydratedChatIdRef.current = null;
                let preferred: string | null = null;
                try { preferred = localStorage.getItem(`qiaodoumayi_canvas_active_v2:${canvasScopeId || 'unassigned'}:${mode}`); } catch { /* use an owned session */ }
                setCurrentChatId(forMode.find(session => session.id === preferred)?.id || forMode[0].id);
                setChatComposerQuote(null);
            }
        },
        [commitChatSessionsWithActive, canvasScopeId],
    );

    /** 从历史列表选中会话：同步切换模式与会话 id */
    const selectChatSession = useCallback((sessionId: string) => {
        const session =
            fullChatSessionsRef.current.find((s) => s.id === sessionId) ||
            chatSessions.find((s) => s.id === sessionId);
        if (!session || !ownsCanvasSession(session)) return;
        const mode = sessionLooksLikeLocalSkill(session) ? 'local-skill' : session.mode ?? 'normal';
        if (mode === 'local-skill' && session.mode !== 'local-skill') {
            setChatSessions((prev) =>
                prev.map((s) => (s.id === sessionId ? { ...s, mode: 'local-skill' } : s)),
            );
        }
        chatPanelModeRef.current = mode;
        setChatPanelModeState(mode);
        // 内存里仍是窗口化空壳时，清掉 hydrated 标记，强制走读盘 hydrate
        if (!session.messages?.length) {
            hydratedChatIdRef.current = null;
        }
        setCurrentChatId(sessionId);
        setChatComposerQuote(null);
    }, [chatSessions, canvasScopeId]);

    useEffect(() => {
        const active = chatSessions.find(session => session.id === currentChatId && ownsCanvasSession(session));
        if (!active) return;
        try { localStorage.setItem(`qiaodoumayi_canvas_active_v2:${canvasScopeId || 'unassigned'}:${sessionPanelMode(active)}`, currentChatId); } catch { /* preserve archive if preferences cannot be saved */ }
    }, [currentChatId, canvasScopeId, chatSessions]);

    const pendingProductionRecipeBriefRef = useRef<{ brief: string; canvasReferenceNodeIds?: string[] } | null>(null);

    useEffect(() => {
        const onMemoryChatFocus = (event: Event) => {
            const detail = (event as CustomEvent<{ messageId?: string; sessionId?: string }>).detail;
            const messageId = String(detail?.messageId || '').trim();
            const evidenceSessionId = String(detail?.sessionId || '').trim();
            if (!messageId) return;
            void ensureChatSessionsLoaded().then(async () => {
                const sessions = fullChatSessionsRef.current.length
                    ? fullChatSessionsRef.current
                    : latestChatSessionsRef.current;
                let sessionId = evidenceSessionId && sessions.some((candidate) => candidate.id === evidenceSessionId)
                    ? evidenceSessionId
                    : sessions.find((candidate) => candidate.messages.some((message) => message.id === messageId))?.id;
                // 旧记忆没有 sessionId；SQLite 打开态只保留当前会话正文，因此仅在点击旧证据时
                // 做一次全量兼容查找。新证据直接按 sessionId 跳转，不扩大常驻内存。
                if (!sessionId) {
                    const allSessions = await chatSqliteLoadAllSessions();
                    sessionId = allSessions?.find((candidate) => candidate.messages.some((message) => message.id === messageId))?.id;
                }
                if (!sessionId) return;
                selectChatSession(sessionId);
                const reveal = (attempt = 0) => {
                    const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
                        ? CSS.escape(messageId)
                        : messageId.replace(/["\\]/g, '\\$&');
                    const row = document.querySelector<HTMLElement>(`[data-chat-message-id="${escaped}"]`);
                    if (row) {
                        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
                        row.animate(
                            [{ boxShadow: '0 0 0 1px rgba(249,115,22,.8)' }, { boxShadow: '0 0 0 8px rgba(249,115,22,0)' }],
                            { duration: 900, easing: 'ease-out' },
                        );
                    } else if (attempt < 5) {
                        window.setTimeout(() => reveal(attempt + 1), 120 + attempt * 100);
                    }
                };
                window.setTimeout(() => reveal(), 80);
            });
        };
        window.addEventListener('projectMemoryChatFocusRequested', onMemoryChatFocus);
        return () => window.removeEventListener('projectMemoryChatFocusRequested', onMemoryChatFocus);
    }, [ensureChatSessionsLoaded, selectChatSession]);

    useEffect(() => {
        if (!chatSessionsLoaded) return;
        if (chatSessions.length === 0) {
            const fresh = createEmptyChatSession(chatPanelMode, canvasScopeId);
            commitChatSessionsWithActive([fresh], fresh.id);
            return;
        }
        const mode = chatPanelMode;
        const current = chatSessions.find((s) => s.id === currentChatId && ownsCanvasSession(s));
        if (sessionLooksLikeLocalSkill(current) && mode !== 'local-skill') {
            if (current && current.mode !== 'local-skill') {
                setChatSessions((prev) =>
                    prev.map((s) => (s.id === current.id ? { ...s, mode: 'local-skill' } : s)),
                );
            }
            setChatPanelModeState('local-skill');
            return;
        }
        const forMode = chatSessions.filter((s) => ownsCanvasSession(s) && sessionPanelMode(s) === mode);
        const currentInMode = forMode.some(s => s.id === currentChatId);
        if (forMode.length === 0) {
            // 当前模式无会话：补一个空会话（删除路径会先切到其它模式，不会在此重建刚删的会话）
            const sessions =
                fullChatSessionsRef.current.length > 0
                    ? fullChatSessionsRef.current
                    : latestChatSessionsRef.current;
            const fresh = createEmptyChatSession(mode, canvasScopeId);
            commitChatSessionsWithActive([...sessions, fresh], fresh.id);
        } else if (!currentInMode) {
            let preferred: string | null = null;
                try { preferred = localStorage.getItem(`qiaodoumayi_canvas_active_v2:${canvasScopeId || 'unassigned'}:${mode}`); } catch { /* use an owned session */ }
                setCurrentChatId(forMode.find(session => session.id === preferred)?.id || forMode[0].id);
        }
    }, [chatSessions, chatPanelMode, currentChatId, commitChatSessionsWithActive, canvasScopeId, chatSessionsLoaded]);

    // 左缘跟着指针走。松手前不提交 React state，避免整棵对话树跟着重渲染。
    const handleChatResizeStart = useCallback((e: React.PointerEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const wrap = e.currentTarget as HTMLElement;
        const panel = wrap.closest('.sketch-chat-panel') as HTMLElement | null;
        const root = document.documentElement;
        const canvasViewport = root.dataset.chatCanvasYield === 'true'
            ? document.querySelector<HTMLElement>('.app-canvas-viewport')
            : null;
        const startX = e.clientX;
        const downStamp = e.timeStamp;
        let rafId = 0;
        let finished = false;
        let appliedWidth = -1;
        let armed = false;

        const clampWidth = (width: number) => {
            const vwCap = window.innerWidth * 0.9;
            return Math.round(Math.max(CHAT_SIDEBAR_MIN_WIDTH, Math.min(1200, vwCap, width)));
        };

        const startWidth = clampWidth(panel?.getBoundingClientRect().width || chatWidth);
        // 按下点相对面板左缘的偏移，拖动时左缘保持在指针这一侧，不会跳到屏幕另一头。
        const grabOffset = startX - (window.innerWidth - startWidth);
        let latest = startWidth;

        const applyWidth = (width: number) => {
            const next = clampWidth(width);
            latest = next;
            if (next === appliedWidth) return;
            appliedWidth = next;
            // 拖动中只写面板与画布两个元素。写根节点 CSS 变量会让整页约 900 个元素逐帧重算样式（实测每帧 ~9ms）。
            // index.css 拖动态用 !important 把面板宽度绑在 CSS 变量上，内联值也必须带 important 才能盖过
            if (panel) panel.style.setProperty('width', `${next}px`, 'important');
            if (canvasViewport) canvasViewport.style.right = `${next}px`;
        };

        root.dataset.chatResizing = 'true';
        try { wrap.setPointerCapture(e.pointerId); } catch { /* 捕获失败仍靠 window 监听 */ }

        const onMove = (ev: PointerEvent) => {
            // 指针捕获后 WebView 可能先丢一个 0,0，会把宽度打到上限。
            if (ev.clientX <= 1 && ev.clientY <= 1) return;
            if (!armed) {
                const jumped = ev.timeStamp - downStamp < 50 && Math.abs(ev.clientX - startX) > 200;
                if (jumped) return;
                armed = true;
            }
            latest = window.innerWidth - ev.clientX + grabOffset;
            if (rafId) return;
            rafId = requestAnimationFrame(() => {
                rafId = 0;
                applyWidth(latest);
            });
        };
        const finish = () => {
            if (finished) return;
            finished = true;
            if (rafId) cancelAnimationFrame(rafId);
            rafId = 0;
            applyWidth(latest);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', finish);
            window.removeEventListener('pointercancel', finish);
            try { wrap.releasePointerCapture(e.pointerId); } catch { /* 已释放 */ }
            delete root.dataset.chatResizing;
            if (panel) panel.style.width = `${latest}px`;
            // 松手时一次性写回 CSS 变量，再撤掉拖动期间的内联值
            setChatSidebarWidthPx(latest);
            if (canvasViewport) canvasViewport.style.right = '';
            if (chatResizeCleanupRef.current === finish) chatResizeCleanupRef.current = null;
            setChatWidth(latest);
        };

        chatResizeCleanupRef.current?.();
        chatResizeCleanupRef.current = finish;
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
    }, [chatWidth]);

    useEffect(() => () => {
        chatResizeCleanupRef.current?.();
    }, []);

    // 删除聊天会话；删到空时换成同模式空会话（不再静默忽略「最后一条」）
    const deleteChatSession = useCallback((e: React.MouseEvent, sessionId: string) => {
        e.preventDefault();
        e.stopPropagation();
        const mode = chatPanelMode;
        const prev =
            fullChatSessionsRef.current.length > 0
                ? fullChatSessionsRef.current
                : latestChatSessionsRef.current;
        const targetId = String(sessionId || '').trim();
        if (!targetId || !prev.some((s) => s.id === targetId && ownsCanvasSession(s))) return;

        deletedChatSessionIdsRef.current.add(targetId);
        sessionLastTsRef.current.delete(targetId);

        let updated = prev.filter((s) => s.id !== targetId);
        let nextActiveId = currentChatIdRef.current;
        let forceRehydrate = false;

        if (!updated.some(ownsCanvasSession)) {
            const fresh = createEmptyChatSession(mode, canvasScopeId);
            updated = [...updated, fresh];
            nextActiveId = fresh.id;
            hydratedChatIdRef.current = fresh.id;
        } else if (nextActiveId === targetId) {
            const forMode = updated.filter((s) => ownsCanvasSession(s) && sessionPanelMode(s) === mode);
            if (forMode.length > 0) {
                nextActiveId = forMode[0].id;
            } else {
                // 当前模式删光：切到其它模式会话，并同步面板 mode，避免 effect 再建空会话
                const fallback = updated.find(ownsCanvasSession)!;
                nextActiveId = fallback.id;
                const fallbackMode = (fallback.mode ?? 'normal') as ChatPanelMode;
                // 用裸 setter：目标模式已有会话，勿再走 ensure-empty
                if (fallbackMode !== mode) setChatPanelModeState(fallbackMode);
            }
            // 强制走切换 hydrate，从磁盘灌入下一条会话正文
            hydratedChatIdRef.current = null;
            forceRehydrate = true;
        }

        currentChatIdRef.current = nextActiveId;
        const packed = packChatSessionsForOpenMemory(updated, nextActiveId);
        fullChatSessionsRef.current = packed;
        markChatSessionsLoaded(true);
        setChatSessionsState(packed);
        if (nextActiveId !== currentChatId || forceRehydrate) {
            setCurrentChatId(nextActiveId);
        }

        void (async () => {
            try {
                await flushChatSessionsToStorage(packed);
            } catch (err) {
                console.warn('[Chat] 删除会话后落盘失败:', err);
            } finally {
                // 落盘完成后解除 tombstone（磁盘侧已无该 id）
                deletedChatSessionIdsRef.current.delete(targetId);
            }
        })();
    }, [currentChatId, chatPanelMode, flushChatSessionsToStorage, markChatSessionsLoaded, canvasScopeId]);

    // 删除对话消息（用于 ChatPanel 的多选删除）
    const deleteChatMessages = useCallback((sessionId: string, messageIds: string[]) => {
        const ids = new Set(messageIds);
        if (ids.size === 0) return;
        setChatSessions(prev => {
            const next = prev.map(s => {
                if (s.id !== sessionId) return s;
                const messages = s.messages.filter(m => !ids.has(m.id));
                return {
                    ...s,
                    messages,
                    chatModelId: modelIdFromChatMessages(messages) || undefined,
                };
            });
            void flushChatSessionsToStorage(next);
            return next;
        });
    }, [flushChatSessionsToStorage]);

    // 创建新对话（归属当前模式；同步落盘并标 hydrated，避免切 id 异步读盘冲掉新建）
    const createNewChat = useCallback((opts?: { localSkillRootPath?: string }) => {
        const mode = chatPanelMode;
        const sessions =
            fullChatSessionsRef.current.length > 0
                ? fullChatSessionsRef.current
                : latestChatSessionsRef.current;
        const current = sessions.find((session) => session.id === currentChatId);
        const inheritedRoot =
            (opts?.localSkillRootPath || '').trim() ||
            (mode === 'local-skill'
                ? resolveLocalSkillRootPath(current?.id, current?.localSkillRootPath) || loadLastLocalSkillRoot()
                : undefined);
        const fresh: ChatSession = {
            ...createEmptyChatSession(mode, canvasScopeId),
            ...(inheritedRoot ? { localSkillRootPath: inheritedRoot } : {}),
        };
        if (inheritedRoot) saveLocalSkillRootForSession(fresh.id, inheritedRoot);
        commitChatSessionsWithActive([...sessions, fresh], fresh.id);
        if (inheritedRoot) syncLocalSkillWorkspaceDisk([...sessions, fresh], inheritedRoot);
        setChatComposerQuote(null);
    }, [chatPanelMode, commitChatSessionsWithActive, currentChatId, canvasScopeId]);

    const addLocalSkillWorkspace = useCallback(async () => {
        const path = await pickLocalSkillDirectory();
        if (!path) return;
        rememberLocalSkillWorkspace(path);
        createNewChat({ localSkillRootPath: path });
    }, [createNewChat]);

    const openLocalSkillWorkspace = useCallback(
        (rootPath: string) => {
            const path = String(rootPath || '').trim();
            if (!path) return;
            rememberLocalSkillWorkspace(path);
            const sessions =
                fullChatSessionsRef.current.length > 0
                    ? fullChatSessionsRef.current
                    : latestChatSessionsRef.current;
            const lastTs = (session: ChatSession) => {
                const fromMsg = lastChatSessionMessageTimestamp(session);
                if (typeof fromMsg === 'number' && fromMsg > 0) return fromMsg;
                return sessionLastTsRef.current.get(session.id) ?? 0;
            };
            const match = [...sessions]
                .filter(
                    (session) =>
                        (session.mode === 'local-skill' || session.localSkillRootPath) &&
                        ownsCanvasSession(session) && sameLocalSkillRoot(session.localSkillRootPath, path),
                )
                .sort((a, b) => lastTs(b) - lastTs(a))[0];
            if (match) {
                selectChatSession(match.id);
                return;
            }
            createNewChat({ localSkillRootPath: path });
        },
        [createNewChat, selectChatSession, canvasScopeId],
    );

    const [localSkillWorkspaceEpoch, setLocalSkillWorkspaceEpoch] = useState(0);

    const removeLocalSkillWorkspace = useCallback((rootPath: string) => {
        const path = String(rootPath || '').trim();
        if (!path) return;
        forgetLocalSkillWorkspace(path);
        setLocalSkillWorkspaceEpoch((n) => n + 1);
    }, []);

    const localSkillWorkspaces = useMemo(
        () => loadKnownLocalSkillWorkspaces(chatSessions.map((session) => session.localSkillRootPath)),
        [chatSessions, localSkillWorkspaceEpoch],
    );

    // 重命名会话（用户手动修改后不再被首条提问自动覆盖）
    const renameChatSession = useCallback((sessionId: string, newTitle: string) => {
        const title = (newTitle || '').trim();
        if (!title) return;
        setChatSessions(prev => {
            const next = prev.map(s => s.id === sessionId ? { ...s, title } : s);
            const target = next.find((s) => s.id === sessionId);
            if (target?.localSkillRootPath) syncLocalSkillWorkspaceDisk(next, target.localSkillRootPath);
            void flushChatSessionsToStorage(next);
            return next;
        });
    }, [flushChatSessionsToStorage]);

    /**
     * 仅追加一条本地消息到当前会话（不调 API），用于工作流节点向对话面板写入「数据包」回执。
     */
    const appendLocalChatMessage = useCallback(
        async (role: 'user' | 'assistant', content: string) => {
            const text = (content || '').trim();
            if (!text) return;
            await ensureChatSessionsLoaded();
            const mode = chatPanelMode;
            const msg: ChatMessage = { id: generateId(), role, content: text, timestamp: Date.now() };
            setChatSessions((prev) => {
                const next = prev.map((s) => {
                    if (s.id !== currentChatId) return s;
                    if (sessionPanelMode(s) !== mode) return s;
                    return applyAutoChatSessionTitle({ ...s, messages: [...s.messages, msg] });
                });
                void flushChatSessionsToStorage(next);
                return next;
            });
        },
        [currentChatId, chatPanelMode, ensureChatSessionsLoaded, flushChatSessionsToStorage, setChatSessions],
    );

    // 发送聊天消息（options 供错误后「重新发送」复用，不重复追加用户消息）
    const sendChatMessage = useCallback(async (
        content: string,
        options?: {
            desktopPet?: boolean;
            filesOverride?: ChatFile[];
            canvasReferenceNodeIds?: string[];
            skipUserMessageAppend?: boolean;
            historyMessagesOverride?: ChatMessage[];
            removeErrorMessageId?: string;
            userMessageId?: string;
            quotedFromOverride?: ChatMessageQuote | null;
        },
    ) => {
        const chatPanelMode = chatPanelModeRef.current;
        const currentProjectId = canvasScopeId;
        const documentLease = canvasDocument?.lease();
        const ownsDocument = () => getStudioActiveCanvasId() === currentProjectId
            && (!documentLease || (documentLease.projectId === currentProjectId && documentLease.isCurrent()));
        // 仅锁当前会话：其它对话仍可同时发起任务（对齐 DeepSeek harness 的 per-session prompt）
        if (sendingSessionIdsRef.current.has(currentChatId)) {
            console.warn('【Chat】当前对话正在发送中，请稍候...');
            return;
        }

        // 【修复】检查消息内容和文件是否为空
        const filesForSend = options?.filesOverride
            ?? getChatComposerFiles().map((f: File & { displayName?: string; url?: string; content?: string; preview?: string; _assetId?: string; _ossRemoteUrl?: string; _chipKind?: string; _canvasNodeId?: string; isImage?: boolean; isVideo?: boolean; isAudio?: boolean; isText?: boolean; isExcel?: boolean; isPDF?: boolean; isDoc?: boolean; fileExt?: string }) => {
                const preview = typeof f.preview === 'string' && f.preview.trim() ? f.preview : undefined;
                const rawUrl = f.url && !String(f.url).startsWith('data:') ? f.url : undefined;
                const ossRemote =
                    (typeof f._ossRemoteUrl === 'string' && isOssBareOriginalImageUrl(f._ossRemoteUrl)
                        ? f._ossRemoteUrl
                        : undefined) ||
                    (rawUrl && isOssBareOriginalImageUrl(rawUrl) ? rawUrl : undefined);
                const ossPreview =
                    (preview && isOssPublicHttpUrl(preview) ? preview : undefined) ||
                    (rawUrl && isOssPublicHttpUrl(rawUrl) ? rawUrl : undefined);
                const chip = isShotBreakdownChatChip(f);
                return {
                    name: f.displayName || f.name || 'unnamed',
                    type: f.type || '',
                    url: f._assetId ? (ossRemote || ossPreview || rawUrl) : f.url,
                    content: chip || !f._assetId ? f.content : undefined,
                    preview: ossPreview || ossRemote || preview,
                    _ossRemoteUrl: ossRemote,
                    _assetId: f._assetId,
                    _chipKind: f._chipKind,
                    _canvasNodeId: f._canvasNodeId,
                    isImage: chip ? false : isChatSendImageFile(f),
                    isVideo: chip ? false : isChatSendVideoFile(f),
                    isAudio: chip ? false : f.isAudio,
                    isExcel: f.isExcel,
                    isPDF: f.isPDF,
                    isDoc: f.isDoc,
                    fileExt: f.fileExt || (f.name ? f.name.split('.').pop()?.toLowerCase() : ''),
                };
            }) as ChatFile[];

        if (!content.trim() && filesForSend.length === 0) {
            console.warn('【Chat】消息内容和文件都为空');
            return;
        }
        if (chatPanelMode === 'agent' && chatAgentGenPrefs.activeSkillId) {
            setChatAgentGenPrefsState((prev) => (
                prev.activeSkillId ? { ...prev, activeSkillId: undefined } : prev
            ));
        }

        const isolatePetImageGen = Boolean(
            options?.desktopPet && chatPanelMode === 'agent' && isDesktopPetImageGenRequest(content),
        );
        const companionInstructions = [
            options?.desktopPet ? desktopPetInstructions(getDesktopPetSettings().personality) : '',
            isolatePetImageGen ? desktopPetImageGenInstructions() : '',
        ].filter(Boolean).join('\n\n');
        const isLocalSkillSend = chatPanelMode === 'local-skill';
        const preferenceChatModel = isLocalSkillSend ? localSkillChatModel : chatModel;
        let effectiveChatModel = normalizeChatModelId(preferenceChatModel);
        let codexSend = isCodexChatModel(effectiveChatModel);
        const effectivePlatformGroup = isLocalSkillSend
            ? localSkillPlatformGroup
            : chatPlatformGroup;

        const quotedFrom =
            options?.quotedFromOverride !== undefined
                ? options.quotedFromOverride
                : getChatComposerQuote();
        const apiUserText = composeShotBreakdownIntoChatMessage(
            composeChatApiMessageContent(content, quotedFrom || undefined),
            filesForSend,
        );
        
        sendingSessionIdsRef.current.add(currentChatId);
        bumpSendingSessionIds();
        let targetChatId: string | null = null;
        let runSessionId = currentChatId;
        // 提升到 try 外：finally 需要判断「本 run 是否仍是当前 run」（controller 在 try 块内声明，finally 不可见）
        let runController: AbortController | null = null;
        
        try {
            const assertSendDocument = () => {
                if (!ownsDocument()) throw new Error('画布已切换或仍在加载，请在当前画布会话中重试');
            };
            assertSendDocument();
            let activeChatSessions = await ensureChatSessionsLoaded();
            assertSendDocument();
            // 侧栏未打开时，currentChatId 可能还是 default，其他会话只有索引。
            const ownedForMode = activeChatSessions.filter(s => ownsCanvasSession(s) && sessionPanelMode(s) === chatPanelMode);
            let validSession = ownedForMode.find(s => s.id === currentChatId);
            if (!validSession) {
                if (ownedForMode.length > 0) {
                    const lastTs = (s: ChatSession) => {
                        const fromMsg = lastChatSessionMessageTimestamp(s);
                        if (typeof fromMsg === 'number' && fromMsg > 0) return fromMsg;
                        return sessionLastTsRef.current.get(s.id) ?? 0;
                    };
                    let preferred: string | null = null;
                    try { preferred = localStorage.getItem(`qiaodoumayi_canvas_active_v2:${canvasScopeId || 'unassigned'}:${chatPanelMode}`); } catch { /* use most recent */ }
                    validSession = ownedForMode.find(s => s.id === preferred)
                        ?? ownedForMode.sort((a, b) => lastTs(b) - lastTs(a))[0];
                } else {
                    const fresh = createEmptyChatSession(chatPanelMode, canvasScopeId);
                    activeChatSessions = [...activeChatSessions, fresh];
                    validSession = fresh;
                }
            }
            if (validSession.id !== currentChatId && sendingSessionIdsRef.current.has(validSession.id)) {
                throw new Error('当前对话正在执行任务，请稍候再发送');
            }
            runSessionId = validSession.id;
            if (runSessionId !== currentChatId) {
                sendingSessionIdsRef.current.delete(currentChatId);
                sendingSessionIdsRef.current.add(runSessionId);
                bumpSendingSessionIds();
            }
            if (validSession.id !== hydratedChatIdRef.current && ownedForMode.includes(validSession)) {
                const targetId = validSession.id;
                const loaded = await loadChatSessionsFromStorage(targetId, currentProjectId);
                assertSendDocument();
                const hydrated = loaded.find(s => s.id === targetId && ownsCanvasSession(s) && sessionPanelMode(s) === chatPanelMode);
                if (!hydrated || deletedChatSessionIdsRef.current.has(targetId)) throw new Error('当前对话已变更，请重试');
                validSession = hydrated;
                activeChatSessions = (fullChatSessionsRef.current.length ? fullChatSessionsRef.current : activeChatSessions)
                    .map(s => s.id === targetId ? hydrated : s);
            }
            if (validSession.id !== currentChatIdRef.current || validSession.id !== hydratedChatIdRef.current) {
                commitChatSessionsWithActive(activeChatSessions, validSession.id);
            }
            targetChatId = validSession.id;
            const sessionForSend = chatPanelMode === 'agent' && currentProjectId !== null
                ? { ...validSession, messages: validSession.messages.slice(Math.max(0, validSession.projectMessageStartIndex ?? 0)) }
                : validSession;
            effectiveChatModel = normalizeChatModelId(
                resolveComposerChatModel(preferenceChatModel, sessionForSend, composerChoice),
            );
            codexSend = isCodexChatModel(effectiveChatModel);
            if (chatPanelMode === 'local-skill') {
                const root = resolveLocalSkillRootPath(validSession.id, validSession.localSkillRootPath);
                if (!root) {
                    throw new Error('请先选择本地 Skill 目录');
                }
            }
            // Skill 模式绑定了本机文件夹：走本机工作区 Agent，把技能包写成文件夹
            const skillFolderRoot = chatPanelMode === 'skill'
                ? resolveLocalSkillRootPath(validSession.id, validSession.localSkillRootPath)
                : undefined;
            
            // 获取当前文件列表的副本并转换为ChatFile格式
            const currentFiles = filesForSend.map((f) => ({ ...f }));
            if (options?.removeErrorMessageId) {
                for (const [i, file] of currentFiles.entries()) {
                    currentFiles[i] = await restoreCanvasChatImageForRetry(file, i);
                }
                assertSendDocument();
            }
            const storedFiles = currentFiles.map((f) => ({ ...f }));
            let userMessageIdToOptimize = options?.userMessageId;
            
            let currentSessionWithUserMsg: ChatSession;
            if (options?.skipUserMessageAppend && options.historyMessagesOverride) {
                const historyMessages = options.historyMessagesOverride.map((m) =>
                    m.id === options.userMessageId ? { ...m, files: currentFiles } : m
                );
                if (options.removeErrorMessageId) {
                    setChatSessions(prev => prev.map(s =>
                        s.id === targetChatId
                            ? applyAutoChatSessionTitle({ ...s, messages: historyMessages })
                            : s
                    ));
                }
                currentSessionWithUserMsg = {
                    ...sessionForSend,
                    messages: historyMessages,
                };
            } else {
                // 添加用户消息（包含文件信息）
                const userMsg: ChatMessage = { 
                    id: generateId(), 
                    role: 'user' as const, 
                    content,
                    files: currentFiles,
                    timestamp: Date.now(),
                    // 发送时用户已选中的 Skill 直接记到用户消息上，
                    // 聊天消息区即可显示「已加载 Skill：xxx」，无需展开时间线
                    ...(chatPanelMode === 'agent' && activeAgentSkill
                        ? {
                              appliedSkillId: activeAgentSkill.id,
                              appliedSkillName: activeAgentSkill.name,
                          }
                        : {}),
                    ...(quotedFrom ? { quotedFrom } : {}),
                };
                userMessageIdToOptimize = userMsg.id;
                
                // 更新会话状态，添加用户消息。仍是占位标题时，用当前对话第一句用户提问前 8 个字符自动命名。
                setChatSessions(prev => {
                    const next = prev.map(s =>
                    s.id === validSession.id
                        ? applyAutoChatSessionTitle({
                            ...s,
                            chatModelId: effectiveChatModel,
                            messages: [
                                ...s.messages.map((m) =>
                                    m.role === 'assistant' && !m.agentQuickRepliesDismissed
                                        ? { ...m, agentQuickRepliesDismissed: true }
                                        : m,
                                ),
                                userMsg,
                            ],
                        })
                        : s
                    );
                    const root = next.find((s) => s.id === validSession.id)?.localSkillRootPath;
                    if (chatPanelMode === 'local-skill') syncLocalSkillWorkspaceDisk(next, root);
                    return next;
                });
                if (!options?.desktopPet) {
                    setChatComposerInput('');
                    // 先释放 Composer 临时 blob:，再清空（避免发送后 JS 堆残留）
                    setChatComposerFiles((prev) => {
                        revokeChatComposerEphemeralPreviews(
                            prev as Array<{ preview?: string; _ephemeralPreview?: boolean }>,
                        );
                        return [];
                    });
                    setChatComposerQuote(null);
                }
                
                currentSessionWithUserMsg = {
                    ...sessionForSend,
                    messages: [...sessionForSend.messages, userMsg]
                };
            }
            
            if (codexSend && chatPanelMode === 'normal') {
                const controller = new AbortController();
                runController = controller;
                abortBySessionRef.current.set(validSession.id, controller);
                const timeout = setTimeout(() => controller.abort(), 1800000);
                const placeholder: ChatMessage = {
                    id: generateId(), role: 'assistant', content: '', modelId: effectiveChatModel,
                    timestamp: Date.now(), agentStartedAt: Date.now(), agentStatus: 'thinking',
                };
                const notifyCompletion = createTaskCompletionNotifier('chat', {
                    id: placeholder.id, label: '对话', modelName: effectiveChatModel,
                    startTime: placeholder.timestamp, signal: controller.signal,
                });
                let live = placeholder;
                const isCurrentRun = () => abortBySessionRef.current.get(validSession.id) === controller;
                const commit = (message: ChatMessage) => {
                    if (!isCurrentRun()) return;
                    setLiveStreamMessage(null, validSession.id);
                    setChatSessions((prev) => prev.map((s) => s.id === validSession.id
                        ? { ...s, messages: s.messages.map((m) => m.id === placeholder.id ? message : m) } : s));
                };
                setChatSessions((prev) => prev.map((s) => s.id === validSession.id
                    ? { ...s, messages: [...s.messages, placeholder] } : s));
                try {
                    const result = await runCodexConversation({
                        messages: currentSessionWithUserMsg.messages.map((m) => ({ ...m })),
                        modelId: effectiveChatModel, effort: chatReasoningEffort, webSearch: chatWebSearchEnabled,
                        instructions: [buildChatConversationSystemPrompt({ projectId: currentProjectId, sessionId: validSession.id, query: apiUserText }), companionInstructions].filter(Boolean).join("\n\n"),
                        placeholder, signal: controller.signal,
                        onUpdate: (message) => {
                            live = message;
                            if (isCurrentRun()) setLiveStreamMessage({ sessionId: validSession.id, message });
                        },
                        onFiles: (messageId, files) => {
                            if (isCurrentRun()) setChatSessions((prev) => prev.map((s) => s.id === validSession.id
                                ? { ...s, messages: s.messages.map((m) => m.id === messageId ? { ...m, files } : m) } : s));
                        },
                    });
                    commit(result);
                    if (isCurrentRun() && result.content.trim()) notifyCompletion();
                } catch (error) {
                    if (controller.signal.aborted && controller.signal.reason === CHAT_SEND_USER_CANCEL) {
                        commit(freezeStoppedAgentMessage(live));
                    } else {
                        commit({ ...live, content: `${CHAT_ERROR_MESSAGE_PREFIX} ${error instanceof Error ? error.message : String(error)}`, agentStatus: 'done', agentEndedAt: Date.now() });
                    }
                } finally { clearTimeout(timeout); }
                return;
            }

            // 【修复】使用当前的会话数据（包含新添加的用户消息）
            // 【修复】获取模型配置
            const codexConfig = CODEX_CHAT_MODELS.find(c => c.id === effectiveChatModel);
            const antigravity = antigravityVariant(effectiveChatModel);
            const accountSend = codexSend || !!antigravity;
            const config = antigravity ? { ...antigravity.config, modelName: effectiveChatModel } : codexSend && codexConfig
                ? { ...codexConfig, modelName: effectiveChatModel } : apiConfigs.find(c => c.id === effectiveChatModel);
            if (!config) {
                throw new Error(`找不到模型配置: ${effectiveChatModel}`);
            }
            if (config.apiProviderId && config.enabled === false) throw new Error('该模型或服务商已停用，请在 API 接入中启用');
            const effectiveApiProtocol = config?.nativeChat ? 'chat' : resolveCustomChatProtocol(config, chatApiProtocol);
            
            const apiKey = accountSend ? '' : resolveNodeApiKey(
                config?.key,
                globalApiKey,
                undefined,
                {
                    platformGroup: effectivePlatformGroup,
                    modelId: config?.id || effectiveChatModel,
                    modelName: config?.modelName || effectiveChatModel,
                    baseUrl: config?.url,
                    modelSavedApiKeyId: config?.savedApiKeyId,
                    allowPlatformGroupOverride: isLocalSkillSend,
                },
            );
            const baseUrl = antigravity ? '' : codexSend ? 'codex://local' : resolveModelRequestBaseUrl(
                config?.id,
                normalizeCustomModelBaseUrl(config, config?.url || 'https://ai.comfly.org'),
            ).replace(/\/+$/, '');
            if (isSeedanceArkBuiltinProxyUrl(baseUrl)) {
                await ensureBuiltinArkProxy();
            }
            
            if (!apiKey && !accountSend && !allowsLocalNoAuth(config, baseUrl)) {
                throw new Error('请先配置 API Key');
            }
            
            console.log('【Chat】发送消息到:', baseUrl, '模型:', config?.modelName);
            
            const useOssForApi = !accountSend && (chatUseAliyunOss || isGlobalOssUploadEnabled());
            /** 视频：全局 OSS / 侧栏图床勾选 → OSS 公网 URL；本地缓存模式 → 中转站 /v1/upload */
            const useOssForVideoApi = useOssForApi;

            // 回读窗口：Agent 模式用文本 history，跳过多模态 hydrate（省堆）；普通 Chat 仍按预算晚物化
            const hydrateHistoryImage = async (file: ChatFile): Promise<string | null> => {
                const localAssetId = await cacheChatMediaFileLocally(file, 0);
                const assetId = localAssetId || file._assetId;
                // 已持久化的 OSS 公网原图链优先：跨重启复用，跳过读盘/压缩/再上传
                const persistedOssUrl = pickTrustedChatPublicUrl(file);
                const mediaSource =
                    persistedOssUrl ||
                    (await resolveChatFileMediaSource({
                        ...file,
                        _assetId: assetId,
                    }));
                if (!mediaSource) return null;
                if (accountSend) return mediaSource;
                return resolveAgentImageUrlForApi(mediaSource, {
                    useOss: useOssForApi,
                    ...CHAT_API_IMAGE_COMPRESS_DEFAULTS,
                    purpose: 'chat',
                    apiKey,
                    baseUrl,
                    assetId,
                    imageAsBase64: chatOssImageBase64,
                });
            };

            const officialDeepSeekChat =
                isDeepSeekOfficialChatModel(effectiveChatModel) || isDeepSeekOfficialUrl(baseUrl);
            const officialMimoChat = usesMimoOfficialThinking(
                config?.id || effectiveChatModel,
                config?.modelName,
                baseUrl || config?.url,
            );
            const officialPrefixChat = officialDeepSeekChat || officialMimoChat;
            const promptInput = {
                projectId: currentProjectId,
                sessionId: validSession.id,
                query: apiUserText,
            };
            const officialPromptLayers = officialDeepSeekChat
                ? chatPanelMode === 'skill'
                    ? buildSkillConversationPromptLayers(promptInput)
                    : buildChatConversationPromptLayers(promptInput)
                : null;
            const priorHistoryMessages =
                chatPanelMode === 'agent' || chatPanelMode === 'local-skill'
                    ? []
                    : await buildPriorHistoryApiMessages({
                          messages: currentSessionWithUserMsg.messages,
                          historyLimit: officialPrefixChat ? Number.MAX_SAFE_INTEGER : historyMessageCount,
                          excludeMessageId: userMessageIdToOptimize,
                          composeUserText: composeChatApiMessageContent,
                          resolveImageUrl: hydrateHistoryImage,
                          ...(antigravity ? { includeVideo: true, videoPart: 'video_url' as const } : {}),
                          ...(officialPrefixChat && !isCanvasLocalCacheMode() ? { mediaBudget: 64 } : {}),
                      });
            if (chatPanelMode !== 'agent' && chatPanelMode !== 'local-skill') {
                console.log(
                    `【Chat】回读历史消息: ${officialPrefixChat ? '全量前缀' : historyMessageCount} 条，实际先验: ${priorHistoryMessages.length} 条`,
                );
            }

            const systemContent = officialMimoChat
                ? buildMimoOfficialSystemPrompt()
                : officialPromptLayers
                    ? officialPromptLayers.stable
                    : chatPanelMode === 'skill'
                        ? buildSkillConversationSystemPrompt(promptInput)
                        : buildChatConversationSystemPrompt(promptInput);
            const apiMessages: Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }> = [
                { role: 'system', content: [systemContent, companionInstructions].filter(Boolean).join('\n\n') },
                ...priorHistoryMessages,
            ];
            
            // 构建当前消息的多模态内容
            const currentUserText = officialPromptLayers?.related
                ? `${officialPromptLayers.related}\n\n${apiUserText}`
                : apiUserText;
            const currentContent: Array<{ type: string; text?: string; image_url?: { url: string }; video_url?: { url: string } }> = [];
            if (currentUserText) {
                currentContent.push({ type: 'text', text: currentUserText });
            }

            const updateUserMessageStoredFiles = (messageId: string, files: ChatFile[]) => {
                setChatSessions(prev => prev.map(s =>
                    s.id === validSession.id
                        ? {
                            ...s,
                            messages: s.messages.map(m =>
                                m.id === messageId ? { ...m, files } : m
                            )
                        }
                        : s
                ));
            };

            // 处理附件：优先 _assetId 读盘再上传；会话只持久化路径引用
            for (let i = 0; i < currentFiles.length; i += 1) {
                const f = currentFiles[i];
                if (antigravity && (f.isAudio || f.type?.startsWith('audio/'))) throw new Error('Antigravity 暂不支持音频输入。');
                if (codexSend && f.isAudio) throw new Error('Codex 模型暂不支持音频附件，请使用文字或图片');
                if (isShotBreakdownChatChip(f)) {
                    storedFiles[i] = {
                        ...f,
                        isImage: false,
                        isVideo: false,
                        isAudio: false,
                    };
                    continue;
                }
                // data: 内容或 blob: 预览（无 _assetId 的）都补落盘，保证消息里的附件
                // 有稳定 assetId，发送后聊天消息区仍能解析出缩略图
                const localAssetId =
                    (await cacheChatMediaFileLocally(f, i)) ||
                    (await cacheChatMediaBlobPreviewLocally(f, i));
                // 已持久化的 OSS 公网原图/原片链优先：跨重启复用，跳过读盘/压缩/再上传
                const persistedOssUrl = pickTrustedChatPublicUrl(f);
                const mediaSource =
                    persistedOssUrl ||
                    (await resolveChatFileMediaSource({ ...f, _assetId: localAssetId || f._assetId }));
                const treatAsImage = isChatSendImageFile(f);
                const treatAsVideo = isChatSendVideoFile(f);
                if (treatAsImage && mediaSource) {
                    try {
                        const assetId = localAssetId || f._assetId;
                        console.log(`【Chat】处理图片: ${f.name}, OSS=${useOssForApi}, asset=${assetId || '-'}`);
                        // 官方 DeepSeek Agent：循环里只挂 OSS 公网链，发送时再临时 base64。
                        // 否则配合官方前缀/拉图限制时，data: 会在整段推理里双持一份。
                        const skipPreInline =
                            officialPrefixChat &&
                            chatPanelMode === 'agent' &&
                            !!persistedOssUrl &&
                            isOssPublicHttpUrl(persistedOssUrl);
                        const imageUrl = accountSend
                            ? mediaSource
                            : skipPreInline
                                ? persistedOssUrl
                                : await resolveAgentImageUrlForApi(mediaSource, {
                                    useOss: useOssForApi,
                                    ...CHAT_API_IMAGE_COMPRESS_DEFAULTS,
                                    purpose: 'chat',
                                    apiKey,
                                    baseUrl,
                                    assetId,
                                    imageAsBase64: chatOssImageBase64,
                                });
                        currentContent.push({
                            type: 'image_url',
                            image_url: { url: imageUrl },
                        });
                        storedFiles[i] = toChatFileStoredWithResolvedUrl(f, imageUrl, localAssetId);
                    } catch (err) {
                        console.error(`【Chat】图片处理失败: ${f.name}`, err);
                        const errMsg = err instanceof Error ? err.message : '图片处理失败';
                        currentContent.push({
                            type: 'text',
                            text: `[图片 ${f.name} 未能发送给模型：${errMsg}]`,
                        });
                        storedFiles[i] = toChatFileStoredWithResolvedUrl(f, '', localAssetId);
                    }
                } else if (treatAsVideo && mediaSource) {
                    try {
                        console.log(`【Chat】处理视频: ${f.name}, OSS=${useOssForVideoApi}, asset=${localAssetId || f._assetId || '-'}`);
                        const videoUrl = accountSend ? mediaSource : await resolveChatReferenceVideoUrlForApi(mediaSource, {
                            useOss: useOssForVideoApi,
                            apiKey,
                            baseUrl,
                            assetId: localAssetId || f._assetId,
                            forceInline: officialMimoChat && mimoOfficialVideoShouldInline(loadMimoOfficialVideoSendMode()),
                        });
                        if (antigravity && (isLocalSkillSend || skillFolderRoot || chatPanelMode === 'agent')) {
                            // Canvas agent loops accept text and images. Sample the original video before entering them.
                            const frames = await videoInputs({ ...f, url: videoUrl, _assetId: localAssetId || f._assetId }, i);
                            for (const frame of frames) {
                                if (frame.type === 'text') currentContent.push(frame);
                                else if (frame.type === 'image') currentContent.push({ type: 'image_url', image_url: { url: frame.url } });
                            }
                        } else currentContent.push(
                            accountSend
                                ? { type: 'video_url', video_url: { url: videoUrl } }
                                : officialMimoChat
                                ? toMimoOfficialMediaPart('video', videoUrl) as { type: string; video_url?: { url: string } }
                                : {
                                    type: 'image_url',
                                    image_url: { url: videoUrl },
                                },
                        );
                        storedFiles[i] = toChatFileStoredWithResolvedUrl(f, videoUrl, localAssetId);
                    } catch (err) {
                        console.error(`【Chat】视频处理失败: ${f.name}`, err);
                        const errMsg = err instanceof Error ? err.message : '视频处理失败';
                        throw new Error(`视频 ${f.name} 处理失败：${errMsg}`);
                    }
                } else if (f.isAudio) {
                    currentContent.push({
                        type: 'text',
                        text: `\n[User attached audio: ${f.name}]\n`
                    });
                    if (localAssetId) storedFiles[i] = toChatFileStoredWithResolvedUrl(f, '', localAssetId);
                } else if (f.content && typeof f.content === 'string' && !isInlineChatDataUrl(f.content) && f.content.length < 120000) {
                    currentContent.push({
                        type: 'text',
                        text: `\n[File: ${f.name}]\n\`\`\`${f.fileExt || 'text'}\n${f.content}\n\`\`\`\n`
                    });
                } else {
                    currentContent.push({
                        type: 'text',
                        text: `\n[User attached file: ${f.name}]\n`
                    });
                    if (localAssetId) storedFiles[i] = toChatFileStoredWithResolvedUrl(f, '', localAssetId);
                }
            }

            // 无新图附件 + 改图/分析意图：回读上一张本地图（latest_chat_image_refs）
            const hasCurrentImagePart = currentContent.some((p) => p.type === 'image_url');
            if (!hasCurrentImagePart && isChatEditImageIntent(apiUserText)) {
                const latestImage = latestChatImageFileFromHistory(
                    currentSessionWithUserMsg.messages,
                    userMessageIdToOptimize,
                );
                if (latestImage) {
                    try {
                        const persisted = pickTrustedChatPublicUrl(latestImage);
                        const skipPreInline =
                            officialPrefixChat &&
                            chatPanelMode === 'agent' &&
                            Boolean(persisted) &&
                            isOssPublicHttpUrl(persisted);
                        const injected = skipPreInline ? persisted : await hydrateHistoryImage(latestImage);
                        if (injected) {
                            currentContent.push({
                                type: 'image_url',
                                image_url: { url: injected },
                            });
                            console.log('[Chat] 改图/分析意图：已注入上一张本地图', latestImage._assetId || latestImage.name);
                        }
                    } catch (err) {
                        console.warn('[Chat] 上一张图回读失败:', err);
                    }
                }
            }

            if (userMessageIdToOptimize) {
                updateUserMessageStoredFiles(userMessageIdToOptimize, storedFiles);
                currentSessionWithUserMsg = {
                    ...currentSessionWithUserMsg,
                    messages: currentSessionWithUserMsg.messages.map(m =>
                        m.id === userMessageIdToOptimize ? { ...m, files: storedFiles } : m
                    ),
                };
            }

            if (isLocalSkillSend || skillFolderRoot) {
                const textParts = currentContent.filter((part) => part.type === 'text' && part.text);
                const imageParts = currentContent.filter((part) => part.type === 'image_url' && part.image_url?.url);
                const imageNames = storedFiles
                    .filter((file) => isChatSendImageFile(file) || isChatSendVideoFile(file))
                    .map((file) => file.name || '附件');
                const namedPaths = extractLocalAbsolutePaths(apiUserText);
                const rebuilt: Array<{ type: string; text?: string; image_url?: { url: string } }> = [];
                if (imageParts.length > 0) {
                    rebuilt.push({
                        type: 'text',
                        text: `【本轮聊天附件共 ${imageParts.length} 张，发送顺序 = @图片1 … @图片${imageParts.length}。必须全部查看后再写提示词或改文件。工作区文档若只写了 @图片1/@图片2，以本轮实际附件数为准。】`,
                    });
                    imageParts.forEach((part, index) => {
                        const name = imageNames[index] || `附件${index + 1}`;
                        rebuilt.push({ type: 'text', text: `@图片${index + 1} ${name}` });
                        rebuilt.push(part);
                    });
                }
                if (namedPaths.length > 0) {
                    rebuilt.push({
                        type: 'text',
                        text: `【用户点名的本机路径（只读取，不要更换工作区）】\n${namedPaths.map((path) => `- ${path}`).join('\n')}\n请先 list_dir / read_file / view_image。`,
                    });
                }
                rebuilt.push(...textParts);
                currentContent.length = 0;
                currentContent.push(...rebuilt);
            }
            
            // 添加当前用户消息（不再重复写入历史文本）
            if (currentContent.length > 0) {
                apiMessages.push({ role: 'user', content: currentContent });
            } else {
                apiMessages.push({ role: 'user', content: apiUserText });
            }

            // Agent 历史同样排除本轮用户消息；Local Skill / 官渠前缀缓存不按条数截断
            const recentMessagesForAgent = currentSessionWithUserMsg.messages
                .filter((m) => m.id !== userMessageIdToOptimize)
                .slice(chatPanelMode === 'local-skill' || officialPrefixChat ? 0 : -historyMessageCount);
            
            // 【流式响应】使用 SSE 流式获取，保持连接活跃，支持长文本
            const controller = new AbortController();
            runController = controller;
            abortBySessionRef.current.set(validSession.id, controller);
            const timeoutId = setTimeout(() => controller.abort(), 1800000); // 30分钟超时
            
            // 先创建一个空的 AI 消息占位（带上当前使用的模型 id，用于头像固定为该模型）
            const aiMsgId = generateId();
            const notifyCompletion = createTaskCompletionNotifier(chatPanelMode === 'normal' ? 'chat' : 'agent', {
                id: aiMsgId, label: chatPanelMode === 'normal' ? '对话' : chatPanelMode === 'skill' ? 'Skill 创作' : chatPanelMode === 'local-skill' ? 'Local Skill' : 'Agent',
                modelName: config?.modelName || effectiveChatModel, signal: controller.signal,
            });
            const imageFilesForAgent = storedFiles.filter(
                (file) => file.isImage || String(file.type || '').toLowerCase().startsWith('image/'),
            );
            const visibleReferencePlan = resolveChatAgentReferencePlan(
                apiUserText,
                imageFilesForAgent.length,
            );
            const inheritedReferenceAssets = applyReferencePlanRolesToAssets(
                collectChatAgentReferenceAssetsForUi(currentSessionWithUserMsg.messages),
                visibleReferencePlan.current,
            );
            const aiMsgPlaceholder: ChatMessage = {
                id: aiMsgId,
                role: 'assistant' as const,
                content: '',
                modelId: effectiveChatModel,
                timestamp: Date.now(),
                ...(chatPanelMode === 'agent' && inheritedReferenceAssets.length > 0
                    ? { agentReferenceAssets: inheritedReferenceAssets }
                    : {}),
            };
            setChatSessions(prev => prev.map(s =>
                s.id === validSession.id
                    ? { ...s, messages: [...s.messages, aiMsgPlaceholder] }
                    : s
            ));
            // 流式期间的活消息：只进外部 store + 本地闭包，不触发 App 重渲染。
            let liveMsg: ChatMessage = aiMsgPlaceholder;
            // Agent 创作项目快照：onCreativeProjectUpdate 期间只更新 store，结束时随 commit 落回会话级字段。
            let liveCreativeProject: ChatSession['agentCreativeProject'] =
                currentSessionWithUserMsg.agentCreativeProject;
            const messageProductionRun = [...currentSessionWithUserMsg.messages]
                .reverse()
                .find((message) => message.agentProductionRun)?.agentProductionRun;
            let liveProductionRun: ChatSession['agentProductionRun'] = normalizeProductionRun(
                currentSessionWithUserMsg.agentProductionRun ?? messageProductionRun,
            ) ?? undefined;
            const pushLiveMessage = (next: ChatMessage) => {
                const stored = getLiveStreamMessage(validSession.id)?.message;
                liveMsg = attachAgentTaskSnapshot({
                    ...next,
                    agentAskAnswerText: next.agentAskAnswerText || stored?.agentAskAnswerText,
                    agentPendingChoice: mergeResolvedAgentChoice(
                        next.agentPendingChoice,
                        stored?.agentPendingChoice,
                        next.agentStatus,
                    ),
                    agentMindCollapsed:
                        next.agentStatus === 'done'
                            ? true
                            : (stored?.agentMindCollapsed ?? next.agentMindCollapsed),
                });
                if (liveMsg.agentProductionRun) publishProductionRun(liveMsg.agentProductionRun);
                setLiveStreamMessage({ sessionId: validSession.id, message: liveMsg });
            };
            // 流结束 / 出错时：一次性 commit 回 React state（App 仅此一次重渲染），并清空 store。
            const commitLiveMessageToState = (
                next: ChatMessage,
                sessionPatch?: Partial<ChatSession>,
            ) => {
                const stored = getLiveStreamMessage(validSession.id)?.message;
                liveMsg = attachAgentTaskSnapshot({
                    ...next,
                    agentAskAnswerText: next.agentAskAnswerText || stored?.agentAskAnswerText,
                    agentPendingChoice: mergeResolvedAgentChoice(
                        next.agentPendingChoice,
                        stored?.agentPendingChoice,
                        next.agentStatus,
                    ),
                    agentMindCollapsed:
                        next.agentStatus === 'done'
                            ? true
                            : (stored?.agentMindCollapsed ?? next.agentMindCollapsed),
                });
                if (liveMsg.agentProductionRun) publishProductionRun(liveMsg.agentProductionRun);
                const committed = liveMsg;
                setLiveStreamMessage(null, validSession.id);
                setChatSessions(prev => {
                    const target = prev.find((s) => s.id === validSession.id);
                    if (!target) return prev;
                    if (target.messages.some((m) => m.id === aiMsgId)) {
                        return prev.map((s) => {
                            if (s.id !== validSession.id) return s;
                            const patched = sessionPatch ? { ...s, ...sessionPatch } : s;
                            return { ...patched, messages: patched.messages.map((m) => (m.id === aiMsgId ? committed : m)) };
                        });
                    }
                    // 发送期间用户已切走该会话：内存只剩空壳（messages: []），
                    // 占位符已不在内存里。用发送起点快照重建正文并直接以该会话为 active 落盘，
                    // 否则随后的 debounce flush 会把「无最终内容」的空壳合并到磁盘，最终回复丢失。
                    const baseMessages = (currentSessionWithUserMsg.messages || []).filter(
                        (m) => m.id !== aiMsgId,
                    );
                    const rebuilt: ChatSession = {
                        ...(sessionPatch ? { ...target, ...sessionPatch } : target),
                        messages: [...baseMessages, committed],
                    };
                    const nextList = prev.map((s) => (s.id === validSession.id ? rebuilt : s));
                    void flushChatSessionsToStorage(nextList, validSession.id, { activeHydrated: true });
                    return nextList;
                });
            };
            const updateAssistantMessageContent = (nextContent: string) => {
                pushLiveMessage({ ...liveMsg, content: stripChatAgentReasoningMarkup(nextContent) });
            };
            const patchAssistantAgentMessage = (patch: Partial<ChatMessage>) => {
                pushLiveMessage({ ...liveMsg, ...patch });
            };
            let openRouterReply: OpenRouterReplyInfo | undefined;
            const readOpenRouterInfo = (payload: any) => {
                if (!isOpenRouterModel(effectiveChatModel)) return;
                const next = mergeOpenRouterReplyInfo(openRouterReply, payload);
                if (next && next !== openRouterReply) { openRouterReply = next; patchAssistantAgentMessage({ openRouterReply: next }); }
            };

            /** Agent UI 合并刷新：对齐普通 Chat 80ms 流式节流 */
            type AgentUiPending = {
                status?: ChatAgentStatus;
                statusDetail?: string | null;
                clearStatusDetail?: boolean;
                pendingStep?: ChatMessage['agentPendingStep'] | null;
                clearPendingStep?: boolean;
                textDraft?: string;
                reasoningChunks: string[];
                mindById: Map<string, ChatAgentMindTraceItem>;
                toolSteps: ChatAgentToolStep[];
                pendingChoice?: ChatMessage['agentPendingChoice'] | null;
                clearPendingChoice?: boolean;
            };
            const agentUiPending: AgentUiPending = {
                reasoningChunks: [],
                mindById: new Map(),
                toolSteps: [],
            };
            let agentUiFlushTimer: ReturnType<typeof setTimeout> | null = null;

            const flushAgentUiNow = () => {
                if (agentUiFlushTimer) {
                    clearTimeout(agentUiFlushTimer);
                    agentUiFlushTimer = null;
                }
                const hasPatch =
                    agentUiPending.status != null ||
                    agentUiPending.clearStatusDetail ||
                    agentUiPending.statusDetail != null ||
                    agentUiPending.clearPendingStep ||
                    agentUiPending.pendingStep !== undefined ||
                    agentUiPending.textDraft != null ||
                    agentUiPending.reasoningChunks.length > 0 ||
                    agentUiPending.mindById.size > 0 ||
                    agentUiPending.toolSteps.length > 0 ||
                    agentUiPending.clearPendingChoice ||
                    agentUiPending.pendingChoice !== undefined;
                if (!hasPatch) return;

                const status = agentUiPending.status;
                const statusDetail = agentUiPending.statusDetail;
                const clearStatusDetail = Boolean(agentUiPending.clearStatusDetail);
                const pendingStep = agentUiPending.pendingStep;
                const clearPendingStep = Boolean(agentUiPending.clearPendingStep);
                const textDraft = agentUiPending.textDraft;
                const reasoningChunks = agentUiPending.reasoningChunks.splice(0);
                const mindItems = [...agentUiPending.mindById.values()];
                agentUiPending.mindById.clear();
                const toolStepsBatch = agentUiPending.toolSteps.splice(0);
                const pendingChoice = agentUiPending.pendingChoice;
                const clearPendingChoice = Boolean(agentUiPending.clearPendingChoice);
                agentUiPending.status = undefined;
                agentUiPending.statusDetail = undefined;
                agentUiPending.clearStatusDetail = false;
                agentUiPending.pendingStep = undefined;
                agentUiPending.clearPendingStep = false;
                agentUiPending.textDraft = undefined;
                agentUiPending.pendingChoice = undefined;
                agentUiPending.clearPendingChoice = false;

                let next: ChatMessage = { ...liveMsg };
                if (status != null) next.agentStatus = status;
                if (next.agentStatus === 'done') next = markAgentRunFinished(next);
                if (clearStatusDetail) next.agentStatusDetail = undefined;
                else if (statusDetail != null) next.agentStatusDetail = statusDetail || undefined;
                if (clearPendingStep) next.agentPendingStep = undefined;
                else if (pendingStep !== undefined) next.agentPendingStep = pendingStep || undefined;
                if (clearPendingChoice) next.agentPendingChoice = undefined;
                else if (pendingChoice !== undefined) {
                    next.agentPendingChoice = pendingChoice || undefined;
                }
                if (reasoningChunks.length > 0) {
                    const joined = reasoningChunks.map((t) => t.trim()).filter(Boolean).join('\n\n');
                    next.agentReasoning = next.agentReasoning?.trim()
                        ? `${next.agentReasoning.trim()}\n\n${joined}`
                        : joined;
                    // 内存中的 reasoning 也设上限（与持久化截断 2000 字符对齐），
                    // 避免超长 agent 运行把 liveMsg 撑到无界字符串
                    if ((next.agentReasoning || '').length > MAX_PERSIST_AGENT_REASONING_CHARS * 2) {
                        next.agentReasoning = `…${next.agentReasoning.slice(-MAX_PERSIST_AGENT_REASONING_CHARS * 2)}`;
                    }
                }
                if (mindItems.length > 0) {
                    let trace = next.agentMindTrace || [];
                    for (const item of mindItems) {
                        const idx = trace.findIndex((t) => t.id === item.id);
                        trace =
                            idx >= 0
                                ? trace.map((t, i) => (i === idx ? { ...t, ...item } : t))
                                : [...trace, item];
                    }
                    next.agentMindTrace =
                        trace.length > MAX_AGENT_MIND_TRACE_ITEMS
                            ? trace.slice(-MAX_AGENT_MIND_TRACE_ITEMS)
                            : trace;
                }
                if (toolStepsBatch.length > 0) {
                    next.toolSteps = [...(next.toolSteps || []), ...toolStepsBatch];
                    // 与 MAX_AGENT_MIND_TRACE_ITEMS 对齐：只保留最近 120 步，避免无界增长
                    if (next.toolSteps.length > 120) {
                        next.toolSteps = next.toolSteps.slice(-120);
                    }
                    next.agentPendingStep = undefined;
                }
                if (textDraft != null) {
                    const draft = stripChatAgentReasoningMarkup(textDraft);
                    if (draft) {
                        const prevBody = next.content?.trim() || '';
                        const prevPlan = next.agentPlanContent?.trim() || '';
                        next = { ...next, contentFolded: false };
                        if (messageNeedsAgentQuickReply(draft) && !prevPlan) {
                            next.agentPlanContent = draft;
                            next.content = draft;
                        } else if (
                            prevPlan &&
                            draft.length < prevPlan.length &&
                            !messageNeedsAgentQuickReply(draft)
                        ) {
                            next.content = prevPlan;
                        } else if (
                            !(
                                prevBody.length > draft.length + 120 &&
                                messageNeedsAgentQuickReply(prevBody)
                            )
                        ) {
                            next.content = draft;
                        }
                    }
                }
                pushLiveMessage(next);
            };

            const scheduleAgentUiFlush = (urgent = false) => {
                if (urgent) {
                    flushAgentUiNow();
                    return;
                }
                if (agentUiFlushTimer) return;
                agentUiFlushTimer = setTimeout(() => {
                    agentUiFlushTimer = null;
                    flushAgentUiNow();
                }, AGENT_UI_FLUSH_MS);
            };
            
            try {
                if (
                    !skillFolderRoot && (
                        chatPanelMode === 'skill' ||
                        isSkillCreatePrompt(apiUserText) ||
                        isSkillCreatorAnswerText(apiUserText)
                    )
                ) {
                    clearTimeout(timeoutId);
                    patchAssistantAgentMessage({
                        agentStatus: 'thinking',
                        agentStatusDetail: '正在整理对话…',
                        agentStartedAt: Date.now(),
                        agentMindCollapsed: false,
                    });
                    const transcript = isSkillCreatePrompt(apiUserText)
                        ? buildSkillCreatorTranscript(
                              currentSessionWithUserMsg.messages,
                              userMessageIdToOptimize,
                          )
                        : '';
                    const history = recentMessagesForAgent
                        .filter((m) => m.id !== aiMsgId && (m.role === 'user' || m.role === 'assistant'))
                        .map((m) => ({
                            role: m.role as 'user' | 'assistant',
                            content: String(m.content || ''),
                        }));
                    try {
                        const result = await runSkillCreatorAgentLoop({
                            nativeChat: config?.nativeChat,
                            baseUrl,
                            apiKey,
                            modelName: config?.modelName || effectiveChatModel,
                            userText: apiUserText,
                            transcript,
                            existingSkills: getSavedSkills().map((item) => ({
                                name: item.name,
                                description: item.description,
                            })),
                            history,
                            signal: controller.signal,
                            webSearchEnabled: (codexSend || supportsWebSearchForModel(effectiveChatModel)) && chatWebSearchEnabled,
                            reasoningEffort: codexSend ? chatReasoningEffort : resolveReasoningEffortForModel(
                                effectiveChatModel,
                                chatReasoningEffort,
                                config?.modelName || effectiveChatModel,
                            ),
                            onCodexUsage: (codexUsage) => patchAssistantAgentMessage({ codexUsage }),
                            onOpenRouterInfo: (openRouterReply) => patchAssistantAgentMessage({ openRouterReply }),
                            onReasoning: (agentReasoning) => patchAssistantAgentMessage({ agentReasoning }),
                            onTextDraft: (content) => patchAssistantAgentMessage({ content, contentFolded: false }),
                            onStatus: (detail) => patchAssistantAgentMessage({
                                agentStatus: 'thinking',
                                agentStatusDetail: detail,
                            }),
                        });
                        commitLiveMessageToState({
                            ...liveMsg,
                            content: result.content,
                            skillCreatorQuestions: result.questions,
                            skillArtifact: result.artifact,
                            agentStatus: result.questions ? 'waiting_choice' : 'done',
                            agentStatusDetail: result.questions ? '等待选择方向' : undefined,
                            agentEndedAt: Date.now(),
                        });
                        if (!result.questions) notifyCompletion();
                    } catch (skillErr) {
                        if (skillErr instanceof DOMException && skillErr.name === 'AbortError') {
                            commitLiveMessageToState({
                                ...liveMsg,
                                agentStatus: 'done',
                                agentEndedAt: Date.now(),
                            });
                            return;
                        }
                        throw skillErr;
                    }
                    return;
                }

                if (chatPanelMode === 'agent') {
                    if (config.chatCapabilities?.tools === false) throw new Error('当前模型未启用工具调用，请先使用普通对话；验证工具能力后可在模型配置中启用');
                    const targetBridge = canvasChatAgentBridgeRef?.current;
                    if (!targetBridge) throw new Error('画布 Agent 未就绪，请稍候再试');
                    const assertOwner = () => {
                        if (controller.signal.aborted || !ownsDocument() || canvasChatAgentBridgeRef?.current !== targetBridge) {
                            throw new DOMException('画布已切换，本轮操作已停止', 'AbortError');
                        }
                    };
                    const bridge: CanvasChatAgentBridge = {
                        getState: () => { assertOwner(); return targetBridge.getState(); },
                        getCapabilities: () => { assertOwner(); return targetBridge.getCapabilities(); },
                        executeAction: (action) => { assertOwner(); return targetBridge.executeAction(action); },
                        resolveVisionAssets: targetBridge.resolveVisionAssets ? (ids) => { assertOwner(); return targetBridge.resolveVisionAssets!(ids); } : undefined,
                        setRedesignDirectionGate: targetBridge.setRedesignDirectionGate ? (value) => { assertOwner(); targetBridge.setRedesignDirectionGate!(value); } : undefined,
                        isRedesignDirectionGateActive: targetBridge.isRedesignDirectionGateActive ? () => { assertOwner(); return targetBridge.isRedesignDirectionGateActive!(); } : undefined,
                    };
                    clearTimeout(timeoutId);
                    liveProductionRun = beginProductionRun({
                        goal: apiUserText,
                        state: bridge.getState(),
                        existing: liveProductionRun,
                        reuseActive: isChatAgentContinuationText(content),
                    });
                    if (liveCreativeProject) {
                        liveProductionRun = syncProductionRunFromCreativeProject(
                            liveProductionRun,
                            liveCreativeProject,
                        );
                    }
                    publishProductionRun(liveProductionRun);
                    saveProductionRunCheckpoint({
                        run: liveProductionRun,
                        sessionId: validSession.id,
                        canvasStateVersion: bridge.getState().stateVersion,
                    });
                    patchAssistantAgentMessage({
                        agentStatus: 'thinking',
                        toolSteps: [],
                        agentReasoning: undefined,
                        agentPendingStep: undefined,
                        agentStatusDetail: undefined,
                        agentMindTrace: [],
                        agentStartedAt: Date.now(),
                        agentEndedAt: undefined,
                        appliedSkillId: activeAgentSkill?.id,
                        appliedSkillName: activeAgentSkill?.name,
                        agentMindCollapsed: true,
                        agentProductionRun: liveProductionRun,
                    });

                    if (chatAgentImageAssetsRef) {
                        chatAgentImageAssetsRef.current = isolatePetImageGen
                            ? collectChatImageAssetsForAgent([], storedFiles, { preferLatestHistory: false })
                            : collectChatImageAssetsForAgent(
                                currentSessionWithUserMsg.messages,
                                storedFiles,
                                // 智能生产使用启动时的画布参考，不能被聊天旧附件覆盖。
                                { preferLatestHistory: options?.canvasReferenceNodeIds === undefined },
                            );
                    }
                    if (chatAgentImageAssetCursorRef) {
                        chatAgentImageAssetCursorRef.current = 0;
                    }
                    if (chatAgentLayoutRef && !isChatAgentContinuationText(content)) {
                        resetCanvasAgentAutoLayout(chatAgentLayoutRef.current);
                    }

                    const userParts: CanvasChatAgentUserPart[] = currentContent
                        .map((part) => {
                            if (part.type === 'text' && part.text) {
                                return { type: 'text' as const, text: part.text };
                            }
                            if (part.type === 'image_url' && part.image_url?.url) {
                                return { type: 'image_url' as const, image_url: { url: part.image_url.url } };
                            }
                            return null;
                        })
                        .filter((part): part is CanvasChatAgentUserPart => part != null);

                    const historyForAgent = isolatePetImageGen
                        ? []
                        : slimHistoryMessagesForAgentApi(
                            recentMessagesForAgent
                                .filter(
                                    (m) => m.id !== aiMsgId && (m.role === 'user' || m.role === 'assistant'),
                                )
                                .map((m) => ({
                                    id: m.id,
                                    role: m.role,
                                    content:
                                        m.role === 'user'
                                            ? composeChatApiMessageContent(m.content, m.quotedFrom)
                                            : m.content,
                                    files: m.files,
                                    toolSteps: m.toolSteps,
                                    agentStatus: m.agentStatus,
                                    agentPendingChoice: m.agentPendingChoice,
                                })),
                        );

                    let agentRunResult: Awaited<ReturnType<typeof runCanvasChatAgentLoop>> | undefined;
                    let nextContextLog: string | undefined;
                    let nextReferencePool = currentSessionWithUserMsg.agentReferencePool;
                    try {
                        if (chatAgentSessionCreatedGenNodeIdsRef) {
                            chatAgentSessionCreatedGenNodeIdsRef.current.clear();
                            if (isChatAgentContinuationText(content)) {
                                const resumeCheckpoint = loadProductionRunCheckpoint(bridge.getState().projectId);
                                for (const id of resumeCheckpoint?.nodeIdContext.createdGenNodeIds ?? []) {
                                    chatAgentSessionCreatedGenNodeIdsRef.current.add(id);
                                }
                            }
                        }
                        if (chatAgentForceNewGenImageRef) {
                            chatAgentForceNewGenImageRef.current =
                                isolatePetImageGen || detectChatAgentCreativeIntent(apiUserText) === 'redesign';
                        }
                        if (!isolatePetImageGen) {
                            await ensureLocalFileSkillIndex().catch(() => undefined);
                        }
                        const hydratedActiveSkill = isolatePetImageGen
                            ? null
                            : await hydrateSkillLibraryItem(activeAgentSkill);
                        const liveAvailableSkills = isolatePetImageGen
                            ? []
                            : [
                                  ...getSavedSkills().map((s) => ({ id: s.id, name: s.name, content: s.content })),
                                  ...(hydratedActiveSkill && isLocalFileSkillId(hydratedActiveSkill.id)
                                      ? [hydratedActiveSkill]
                                      : []),
                              ];
                        const liveSkillCatalog = isolatePetImageGen
                            ? []
                            : [
                                  ...getSavedSkills().slice(0, 12).map((s) => ({
                                      id: s.id,
                                      name: s.name,
                                      summary: s.content.replace(/\s+/g, ' ').slice(0, 80),
                                  })),
                                  ...getLocalFileSkillIndex().slice(0, LOCAL_FILE_SKILL_CATALOG_LIMIT).map((entry) => ({
                                      id: entry.id,
                                      name: entry.name,
                                      summary: `${entry.category} · 本地浏览`,
                                  })),
                              ];
                        agentRunResult = await runCanvasChatAgentLoop({
                            companionInstructions,
                            omitCanvasPromptContext: isolatePetImageGen,
                            bridge,
                            baseUrl,
                            apiKey,
                            modelName: config?.modelName || effectiveChatModel,
                            userText: apiUserText,
                            userParts: userParts.length > 0 ? userParts : undefined,
                            historyMessages: historyForAgent,
                            historyLimit: isolatePetImageGen
                                ? 0
                                : officialPrefixChat
                                    ? Number.MAX_SAFE_INTEGER
                                    : Math.max(historyMessageCount, AGENT_HISTORY_LIMIT),
                            genPrefs: chatAgentGenPrefs,
                            skillHints: isolatePetImageGen ? [] : liveSkillCatalog.map((s) => `${s.name}：${s.summary}`),
                            skillCatalog: liveSkillCatalog,
                            availableSkills: liveAvailableSkills,
                            activeSkill: isolatePetImageGen ? null : hydratedActiveSkill,
                            creativeProject: isolatePetImageGen ? null : currentSessionWithUserMsg.agentCreativeProject,
                            productionScope: isolatePetImageGen ? undefined : liveProductionRun?.scope,
                            canvasReferenceNodeIds: isolatePetImageGen ? undefined : options?.canvasReferenceNodeIds,
                            chatImageAssets: chatAgentImageAssetsRef?.current ?? [],
                            contextLog: isolatePetImageGen ? undefined : currentSessionWithUserMsg.agentContextLog,
                            referencePool: isolatePetImageGen ? undefined : currentSessionWithUserMsg.agentReferencePool,
                            memorySessionId: isolatePetImageGen ? undefined : validSession.id,
                            apiProtocol: effectiveApiProtocol,
                            nativeChat: config?.nativeChat,
                            webSearchEnabled:
                                chatWebSearchEnabled &&
                                (codexSend || supportsWebSearchForModel(effectiveChatModel, config?.modelName)),
                            reasoningEffort: codexSend ? chatReasoningEffort : resolveReasoningEffortForModel(
                                effectiveChatModel,
                                chatReasoningEffort,
                                config?.modelName || effectiveChatModel,
                            ),
                            fileWorkspaceRoot:
                                resolveLocalSkillRootPath(
                                    validSession.id,
                                    currentSessionWithUserMsg.localSkillRootPath,
                                ) || loadLastLocalSkillRoot() || undefined,
                            signal: controller.signal,
                            callbacks: {
                                onStatus: (status, detail) => {
                                    const choiceStillOpen = (choice?: ChatMessage['agentPendingChoice'] | null) => Boolean(
                                        choice
                                        && !choice.resolvedChoiceId
                                        && ((choice.choices?.length ?? 0) > 0 || (choice.questions?.length ?? 0) > 0),
                                    );
                                    if (liveProductionRun) {
                                        if (status === 'waiting_choice') {
                                            liveProductionRun = updateProductionRunStatus(
                                                liveProductionRun,
                                                'waiting_approval',
                                                detail || '等待用户批准',
                                            );
                                        } else if (status === 'executing') {
                                            liveProductionRun = updateProductionRunStatus(
                                                liveProductionRun,
                                                'running',
                                                detail || '正在执行生产操作',
                                            );
                                        }
                                        const openChoice = agentUiPending.pendingChoice || liveMsg.agentPendingChoice;
                                        pushLiveMessage({
                                            ...liveMsg,
                                            agentProductionRun: liveProductionRun,
                                            ...(choiceStillOpen(openChoice)
                                                ? { agentPendingChoice: openChoice, agentStatus: 'waiting_choice' as const }
                                                : {}),
                                        });
                                    }
                                    const keepChoice = choiceStillOpen(agentUiPending.pendingChoice)
                                        || choiceStillOpen(liveMsg.agentPendingChoice);
                                    agentUiPending.status = keepChoice && status !== 'done' && status !== 'waiting_choice'
                                        ? 'waiting_choice'
                                        : status;
                                    if (detail === undefined) agentUiPending.clearStatusDetail = true;
                                    else {
                                        agentUiPending.clearStatusDetail = false;
                                        agentUiPending.statusDetail = detail || undefined;
                                    }
                                    if (status === 'done') agentUiPending.clearPendingStep = true;
                                    const urgent = status === 'done' || status === 'waiting_choice';
                                    scheduleAgentUiFlush(urgent);
                                    if (status === 'done' || status === 'waiting_choice') {
                                        try {
                                            window.dispatchEvent(
                                                new CustomEvent('canvasAgentTaskSettled', {
                                                    detail: { status },
                                                }),
                                            );
                                        } catch {
                                            /* ignore */
                                        }
                                    }
                                },
                                onCodexUsage: (codexUsage) => patchAssistantAgentMessage({ codexUsage }),
                                onOpenRouterInfo: (openRouterReply) => patchAssistantAgentMessage({ openRouterReply }),
                                onReasoning: (text) => {
                                    agentUiPending.reasoningChunks.push(text);
                                    scheduleAgentUiFlush();
                                },
                                onTextDraft: (text) => {
                                    const draft = text.trim();
                                    if (!draft) return;
                                    agentUiPending.textDraft = draft;
                                    scheduleAgentUiFlush();
                                },
                                onMindTrace: (item) => {
                                    const prev = agentUiPending.mindById.get(item.id);
                                    agentUiPending.mindById.set(item.id, prev ? { ...prev, ...item } : item);
                                    scheduleAgentUiFlush();
                                },
                                onToolStepStart: (step) => {
                                    agentUiPending.pendingStep = step;
                                    agentUiPending.clearPendingStep = false;
                                    agentUiPending.statusDetail = step.summary;
                                    agentUiPending.clearStatusDetail = false;
                                    scheduleAgentUiFlush();
                                },
                                onToolStep: (step) => {
                                    if (liveProductionRun) {
                                        liveProductionRun = recordProductionToolStep(
                                            liveProductionRun,
                                            step,
                                            bridge.getState().stateVersion,
                                        );
                                        publishProductionRun(liveProductionRun);
                                        saveProductionRunCheckpoint({
                                            run: liveProductionRun,
                                            sessionId: validSession.id,
                                            canvasStateVersion: bridge.getState().stateVersion,
                                        });
                                        pushLiveMessage({ ...liveMsg, agentProductionRun: liveProductionRun });
                                    }
                                    agentUiPending.toolSteps.push(step);
                                    agentUiPending.clearPendingStep = true;
                                    scheduleAgentUiFlush();
                                },
                                onTextUpdate: (text) => {
                                    flushAgentUiNow();
                                    const finalText = text.trim();
                                    const m = liveMsg;
                                    const plan = m.agentPlanContent?.trim() || '';
                                    const pendingConfirm =
                                        messageHasPendingAgentConfirmation(plan) ||
                                        messageHasPendingAgentConfirmation(m.content || '');
                                    const trivialDone =
                                        !finalText || finalText === '已完成。';

                                    if (trivialDone && pendingConfirm) {
                                        pushLiveMessage({
                                            ...m,
                                            content: plan || m.content,
                                            contentFolded: false,
                                            agentStatus: 'waiting_choice',
                                            agentPendingChoice: undefined,
                                            agentPendingStep: undefined,
                                            agentStatusDetail: undefined,
                                        });
                                        return;
                                    }

                                    let content = finalText;
                                    if (
                                        plan &&
                                        finalText &&
                                        finalText !== plan &&
                                        !finalText.startsWith(plan)
                                    ) {
                                        content = `${plan}\n\n---\n\n${finalText}`;
                                    } else if (trivialDone && plan) {
                                        content = plan;
                                    }

                                    pushLiveMessage({
                                        ...m,
                                        content,
                                        contentFolded: false,
                                        agentStatus: 'done',
                                        agentPendingChoice: undefined,
                                        agentPendingStep: undefined,
                                        agentStatusDetail: undefined,
                                        agentEndedAt: m.agentEndedAt || Date.now(),
                                        agentMindCollapsed: true,
                                    });
                                },
                                onCreativeProjectUpdate: (project) => {
                                    liveCreativeProject = project;
                                    if (liveProductionRun) {
                                        liveProductionRun = syncProductionRunFromCreativeProject(
                                            liveProductionRun,
                                            project,
                                        );
                                    }
                                    pushLiveMessage({
                                        ...liveMsg,
                                        agentCreativeProject: project,
                                        agentProductionRun: liveProductionRun,
                                    });
                                },
                                onReferencePoolUpdate: (pool) => {
                                    nextReferencePool = pool;
                                    setChatSessions((sessions) => sessions.map((session) => (
                                        session.id === targetChatId
                                            ? { ...session, agentReferencePool: pool }
                                            : session
                                    )));
                                },
                                onUserChoice: (request: AgentUserChoiceRequest) =>
                                    new Promise<string>((resolve, reject) => {
                                        if (controller.signal.aborted) {
                                            reject(new DOMException('Aborted', 'AbortError'));
                                            return;
                                        }
                                        const onAbort = () => {
                                            choiceResolverBySessionRef.current.delete(validSession.id);
                                            reject(new DOMException('Aborted', 'AbortError'));
                                        };
                                        agentUiPending.status = 'waiting_choice';
                                        agentUiPending.pendingChoice = {
                                            toolCallId: request.toolCallId,
                                            question: request.question,
                                            choices: request.choices,
                                            choiceType: request.choiceType,
                                            questions: request.questions,
                                        };
                                        agentUiPending.clearPendingChoice = false;
                                        agentUiPending.statusDetail = request.question;
                                        agentUiPending.clearStatusDetail = false;
                                        if (liveProductionRun) {
                                            liveProductionRun = requestProductionApproval(liveProductionRun, request);
                                            pushLiveMessage({
                                                ...liveMsg,
                                                agentProductionRun: liveProductionRun,
                                                agentStatus: 'waiting_choice',
                                                agentPendingChoice: agentUiPending.pendingChoice,
                                                agentStatusDetail: request.question,
                                            });
                                        }
                                        controller.signal.addEventListener('abort', onAbort, { once: true });
                                        choiceResolverBySessionRef.current.set(validSession.id, (choiceId: string) => {
                                            controller.signal.removeEventListener('abort', onAbort);
                                            if (liveProductionRun) {
                                                liveProductionRun = resolveProductionApproval(
                                                    liveProductionRun,
                                                    request.toolCallId,
                                                    choiceId,
                                                );
                                            }
                                            pushLiveMessage({
                                                ...liveMsg,
                                                ...(liveProductionRun ? { agentProductionRun: liveProductionRun } : {}),
                                                agentStatus: 'thinking',
                                                agentPendingChoice: liveMsg.agentPendingChoice
                                                    ? {
                                                        ...liveMsg.agentPendingChoice,
                                                        resolvedChoiceId: choiceId,
                                                    }
                                                    : liveMsg.agentPendingChoice,
                                            });
                                            resolve(choiceId);
                                        });
                                        scheduleAgentUiFlush(true);
                                    }),
                            },
                        });
                        flushAgentUiNow();
                    } catch (agentErr) {
                        flushAgentUiNow();
                        if (agentErr instanceof Error && agentErr.name === 'AbortError') {
                            if (liveProductionRun) {
                                liveProductionRun = updateProductionRunStatus(
                                    liveProductionRun,
                                    'paused',
                                    '用户暂停了生产任务',
                                );
                            }
                            commitLiveMessageToState(
                                freezeStoppedAgentMessage({
                                    ...liveMsg,
                                    agentProductionRun: liveProductionRun,
                                }, '已取消。'),
                                liveProductionRun ? { agentProductionRun: liveProductionRun } : undefined,
                            );
                            choiceResolverBySessionRef.current.delete(validSession.id);
                            return;
                        }
                        if (liveProductionRun) {
                            liveProductionRun = updateProductionRunStatus(
                                { ...liveProductionRun, lastError: agentErr instanceof Error ? agentErr.message : '执行失败' },
                                'failed',
                                agentErr instanceof Error ? agentErr.message : '执行失败',
                            );
                            pushLiveMessage({ ...liveMsg, agentProductionRun: liveProductionRun });
                        }
                        throw agentErr;
                    } finally {
                        if (agentUiFlushTimer) {
                            clearTimeout(agentUiFlushTimer);
                            agentUiFlushTimer = null;
                        }
                        if (chatAgentForceNewGenImageRef) {
                            chatAgentForceNewGenImageRef.current = false;
                        }
                        if (chatAgentSessionCreatedGenNodeIdsRef) {
                            chatAgentSessionCreatedGenNodeIdsRef.current.clear();
                        }
                        bridge.setRedesignDirectionGate?.(false);
                        // 会话上下文日志：把本轮主体/风格锚点、最近成品、已确认选择沉淀到会话级 md，
                        // 下一轮启动时注入系统提示，让“再参考这个画面做类似的”不再丢失主体与风格。
                        nextContextLog = buildChatAgentContextLog({
                            userText: apiUserText,
                            toolSteps: agentRunResult?.toolSteps ?? liveMsg.toolSteps ?? [],
                            confirmedChoices: agentRunResult?.runContext.userChoices ?? [],
                            attachmentNames: (chatAgentImageAssetsRef?.current ?? [])
                                .map((asset) => asset.name || '')
                                .filter(Boolean),
                            previousLog: currentSessionWithUserMsg.agentContextLog,
                            standingBrief: agentRunResult?.runContext.standingBrief,
                        });
                        if (agentRunResult?.runContext.referencePool) {
                            nextReferencePool = agentRunResult.runContext.referencePool;
                        }
                    }
                    if (liveProductionRun) {
                        liveProductionRun = reconcileProductionRunPermission(liveProductionRun);
                    }
                    if (agentRunResult && liveProductionRun) {
                        liveProductionRun = finalizeProductionRun({
                            run: liveProductionRun,
                            runContext: agentRunResult.runContext,
                            project: liveCreativeProject,
                        });
                        publishProductionRun(liveProductionRun);
                        saveProductionRunCheckpoint({
                            run: liveProductionRun,
                            sessionId: validSession.id,
                            canvasStateVersion: bridge.getState().stateVersion,
                        });
                        pushLiveMessage({ ...liveMsg, agentProductionRun: liveProductionRun });
                    }
                    commitLiveMessageToState(liveMsg, {
                        agentCreativeProject: liveCreativeProject,
                        agentProductionRun: liveProductionRun,
                        ...(nextContextLog ? { agentContextLog: nextContextLog } : {}),
                        ...(nextReferencePool ? { agentReferencePool: nextReferencePool } : {}),
                    });
                    if (agentRunResult?.runContext.completion.status === 'verified') {
                        notifyCompletion(agentRunResult.runContext.executionSummary?.submittedNodeIds);
                    }
                    return;
                }

                if (chatPanelMode === 'local-skill' || skillFolderRoot) {
                    const rootPath = skillFolderRoot || resolveLocalSkillRootPath(
                        validSession.id,
                        currentSessionWithUserMsg.localSkillRootPath,
                    );
                    if (!rootPath) throw new Error('请先选择本地 Skill 目录');
                    void ensureLocalSkillAssetProtocolScope(rootPath).catch((err) => {
                        console.warn('[localSkill] asset scope:', err);
                    });
                    clearTimeout(timeoutId);
                    const folderName =
                        rootPath.replace(/\\/g, '/').split('/').filter(Boolean).pop() || 'Local Skill';
                    patchAssistantAgentMessage({
                        agentStatus: 'thinking',
                        toolSteps: [],
                        agentReasoning: undefined,
                        agentPendingStep: undefined,
                        agentStatusDetail: undefined,
                        agentMindTrace: [],
                        agentStartedAt: Date.now(),
                        agentEndedAt: undefined,
                        appliedSkillName: folderName,
                        agentMindCollapsed: false,
                        localSkillEdits: [],
                    });

                    const userParts: CanvasChatAgentUserPart[] = currentContent
                        .map((part) => {
                            if (part.type === 'text' && part.text) {
                                return { type: 'text' as const, text: part.text };
                            }
                            if (part.type === 'image_url' && part.image_url?.url) {
                                return { type: 'image_url' as const, image_url: { url: part.image_url.url } };
                            }
                            return null;
                        })
                        .filter((part): part is CanvasChatAgentUserPart => part != null);

                    const historyForLocal = recentMessagesForAgent
                        .filter((m) => m.id !== aiMsgId && (m.role === 'user' || m.role === 'assistant'))
                        .map((m) => ({
                            ...m,
                            content:
                                m.role === 'user'
                                    ? composeChatApiMessageContent(m.content, m.quotedFrom)
                                    : m.content,
                        }));

                    const localEdits: ChatLocalSkillFileEdit[] = [];
                    let localTaskCompleted = false;
                    let localContextLog: string | undefined;
                    try {
                        const localResult = await runLocalSkillAgentLoop({
                            companionInstructions: skillFolderRoot
                                ? [companionInstructions, SKILL_PACKAGE_FOLDER_PROMPT].filter(Boolean).join('\n\n')
                                : companionInstructions,
                            rootPath,
                            baseUrl,
                            apiKey,
                            modelId: config?.id || effectiveChatModel,
                            modelName: config?.modelName || effectiveChatModel,
                            userText: apiUserText,
                            userParts: userParts.length > 0 ? userParts : undefined,
                            historyMessages: historyForLocal,
                            contextLog: currentSessionWithUserMsg.agentContextLog,
                            memorySessionId: validSession.id,
                            apiProtocol: effectiveApiProtocol,
                            nativeChat: config?.nativeChat,
                            modelCapabilities: config?.chatCapabilities,
                            channelGroups: config?.channelGroups,
                            webSearchEnabled:
                                chatWebSearchEnabled &&
                                (codexSend || supportsWebSearchForModel(effectiveChatModel, config?.modelName)),
                            reasoningEffort: codexSend ? chatReasoningEffort : resolveReasoningEffortForModel(
                                effectiveChatModel,
                                chatReasoningEffort,
                                config?.modelName || effectiveChatModel,
                            ),
                            permission: localSkillPermissionRef.current,
                            skillId: agentWorkspaceSourceId(rootPath),
                            projectId: canvasChatAgentBridgeRef?.current?.getState().projectId ?? null,
                            executeCanvasAction: async ({ action, payload }) => {
                                if (!ownsDocument()) throw new Error('画布已切换，本轮工具不能操作其他画布');
                                const canvasBridge = canvasChatAgentBridgeRef?.current;
                                if (!canvasBridge) {
                                    return { ok: false, error: '画布未连接', summary: '画布未连接' };
                                }
                                try {
                                    const result = await canvasBridge.executeAction({ action, payload });
                                    return {
                                        ok: result.ok !== false,
                                        error: result.error,
                                        summary: result.ok === false
                                            ? (result.error || '画布操作失败')
                                            : (result.hint || action),
                                        content: result,
                                    };
                                } catch (error) {
                                    const message = error instanceof Error ? error.message : String(error);
                                    return { ok: false, error: message, summary: message };
                                }
                            },
                            readCanvasNode: (nodeId) => {
                                const node = canvasChatAgentBridgeRef?.current?.getState().nodes.find((item) => item.id === nodeId);
                                if (!node) return { status: 'missing' as const };
                                if (node.isGenerating) return { status: 'generating' as const };
                                if (node.errorMsg) return { status: 'failed' as const, error: String(node.errorMsg) };
                                if (node.hasOutput) return { status: 'ready' as const };
                                return { status: 'generating' as const };
                            },
                            signal: controller.signal,
                            callbacks: {
                                onStatus: (status, detail) => {
                                    agentUiPending.status = status;
                                    if (detail === undefined) agentUiPending.clearStatusDetail = true;
                                    else {
                                        agentUiPending.clearStatusDetail = false;
                                        agentUiPending.statusDetail = detail || undefined;
                                    }
                                    if (status === 'done') agentUiPending.clearPendingStep = true;
                                    scheduleAgentUiFlush(status === 'done' || status === 'waiting_choice');
                                },
                                onCodexUsage: (codexUsage) => patchAssistantAgentMessage({ codexUsage }),
                                onOpenRouterInfo: (openRouterReply) => patchAssistantAgentMessage({ openRouterReply }),
                                onReasoning: (text) => {
                                    agentUiPending.reasoningChunks.push(text);
                                    scheduleAgentUiFlush();
                                },
                                onTextDraft: (text) => {
                                    const draft = text.trim();
                                    if (!draft) return;
                                    agentUiPending.textDraft = draft;
                                    scheduleAgentUiFlush();
                                },
                                onMindTrace: (item) => {
                                    const prev = agentUiPending.mindById.get(item.id);
                                    agentUiPending.mindById.set(item.id, prev ? { ...prev, ...item } : item);
                                    scheduleAgentUiFlush();
                                },
                                onToolStepStart: (step) => {
                                    agentUiPending.pendingStep = step;
                                    agentUiPending.clearPendingStep = false;
                                    agentUiPending.statusDetail = step.summary;
                                    agentUiPending.clearStatusDetail = false;
                                    scheduleAgentUiFlush();
                                },
                                onToolStep: (step) => {
                                    agentUiPending.toolSteps.push(step);
                                    agentUiPending.clearPendingStep = true;
                                    scheduleAgentUiFlush();
                                },
                                onFileEdit: (edit) => {
                                    localEdits.push(edit);
                                    pushLiveMessage({
                                        ...liveMsg,
                                        localSkillEdits: [...localEdits],
                                    });
                                },
                                onContextLogUpdate: (log) => {
                                    localContextLog = log;
                                },
                                onTextUpdate: (text) => {
                                    flushAgentUiNow();
                                    pushLiveMessage({
                                        ...liveMsg,
                                        content: text.trim() || liveMsg.content,
                                        contentFolded: false,
                                        agentStatus: 'done',
                                        agentPendingChoice: undefined,
                                        agentPendingStep: undefined,
                                        agentStatusDetail: undefined,
                                        agentEndedAt: liveMsg.agentEndedAt || Date.now(),
                                        agentMindCollapsed: true,
                                        localSkillEdits: [...localEdits],
                                    });
                                },
                                onUserChoice: (request) =>
                                    new Promise<string>((resolve, reject) => {
                                        if (controller.signal.aborted) {
                                            reject(new DOMException('Aborted', 'AbortError'));
                                            return;
                                        }
                                        const onAbort = () => {
                                            choiceResolverBySessionRef.current.delete(validSession.id);
                                            reject(new DOMException('Aborted', 'AbortError'));
                                        };
                                        controller.signal.addEventListener('abort', onAbort, { once: true });
                                        choiceResolverBySessionRef.current.set(validSession.id, (choiceId: string) => {
                                            controller.signal.removeEventListener('abort', onAbort);
                                            resolve(choiceId);
                                        });
                                        agentUiPending.status = 'waiting_choice';
                                        agentUiPending.pendingChoice = {
                                            toolCallId: request.toolCallId,
                                            question: request.question,
                                            choices: request.choices,
                                            choiceType: request.choiceType,
                                            questions: request.questions,
                                        };
                                        agentUiPending.clearPendingChoice = false;
                                        agentUiPending.statusDetail = request.question;
                                        agentUiPending.clearStatusDetail = false;
                                        scheduleAgentUiFlush(true);
                                    }),
                            },
                        });
                        flushAgentUiNow();
                        localContextLog = localResult.contextLog || localContextLog;
                        localTaskCompleted = ['completed', 'answered'].includes(localResult.outcome || 'completed');
                        if (localResult.edits.length > localEdits.length) {
                            localEdits.splice(0, localEdits.length, ...localResult.edits);
                        }
                    } catch (localErr) {
                        if (localErr instanceof DOMException && localErr.name === 'AbortError') {
                            commitLiveMessageToState(
                                freezeStoppedAgentMessage(
                                    { ...liveMsg, localSkillEdits: [...localEdits] },
                                ),
                            );
                            choiceResolverBySessionRef.current.delete(validSession.id);
                            return;
                        }
                        throw localErr;
                    } finally {
                        if (agentUiFlushTimer) {
                            clearTimeout(agentUiFlushTimer);
                            agentUiFlushTimer = null;
                        }
                    }
                    const skillArtifact = skillFolderRoot
                        ? await readSkillPackageArtifact(rootPath, localEdits)
                        : undefined;
                    commitLiveMessageToState(
                        { ...liveMsg, localSkillEdits: [...localEdits], ...(skillArtifact ? { skillArtifact } : {}) },
                        localContextLog ? { agentContextLog: localContextLog } : undefined,
                    );
                    if (localTaskCompleted) notifyCompletion();
                    return;
                }

                if (antigravity) {
                    const { message } = await completeAntigravityHarnessTurn({
                        modelName: effectiveChatModel, messages: apiMessages, tools: [], signal: controller.signal,
                        onStreamDelta: delta => updateAssistantMessageContent(delta.content),
                    });
                    commitLiveMessageToState({ ...liveMsg, content: message.content, agentStatus: 'done', agentEndedAt: Date.now() });
                    if (message.content.trim()) notifyCompletion();
                    return;
                }
                const canUseWebSearch =
                    chatWebSearchEnabled &&
                    (codexSend || supportsWebSearchForModel(effectiveChatModel, config?.modelName));
                const hasAttachments = currentFiles.length > 0;
                const userChoseResponses = effectiveApiProtocol === 'responses';
                // 显式 Responses；或 Chat 模式下「联网且无附件」走旧自动 Responses 路径
                const shouldUseResponsesApi =
                    !isOpenRouterModel(effectiveChatModel) &&
                    !officialMimoChat &&
                    !config?.nativeChat &&
                    !isJevChatModel(config?.modelName) &&
                    !isJevChatModel(effectiveChatModel) &&
                    (userChoseResponses || (canUseWebSearch && !hasAttachments));
                const modelNameForApi = config?.modelName || 'gemini-3-pro-preview';
                const reasoningEffortForApi = resolveReasoningEffortForModel(
                    effectiveChatModel,
                    chatReasoningEffort,
                    modelNameForApi,
                );
                const useGeminiOfficial =
                    chatGeminiApiFormat === 'gemini-official' &&
                    !config?.nativeChat &&
                    !isOpenRouterModel(effectiveChatModel) &&
                    isGeminiChatModel(effectiveChatModel, modelNameForApi);

                const consumeChatSseResponse = async (
                    response: Response,
                    mode: 'chat' | 'responses',
                ) => {
                    if (!response.body) {
                        console.log('【Chat】ReadableStream 不可用，使用 JSON 解析...');
                        const data = await response.json();
                        recordCreatorResponseUsage(response, readAgentToolUsage(data.response || data));
                        readOpenRouterInfo(data.response || data);
                        const aiContent =
                            mode === 'responses'
                                ? extractResponsesText(data)
                                : data.choices?.[0]?.message?.content || '';
                        if (!aiContent) throw new Error('AI 未返回有效内容');
                        updateAssistantMessageContent(aiContent);
                        const officialUsage = officialMimoChat
                            ? parseMimoOfficialUsage(data?.usage)
                            : officialDeepSeekChat
                                ? parseDeepSeekOfficialUsage(data?.usage)
                                : null;
                        commitLiveMessageToState(
                            liveMsg,
                            officialUsage ? { officialContextUsage: officialUsage } : undefined,
                        );
                        return;
                    }

                    console.log(
                        `【Chat】开始接收流式响应（${mode === 'responses' ? 'Responses' : 'Chat Completions'}）...`,
                    );
                    const reader = response.body.getReader();
                    const decoder = new TextDecoder('utf-8');
                    let fullContent = '';
                    let buffer = '';
                    let isStreamingFormat = true;
                    let rawText = '';
                    let pendingStreamContent = '';
                    let lastUsage: {
                        prompt_cache_hit_tokens?: number;
                        prompt_cache_miss_tokens?: number;
                        prompt_tokens?: number;
                        prompt_tokens_details?: { cached_tokens?: number };
                    } | null = null;
                    let streamFlushTimer: ReturnType<typeof setTimeout> | null = null;
                    const flushStreamContent = () => {
                        streamFlushTimer = null;
                        if (!pendingStreamContent) return;
                        updateAssistantMessageContent(pendingStreamContent);
                    };
                    const scheduleStreamContentUpdate = (nextContent: string) => {
                        pendingStreamContent = nextContent;
                        if (streamFlushTimer != null) return;
                        streamFlushTimer = setTimeout(flushStreamContent, 80);
                    };
                    const flushStreamContentNow = () => {
                        if (streamFlushTimer != null) {
                            clearTimeout(streamFlushTimer);
                            streamFlushTimer = null;
                        }
                        if (pendingStreamContent) {
                            updateAssistantMessageContent(pendingStreamContent);
                        }
                    };

                    const extractChatDelta = (chunkData: any): string => {
                        if (mode === 'responses') {
                            return extractResponsesStreamTextDelta(chunkData);
                        }
                        if (chunkData.choices?.[0]?.delta?.content) {
                            return chunkData.choices[0].delta.content;
                        }
                        if (chunkData.choices?.[0]?.text) return chunkData.choices[0].text;
                        if (chunkData.delta?.content) return chunkData.delta.content;
                        if (chunkData.content) return chunkData.content;
                        return '';
                    };

                    try {
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;

                            const chunk = decoder.decode(value, { stream: true });
                            buffer += chunk;
                            if (!fullContent) rawText += chunk;

                            const lines = buffer.split('\n');
                            buffer = lines.pop() || '';

                            for (const line of lines) {
                                const trimmedLine = line.trim();
                                if (!trimmedLine || trimmedLine === 'data: [DONE]') continue;

                                if (trimmedLine.startsWith('data: ')) {
                                    try {
                                        const jsonStr = trimmedLine.slice(6);
                                        if (jsonStr === '[DONE]') continue;
                                        const chunkData = JSON.parse(jsonStr);
                                        recordCreatorResponseUsage(response, readAgentToolUsage(chunkData.response || chunkData));
                                        readOpenRouterInfo(chunkData.response || chunkData);
                                        if (chunkData?.usage) lastUsage = chunkData.usage;
                                        const delta = extractChatDelta(chunkData);
                                        if (delta) {
                                            const merged =
                                                mode === 'responses'
                                                    ? mergeResponsesStreamText(fullContent, delta)
                                                    : fullContent + delta;
                                            if (merged !== fullContent) {
                                                fullContent = merged;
                                                if (rawText) rawText = '';
                                                scheduleStreamContentUpdate(fullContent);
                                            }
                                        }
                                    } catch {
                                        /* 忽略单行解析错误 */
                                    }
                                } else if (isStreamingFormat && !trimmedLine.startsWith(':')) {
                                    isStreamingFormat = false;
                                }
                            }
                        }

                        if (buffer.trim() && buffer.trim().startsWith('data: ') && buffer.trim() !== 'data: [DONE]') {
                            try {
                                const chunkData = JSON.parse(buffer.trim().slice(6));
                                recordCreatorResponseUsage(response, readAgentToolUsage(chunkData.response || chunkData));
                                readOpenRouterInfo(chunkData.response || chunkData);
                                if (chunkData?.usage) lastUsage = chunkData.usage;
                                const delta = extractChatDelta(chunkData);
                                if (delta) {
                                    const merged =
                                        mode === 'responses'
                                            ? mergeResponsesStreamText(fullContent, delta)
                                            : fullContent + delta;
                                    if (merged !== fullContent) {
                                        fullContent = merged;
                                        scheduleStreamContentUpdate(fullContent);
                                    }
                                }
                            } catch { /* 忽略 */ }
                        }
                    } finally {
                        reader.releaseLock();
                        flushStreamContentNow();
                    }

                    console.log(`【Chat】流式响应完成，共接收 ${fullContent.length} 字符`);
                    const officialUsage = officialMimoChat
                        ? parseMimoOfficialUsage(lastUsage)
                        : officialDeepSeekChat
                            ? parseDeepSeekOfficialUsage(lastUsage)
                            : null;
                    const cachedTokens = lastUsage?.prompt_tokens_details?.cached_tokens;
                    if (
                        lastUsage &&
                        (lastUsage.prompt_cache_hit_tokens != null ||
                            lastUsage.prompt_cache_miss_tokens != null ||
                            cachedTokens != null)
                    ) {
                        console.log(
                            `【Chat】上下文缓存 hit=${lastUsage.prompt_cache_hit_tokens ?? cachedTokens ?? 0} miss=${lastUsage.prompt_cache_miss_tokens ?? 0} prompt=${lastUsage.prompt_tokens ?? 0}`,
                        );
                    }

                    if (!fullContent && rawText.trim()) {
                        console.log('【Chat】SSE 未解析到内容，尝试 JSON 降级解析...');
                        try {
                            const data = JSON.parse(rawText);
                            recordCreatorResponseUsage(response, readAgentToolUsage(data.response || data));
                            readOpenRouterInfo(data.response || data);
                            const aiContent =
                                mode === 'responses'
                                    ? extractResponsesText(data)
                                    : data.choices?.[0]?.message?.content
                                        || data.content || data.text
                                        || (typeof data.message === 'string' ? data.message : data.message?.content)
                                        || data.data?.choices?.[0]?.message?.content
                                        || data.data?.content || data.data?.text || null;
                            if (aiContent) fullContent = aiContent;
                        } catch {
                            console.warn('【Chat】JSON 降级解析也失败');
                        }
                    }

                    if (fullContent) {
                        const finalized =
                            mode === 'responses' ? collapseExactDuplicatedText(fullContent) : fullContent;
                        updateAssistantMessageContent(finalized);
                    } else {
                        throw new Error('AI 未返回有效内容');
                    }
                    // 流结束：把 store 里的活消息一次性落回 React state，并清空 store。
                    commitLiveMessageToState(
                        liveMsg,
                        officialUsage ? { officialContextUsage: officialUsage } : undefined,
                    );

                    // 流式结束：立即释放 MB 级临时字符串（rawText/buffer 由闭包持有到发送函数结束）
                    rawText = '';
                    buffer = '';
                    fullContent = '';
                };

                if (useGeminiOfficial) {
                    const geminiMessages = snapshotChatApiMessagesForSend(apiMessages) as AgentChatMessage[];
                    scrubChatApiMessageInlineImages(apiMessages);
                    try {
                        apiMessages.length = 0;
                    } catch {
                        /* ignore */
                    }
                    console.log(`【Chat】使用 Gemini 官方格式，model=${modelNameForApi}`);
                    const response = await postAgentChatRequest({
                        format: 'gemini-official',
                        baseUrl,
                        apiKey,
                        modelName: modelNameForApi,
                        modelId: config?.id || effectiveChatModel,
                        messages: geminiMessages,
                        signal: controller.signal,
                        stream: true,
                        reasoningEffort: reasoningEffortForApi,
                    });
                    if (!response.ok) {
                        const errText = await response.text();
                        clearTimeout(timeoutId);
                        throw new Error(errText || `API 错误: ${response.status}`);
                    }
                    clearTimeout(timeoutId);
                    let pendingGeminiText = '';
                    let geminiFlushTimer: ReturnType<typeof setTimeout> | null = null;
                    const flushGeminiText = () => {
                        geminiFlushTimer = null;
                        if (pendingGeminiText) updateAssistantMessageContent(pendingGeminiText);
                    };
                    const aiContent = await readAgentChatStream({
                        response,
                        format: 'gemini-official',
                        onDelta: (text) => {
                            pendingGeminiText = text;
                            if (geminiFlushTimer != null) return;
                            geminiFlushTimer = setTimeout(flushGeminiText, 80);
                        },
                        logPrefix: '【Chat】',
                    });
                    if (geminiFlushTimer != null) {
                        clearTimeout(geminiFlushTimer);
                        geminiFlushTimer = null;
                    }
                    if (!aiContent.trim()) throw new Error('AI 未返回有效内容');
                    updateAssistantMessageContent(aiContent);
                    commitLiveMessageToState(liveMsg);
                    notifyCompletion();
                    return;
                }

                if (shouldUseResponsesApi) {
                    const responsesInput = convertChatMessagesToResponsesInput(apiMessages);
                    const withWebSearchTools = canUseWebSearch;
                    console.log(
                        `【Chat】使用 Responses API${withWebSearchTools ? '（联网）' : ''}，model=${modelNameForApi}`,
                    );

                    const postResponses = async (opts: {
                        toolType?: 'web_search_preview' | 'web_search' | null;
                        stream: boolean;
                    }) => {
                        const bodyObj =
                            opts.toolType
                                ? buildResponsesWebSearchBody(
                                      modelNameForApi,
                                      responsesInput,
                                      opts.toolType,
                                      { stream: opts.stream, reasoningEffort: reasoningEffortForApi, baseUrl, modelId: config?.id },
                                  )
                                : buildResponsesBody({
                                      modelName: modelNameForApi,
                                      baseUrl,
                                      modelId: config?.id,
                                      input: responsesInput,
                                      stream: opts.stream,
                                      reasoningEffort: reasoningEffortForApi,
                                  });
                        return fetchWithTauriProxy(resolveOpenAiCompatResponsesUrl(baseUrl), {
                            method: 'POST',
                            headers: appendRequestHeaders({
                                ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                                'Content-Type': 'application/json',
                                ...newApiGroupHeaders(resolveProviderChatGroup(baseUrl, config?.channelGroups, modelNameForApi)),
                            }, config?.requestHeaders),
                            body: JSON.stringify(withNewApiModelGroup({ ...bodyObj, ...(localChatOutputLimit(config, baseUrl) ? { max_output_tokens: localChatOutputLimit(config, baseUrl) } : {}) }, resolveProviderChatGroup(baseUrl, config?.channelGroups, modelNameForApi))),
                            signal: controller.signal,
                        });
                    };

                    scrubChatApiMessageInlineImages(apiMessages);
                    // 注意：responsesInput 含图片引用，重试/降级路径仍要用它，须在所有请求完成后释放。
                    // apiMessages 的 data: 图已 scrub 且不再被引用，数组结构可提前清空，让 base64 尽早可回收
                    try {
                        apiMessages.length = 0;
                    } catch {
                        /* ignore */
                    }

                    let response = await postResponses({
                        toolType: withWebSearchTools ? 'web_search_preview' : null,
                        stream: true,
                    });

                    if (!response.ok) {
                        let errText = await response.text();
                        if (
                            withWebSearchTools &&
                            shouldRetryWithLegacyWebSearchTool(response.status, errText)
                        ) {
                            console.warn('【Chat】网关不识别 web_search_preview，重试 web_search...');
                            response = await postResponses({ toolType: 'web_search', stream: true });
                            if (!response.ok) errText = await response.text();
                        }

                        // 流式不被支持时，降级非流式 Responses
                        if (
                            !response.ok &&
                            (errText.toLowerCase().includes('stream') || response.status === 400)
                        ) {
                            console.warn('【Chat】Responses 流式失败，尝试非流式...');
                            response = await postResponses({
                                toolType: withWebSearchTools ? 'web_search_preview' : null,
                                stream: false,
                            });
                            if (!response.ok) {
                                errText = await response.text();
                                if (
                                    withWebSearchTools &&
                                    shouldRetryWithLegacyWebSearchTool(response.status, errText)
                                ) {
                                    response = await postResponses({
                                        toolType: 'web_search',
                                        stream: false,
                                    });
                                    if (!response.ok) errText = await response.text();
                                }
                            }
                        }

                        if (!response.ok) {
                            console.error('【Chat】Responses API 错误响应:', response.status, errText);
                            // 仅「Chat 协议下自动联网」路径才回退 chat/completions；用户显式选 Responses 则报错
                            if (
                                !userChoseResponses &&
                                withWebSearchTools &&
                                isResponsesWebSearchUnsupportedError(response.status, errText)
                            ) {
                                console.warn('【Chat】当前网关不支持联网工具，自动回退到 chat/completions');
                            } else if (
                                userChoseResponses &&
                                withWebSearchTools &&
                                isResponsesWebSearchUnsupportedError(response.status, errText)
                            ) {
                                console.warn('【Chat】联网工具不可用，Responses 改为无工具重试...');
                                response = await postResponses({ toolType: null, stream: true });
                                if (!response.ok) {
                                    errText = await response.text();
                                    response = await postResponses({ toolType: null, stream: false });
                                    if (!response.ok) {
                                        errText = await response.text();
                                        clearTimeout(timeoutId);
                                        throw new Error(errText || `API 错误: ${response.status}`);
                                    }
                                }
                            } else {
                                clearTimeout(timeoutId);
                                throw new Error(errText || `API 错误: ${response.status}`);
                            }
                        }
                    }

                    if (response.ok) {
                        clearTimeout(timeoutId);
                        const contentType = (response.headers.get('content-type') || '').toLowerCase();
                        const looksJson =
                            contentType.includes('application/json') &&
                            !contentType.includes('text/event-stream');
                        if (looksJson) {
                            const data = await response.json();
                            const aiContent = extractResponsesText(data);
                            recordCreatorResponseUsage(response, readAgentToolUsage(data.response || data));
                            readOpenRouterInfo(data);
                            if (!aiContent) throw new Error('AI 未返回有效内容');
                            updateAssistantMessageContent(aiContent);
                            commitLiveMessageToState(liveMsg);
                        } else {
                            await consumeChatSseResponse(response, 'responses');
                        }
                        notifyCompletion();
                        return;
                    }
                }

                const payloadMessages = officialMimoChat
                    ? toMimoOfficialMessages(apiMessages)
                    : snapshotChatApiMessagesForSend(apiMessages);
                const chatPayload = applyReasoningEffortToChatCompletionsBody(
                    {
                        model: modelNameForApi,
                        messages: payloadMessages,
                        stream: true,
                    },
                    reasoningEffortForApi,
                    { modelId: config?.id || effectiveChatModel, baseUrl, webSearchEnabled: canUseWebSearch },
                ) as Record<string, unknown>;
                const payloadMessageCount = Array.isArray(chatPayload.messages)
                    ? chatPayload.messages.length
                    : 0;
                console.log(`【Chat】请求 messages: ${payloadMessageCount} 条`, officialMimoChat ? '小米格式' : '');
                if (payloadMessageCount === 0) {
                    throw new Error('消息内容为空，未发送请求');
                }
                // 先固定一份独立 messages，再清 apiMessages，避免 JSON.stringify 读到空数组
                scrubChatApiMessageInlineImages(apiMessages);
                try {
                    apiMessages.length = 0;
                } catch {
                    /* ignore */
                }

                const openRouterChat = isOpenRouterModel(config?.id || effectiveChatModel);
                const soonOpenRouterChat = openRouterChat && isSoonStudioOpenRouterSend();
                const postChatCompletions = (body: Record<string, unknown>) => {
                    const localLimit = localChatOutputLimit(config, baseUrl);
                    if (localLimit) body = { ...body, max_tokens: localLimit };
                    const groupValue = soonOpenRouterChat ? undefined : (typeof body.group === 'string' ? body.group : undefined);
                    const endpoint = soonOpenRouterChat
                        ? resolveOpenRouterSoonChatCompletionsUrl()
                        : resolveOpenAiCompatChatCompletionsUrl(baseUrl);
                    const url = groupValue
                        ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}group=${encodeURIComponent(groupValue)}`
                        : endpoint;
                    const bodyJson = JSON.stringify(body);
                    return fetchNativeChatOrCompatible(url, {
                        method: 'POST',
                        headers: appendRequestHeaders({
                            ...(officialMimoChat
                                ? mimoOfficialAuthHeaders(apiKey)
                                : {
                                    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                                    'Content-Type': 'application/json',
                                    ...(openRouterChat ? { Accept: 'text/event-stream, application/json' } : {}),
                                }),
                            ...(soonOpenRouterChat ? openRouterSoonChatHeaders(modelNameForApi) : newApiGroupHeaders(groupValue)),
                        }, config?.requestHeaders),
                        body: bodyJson,
                        signal: controller.signal
                    }, officialMimoChat ? undefined : config?.nativeChat, openRouterChat);
                };
                const isCustomProvider = Boolean(config?.isCustom || config?.apiProviderId);
                let group = soonOpenRouterChat ? undefined : resolveProviderChatGroup(baseUrl, config?.channelGroups, modelNameForApi);
                let stream = true;
                let response = await postChatCompletions(withNewApiModelGroup({ ...chatPayload, stream }, group));
                let lastStatus = response.status;
                let lastError = '';

                for (let attempt = 0; attempt < 3 && !response.ok; attempt++) {
                    lastStatus = response.status;
                    lastError = await response.text();
                    console.error('【Chat】API 错误响应:', lastStatus, lastError);
                    if (openRouterChat) break;
                    const suggestedGroup = pickNewApiModelGroup(readSupportedModelGroupsFromError(lastError));
                    if (suggestedGroup && suggestedGroup !== group) {
                        group = suggestedGroup;
                    } else if (stream) {
                        stream = false;
                        if (!group) group = suggestedGroup || resolveProviderChatGroup(baseUrl, ['origin']);
                    } else {
                        break;
                    }
                    response = await postChatCompletions(withNewApiModelGroup({ ...chatPayload, stream }, group));
                }

                if (!response.ok) {
                    if (!lastError) lastError = await response.text();
                    throw new Error(formatCustomProviderAuthError(lastStatus || response.status, lastError, isCustomProvider));
                }

                clearTimeout(timeoutId);

                await consumeChatSseResponse(response, 'chat');
                notifyCompletion();
            } catch (fetchError) {
                clearTimeout(timeoutId);
                const isAbort = fetchError instanceof Error && fetchError.name === 'AbortError';
                const isUserCancel = isAbort && controller.signal.reason === CHAT_SEND_USER_CANCEL;
                if (isUserCancel) {
                    commitLiveMessageToState(freezeStoppedAgentMessage(liveMsg));
                    return;
                }
                // 移除占位消息，添加错误消息
                setChatSessions(prev => prev.map(s =>
                    s.id === validSession.id
                        ? { ...s, messages: s.messages.filter(m => m.id !== aiMsgId) }
                        : s
                ));
                if (isAbort) {
                    throw new Error('请求超时（30分钟），请检查网络连接');
                }
                throw fetchError;
            }
        } catch (error) {
            console.error('【Chat】发送消息失败:', error);
            const errorMessage = error instanceof Error ? error.message : '发送失败，请重试';
            if (!targetChatId) {
                toastError(errorMessage);
                return;
            }
            const errorMsg = {
                id: generateId(),
                role: 'assistant' as const,
                content: `${CHAT_ERROR_MESSAGE_PREFIX} ${errorMessage}`,
                modelId: effectiveChatModel,
                timestamp: Date.now(),
            };
            setChatSessions(prev => prev.map(s =>
                s.id === targetChatId
                    ? { ...s, messages: [...s.messages, errorMsg] }
                    : s
            ));
        } finally {
            // 【修复】确保发送状态被重置，同时重置 ref 和 state
            console.log('【Chat】消息发送完成，重置发送状态');
            // 取消→重发竞态：仅当本 run 仍是当前 run 时才清空共享状态，
            // 避免旧 run 收尾把新 run 的 abort 句柄 / 发送标志 / 流式 store 一起清掉。
            if (abortBySessionRef.current.get(runSessionId) === runController) {
                abortBySessionRef.current.delete(runSessionId);
                sendingSessionIdsRef.current.delete(runSessionId);
                bumpSendingSessionIds();
                setLiveStreamMessage(null, runSessionId);
                choiceResolverBySessionRef.current.delete(runSessionId);
            } else if (!runController && !abortBySessionRef.current.has(runSessionId)) {
                sendingSessionIdsRef.current.delete(runSessionId);
                bumpSendingSessionIds();
            }
        }
    }, [currentChatId, canvasScopeId, canvasDocument, commitChatSessionsWithActive, loadChatSessionsFromStorage, composerChoice, chatModel, localSkillChatModel, chatPlatformGroup, localSkillPlatformGroup, chatWebSearchEnabled, chatApiProtocol, chatGeminiApiFormat, chatReasoningEffort, chatUseAliyunOss, chatOssImageBase64, apiConfigs, globalApiKey, historyMessageCount, chatPanelMode, chatAgentGenPrefs, setChatAgentGenPrefs, agentSkillHints, activeAgentSkill, canvasChatAgentBridgeRef, ensureChatSessionsLoaded, setChatSessions, bumpSendingSessionIds]);

    const resendChatMessage = useCallback(async (errorMessageId: string) => {
        if (sendingSessionIdsRef.current.has(currentChatId)) {
            console.warn('【Chat】当前对话正在发送中，请稍候...');
            return;
        }

        const activeChatSessions = await ensureChatSessionsLoaded();
        const validSession = activeChatSessions.find((s) => s.id === currentChatId);
        if (!validSession) return;

        const errorIdx = validSession.messages.findIndex((m) => m.id === errorMessageId);
        if (errorIdx <= 0) return;

        const errorMsg = validSession.messages[errorIdx];
        if (!isChatErrorMessage(errorMsg)) return;

        const userMsg = validSession.messages[errorIdx - 1];
        if (userMsg.role !== 'user') return;

        const historyMessages = validSession.messages.filter((m) => m.id !== errorMessageId);

        await sendChatMessage(userMsg.content, {
            filesOverride: userMsg.files || [],
            skipUserMessageAppend: true,
            historyMessagesOverride: historyMessages,
            removeErrorMessageId: errorMessageId,
            userMessageId: userMsg.id,
        });
    }, [currentChatId, ensureChatSessionsLoaded, sendChatMessage]);

    const cancelChatSend = useCallback(() => {
        const runSessionId = currentChatId;
        abortBySessionRef.current.get(runSessionId)?.abort(CHAT_SEND_USER_CANCEL);
        choiceResolverBySessionRef.current.delete(runSessionId);
        sendingSessionIdsRef.current.delete(runSessionId);
        bumpSendingSessionIds();
        const live = getLiveStreamMessage(runSessionId);
        const liveForRun = live?.message;
        setLiveStreamMessage(null, runSessionId);
        setChatSessions((prev) =>
            prev.map((s) => {
                if (s.id !== runSessionId) return s;
                const messages = [...s.messages];
                let pausedProductionRun = s.agentProductionRun;
                for (let i = messages.length - 1; i >= 0; i -= 1) {
                    const msg = messages[i];
                    if (msg.role !== 'assistant') continue;
                    const merged = liveForRun && liveForRun.id === msg.id ? { ...msg, ...liveForRun } : msg;
                    const isInFlight =
                        merged.agentStatus === 'thinking' ||
                        merged.agentStatus === 'executing' ||
                        merged.agentStatus === 'waiting_choice' ||
                        (merged.agentStatus !== 'done' && !merged.content?.trim()) ||
                        Boolean(liveForRun && liveForRun.id === msg.id);
                    if (!isInFlight) continue;
                    if (merged.agentProductionRun) {
                        pausedProductionRun = updateProductionRunStatus(
                            {
                                ...merged.agentProductionRun,
                                pendingToolCalls: loadProductionRunCheckpoint(
                                    merged.agentProductionRun.projectId,
                                )?.pendingToolCalls ?? merged.agentProductionRun.pendingToolCalls,
                            },
                            'paused',
                            '用户暂停了生产任务',
                        );
                        publishProductionRun(pausedProductionRun);
                        pauseProductionQueue({ runId: pausedProductionRun.id });
                        saveProductionRunCheckpoint({
                            run: pausedProductionRun,
                            sessionId: runSessionId,
                        });
                    }
                    messages[i] = freezeStoppedAgentMessage({
                        ...merged,
                        agentProductionRun: pausedProductionRun,
                    });
                    break;
                }
                return { ...s, messages, agentProductionRun: pausedProductionRun };
            }),
        );
    }, [currentChatId, setChatSessions, bumpSendingSessionIds]);

    const startSkillCreatorFromChat = useCallback(() => {
        const session =
            latestChatSessionsRef.current.find((s) => s.id === currentChatIdRef.current) ||
            latestChatSessionsRef.current.find(ownsCanvasSession);
        const hasHistory = Boolean(
            session?.messages.some((m) => String(m.content || '').trim() && !isSkillCreatePrompt(m.content)),
        );
        if (!hasHistory) {
            toastError('请先开始对话');
            return;
        }
        if (chatPanelMode !== 'skill') setChatPanelMode('skill');
        void sendChatMessage(SKILL_CREATE_PROMPT);
    }, [chatPanelMode, sendChatMessage, setChatPanelMode]);

    useEffect(() => {
        const requestedRunMatchesCurrentSession = (runId: string) => {
            if (!runId) return true;
            const sessions = fullChatSessionsRef.current.length > 0
                ? fullChatSessionsRef.current
                : latestChatSessionsRef.current;
            const session = sessions.find((item) => item.id === currentChatIdRef.current);
            if (!session) return false;
            return session.agentProductionRun?.id === runId || session.messages.some(
                (message) => message.agentProductionRun?.id === runId,
            );
        };
        const onPause = (event: Event) => {
            const runId = String((event as CustomEvent<{ runId?: string }>).detail?.runId || '').trim();
            if (!requestedRunMatchesCurrentSession(runId)) return;
            cancelChatSend();
        };
        const onResume = (event: Event) => {
            const runId = String((event as CustomEvent<{ runId?: string }>).detail?.runId || '').trim();
            if (!requestedRunMatchesCurrentSession(runId)) return;
            if (runId) resumeProductionQueue({ runId });
            const prompt = '继续';
            setIsChatOpen(true);
            if (chatPanelMode !== 'agent') {
                setChatPanelMode('agent');
                setChatComposerInput(prompt);
                return;
            }
            void sendChatMessage(prompt);
        };
        window.addEventListener('productionRunPauseRequested', onPause);
        window.addEventListener('productionRunResumeRequested', onResume);
        const onRecipeRun = (event: Event) => {
            const detail = (event as CustomEvent<{ brief?: string; canvasReferenceNodeIds?: string[] }>).detail;
            const brief = String(detail?.brief || '').trim();
            const canvasReferenceNodeIds = detail?.canvasReferenceNodeIds;
            if (!brief) return;
            setIsChatOpen(true);
            if (chatPanelMode !== 'agent') {
                pendingProductionRecipeBriefRef.current = { brief, canvasReferenceNodeIds };
                setChatPanelMode('agent');
                setChatComposerInput(brief);
                return;
            }
            void sendChatMessage(brief, { canvasReferenceNodeIds, filesOverride: [] });
        };
        window.addEventListener('productionRecipeRunRequested', onRecipeRun);
        return () => {
            window.removeEventListener('productionRunPauseRequested', onPause);
            window.removeEventListener('productionRunResumeRequested', onResume);
            window.removeEventListener('productionRecipeRunRequested', onRecipeRun);
        };
    }, [cancelChatSend, chatPanelMode, sendChatMessage, setChatPanelMode]);

    useEffect(() => {
        if (chatPanelMode !== 'agent') return;
        const pending = pendingProductionRecipeBriefRef.current;
        if (!pending) return;
        pendingProductionRecipeBriefRef.current = null;
        setChatComposerInput('');
        void sendChatMessage(pending.brief, { canvasReferenceNodeIds: pending.canvasReferenceNodeIds, filesOverride: [] });
    }, [chatPanelMode, sendChatMessage]);

    const setLocalSkillPermission = useCallback((mode: LocalSkillPermissionMode) => {
        saveLocalSkillPermission(mode);
        setLocalSkillPermissionState(mode);
        const sessionId = currentChatIdRef.current;
        setChatSessions((prev) => {
            const next = prev.map((s) =>
                s.id === sessionId ? { ...s, localSkillPermission: mode } : s,
            );
            void flushChatSessionsToStorage(next);
            return next;
        });
    }, [flushChatSessionsToStorage, setChatSessions]);

    const bindLocalSkillRoot = useCallback(async () => {
        const path = await pickLocalSkillDirectory();
        if (!path) return;
        try {
            await ensureLocalSkillWorkspaceDirectory(path);
        } catch (error) {
            alert(error instanceof Error ? error.message : tUi('无法创建工作区文件夹'));
            return;
        }
        const sessionId = currentChatIdRef.current;
        saveLocalSkillRootForSession(sessionId, path);
        void ensureLocalSkillAssetProtocolScope(path).catch((err) => {
            console.warn('[localSkill] asset scope:', err);
        });
        setChatSessions((prev) => {
            const next = prev.map((s) =>
                s.id === sessionId ? { ...s, localSkillRootPath: path, mode: s.mode ?? 'local-skill' } : s,
            );
            syncLocalSkillWorkspaceDisk(next, path);
            void flushChatSessionsToStorage(next);
            return next;
        });
    }, [flushChatSessionsToStorage, setChatSessions]);

    const undoLocalSkillEdit = useCallback(
        async (messageId: string, undoId: string) => {
            try {
                await undoLocalSkillWrite(undoId);
                const current = fullChatSessionsRef.current.find((s) => s.id === currentChatIdRef.current);
                const currentEdits =
                    current?.messages.find((m) => m.id === messageId)?.localSkillEdits || [];
                patchChatMessage(messageId, {
                    localSkillEdits: currentEdits.map((edit) =>
                        edit.undoId === undoId ? { ...edit, undone: true } : edit,
                    ),
                });
            } catch (error) {
                alert(error instanceof Error ? tUi(error.message) : tUi(String(error)));
            }
        },
        [patchChatMessage],
    );

    const reviewLocalSkillFile = useCallback(async (absPath: string) => {
        try {
            await revealLocalSkillPath(absPath);
        } catch (error) {
            alert(error instanceof Error ? tUi(error.message) : tUi(String(error)));
        }
    }, []);

    const setOwnedChatSessions: Dispatch<SetStateAction<ChatSession[]>> = useCallback(value => {
        setChatSessions(all => {
            const owned = all.filter(ownsCanvasSession);
            const next = typeof value === 'function' ? value(owned) : value;
            return [...all.filter(session => !ownsCanvasSession(session)), ...markTeachingRecords(next, all).filter(ownsCanvasSession)];
        });
    }, [setChatSessions, canvasScopeId]);

    return {
        // 状态
        chatSessions: chatSessions.filter(ownsCanvasSession),
        setChatSessions: setOwnedChatSessions,
        currentChatId,
        setCurrentChatId: selectChatSession,
        setIsChatOpen,
        chatWidth,
        setChatWidth,
        chatFontSize,
        setChatFontSize,
        chatModel: displayedChatModel,
        setChatModel,
        chatPlatformGroup,
        setChatPlatformGroup,
        localSkillChatModel: displayedLocalSkillChatModel,
        setLocalSkillChatModel,
        localSkillPlatformGroup,
        setLocalSkillPlatformGroup,
        chatWebSearchEnabled,
        setChatWebSearchEnabled,
        chatApiProtocol: selectedChatProtocol,
        setChatApiProtocol,
        chatGeminiApiFormat,
        setChatGeminiApiFormat,
        chatReasoningEffort,
        setChatReasoningEffort,
        chatUseAliyunOss,
        setChatUseAliyunOss,
        chatOssImageBase64,
        setChatOssImageBase64,
        isChatSending,
        sendingChatSessionIds: sendingSessionIds,
        isResizingChat,
        setIsResizingChat,
        historyMessageCount,
        setHistoryMessageCount,
        chatPanelMode,
        setChatPanelMode,
        chatAgentGenPrefs,
        setChatAgentGenPrefs,
        resolveAgentChoice,
        patchChatMessage,
        activeAgentSkill,
        bindLocalSkillRoot,
        addLocalSkillWorkspace,
        openLocalSkillWorkspace,
        removeLocalSkillWorkspace,
        localSkillWorkspaces,
        localSkillPermission,
        setLocalSkillPermission,
        undoLocalSkillEdit,
        reviewLocalSkillFile,
        // 方法
        deleteChatSession,
        deleteChatMessages,
        createNewChat,
        renameChatSession,
        sendChatMessage,
        startSkillCreatorFromChat,
        cancelChatSend,
        resendChatMessage,
        appendLocalChatMessage,
        handleChatResizeStart,
        // 当前模式下的会话列表
        sessionsForCurrentMode,
        // 历史下拉：全部模式会话
        chatSessionsForHistory,
        chatSessionLastTsById,
        selectChatSession,
    };
};
