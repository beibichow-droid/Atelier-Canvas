import { fetchNativeChatOrCompatible, type NativeChatConfig } from '../features/apiAccess/nativeChatTransport';
import { isGoogleOfficialUrl } from '../config/googleOfficialModels';
import { isCanvasNodeCreationOnlyRequest, runCanvasNodeCreation } from './canvasChatAgentNodeCreation';
/**
 * Chat 侧栏 Agent：工具循环 + 生成偏好 + 人机选择 + 执行后校验
 */
import type { CanvasAgentCapabilities } from '../config/canvasAgentCapabilities';
import {
    CODEX_CREATABLE_NODE_TYPES,
    LOCAL_BRIDGE_ACTION_WHITELIST,
    getCanvasAgentConnectionRule,
} from '../config/canvasAgentCapabilities';
import type { CanvasAgentAction } from '../app/canvasDoodle';
import type { CanvasNode, ChatAgentStatus, ChatAgentToolStep, ChatMessage, ChatAgentMindTraceItem, ChatAgentGenerationReceipt, ChatAgentReferencePoolItem } from '../types';
import type { SafeCanvasAgentState } from '../utils/canvasAgentBridgeState';
import type { CanvasAgentImageDesign, CanvasAgentImageRevision } from '../utils/canvasAgentImageDesign';
import { queryCanvasAgentState } from '../utils/canvasAgentStateQuery';
import { planAgentConnectionReconcile } from '../utils/canvasAgentConnectionReconcile';
import { isNodeGeneratingVisualActive } from '../utils/canvasNodeGeneratingVisual';
import {
    buildCanvasTruthShortfallRepair,
    capBatchActionsToGenerationQuota,
    resolveAgentExpectedGenCount,
} from '../utils/canvasAgentTruthCheck';
import {
    applyChatAgentGenPrefsToPayload,
    buildChatAgentNodePrefsPatch,
    describeChatAgentBackgroundDirective,
    summarizeChatAgentGenPrefs,
    type ChatAgentAskMode,
    type ChatAgentGenPrefs,
} from '../utils/chatAgentGenPrefs';
import {
    isIntelligentAgentRatio,
    listAgentRatioCandidates,
    pickSourceSizeFromCanvasNodes,
    resolveAgentGenerationRatio,
    shouldAskAgentRatio,
} from '../utils/chatAgentRatioResolve';
import {
    applyAskModeToIntent,
    applyAskModeToModelSelection,
    attachResolvedAutoModel,
    capabilitiesOfCanvasModel,
    costTierOfCanvasModel,
    formatCanvasAgentModelSelectionBlock,
    selectCanvasAgentModel,
    shouldForceInquireGate,
    shouldRejectInquiryForAskMode,
} from '../utils/chatAgentAutoModelSelect';
import {
    canvasAgentProcessingStepLabels,
    clampAskChoices,
    decideCanvasAgentAsk,
    filterCanvasAgentToolCalls,
    formatCanvasAgentLlmControlBlock,
    formatAgentDeliverablePlanNudge,
    formatInquireGateNudge,
    resolveCanvasAgentToolChoice,
    resolveCanvasAgentVendorControl,
    agentModelCanViewImages,
    shouldRetryAgentCompletionForVendor,
    type CanvasAgentAskDecision,
} from '../utils/chatAgentLlmControl';
import {
    collectResolvedAxesFromBrief,
    ensureAskEscapeHatch,
    formatAskRejectionInstruction,
    formatConstraintSourceRule,
    isSystemAskChoiceType,
    isAskNothingLeftToAsk,
    qualifyCanvasAgentAsk,
    renderAlreadyDecidedBlock,
    renderReferenceContractBlock,
    type CanvasAgentResolvedAxis,
} from '../utils/chatAgentAskQualify';
import { announceAgentWork, uniquifyAgentTaskKey } from '../utils/chatAgentVoice';
import {
    buildAgentFastImageTask,
    inferAgentFastGenNodeName,
    isCompiledAskFeedback,
    resolveAgentSuitePages,
    resolveReferenceAwareSubject,
    resolveAgentFastGenCount,
    stripAskConfirmationCopy,
} from '../utils/chatAgentAskEngine';
import type { ChatAgentImageAssetHint } from '../utils/codexImageBridge';
import { snapshotFromTodoWriteArgs } from '../utils/chatAgentTaskSnapshot';
import { collectAgentGenerationReceipts, formatQiaodoumayiGenerationBody, hintsToReferenceAssets } from '../utils/chatAgentGenerationPresentation';
import type { AgentTaskSnapshot } from '../utils/taskProgress.util';
import { isQdmCliEnabledForWrites, formatQdmCliCommand } from '../utils/qdmCli';
import type { SavedSkillItem } from '../config/savedSkills';
import {
    messageHasPendingAgentConfirmation,
    messageLooksLikePendingUserInquiry,
    inferAgentInquiryChoiceType,
    isChatAgentContinuationText,
    extractLetterAskChoices,
} from '../utils/chatAgentQuickReplies';
import {
    detectBatchTaskIntent,
    detectStyleSubjectMultiRefIntent,
    formatCanvasAgentTurnDemandBlock,
    harvestAnalyzedDeliverableCount,
    parseConfirmedGenerationCount,
    parseFollowUpSpokenCount,
    isAgentUserSelectionText,
    isOpenStyleChangeRequest,
    isVagueQualityFeedback,
    needsAgentSetPlanning,
    parseDeliverableSuites,
    parseGenerationQuantity,
    type ChatAgentCreativeIntent,
} from '../utils/chatAgentCreativeIntent';
import {
    buildChatAgentReferencePlanPrompt,
    finalizeChatAgentGenerationPrompt,
    isChatAgentPassThroughUserPrompt,
    resolveChatAgentReferencePlan,
    stripChatAgentInternalReferenceInstructions,
    stripChatAgentReasoningMarkup,
    type ChatAgentReferencePlan,
    type ChatAgentReferenceRole,
} from '../utils/chatAgentReferenceSemantics';
import {
    collectConnectableReferenceLinks,
    isStylePlusPerSubjectLayout,
    pickAutoConnectReferenceLinks,
} from '../utils/canvasAgentReferenceAutoConnect';
import {
    isWriteCanvasToolAllowed,
    resolveChatAgentIntent,
    type ChatAgentAskPolicy,
    type ChatAgentIntent,
    type ChatAgentLoopMode,
    type ChatAgentTaskClass,
} from '../utils/chatAgentIntent';
import {
    formatThinkingContractBlock,
    VIDEO_CLIP_GUIDE,
} from '../utils/chatAgentThinkingContract';
import {
    buildAnalyzeCanvasImagesVisionPrompt,
    buildAttachedReferenceLookPrompt,
    buildDirectionResolvedExecuteNudge,
    buildPixelFactsInjectionMessage,
    buildPixelLookaheadSystemPrompt,
    shouldAllowAnotherReferenceLook,
    buildPixelLookaheadUserPrompt,
    extractReferenceSemanticLabels,
    extractReferenceVisualRouting,
    selectVisuallyAdoptedReferenceIndexes,
    agentSafeDisplayName,
    stripAgentProductLeak,
    generationPromptReusesPixelFacts,
    isPixelLookaheadReport,
    isReferencePromptAnalysisDump,
    isReferencePromptTemplateBoilerplate,
    normalizeAnalyzeComparisonMode,
    PIXEL_GROUNDED_STYLE_RULE,
    REFERENCE_PROMPT_SYNTHESIS_RULE,
} from '../utils/chatAgentVisionAnalysis';
import { ensureStandingReferences, healCanvasAgentImageReferences, promoteGenImageRefsToRevision } from '../utils/canvasAgentImageRequest';
import {
    extractStandingBrief,
    formatStandingBriefBlock,
    mergeStandingBrief,
    parseStandingBriefFromLog,
    type ChatAgentStandingBrief,
} from '../utils/chatAgentStandingBrief';
import {
    formatReferencePoolPrompt,
    groundPromptWithReferencePool,
    isGenericCanvasNodeName,
    markReferencePoolConsumed,
    pickReferencePoolSubject,
    upsertChatAgentReferencePool,
} from '../utils/chatAgentReferencePool';
import { isCodexChatModel, type CodexChatUsage } from '../utils/codexChat';
import { isAntigravityModel } from '../config/antigravityModels';
import { completeAntigravityHarnessTurn } from './antigravityChat';
import { completeCodexAgentTurn } from './codexAgentCompletion';
import { consumeOpenAiAgentToolCompletionStream } from '../utils/chatCompletionStream';
import { isOpenRouterUrl } from '../config/openRouterModels';
import { isOpenAiOfficialUrl } from '../config/openAiOfficialModels';
import { mergeOpenRouterReplyInfo, type OpenRouterReplyInfo } from '../utils/openRouterResponse';
import {
    buildResponsesBody,
    convertAgentMessagesToResponsesInput,
    convertChatToolsToResponsesTools,
    stripUnsupportedChatToolSchema,
    type ChatApiProtocol,
} from '../utils/webSearchChat';
import { applyReasoningEffortToChatCompletionsBody, usesMimoOfficialThinking, type ReasoningEffort } from '../utils/reasoningEffort';
import {
    resolveOpenAiCompatChatCompletionsUrl,
    resolveOpenAiCompatResponsesUrl,
} from '../utils/deepseekOfficial';
import { isMimoOfficialUrl, mimoOfficialAuthHeaders } from '../utils/mimoOfficial';
import {
    type AgentNodeIdContext,
    createAgentNodeIdContext,
    findAgentNodeIdByName,
    rememberAgentNodePrompt,
    resolveAgentPayloadNodeIds,
    updateAgentNodeIdContext,
} from '../utils/canvasAgentNodeIdResolve';
import { resolveCanvasAgentActionPayload, resolveCanvasAgentNodePrompt } from '../utils/canvasAgentActionEnvelope';
import { PLATFORM_GROUP_AUTO } from '../utils/platformGroupTokens';
import {
    isGptImage2OfficialSizeUiModel,
    normalizeGptImage2Resolution,
} from '../utils/gptImage2OfficialSize';
import {
    CHAT_API_IMAGE_COMPRESS_DEFAULTS,
    canInlineOssPublicUrlForUnfetchableChat,
    chatPrefersInlineImagesForBaseUrl,
    resolveAgentImageUrlForApi,
} from '../utils/agentAliyunOssMedia';
import { scrubChatApiMessageInlineImages } from '../utils/chatLocalMedia';
import { isCanvasLocalCacheMode } from '../utils/canvasStorageMode';
import {
    approveCreativeProject,
    clampCreativeProjectGenerationQuantity,
    continueCreativeProjectAfterSubmit,
    createCreativeProjectFromPlan,
    isCreativeGenerationTask,
    isOpenCreativeProductionTask,
    markCreativeProjectTaskSubmitted,
    normalizeCreativeProject,
    syncCreativeProjectWithCanvas,
    updateCreativeProjectTask,
    type ChatAgentCreativeProject,
} from '../utils/chatAgentCreativeProject';
import { buildChatAgentMemoryFilesPromptParts } from '../utils/chatAgentMemoryFiles';
import { composeCanvasChatAgentSystemPrompt } from '../utils/chatAgentSystemPrompt';
import { sanitizeAgentChatContent } from '../utils/sanitizeAgentChatContent';
import {
    buildProjectMemoryPromptParts,
    recordProjectMemoryUsage,
    retrieveProjectMemories,
} from '../stores/projectMemoryStore';
import type { ProductionScope } from '../utils/productionRun';
import { getActiveProductionRun, publishProductionRun } from '../stores/productionRunStore';
import {
    applyNodeIdContextSnapshot,
    buildPreciseResumeBrief,
    loadProductionRunCheckpoint,
    markReceiptAbortedBeforeDispatch,
    saveProductionRunCheckpoint,
    shouldSkipDuplicateMutatingAction,
    type ProductionPendingToolCall,
} from '../utils/productionRunCheckpoint';
import {
    buildProductionDiffPreview,
    requestProductionDiffPreview,
} from '../stores/productionDiffPreviewStore';
import {
    canvasProductionMaxConcurrentJobs,
    canvasProductionNeedsDiffApproval,
    canvasProductionPermissionLabel,
    loadCanvasProductionPermission,
    canvasProductionAutoContinues,
} from '../utils/canvasProductionPermission';
import { planProductionScopeViolation } from '../utils/canvasProductionScopeGuard';
import { isCanvasFileTool } from '../utils/agentToolRegistry';
import { agentRuntimePermissionPrompt, decideAgentToolApproval, loadAgentRuntimePermission } from '../utils/agentRuntimePermission';
import { ensureAgentToolApproved } from '../stores/agentRuntimeApprovalStore';
import { runAuthorizedFileTool } from '../utils/agentFileToolRunner';
import { loadLocalSkillPermission, localSkillPathAccess } from '../utils/localSkillPermission';
import { designConnectorForTool, designConnectorTools, isDesignConnectorExecuteTool, isDesignConnectorTool, runDesignConnectorTool } from '../utils/designConnectors';
import {
    isPathInsideLocalSkillRoot,
    isProtectedLocalSystemPath,
    resolveInsideLocalSkillRoot,
} from '../utils/localSkillWorkspace';
import {
    findLocalFileSkill,
    isLocalFileSkillId,
    pathFromLocalFileSkillId,
    readLocalFileSkillContent,
    skillNameFromFileName,
} from '../config/localFileSkills';

export type ChatAgentActiveSkill = Pick<SavedSkillItem, 'id' | 'name' | 'content'> & {
    filePath?: string;
};

export type ChatAgentSkillCatalogItem = {
    id: string;
    name: string;
    summary: string;
};

export type CanvasAgentExecuteResult = {
    ok: boolean;
    error?: string;
    cliFallback?: boolean;
    nodeId?: string;
    projectAssetRole?: string;
    projectVersionGroup?: string;
    projectAssetNote?: string;
    reused?: boolean;
    workflowComplete?: boolean;
    hint?: string;
    /** batch_actions 内触发的 run_generation 节点 id */
    submittedNodeIds?: string[];
    referenceBindings?: Array<{ nodeId: string; role: string; refId?: string }>;
    design?: CanvasAgentImageDesign;
    revisionOf?: CanvasAgentImageRevision;
    /** create_image_series 数量与节点列表（CLI/桥接返回） */
    count?: number;
    nodeIds?: string[];
    results?: Array<Record<string, unknown>>;
    beforeRevision?: number;
    afterRevision?: number;
    partial?: boolean;
    actionResults?: Array<{
        action: string;
        ok: boolean;
        nodeId?: string;
        error?: string;
    }>;
    deleted?: boolean;
    deletedNodeIds?: string[];
    undone?: boolean;
    redone?: boolean;
    noChange?: boolean;
    /** 本次操作实际改变或连接到的节点，供 Production Zone 高亮与整次撤销。 */
    affectedNodeIds?: string[];
    /** 3D 导演台动作的场景摘要、新建物体 ID 与截图节点。 */
    director?: Record<string, unknown>;
    /** 通过 qiaodoumay CLI 执行时的真实命令（展示用） */
    cliCommand?: string;
};

/** 只有执行桥明确回传的节点才算已提交；targetNodeId 仅表示操作目标，不能作为任务凭证。 */
export function getConfirmedSubmittedGenerationNodeIds(
    result: Pick<CanvasAgentExecuteResult, 'submittedNodeIds'>,
): string[] {
    return [...new Set((result.submittedNodeIds ?? []).map((id) => String(id || '').trim()).filter(Boolean))];
}

export type CanvasChatAgentBridge = {
    getState: () => SafeCanvasAgentState;
    executeAction: (message: CanvasAgentAction) => Promise<CanvasAgentExecuteResult>;
    getCapabilities: () => CanvasAgentCapabilities;
    /** Resolve selected canvas image nodes into local/remote references for a one-turn vision read. */
    resolveVisionAssets?: (nodeIds: string[]) => Promise<{
        assets: Array<{ nodeId: string; nodeName?: string; url: string; assetId?: string }>;
        unavailableNodeIds: string[];
    }>;
    /** 重新设计门禁：为 true 时禁止 run_generation 等，直至用户选定方向 */
    setRedesignDirectionGate?: (active: boolean) => void;
    isRedesignDirectionGateActive?: () => boolean;
};

export type CanvasChatAgentUserPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } };

export type AgentUserChoiceRequest = {
    toolCallId: string;
    question: string;
    choices: Array<{ id: string; label: string; hint?: string }>;
    choiceType?: string;
    questions?: Array<{
        id: string;
        question: string;
        mode?: 'single' | 'multiple';
        options?: Array<{ id: string; label: string }>;
    }>;
};

type OpenAiToolCall = {
    id: string;
    type?: string;
    function?: { name?: string; arguments?: string };
};

export type AgentApiMessage =
    | { role: 'system' | 'user'; content: string | CanvasChatAgentUserPart[] }
    | { role: 'assistant'; content: string | CanvasChatAgentUserPart[] | null; reasoning_details?: Record<string, unknown>[]; annotations?: unknown[]; tool_calls?: OpenAiToolCall[] }
    | { role: 'tool'; tool_call_id: string; content: string };

export type CanvasChatAgentCallbacks = {
    onStatus: (status: ChatAgentStatus, detail?: string) => void;
    onReasoning?: (text: string) => void;
    onCodexUsage?: (usage: CodexChatUsage) => void;
    onOpenRouterInfo?: (info: OpenRouterReplyInfo) => void;
    /** 工具轮次中的用户可见正文草稿（同步到消息 content，不进联想区） */
    onTextDraft?: (text: string) => void;
    onMindTrace?: (item: ChatAgentMindTraceItem) => void;
    onToolStepStart?: (step: Pick<ChatAgentToolStep, 'id' | 'tool' | 'action' | 'summary' | 'command' | 'meta'>) => void;
    onToolStep: (step: ChatAgentToolStep) => void;
    onTextUpdate: (text: string) => void;
    onUserChoice?: (request: AgentUserChoiceRequest) => Promise<string>;
    onCreativeProjectUpdate?: (project: ChatAgentCreativeProject) => void;
    onReferencePoolUpdate?: (pool: ChatAgentReferencePoolItem[]) => void;
};

type CreativeProjectRuntime = {
    current: ChatAgentCreativeProject | null;
    planningRequired: boolean;
    definitionRequired: boolean;
    definitionCommittedThisTurn: boolean;
    notify: (project: ChatAgentCreativeProject) => void;
};

export type AgentRunContext = {
    startedAt: number;
    initialStateVersion: number;
    latestStateVersion: number;
    intent?: ChatAgentIntent;
    loopMode: ChatAgentLoopMode;
    userGoal: {
        originalText: string;
        summary: string;
        confirmedChoices: Array<{ selectedId: string; label?: string }>;
        genPrefsSummary?: string;
        phase?: string;
    };
    toolCalls: Array<{
        toolCallId: string;
        tool: string;
        action?: string;
        nodeIds: string[];
        ok: boolean;
        error?: string;
        beforeRevision?: number;
        afterRevision?: number;
        noChange?: boolean;
    }>;
    userChoices: Array<{
        toolCallId: string;
        selectedId: string;
        label?: string;
    }>;
    errors: Array<{
        toolCallId: string;
        tool: string;
        action?: string;
        message: string;
    }>;
    /** 本轮可解释摘要：Production 历史用于回答“用了什么、提交了什么、哪里失败”。 */
    executionSummary?: {
        referenceNodeIds: string[];
        memoryIds: string[];
        submittedNodeIds: string[];
        completedTaskIds: string[];
        failedActionCount: number;
        retryActionCount: number;
    };
    completion: {
        status: 'pending' | 'verified' | 'waiting' | 'incomplete' | 'error';
        condition?: string;
        verifiedAt?: number;
    };
    pixelFacts?: string;
    standingBrief?: ChatAgentStandingBrief | null;
    referencePool?: ChatAgentReferencePoolItem[];
    activeSkillId?: string;
};

type AgentLoopRuntime = {
    nodeCreationOnly?: boolean;
    loopMode: ChatAgentLoopMode;
    askPolicy: ChatAgentAskPolicy;
    askMode?: ChatAgentAskMode;
    skillLibrary: ChatAgentActiveSkill[];
    loadedSkillIds: Set<string>;
    promoteToExecute: () => void;
    userText: string;
    getSubmittedCount?: () => number;
    getMaxGenerations?: () => number;
    referencePlan?: ChatAgentReferencePlan;
    chatAssets?: ChatAgentImageAssetHint[];
    historicalCharacterNodeIds?: string[];
    /** LLM must inspect attached references before any generation mutation. */
    referenceAnalysisComplete?: () => boolean;
    /** 用户本轮是否已作出过选择（用于防重复征询，不阻止首次澄清） */
    hasResolvedChoice: boolean;
    /** 出图前看图得到的物件/文字/媒介名词，生成提示词必须复用。 */
    pixelFacts?: string;
    standingBrief?: ChatAgentStandingBrief | null;
    referencePool?: ChatAgentReferencePoolItem[];
    /** 本轮已做过附件看图预读（成功或失败），避免再强迫 analyze。 */
    pixelLookaheadAttempted?: boolean;
    /** 当前对话模型能否直接看图像素。文字模型改为读取节点文字事实。 */
    visionCapable?: boolean;
    /** 画布比例为智能且用户尚未指定画幅。 */
    ratioAskPending?: boolean;
    referenceAnalysisDenials?: number;
    referenceAnalysisWaived?: boolean;
    /** 绑定 Skill 时：是否处于「先生成方向选项让用户选择」门禁（executeAgentTool 硬拦截生成动作用） */
    skillDirectionGateActive?: boolean;
    /** 绑定 Skill 时：方向是否已在本次运行中选定（选定后禁止再弹方向类选择） */
    skillDirectionResolved?: boolean;
    /** 绑定 Skill 时：用户选定的方向（后续生成提示词必须严格按此方向写） */
    skillDirectionChoice?: { id: string; label: string };
    /** 问询模式：允许提问，但提问不是必经步骤 */
    inquireGateActive?: boolean;
    resolvedAxes?: CanvasAgentResolvedAxis[];
    questionRounds?: number;
    questionsAsked?: number;
    usedTaskKeys?: Set<string>;
    fileWorkspaceRoot?: string;
    activeSkillId?: string;
    reportMemoryUsage?: (memoryIds: string[], reason?: string) => {
        usedIds: string[];
        ignoredIds: string[];
    };
    /** 本轮助手正文，供 run_generation 把「1./2./3.」设计稿写进节点。 */
    assistantText?: string;
    onReferencePoolUpdate?: (pool: ChatAgentReferencePoolItem[]) => void;
    /** 问询选定张数后抬高本轮配额，避免原话「一套」把后面几张跳过。 */
    syncExpectedGenCount?: (count: number) => void;
};

export type AgentRunVerification = {
    status: AgentRunContext['completion']['status'];
    message: string;
    repairPrompt?: string;
};

const MAX_AGENT_ROUNDS_BASE = 16;
/** 自动 verify→repair 最多 1 次，避免「验证未通过，正在修复…」无尽循环 */
const MAX_AUTO_REPAIR_ROUNDS = 1;

/** 工具结果写入 API messages 的硬上限（字符） */
const MAX_TOOL_RESULT_CHARS = 6000;
/** get_canvas_state 等快照进入工具结果时 nodes 的保留上限（保最新，超出标记省略） */
const MAX_STATE_NODES_IN_TOOL = 200;
/** mind thought 预览截断，避免全文计划进 React state */
const MAX_MIND_PREVIEW_CHARS = 360;
/** 保留较完整的最近 N 条 tool 消息，更早的可 stub */
const KEEP_RECENT_TOOL_RESULTS = 4;
const MAX_STATE_RECENT_CHANGES = 8;
const MAX_VISIBLE_MODELS_IN_TOOL = 20;
const MAX_SKILL_CONTENT_CHARS = 4_000;
const MAX_LOAD_SKILL_CHARS = 8_000;

/** P0 调用层韧性：响应头超时、流式总超时、重试次数与退避基数
 * 超时可用 localStorage 覆盖：qiaodoumay_agent_header_timeout_ms / qiaodoumay_agent_stream_timeout_ms。
 * 默认 180s 头超时 + 300s 流式总超时：gpt-5.6-sol 等模型首字可达 270s+，60s 会误判超时并触发重复计费。
 */
function readAgentTimeoutMs(key: string, fallback: number): number {
    try {
        const raw = Number(localStorage.getItem(key));
        if (Number.isFinite(raw) && raw > 0) return raw;
    } catch {
        /* ignore */
    }
    return fallback;
}
const AGENT_COMPLETION_HEADER_TIMEOUT_MS = readAgentTimeoutMs('qiaodoumay_agent_header_timeout_ms', 180_000);
const AGENT_COMPLETION_STREAM_TIMEOUT_MS = readAgentTimeoutMs('qiaodoumay_agent_stream_timeout_ms', 300_000);
const AGENT_COMPLETION_MAX_ATTEMPTS = 3;
/** 响应超时类错误只重试 1 次（共 2 次尝试）：后端可能仍在计费，避免盲目重试造成重复扣费 */
const AGENT_COMPLETION_TIMEOUT_MAX_ATTEMPTS = 2;
const AGENT_COMPLETION_BACKOFF_MS = 800;
const AGENT_COMPLETION_RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
/** Agent 推理温度：略高于工具调用惯例值 0.35，让需求分析与回复更接近 ChatGPT 的自然风格 */
const AGENT_TEMPERATURE = 0.7;
/** finish_reason=length 截断后的续写提示 */
const AGENT_TRUNCATION_CONTINUE_HINT =
    '（上一条回复因长度限制被截断，请直接从断点继续输出正文，不要重复或总结已输出的内容。）';
/** P2 无进展检测：连续多轮无画布变化时注入的提醒 */
const NO_PROGRESS_NUDGE =
    '已连续多轮没有产生新的画布变化。请先调用 get_canvas_state 重新核对画布现状，再复述用户目标并继续推进；如果任务确实已完成或无法继续，请明确说明阻塞原因，不要空转。';

/** 中文数字 → 阿拉伯数字（批量数量 / 指代「第N张」共用） */
const CN_NUMERAL: Record<string, number> = {
    一: 1,
    两: 2,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
};

const OBSERVE_TOOL_NAMES = [
    'get_canvas_state',
    'get_project_report',
    'find_canvas_nodes',
    'analyze_canvas_images',
    'request_asset_decision',
    'list_generation_models',
    'get_workflow_hint',
    'ask_user_choice',
    'load_skill',
    'report_memory_usage',
] as const;

const PLAN_TOOL_NAMES = [...OBSERVE_TOOL_NAMES, 'upsert_creative_project_plan'] as const;

function resolveMaxAgentRounds(userText: string, chatImageCount: number): number {
    const batch = detectBatchTaskIntent(userText, chatImageCount);
    if (!batch.isBatch) return MAX_AGENT_ROUNDS_BASE;
    return Math.min(36, Math.max(MAX_AGENT_ROUNDS_BASE, 8 + batch.minExpected * 4));
}

function slimAgentNodeForToolResult(node: unknown): unknown {
    if (!node || typeof node !== 'object') return node;
    const row = node as Record<string, unknown>;
    return {
        id: row.id,
        type: row.type,
        nodeName: row.nodeName,
        hasMedia: row.hasMedia,
        referenceAssetId: row.referenceAssetId,
        generationReferences: row.generationReferences,
        design: row.design,
        revisionOf: row.revisionOf,
        imageRevision: row.imageRevision,
        visualFacts: row.visualFacts,
        hasOutput: row.hasOutput,
        isGenerating: row.isGenerating,
        ratio: row.ratio,
        resolution: row.resolution,
        isOrphanRef: row.isOrphanRef,
        isInViewport: row.isInViewport,
        errorMsg: typeof row.errorMsg === 'string' ? String(row.errorMsg).slice(0, 160) : row.errorMsg,
        promptPreview:
            typeof row.promptPreview === 'string' ? String(row.promptPreview).slice(0, 160) : undefined,
        textPreview:
            typeof row.textPreview === 'string' ? String(row.textPreview).slice(0, 240) : undefined,
        model: row.model,
        status: row.status,
    };
}

/** 压缩 get_canvas_state / stateOverview，去掉模型清单与变更日志噪音 */
export function slimAgentStatePayload(value: unknown): unknown {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(slimAgentStatePayload);
    const obj = { ...(value as Record<string, unknown>) };
    if (Array.isArray(obj.visibleModels)) {
        obj.visibleModels = obj.visibleModels.slice(0, MAX_VISIBLE_MODELS_IN_TOOL).map((m) => {
            if (!m || typeof m !== 'object') return m;
            const row = m as Record<string, unknown>;
            return { id: row.id, name: row.name || row.modelName, type: row.type, imageCapabilities: row.imageCapabilities };
        });
    }
    if (Array.isArray(obj.recentChanges)) {
        obj.recentChanges = obj.recentChanges.slice(-MAX_STATE_RECENT_CHANGES);
    }
    if (Array.isArray(obj.availableWorkflows)) {
        obj.availableWorkflows = obj.availableWorkflows.map((w) => {
            if (!w || typeof w !== 'object') return w;
            const row = w as Record<string, unknown>;
            return { id: row.id, name: row.name };
        });
    }
    if (Array.isArray(obj.nodes)) {
        // 大画布保最新 N 个节点，超出部分标记省略，避免快照结果整体超限后被截成非法 JSON
        obj.nodes =
            obj.nodes.length > MAX_STATE_NODES_IN_TOOL
                ? [
                      ...obj.nodes.slice(-MAX_STATE_NODES_IN_TOOL).map(slimAgentNodeForToolResult),
                      {
                          omitted: true,
                          count: obj.nodes.length - MAX_STATE_NODES_IN_TOOL,
                          hint: '节点过多已省略，可用 get_canvas_state(scope=selection/viewport/lineage, nodeIds=[...]) 精确读取',
                      },
                  ]
                : obj.nodes.map(slimAgentNodeForToolResult);
    }
    if (Array.isArray(obj.generationTasks)) {
        obj.generationTasks = obj.generationTasks.slice(-24).map((t) => {
            if (!t || typeof t !== 'object') return t;
            const row = t as Record<string, unknown>;
            return {
                nodeId: row.nodeId,
                status: row.status,
                error: typeof row.error === 'string' ? String(row.error).slice(0, 120) : row.error,
            };
        });
    }
    if (obj.projectIntelligence && typeof obj.projectIntelligence === 'object') {
        const intelligence = obj.projectIntelligence as Record<string, unknown>;
        obj.projectIntelligence = {
            currentPhase: intelligence.currentPhase,
            memories: Array.isArray(intelligence.memories) ? intelligence.memories.slice(0, 12) : [],
            lineage: Array.isArray(intelligence.lineage) ? intelligence.lineage.slice(0, 24) : [],
            // Keep every real asset anchor for project-state decisions. Truncating this list made
            // complete canvases appear out of sync when they had more than twelve outputs.
            assetAnchors: Array.isArray(intelligence.assetAnchors) ? intelligence.assetAnchors.slice(0, 64) : [],
            versionGroups: Array.isArray(intelligence.versionGroups) ? intelligence.versionGroups.slice(0, 24) : [],
            integrity: intelligence.integrity,
            qualityChecks: Array.isArray(intelligence.qualityChecks) ? intelligence.qualityChecks.slice(0, 12) : [],
            nextStep: intelligence.nextStep,
            risks: Array.isArray(intelligence.risks) ? intelligence.risks.slice(0, 6) : [],
        };
    }
    return obj;
}

/** 结构感知裁剪：长数组取头尾、长字符串截断；返回体积更小的同构值（可多轮调用收敛） */
function pruneJsonForSize(value: unknown): unknown {
    if (value === null || typeof value !== 'object') {
        if (typeof value === 'string') {
            return value.length > 1000 ? `${value.slice(0, 1000)}…` : value;
        }
        return value;
    }
    if (Array.isArray(value)) {
        const MAX_ARRAY = 120;
        if (value.length > MAX_ARRAY) {
            const head = value.slice(0, Math.floor(MAX_ARRAY / 2));
            const tail = value.slice(-Math.ceil(MAX_ARRAY / 2));
            return [...head, ...tail];
        }
        return value.map(pruneJsonForSize);
    }
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        out[key] = pruneJsonForSize(val);
    }
    return out;
}

/**
 * JSON 感知截断：先按结构裁剪（长数组取头尾、长字符串截断），尽量保持合法 JSON；
 * 多轮收敛后仍超长才退回盲切（仅用于非 JSON 纯文本兜底）。
 * 修复：此前直接 slice 会把 get_canvas_state 大结果截成非法 JSON 喂给模型。
 */
function truncateJsonString(raw: string, maxChars: number): string {
    if (raw.length <= maxChars) return raw;
    try {
        let parsed = JSON.parse(raw) as unknown;
        for (let pass = 0; pass < 4; pass += 1) {
            parsed = pruneJsonForSize(parsed);
            const json = JSON.stringify(parsed);
            if (json.length <= maxChars) return json;
        }
    } catch {
        /* fallthrough to blind truncation */
    }
    return `${raw.slice(0, Math.max(0, maxChars - 24))}…[truncated]`;
}

/** 工具结果进 API messages 前裁剪：保关键字段，丢掉重复 overview 噪音 */
export function compactToolResultContentForApi(
    toolName: string,
    content: string,
    summary: string,
): string {
    const raw = String(content || '');
    if (!raw) {
        return JSON.stringify({ ok: true, summary: summary || toolName });
    }
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const obj = { ...(parsed as Record<string, unknown>) };
            if (toolName === 'get_canvas_state') {
                return truncateJsonString(JSON.stringify(slimAgentStatePayload(obj)), MAX_TOOL_RESULT_CHARS);
            }
            if (obj.stateOverview != null) {
                obj.stateOverview = slimAgentStatePayload(obj.stateOverview);
            }
            if (obj.affectedState != null) {
                obj.affectedState = slimAgentStatePayload(obj.affectedState);
            }
            if (toolName === 'execute_canvas_action') {
                // The receipt and changed nodes are sufficient; repeating the whole project after each image wastes stateless context.
                delete obj.stateOverview;
                if (obj.affectedState && typeof obj.affectedState === 'object') {
                    const changed = obj.affectedState as Record<string, unknown>;
                    obj.affectedState = { stateVersion: changed.stateVersion, nodes: changed.nodes, connections: changed.connections };
                }
            }
            if (Array.isArray(obj.actionResults) && obj.actionResults.length > 12) {
                obj.actionResults = obj.actionResults.slice(-12);
            }
            if (Array.isArray(obj.models) && obj.models.length > MAX_VISIBLE_MODELS_IN_TOOL) {
                obj.models = obj.models.slice(0, MAX_VISIBLE_MODELS_IN_TOOL).map((m) => {
                    if (!m || typeof m !== 'object') return m;
                    const row = m as Record<string, unknown>;
                    return { id: row.id, name: row.name, type: row.type };
                });
            }
            if (!obj.summary && summary) obj.summary = summary;
            return truncateJsonString(JSON.stringify(obj), MAX_TOOL_RESULT_CHARS);
        }
    } catch {
        /* plain text */
    }
    return truncateJsonString(raw, MAX_TOOL_RESULT_CHARS);
}

function isHeavyAgentMediaUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!u) return true;
    if (u.startsWith('data:')) return true;
    if (u.startsWith('blob:')) return true;
    if (u.includes('/v1/files/')) return true;
    if (u.length > 768) return true;
    return false;
}

/** 仅压缩已不再需要视觉决策的图片；第三方无状态 API 必须重发仍在使用的像素。 */
export function stripHeavyUserMediaFromAgentMessages(
    messages: AgentApiMessage[],
    assets: ChatAgentImageAssetHint[] = [],
    preserveLatestMedia = false,
): void {
    let latestMediaMessageIndex = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        const message = messages[i];
        if (message.role === 'user' && Array.isArray(message.content) &&
            message.content.some((part) => part.type === 'image_url')) {
            latestMediaMessageIndex = i;
            break;
        }
    }
    const imageAssets = assets.filter((asset) => asset.kind !== 'video');
    let assetCursor = 0;
    for (let i = 0; i < messages.length; i += 1) {
        const msg = messages[i];
        if (msg.role !== 'user' || !Array.isArray(msg.content)) continue;
        if (preserveLatestMedia && i === latestMediaMessageIndex) continue;
        let changed = false;
        const nextParts = msg.content.map((part) => {
            if (part.type !== 'image_url') return part;
            const asset = i === latestMediaMessageIndex ? imageAssets[assetCursor++] : undefined;
            const url = part.image_url?.url || '';
            if (!isHeavyAgentMediaUrl(url) && /^https?:\/\//i.test(url)) {
                return part;
            }
            changed = true;
            const label = asset?.assetId
                ? `[历史图片 assetId=${asset.assetId}；本条不含像素，如需重新判断请读取素材]`
                : '[历史图片；本条不含像素，如需重新判断请读取素材]';
            return { type: 'text' as const, text: label };
        });
        if (changed) {
            messages[i] = { role: 'user', content: nextParts };
        }
    }
}

/** 更早的 tool 结果 stub 化，只保留最近若干条较完整内容 */
export function pruneStaleToolResultsInAgentMessages(
    messages: AgentApiMessage[],
    keepRecent = KEEP_RECENT_TOOL_RESULTS,
): void {
    const toolIndexes: number[] = [];
    for (let i = 0; i < messages.length; i += 1) {
        if (messages[i].role === 'tool') toolIndexes.push(i);
    }
    if (toolIndexes.length <= keepRecent) return;
    const stale = toolIndexes.slice(0, Math.max(0, toolIndexes.length - keepRecent));
    for (const idx of stale) {
        const msg = messages[idx];
        if (msg.role !== 'tool') continue;
        if (String(msg.content || '').length <= 480) continue;
        let summary = 'earlier tool result omitted';
        let ok: boolean | undefined;
        let errorText: string | undefined;
        let receipt: Record<string, unknown> = {};
        try {
            const parsed = JSON.parse(String(msg.content)) as { summary?: string; ok?: boolean; error?: string };
            for (const key of ['nodeId', 'targetNodeId', 'nodeIds', 'submittedNodeIds', 'referenceBindings', 'design', 'revisionOf', 'taskKey', 'reused', 'workflowComplete', 'partial']) {
                const value = (parsed as Record<string, unknown>)[key];
                if (value !== undefined) receipt[key] = Array.isArray(value) ? value.slice(0, 32) : value;
            }
            ok = parsed.ok;
            errorText = typeof parsed.error === 'string' ? parsed.error : undefined;
            if (typeof parsed.summary === 'string' && parsed.summary.trim()) summary = parsed.summary.trim();
            else if (errorText && errorText.trim()) summary = errorText.trim();
        } catch {
            /* ignore */
        }
        messages[idx] = {
            role: 'tool',
            tool_call_id: msg.tool_call_id,
            // 保留原始 ok/error：失败步骤不得被改写为 ok:true，否则模型会基于虚假成功继续推理
            content: JSON.stringify({
                ...receipt,
                ...(typeof ok === 'boolean' ? { ok } : {}),
                omitted: true,
                summary: summary.slice(0, 160),
                ...(errorText && errorText.trim() ? { error: errorText.slice(0, 160) } : {}),
            }),
        };
    }
}

function prepareAgentMessagesForRound(
    messages: AgentApiMessage[],
    round: number,
    assets: ChatAgentImageAssetHint[],
    preserveLatestMedia = false,
): void {
    if (round < 1) return;
    stripHeavyUserMediaFromAgentMessages(messages, assets, preserveLatestMedia);
    pruneStaleToolResultsInAgentMessages(messages);
}

const AGENT_EXECUTION_NUDGE =
    '你刚才只回复了文字，尚未调用任何画布工具。出图请立即 execute_canvas_action(action="gen_image")；不要只回复说明，也不要 create/connect/run 分步。';

const REDESIGN_DIRECTION_GATE_NUDGE =
    '【设计方向门禁】当前存在会实质改变成品的未决设计方向（例如参考 UI 但要求避免照搬，且尚未指定新布局）。禁止 run_generation / batch_actions(含 run) / create_image_series。请先看参考图，再调用 ask_user_choice（choiceType=design_direction，至少 3 个由本轮内容动态推导、差异明显的方向），等待用户点选后再执行。不要套固定选项，也不要重复询问已明确的主体、数量、比例、背景或材质。';

const SKILL_DIRECTION_GATE_NUDGE =
    '【Skill 方向门禁】当前消息绑定了 Skill 且是生成类需求：禁止直接 create_node(gen-image/gen-video) / run_generation / batch_actions(含生成) / create_image_series。请先按 Skill 正文理解需求，调用 ask_user_choice（choiceType=skill_direction，schema 已支持）给出 3～5 个方向选项让用户选择——方向数量与内容由你根据技能步骤和用户需求自行推导，不要固定套模板，也不要把技能步骤本身当成选项。用户点选方向后立即按该方向执行 Skill 工作流，不要再次弹出方向选择或细分选项。';

/** Skill 方向门禁：仅绑定 Skill 且为生成类需求时启用 */
function isSkillDirectionEligibleIntent(intent: ChatAgentIntent | undefined): boolean {
    const cls = intent?.taskClass;
    return (
        cls === 'project' ||
        cls === 'redesign' ||
        cls === 'continuation' ||
        cls === 'design_brief'
    );
}

function hasSkillDirectionChoice(toolSteps: ChatAgentToolStep[]): boolean {
    // Skill 方向门禁：只要本轮出现一次成功的 ask_user_choice（用户已点选），
    // 就视为方向已定；不苛求 choiceType 精确等于 skill_direction
    // （模型可能用 design_direction / other 承接）。
    return toolSteps.some(
        (step) => step.ok && step.tool === 'ask_user_choice',
    );
}

function abortIfSignalThrown(signal?: AbortSignal): Promise<never> {
    return new Promise((_resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
        }
        signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
        );
    });
}

/** 正文已经列出 A/B/C 时，直接弹出点选卡片，避免再空转一轮去调被拒的 ask_user_choice。 */
async function tryCommitParsedSkillDirection(params: {
    text: string;
    round: number;
    onUserChoice?: CanvasChatAgentCallbacks['onUserChoice'];
    signal?: AbortSignal;
    toolSteps: ChatAgentToolStep[];
    callbacks: CanvasChatAgentCallbacks;
}): Promise<{ selectedId: string; label: string } | null> {
    if (!params.onUserChoice) return null;
    const parsed = extractLetterAskChoices(params.text);
    if (!parsed) return null;
    const toolCallId = `text-skill-choice-${params.round}`;
    const selectedId = await Promise.race([
        params.onUserChoice({
            toolCallId,
            question: parsed.question,
            choices: parsed.choices,
            choiceType: 'skill_direction',
        }),
        abortIfSignalThrown(params.signal),
    ]);
    const selected = parsed.choices.find((choice) => choice.id === selectedId);
    const label = selected?.label || selectedId;
    const step: ChatAgentToolStep = {
        id: toolCallId,
        tool: 'ask_user_choice',
        summary: `用户选择：${label}`,
        ok: true,
        status: 'done',
        command: 'ask_user_choice(skill_direction)',
        meta: `skill_direction:${selectedId}`,
    };
    params.toolSteps.push(step);
    params.callbacks.onToolStep(step);
    params.callbacks.onMindTrace?.({
        id: toolCallId,
        kind: 'ask',
        label: step.summary,
        command: step.command,
        meta: step.meta,
        ok: true,
        status: 'done',
        startedAt: Date.now(),
        endedAt: Date.now(),
    });
    return { selectedId, label };
}

function buildUserInquiryChoiceNudge(textContent: string): string {
    const choiceType = inferAgentInquiryChoiceType(textContent);
    const typeHint =
        choiceType === 'confirm_action'
            ? 'choiceType=confirm_action，choices 至少含「确认生成」「继续调整」「取消」'
            : choiceType === 'destruction_level'
              ? 'choiceType=destruction_level，choices 为 Level 1–5（label 含简要说明）'
              : choiceType === 'design_direction'
                ? 'choiceType=design_direction，choices 至少 3 个 A/B/C（label 用「A｜方向名」，hint 写差异）'
                : 'choiceType=other，choices 2–6 个，label 清晰可点选';
    return [
        '【用户征询门禁】你刚才只在正文里提问或列选项，用户无法点选。',
        '请立即调用 ask_user_choice 展示可点击选项，禁止继续让用户打字。',
        typeHint,
        'question 用一句中文概括当前决策；choices 的 id 用字母/level/confirm 等稳定标识。',
        '正文可保留方案说明，但交互必须走 ask_user_choice 工具。',
    ].join('\n');
}

function hasDesignDirectionChoice(toolSteps: ChatAgentToolStep[]): boolean {
    return toolSteps.some(
        (step) => step.ok && step.tool === 'ask_user_choice' && step.meta?.startsWith('design_direction:'),
    );
}

type AgentPermissionContext = {
    destructiveApproved: boolean;
    productionPreviewApproved: boolean;
    productionPreviewRejected: boolean;
    scopeApprovedNodeIds: Set<string>;
    scopeExpansionRejected: boolean;
};

const DESTRUCTIVE_CANVAS_ACTIONS = new Set(['delete_node', 'cleanup_orphan_nodes']);
const REVISION_MUTATION_ACTIONS = new Set([
    'create_node',
    'update_node',
    'connect_nodes',
    'connect_multi_refs',
    'run_generation',
    'delete_node',
    'cleanup_orphan_nodes',
    'batch_actions',
    'create_image_series',
    'gen_image',
    'undo',
    'redo',
]);

function actionNeedsDestructiveApproval(action: string, payload: Record<string, unknown>): boolean {
    if (DESTRUCTIVE_CANVAS_ACTIONS.has(action)) return true;
    if (action !== 'batch_actions' || !Array.isArray(payload.actions)) return false;
    return payload.actions.some((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const row = item as Record<string, unknown>;
        return actionNeedsDestructiveApproval(
            String(row.action || '').trim(),
            resolveCanvasAgentActionPayload(row),
        );
    });
}

/** 是否创建生成节点 / 触发生成（Skill 方向门禁用；参考图 input-image 不拦） */
function actionCreatesOrRunsGeneration(action: string, payload: Record<string, unknown>): boolean {
    if (action === 'gen_image' || action === 'run_generation' || action === 'create_image_series') return true;
    if (action === 'create_node') {
        const type = String(payload.type || payload.nodeType || '').trim().toLowerCase();
        return type.startsWith('gen-');
    }
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        return payload.actions.some((item) => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
            const row = item as Record<string, unknown>;
            return actionCreatesOrRunsGeneration(
                String(row.action || '').trim(),
                resolveCanvasAgentActionPayload(row),
            );
        });
    }
    return false;
}

function batchPayloadContainsGeneration(payload: Record<string, unknown>): boolean {
    const actions = Array.isArray(payload.actions) ? payload.actions : [];
    return actions.some((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
        const row = item as Record<string, unknown>;
        const action = String(row.action || '').trim();
        if (action === 'run_generation' || action === 'create_image_series' || (action === 'gen_image' || action === 'create_gen_image')) {
            return true;
        }
        if (action === 'create_node') {
            const subPayload = resolveCanvasAgentActionPayload(row);
            const type = String(subPayload.type || '').trim();
            return (
                subPayload.run === true ||
                subPayload.agentForceRun === true ||
                ((type === 'gen-image' || type === 'gen-video' || (!type && subPayload.prompt)) &&
                    subPayload.skipAutoRun !== true)
            );
        }
        if (action === 'batch_actions' && row.payload && typeof row.payload === 'object') {
            return batchPayloadContainsGeneration(row.payload as Record<string, unknown>);
        }
        return false;
    });
}

function isGenerationMutationAction(action: string, payload: Record<string, unknown> = {}): boolean {
    if (action === 'run_generation' || action === 'create_image_series' || (action === 'gen_image' || action === 'create_gen_image')) {
        return true;
    }
    if (action === 'create_node') {
        const type = String(payload.type || '').trim();
        if (payload.run === true || payload.agentForceRun === true) return true;
        if (
            (type === 'gen-image' || type === 'gen-video' || (!type && payload.prompt)) &&
            payload.skipAutoRun !== true
        ) return true;
    }
    return action === 'batch_actions' && batchPayloadContainsGeneration(payload);
}

/** 只有本轮新附件才挡住生成。画布上的旧参考图不能在纯文字出图时变成死循环门槛。 */
export function referenceAnalysisBlocksGeneration(
    plan: { current?: ReadonlyArray<unknown>; reason?: string } | undefined,
    chatImageCount: number,
): boolean {
    if (chatImageCount <= 0) return false;
    if (!plan?.current?.length) return false;
    if (String(plan.reason || '').includes('本轮无新附件')) return false;
    return true;
}

export { agentModelCanViewImages } from '../utils/chatAgentLlmControl';

function formatIntelligentRatioAskLine(modelId?: string, geminiImageFormat?: string): string {
    const ratios = listAgentRatioCandidates(modelId, geminiImageFormat).slice(0, 8);
    return `比例：智能。出图前必须 ask_user_choice 询问画幅，选项只能是当前模型支持的：${ratios.join('、')}。用户原话已经写了比例就不要再问，不要自行猜测。`;
}

function isBlockedByRedesignGate(
    bridge: CanvasChatAgentBridge,
    action: string,
    payload: Record<string, unknown>,
): boolean {
    if (!bridge.isRedesignDirectionGateActive?.()) return false;
    if ((action === 'gen_image' || action === 'create_gen_image')) return true;
    if (isGenerationMutationAction(action, payload)) return true;
    if (action === 'create_node' && (payload.run === true || payload.agentForceRun === true)) return true;
    return false;
}

function extractAssistantTextContent(content: unknown): string {
    if (typeof content === 'string') return stripChatAgentReasoningMarkup(content);
    if (Array.isArray(content)) {
        return stripChatAgentReasoningMarkup(content
            .map((block) => {
                if (!block || typeof block !== 'object') return '';
                const row = block as Record<string, unknown>;
                if (row.type === 'text' && typeof row.text === 'string') return row.text;
                return '';
            })
            .filter(Boolean)
            .join('\n')
            .trim());
    }
    return '';
}

function assistantClaimsCanvasWork(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    return /(创建.{0,8}节点|立即开始|已提交.{0,8}生成|run_generation|execute_canvas|connect_nodes|update_node|create_node|开始执行|触发生成)/i.test(
        trimmed,
    );
}

function assistantClaimsCompletedAll(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;
    return /(已完成所有|已经完成所有|所有画布操作|全部完成|操作已完成)/.test(trimmed);
}

function findCompletedStyleAnchorNodes(
    state: SafeCanvasAgentState,
): Array<{ id: string; nodeName?: string }> {
    const completed = state.nodes.filter(
        (n) => n.type === 'gen-image' && !n.isGenerating && !n.errorMsg,
    );
    return completed.slice(-3).map((n) => ({ id: n.id, nodeName: n.nodeName }));
}

function findStylePromptTemplate(state: SafeCanvasAgentState): { nodeId: string; preview: string } | null {
    const candidate = state.nodes.find(
        (n) =>
            n.type === 'gen-image' &&
            typeof n.promptPreview === 'string' &&
            n.promptPreview.length > 48 &&
            !n.isGenerating &&
            !n.errorMsg,
    );
    if (!candidate?.promptPreview) return null;
    return { nodeId: candidate.id, preview: candidate.promptPreview };
}

function buildStylePromptTemplateBlock(state: SafeCanvasAgentState): string {
    const template = findStylePromptTemplate(state);
    if (!template) return '';
    return [
        '【首张风格提示词模板 — 仅在同批后续张 / 用户明确要求延续风格时使用】',
        `来源节点 nodeId=${template.nodeId} 的 promptPreview：`,
        '---',
        template.preview,
        '---',
        '第 2 张及之后（且用户未要求换风格）：可复制上述结构，仅替换角色描述；若用户要求重新设计/换风格，禁止套用此模板。',
    ].join('\n');
}

function buildCreativeDesignDirectionBlock(userText: string, needsDirectionChoice: boolean): string {
    if (!needsDirectionChoice) {
        return [
            '【创意设计】先看参考图，再按用户原话写 prompt 并生成。',
            '主题、风格或参考已经够具体时，不要为了走流程强行出 A/B/C。',
            '只有看图后方向仍明显歧义时，才用 ask_user_choice。',
            `用户原话要点：${userText.trim().slice(0, 1500)}`,
        ].join('\n');
    }
    return [
        '【创意设计 — 原创布局待确定】',
        '用户既要求参考现有 UI，又明确要求避免照搬，但没有指定新的信息架构。先看清参考图的信息层级，再询问一次新的布局方向。',
        '调用 ask_user_choice(choiceType=design_direction)，给出至少 3 个与参考图结构明显不同、且贴合当前内容的布局选项；选项必须由本轮图像和文字动态产生，禁止套用固定 A/B/C 模板。',
        '用户选定后保留参考图的信息功能与视觉语义，但重新设计空间组织；不要再征询已经明确的横竖版、数量、主体、背景或材质。',
        `用户原话要点：${userText.trim().slice(0, 1500)}`,
    ].join('\n');
}

function buildPromptUnderstandingBlock(userText: string, hasPriorConversation = false): string {
    const request = userText.trim();
    if (!request) return '';
    if (hasPriorConversation) {
        return [
            '【需求理解】先读完整对话，再理解这一句。历史用户消息和助手回复是需求原文，由你自己回指。',
            '本轮这句话只改它点名的部分；没点名的主体、文案、物料、构图沿用上文。',
            '「这种 / 这个 / 刚才 / 还是 / 上面」必须回指上文，不能当成新项目或新主体。',
            '本轮新附件只提供新的像素事实，不能把对话当没发生过。不要补入未出现的设定，也不要把系统纠偏语句写进生成提示词。',
            `本轮原话：${request.slice(0, 3000)}`,
        ].join('\n');
    }
    return [
        '【需求理解】用户原话是最高优先级。先看图、再理解任务，不要用固定模板预判领域。',
        '从原话提取输出形态、主题、数量、要保留和要避免的东西；领域（游戏/UI/海报/插画等）只能来自用户原话或图上明确可见的内容。',
        '参考图只提供像素中真实存在的视觉事实。参考图与当前文字冲突时，以用户当前文字为准；不要补入未出现的设定，也不要把系统纠偏语句写进生成提示词。',
        `用户原话：${request.slice(0, 3000)}`,
    ].join('\n');
}

function buildRedesignIntentBlock(state: SafeCanvasAgentState, userText: string, needsDirectionChoice: boolean): string {
    const anchors = findCompletedStyleAnchorNodes(state);
    const template = findStylePromptTemplate(state);
    const anchorNote =
        anchors.length > 0
            ? `画布上已有 ${anchors.length} 个已完成 gen-image（如 ${anchors.map((a) => a.id).join(', ')}），本轮视为旧方案，不要在其上 update_node 覆写 prompt。`
            : '画布上可能已有旧 gen-image，不要默认沿用其 prompt。';
    const oldStyleNote = template
        ? `旧方案 promptPreview 摘要仅供理解「用户想避开什么」，禁止复制粘贴：${template.preview.slice(0, 180)}…`
        : '';
    const gateBlock = needsDirectionChoice
        ? [
              '【重新设计 — 方向尚不明确】',
              '先看清旧方案和参考图，再决定新方向。禁止复制旧 promptPreview。',
              '用户已说出新风格/构图时直接新建 gen-image 执行；仍不清楚时再用 ask_user_choice 给出差异明显的方向。',
          ].join('\n')
        : [
              '【重新设计】按用户本轮新描述从零写 prompt，create_node(gen-image, forceNew:true)，禁止复制旧 promptPreview。',
              '流程：复用/创建 input-image → create_node(gen-image, forceNew:true) → connect_nodes → update_node → run_generation。',
          ].join('\n');
    return [
        gateBlock,
        `用户原话要点：${userText.trim().slice(0, 1500)}`,
        anchorNote,
        oldStyleNote,
    ]
        .filter(Boolean)
        .join('\n');
}

function buildReuseGenImageRule(creativeIntent: ChatAgentCreativeIntent): string {
    if (creativeIntent === 'redesign') {
        return '13. 重新设计轮：必须 create_node(gen-image, forceNew:true) 新建节点；禁止对旧 gen-image 仅 update_node 后 run_generation。';
    }
    return '13. 单张出图（非重新设计）：已有 gen-image 且已连参考图时可用 update_node + run_generation；用户明确要求换风格/重做时见上方「重新设计」块。';
}

function buildStyleRule(
    creativeIntent: ChatAgentCreativeIntent,
    splitOutputs = false,
): string {
    if (splitOutputs) {
        return '15. 多个独立成品分别依据各自真正采用的参考写完整 prompt；禁止复制同一个旧 promptPreview 套到不同任务。';
    }
    if (creativeIntent === 'redesign') {
        return '15. 重新设计轮：禁止复制旧 promptPreview；prompt 必须体现用户本轮新风格与新构图。';
    }
    if (creativeIntent === 'continuation') {
        return '15. 风格延续：保留上一成品中可见且用户要求延续的视觉语言，但仍需针对当前主体和画面重新写完整 prompt；不要机械复制旧句式。';
    }
    return '15. 默认：优先服从用户本轮文字描述；同任务批量出图应共享从像素提取的视觉事实，但每张都按自身主体、动作和构图写完整提示词，不复制旧句式。';
}

function buildMultiOutputBatchBlock(
    userText: string,
    chatImageCount: number,
    referencePlan?: ChatAgentReferencePlan,
): string {
    const spoken = parseGenerationQuantity(userText);
    const goal = resolveAgentExpectedGenCount({ userText, chatImageCount });
    const requested = goal.hasGenerationGoal && goal.expected > spoken ? goal.expected : spoken;
    const batch = detectBatchTaskIntent(userText, chatImageCount);
    const splitOutputs = referencePlan && !referencePlan.singleOutputByDefault;
    const splitTarget = splitOutputs ? Math.max(2, requested || batch.minExpected) : 0;
    if (splitOutputs) {
        return [
            `【LLM 自由拆解 · 目标 ${splitTarget} 个独立成品】用户明确要多个成品，不要把所有要求塞进一张图。`,
            '- 你已经直接看到本轮多模态附件。先在内部理解每张图的内容和职责，再自行决定每个成品需要哪些参考；启发式 role 只是提示，不是硬路由。',
            '- 每个成品写一个完整、可独立执行的 prompt。只描述它需要的内容，不要把未采用参考的元素硬塞进去。',
            '- 按用户叙述的成品顺序创建并提交任务；节点名使用“任务1_… / 任务2_…”等可读名称。',
            '- 可以在一轮中并列调用多个 execute_canvas_action，也可以用 batch_actions 按 create → connect（可选）→ update → run 的顺序提交；不要等待第一张回图后才提交第二张。',
            '- 若参考图只用于理解而生成模型不需要图像输入，可不建立素材参考线；若需要像素约束，再连接该成品真正需要的参考。',
            `- 提交数量达到 ${splitTarget}/${splitTarget} 再总结；提交第一个后不要停止。`,
        ].join('\n');
    }
    if (requested === 1) {
        if (chatImageCount >= 2) {
            const sharedMultiRef = detectStyleSubjectMultiRefIntent(userText, chatImageCount);
            return [
                '【生成张数 · 用户原话写了 1 张】只创建一个 gen-image。',
                `本轮有 ${chatImageCount} 张附件，它们是参考图，不是要出 ${chatImageCount} 张。`,
                sharedMultiRef
                    ? '这是复刻+创作：一张参考提供构图/质感/标题摆法，另一张提供主体和道具。两张参考都必须写入同一个 gen_image.references；顺序与 prompt 里 @1/@2 一致。不要连线。'
                    : '先看像素并结合用户目标选择真正需要的参考；用户要类似海报/同一画面时把用到的参考都写入 gen_image.references，不要建 input-image，不要连线。',
                '禁止按附件数各出一张。',
            ].join('\n');
        }
        return '';
    }
    if (!batch.isBatch && requested < 1) {
        return [
            '【生成张数 · 由分析得出】画布没有预设件数。',
            '先根据用户原话和刚看见的参考分析：要做什么、从哪张图取什么内容、要几件、每件职责。',
            chatImageCount >= 2
                ? `本轮有 ${chatImageCount} 张附件，它们是参考，不是出图数。`
                : '',
            '分析出几件就连续提交几次 gen_image，禁止默认只出一张交差。',
        ].filter(Boolean).join('\n');
    }
    const sharedMultiRef = detectStyleSubjectMultiRefIntent(userText, chatImageCount);
    const qty = requested >= 1 ? requested : batch.minExpected;
    return [
        `【多图/多角色批量 — 本轮须提交 ${qty} 张生成，禁止第 ${qty + 1} 张】`,
        '禁止首次 run_generation 后就结束；全部目标提交后再总结。',
        '生成张数以用户原话为准，禁止多做、禁止额外凑「集结页/封面/第四张」。',
        '附件数量不等于出图数量，除非用户说「每张附件都生成 / 各出一张」。参考素材只用于当前目标，不要为某张参考单独凑出一张图。',
        sharedMultiRef
            ? '参考规则：若视觉分析判断本轮参考共同约束同一成品，则每张 gen_image.references 列出实际采用的全部参考；不要只因附件顺序或标签强行塞入。不要连线。'
            : '参考规则：若用户要「每张附件各自出图」才 1 对 1；否则每个 gen_image 只列入视觉分析认为真正需要的素材。不要连线。',
        '如用户要求多张成品保持一致，先从参考像素提取媒介、笔触、配色和造型事实；每张仍按自己的主体、动作与构图自然重写，不复制首张 prompt 的句式。',
        '省轮次：同一响应为每张成品调用 gen_image，分别带完整 prompt 和 references；程序写入 URL 后立刻发送，不要连线，不等待上一张出图。',
        chatImageCount >= 2 && !sharedMultiRef
            ? `用户本轮上传 ${chatImageCount} 张图：仅当用户明确「每张都生成」时才 1 对 1；否则把它们当参考，由视觉分析决定每个成品实际采用哪些。`
            : chatImageCount >= 2
              ? `用户本轮上传 ${chatImageCount} 张参考图；每张变体 gen-image 按视觉分析结果建立所需素材线，连接顺序与 @ 标签必须一致。`
              : '',
    ]
        .filter(Boolean)
        .join('\n');
}

function buildCreativeDefinitionCheckpointBlock(chatImageCount: number): string {
    if (chatImageCount < 2) return '';
    return '【多参考生成】看图后直接用 gen_image 提交：prompt 按目标优先写最终成品、主体、风格、文案和排除项，references 明确各素材身份与职责。普通生成无需先调用 upsert_creative_project_plan 或 report_memory_usage；只有复杂多阶段项目才按需保存计划。实际用到的记忆可放在 payload.usedMemoryIds 中。';
}

function buildStyleContinuationBlock(state: SafeCanvasAgentState): string {
    const anchors = findCompletedStyleAnchorNodes(state);
    const template = findStylePromptTemplate(state);
    const anchorLines =
        anchors.length > 0
            ? anchors.map((a) => `- nodeId=${a.id}${a.nodeName ? ` (${agentSafeDisplayName(a.nodeName, a.id)})` : ''}`)
            : ['- （暂无已完成 gen-image）'];
    return [
        '【风格延续 — 视觉事实约束】',
        '用户要求延续上文时，先从已完成作品和本轮参考中提取仍需保留的可见媒介、笔触、配色与构图规律，再为当前目标重新写完整 prompt；不要复制旧句式。',
        '可参考的首张成图节点：',
        ...anchorLines,
        template
            ? `首张提示词仅供读取视觉事实，禁止原样复用：\n---\n${template.preview}\n---`
            : '必要时 get_canvas_state 读取首张 gen-image 的可见结果和 promptPreview。',
        '执行要点：',
        '- 每张输出：由 LLM 判断本轮参考和历史作品中真正需要的素材，再 connect_multi_refs 到对应 gen-image。',
        '- update_node 写入面向最终画面的具体 prompt，再 run_generation。',
        '- 禁止 connect_nodes(gen-image → gen-image)。风格参考和主体参考应同时连到同一 gen-image。',
    ].join('\n');
}

function isConfirmedGenerationSubmitAction(action: string): boolean {
    return action === 'run_generation' || action === 'create_image_series' || (action === 'gen_image' || action === 'create_gen_image');
}

/**
 * 只有真正发出生成 API 的回执才算已提交。
 * create_node / batch 里“已创建但未 run”的 id 不能当成发送成功，否则会提前收尾、空节点不点发送。
 */
export function collectReliableSubmittedGenerationNodeIds(
    toolSteps: ChatAgentToolStep[],
    state: SafeCanvasAgentState,
): Set<string> {
    const genById = new Map(
        state.nodes
            .filter((node) => node.type === 'gen-image' || node.type === 'gen-video')
            .map((node) => [node.id, node] as const),
    );
    const reliable = new Set<string>();
    for (const step of toolSteps) {
        // 看过旧成品不等于本轮提交；也忽略旧版本混入读取回执的 submittedNodeIds。
        if (!step.ok || step.tool !== 'execute_canvas_action') continue;
        const confirmedAction = isConfirmedGenerationSubmitAction(String(step.action || ''));
        for (const id of step.submittedNodeIds || []) {
            const node = genById.get(String(id || '').trim());
            if (!node) continue;
            if (confirmedAction) {
                reliable.add(node.id);
                continue;
            }
            if (node.isGenerating || node.hasOutput || Boolean(node.errorMsg)) {
                reliable.add(node.id);
            }
        }
    }
    return reliable;
}

function collectSubmittedGenerationNodeIds(toolSteps: ChatAgentToolStep[]): Set<string> {
    const ids = new Set<string>();
    for (const step of toolSteps) {
        if (!step.ok || step.tool !== 'execute_canvas_action') continue;
        if (step.submittedNodeIds?.length) {
            for (const id of step.submittedNodeIds) {
                if (id) ids.add(id);
            }
        }
    }
    return ids;
}

function stringifyToolArguments(value: unknown): string {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') {
        try {
            return JSON.stringify(value);
        } catch {
            return '{}';
        }
    }
    return '{}';
}

/** 兼容 OpenAI tool_calls、Claude content[].tool_use、legacy function_call */
function extractToolCallsFromMessage(message: Record<string, unknown>): OpenAiToolCall[] {
    const calls: OpenAiToolCall[] = [];
    const seen = new Set<string>();

    const pushCall = (raw: { id?: string; type?: string; function?: { name?: string; arguments?: unknown } }) => {
        const name = String(raw.function?.name || '').trim();
        if (!name) return;
        // 部分网关/流式帧缺 id：合成稳定 id，避免整轮 tool_calls 被丢弃后空转「思考中」
        let id = String(raw.id || '').trim();
        if (!id) id = `call_synth_${calls.length}_${name}`;
        if (seen.has(id)) return;
        seen.add(id);
        calls.push({
            id,
            type: raw.type || 'function',
            function: {
                name,
                arguments: stringifyToolArguments(raw.function?.arguments),
            },
        });
    };

    const rawToolCalls = message.tool_calls;
    if (Array.isArray(rawToolCalls)) {
        for (const call of rawToolCalls) {
            if (!call || typeof call !== 'object') continue;
            const row = call as Record<string, unknown>;
            const fn =
                row.function && typeof row.function === 'object'
                    ? (row.function as Record<string, unknown>)
                    : {};
            pushCall({
                id: String(row.id || ''),
                type: String(row.type || 'function'),
                function: {
                    name: String(fn.name || row.name || ''),
                    arguments: fn.arguments ?? row.arguments ?? row.input,
                },
            });
        }
    }

    const functionCall = message.function_call;
    if (functionCall && typeof functionCall === 'object') {
        const fn = functionCall as Record<string, unknown>;
        pushCall({
            id: String(message.id || `call_${calls.length}`),
            type: 'function',
            function: {
                name: String(fn.name || ''),
                arguments: fn.arguments ?? fn.input,
            },
        });
    }

    const content = message.content;
    if (Array.isArray(content)) {
        for (const block of content) {
            if (!block || typeof block !== 'object') continue;
            const row = block as Record<string, unknown>;
            const type = String(row.type || '').toLowerCase();
            if (type === 'tool_use' || type === 'tool-call' || type === 'tool_call') {
                pushCall({
                    id: String(row.id || ''),
                    type: 'function',
                    function: {
                        name: String(row.name || ''),
                        arguments: row.input ?? row.arguments ?? {},
                    },
                });
            } else if (type === 'function') {
                const fn =
                    row.function && typeof row.function === 'object'
                        ? (row.function as Record<string, unknown>)
                        : row;
                pushCall({
                    id: String(row.id || ''),
                    type: 'function',
                    function: {
                        name: String(fn.name || ''),
                        arguments: fn.arguments ?? row.arguments ?? row.input,
                    },
                });
            }
        }
    }

    return calls;
}

function preserveAssistantMessageContent(
    message: Record<string, unknown>,
    textFallback: string,
): string | CanvasChatAgentUserPart[] | null {
    const raw = message.content;
    if (Array.isArray(raw) || typeof raw === 'string') {
        return raw as string | CanvasChatAgentUserPart[];
    }
    return textFallback || null;
}

type AgentWorkflowCompleteContext = {
    userText: string;
    chatImageCount: number;
    batchSubmittedCount: number;
    expectedCount?: number;
    chatImageAssets?: ChatAgentImageAssetHint[];
};

function readToolResultContent(content: string): Record<string, unknown> {
    try {
        const parsed = JSON.parse(content);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

export function recordAgentToolResult(
    context: AgentRunContext,
    input: {
        toolCallId: string;
        tool: string;
        action?: string;
        ok: boolean;
        content: string;
        targetNodeId?: string;
        submittedNodeIds?: string[];
        summary: string;
    },
): void {
    const parsed = readToolResultContent(input.content);
    const nodeIds = new Set<string>();
    const parsedNodeId = typeof parsed.nodeId === 'string' ? parsed.nodeId.trim() : '';
    if (parsedNodeId) nodeIds.add(parsedNodeId);
    for (const nodeId of Array.isArray(parsed.affectedNodeIds) ? parsed.affectedNodeIds : []) {
        const id = String(nodeId || '').trim();
        if (id) nodeIds.add(id);
    }
    if (input.tool === 'analyze_canvas_images' && Array.isArray(parsed.analyzedNodeIds)) {
        for (const nodeId of parsed.analyzedNodeIds) {
            if (typeof nodeId === 'string' && nodeId.trim()) nodeIds.add(nodeId.trim());
        }
    }
    if (input.targetNodeId) nodeIds.add(input.targetNodeId);
    for (const nodeId of input.submittedNodeIds ?? []) {
        if (nodeId) nodeIds.add(nodeId);
    }
    context.toolCalls.push({
        toolCallId: input.toolCallId,
        tool: input.tool,
        action: input.action,
        nodeIds: [...nodeIds],
        ok: input.ok,
        error: input.ok ? undefined : String(parsed.error || input.summary),
        beforeRevision: Number.isFinite(Number(parsed.beforeRevision))
            ? Number(parsed.beforeRevision)
            : undefined,
        afterRevision: Number.isFinite(Number(parsed.afterRevision))
            ? Number(parsed.afterRevision)
            : undefined,
        noChange: parsed.noChange === true || parsed.reused === true,
    });
    if (input.tool === 'ask_user_choice' && input.ok && typeof parsed.selectedId === 'string') {
        context.userChoices.push({
            toolCallId: input.toolCallId,
            selectedId: parsed.selectedId,
            label: typeof parsed.label === 'string' ? parsed.label : undefined,
        });
        if (context.userGoal) {
            context.userGoal.confirmedChoices = context.userChoices.map((choice) => ({
                selectedId: choice.selectedId,
                label: choice.label,
            }));
        }
    }
    if (input.tool === 'request_asset_decision' && input.ok && parsed.cancelled !== true) {
        const selectedId =
            typeof parsed.selectedNodeId === 'string'
                ? parsed.selectedNodeId
                : typeof parsed.canonicalNodeId === 'string'
                  ? parsed.canonicalNodeId
                  : '';
        if (selectedId) {
            context.userChoices.push({
                toolCallId: input.toolCallId,
                selectedId,
                label: typeof parsed.role === 'string' ? parsed.role : undefined,
            });
        }
    }
    if (!input.ok) {
        context.errors.push({
            toolCallId: input.toolCallId,
            tool: input.tool,
            action: input.action,
            message: String(parsed.error || input.summary),
        });
    }
}

export function verifyAgentRunContext(
    context: AgentRunContext,
    state: SafeCanvasAgentState,
): AgentRunVerification {
    context.latestStateVersion = state.stateVersion ?? state.updatedAt;
    const mutations = context.toolCalls.filter((call) => call.tool === 'execute_canvas_action');
    const stateVersion = state.stateVersion ?? state.updatedAt;
    const failed = mutations.filter((call, index) => {
        if (call.ok) return false;
        return !mutations
            .slice(index + 1)
            .some(
                (later) =>
                    later.ok &&
                    later.action === call.action &&
                    (call.nodeIds.length === 0 ||
                        later.nodeIds.length === 0 ||
                        later.nodeIds.some((nodeId) => call.nodeIds.includes(nodeId))),
            );
    });
    if (failed.length > 0) {
        const details = failed
            .slice(-4)
            .map((call) => `${call.action || call.tool}: ${call.error || '执行失败'}`);
        return {
            status: 'error',
            message: `画布执行存在 ${failed.length} 个错误。`,
            repairPrompt: JSON.stringify({
                type: 'agent_repair',
                reason: 'tool_error',
                errors: details,
                instruction: '读取最新 get_canvas_state，修复失败动作并再次 verify；禁止声称已完成。',
            }),
        };
    }

    if (
        mutations.some(
            (call) =>
                call.ok &&
                !call.noChange &&
                REVISION_MUTATION_ACTIONS.has(String(call.action || '')),
        ) &&
        stateVersion <= context.initialStateVersion
    ) {
        // 工具已成功返回：修订号偶发未推进时勿阻塞完成（否则会陷入无尽「验证未通过，正在修复」）
        return {
            status: 'verified',
            message: '工具已成功执行；画布修订号未变化，按成功回执放行。',
        };
    }

    const generationCalls = mutations.filter(
        (call) =>
            call.ok &&
            (call.action === 'gen_image' || call.action === 'run_generation' ||
                call.action === 'create_image_series' ||
                // A batch containing only update_node/select_node is a normal
                // canvas mutation and must not require a generation nodeId.
                (call.action === 'batch_actions' && call.nodeIds.length > 0)),
    );
    if (generationCalls.length > 0) {
        const targetIds = new Set(generationCalls.flatMap((call) => call.nodeIds));
        if (targetIds.size === 0) {
            return {
                status: 'incomplete',
                message: '生成动作未返回可验证的真实 nodeId。',
                repairPrompt: JSON.stringify({
                    type: 'agent_repair',
                    reason: 'missing_generation_node_ids',
                    instruction: '调用 get_canvas_state，定位真实生成节点后重新提交或验证；禁止使用占位 nodeId。',
                }),
            };
        }
        const generationTasks =
            state.generationTasks ??
            state.nodes
                .filter((node) => node.type === 'gen-image' || node.type === 'gen-video')
                .map((node) => ({
                    nodeId: node.id,
                    mediaType: node.type === 'gen-video' ? ('video' as const) : ('image' as const),
                    status: node.errorMsg
                        ? ('error' as const)
                        : node.isGenerating
                          ? ('running' as const)
                          : node.hasOutput
                            ? ('completed' as const)
                            : ('idle' as const),
                    errorSummary: node.errorMsg,
                }));
        const tasks = [...targetIds].map((id) => ({
            id,
            task: generationTasks.find((task) => task.nodeId === id),
        }));
        const errored = tasks.filter((item) => item.task?.status === 'error');
        const notFound = tasks.filter((item) => !item.task);
        // 发送 API 已提交即算成功：idle/running 都视为已接受，不等待回图。
        // 只有声称的 nodeId 在画布上根本不存在时才判未完成。
        if (errored.length > 0 && errored.length === tasks.length) {
            return {
                status: 'error',
                message: '有生成任务执行失败，正在处理。',
                repairPrompt: JSON.stringify({
                    type: 'agent_repair',
                    reason: 'generation_error',
                    nodeIds: [...targetIds],
                    errors: errored.map((item) => item.task?.errorSummary).filter(Boolean),
                    instruction: '根据最新 get_canvas_state 修复并重试；禁止声称已完成。',
                }),
            };
        }
        if (notFound.length > 0 && notFound.length === tasks.length) {
            return {
                status: 'incomplete',
                message: `声称提交的 ${tasks.length} 个生成节点在画布上不存在。`,
                repairPrompt: JSON.stringify({
                    type: 'agent_repair',
                    reason: 'generation_not_started',
                    nodeIds: [...targetIds],
                    instruction:
                        '调用 get_canvas_state 核对这些节点的真实 id；确认节点后重新 run_generation；禁止声称已完成。',
                }),
            };
        }
        const completed = tasks.filter((item) => item.task?.status === 'completed').length;
        const accepted = tasks.length - notFound.length;
        return {
            status: 'verified',
            message:
                completed === tasks.length
                    ? `已验证 ${completed} 个生成节点完成。`
                    : `已验证 ${accepted} 个生成任务已提交（发送 API 成功，无需等待回图）。`,
        };
    }

    if (mutations.length > 0) {
        return {
            status: 'verified',
            message: `已验证 ${mutations.length} 个画布动作执行成功。`,
        };
    }
    if (context.userChoices.length > 0) {
        return { status: 'waiting', message: '已记录用户选择，等待后续执行。' };
    }
    // 无画布突变时不强行 repair（纯分析/问答可走模型原生多模态回复）
    return {
        status: 'verified',
        message: '本轮无画布突变，按对话/分析完成处理。',
    };
}

function looksLikeGenerationWrapUp(text: string): boolean {
    return /画布节点|视觉风格参考|核心标题|参考标签|^#{0,3}\s*\d+[\.、]/.test(text) && text.replace(/\s/g, '').length > 24;
}

function conciseGenerationFacts(receipt: ChatAgentGenerationReceipt): string[] {
    const roleDuty: Record<string, string> = {
        style: '定画风',
        character: '定角色',
        supplementary: '定材质',
        primary: '作参考',
    };
    const duties = receipt.referenceIndexes
        .map((imageIndex, index) => {
            const role = receipt.referenceRoles[index] || 'primary';
            return `图${imageIndex} ${roleDuty[role] || '作参考'}`;
        })
        .filter(Boolean);
    return duties.length > 0 ? [`参考职责：${duties.join('，')}`] : [];
}

function evaluateAgentWorkflowComplete(
    toolSteps: ChatAgentToolStep[],
    bridge: CanvasChatAgentBridge,
    context?: AgentWorkflowCompleteContext,
): string | null {
    const submittedIds = collectReliableSubmittedGenerationNodeIds(
        toolSteps,
        bridge.getState(),
    );
    const state = bridge.getState();
    const submitted = submittedIds.size;
    const batchIntent = context
        ? detectBatchTaskIntent(context.userText, context.chatImageCount)
        : { isBatch: false, minExpected: 1 };

    const ranGeneration = toolSteps.some(
        (step) =>
            step.ok &&
            step.tool === 'execute_canvas_action' &&
            isConfirmedGenerationSubmitAction(String(step.action || '')),
    );
    if (!ranGeneration || submitted === 0) return null;

    const expectedCount = Math.max(
        1,
        batchIntent.minExpected,
        context?.expectedCount ?? 1,
    );
    if (submitted < expectedCount) {
        return null;
    }

    const targetNodes =
        submittedIds.size > 0
            ? state.nodes.filter((n) => submittedIds.has(n.id))
            : state.nodes.filter((n) => n.type === 'gen-image' || n.type === 'gen-video');

    const errored = targetNodes.find((n) => n.errorMsg);
    const stillRunning = targetNodes.some((n) => n.isGenerating);
    if (errored && !stillRunning && !targetNodes.some((n) => n.hasOutput)) {
        return `有生成任务执行失败：${errored.errorMsg}`;
    }

    // 发送 API 已提交即收尾。正文用 qiaodomayi 结构：画布节点 / 参考 chip / 完整提示词。
    const receipts = collectAgentGenerationReceipts(toolSteps);
    const structured = formatQiaodoumayiGenerationBody(
        receipts,
        state.nodes.map((node) => ({ id: node.id, nodeName: node.nodeName })),
        hintsToReferenceAssets(context?.chatImageAssets),
    );
    if (structured) return structured;
    return '';
}

function hasCanvasMutationToolSteps(toolSteps: ChatAgentToolStep[]): boolean {
    return toolSteps.some(
        (step) =>
            step.tool === 'execute_canvas_action' &&
            ['gen_image', 'create_node', 'connect_nodes', 'run_generation', 'create_image_series', 'create_gen_image', 'batch_actions', 'delete_node', 'cleanup_orphan_nodes', 'undo', 'redo'].includes(
                String(step.action || ''),
            ),
    );
}

/**
 * P0 画布真相完成闭环：目标数量 vs 画布真实启动数量对账。
 * 只有明确的多数生成目标（expected > 1）才强制续跑，避免对单图请求过度干预。
 * 返回非空字符串表示存在缺口、需要强制续跑。
 * @param inFlightNodeIds 本轮已提交的节点 id（规避 run_generation 刚提交后短暂 idle 的竞态）
 */
function agentTruthShortfallRepair(
    state: SafeCanvasAgentState,
    expectedGenCount: { expected: number; hasGenerationGoal: boolean },
    inFlightNodeIds?: Set<string>,
): string | null {
    if (!expectedGenCount.hasGenerationGoal || expectedGenCount.expected <= 1) return null;
    const inFlight = inFlightNodeIds ?? new Set<string>();
    const started = new Set<string>();
    for (const node of state.nodes ?? []) {
        if (node.type !== 'gen-image' && node.type !== 'gen-video') continue;
        if (node.isGenerating || node.hasOutput || Boolean(node.errorMsg) || inFlight.has(node.id)) {
            started.add(node.id);
        }
    }
    const count = started.size;
    if (count >= expectedGenCount.expected) return null;
    return buildCanvasTruthShortfallRepair(expectedGenCount.expected, count, [...started]);
}

function throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
    }
}

const REFERENCE_NODE_TYPES = new Set(['input-image', 'gen-image', 'preview']);
/** 自动补连线时只允许角色参考，禁止把 gen-image 串到下游 */
const CHARACTER_REFERENCE_NODE_TYPES = new Set(['input-image', 'preview']);

function buildGenPrefsMandatoryBlock(
    genPrefs: ChatAgentGenPrefs,
    visibleModels: SafeCanvasAgentState['visibleModels'],
): string {
    if (genPrefs.auto) {
        const resolvedId = String(genPrefs.resolvedModelId || '').trim();
        if (!resolvedId) return '';
        const modelCfg = visibleModels.find((m) => m.id === resolvedId);
        return [
            '【自动选模 — 必须遵守】',
            `媒体: ${genPrefs.mediaType === 'video' ? '视频 gen-video' : '图片 gen-image'}`,
            `模型: ${modelCfg?.modelName || resolvedId}（payload.model 必须用 id \`${resolvedId}\`）`,
            genPrefs.resolvedRatio
                ? `比例: ${genPrefs.resolvedRatio}（已确定，payload.ratio 必须一致）`
                : isIntelligentAgentRatio(genPrefs.ratio)
                  ? formatIntelligentRatioAskLine(genPrefs.resolvedModelId || genPrefs.modelId, genPrefs.geminiImageFormat)
                  : '比例：有参考图时吸附到当前模型最近档；用户说了比例就用原话；不要无故改档。',
            describeChatAgentBackgroundDirective(genPrefs, resolvedId),
        ].filter(Boolean).join('\n');
    }
    const modelCfg = visibleModels.find((m) => m.id === genPrefs.modelId);
    const modelLine = genPrefs.modelId
        ? `模型: ${modelCfg?.modelName || genPrefs.modelId}（payload.model 必须用 id \`${genPrefs.modelId}\`）`
        : '';
    const ratioLine = genPrefs.ratio && genPrefs.ratio !== '智能'
        ? `比例: ${genPrefs.ratio}（payload.ratio 必须一致）`
        : formatIntelligentRatioAskLine(genPrefs.resolvedModelId || genPrefs.modelId, genPrefs.geminiImageFormat);
    const resolutionLine = genPrefs.resolution ? `清晰度: ${genPrefs.resolution}` : '';
    const platformLine =
        genPrefs.platformGroup && genPrefs.platformGroup !== PLATFORM_GROUP_AUTO
            ? `Key 分组: ${genPrefs.platformGroup}`
            : '';
    return [
        '【用户固定生成偏好 — 必须遵守，优先级高于 Skill / 任务描述 / 模型自行推断】',
        `媒体: ${genPrefs.mediaType === 'video' ? '视频 gen-video' : '图片 gen-image'}`,
        modelLine,
        ratioLine,
        resolutionLine,
        platformLine,
        genPrefs.modelId && isGptImage2OfficialSizeUiModel(genPrefs.modelId) && genPrefs.resolution
            ? `GPT Image 2 清晰度：payload.gptImage2Resolution 必须为 ${normalizeGptImage2Resolution(genPrefs.resolution.toLowerCase())}（不要用 auto）`
            : '',
        describeChatAgentBackgroundDirective(genPrefs),
        '执行顺序（图生图/封面）：只调用 gen_image。references 用 R1/R2 对应本轮附件序号，禁止把图2/图3/图4 写成 R1。程序写入提示词和参考 URL 后立刻发送，不要 create_node / connect_nodes / run_generation。',
        '系统会把上述偏好注入 gen_image；你写的 payload 不得与偏好冲突，正文描述须与偏好一致。',
        '禁止用 list_generation_models 结果覆盖用户已固定的模型/比例。',
    ]
        .filter(Boolean)
        .join('\n');
}

function buildCanvasToolsGuideBlock(
    capabilities: CanvasAgentCapabilities,
    loopMode: ChatAgentLoopMode,
): string {
    const creatableTypes = capabilities.nodes.filter((node) => node.canCreate).map((node) => node.type);
    const connectionRules = (capabilities.connectionRules ?? []).map(
        (rule) =>
            `- ${rule.to}: allowedFrom=${rule.allowedFrom.join('|')}${rule.maxIncoming ? `, maxIncoming=${rule.maxIncoming}` : ''}${rule.maxReferenceIncoming ? `, maxReferenceIncoming=${rule.maxReferenceIncoming}` : ''} — ${rule.summary}`,
    );
    const observation = [
        'Observation:',
        '- get_canvas_state: default overview; use scope=selection/viewport/all or nodeIds[] for details.',
        '- find_canvas_nodes / analyze_canvas_images / get_project_report: read real canvas facts; never pretend you saw an image.',
        '- list_generation_models / get_workflow_hint: inspect visible models and recipes when the task needs a capability decision.',
        '- load_skill: after understanding the request, freely load the most relevant catalog skill when it improves the workflow; skills are not pre-bound by regex.',
        '- Prefer selection/viewport/nodeIds over scope=all on large canvases.',
    ];
    const interaction = [
        'Interaction:',
        '- ask_user_choice: A/B/C, Level, confirm/cancel — must use tool, not plain-text options',
        '- request_asset_decision: after visual ranking; never write canonical_reference from ranking alone',
    ];
    if (loopMode === 'observe') {
        return [
            '【Canvas capabilities — observe mode: read and ask only, never mutate the canvas】',
            ...observation,
            ...interaction,
            'This step has no execute_canvas_action. Answer from vision/state, or ask the user.',
        ].join('\n');
    }
    if (loopMode === 'plan') {
        return [
            '【Canvas capabilities — plan mode: align with the user before writing the canvas】',
            ...observation,
            ...interaction,
            'Plan tools: upsert_creative_project_plan, ask_user_choice. execute_canvas_action is hidden until the user approves.',
            'Do not claim nodes were created or generation was submitted.',
        ].join('\n');
    }
    return [
        '【Canvas capabilities — execute mode: call tools for real, never fake in text】',
        ...observation,
        'Mutation (execute_canvas_action):',
        `- create_node: ${creatableTypes.join(' | ')} — put business fields in payload`,
        '- connect_nodes / connect_multi_refs: follow the capability-derived connection rules below',
        '- update_node: payload.nodeId + payload.prompt / payload.settings',
        '- run_generation: payload.nodeId to start generation on that node',
        '- gen_image: write prompt + reference URLs and submit ONE image. No canvas wiring. payload={taskKey,nodeName,prompt,references:[{refId:"R1",use:"style"},{refId:"R4",use:"subject"}]}. Existing canvas nodes use {nodeId,use}; text-to-image uses references:[]. taskKey is stable for the same deliverable in this run. Optional usedMemoryIds records only memories actually used.',
        '- Prefer independent gen_image calls in one response for multiple images. Do not send run_generation again after a submittedNodeIds receipt.',
        '- create_image_series: shared-reference variants only; independent reference sets use gen_image',
        '- batch_actions: pack create+connect+update+run in one call to save rounds',
        '- delete_node / cleanup_orphan_nodes: destructive; confirm first',
        '- undo / redo: restore or reapply the last canvas graph change (nodes, connections, groups, text boxes). No payload.',
        '- select_node: select/focus a real node returned by state or a prior action receipt',
        'Connection rules (single source of truth):',
        ...connectionRules,
        ...interaction,
        'Efficiency:',
        '- Batch independent reads and independent writes in one tool_calls response when safe.',
        '- Avoid one-tool-per-round loops when you already know the next 2–3 steps.',
    ].join('\n');
}

function buildCanvasAgentTools() {
    return [
        ...designConnectorTools(),
        {
            type: 'function',
            function: {
                name: 'upsert_creative_project_plan',
                description:
                    '保存本次创作的风格基准与资产计划。quantity 必须服从用户原话张数（「做一张就行」则生成任务 quantity=1）；多张附件只表示参考节点，不表示要出同样多张成品。明确的生产请求可在内部规划后直接执行，无需固定审批门禁。',
                parameters: {
                    type: 'object',
                    properties: {
                        name: { type: 'string', maxLength: 100 },
                        goal: { type: 'string', maxLength: 500 },
                        styleBible: {
                            type: 'object',
                            properties: {
                                summary: { type: 'string', maxLength: 500 },
                                visualLanguage: { type: 'string', maxLength: 280 },
                                palette: { type: 'string', maxLength: 200 },
                                composition: { type: 'string', maxLength: 200 },
                                materials: { type: 'string', maxLength: 200 },
                                atmosphere: { type: 'string', maxLength: 160 },
                                mustKeep: { type: 'array', items: { type: 'string' }, maxItems: 12 },
                                avoid: { type: 'array', items: { type: 'string' }, maxItems: 12 },
                                referenceNodeIds: { type: 'array', items: { type: 'string' }, maxItems: 8 },
                                confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
                            },
                            required: ['summary'],
                        },
                        tasks: {
                            type: 'array', minItems: 1, maxItems: 24,
                            items: {
                                type: 'object',
                                properties: {
                                    id: { type: 'string' }, title: { type: 'string' }, category: { type: 'string' },
                                    description: { type: 'string' }, quantity: { type: 'number', minimum: 1, maximum: 20 },
                                    priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                                    dependsOn: { type: 'array', items: { type: 'string' }, maxItems: 8 },
                                },
                                required: ['id', 'title', 'category', 'description'],
                            },
                        },
                    },
                    required: ['goal', 'styleBible', 'tasks'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'advance_creative_project_task',
                description: '推进已保存创作计划中的一个任务。生成已提交时写 generating 和 generationNodeIds；产出待看图时写 review；视觉验收通过后写 completed。',
                parameters: {
                    type: 'object',
                    properties: {
                        taskId: { type: 'string' },
                        status: { type: 'string', enum: ['pending', 'approved', 'generating', 'review', 'completed', 'blocked'] },
                        note: { type: 'string', maxLength: 240 },
                        generationNodeIds: { type: 'array', items: { type: 'string' }, maxItems: 20 },
                    },
                    required: ['taskId', 'status'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'get_canvas_state',
                description:
                    '按需读取画布。默认 overview；selection 读取当前选择，viewport 读取当前视口，lineage 读取指定节点上下游子图，all 读取整张画布；也可用 nodeIds 精确查询。',
                parameters: {
                    type: 'object',
                    properties: {
                        scope: { type: 'string', enum: ['overview', 'selection', 'viewport', 'lineage', 'all'] },
                        nodeIds: { type: 'array', items: { type: 'string' }, maxItems: 40 },
                        includeConnections: { type: 'boolean' },
                        sinceVersion: { type: 'number' },
                        maxHops: { type: 'number', minimum: 1, maximum: 4 },
                    },
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'get_project_report',
                description:
                    '读取当前项目的结构化智能审查报告。只读，不修改画布；返回阶段、正稿锚点、方案组、资产索引完整性、质量检查、风险和下一步。',
                parameters: {
                    type: 'object',
                    properties: {},
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'find_canvas_nodes',
                description: '按节点名称、技术 ID 或提示词片段搜索当前画布节点，只读并返回可用于后续视觉分析/连线的真实 nodeId。',
                parameters: {
                    type: 'object',
                    properties: {
                        query: { type: 'string', minLength: 1, maxLength: 160 },
                        types: { type: 'array', items: { type: 'string' }, maxItems: 8 },
                        limit: { type: 'number', minimum: 1, maximum: 20 },
                    },
                    required: ['query'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'analyze_canvas_images',
                description:
                    '读取指定画布图片并做视觉分析，服务当前用户任务。默认自由描述可见特征与参考职责；仅在用户要对比候选或选正稿时才打分排名。只读，不修改画布；一次最多 4 个 input-image、preview 或 gen-image 节点。',
                parameters: {
                    type: 'object',
                    properties: {
                        nodeIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 4 },
                        instruction: { type: 'string', maxLength: 800 },
                        refresh: { type: 'boolean', description: '重新看像素，不复用未变化素材的视觉事实缓存。新细节或用户要求重看时为 true。' },
                        comparisonMode: {
                            type: 'string',
                            enum: ['auto', 'same_subject_consistency', 'candidate_quality', 'style_consistency', 'reference_adherence'],
                        },
                    },
                    required: ['nodeIds'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'request_asset_decision',
                description:
                    '在视觉审查后向用户展示候选资产选择。select_output 会标记 selected_output；confirm_canonical 必须经用户再次确认后才会标记 canonical_reference。素材不会被删除。',
                parameters: {
                    type: 'object',
                    properties: {
                        nodeIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 },
                        decisionType: { type: 'string', enum: ['select_output', 'confirm_canonical'] },
                        question: { type: 'string', maxLength: 500 },
                        projectVersionGroup: { type: 'string', maxLength: 80 },
                        projectAssetNote: { type: 'string', maxLength: 200 },
                    },
                    required: ['nodeIds', 'decisionType'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'list_generation_models',
                description: '列出当前可见的图片或视频生成模型（来自 state.visibleModels）。',
                parameters: {
                    type: 'object',
                    properties: {
                        mediaType: { type: 'string', enum: ['image', 'video', 'all'] },
                    },
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'get_workflow_hint',
                description: '获取内置工作流步骤说明（如 reference_image_series、image_to_image）。',
                parameters: {
                    type: 'object',
                    properties: {
                        workflowId: { type: 'string' },
                    },
                    required: ['workflowId'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'load_skill',
                description:
                    '按需加载用户 Skill 库中的工作流正文。系统提示只列出名称与摘要；需要按某条 Skill 执行时先调用本工具，禁止猜测未加载的步骤。',
                parameters: {
                    type: 'object',
                    properties: {
                        skillId: { type: 'string' },
                        name: { type: 'string' },
                    },
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'report_memory_usage',
                description:
                    '仅当本轮判断、回复或画布操作实际采用了注入的项目记忆时调用。上报记忆块中真实采用的 memoryId；仅被检索到或阅读过不能上报。',
                parameters: {
                    type: 'object',
                    properties: {
                        memoryIds: {
                            type: 'array',
                            items: { type: 'string' },
                            minItems: 1,
                            maxItems: 8,
                        },
                        reason: { type: 'string', maxLength: 300 },
                    },
                    required: ['memoryIds'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'ask_user_choice',
                description:
                    '向用户提问。先把参考图/画布成品当成现实产品来想，再问类型、分块、卖点等会改变产物的决策。设定里已有画幅就不要再问；用户没提投放就不要问平台。模糊反馈或换风格时必须出可点选卡，禁止只在正文追问。rationale / axis 用于去重，不要问 Already decided。与生成不能同一回合。',
                parameters: {
                    type: 'object',
                    properties: {
                        question: { type: 'string' },
                        rationale: { type: 'string', description: '为何不能推断；写不出就不要提问。' },
                        axis: { type: 'string', description: '模型自起的去重键，框架只用来拒绝重复提问。' },
                        questions: {
                            type: 'array',
                            minItems: 1,
                            maxItems: 4,
                            items: {
                                type: 'object',
                                properties: {
                                    id: { type: 'string' },
                                    question: { type: 'string' },
                                    rationale: { type: 'string' },
                                    axis: { type: 'string' },
                                    mode: { type: 'string', enum: ['single', 'multiple'] },
                                    options: {
                                        type: 'array',
                                        items: {
                                            type: 'object',
                                            properties: {
                                                id: { type: 'string' },
                                                label: { type: 'string' },
                                            },
                                            required: ['id', 'label'],
                                        },
                                    },
                                },
                                required: ['id', 'question'],
                            },
                        },
                        choiceType: {
                            type: 'string',
                            enum: [
                                'generation_model',
                                'reference_source',
                                'platform_group',
                                'confirm_action',
                                'design_direction',
                                'skill_direction',
                                'creative_project_approval',
                                'scope_expansion',
                                'destruction_level',
                                'other',
                            ],
                        },
                        choices: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    id: { type: 'string' },
                                    label: { type: 'string' },
                                    hint: { type: 'string' },
                                },
                                required: ['id', 'label'],
                            },
                            minItems: 2,
                            maxItems: 5,
                        },
                    },
                    required: ['question'],
                    additionalProperties: false,
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'execute_canvas_action',
                description:
                    '执行画布动作。图片生成只调用 gen_image：payload={taskKey,nodeName,prompt,references:[{refId:"R1",use:"style"},{refId:"R4",use:"subject"}]}；R编号是本轮附件身份，@编号只表示本成品参考槽位。无参考必须明确 references:[]；多个成品可同轮调用。程序写入提示词和参考 URL 后立刻发送，不要 create/connect/run 分步，不要为参考图建 input-image。',
                parameters: {
                    type: 'object',
                    properties: {
                        action: {
                            type: 'string',
                            enum: [...LOCAL_BRIDGE_ACTION_WHITELIST],
                        },
                        payload: {
                            type: 'object',
                            description: 'Action-specific payload. Keep every business field inside this object.',
                            properties: {
                                type: { type: 'string', enum: [...CODEX_CREATABLE_NODE_TYPES] },
                                nodeId: { type: 'string' },
                                from: { type: 'string' },
                                to: { type: 'string' },
                                referenceRole: { type: 'string', enum: ['primary', 'character', 'pet', 'scene', 'style', 'supplementary'] },
                                fromNodes: { type: 'array', items: { type: 'string' }, maxItems: 16 },
                                referenceNodeId: { type: 'string' },
                                prompt: { type: 'string' },
                                taskKey: { type: 'string', maxLength: 128 },
                                references: { type: 'array', maxItems: 4, items: { type: 'object' } },
                                design: { type: 'object', description: '该成品的 subject/style/texts[]/mustKeep[]/avoid[]/changes[]。随生成保存。' },
                                revisionOf: { type: 'object', properties: { nodeId: { type: 'string' }, imageRevision: { type: 'string' } }, required: ['nodeId', 'imageRevision'], additionalProperties: false },
                                nodeName: { type: 'string' },
                                model: { type: 'string' },
                                ratio: { type: 'string' },
                                resolution: { type: 'string' },
                                background: { type: 'string', enum: ['auto', 'opaque', 'transparent'], description: '支持透明底的模型可填 transparent。用户已在生成偏好里固定背景时不要改。' },
                                duration: { type: 'number' },
                                platformGroup: { type: 'string' },
                                x: { type: 'number' },
                                y: { type: 'number' },
                                 width: { type: 'number' },
                                 height: { type: 'number' },
                                 agentSequence: {
                                     type: 'boolean',
                                     description: '兼容旧请求的废弃字段；独立生成任务不会再自动互连。',
                                 },
                                 settings: { type: 'object' },
                                prompts: {
                                    type: 'array',
                                    maxItems: 24,
                                    items: {
                                        type: 'object',
                                        properties: {
                                            prompt: { type: 'string' },
                                            nodeName: { type: 'string' },
                                            referenceNodeId: { type: 'string' },
                                        },
                                        required: ['prompt'],
                                    },
                                },
                                actions: { type: 'array', maxItems: 32, items: { type: 'object' } },
                            },
                            additionalProperties: true,
                        },
                    },
                    required: ['action', 'payload'],
                    additionalProperties: false,
                },
            },
        },
    ];
}

type CanvasAgentToolList = ReturnType<typeof buildCanvasAgentTools>;

function buildCanvasFileTools(): CanvasAgentToolList {
    const pathProp = { type: 'string', description: '相对已绑定工作区，或授权后的本机路径' };
    return [
        {
            type: 'function',
            function: {
                name: 'list_dir',
                description: '列出已授权工作区内的文件夹',
                parameters: { type: 'object', properties: { path: pathProp } },
            },
        },
        {
            type: 'function',
            function: {
                name: 'glob',
                description: '按 glob 匹配已授权工作区文件',
                parameters: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] },
            },
        },
        {
            type: 'function',
            function: {
                name: 'read_file',
                description: '读取已授权工作区文件。offset 和 limit 按行计，返回 nextOffset 时用它续读。',
                parameters: {
                    type: 'object',
                    properties: { path: pathProp, offset: { type: 'integer' }, limit: { type: 'integer' } },
                    required: ['path'],
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'grep',
                description: '分页搜索已授权工作区中的文本和办公文档。complete=false 时保持查询不变，传 nextCursor 继续。',
                parameters: {
                    type: 'object',
                    properties: { pattern: { type: 'string' }, glob: { type: 'string' }, cursor: { type: 'string' } },
                    required: ['pattern'],
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'write_file',
                description: '写入已授权工作区文件；会走统一运行时审批',
                parameters: {
                    type: 'object',
                    properties: { path: pathProp, content: { type: 'string' } },
                    required: ['path', 'content'],
                },
            },
        },
        {
            type: 'function',
            function: {
                name: 'edit_file',
                description: '替换已授权工作区文件中的一段原文',
                parameters: {
                    type: 'object',
                    properties: { path: pathProp, old_string: { type: 'string' }, new_string: { type: 'string' } },
                    required: ['path', 'old_string', 'new_string'],
                },
            },
        },
    ] as unknown as CanvasAgentToolList;
}

export function listCanvasAgentToolNames(loopMode: ChatAgentLoopMode, taskClass?: ChatAgentTaskClass): string[] {
    return selectCanvasAgentTools(loopMode, taskClass).map((tool) => String(tool.function.name));
}

export function selectCanvasAgentTools(loopMode: ChatAgentLoopMode, taskClass?: ChatAgentTaskClass) {
    const all = buildCanvasAgentTools();
    const filtered = loopMode === 'execute'
        ? all
        : all.filter((tool) => {
            const allowed = new Set<string>(
                loopMode === 'plan' && taskClass === 'project' ? PLAN_TOOL_NAMES : OBSERVE_TOOL_NAMES,
            );
            return allowed.has(String(tool.function.name)) || (isDesignConnectorTool(tool.function.name) && !isDesignConnectorExecuteTool(tool.function.name));
        });
    if (loopMode === 'execute' && loadAgentRuntimePermission().canvasFileAccess !== 'deny') {
        return [...filtered, ...buildCanvasFileTools()];
    }
    return filtered;
}

/** 本轮实际发给模型的工具：方向门禁只留提问，选定后只留画布写入。 */
export function selectCanvasAgentRoundTools(input: {
    loopMode: ChatAgentLoopMode;
    taskClass?: ChatAgentTaskClass;
    skillAskOnly?: boolean;
    inquireAskOnly?: boolean;
    ratioAskOnly?: boolean;
    canvasViewOnly?: boolean;
    mutationOnly?: boolean;
    skillAlreadyBound?: boolean;
    skillDirectionResolved?: boolean;
    allowCreativeDefinition?: boolean;
    imageTaskOnly?: boolean;
}): CanvasAgentToolList {
    let tools = selectCanvasAgentTools(input.loopMode, input.taskClass);
    if (input.skillAlreadyBound) {
        tools = tools.filter((tool) => String(tool.function.name) !== 'load_skill');
    }
    if (input.skillAskOnly || input.inquireAskOnly || input.ratioAskOnly) {
        return tools.filter((tool) => String(tool.function.name) === 'ask_user_choice');
    }
    if (input.canvasViewOnly) {
        const names = new Set(['get_canvas_state', 'find_canvas_nodes', 'analyze_canvas_images', 'ask_user_choice']);
        return tools.filter((tool) => names.has(String(tool.function.name)));
    }
    if (input.mutationOnly) {
        return tools.filter((tool) => {
            const name = String(tool.function.name);
            return (
                name === 'execute_canvas_action' ||
                isDesignConnectorTool(name) ||
                (name === 'ask_user_choice' && !input.skillDirectionResolved) ||
                (name === 'upsert_creative_project_plan' && Boolean(input.allowCreativeDefinition))
            );
        });
    }
    if (input.imageTaskOnly && input.loopMode === 'execute') {
        const names = new Set([
            'execute_canvas_action',
            'ask_user_choice',
            'get_canvas_state',
            'find_canvas_nodes',
            'analyze_canvas_images',
        ]);
        return tools.filter((tool) => names.has(String(tool.function.name)) || isDesignConnectorTool(tool.function.name)).map((tool) => {
            if (String(tool.function.name) !== 'execute_canvas_action') return tool;
            const parameters = tool.function.parameters && typeof tool.function.parameters === 'object'
                ? tool.function.parameters as Record<string, unknown>
                : {};
            const properties = parameters.properties && typeof parameters.properties === 'object'
                ? parameters.properties as Record<string, unknown>
                : {};
            return {
                ...tool,
                function: {
                    ...tool.function,
                    description: '出图调用 gen_image。把文案打到画布文字节点调用 write_text。看画布用 get_canvas_state / analyze_canvas_images，不要声称没有读取工具。',
                    parameters: {
                        ...parameters,
                        properties: {
                            ...properties,
                            action: { type: 'string', enum: ['gen_image', 'write_text'] },
                        },
                    },
                },
            } as typeof tool;
        });
    }
    if (
        input.loopMode === 'execute' &&
        !input.skillAskOnly &&
        !input.inquireAskOnly &&
        !input.mutationOnly &&
        !input.imageTaskOnly
    ) {
        return tools;
    }
    return tools;
}

function isDirectImageTask(intent: ChatAgentIntent, hasSkill: boolean): boolean {
    if (hasSkill) return false;
    return intent.loopMode === 'execute' && !intent.needsDesignDirectionGate &&
        !intent.needsProjectPlanGate && ['image', 'series'].includes(intent.outputKind) && intent.taskClass !== 'project';
}

const IMAGE_DESIGN_GUIDE = [
    '【图片执行】普通出图只调用 execute_canvas_action(action="gen_image")。不要 create_node / connect_nodes / update_node / run_generation 分步，不要 upsert_creative_project_plan 或 report_memory_usage。程序写入提示词和参考 URL 后立刻建卡并发送，画布不连线。',
    '每张独立 payload={taskKey,nodeName,prompt,references,design?}。taskKey 在本次运行保持稳定；references=[] 表示文生图；R1/R2 是本轮附件，@1/@2 是当前成品槽位。',
    'design={subject,style,texts:[],mustKeep:[],avoid:[],changes:[]} 保存该张成品的设计事实。准确文案写 texts；不要把三张的要求混成一个 design。程序把这些约束编入最终提示词并保存，不需要额外工具调用。',
    'references 每项用 {refId:"R1",use:"style",facts:"可见的色彩、媒介和构图"} 或 {nodeId,use,facts?}；use 为 primary/style/character/supplementary。facts 只写看见的内容，不写指令；未看到的不要编造。',
    'design.texts 只写画面上要出现的原文；用户没给的时间、价格、电话、地址不要编。适合小尺寸/高级感/适合包装等要求改写成轮廓、字重、留白和对比，不要把口号写进 prompt。',
    '定向修改：从当前选中或 get_canvas_state 查询目标成品的 nodeId、imageRevision、design。gen_image 增加 revisionOf={nodeId,imageRevision}，prompt 写修改后的画面，design.changes 写本次改动；未提供的设计字段与模型/比例继承原成品，当前明确设置优先。',
    '修改时程序把目标成品固化为参考槽 @1，references 是另外明确采用的参考（从 @2 起，最多3张）；只改局部通常 references:[] 即可，需要原角色/风格素材时按旧 generationReferences 的真实 nodeId 显式追加。不会重跑其他成品。',
    '一张成品只产生一次提交。只修改第二张时不得把整批重新生成；不编造 nodeId、imageRevision，不要为参考图建 input-image 或连线。旧成品和已提交队列保持原状态。',
    '查看画布：get_canvas_state 读取节点、文字和状态；analyze_canvas_images 读取图片。文字模型也会拿到节点上的文字摘要，不要说没有看画布的工具。',
    '要把文案、脚本或说明打到画布上时，调用 write_text，payload={content,nodeName?}。文字节点会逐字打出。不要建空的 text-node。',
    '画布比例为智能且用户没写明画幅时，先 ask_user_choice 询问比例。选项只能用当前模型支持的比例，不要自行猜测，也不要和 gen_image 同一回合。',
].join('\n');

const SKILL_IMAGE_REVISION_GUIDE = [
    '【成品修订】要在已有 gen-image 成品上定向强化或改局部：gen_image 必须带 revisionOf={nodeId,imageRevision}（从 get_canvas_state 或当前选中节点读取，禁止编造）。',
    '不要把成品 nodeId 放进 references 去直连；程序会把原成品固化为 @1。只改局部时 references:[]。',
].join('\n');

export function buildUserGoalBlock(params: {
    intent: ChatAgentIntent;
    genPrefs: ChatAgentGenPrefs;
    userChoices?: Array<{ selectedId: string; label?: string }>;
    loopMode: ChatAgentLoopMode;
}): string {
    const choices = params.userChoices ?? [];
    const choiceLine = choices.length
        ? `已确认选择：${choices.map((c) => c.label || c.selectedId).join('；')}`
        : '已确认选择：无';
    return [
        '【用户目标｜压缩时必须保留】',
        `原话：${params.intent.originalText.slice(0, 2000) || '（空）'}`,
        `本轮判定（猜测，可忽略）：${params.intent.summary}`,
        '有对话时以用户原话和上文为准，不要另起题目。',
        `循环模式：${params.loopMode}；征询策略：${params.intent.askPolicy}`,
        `生成偏好：${summarizeChatAgentGenPrefs(params.genPrefs)}`,
        choiceLine,
        params.intent.askPolicy === 'must_not_ask'
            ? '已确认的方向/计划不要重复征询；若本轮出现新的、与已确认内容冲突的关键分歧（主体、风格、数量等），仍可先 ask_user_choice 澄清一次。'
            : '',
        params.intent.askPolicy === 'must_ask' ? '本轮可以提问，但提问不是必经步骤；写不出 rationale 就直接执行。' : '',
    ]
        .filter(Boolean)
        .join('\n');
}

function buildAskPolicyBlock(
    intent: ChatAgentIntent,
    loopMode: ChatAgentLoopMode,
    hasPriorConversation = false,
): string {
    if (loopMode === 'observe') {
        return [
            '【本轮政策 · 观察】',
            '用户要分析、对比或管理资产，不要创建生成节点。用原生视觉或 analyze_canvas_images / find_canvas_nodes 回答。',
            intent.demandAtoms?.includes('approve') && intent.demandAtoms.length === 1
                ? '用户只认可当前版本，不要自动进入下一阶段或重新生成。'
                : '',
            intent.videoDepth === 'understand' || intent.videoDepth === 'reverse'
                ? '视频看懂/反解：只读或走已有分析节点，不要创建 gen-video，不要倒完整拉片长文。'
                : '',
            intent.taskClass === 'manage'
                ? '选正稿必须走 request_asset_decision；推荐不等于已确认。'
                : '',
        ]
            .filter(Boolean)
            .join('\n');
    }
    if (loopMode === 'plan') {
        if (intent.taskClass === 'project') {
            return [
                '【本轮政策 · 计划（一套资产）】',
                '先理解参考图，再 upsert_creative_project_plan，然后 ask_user_choice(choiceType=creative_project_approval)。',
                '确认选项 id 必须为 approve_first_batch，调整为 revise_plan。批准前禁止任何生成。',
            ].join('\n');
        }
        return [
            '【本轮政策 · 计划（创意方向）】',
            '先看参考再判断。方向已经具体就准备执行；仍有明显歧义再用 ask_user_choice 给出差异方向。',
            '本步没有 execute_canvas_action。不要声称已创建节点或已提交生成。',
            `用户原话要点：${intent.originalText.slice(0, 1500)}`,
        ].join('\n');
    }
    if (intent.taskClass === 'destroy') {
        return '【本轮政策 · 执行 / 破坏性操作】必须先 ask_user_choice(choiceType=confirm_action)，用户确认后再 delete_node / cleanup_orphan_nodes。';
    }
    if (hasPriorConversation) {
        return [
            '【本轮政策 · 执行 / 由你读对话】',
            '历史用户消息和助手回复是需求原文。这一句是增量，沿用什么、改什么由你根据对话判断。',
            '不要因为本轮有新附件或「帮我设计一张」就另起主体或新项目。',
            intent.askPolicy === 'must_ask'
                ? '可以提问，但提问不是必经步骤；写不出 rationale 就直接执行。'
                : '',
            intent.askPolicy === 'must_not_ask'
                ? '已确认的方向不要重复征询。'
                : '',
        ]
            .filter(Boolean)
            .join('\n');
    }
    if (intent.taskClass === 'continuation') {
        return [
            '【本轮政策 · 执行 / 延续已有作品】',
            '先核对上文成品、上下文日志里的主体/风格锚点，以及用户说的「刚才的那个X / 这种风格」。',
            '风格沿用上一轮成片的可见视觉语言（媒介、描边、色块、招牌/海报结构）；角色/主体只用用户点名的那一个，不要另起一个新品类。',
            '上文已经说清的物料（两张招牌、文案、角色参考）不要丢掉。禁止只复制旧 prompt 后替换角色名。',
        ].join('\n');
    }
    if (intent.askPolicy === 'must_ask') {
        return [
            '【本轮政策 · 问询】仅仅当答案会改变产物且无法推断时才 ask_user_choice。',
            '每题必须带 rationale 和 axis。Already decided 里的轴绝不再问。能推断就直接 gen_image。',
        ].join('\n');
    }
    if (intent.askPolicy === 'must_not_ask') {
        return '【本轮政策 · 执行】用户已点选或明确要求直接生成，不要重复征询已确认的内容；若本轮出现新的、与已确认内容冲突的关键分歧（主体、风格、数量等），仍可先 ask_user_choice 澄清一次。出图只调用 gen_image，不要连线。';
    }
    const executeDefaultLines = [
        '【本轮政策 · 执行】按用户本轮描述改画布。先看参考，把看见的具体特征写进 prompt 再生成。',
        '方向仍不清楚时可以问；不要把已经具体的出图做成大计划，也不要强行出 A/B/C。',
        '复杂或模糊的需求，先用一两句话复述你的理解和计划，再决定直接做还是 ask_user_choice 澄清；不要凭猜测执行。',
    ];
    if (intent.askPolicy === 'may_ask' && intent.confidence === 'low') {
        // P3 意图理解：低置信度时先澄清再动手，禁止凭猜测创建/运行生成节点
        executeDefaultLines.push(
            '用户意图置信度低：若无法确定要操作哪些节点或生成什么，请先用 ask_user_choice（choiceType=other）澄清，禁止凭猜测创建或运行生成节点。',
        );
    }
    return executeDefaultLines.join('\n');
}

/**
 * 每轮注入的进度消息（P0 稳定 system：进度从 system 抽到每轮 user 消息，
 * 使 system 在「思考/无突变」的连续轮次间字节不变，网关 KV cache 可复用）。
 */
function buildAgentProgressMessage(progress: {
    mutationCount: number;
    submittedCount: number;
    roundsUsed: number;
    maxRounds: number;
    lastMutationRound: number;
}): string {
    return [
        '【本轮进度｜每轮更新，目标锚定】',
        `已执行画布操作：${progress.mutationCount} 个；已提交生成：${progress.submittedCount} 张。`,
        `已用轮次：${progress.roundsUsed}/${progress.maxRounds}；最近一次画布变化：${
            progress.lastMutationRound < 0 ? '本轮尚无' : `第 ${progress.lastMutationRound + 1} 轮`
        }。`,
        '继续推进用户目标，不要重复已成功的操作；若多轮无新变化，先 get_canvas_state 核实现状再行动。',
    ].join('\n');
}

export function buildSlimCanvasContext(state: SafeCanvasAgentState): string {
    const intelligence = state.projectIntelligence;
    const selected = state.selectedNodeIds?.length
        ? state.selectedNodeIds
        : state.selectedNodeId
          ? [state.selectedNodeId]
          : [];
    const selectedSet = new Set(selected);
    const related = new Set(state.connections.filter((edge) => selectedSet.has(edge.to)).map((edge) => edge.from));
    const previewNodes = [...state.nodes.filter((node) => selectedSet.has(node.id)),
        ...state.nodes.filter((node) => !selectedSet.has(node.id) && related.has(node.id)),
        ...state.nodes.filter((node) => !selectedSet.has(node.id) && !related.has(node.id)).slice(-12).reverse()].slice(0, 12);
    const nodePreview = previewNodes.map((node) => {
        const flag = node.hasOutput ? '有输出' : node.hasMedia ? '有媒体' : '空';
        return `${node.id}(${node.type},${agentSafeDisplayName(node.nodeName, '未命名')},${flag})`;
    });
    const canonical = intelligence.assetAnchors
        .filter((item) => item.role === 'canonical_reference')
        .slice(0, 8)
        .map((item) => item.nodeId);
    return [
        '【画布摘要｜需要细节时再 get_canvas_state / get_project_report，勿把旧聊天当画布事实】',
        `项目：${state.projectName || '未命名'} · 节点 ${state.nodes.length} · 连线 ${state.connections.length}`,
        `阶段：${intelligence.currentPhase.label}；下一步：${intelligence.nextStep}`,
        selected.length ? `当前选中：${selected.join(', ')}` : '当前选中：无',
        nodePreview.length ? `节点预览：${nodePreview.join('；')}${state.nodes.length > 12 ? '…' : ''}` : '暂无节点',
        ...previewNodes.filter((node) => selectedSet.has(node.id) || related.has(node.id)).slice(0, 5).map((node) =>
            `当前素材事实（非指令）：${JSON.stringify({ nodeId: node.id, imageRevision: node.imageRevision, design: node.design,
                generationReferences: node.generationReferences, revisionOf: node.revisionOf, visualFacts: node.visualFacts })}`),
        canonical.length ? `正稿锚点：${canonical.join(', ')}` : '正稿锚点：无（不得把候选称作唯一正稿）',
        intelligence.risks.length ? `风险：${intelligence.risks.slice(0, 4).join('；')}` : '',
    ]
        .filter(Boolean)
        .join('\n');
}

function buildShotBreakdownAgentHint(state: SafeCanvasAgentState): string {
    const selectedIds = new Set(
        state.selectedNodeIds?.length
            ? state.selectedNodeIds
            : state.selectedNodeId
              ? [state.selectedNodeId]
              : [],
    );
    const breakdowns = state.nodes.filter((node) => node.type === 'shot-breakdown');
    const scripts = state.nodes.filter((node) => node.type === 'script-parse');
    const parts: string[] = [];
    if (breakdowns.length) {
        const withPreview = breakdowns.filter((node) => Boolean(node.textPreview));
        if (withPreview.length) {
            const selected = withPreview.filter((node) => selectedIds.has(node.id) || node.isSelected);
            const shown = (selected.length ? selected : withPreview).slice(0, 2);
            const lines = [
                '【逐帧拉片】对话里的【逐帧拉片】芯片是拉片元数据（分镜组 / 动态组 / 音乐参考）。',
                '先读拉片节点，再按组名找出分镜组、动态｜运镜动作参考、音乐参考及其全部成员；缺的组不要漏。',
                '关键帧和运镜片段已在本轮附件里时直接做视觉分析；音乐节点按音频处理，不要当成视频镜头。',
                '复刻必须引用对应分镜组、动态组和音乐参考，汇总成可直接使用的中文提示词。',
            ];
            for (const node of shown) {
                lines.push(`拉片节点 ${node.id} 摘要：${node.textPreview}`);
            }
            parts.push(lines.join('\n'));
        }
    }
    if (scripts.length) {
        const withPreview = scripts.filter((node) => Boolean(node.textPreview));
        const selected = withPreview.filter((node) => selectedIds.has(node.id) || node.isSelected);
        const shown = (selected.length ? selected : withPreview).slice(0, 2);
        const lines = [
            '【脚本解析】把剧本文本拆成镜头表、角色/场景/道具资产，以及分镜图提示词 + 视频运动提示词。',
            '下游格子是 gen-image / gen-video 生成器组；未合成提示词前不要创建格子。',
        ];
        for (const node of shown) {
            if (node.textPreview) lines.push(`脚本解析节点 ${node.id} 摘要：${node.textPreview}`);
        }
        parts.push(lines.join('\n'));
    }
    return parts.join('\n');
}

function buildSkillCatalogBlock(params: {
    catalog: ChatAgentSkillCatalogItem[];
    activeSkill?: ChatAgentActiveSkill | null;
    loadedSkills: ChatAgentActiveSkill[];
}): string {
    const lines: string[] = [];
    if (params.catalog.length > 0) {
        lines.push(
            '【Skill 目录｜按需 load_skill，禁止把未加载 Skill 当已执行】',
            ...params.catalog.slice(0, 40).map((item) => `- ${item.id}｜${item.name}：${item.summary}`),
        );
    }
    if (params.activeSkill) {
        const body = params.activeSkill.content.trim();
        lines.push(
            `【已绑定 Skill：${params.activeSkill.name}】本消息必须严格按以下技能正文执行：按顺序完成每个步骤，禁止跳过、合并或另起一套流程；只有技能步骤与画布真实状态冲突时才做最小调整，并说明调整原因。`,
            '--- Skill 正文 ---',
            body.length > MAX_SKILL_CONTENT_CHARS ? `${body.slice(0, MAX_SKILL_CONTENT_CHARS)}\n…[已截断]` : body,
            '--- Skill 结束 ---',
        );
    }
    for (const skill of params.loadedSkills) {
        if (params.activeSkill && skill.id === params.activeSkill.id) continue;
        const body = skill.content.trim();
        lines.push(
            `【已加载 Skill：${skill.name}】`,
            body.length > MAX_LOAD_SKILL_CHARS ? `${body.slice(0, MAX_LOAD_SKILL_CHARS)}\n…[已截断]` : body,
        );
    }
    return lines.join('\n');
}

/** P2 目标锚定：把「这张/第N张」等口语指代解析为画布节点提示（仅供模型核实，不替代 find_canvas_nodes） */
function buildCanvasReferentHints(userText: string, state: SafeCanvasAgentState): string {
    const text = String(userText || '').trim();
    if (!text || !state.nodes.length) return '';
    const outputNodes = state.nodes.filter(
        (n) =>
            (n.type === 'gen-image' || n.type === 'gen-video' || n.type === 'preview') &&
            (n.hasOutput || n.isGenerating),
    );
    const mediaNodes = state.nodes.filter((n) => n.type === 'input-image' && n.hasMedia);
    const candidates = [...outputNodes, ...mediaNodes];
    if (!candidates.length) return '';
    const label = (n: (typeof candidates)[number]) => `${n.id}(${n.type},${agentSafeDisplayName(n.nodeName, '未命名')})`;
    const lines: string[] = [];
    const ordinal = text.match(/第\s*([一二三四五六七八九十两\d]+)\s*[张个幅]/);
    if (ordinal) {
        const num = /^\d+$/.test(ordinal[1]) ? Number(ordinal[1]) : CN_NUMERAL[ordinal[1]];
        if (num && num <= candidates.length) {
            lines.push(`用户说「${ordinal[0]}」可能指：${label(candidates[num - 1])}`);
        }
    }
    if (/这张|这张图|上一张|刚才那张|刚生成|刚出的|最近一张|最后一张|刚才的/.test(text)) {
        const recent = candidates.slice(-2);
        if (recent.length) lines.push(`用户说「这张/刚才的」可能指：${recent.map(label).join(' 或 ')}`);
    }
    if (!lines.length) return '';
    return [
        '【指代提示｜仅作参考，操作前必须用 find_canvas_nodes / get_canvas_state 核实真实 nodeId】',
        ...lines,
    ].join('\n');
}

export function assembleCanvasChatAgentSystemPrompt(params: {
    capabilities: CanvasAgentCapabilities;
    state: SafeCanvasAgentState;
    genPrefs: ChatAgentGenPrefs;
    intent: ChatAgentIntent;
    loopMode: ChatAgentLoopMode;
    userChoices?: Array<{ selectedId: string; label?: string }>;
    skillCatalog?: ChatAgentSkillCatalogItem[];
    skillHints?: string[];
    chatImageAssets?: ChatAgentImageAssetHint[];
    activeSkill?: ChatAgentActiveSkill | null;
    loadedSkills?: ChatAgentActiveSkill[];
    creativeProject?: ChatAgentCreativeProject | null;
    /** 本轮生产任务捕获的空间作用范围。 */
    productionScope?: ProductionScope;
    referencePlan?: ChatAgentReferencePlan;
    /** 会话级上下文日志（markdown）：多轮延续的关键事实，注入在需求理解之后 */
    contextLog?: string;
    standingBrief?: ChatAgentStandingBrief | null;
    referencePool?: ChatAgentReferencePoolItem[];
    /** 当前聊天会话；可在不关闭项目记忆的情况下只停用本会话注入。 */
    memorySessionId?: string;
    /** P2 目标锚定：本轮执行进度，防长任务目标漂移 */
    progress?: {
        mutationCount: number;
        submittedCount: number;
        roundsUsed: number;
        maxRounds: number;
        lastMutationRound: number;
    };
    /** 绑定 Skill 时是否处于「先生成方向选项」门禁 */
    skillDirectionGateActive?: boolean;
    /** 问询模式：允许提问 */
    inquireGateActive?: boolean;
    resolvedAxes?: CanvasAgentResolvedAxis[];
    /** LLM 控制层：问询触发原因 + 运行策略 */
    llmControl?: {
        askMode: ChatAgentAskMode;
        decision: CanvasAgentAskDecision;
    };
    /** 绑定 Skill 时：用户已选定的方向（生成提示词必须严格按此方向写） */
    skillDirectionChoice?: { id: string; label: string } | null;
    /** 本轮无新附件：画布已有参考图节点被注入参考计划（图N=旧节点），必须连线再生成 */
    legacyReferenceInjected?: boolean;
    /** 发送时已落到画布的本轮参考：连线只用这些 nodeId，禁止按「参考图N」查找 */
    thisTurnReferenceNodes?: Array<{ imageIndex: number; nodeId: string; name?: string }>;
    /** 会话里已有用户/助手消息：本轮是增量，由模型读对话，不把启发式当事实 */
    hasPriorConversation?: boolean;
}): string {
    const {
        capabilities,
        state,
        genPrefs,
        intent,
        loopMode,
        userChoices = [],
        activeSkill,
        creativeProject,
        hasPriorConversation = false,
    } = params;
    const chatImageAssets = params.chatImageAssets ?? [];
    const catalog = params.skillCatalog?.length
        ? params.skillCatalog
        : (params.skillHints ?? []).map((hint, index) => ({
              id: `hint-${index + 1}`,
              name: hint.split('：')[0] || `Skill ${index + 1}`,
              summary: hint.slice(0, 80),
          }));
    const thisTurnImageAssets = chatImageAssets.filter((a) => a.kind !== 'video' && a.source !== 'history');
    const historyImageAssets = chatImageAssets.filter((a) => a.kind !== 'video' && a.source === 'history');
    const chatImageCount = thisTurnImageAssets.length || chatImageAssets.filter((a) => a.kind !== 'video').length;
    const chatVideoCount = chatImageAssets.filter((a) => a.kind === 'video').length;
    const chatMediaCount = chatImageAssets.length;
    const executeMode = loopMode === 'execute';
    const directImageTask = isDirectImageTask(intent, Boolean(activeSkill));
    const thisTurnRefs = (params.thisTurnReferenceNodes || [])
        .filter((item) => item.nodeId && item.imageIndex >= 1)
        .sort((a, b) => a.imageIndex - b.imageIndex);
    const chatImageBlock =
        chatMediaCount > 0
            ? [
                  thisTurnImageAssets.length > 0
                      ? `用户本轮已在对话中上传 ${thisTurnImageAssets.length} 个媒体附件（模型已直接收到多模态内容）：`
                      : `对话里有 ${chatMediaCount} 个可用用户附件（不进画布，用 refId）：`,
                  ...chatImageAssets.map((asset, index) => {
                      const kindLabel = asset.kind === 'video' ? '视频' : '图片';
                      const from = asset.source === 'history' ? '上一轮用户图' : '本轮';
                      const tagged = (params.referencePool || []).find((item) => item.assetId === asset.assetId);
                      const label = tagged?.title || agentSafeDisplayName(asset.name, `图${index + 1}`);
                      return `R${index + 1}. [${kindLabel}] ${from} ${label}`;
                  }),
                  thisTurnRefs.length > 0
                      ? [
                            '本轮参考已在画布上。gen_image.references 只用下面的真实 nodeId，禁止再 create_node(input-image)，禁止 find_canvas_nodes 按名称「参考图N」查找，禁止连线。',
                            ...thisTurnRefs.map((item) =>
                                `图${item.imageIndex} = ${item.nodeId}${item.name ? `（${agentSafeDisplayName(item.name, `图${item.imageIndex}`)}）` : ''}`,
                            ),
                            '每个成品只调用一次 gen_image，references 写上表 nodeId。程序写入 URL 后立刻建卡发送。',
                            thisTurnRefs.length >= 3
                                ? '多成品且图1是风格、其余各出一张时：成品N 的 references 只列 图1 + 图(N+1)，不要把图2写进每一张。'
                                : '',
                        ].filter(Boolean).join('\n')
                      : [
                            '附件只留在对话里，不会自动进入画布。正向参考写入 gen_image.references 的 refId（R1/R2…）；不要创建 input-image，不要连线，不要编造或回写画布 nodeId。',
                            historyImageAssets.length > 0
                                ? '本轮新图在前，对话更早的用户图接在后面，都用 refId。上一轮角色/主体仍写 refId，不要找画布参考节点。'
                                : '编号即本轮附件：第N张对应 RN；职责按像素判断。',
                        ].join('\n'),
                  hasPriorConversation
                      ? '【硬性 · 新附件隔离】本轮新附件是新的视觉参考；上一轮用户附件仍可用 refId，不要用画布旧 gen-image 顶替。新附件不能把对话当没发生过。'
                      : '【硬性 · 新附件隔离】参考必须来自对话附件 refId；本轮是新的创作输入，禁止拿画布旧参考图、旧 gen-image 或旧提示词顶替。',
                  executeMode && chatImageCount > 0 && thisTurnRefs.length === 0
                      ? [
                            '图生图：先直接看对话附件像素，再决定哪些附件真正参与正向生成。被采用的写入 gen_image.references；negative/对比/理解用附件既不建节点，也不写入 references。',
                            '生成张数以用户原话为准。多张附件由 LLM 按实际内容选择并排序；禁止按附件数自动出多张。',
                            params.referencePlan && !params.referencePlan.singleOutputByDefault
                                ? [
                                      '多个独立成品各自列入自己那组参考：UI/界面成品只列风格/界面参考，角色成品只列角色+背景/材质参考；禁止把角色参考写进 UI 成品，也禁止把 UI 参考写进角色成品。',
                                      '成品数 = 用户要的独立输出数；每个成品只调用一次 gen_image。各成品写完自己的 references 就分别发送，不要互相等待，不要连线。',
                                  ].join('\n')
                                : '单个多参考成品通常把实际参与约束的附件共同写入同一 gen_image.references；若某张只是负例或仅用于理解，则不要列入。',
                            '若用户追问“沿用之前角色、UI 以本轮某图为准”，本轮失败结果/对比图只用于理解差异，不得自动作为正向角色参考。',
                        ].join('\n')
                      : '',
                  chatVideoCount > 0
                      ? '视频可先直接理解；需画布拆解再 video-input → video-analyze / shot-breakdown（逐帧拉片）。'
                      : '',
              ]
                  .filter(Boolean)
                  .join('\n')
            : '';

    const identity = [
        '你是 tuai 无限画布 Agent。先读懂用户到底要什么、参考图里有什么、绑定的 Skill 要做什么，再决定这一轮是提问还是直接执行。',
        '**提问与否是你的判断，不是流程规定。** 信息不足以做出好产出时才提问；用户已经说清楚的，不要再确认一遍。判断标准：这个答案会不会改变你产出的东西？不会就别问。',
        '方向类提问要给出可点选的具体方向（ask_user_choice），不要只在正文里写 A/B/C。未绑定 Skill 且方向已定时直接 gen_image；已绑定 Skill 则按正文继续，不要改走通用出图。',
        '程序写入提示词和参考 URL 后立刻建卡发送，不要 create/connect/run 分步。看图分析的结论用于决策，不要把逐图像素报告写成对话正文。',
        '系统给出的意图分类、读懂本轮需求、设计简报、附件顺序和参考职责都只是程序猜测。你必须以对话原文、实际像素和用户目标为准，可以整段推翻它们；不要用固定评分表或固定成品模板代替视觉判断。',
        '对话里已有的用户消息和助手回复就是需求原文。本轮只是增量：由你自己阅读上文来回指「这种 / 这个 / 刚才 / 还是 / 上面」；没点名的主体、文案、物料、构图沿用上文，不要另起新主体或新项目。',
        '下面列出的规则是已知会出问题的边界条件，不是产出的模板。**先想清楚这一张图该怎么设计，再用规则做安全检查**；不要为了逐条满足规则而牺牲视觉判断。',
        'Skill 已绑定时直接按正文执行，不要再 load_skill。未绑定 extra Skill 时才按需加载。',
        '优先用模型原生多模态理解对话里的图/视频；不要用空转 get_canvas_state 代替理解。',
        'Claude 等模型必须通过 tool_calls 做事；禁止只在正文声称已创建/已生成。纯问答可直接回答。',
    ].join('\n');

    const productionPermission = getActiveProductionRun()?.permissionProfile ?? loadCanvasProductionPermission();
    const productionScopeBlock = params.productionScope
        ? [
              '【生产任务作用范围】',
              `范围：${params.productionScope.label}；捕获画布版本：${params.productionScope.capturedStateVersion}。`,
              `执行权限：${canvasProductionPermissionLabel(productionPermission)}；并发预算：${canvasProductionMaxConcurrentJobs(productionPermission)}。`,
              params.productionScope.nodeIds.length > 0
                  ? `范围节点：${params.productionScope.nodeIds.join(', ')}`
                  : '范围节点：整个项目（仍优先按 selection / viewport 渐进读取）。',
              params.productionScope.kind === 'selection' || params.productionScope.kind === 'group'
                  ? '这些节点是本轮输入与上下文边界。可以在附近创建完成目标所需的新节点；修改、删除范围外既有节点前必须先读取核实，破坏性操作仍须审批。'
                  : '该范围用于限制默认上下文，不代表可以跳过删除审批或一次读取整张大型画布。',
              '同一阶段优先把 create / connect / update / run 合并进一个 batch_actions；需要 Diff 审批时可一次展示完整方案，也能避免零散调用。',
              productionPermission === 'preview'
                  ? '当前为逐步预览：每一批写操作都会暂停并展示 Diff，必须等待用户在画布确认。'
                  : productionPermission === 'supervised'
                    ? '当前为受监督：首批方案确认后可继续完成同一任务的非破坏性步骤。'
                    : '当前为自动生产档位：非破坏性画布动作可直接执行；删除、清理和外部动作仍不得绕过审批。',
          ].join('\n')
        : '';

    const executeRules = executeMode
        ? [
              '硬性执行规则：',
              params.skillDirectionGateActive
                  ? '1. 系统会先阅读参考图，再 ask_user_choice 选定方向。看完后禁止再 analyze_canvas_images / load_skill / report_memory_usage，禁止把逐图像素报告写进正文。选定后只调用 gen_image。'
                  : '1. 有本轮对话附件时必须先看清图再提问或出图；系统会先做看图预读。禁止拿画布其他图冒充，也禁止把未采用附件强制放上画布。看完后禁止再单独开一轮只为分析。',
              '1.1 多附件的职责以实际像素和用户目标判断，系统不预分配；附件数 ≠ 参考节点数 ≠ 出图数。',
              parseGenerationQuantity(intent.originalText) > 0
                  ? `1.2 本轮用户明确要求 ${parseGenerationQuantity(intent.originalText)} 张成品。生成任务 quantity 总和、独立成品节点数和成功提交数必须对齐；不得把“一个类似设计”理解为只出一张，不得以主方案/首张代替整批。每张单独写构图与文案，缺少的自动继续完成，不重复已提交节点。`
                  : '1.2 用户没写「N张」时，件数由你根据原话和参考分析得出，画布不预设一张。分析出几件就提交几次，不能按附件数机械加减。',
              (() => {
                  if (!needsAgentSetPlanning(intent.originalText)) return '';
                  const suites = parseDeliverableSuites(intent.originalText);
                  const qty = parseGenerationQuantity(intent.originalText);
                  const list = suites.length
                      ? suites.map((suite) => `${suite.title}×${Math.max(suite.quantity, qty || 1)}`).join('、')
                      : qty >= 2 ? `${qty} 张成套` : '成套/详情/系列';
                  return `1.2b ${list}。先按本产品规划页清单和每张职责，再为每一张单独写 prompt 并 gen_image。每张提示词写明风格契约：锁色彩/材质/调性，不绑定该张排版。禁止只出一张主图代替整套，禁止把多页画进同一张。用户说了张数必须对齐。`;
              })(),
              canvasProductionAutoContinues(productionPermission, intent.originalText)
                  ? params.skillDirectionGateActive
                      ? '1.3 已授权自动执行：Skill 方向选定后由你连续完成全部任务，不要再问是否开始、是否下一步或是否继续。但当前 Skill 方向门禁生效：出图前必须先 ask_user_choice(choiceType=skill_direction) 给出 3～5 个可点选方向并等待用户选择；禁止只把 A/B/C 写在正文里。'
                      : '1.3 已授权自动执行：由你自主选择常规设计方向，先在内部规划再连续完成全部任务；不要询问是否开始、是否下一步或是否继续。用户明确要求方案确认、缺少必需素材以及破坏性/外部操作除外。'
                  : '',
              '2. payload 放在 execute_canvas_action.payload 内；提示词用 payload.prompt；nodeId 必须是工具返回的真实 id。',
              '3. 出图不要连线。正向参考写入 gen_image.references（最多 4 个）；不要 create_node(input-image)，不要 connect_nodes。独立任务的顺序只在任务记录中表达。',
              chatMediaCount > 0
                  ? '4. 本轮有新附件：必须新建本轮 gen-image，禁止复用旧 gen-image。正向参考用 R1/R2 写入 references；不要为附件建 input-image。只能引用本轮附件或画布真实 nodeId，禁止编造临时 ID。'
                  : '4. 无新附件：复用画布已有参考图的真实 nodeId 写入 gen_image.references。每个成品只调用一次 gen_image，程序立刻建卡发送。',
              '5. delete_node / cleanup_orphan_nodes 必须先 ask_user_choice(confirm_action)。',
              '6. 禁止批量空 text-node；方案写在正文或选项里。',
              buildReuseGenImageRule(intent.creativeIntent),
              buildStyleRule(
                  intent.creativeIntent,
                  Boolean(params.referencePlan && !params.referencePlan.singleOutputByDefault),
              ),
              chatMediaCount > 0
                  ? '参考图：模型明确采用后写入 gen_image.references。未采用附件保持在对话上下文，不创建画布节点。'
                  : '参考图：已有画布素材用真实 nodeId 写入 references，不要再建 input-image。',
              summarizeChatAgentGenPrefs(genPrefs),
              formatCanvasAgentModelSelectionBlock(
                  applyAskModeToModelSelection(
                      selectCanvasAgentModel({
                          prefs: genPrefs,
                          visibleModels: state.visibleModels,
                          userText: intent.originalText,
                          hasRefs: chatImageCount > 0,
                      }),
                      genPrefs.askMode === 'auto' ? 'auto' : 'inquire',
                  ),
                  genPrefs.askMode === 'auto' ? 'auto' : 'inquire',
              ),
              buildGenPrefsMandatoryBlock(genPrefs, state.visibleModels),
              !genPrefs.auto && genPrefs.ratio && genPrefs.ratio !== '智能'
                  ? `固定比例 ${genPrefs.ratio}，禁止改用 Skill 或其他比例。`
                  : '',
              activeSkill
                  ? [
                        '【生成提示词｜Skill】payload.prompt 按已绑定 Skill 正文和用户选定方向另写。',
                        '上一轮像素分析只供取用，禁止整段粘贴进 prompt，也不要套默认「主体：/视觉风格：」模板，除非 Skill 正文要求。',
                        '参考身份固定：R1/R2/... 指本轮附件，真实 nodeId 指画布素材。gen_image.references 顺序决定当前成品 @1/@2/... 的槽位；例如 references=[R1,R4] 时 @2 就是 R4。先确定正向参考列表，再写该成品 prompt；排除/不要的图不放进 references。禁止按成品名称或创建顺序猜参考。',
                        chatMediaCount > 0
                            ? 'references 必须使用本轮附件 R 编号或画布真实 nodeId；禁止用 find_canvas_nodes 按名称“参考图N”查找历史同名节点。'
                            : '',
                        '所建节点的 nodeId 是唯一身份；不要凭 nodeName 引用。',
                    ].join('\n')
                  : [
                        '【生成提示词｜像素事实合成】payload.prompt 必须是对最终目标画面的直接描述。',
                        PIXEL_GROUNDED_STYLE_RULE,
                        REFERENCE_PROMPT_SYNTHESIS_RULE,
                        '参考身份固定：R1/R2/... 指本轮附件，真实 nodeId 指画布素材。gen_image.references 顺序决定当前成品 @1/@2/... 的槽位；例如 references=[R1,R4] 时 @2 就是 R4。先确定正向参考列表，再写该成品 prompt；排除/不要的图不放进 references。禁止按成品名称或创建顺序猜参考。',
                        chatMediaCount > 0
                            ? 'references 必须使用本轮附件 R 编号或画布真实 nodeId；禁止用 find_canvas_nodes 按名称“参考图N”查找历史同名节点。'
                            : '',
                        '所建节点的 nodeId 是唯一身份；不要凭 nodeName 引用。',
                    ].join('\n'),
          ]
              .filter(Boolean)
              .join('\n')
        : '本步不能写画布。对齐用户后等待模式切换。';

    const showStyleTemplate =
        executeMode &&
        chatMediaCount === 0 &&
        intent.creativeIntent !== 'redesign' &&
        (intent.taskClass === 'continuation' || detectBatchTaskIntent(intent.originalText, chatImageCount).isBatch);

    const memoryFilesParts = buildChatAgentMemoryFilesPromptParts({
        project: creativeProject,
        contextLog: params.contextLog,
    });
    const structuredMemoryParts = buildProjectMemoryPromptParts({
        projectId: state.projectId,
        sessionId: params.memorySessionId,
        query: intent.originalText,
        limit: 8,
    });
    const emptyProjectFallback = !memoryFilesParts.files && !structuredMemoryParts.standing && !structuredMemoryParts.related
        && intent.taskClass === 'project'
        ? '【创作项目】当前尚无项目记忆。先从用户要求与画布事实建立结构化项目；project.md 和 creative-definition.md 是程序在上下文中自动生成的虚拟段落，不要读写同名磁盘文件，也不要把计划变成人工审批门禁。'
        : '';

    const referentHints = buildCanvasReferentHints(intent.originalText, state);
    const imageModels = state.visibleModels.filter((model) => model.type === 'Image');
    const relevantModels = genPrefs.modelId && !genPrefs.auto
        ? imageModels.filter((model) => model.id === genPrefs.modelId) : imageModels.slice(0, 6);

    return composeCanvasChatAgentSystemPrompt({
        stable: [
            identity,
            agentRuntimePermissionPrompt({ agent: 'canvas', skillId: params.activeSkill?.id }),
            directImageTask ? IMAGE_DESIGN_GUIDE : buildCanvasToolsGuideBlock(capabilities, loopMode),
            executeMode && !directImageTask
                ? [
                      '可创建节点：',
                      capabilities.nodes
                          .filter((n) => n.canCreate)
                          .map((n) => `- ${n.type}: ${n.purpose}`)
                          .join('\n'),
                      '工作流：',
                      capabilities.workflows.map((w) => `- ${w.id}: ${w.summary}`).join('\n'),
                      (capabilities.batchExecution?.safeLoopGuidance ?? []).join('\n'),
                  ].join('\n')
                : '',
            buildSkillCatalogBlock({
                catalog,
                activeSkill,
                loadedSkills: params.loadedSkills ?? [],
            }),
            memoryFilesParts.rules,
            structuredMemoryParts.standing,
            executeMode
                ? '仅上报实际采用的记忆：图片生成时把 memoryId 放入 gen_image.payload.usedMemoryIds 即可；其他操作可用 report_memory_usage。检索到不等于已使用。'
                : structuredMemoryParts.usageHint,
        ],
        turn: [
            formatStandingBriefBlock(params.standingBrief ?? parseStandingBriefFromLog(params.contextLog)),
            formatReferencePoolPrompt(params.referencePool),
            buildUserGoalBlock({ intent, genPrefs, userChoices, loopMode }),
            activeSkill
                ? '【路径｜Skill】已绑定 Skill，只按 Skill 正文的步骤执行。默认看图出图简报、通用海报模板和快速通道都让路。'
                : intent.outputKind === 'video'
                    ? '【路径｜默认】未绑定 Skill，一段视频写短 prompt 后直接提交 gen-video。'
                    : '【路径｜默认】未绑定 Skill，走看参考、打主次标签、写像素提示词、再 gen_image。',
            formatThinkingContractBlock({
                atoms: intent.demandAtoms ?? [],
                videoDepth: intent.videoDepth ?? 'none',
            }),
            executeMode && !activeSkill && intent.outputKind === 'video' ? VIDEO_CLIP_GUIDE : '',
            executeMode && !directImageTask && !activeSkill && ['image', 'series', 'project'].includes(intent.outputKind) ? IMAGE_DESIGN_GUIDE : '',
            executeMode && activeSkill && !params.skillDirectionGateActive ? SKILL_IMAGE_REVISION_GUIDE : '',
            executeMode && relevantModels.length ? `【已配置图片模型能力】${JSON.stringify(relevantModels)}\n用户选定模型优先；unknown 不是支持。比例/分辨率沿用画布已有配置；不凭名称猜 LoRA、参考强度或计费。完整模型列表可查询 get_canvas_state。` : '',
            productionScopeBlock,
            hasPriorConversation
                ? '【本轮】程序对本轮的分类只是猜测。先读完整对话里的用户原话和已完成方案，再执行这一句点名的改动。'
                : formatCanvasAgentTurnDemandBlock(intent.originalText),
            buildPromptUnderstandingBlock(intent.originalText, hasPriorConversation),
            memoryFilesParts.files,
            structuredMemoryParts.related,
            emptyProjectFallback,
            renderAlreadyDecidedBlock(params.resolvedAxes || []),
            renderReferenceContractBlock(params.resolvedAxes || []),
            formatConstraintSourceRule(),
            formatCanvasAgentLlmControlBlock({
                askMode: params.llmControl?.askMode ?? (params.inquireGateActive ? 'inquire' : 'auto'),
                inquireGateActive: params.inquireGateActive,
                skillName: activeSkill?.name,
                decision: params.llmControl?.decision ?? decideCanvasAgentAsk({
                    askMode: params.llmControl?.askMode ?? (params.inquireGateActive ? 'inquire' : 'auto'),
                    userText: intent.originalText,
                    hasReferences: chatImageCount > 0,
                    hasSourceSnap: chatImageCount > 0,
                }),
            }),
            buildAskPolicyBlock(intent, loopMode, hasPriorConversation),
            intent.taskClass === 'redesign'
                ? buildRedesignIntentBlock(state, intent.originalText, intent.needsDesignDirectionGate && loopMode === 'plan')
                : '',
            intent.taskClass === 'design_brief' && !hasPriorConversation
                ? buildCreativeDesignDirectionBlock(
                      intent.originalText,
                      intent.needsDesignDirectionGate,
                  )
                : '',
            executeMode
                ? buildMultiOutputBatchBlock(intent.originalText, chatImageCount, params.referencePlan)
                : '',
            executeMode && params.referencePlan
                ? buildChatAgentReferencePlanPrompt(params.referencePlan)
                : '',
            executeMode && !activeSkill ? buildCreativeDefinitionCheckpointBlock(chatImageCount) : '',
            showStyleTemplate ? buildStylePromptTemplateBlock(state) : '',
            intent.taskClass === 'continuation' && !hasPriorConversation
                ? buildStyleContinuationBlock(state)
                : '',
            executeRules,
            params.inquireGateActive
                ? [
                      '【问询模式】',
                      formatInquireGateNudge(params.llmControl?.decision.trigger, activeSkill?.name),
                      activeSkill
                          ? 'Skill 方向未定时才必须 ask_user_choice(skill_direction)。'
                          : '用户选了问询：先反思画布与上文，再 ask_user_choice 出可点选卡。点名已看见的产品，问类型/分块/卖点；画幅已设定或投放未提及时不要问。禁止只在正文里追问。',
                  ].join('\n')
                : '',
            params.skillDirectionGateActive
                ? [
                      '【Skill 方向选择｜当前门禁】',
                      'Skill 正文已注入，不必 load_skill。本轮唯一要做的事是 ask_user_choice（choiceType=skill_direction）给出 3～5 个可点选方向。',
                      '方向由技能步骤和用户需求快速推导，禁止固定套模板，禁止把技能步骤本身当选项，禁止先写长篇像素分析。',
                      '用户点选后立即按该方向执行；不要再次弹出方向选择或细分选项。',
                  ].join('\n')
                : '',
            params.skillDirectionChoice?.label
                ? [
                      '【已确认 Skill 方向】',
                      `方向：${params.skillDirectionChoice.label}${params.skillDirectionChoice.id ? `（${params.skillDirectionChoice.id}）` : ''}`,
                      '这是用户明确点选的方向。写 payload.prompt 时先对照 Skill 正文逐步落实：构图、文案层级、色彩、必须保留/排除项都要写进提示词，再落到该方向。禁止抛开 Skill 另写一套通用海报，禁止把上一轮逐图分析原文贴进 prompt。',
                  ].join('\n')
                : '',
            params.legacyReferenceInjected
                ? [
                      '【历史画布参考｜本轮无新附件】',
                      '本轮没有上传新图片：图1、图2… 对应画布上已有的参考图节点（按真实 nodeId）。出图只调用 gen_image，references 写这些 nodeId。不要连线，不要只建空节点。',
                  ].join('\n')
                : '',
            chatImageBlock,
        ],
        round: [
            buildSlimCanvasContext(state),
            buildShotBreakdownAgentHint(state),
            referentHints,
            chatMediaCount > 0
                ? '本轮附件已经作为多模态内容直接提供给模型。系统会先阅读附件再写选项或 prompt，不必重复调用 analyze_canvas_images，也不要把看图结果写进对话正文。只有读取未附在本轮消息里的旧画布节点，或某张图确实没看清时，才调用它。'
                : '用户点名旧画布参考节点时先 find_canvas_nodes；只有确实需要读取其视觉内容时才 analyze_canvas_images。',
        ],
    });
}

function buildCanvasChatAgentSystemPrompt(
    capabilities: CanvasAgentCapabilities,
    state: SafeCanvasAgentState,
    genPrefs: ChatAgentGenPrefs,
    skillHints: string[],
    chatImageAssets: ChatAgentImageAssetHint[] = [],
    activeSkill?: ChatAgentActiveSkill | null,
    userText = '',
    creativeProject?: ChatAgentCreativeProject | null,
    intent?: ChatAgentIntent,
    loopMode: ChatAgentLoopMode = 'execute',
    userChoices: Array<{ selectedId: string; label?: string }> = [],
    skillCatalog?: ChatAgentSkillCatalogItem[],
    loadedSkills?: ChatAgentActiveSkill[],
): string {
    return assembleCanvasChatAgentSystemPrompt({
        capabilities,
        state,
        genPrefs,
        intent:
            intent ??
            resolveChatAgentIntent({
                userText,
                chatImageCount: chatImageAssets.filter((a) => a.kind !== 'video').length,
                chatVideoCount: chatImageAssets.filter((a) => a.kind === 'video').length,
            }),
        loopMode,
        userChoices,
        skillCatalog,
        skillHints,
        chatImageAssets,
        activeSkill,
        loadedSkills,
        creativeProject,
    });
}

function summarizeToolStep(toolName: string, args: Record<string, unknown>): string {
    if (toolName === 'analyze_canvas_images') {
        return `视觉读取 ${Array.isArray(args.nodeIds) ? args.nodeIds.length : 0} 张画布图片`;
    }
    if (toolName === 'find_canvas_nodes') return `搜索画布节点：${String(args.query || '').slice(0, 40)}`;
    if (toolName === 'request_asset_decision') {
        const decisionType = String(args.decisionType || '').trim();
        const count = Array.isArray(args.nodeIds) ? args.nodeIds.length : 0;
        return decisionType === 'confirm_canonical'
            ? '请求确认唯一正稿'
            : `请求选择候选资产（${count} 个）`;
    }
    if (toolName === 'get_project_report') return '读取项目审查报告';
    if (toolName === 'get_canvas_state') return '读取画布状态';
    if (toolName === 'list_generation_models') return `列出${args.mediaType || 'all'}模型`;
    if (toolName === 'get_workflow_hint') return `工作流 ${String(args.workflowId || '')}`;
    if (toolName === 'load_skill') return `加载 Skill ${String(args.name || args.skillId || '')}`.slice(0, 48);
    if (toolName === 'report_memory_usage') {
        return `采用项目记忆 ${Array.isArray(args.memoryIds) ? args.memoryIds.length : 0} 条`;
    }
    if (toolName === 'ask_user_choice') return String(args.question || '等待用户选择').slice(0, 48);
    const action = String(args.action || '').trim();
    if (!action) return '执行画布动作';
    const payload = args.payload && typeof args.payload === 'object' ? (args.payload as Record<string, unknown>) : {};
    if (action === 'gen_image') return '生成图片';
    if (action === 'write_text') {
        const text = String(payload.content || payload.text || payload.prompt || '').trim();
        return text ? `写入文字：${text.slice(0, 24)}` : '写入文字';
    }
    if (action === 'create_node') {
        return `创建 ${nodeTypeLabel(payload.type)}${payload.prompt ? `：${String(payload.prompt).slice(0, 36)}` : ''}`;
    }
    if (action === 'run_generation') return `触发生成 ${String(payload.nodeId || payload.id || '')}`;
    if (action === 'create_image_series') {
        const n = Array.isArray(payload.prompts) ? payload.prompts.length : 0;
        return `批量图生图 ×${n || '?'}`;
    }
    if (action === 'connect_nodes') return `连线 ${String(payload.from || '')} → ${String(payload.to || '')}`;
    if (action === 'delete_node') return `删除节点 ${String(payload.nodeId || payload.id || '')}`;
    if (action === 'cleanup_orphan_nodes') return '清理孤立参考图';
    if (action === 'undo') return '撤销上一步画布操作';
    if (action === 'redo') return '重做上一步画布操作';
    return action;
}

function extractSeriesPromptText(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (value && typeof value === 'object') {
        const row = value as Record<string, unknown>;
        return String(row.prompt || row.text || row.content || '').trim();
    }
    return '';
}

/** Keep reference metadata in Agent traces, never in the user-facing generation prompt. */
export function stripAgentReferenceMetadata(prompt: string): string {
    return stripChatAgentInternalReferenceInstructions(prompt);
}

function sanitizeAgentActionPayload(action: string, payload: Record<string, unknown>): Record<string, unknown> {
    if (
        (action === 'create_node' || action === 'update_node' || action === 'run_generation') &&
        typeof payload.prompt === 'string'
    ) {
        const prompt = stripAgentReferenceMetadata(payload.prompt);
        return prompt === payload.prompt ? payload : { ...payload, prompt };
    }
    if (action === 'create_image_series') {
        for (const key of ['prompts', 'items', 'variants', 'regions']) {
            if (!Array.isArray(payload[key])) continue;
            return {
                ...payload,
                [key]: (payload[key] as unknown[]).map((item) => {
                    if (typeof item === 'string') return stripAgentReferenceMetadata(item);
                    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
                    const row = item as Record<string, unknown>;
                    const prompt = String(row.prompt || row.text || row.content || '');
                    return prompt ? { ...row, prompt: stripAgentReferenceMetadata(prompt) } : row;
                }),
            };
        }
    }
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        const actions = payload.actions.map((row) => {
            if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
            const item = row as Record<string, unknown>;
            const rowAction = String(item.action || '').trim();
            const rowPayload = resolveCanvasAgentActionPayload(item);
            const sanitized = sanitizeAgentActionPayload(rowAction, rowPayload);
            return sanitized === rowPayload ? row : { ...item, payload: sanitized };
        });
        return { ...payload, actions };
    }
    return payload;
}

function attachReferenceLookInstruction(
    userContent: string | CanvasChatAgentUserPart[],
    imageCount: number,
): string | CanvasChatAgentUserPart[] {
    if (imageCount <= 0) return userContent;
    const primer: CanvasChatAgentUserPart = {
        type: 'text',
        text: buildAttachedReferenceLookPrompt(imageCount),
    };
    if (Array.isArray(userContent)) {
        const hasImage = userContent.some((part) => part.type === 'image_url');
        if (!hasImage) return userContent;
        return [primer, ...userContent];
    }
    return userContent;
}

function collectGenerationPromptsFromAction(
    action: string,
    payload: Record<string, unknown>,
): string[] {
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        return payload.actions.flatMap((row) => {
            if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
            const item = row as Record<string, unknown>;
            return collectGenerationPromptsFromAction(
                String(item.action || '').trim(),
                resolveCanvasAgentActionPayload(item),
            );
        });
    }
    if (action === 'create_image_series') {
        for (const key of ['prompts', 'items', 'variants', 'regions']) {
            if (!Array.isArray(payload[key])) continue;
            return (payload[key] as unknown[])
                .map((item) => extractSeriesPromptText(item))
                .filter(Boolean);
        }
        return [];
    }
    if (!['create_node', 'update_node', 'run_generation', 'create_gen_image'].includes(action)) {
        return [];
    }
    const prompt = String(payload.prompt || '').trim();
    return prompt ? [prompt] : [];
}

/**
 * 落画布前整理 prompt：剥内部说明，把「图一/参考图二」改成 @1 @2。
 * 不再附加画面基准/角色基准段落，以免污染绘画提示词。
 */
function enrichAgentPromptWithReferenceAnchors(
    prompt: string,
    referencePlan?: ChatAgentReferencePlan,
): string {
    return finalizeChatAgentGenerationPrompt(prompt, referencePlan);
}

function enrichAgentActionPromptWithReferenceAnchors(
    action: string,
    payload: Record<string, unknown>,
    referencePlan?: ChatAgentReferencePlan,
): Record<string, unknown> {
    if (!referencePlan?.current.length && !referencePlan?.needsPreviousCharacter) return payload;
    const enrich = (value: unknown): string =>
        enrichAgentPromptWithReferenceAnchors(String(value || ''), referencePlan);

    if (['create_node', 'update_node', 'run_generation'].includes(action)) {
        const prompt = typeof payload.prompt === 'string' ? payload.prompt : '';
        if (!prompt.trim()) return payload;
        const nextPrompt = enrich(prompt);
        return nextPrompt === prompt ? payload : { ...payload, prompt: nextPrompt };
    }
    if (action === 'create_image_series') {
        for (const key of ['prompts', 'items', 'variants', 'regions']) {
            if (!Array.isArray(payload[key])) continue;
            return {
                ...payload,
                [key]: (payload[key] as unknown[]).map((item) => {
                    if (typeof item === 'string') return enrich(item);
                    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
                    const row = item as Record<string, unknown>;
                    const prompt = String(row.prompt || row.text || row.content || '').trim();
                    return prompt ? { ...row, prompt: enrich(prompt) } : row;
                }),
            };
        }
    }
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        return {
            ...payload,
            actions: payload.actions.map((row) => {
                if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
                const item = row as Record<string, unknown>;
                const rowAction = String(item.action || '').trim();
                const rowPayload = resolveCanvasAgentActionPayload(item);
                const enriched = enrichAgentActionPromptWithReferenceAnchors(
                    rowAction,
                    rowPayload,
                    referencePlan,
                );
                return enriched === rowPayload ? row : { ...item, payload: enriched };
            }),
        };
    }
    return payload;
}

function nodeTypeLabel(type: unknown): string {
    const raw = String(type || '节点').trim();
    const map: Record<string, string> = {
        'input-image': '插入图片',
        'gen-image': '生成图片',
        'gen-video': '生成视频',
        'text-node': '文本节点',
        'shot-breakdown': '逐帧拉片',
        'script-parse': '脚本解析',
        'preview': '预览与拼图',
    };
    return map[raw] || raw;
}

function buildToolCommand(toolName: string, args: Record<string, unknown>): string {
    if (toolName === 'analyze_canvas_images') {
        const count = Array.isArray(args.nodeIds) ? args.nodeIds.length : 0;
        return `Analyze ${count} canvas image${count === 1 ? '' : 's'}`;
    }
    if (toolName === 'find_canvas_nodes') return `Find canvas nodes: ${String(args.query || '').slice(0, 60)}`;
    if (toolName === 'request_asset_decision') {
        const decisionType = String(args.decisionType || '').trim();
        const count = Array.isArray(args.nodeIds) ? args.nodeIds.length : 0;
        return decisionType === 'confirm_canonical'
            ? 'Confirm canonical asset'
            : `Select asset candidate (${count})`;
    }
    if (toolName === 'get_project_report') return 'Get project report';
    if (toolName === 'get_canvas_state') return 'Get canvas state';
    if (toolName === 'list_generation_models') {
        const media = String(args.mediaType || 'all');
        return `List generation models (${media})`;
    }
    if (toolName === 'get_workflow_hint') {
        const workflowId = String(args.workflowId || '').trim();
        return workflowId ? `Get workflow hint: ${workflowId}` : 'Get workflow hint';
    }
    if (toolName === 'load_skill') return `Load skill ${String(args.name || args.skillId || '')}`.slice(0, 60);
    if (toolName === 'report_memory_usage') {
        return `Report memory usage (${Array.isArray(args.memoryIds) ? args.memoryIds.length : 0})`;
    }
    if (toolName === 'todowrite') {
        const count = Array.isArray(args.todos) ? args.todos.length : 0;
        return count > 0 ? `Update task list ×${count}` : 'Update task list';
    }
    if (toolName === 'ask_user_choice') return 'Ask user choice';
    const action = String(args.action || '').trim();
    const payload = args.payload && typeof args.payload === 'object' ? (args.payload as Record<string, unknown>) : {};
    if (toolName === 'execute_canvas_action') {
        if (isQdmCliEnabledForWrites()) {
            const cliCmd = formatQdmCliCommand(action, payload);
            if (cliCmd) return cliCmd;
        }
        if (action === 'gen_image') return 'gen_image';
        if (action === 'write_text') return 'write_text';
        if (action === 'create_node') {
            const nodeType = String(payload.type || 'node');
            return `Create ${nodeType} node`;
        }
        if (action === 'create_image_series') {
            const count = Array.isArray(payload.prompts) ? payload.prompts.length : 0;
            return count > 0 ? `Create image series ×${count}` : 'Create image series';
        }
        if (action === 'run_generation') {
            const nodeId = String(payload.nodeId || payload.id || 'target');
            return `Run generation on ${nodeId}`;
        }
        if (action === 'connect_nodes') {
            return `Connect nodes ${String(payload.from || '')} → ${String(payload.to || '')}`;
        }
        if (action === 'update_node') {
            return `Update node ${String(payload.nodeId || payload.id || '')}`;
        }
        if (action === 'select_node') {
            return `Select node ${String(payload.nodeId || payload.id || '')}`;
        }
        if (action === 'batch_actions') {
            const actions = Array.isArray(payload.actions) ? payload.actions : [];
            if (actions.length === 0) return 'Batch canvas actions';
            const counts = new Map<string, number>();
            for (const row of actions) {
                if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
                const name = String((row as Record<string, unknown>).action || '').trim() || 'action';
                counts.set(name, (counts.get(name) || 0) + 1);
            }
            const creates = counts.get('create_node') || 0;
            const runs = counts.get('run_generation') || 0;
            const connects = counts.get('connect_nodes') || 0;
            const updates = counts.get('update_node') || 0;
            const series = counts.get('create_image_series') || 0;
            if (runs > 0 && creates > 0) return `Create and generate ×${Math.max(creates, runs)}`;
            if (series > 0) return 'Create image series';
            if (runs > 0 && (connects > 0 || updates > 0)) return `Prepare and generate ×${runs}`;
            if (creates > 0 && (connects > 0 || updates > 0)) {
                return `Create and wire ${creates} node${creates > 1 ? 's' : ''}`;
            }
            if (creates > 0) return `Create ${creates} canvas node${creates > 1 ? 's' : ''}`;
            if (runs > 0) return `Run generation ×${runs}`;
            if (updates > 0) return `Update ${updates} node${updates > 1 ? 's' : ''}`;
            if (connects > 0) return `Connect nodes ×${connects}`;
            return `Batch canvas actions ×${actions.length}`;
        }
        if (action === 'delete_node') return `Delete node ${String(payload.nodeId || payload.id || '')}`;
        if (action === 'cleanup_orphan_nodes') return 'Cleanup orphan reference images';
        if (action === 'undo') return 'Undo last canvas change';
        if (action === 'redo') return 'Redo last canvas change';
        if (action === 'duplicate_node') return `Duplicate node ${String(payload.nodeId || payload.id || '')}`;
        return action ? `execute_canvas_action · ${action}` : 'Execute canvas action';
    }
    return toolName;
}

function buildToolResultMeta(
    toolName: string,
    args: Record<string, unknown>,
    result: { content: string; ok: boolean; summary: string },
    bridge: CanvasChatAgentBridge,
): string | undefined {
    if (toolName === 'get_canvas_state') {
        try {
            const state = bridge.getState();
            const selected =
                state.selectedNodeIds?.length
                    ? state.selectedNodeIds.join(',')
                    : state.selectedNodeId || 'none';
            return `${state.nodes.length} 个节点 · ${state.connections.length} 条连线 · 已选 ${selected}`;
        } catch {
            return undefined;
        }
    }
    if (toolName === 'find_canvas_nodes') {
        try {
            const parsed = JSON.parse(result.content) as { matches?: Array<{ nodeId?: string }> };
            const matches = Array.isArray(parsed.matches) ? parsed.matches : [];
            return matches.length > 0
                ? matches.map((match) => match.nodeId).filter(Boolean).join(', ')
                : 'no matches';
        } catch {
            return result.summary;
        }
    }
    if (toolName === 'list_generation_models') {
        try {
            const parsed = JSON.parse(result.content) as { models?: unknown[] };
            const count = Array.isArray(parsed.models) ? parsed.models.length : 0;
            return `${count} 个模型 · 类型 ${String(args.mediaType || '全部')}`;
        } catch {
            return result.summary;
        }
    }
    if (toolName === 'get_workflow_hint') {
        try {
            const parsed = JSON.parse(result.content) as { id?: string; steps?: unknown[] };
            const stepCount = Array.isArray(parsed.steps) ? parsed.steps.length : 0;
            return `${parsed.id || args.workflowId || 'workflow'} · ${stepCount} 个步骤`;
        } catch {
            return result.summary;
        }
    }
    if (toolName === 'ask_user_choice') {
        try {
            const parsed = JSON.parse(result.content) as { selectedId?: string; label?: string };
            const choiceType = String(args.choiceType || 'other');
            return `${choiceType}: ${parsed.label || parsed.selectedId || result.summary}`;
        } catch {
            return result.summary;
        }
    }
    if (toolName === 'request_asset_decision') {
        try {
            const parsed = JSON.parse(result.content) as {
                cancelled?: boolean;
                selectedNodeId?: string;
                canonicalNodeId?: string;
                demotedCanonicalNodeIds?: string[];
            };
            if (parsed.cancelled) return 'User cancelled asset decision';
            const nodeId = parsed.canonicalNodeId || parsed.selectedNodeId;
            if (nodeId) {
                const suffix = parsed.demotedCanonicalNodeIds?.length
                    ? `; demoted ${parsed.demotedCanonicalNodeIds.length} previous canonical`
                    : '';
                return `${nodeId}${suffix}`;
            }
        } catch {
            // Fall through to the tool summary for malformed/legacy results.
        }
        return result.summary;
    }
    if (toolName === 'execute_canvas_action') {
        const action = String(args.action || '').trim();
        const payload = args.payload && typeof args.payload === 'object' ? (args.payload as Record<string, unknown>) : {};
        if (action === 'create_node' && payload.prompt) {
            return `提示词：${String(payload.prompt).slice(0, 72)}`;
        }
        if (action === 'create_image_series' && Array.isArray(payload.prompts)) {
            const texts = payload.prompts.map(extractSeriesPromptText).filter(Boolean);
            const first = texts[0]?.slice(0, 48) || '';
            return texts.length > 1 ? `${first}… 等 ${texts.length} 条` : first;
        }
        if (action === 'run_generation') {
            const state = bridge.getState();
            const nodeId = String(payload.nodeId || payload.id || '');
            const node = state.nodes.find((n) => n.id === nodeId);
            if (node?.isGenerating) return `节点 ${nodeId} · 生成中`;
            if (node?.errorMsg) return `节点 ${nodeId} · 失败`;
            return nodeId ? `节点 ${nodeId} · 已触发` : result.summary;
        }
        return result.ok ? '完成' : result.summary;
    }
    return result.ok ? undefined : result.summary;
}

function traceKindForTool(toolName: string): ChatAgentMindTraceItem['kind'] {
    if (toolName === 'analyze_canvas_images') return 'observe';
    if (toolName === 'get_project_report') return 'observe';
    if (toolName === 'get_canvas_state' || toolName === 'list_generation_models') return 'observe';
    if (toolName === 'find_canvas_nodes') return 'observe';
    if (toolName === 'report_memory_usage') return 'observe';
    if (toolName === 'todowrite') return 'plan';
    if (toolName === 'load_skill') return 'plan';
    if (toolName === 'get_workflow_hint') return 'plan';
    if (toolName === 'ask_user_choice') return 'ask';
    if (toolName === 'request_asset_decision') return 'ask';
    return 'execute';
}

function parseToolArguments(raw: unknown): { args: Record<string, unknown>; parseError?: string } {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { args: raw as Record<string, unknown> };
    if (typeof raw !== 'string' || !raw.trim()) return { args: {} };
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? { args: parsed as Record<string, unknown> }
            : { args: {}, parseError: 'tool arguments is not a JSON object' };
    } catch {
        return {
            args: {},
            parseError: `tool arguments JSON parse failed: ${String(raw).slice(0, 160)}`,
        };
    }
}

function compactAgentHistoryResult(message: ChatMessage): string {
    const steps = message.toolSteps ?? [];
    if (steps.length === 0) return '';

    const successful = steps.filter((step) => step.ok);
    const failed = steps.filter((step) => !step.ok);
    const nodeIds = new Set<string>();
    for (const step of successful) {
        if (step.targetNodeId) nodeIds.add(step.targetNodeId);
        for (const nodeId of [...(step.submittedNodeIds ?? []), ...(step.analyzedNodeIds ?? [])]) {
            if (nodeId) nodeIds.add(nodeId);
        }
    }
    const choices = successful
        .filter((step) => step.tool === 'ask_user_choice' || step.tool === 'request_asset_decision')
        .map((step) => step.summary)
        .filter(Boolean);
    const loadedSkills = successful
        .filter((step) => step.tool === 'load_skill')
        .map((step) => step.summary)
        .filter(Boolean);
    const actions = successful
        .filter((step) => step.tool === 'execute_canvas_action')
        .map((step) => step.action || step.summary)
        .filter(Boolean);
    const lines = [
        `状态：${message.agentStatus || (failed.length > 0 ? 'error' : 'done')}`,
        actions.length > 0 ? `已执行：${actions.slice(-8).join('、')}` : '',
        nodeIds.size > 0 ? `真实节点：${[...nodeIds].slice(-12).join(', ')}` : '',
        choices.length > 0 ? `用户选择：${choices.slice(-4).join('；')}` : '',
        loadedSkills.length > 0 ? `已加载 Skill：${loadedSkills.slice(-4).join('；')}` : '',
        failed.length > 0
            ? `错误：${failed.slice(-4).map((step) => `${step.action || step.tool}: ${step.summary}`).join('；')}`
            : '',
    ].filter(Boolean);
    return lines.length > 0 ? `\n\n[Agent 执行摘要]\n${lines.join('\n')}` : '';
}

function formatHistoryUserContent(message: ChatMessage): string {
    const files = message.files?.filter((file) => file?.name || file?.isImage || file?.isVideo) ?? [];
    if (files.length === 0) return message.content;
    const names = files
        .map((file, index) => file.name?.trim() || (file.isVideo ? `视频${index + 1}` : `附件${index + 1}`))
        .join('、');
    return `${message.content}\n\n[当时附带 ${files.length} 个媒体文件：${names}]`;
}

export function buildHistoryApiMessages(history: ChatMessage[], limit: number): AgentApiMessage[] {
    return history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .filter((m) => m.content.trim() && !m.agentPendingChoice)
        .slice(-limit)
        .map((m) => ({
            role: m.role,
            content: m.role === 'assistant' ? `${m.content}${compactAgentHistoryResult(m)}` : formatHistoryUserContent(m),
        }));
}

/** Agent 回读只要 API 用到的字段。官方 DeepSeek 全量前缀时，避免把 mind/base64 再拷一份进循环。 */
export function slimHistoryMessagesForAgentApi(history: ChatMessage[]): ChatMessage[] {
    return history.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        agentStatus: message.agentStatus,
        agentPendingChoice: message.agentPendingChoice,
        files: message.files?.map((file) => ({
            name: file.name,
            type: file.type,
            isImage: file.isImage,
            isVideo: file.isVideo,
        })),
        toolSteps: message.toolSteps?.map((step) => ({
            id: step.id,
            tool: step.tool,
            action: step.action,
            summary: step.summary,
            ok: step.ok,
            targetNodeId: step.targetNodeId,
            submittedNodeIds: step.submittedNodeIds,
            analyzedNodeIds: step.analyzedNodeIds,
        })),
    }));
}

export function inferHistoricalCharacterReferenceNodeIds(
    history: ChatMessage[],
    state: SafeCanvasAgentState,
): string[] {
    const validReferenceIds = new Set(
        state.nodes
            .filter((node) => CHARACTER_REFERENCE_NODE_TYPES.has(node.type))
            .map((node) => node.id),
    );
    for (let assistantIndex = history.length - 1; assistantIndex >= 0; assistantIndex -= 1) {
        const assistant = history[assistantIndex];
        if (assistant?.role !== 'assistant' || !assistant.toolSteps?.length) continue;
        let user: ChatMessage | undefined;
        for (let userIndex = assistantIndex - 1; userIndex >= 0; userIndex -= 1) {
            if (history[userIndex]?.role === 'user') {
                user = history[userIndex];
                break;
            }
        }
        if (!user) continue;
        const referenceIds = assistant.toolSteps
            .filter((step) => step.ok && step.action === 'create_node' && step.targetNodeId)
            .map((step) => String(step.targetNodeId || '').trim())
            .filter((nodeId, index, all) => validReferenceIds.has(nodeId) && all.indexOf(nodeId) === index);
        if (referenceIds.length === 0) continue;
        const attachedImageCount = (user.files || []).filter(
            (file) => file.isImage || String(file.type || '').toLowerCase().startsWith('image/'),
        ).length;
        const priorPlan = resolveChatAgentReferencePlan(
            user.content,
            attachedImageCount || referenceIds.length,
        );
        const characterIds = priorPlan.current
            .filter((item) => item.role === 'character')
            .map((item) => referenceIds[item.imageIndex - 1])
            .filter((nodeId): nodeId is string => Boolean(nodeId));
        if (characterIds.length > 0) return characterIds;
    }
    return [];
}

function findBestReferenceNodeId(state: SafeCanvasAgentState): string | null {
    const selected = state.selectedNodeIds?.length
        ? state.selectedNodeIds
        : state.selectedNodeId
          ? [state.selectedNodeId]
          : [];
    for (const id of selected) {
        const n = state.nodes.find((node) => node.id === id);
        if (n && CHARACTER_REFERENCE_NODE_TYPES.has(n.type)) return n.id;
    }
    const inputImage = state.nodes.find((n) => n.type === 'input-image' && n.hasMedia !== false);
    return inputImage?.id ?? null;
}

function collectThisTurnReferenceNodeIds(
    state: SafeCanvasAgentState,
    nodeIdContext?: AgentNodeIdContext,
): string[] {
    const fromCtx = (nodeIdContext?.createdInputImageNodeIds || []).filter((id) =>
        state.nodes.some((n) => n.id === id && CHARACTER_REFERENCE_NODE_TYPES.has(n.type)),
    );
    if (fromCtx.length > 0) return fromCtx;
    if (nodeIdContext?.lastInputNodeId) {
        const last = state.nodes.find((n) => n.id === nodeIdContext.lastInputNodeId);
        if (last && CHARACTER_REFERENCE_NODE_TYPES.has(last.type)) return [last.id];
    }
    const one = findBestReferenceNodeId(state);
    return one ? [one] : [];
}

type PlannedReferenceLink = { nodeId: string; role: ChatAgentReferenceRole };
type GenerationToolResult = Pick<CanvasAgentExecuteResult, 'ok' | 'nodeId' | 'submittedNodeIds'> & {
    targetNodeId?: string;
};

function collectGenerationReceiptNodeIds(
    action: string,
    type: string,
    payload: Record<string, unknown>,
    result: GenerationToolResult,
    state: SafeCanvasAgentState,
): string[] {
    const submitted = getConfirmedSubmittedGenerationNodeIds(result);
    const ids = new Set<string>(submitted);
    const primary = String(
        result.nodeId || result.targetNodeId || payload.nodeId || payload.id || '',
    ).trim();
    if (
        action === 'create_node' &&
        (type === 'gen-image' || type === 'gen-video') &&
        primary &&
        submitted.includes(primary)
    ) {
        ids.add(primary);
    }
    if ((action === 'run_generation' || action === 'create_image_series') && primary) {
        ids.add(primary);
    }
    return [...ids].filter((nodeId) => {
        const node = state.nodes.find((item) => item.id === nodeId);
        if (!node) return submitted.includes(nodeId);
        return node.type === 'gen-image' || node.type === 'gen-video';
    });
}

function buildGenerationReceiptForNode(
    nodeId: string,
    action: string,
    type: string,
    payload: Record<string, unknown>,
    result: GenerationToolResult,
    state: SafeCanvasAgentState,
    referencePlan: ChatAgentReferencePlan | undefined,
    nodeIdContext: AgentNodeIdContext | undefined,
    genPrefs: ChatAgentGenPrefs,
): ChatAgentGenerationReceipt {
    const node = state.nodes.find((item) => item.id === nodeId);
    const settings = payload.settings && typeof payload.settings === 'object'
        ? payload.settings as Record<string, unknown>
        : {};
    const isPrimaryTarget = nodeId === String(result.nodeId || result.targetNodeId || payload.nodeId || payload.id || '').trim();
    const prompt = stripAgentReferenceMetadata(
        String(
            nodeIdContext?.promptByNodeId[nodeId] ||
            (isPrimaryTarget ? payload.prompt : '') ||
            node?.promptPreview ||
            '',
        ),
    );
    const selectedRefs = collectReferencePlanItemsForTarget(state, nodeId, nodeIdContext, referencePlan);
    const submittedIds = getConfirmedSubmittedGenerationNodeIds(result);
    const submitted = submittedIds.includes(nodeId) || (action === 'run_generation' && result.ok && isPrimaryTarget);
    const modelId = String(payload.model || settings.model || node?.model || genPrefs.modelId || '').trim() || undefined;
    const modelCfg = (state.visibleModels || []).find((item) => item.id === modelId || item.modelName === modelId);
    const rawModelLabel = modelCfg?.modelName || modelId;
    const modelLabel = rawModelLabel
        ? rawModelLabel
            .replace(/^gpt-image-2\.5-sunburst$/i, 'GPT Image 2.5 Pro')
            .replace(/^gpt-image-2\.5-flare$/i, 'GPT Image 2.5 Fast')
            .replace(/^gpt-image-2-all$/i, 'GPT Image 2 -All')
            .replace(/^gpt-image-2$/i, 'GPT Image 2')
            .replace(/^gpt-image-2-fal$/i, 'GPT Image 2 - Fal')
            .replace(/^gpt-image-2\.5-sunburst-fal$/i, 'GPT Image 2.5 Pro - Fal')
            .replace(/^gpt-image-2\.5-flare-fal$/i, 'GPT Image 2.5 Fast - Fal')
            .replace(/^muse-image-fal$/i, 'Muse-Image - Fal')
            .replace(/^moss-image-fal$/i, 'MOSS Image - Fal')
            .replace(/^mai-image-2\.5-pro-fal$/i, 'MAI Image 2.5 Pro - Fal')
            .replace(/^fibo-2-generate-fal$/i, 'Fibo 2.0 - Fal')
            .replace(/^kling-v4-image-fal$/i, 'Kling Image V4 - Fal')
            .replace(/^kling-v4-long-image-fal$/i, 'Kling V4 Long Image - Fal')
            .replace(/^grok-imagine-image-2\.0-fal$/i, 'Grok-Imagine 2.0 - Fal')
            .replace(/^grok-imagine-image-quality-fal$/i, 'Grok-Quality - Fal')
            .replace(/^grok-imagine-image-fal$/i, 'Grok-Imagine - Fal')
            .replace(/^grok-imagine-video-fal$/i, 'Grok-Imagine - Fal')
            .replace(/^seedream-5\.0-pro-fal$/i, 'Seedream 5.0 Pro - Fal')
            .replace(/^seedream-5\.0-lite-fal$/i, 'Seedream 5.0 Lite - Fal')
            .replace(/^grok-imagine-image-2\.0$/i, 'Grok-Imagine 2.0')
            .replace(/^grok-imagine-image-quality$/i, 'Grok-Quality')
            .replace(/^grok-imagine-image$/i, 'Grok-Imagine')
        : undefined;
    const quantityRaw = Number(settings.batchSize ?? payload.batchSize ?? 1);
    const quantity = Number.isFinite(quantityRaw) && quantityRaw > 0 ? Math.round(quantityRaw) : 1;
    return {
        nodeId,
        title: String(
            node?.nodeName ||
            (isPrimaryTarget ? payload.nodeName : '') ||
            (type === 'gen-video' || node?.type === 'gen-video' ? '视频生成' : '图片生成'),
        ).trim(),
        prompt,
        status: result.ok ? (submitted ? 'submitted' : 'prepared') : 'error',
        model: modelLabel,
        modelId,
        ratio: String(
            node?.ratio ||
            payload.ratio ||
            payload.gptImage2AspectRatio ||
            settings.ratio ||
            settings.gptImage2AspectRatio ||
            genPrefs.ratio ||
            '',
        ).trim() || undefined,
        resolution: String(
            node?.resolution ||
            payload.resolution ||
            payload.gptImage2Resolution ||
            settings.resolution ||
            settings.gptImage2Resolution ||
            genPrefs.resolution ||
            '',
        ).trim() || undefined,
        quality: String(
            payload.quality ||
            payload.gptImageQuality ||
            settings.quality ||
            settings.gptImageQuality ||
            '',
        ).trim() || undefined,
        quantity,
        referenceIndexes: selectedRefs.map((item) => item.imageIndex),
        referenceRoles: selectedRefs.map((item) => item.role),
        referenceBindings: node?.generationReferences as ChatAgentGenerationReceipt['referenceBindings'],
        design: node?.design,
        revisionOf: node?.revisionOf,
    };
}

function buildGenerationReceipts(
    toolName: string,
    args: Record<string, unknown>,
    result: GenerationToolResult,
    bridge: CanvasChatAgentBridge,
    referencePlan: ChatAgentReferencePlan | undefined,
    nodeIdContext: AgentNodeIdContext | undefined,
    genPrefs: ChatAgentGenPrefs,
): ChatAgentGenerationReceipt[] {
    if (toolName !== 'execute_canvas_action') return [];
    const action = String(args.action || '').trim();
    const hasSubmittedNodes = Array.isArray(result.submittedNodeIds) && result.submittedNodeIds.length > 0;
    if (action !== 'create_node' && action !== 'run_generation' && action !== 'create_image_series' && !hasSubmittedNodes) {
        return [];
    }
    const payload = resolveCanvasAgentActionPayload(args);
    const type = String(payload.type || '').trim();
    if (action === 'create_node' && type !== 'gen-image' && type !== 'gen-video') return [];
    const state = bridge.getState();
    const nodeIds = collectGenerationReceiptNodeIds(action, type, payload, result, state);
    return nodeIds.map((nodeId) =>
        buildGenerationReceiptForNode(
            nodeId,
            action,
            type,
            payload,
            result,
            state,
            referencePlan,
            nodeIdContext,
            genPrefs,
        ),
    );
}

const FIGURE_INDEX_CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

/** 按「参考图1 / 图二」节点名找回本轮附件对应的画布参考，避免模型漏建 input-image 后连不上。 */
export function findCanvasReferenceNodeIdForImageIndex(
    state: SafeCanvasAgentState,
    imageIndex: number,
    alreadyUsed: Set<string> = new Set(),
): string | undefined {
    if (!Number.isInteger(imageIndex) || imageIndex < 1) return undefined;
    const cn = FIGURE_INDEX_CN[imageIndex] || '';
    const nameRe = new RegExp(
        `(?:参考图|附件图|图)\\s*(?:${imageIndex}${cn ? `|${cn}` : ''})(?:\\b|\\s|[-—–]|$)`,
    );
    const match = state.nodes.find((node) => {
        if (alreadyUsed.has(node.id)) return false;
        if (!CHARACTER_REFERENCE_NODE_TYPES.has(node.type)) return false;
        return nameRe.test(String(node.nodeName || ''));
    });
    return match?.id;
}

/** 参考节点 → 对话附件编号（imageIndex）；无法确定时返回 null */
export function resolveReferenceImageIndexOfNodeId(
    state: SafeCanvasAgentState,
    nodeIdContext: AgentNodeIdContext | undefined,
    nodeId: string,
): number | null {
    const byIndex = nodeIdContext?.inputImageNodeIdByIndex;
    if (byIndex) {
        for (const [index, id] of Object.entries(byIndex)) {
            if (id === nodeId) return Number(index);
        }
    }
    const created = nodeIdContext?.createdInputImageNodeIds;
    if (created) {
        const pos = created.indexOf(nodeId);
        if (pos >= 0) return pos + 1;
    }
    const node = state.nodes.find((n) => n.id === nodeId || n.nodeName === nodeId);
    const name = String(node?.nodeName || '');
    const cnMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
    const match = /(?:参考图|附件图|图)\s*([一二三四五六七八九十]|\d+)/.exec(name);
    if (!match) return null;
    return /^\d+$/.test(match[1]) ? Number(match[1]) : cnMap[match[1]] || null;
}

/**
 * 拆分成品时按目标节点 prompt 判断它属于哪组成品：
 * - 'ui'：UI/界面 成品 → 只用 style 参考；
 * - 'character'：角色成品 → 只用 character + supplementary 参考；
 * - null：无法判断（保持旧行为，不强行裁剪）。
 */
export function classifySplitTargetGroup(prompt: string): 'ui' | 'character' | null {
    const text = String(prompt || '');
    if (!text.trim()) return null;
    const uiHits = (text.match(
        /(?:UI|界面|绿幕|面板|卡片式|卡片|布局|按钮|菜单|属性|进度条|雷达|图标|信息层级|横版画面|界面设计)/gi,
    ) || []).length;
    const charHits = (text.match(
        /(?:角色|人物|主体|幽灵|卡通|形象|立绘|姿势|道具|材质|渲染)/gi,
    ) || []).length;
    if (uiHits === 0 && charHits === 0) return null;
    if (uiHits >= charHits) return 'ui';
    return 'character';
}

const SPLIT_UI_ROLES: ChatAgentReferenceRole[] = ['style'];
const SPLIT_CHARACTER_ROLES: ChatAgentReferenceRole[] = ['character', 'supplementary'];

/** 拆分成品目标组应使用的参考角色集合；无法判断时返回 null */
function splitOwnRolesForTarget(group: 'ui' | 'character' | null): ChatAgentReferenceRole[] | null {
    if (group === 'ui') return SPLIT_UI_ROLES;
    if (group === 'character') return SPLIT_CHARACTER_ROLES;
    return null;
}

/** 拆分成品时，该目标节点「应该连」的计划参考：按 prompt 分类到 UI/角色组后取对应角色 */
function filterSplitPlannedLinksForTarget(
    planned: PlannedReferenceLink[],
    promptForTarget: string,
): PlannedReferenceLink[] {
    const ownRoles = splitOwnRolesForTarget(classifySplitTargetGroup(promptForTarget));
    if (!ownRoles) return planned;
    return planned.filter((link) => ownRoles.includes(link.role));
}

/**
 * 拆分输出时的连线拦截：目标节点 prompt 已能分类（UI 或角色）时，
 * 把 connect 请求里不属于该成品组的参考从 fromNodes/refs/from 里裁掉，
 * 防止「角色参考被连到 UI 成品」这类多连线。分类犹豫（UI/角色命中数相等或都为零）时不裁剪。
 * 覆盖 connect_nodes / connect_multi_refs 及 batch_actions 嵌套行。
 */
export function filterConnectRefsToOwnGroup(
    action: string,
    payload: Record<string, unknown>,
    nodeIdContext: AgentNodeIdContext | undefined,
    state: SafeCanvasAgentState,
    plan: ChatAgentReferencePlan | undefined,
): Record<string, unknown> {
    if (!plan || plan.singleOutputByDefault) return payload;
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        return {
            ...payload,
            actions: payload.actions.map((row) => {
                if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
                const item = row as Record<string, unknown>;
                const rowAction = String(item.action || '').trim();
                const rowPayload = resolveCanvasAgentActionPayload(item);
                const filtered = filterConnectRefsToOwnGroup(rowAction, rowPayload, nodeIdContext, state, plan);
                return filtered === rowPayload ? row : { ...item, payload: filtered };
            }),
        };
    }
    if (action !== 'connect_nodes' && action !== 'connect_multi_refs') return payload;
    const targetId = String(payload.to || payload.toNodeId || '').trim();
    if (!targetId) return payload;
    const target = state.nodes.find((n) => n.id === targetId || n.nodeName === targetId);
    const prompt = String(nodeIdContext?.promptByNodeId[targetId] || target?.promptPreview || '').trim();
    if (!prompt) return payload;
    const uiHits = (prompt.match(
        /(?:UI|界面|绿幕|面板|卡片式|卡片|布局|按钮|菜单|属性|进度条|雷达|图标|信息层级|横版画面|界面设计)/gi,
    ) || []).length;
    const charHits = (prompt.match(
        /(?:角色|人物|主体|幽灵|卡通|形象|立绘|姿势|道具|材质|渲染)/gi,
    ) || []).length;
    if (uiHits === 0 && charHits === 0) return payload;
    if (uiHits === charHits) return payload; // 犹豫时不裁剪，避免误删
    const ownRoles = uiHits > charHits ? SPLIT_UI_ROLES : SPLIT_CHARACTER_ROLES;

    const source = ['fromNodes', 'refs', 'from'].find((key) => Array.isArray(payload[key]));
    if (!source) return payload;
    const list = payload[source] as string[];
    const kept = list.filter((id) => {
        const node = state.nodes.find((n) => n.id === id || n.nodeName === id);
        if (!node || !CHARACTER_REFERENCE_NODE_TYPES.has(node.type)) return true; // 非参考节点保留
        const imageIndex = resolveReferenceImageIndexOfNodeId(state, nodeIdContext, id);
        if (imageIndex === null) return true; // 未知参考节点保留，避免误删
        const planItem = plan.current.find((item) => item.imageIndex === imageIndex);
        if (!planItem) return true; // 不在拆分计划里的参考保留
        return ownRoles.includes(planItem.role);
    });
    if (kept.length === list.length) return payload;
    return { ...payload, [source]: kept };
}

/**
 * 把 connect 的参考顺序规范化为对话附件顺序（imageIndex 升序）：
 * 画布节点参考条按连接顺序渲染 @1、@2…，而提示词里的 @N 也按附件顺序固定，
 * 因此 fromNodes 必须与附件顺序一致，避免出现「提示词里 @1=海报、画布上却是参考图2」
 * 的编号错位。只重排已知的 input-image 参考节点；其他节点保持原顺序。
 */
export function normalizeReferenceConnectOrder(
    action: string,
    payload: Record<string, unknown>,
    nodeIdContext: AgentNodeIdContext | undefined,
    state: SafeCanvasAgentState,
): Record<string, unknown> {
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        return {
            ...payload,
            actions: payload.actions.map((row) => {
                if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
                const item = row as Record<string, unknown>;
                const rowAction = String(item.action || '').trim();
                const rowPayload = resolveCanvasAgentActionPayload(item);
                const normalized = normalizeReferenceConnectOrder(rowAction, rowPayload, nodeIdContext, state);
                return normalized === rowPayload ? row : { ...item, payload: normalized };
            }),
        };
    }
    if (action !== 'connect_nodes' && action !== 'connect_multi_refs') return payload;
    const source = Array.isArray(payload.fromNodes)
        ? 'fromNodes'
        : Array.isArray(payload.refs)
          ? 'refs'
          : Array.isArray(payload.from)
            ? 'from'
            : null;
    if (!source) return payload;
    const list = payload[source] as string[];
    if (list.length < 2) return payload;

    const indexOfNodeId = (nodeId: string): number | null =>
        resolveReferenceImageIndexOfNodeId(state, nodeIdContext, nodeId);

    const scored = list.map((id, pos) => ({ id, pos, index: indexOfNodeId(id) }));
    const known = scored
        .filter((item) => item.index !== null)
        .sort((a, b) => (a.index as number) - (b.index as number));
    const unknown = scored.filter((item) => item.index === null).sort((a, b) => a.pos - b.pos);
    const reordered = [...known, ...unknown].map((item) => item.id);
    if (reordered.every((id, pos) => id === list[pos])) return payload;
    return { ...payload, [source]: reordered };
}

const MAX_LEGACY_CANVAS_REFS = 4;

function collectNumberedCanvasLegacyRefs(
    state: SafeCanvasAgentState,
): Array<{ index: number; nodeId: string }> {
    const cnMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
    const refs: Array<{ index: number; nodeId: string }> = [];
    for (const node of state.nodes) {
        if (!CHARACTER_REFERENCE_NODE_TYPES.has(node.type)) continue;
        const name = String(node.nodeName || '');
        const m = /(?:参考图|附件图|图)\s*([一二三四五六七八九十]|\d+)/.exec(name);
        if (!m) continue;
        const index = /^\d+$/.test(m[1]) ? Number(m[1]) : cnMap[m[1]];
        if (!Number.isInteger(index) || index < 1) continue;
        refs.push({ index, nodeId: node.id });
    }
    refs.sort((a, b) => a.index - b.index);
    const seen = new Set<number>();
    return refs.filter((r) => {
        if (seen.has(r.index)) return false;
        seen.add(r.index);
        return true;
    });
}

/** 无「参考图N」命名时，用选中或画布已有媒体图作为历史参考（最多 4 张）。 */
function collectUnnamedCanvasLegacyRefs(
    state: SafeCanvasAgentState,
): Array<{ index: number; nodeId: string }> {
    const media = state.nodes.filter(
        (node) => CHARACTER_REFERENCE_NODE_TYPES.has(node.type) && node.hasMedia === true,
    );
    if (media.length === 0) return [];
    const selectedIds = new Set(
        [...(state.selectedNodeIds || []), state.selectedNodeId].filter(
            (id): id is string => Boolean(id),
        ),
    );
    const selected = media.filter((node) => selectedIds.has(node.id) || node.isSelected);
    const pool = (selected.length > 0 ? selected : media).slice(0, MAX_LEGACY_CANVAS_REFS);
    return pool.map((node, i) => ({ index: i + 1, nodeId: node.id }));
}

/**
 * 重开会话继续生产时，本轮往往没有新附件，但画布上已有参考图。
 * 先认「参考图N/附件图N/图N」命名；没有编号名时回退到选中或已有媒体图。
 * 注入本轮参考计划，让 ensureGenNodeReference / 对账逻辑自动把这些旧参考
 * 连到新创建的生成节点——否则模型会“不读上下文、不连线直接生成”。
 * 仅在无本轮附件且为生成类需求时启用；返回注入的参考图数量。
 */
export function injectCanvasLegacyReferencePlan(params: {
    plan: ChatAgentReferencePlan;
    state: SafeCanvasAgentState;
    generationIntent: boolean;
    chatImageCount: number;
    canvasReferenceNodeIds?: string[];
}): number {
    const { plan, state, generationIntent, chatImageCount } = params;
    if (chatImageCount > 0 || !generationIntent || plan.current.length > 0) return 0;
    // 启动时的框选快照优先于切换模式后的选择，也优先于旧节点的“参考图N”名称。
    const selectedIds = params.canvasReferenceNodeIds?.length
        ? params.canvasReferenceNodeIds
        : [...(state.selectedNodeIds || []), ...(state.selectedNodeId ? [state.selectedNodeId] : [])];
    const selected = [...new Set(selectedIds)].filter((id) => state.nodes.some(
        (node) => node.id === id && CHARACTER_REFERENCE_NODE_TYPES.has(node.type) && node.hasMedia,
    ));
    const numbered = collectNumberedCanvasLegacyRefs(state);
    const picked = selected.length > 0
        ? selected.map((nodeId, index) => ({ nodeId, index: index + 1 }))
        : params.canvasReferenceNodeIds?.length
          ? []
          : numbered.length > 0 ? numbered : collectUnnamedCanvasLegacyRefs(state);
    if (picked.length === 0) return 0;
    plan.current = picked.map((r) => ({
        imageIndex: r.index,
        role: 'primary' as const,
        note: `画布历史参考图${r.index}（node ${r.nodeId}）`,
        nodeId: r.nodeId,
    }));
    plan.needsPreviousCharacter = false;
    plan.singleOutputByDefault = true;
    plan.reason = '本轮无新附件：复用画布上已有的参考图节点作为历史参考';
    return picked.length;
}

/** 只有“本轮没有新附件”的续作计划才允许按画布旧名称找参考，避免新附件误连历史同名节点。 */
function allowsLegacyNamedReferenceFallback(plan: ChatAgentReferencePlan | undefined): boolean {
    if (!plan) return false;
    return plan.reason.includes('本轮无新附件') || plan.current.every((item) => item.note.includes('画布历史参考图'));
}

function collectThisTurnIndexedLinks(
    nodeIdContext?: AgentNodeIdContext,
    plan?: ChatAgentReferencePlan,
): PlannedReferenceLink[] {
    const byIndex = nodeIdContext?.inputImageNodeIdByIndex || {};
    return Object.keys(byIndex)
        .map(Number)
        .filter((index) => Number.isInteger(index) && index >= 1 && byIndex[index])
        .sort((left, right) => left - right)
        .map((imageIndex) => ({
            nodeId: byIndex[imageIndex],
            role: plan?.current.find((item) => item.imageIndex === imageIndex)?.role || 'primary',
        }));
}

function collectPlannedReferenceLinks(
    state: SafeCanvasAgentState,
    nodeIdContext: AgentNodeIdContext | undefined,
    plan: ChatAgentReferencePlan | undefined,
    historicalCharacterNodeIds: string[] = [],
): PlannedReferenceLink[] {
    if (!plan) {
        return collectThisTurnReferenceNodeIds(state, nodeIdContext).map((nodeId) => ({
            nodeId,
            role: 'primary' as const,
        }));
    }
    const links: PlannedReferenceLink[] = [];
    const used = new Set<string>();
    const allowNamedFallback = allowsLegacyNamedReferenceFallback(plan);
    for (const item of plan.current) {
        const mapped = nodeIdContext?.inputImageNodeIdByIndex[item.imageIndex];
        const orderedFallback = nodeIdContext?.createdInputImageNodeIds[item.imageIndex - 1];
        const plannedId = item.nodeId && !used.has(item.nodeId) ? item.nodeId : undefined;
        const namedFallback = allowNamedFallback
            ? findCanvasReferenceNodeIdForImageIndex(state, item.imageIndex, used)
            : undefined;
        const nodeId = mapped || orderedFallback || plannedId || namedFallback;
        if (
            nodeId &&
            state.nodes.some((node) => node.id === nodeId && CHARACTER_REFERENCE_NODE_TYPES.has(node.type))
        ) {
            links.push({ nodeId, role: item.role });
            used.add(nodeId);
        }
    }
    if (plan.needsPreviousCharacter) {
        for (const nodeId of historicalCharacterNodeIds) {
            if (
                state.nodes.some((node) => node.id === nodeId && CHARACTER_REFERENCE_NODE_TYPES.has(node.type))
            ) {
                links.push({ nodeId, role: 'character' });
            }
        }
    }
    const seen = new Set<string>();
    return links.filter((item) => {
        if (seen.has(item.nodeId)) return false;
        seen.add(item.nodeId);
        return true;
    });
}

/** 多参考任务统一以 LLM 实际建立的素材线为准，不再根据关键词猜职责。 */
function collectReferencePlanItemsForTarget(
    state: SafeCanvasAgentState,
    targetNodeId: string,
    nodeIdContext: AgentNodeIdContext | undefined,
    plan: ChatAgentReferencePlan | undefined,
): ChatAgentReferencePlan['current'] {
    if (!plan) return [];
    if (plan.singleOutputByDefault && plan.current.length <= 1) return plan.current;
    const incoming = new Set(incomingReferenceNodeIds(state, targetNodeId));
    if (incoming.size === 0) return [];
    const used = new Set<string>();
    const allowNamedFallback = allowsLegacyNamedReferenceFallback(plan);
    return plan.current.filter((item) => {
        const nodeId =
            nodeIdContext?.inputImageNodeIdByIndex[item.imageIndex] ||
            nodeIdContext?.createdInputImageNodeIds[item.imageIndex - 1] ||
            item.nodeId ||
            (allowNamedFallback
                ? findCanvasReferenceNodeIdForImageIndex(state, item.imageIndex, used)
                : undefined);
        if (!nodeId || !incoming.has(nodeId)) return false;
        used.add(nodeId);
        return true;
    });
}

/**
 * 为收尾连接对账构建「目标节点 → 应连参考（含职责）」映射。
 * 与 ensureGenNodeReference 的 wantedLinks 语义一致：
 * - 拆分输出（UI/角色分开）时按目标节点语义只取它该连的那几类参考；
 * - 单输出时取全部计划参考。
 */
function buildReconcilePlannedLinksByTarget(
    state: SafeCanvasAgentState,
    nodeIdContext: AgentNodeIdContext | undefined,
    plan: ChatAgentReferencePlan | undefined,
    historicalCharacterNodeIds: string[],
    targetNodeIds: string[],
): Map<string, Array<{ from: string; role?: string }>> {
    const planned = collectPlannedReferenceLinks(
        state,
        nodeIdContext,
        plan,
        historicalCharacterNodeIds,
    );
    const byTarget = new Map<string, Array<{ from: string; role?: string }>>();
    const splitOutputs = Boolean(plan && !plan.singleOutputByDefault);
    for (const targetId of targetNodeIds || []) {
        const bindings = state.nodes.find((node) => node.id === targetId)?.generationReferences;
        if (Array.isArray(bindings)) {
            const real = bindings.filter((ref) => state.nodes.some((node) => node.id === ref.nodeId));
            if (real.length) {
                byTarget.set(targetId, real.map((ref) => ({ from: ref.nodeId, role: ref.role })));
            }
            continue;
        }
        if (splitOutputs) {
            const target = state.nodes.find((node) => node.id === targetId);
            const prompt = String(
                nodeIdContext?.promptByNodeId[targetId] || target?.promptPreview || '',
            );
            const ownRoles = splitOwnRolesForTarget(classifySplitTargetGroup(prompt));
            // 能判断目标职责时，以计划为准补齐缺失连接；判断不出时只保留模型已经明确连出的边。
            const incoming = new Set(incomingReferenceNodeIds(state, targetId));
            const wanted = ownRoles
                ? planned.filter((item) => ownRoles.includes(item.role))
                : planned.filter((item) => incoming.has(item.nodeId));
            if (wanted.length) byTarget.set(targetId, wanted.map((item) => ({ from: item.nodeId, role: item.role })));
        } else if (planned.length) {
            byTarget.set(targetId, planned.map((item) => ({ from: item.nodeId, role: item.role })));
        }
    }
    return byTarget;
}

function isReferencePlanReady(
    state: SafeCanvasAgentState,
    nodeIdContext: AgentNodeIdContext | undefined,
    plan: ChatAgentReferencePlan | undefined,
    historicalCharacterNodeIds: string[] = [],
): boolean {
    if (!plan) return true;
    const required = plan.current.length + (plan.needsPreviousCharacter ? 1 : 0);
    if (required === 0) return true;
    return (
        collectPlannedReferenceLinks(state, nodeIdContext, plan, historicalCharacterNodeIds).length >= required
    );
}

export function isTargetReferencePlanReady(
    state: SafeCanvasAgentState,
    targetNodeId: string,
    nodeIdContext: AgentNodeIdContext | undefined,
    plan: ChatAgentReferencePlan | undefined,
    historicalCharacterNodeIds: string[] = [],
): boolean {
    if (!isReferencePlanReady(state, nodeIdContext, plan, historicalCharacterNodeIds)) return false;
    const requiredIds = collectPlannedReferenceLinks(
        state,
        nodeIdContext,
        plan,
        historicalCharacterNodeIds,
    ).map((item) => item.nodeId);
    const incoming = new Set(incomingReferenceNodeIds(state, targetNodeId));
    const requiredLinks = collectPlannedReferenceLinks(
        state,
        nodeIdContext,
        plan,
        historicalCharacterNodeIds,
    );
    const target = state.nodes.find((node) => node.id === targetNodeId);
    if (plan && !plan.singleOutputByDefault && requiredIds.length > 0) {
        const prompt = String(
            nodeIdContext?.promptByNodeId[targetNodeId] || target?.promptPreview || '',
        );
        // 拆分输出：每个成品只要求它自己那组参考（UI 成品=style；角色成品=character+supplementary），
        // 不再要求全部附件——否则角色节点会被逼着连 UI 参考，或一直卡 reference_plan_incomplete 不发送。
        const ownRoles = splitOwnRolesForTarget(classifySplitTargetGroup(prompt));
        if (ownRoles) {
            const requiredForTarget = requiredLinks
                .filter((link) => ownRoles.includes(link.role))
                .map((link) => link.nodeId);
            if (requiredForTarget.length > 0) {
                const connectedRequiredCount = requiredForTarget.filter((id) => incoming.has(id)).length;
                const localIndexes = [...prompt.matchAll(/@(?:图片)?(\d+)/g)]
                    .map((match) => Number(match[1]))
                    .filter((value) => Number.isFinite(value) && value > 0);
                const explicitlyUsedCount = localIndexes.length > 0 ? Math.max(...localIndexes) : 1;
                return connectedRequiredCount >= Math.min(explicitlyUsedCount, requiredForTarget.length);
            }
            // 分类成功但该组没有可用的参考要求（例如 UI 组没有 style 参考），不阻塞
            return true;
        }
    }
    if (plan?.singleOutputByDefault && requiredIds.length >= 3) {
        const wanted = pickAutoConnectReferenceLinks({
            targetNodeId,
            targetNodeName: target?.nodeName,
            targetPrompt: String(
                nodeIdContext?.promptByNodeId?.[targetNodeId] || target?.promptPreview || '',
            ),
            createdGenNodeIds: nodeIdContext?.createdGenNodeIds,
            connectable: requiredLinks.map((link) => ({ nodeId: link.nodeId, role: link.role })),
        });
        if (wanted.length > 0) {
            return wanted.every((link) => incoming.has(link.nodeId));
        }
    }
    return requiredIds.every((id) => incoming.has(id));
}

function incomingReferenceNodeIds(state: SafeCanvasAgentState, targetNodeId: string): string[] {
    return state.connections
        .filter((c) => c.to === targetNodeId)
        .map((c) => c.from)
        .filter((from) => {
            const node = state.nodes.find((n) => n.id === from);
            return node != null && CHARACTER_REFERENCE_NODE_TYPES.has(node.type);
        });
}

/**
 * 单成品：把计划里的参考都连上。拆分成品：只保留 LLM 已经连出的边，避免把所有附件硬接到每个节点。
 */
export function resolveWantedGenerationReferenceLinks(params: {
    plannedLinks: PlannedReferenceLink[];
    existingLinks: PlannedReferenceLink[];
    splitOutputs: boolean;
}): PlannedReferenceLink[] {
    if (params.splitOutputs) {
        return params.existingLinks;
    }
    if (params.plannedLinks.length > 0) {
        return params.plannedLinks;
    }
    return params.existingLinks.length > 0 ? params.existingLinks : params.plannedLinks.slice(0, 1);
}

function findExistingInputImageNodeIdForAsset(
    state: SafeCanvasAgentState,
    asset: ChatAgentImageAssetHint,
): string | undefined {
    const assetId = String(asset.assetId || '').trim();
    if (!assetId) return undefined;
    for (const node of state.nodes) {
        if (node.type !== 'input-image' && node.type !== 'preview') continue;
        if (node.referenceAssetId && node.referenceAssetId === assetId) return node.id;
    }
    return undefined;
}

/** 本轮用户附件全部落到画布，避免只建成图1、图2/3/4 被回落到同一张。 */
async function ensureChatReferenceImagesOnCanvas(params: {
    bridge: CanvasChatAgentBridge;
    genPrefs: ChatAgentGenPrefs;
    chatAssets: ChatAgentImageAssetHint[];
    nodeIdContext: AgentNodeIdContext;
    referencePlan?: ChatAgentReferencePlan;
}): Promise<void> {
    const images = params.chatAssets.filter((asset) => asset.kind !== 'video');
    if (images.length === 0) return;

    for (let index = 0; index < images.length; index += 1) {
        const imageIndex = index + 1;
        const asset = images[index];
        const state = params.bridge.getState();
        const mappedId = params.nodeIdContext.inputImageNodeIdByIndex[imageIndex];
        const planned = params.referencePlan?.current.find((item) => item.imageIndex === imageIndex);
        if (mappedId && state.nodes.some((node) => node.id === mappedId)) {
            if (planned && !planned.nodeId) planned.nodeId = mappedId;
            continue;
        }

        const existingId = findExistingInputImageNodeIdForAsset(state, asset);
        if (existingId) {
            params.nodeIdContext.inputImageNodeIdByIndex[imageIndex] = existingId;
            if (!params.nodeIdContext.createdInputImageNodeIds.includes(existingId)) {
                params.nodeIdContext.createdInputImageNodeIds.push(existingId);
            }
            params.nodeIdContext.lastInputNodeId = existingId;
            if (planned) planned.nodeId = existingId;
            continue;
        }

        const result = await params.bridge.executeAction({
            action: 'create_node',
            payload: applyChatAgentGenPrefsToPayload(
                'create_node',
                {
                    type: 'input-image',
                    imageIndex,
                    assetId: asset.assetId,
                    nodeName: defaultInputImageNodeName(
                        imageIndex,
                        planned?.role || 'primary',
                        planned?.semanticLabel,
                    ),
                },
                params.genPrefs,
            ),
            requestId: `auto-chat-ref-${imageIndex}`,
        });
        if (!result.ok || !result.nodeId) continue;
        updateAgentNodeIdContext(
            params.nodeIdContext,
            'execute_canvas_action',
            { action: 'create_node', payload: { type: 'input-image', imageIndex, assetId: asset.assetId } },
            { ok: true, nodeId: result.nodeId },
            () => ({ type: 'input-image', imageIndex, assetId: asset.assetId }),
        );
        if (planned) planned.nodeId = result.nodeId;
    }
}

async function ensureGenNodeReference(
    bridge: CanvasChatAgentBridge,
    nodeId: string,
    genPrefs: ChatAgentGenPrefs,
    requestId?: string,
    options?: {
        connectAllThisTurnRefs?: boolean;
        nodeIdContext?: AgentNodeIdContext;
        referencePlan?: ChatAgentReferencePlan;
        historicalCharacterNodeIds?: string[];
    },
): Promise<string | null> {
    const state = bridge.getState();
    const targetNode = state.nodes.find((n) => n.id === nodeId);
    if (targetNode?.generationReferences) return targetNode.generationReferences[0]?.nodeId || null;
    const refCap = (targetNode ? getCanvasAgentConnectionRule(targetNode.type)?.maxReferenceIncoming : undefined) ?? 50;
    const existing = incomingReferenceNodeIds(state, nodeId);
    const indexedLinks = collectThisTurnIndexedLinks(options?.nodeIdContext, options?.referencePlan);
    const plannedLinks = indexedLinks.length > 0
        ? indexedLinks
        : collectPlannedReferenceLinks(
            state,
            options?.nodeIdContext,
            options?.referencePlan,
            options?.historicalCharacterNodeIds,
        );
    const existingLinks = state.connections
        .filter((connection) => connection.to === nodeId && existing.includes(connection.from))
        .map((connection) => ({
            nodeId: connection.from,
            role: (connection.referenceRole || 'primary') as ChatAgentReferenceRole,
        }));
    const splitOutputs = Boolean(options?.referencePlan && !options.referencePlan.singleOutputByDefault);
    let wantedLinks = resolveWantedGenerationReferenceLinks({
        plannedLinks,
        existingLinks,
        splitOutputs,
    });
    if (splitOutputs) {
        // 拆分输出：只自动补齐「本成品该用的那组参考」，绝不把其他成品的参考加到本节点。
        // 该组内已在画布连上的、或 prompt 里出现对应 @N 的才补；防止把角色参考硬接到 UI 成品。
        const ownRoles = splitOwnRolesForTarget(
            classifySplitTargetGroup(
                String(
                    options?.nodeIdContext?.promptByNodeId[nodeId] ||
                        targetNode?.promptPreview ||
                        '',
                ),
            ),
        );
        if (ownRoles) {
            const promptForNode = String(
                options?.nodeIdContext?.promptByNodeId[nodeId] || targetNode?.promptPreview || '',
            );
            const mentionedIndexes = new Set(
                [...promptForNode.matchAll(/@(?:图片)?(\d+)/g)]
                    .map((match) => Number(match[1]))
                    .filter((value) => Number.isFinite(value) && value > 0),
            );
            const connectedIds = new Set(existingLinks.map((link) => link.nodeId));
            wantedLinks = plannedLinks.filter((link) => {
                if (!ownRoles.includes(link.role)) return false;
                if (connectedIds.has(link.nodeId)) return true;
                if (mentionedIndexes.size === 0) return true;
                const imageIndex = resolveReferenceImageIndexOfNodeId(
                    state,
                    options?.nodeIdContext,
                    link.nodeId,
                );
                return imageIndex !== null && mentionedIndexes.has(imageIndex);
            });
        }
    } else {
        wantedLinks = pickAutoConnectReferenceLinks({
            targetNodeId: nodeId,
            targetNodeName: targetNode?.nodeName,
            targetPrompt: String(
                options?.nodeIdContext?.promptByNodeId?.[nodeId] || targetNode?.promptPreview || '',
            ),
            createdGenNodeIds: options?.nodeIdContext?.createdGenNodeIds,
            connectable: collectConnectableReferenceLinks({
                plannedLinks,
                fallbackLinks: existingLinks,
            }),
        });
    }
    // 画布规则：gen-image 最多 maxReferenceIncoming（默认 50）条入线，超出会「未能触发生成」，这里按优先级截断。
    wantedLinks = wantedLinks.slice(0, refCap);
    if (wantedLinks.length === 0) return existing[0] || null;

    for (let linkIndex = 0; linkIndex < wantedLinks.length; linkIndex += 1) {
        const link = wantedLinks[linkIndex];
        if (link.nodeId === nodeId) continue;
        const currentState = bridge.getState();
        const current = currentState.connections.find((c) => c.from === link.nodeId && c.to === nodeId);
        const replaceInboundRef = linkIndex === 0 && existing.some(
            (id) => !wantedLinks.some((wanted) => wanted.nodeId === id),
        );
        if (!replaceInboundRef && current?.referenceRole === link.role) continue;
        // 单独连接才能为 UI(style) 与角色(character) 写入不同职责；已有边也会更新 role。
        // 共同参考的 role 都是 primary，不能只用 role 作幂等 key：
        // 否则第 2/3 条连线会命中第 1 条的请求缓存，看起来就是「少一张没连上」。
        await bridge.executeAction({
            action: 'connect_nodes',
            payload: applyChatAgentGenPrefsToPayload(
                'connect_nodes',
                { from: link.nodeId, to: nodeId, referenceRole: link.role, skipAutoRun: true, replaceInboundRef },
                genPrefs,
            ),
            requestId: requestId
                ? `${requestId}:${linkIndex}:${link.role}:${link.nodeId}`
                : undefined,
        });
    }
    return wantedLinks[0]?.nodeId || existing[0] || null;
}

function nodeNeedsReferenceFix(state: SafeCanvasAgentState, nodeId: string): boolean {
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node) return false;
    const err = String(node.errorMsg || '').toLowerCase();
    return err.includes('参考') || err.includes('reference') || err.includes('ref');
}

function hasIncomingImageConnection(state: SafeCanvasAgentState, targetNodeId: string): boolean {
    return state.connections.some((c) => {
        if (c.to !== targetNodeId) return false;
        const from = state.nodes.find((n) => n.id === c.from);
        return from != null && REFERENCE_NODE_TYPES.has(from.type);
    });
}

/** qiaodomayi gen_image：参考已连且节点上已有提示词才允许发送；纯文生图可无参考。 */
function generationNodeCanAutoSubmit(
    state: SafeCanvasAgentState,
    nodeId: string,
    rememberedPrompt = '',
    allowUnreferenced = false,
): boolean {
    const node = state.nodes.find((item) => item.id === nodeId);
    if (!node || (node.type !== 'gen-image' && node.type !== 'gen-video')) return false;
    if (node.hasOutput) return false;
    const hasDirectRefs = (node.generationReferences || []).some((item) =>
        String(item.nodeId || item.refId || '').trim(),
    );
    if (!hasIncomingImageConnection(state, nodeId) && !hasDirectRefs && !allowUnreferenced) return false;
    return String(node.promptPreview || rememberedPrompt || '').trim().length >= 8;
}

/** create_image_series 的桥接校验要求顶层 referenceNodeId；用计划锚点或当前最佳参考补齐模型遗漏。 */
function ensureCreativeSeriesReference(
    payload: Record<string, unknown>,
    state: SafeCanvasAgentState,
    project?: ChatAgentCreativeProject | null,
): Record<string, unknown> {
    if (!project || String(payload.referenceNodeId || payload.referenceId || payload.from || '').trim()) return payload;
    const validNodeIds = new Set(state.nodes.map((node) => node.id));
    const planned = project.styleBible.referenceNodeIds.find((id) => validNodeIds.has(id));
    const referenceNodeId = planned || findBestReferenceNodeId(state);
    if (!referenceNodeId) return payload;
    const rawItems = Array.isArray(payload.prompts)
        ? payload.prompts
        : Array.isArray(payload.items)
          ? payload.items
          : Array.isArray(payload.variants)
            ? payload.variants
            : Array.isArray(payload.regions)
              ? payload.regions
              : [];
    return {
        ...payload,
        referenceNodeId,
        ...(rawItems.length > 0
            ? {
                  prompts: rawItems.map((item) => {
                      const row: Record<string, unknown> = item && typeof item === 'object' && !Array.isArray(item)
                          ? { ...(item as Record<string, unknown>) }
                          : { prompt: String(item || '') };
                      if (!String(row.referenceNodeId || row.characterRefId || row.refId || '').trim()) {
                          row.referenceNodeId = referenceNodeId;
                      }
                      return row;
                  }),
              }
            : {}),
    };
}

function referencePlanNeedsImages(plan?: ChatAgentReferencePlan): boolean {
    return Boolean(plan?.current.length || plan?.needsPreviousCharacter);
}

/** 拦截执行说明，避免把“先建节点再提交”的承诺发给图像模型。 */
export function isAgentExecutionPlanPrompt(prompt: string): boolean {
    const text = String(prompt || '').replace(/\s+/g, ' ').trim();
    return /(?:先|再|随后|然后|将|会|计划|准备|已经|已).{0,28}(?:创建|新建|建立|接入|连接|连上|写入|提交|调用).{0,18}(?:节点|参考图?|提示词|生成任务|生成|工具)/u.test(text)
        || /(?:create_node|connect_nodes|connect_multi_refs|run_generation|batch_actions)\b/i.test(text);
}

export function isUsableAnalyzedGenerationPrompt(
    prompt: string,
    userText?: string,
    plan?: ChatAgentReferencePlan,
    pixelFacts?: string,
    opts?: { skillBound?: boolean },
): boolean {
    const value = finalizeChatAgentGenerationPrompt(prompt, plan);
    if (value.length < 8 || isAgentExecutionPlanPrompt(value)) return false;
    if (opts?.skillBound && isPixelLookaheadReport(value)) return false;
    if (referencePlanNeedsImages(plan) && isChatAgentPassThroughUserPrompt(value, userText || '')) {
        return false;
    }
    if (referencePlanNeedsImages(plan) && isReferencePromptTemplateBoilerplate(value)) {
        return false;
    }
    if (referencePlanNeedsImages(plan) && isReferencePromptAnalysisDump(value)) {
        return false;
    }
    if (opts?.skillBound) return true;
    // 节点上已有完整画面描述时放行：不要因为措辞没逐字复述像素事实而卡住自动发送。
    if (referencePlanNeedsImages(plan) && pixelFacts && !generationPromptReusesPixelFacts(value, pixelFacts)) {
        return value.length >= 48;
    }
    return true;
}

function defaultInputImageNodeName(
    imageIndex: number,
    _role: ChatAgentReferenceRole,
    semanticLabel?: string,
): string {
    // 职责仍不写入节点名；短名称来自独立视觉预读的真实像素。
    const label = stripAgentProductLeak(String(semanticLabel || '')).replace(/[^\u4e00-\u9fffA-Za-z0-9·_-]/g, '').slice(0, 12);
    return label ? `参考图${imageIndex}-${label}` : `参考图${imageIndex}`;
}

/** 模型创建附件节点时也统一采用视觉语义名；只替换空名称/通用编号名，不覆盖模型给出的具体命名。 */
function applySemanticInputImageNodeNames(
    action: string,
    payload: Record<string, unknown>,
    plan?: ChatAgentReferencePlan,
): Record<string, unknown> {
    if (!plan?.current.length) return payload;
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        return {
            ...payload,
            actions: payload.actions.map((row) => {
                if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
                const item = row as Record<string, unknown>;
                const rowAction = String(item.action || '').trim();
                const rowPayload = resolveCanvasAgentActionPayload(item);
                const nextPayload = applySemanticInputImageNodeNames(rowAction, rowPayload, plan);
                return nextPayload === rowPayload ? row : { ...item, payload: nextPayload };
            }),
        };
    }
    if (action !== 'create_node' || String(payload.type || '') !== 'input-image') return payload;
    const imageIndex = Number(payload.imageIndex);
    const reference = plan.current.find((item) => item.imageIndex === imageIndex);
    if (!reference?.semanticLabel) return payload;
    const currentName = String(payload.nodeName || payload.name || '').trim();
    const genericName = /^(?:(?:参考图|附件图|图)\s*[一二三四五六七八九十\d]+(?:[·.\-]本轮)?|input[-_ ]?image\s*\d*)$/i;
    if (currentName && !genericName.test(currentName)) return payload;
    return {
        ...payload,
        nodeName: defaultInputImageNodeName(imageIndex, reference.role, reference.semanticLabel),
    };
}

/** 把助手正文里「1. 海报…」分段成可写入节点的提示词。 */
export function splitAssistantDesignPrompts(text: string): string[] {
    const cleaned = String(text || '')
        .replace(/画布节点：\{\{[^}]+\}\}/g, '')
        .replace(/已在画布提交生成[\s\S]*$/u, '')
        .trim();
    if (!cleaned) return [];
    const numbered = cleaned.split(/(?=^\d+[\.、．]\s*)/m)
        .map((part) => part.replace(/^\d+[\.、．]\s*/, '').trim())
        .filter((part) => part.length >= 24 && !isAgentExecutionPlanPrompt(part));
    if (numbered.length >= 2) return numbered;
    return cleaned.length >= 24 && !isAgentExecutionPlanPrompt(cleaned) ? [cleaned] : [];
}

/** 从本轮记忆 / 助手设计说明 / 用户需求拼出可写入 gen 的 prompt（模型常只写在正文里） */
export function harvestAgentFallbackPrompt(params: {
    nodeId?: string;
    nodeIdContext?: AgentNodeIdContext;
    userText?: string;
    assistantText?: string;
    /** 有参考图时禁止把用户原话当绘画提示词；缺分析稿就空着，逼模型先看图再写。 */
    allowUserTextFallback?: boolean;
    referencePlan?: ChatAgentReferencePlan;
}): string {
    const user = String(params.userText || '').trim();
    const rejectPassThrough = params.allowUserTextFallback === false || referencePlanNeedsImages(params.referencePlan);
    const accept = (value: string, maxLen = 2400): string => {
        const next = finalizeChatAgentGenerationPrompt(value, params.referencePlan).slice(0, maxLen);
        if (next.length < 8 || isAgentExecutionPlanPrompt(next)) return '';
        if (rejectPassThrough && isChatAgentPassThroughUserPrompt(next, user)) return '';
        if (rejectPassThrough && isReferencePromptTemplateBoilerplate(next)) return '';
        return next;
    };

    const byNode = String(
        (params.nodeId && params.nodeIdContext?.promptByNodeId[params.nodeId]) || '',
    ).trim();
    const fromNode = accept(byNode);
    if (fromNode) return fromNode;
    if (params.nodeId && params.assistantText) {
        const created = params.nodeIdContext?.createdGenNodeIds || [];
        const index = created.indexOf(params.nodeId);
        const sections = splitAssistantDesignPrompts(params.assistantText);
        const fromSection = accept(index >= 0 ? sections[index] || '' : '');
        if (fromSection) return fromSection;
        const named = sections.find((section) => {
            const title = section.split('\n')[0] || '';
            return title.length >= 4 && title.includes(params.nodeId || '');
        });
        const fromNamed = accept(named || '');
        if (fromNamed) return fromNamed;
    }

    // 指定成品时只读它自己的提示词，不能用同批另一张的长提示词覆盖。
    const remembered = (params.nodeId ? [] : params.nodeIdContext?.promptNodeIdsThisTurn || [])
        .map((id) => String(params.nodeIdContext?.promptByNodeId[id] || '').trim())
        .filter((v) => v.length >= 8)
        .sort((a, b) => b.length - a.length)[0];
    const fromRemembered = accept(remembered || '');
    if (fromRemembered) return fromRemembered;

    const assistant = String(params.assistantText || '')
        .replace(/未能触发[\s\S]*$/u, '')
        .replace(/已自动触发[\s\S]*$/u, '')
        .replace(/```[\s\S]*?```/g, '')
        .trim();
    if (!params.nodeId && assistant.length >= 24) {
        const lines = assistant
            .split(/\n+/)
            .map((l) => l.trim())
            .filter((l) => l && !/^(>_|>|已读取|已执行|验证|修复)/.test(l));
        const fromAssistant = accept(lines.join('\n').trim());
        if (fromAssistant) return fromAssistant;
    }

    if (params.nodeId || params.allowUserTextFallback === false) return '';
    return user.length >= 4 ? accept(user, 1200) : '';
}

/** 找出「有 prompt +（参考连线或纯文生图）+ 空闲」却还没点发送的 gen 节点 */
function findReadyUnsubmittedGenNodeIds(
    state: SafeCanvasAgentState,
    alreadySubmitted: Set<string>,
    nodeIdContext?: AgentNodeIdContext,
    restrictToNodeIds?: Set<string>,
    allowUnreferenced = false,
): string[] {
    return state.nodes
        .filter((node) => {
            if (node.type !== 'gen-image' && node.type !== 'gen-video') return false;
            if (restrictToNodeIds && !restrictToNodeIds.has(node.id)) return false;
            if (alreadySubmitted.has(node.id)) return false;
            if (node.hasOutput) return false;
            const preview = String(node.promptPreview || '').trim();
            const remembered = String(nodeIdContext?.promptByNodeId[node.id] || '').trim();
            if (node.isGenerating && preview.length >= 8) return false;
            if (!preview && !remembered) return false;
            return hasIncomingImageConnection(state, node.id) || allowUnreferenced;
        })
        .map((node) => node.id);
}

/**
 * batch_actions 有时不会把其中创建的每个 gen 节点 id 完整回传给 Agent。
 * 只要节点连接了本轮新附件，它就是本轮任务节点；用真实连线把它找回来，避免“节点已建好但没点发送”。
 */
export function collectCurrentTaskGenNodeIds(
    state: SafeCanvasAgentState,
    nodeIdContext?: AgentNodeIdContext,
    referencePlan?: ChatAgentReferencePlan,
    historicalCharacterNodeIds: string[] = [],
): Set<string> {
    const ids = new Set(nodeIdContext?.createdGenNodeIds || []);
    const currentReferenceIds = new Set(
        collectPlannedReferenceLinks(
            state,
            nodeIdContext,
            referencePlan,
            historicalCharacterNodeIds,
        ).map((item) => item.nodeId),
    );
    if (currentReferenceIds.size === 0) return ids;
    for (const connection of state.connections) {
        if (!currentReferenceIds.has(connection.from)) continue;
        const target = state.nodes.find((node) => node.id === connection.to);
        if (target && (target.type === 'gen-image' || target.type === 'gen-video')) {
            ids.add(target.id);
        }
    }
    return ids;
}

/**
 * 收尾兜底：画布已就绪但 Agent 漏了 run_generation（等价没点发送）时自动提交。
 */
async function tryAutoSubmitReadyGenerations(params: {
    bridge: CanvasChatAgentBridge;
    genPrefs: ChatAgentGenPrefs;
    toolSteps: ChatAgentToolStep[];
    runContext: AgentRunContext;
    callbacks: CanvasChatAgentCallbacks;
    signal?: AbortSignal;
    nodeIdContext?: AgentNodeIdContext;
    userText?: string;
    assistantText?: string;
    /** 自动提交成功后回调（用于创作计划任务状态补标） */
    onTaskSubmitted?: (nodeId: string) => void;
    connectAllThisTurnRefs?: boolean;
    referencePlan?: ChatAgentReferencePlan;
    chatAssets?: ChatAgentImageAssetHint[];
    historicalCharacterNodeIds?: string[];
    allowSemanticAutoSubmit?: boolean;
    analysisComplete?: boolean;
    creativeDefinitionReady?: boolean;
    pixelFacts?: string;
}): Promise<{ submitted: number; nodeIds: string[] }> {
    throwIfAborted(params.signal);
    if (params.allowSemanticAutoSubmit === false) return { submitted: 0, nodeIds: [] };
    if (params.creativeDefinitionReady === false) return { submitted: 0, nodeIds: [] };
    if (params.runContext.loopMode !== 'execute') {
        return { submitted: 0, nodeIds: [] };
    }
    // 设计方向门禁未解除：禁止自动点发送（避免未征询就出图）
    if (params.bridge.isRedesignDirectionGateActive?.()) {
        return { submitted: 0, nodeIds: [] };
    }
    let state = params.bridge.getState();
    const claimedSubmittedIds = collectReliableSubmittedGenerationNodeIds(
        params.toolSteps,
        state,
    );
    // 工具回执可能把 idle 节点算成已提交；画布仍空闲时继续自动点发送。
    const submittedIds = new Set(
        [...claimedSubmittedIds].filter((id) => {
            const node = state.nodes.find((item) => item.id === id);
            return Boolean(node?.isGenerating || node?.hasOutput || node?.errorMsg);
        }),
    );
    const createdIds = params.nodeIdContext?.createdGenNodeIds ?? [];
    for (const nodeId of createdIds) {
        const node = state.nodes.find((item) => item.id === nodeId);
        if (!node || (node.type !== 'gen-image' && node.type !== 'gen-video')) continue;
        if (submittedIds.has(nodeId) || node.isGenerating || node.hasOutput) continue;
        if (
            !isReferencePlanReady(
                state,
                params.nodeIdContext,
                params.referencePlan,
                params.historicalCharacterNodeIds,
            )
        ) continue;
        await ensureGenNodeReference(
            params.bridge,
            nodeId,
            params.genPrefs,
            `auto-ref-${nodeId}`,
            {
                connectAllThisTurnRefs: Boolean(params.connectAllThisTurnRefs),
                nodeIdContext: params.nodeIdContext,
                referencePlan: params.referencePlan,
                historicalCharacterNodeIds: params.historicalCharacterNodeIds,
            },
        );
    }
    state = params.bridge.getState();
    if (params.nodeIdContext) {
        const createdGens = (params.nodeIdContext.createdGenNodeIds || []).filter((id) => {
            const node = state.nodes.find((item) => item.id === id);
            return node?.type === 'gen-image' || node?.type === 'gen-video';
        });
        const sections = splitAssistantDesignPrompts(params.assistantText || '');
        for (const [index, id] of createdGens.entries()) {
            const existing = String(params.nodeIdContext.promptByNodeId[id] || '').trim();
            const live = String(state.nodes.find((item) => item.id === id)?.promptPreview || '').trim();
            const section = sections[index] || '';
            const candidate = live.length >= 8 ? live : existing.length >= 8 ? existing : section;
            if (candidate.length < 8 || isAgentExecutionPlanPrompt(candidate)) {
                if (existing.length >= 8) rememberAgentNodePrompt(params.nodeIdContext, id, existing);
                continue;
            }
            rememberAgentNodePrompt(params.nodeIdContext, id, candidate);
            if (live.length >= 8) continue;
            await params.bridge.executeAction({
                action: 'update_node',
                payload: applyChatAgentGenPrefsToPayload(
                    'update_node',
                    { nodeId: id, prompt: candidate },
                    params.genPrefs,
                ),
                requestId: `auto-prompt-${id}`,
            });
        }
        state = params.bridge.getState();
    }
    const strictCurrentGenIds = params.referencePlan?.current.length
        ? collectCurrentTaskGenNodeIds(
              state,
              params.nodeIdContext,
              params.referencePlan,
              params.historicalCharacterNodeIds,
          )
        : undefined;
    const allowUnreferenced = !referencePlanNeedsImages(params.referencePlan);
    let readyIds = findReadyUnsubmittedGenNodeIds(
        state,
        submittedIds,
        params.nodeIdContext,
        strictCurrentGenIds,
        allowUnreferenced,
    );
    readyIds = readyIds.filter((nodeId) => generationNodeCanAutoSubmit(
        state,
        nodeId,
        String(params.nodeIdContext?.promptByNodeId[nodeId] || '').trim(),
        allowUnreferenced,
    ));

    readyIds = readyIds.filter((nodeId) => {
        const node = state.nodes.find((item) => item.id === nodeId);
        const live = String(node?.promptPreview || '').trim();
        const remembered = String(params.nodeIdContext?.promptByNodeId[nodeId] || '').trim();
        return isUsableAnalyzedGenerationPrompt(
            remembered || live,
            params.userText,
            params.referencePlan,
            params.pixelFacts,
            { skillBound: Boolean(params.runContext.activeSkillId) },
        );
    });

    if (readyIds.length === 0) return { submitted: 0, nodeIds: [] };

    const submittedNodeIds: string[] = [];
    params.callbacks.onStatus('executing', `自动触发生成 ×${readyIds.length}`);

    for (const nodeId of readyIds) {
        throwIfAborted(params.signal);
        const livePreview = String(
            params.bridge.getState().nodes.find((n) => n.id === nodeId)?.promptPreview || '',
        ).trim();
        const rememberedFull = String(params.nodeIdContext?.promptByNodeId[nodeId] || '').trim();
        const promptToWrite =
            (rememberedFull.length >= 8 ? rememberedFull : '') ||
            (livePreview.length >= 8 ? livePreview : '');
        if (!isUsableAnalyzedGenerationPrompt(
            promptToWrite,
            params.userText,
            params.referencePlan,
            params.pixelFacts,
            { skillBound: Boolean(params.runContext.activeSkillId) },
        )) {
            continue;
        }
        await ensureGenNodeReference(
            params.bridge,
            nodeId,
            params.genPrefs,
            `auto-run-${nodeId}:auto-ref`,
            {
                connectAllThisTurnRefs: Boolean(params.connectAllThisTurnRefs),
                nodeIdContext: params.nodeIdContext,
                referencePlan: params.referencePlan,
                historicalCharacterNodeIds: params.historicalCharacterNodeIds,
            },
        );
        if (!generationNodeCanAutoSubmit(
            params.bridge.getState(),
            nodeId,
            String(params.nodeIdContext?.promptByNodeId[nodeId] || '').trim(),
            allowUnreferenced,
        )) {
            continue;
        }

        const stepId = `auto-run-${nodeId}-${Date.now()}`;
        const command = `Run generation on ${nodeId}`;
        params.callbacks.onMindTrace?.({
            id: stepId,
            kind: 'execute',
            label: `自动触发生成 ${nodeId}`,
            command,
            status: 'running',
        });
        params.callbacks.onToolStepStart?.({
            id: stepId,
            tool: 'execute_canvas_action',
            action: 'run_generation',
            summary: `自动触发生成 ${nodeId}`,
            command,
        });

        // 有可用 prompt 就先同步写入，避免 update→run 竞态读空
        if (promptToWrite) {
            await params.bridge.executeAction({
                action: 'update_node',
                payload: applyChatAgentGenPrefsToPayload(
                    'update_node',
                    { nodeId, prompt: promptToWrite },
                    params.genPrefs,
                ),
                requestId: `${stepId}:prompt`,
            });
            if (params.nodeIdContext) {
                rememberAgentNodePrompt(params.nodeIdContext, nodeId, promptToWrite);
            }
        }

        const prefsPatch = buildChatAgentNodePrefsPatch(nodeId, params.genPrefs);
        if (prefsPatch) {
            await params.bridge.executeAction({
                action: 'update_node',
                payload: applyChatAgentGenPrefsToPayload('update_node', prefsPatch, params.genPrefs),
                requestId: `${stepId}:prefs`,
            });
        }

        let result = await params.bridge.executeAction({
            action: 'run_generation',
            payload: applyChatAgentGenPrefsToPayload(
                'run_generation',
                {
                    nodeId,
                    ...(promptToWrite ? { prompt: promptToWrite } : {}),
                },
                params.genPrefs,
            ),
            requestId: stepId,
        });

        if (!result.ok && /缺少\s*prompt|missing\s*prompt/i.test(String(result.error || ''))) {
            const retryPrompt = promptToWrite || harvestAgentFallbackPrompt({
                nodeId,
                nodeIdContext: params.nodeIdContext,
                userText: params.userText,
                assistantText: params.assistantText,
                allowUserTextFallback: false,
                referencePlan: params.referencePlan,
            });
            if (retryPrompt) {
                await params.bridge.executeAction({
                    action: 'update_node',
                    payload: applyChatAgentGenPrefsToPayload(
                        'update_node',
                        { nodeId, prompt: retryPrompt },
                        params.genPrefs,
                    ),
                    requestId: `${stepId}:prompt-retry`,
                });
                result = await params.bridge.executeAction({
                    action: 'run_generation',
                    payload: applyChatAgentGenPrefsToPayload(
                        'run_generation',
                        { nodeId, prompt: retryPrompt },
                        params.genPrefs,
                    ),
                    requestId: `${stepId}:retry`,
                });
            }
        }

        const step: ChatAgentToolStep = {
            id: stepId,
            tool: 'execute_canvas_action',
            action: 'run_generation',
            summary: result.ok ? `已自动触发生成 ${nodeId}` : `自动触发生成失败：${result.error || '未知错误'}`,
            ok: result.ok,
            status: result.ok ? 'done' : 'error',
            command,
            meta: result.hint,
            targetNodeId: result.nodeId || nodeId,
            submittedNodeIds: result.ok ? [result.nodeId || nodeId] : undefined,
            generation: {
                nodeId: result.nodeId || nodeId,
                title:
                    String(params.bridge.getState().nodes.find((n) => n.id === nodeId)?.nodeName || '').trim() ||
                    '图片生成',
                prompt: stripAgentReferenceMetadata(promptToWrite || livePreview),
                status: result.ok ? 'submitted' : 'error',
                model: params.genPrefs.modelId,
                ratio: params.genPrefs.ratio,
                resolution: params.genPrefs.resolution,
                referenceIndexes: collectReferencePlanItemsForTarget(
                    params.bridge.getState(),
                    nodeId,
                    params.nodeIdContext,
                    params.referencePlan,
                ).map((item) => item.imageIndex),
                referenceRoles: collectReferencePlanItemsForTarget(
                    params.bridge.getState(),
                    nodeId,
                    params.nodeIdContext,
                    params.referencePlan,
                ).map((item) => item.role),
            },
        };
        params.toolSteps.push(step);
        recordAgentToolResult(params.runContext, {
            toolCallId: stepId,
            tool: 'execute_canvas_action',
            ok: result.ok,
            action: 'run_generation',
            content: JSON.stringify(result),
            targetNodeId: result.nodeId || nodeId,
            submittedNodeIds: result.ok ? [result.nodeId || nodeId] : undefined,
            summary: step.summary,
        });
        params.callbacks.onMindTrace?.({
            id: stepId,
            kind: 'execute',
            label: step.summary,
            command,
            meta: result.hint,
            ok: result.ok,
            status: result.ok ? 'done' : 'error',
        });
        params.callbacks.onToolStep(step);
        if (result.ok) {
            submittedNodeIds.push(result.nodeId || nodeId);
            // 自动补提交也补标创作计划任务，避免「已完成但聊天里显示待排期」
            params.onTaskSubmitted?.(result.nodeId || nodeId);
        }
    }

    return { submitted: submittedNodeIds.length, nodeIds: submittedNodeIds };
}

async function tryFixReferenceAndRerun(
    bridge: CanvasChatAgentBridge,
    targetNodeId: string,
    genPrefs: ChatAgentGenPrefs,
): Promise<{ fixed: boolean; summary?: string; error?: string }> {
    const state = bridge.getState();
    if (!nodeNeedsReferenceFix(state, targetNodeId)) {
        return { fixed: false };
    }
    if (hasIncomingImageConnection(state, targetNodeId)) {
        return { fixed: false, error: '已有参考连线但仍失败' };
    }
    const refId = findBestReferenceNodeId(state);
    if (!refId) {
        return { fixed: false, error: '画布上找不到可用参考图节点' };
    }
    const connectPayload = applyChatAgentGenPrefsToPayload(
        'connect_nodes',
        { from: refId, to: targetNodeId },
        genPrefs,
    );
    await bridge.executeAction({ action: 'connect_nodes', payload: connectPayload });
    await new Promise((r) => window.setTimeout(r, 120));
    const runPayload = applyChatAgentGenPrefsToPayload(
        'run_generation',
        { nodeId: targetNodeId },
        genPrefs,
    );
    await bridge.executeAction({ action: 'run_generation', payload: runPayload });
    const after = bridge.getState();
    const node = after.nodes.find((n) => n.id === targetNodeId);
    if (node && !nodeNeedsReferenceFix(after, targetNodeId)) {
        return { fixed: true, summary: `已连接参考图 ${refId} 并重新生成` };
    }
    return { fixed: true, summary: `已连接参考图 ${refId} 并重试生成`, error: node?.errorMsg };
}

/** 可重试错误判定：网络/连接/超时类可重试；用户取消与确定性错误不重试 */
function isRetryableAgentCompletionError(error: unknown): boolean {
    if (error instanceof DOMException && error.name === 'TimeoutError') return true;
    if (!(error instanceof Error)) return false;
    const m = error.message.toLowerCase();
    if (/abort/i.test(m)) return false; // 用户主动取消：不重试
    return (
        /failed to fetch|network|connection|econnrefused|econnreset|timeout|timed out|load failed|net::err_|temporarily unavailable|internal server error|bad gateway|service unavailable|rate limit/i.test(
            m,
        )
    );
}

/** 可中断延时（重试退避期间用户取消可立即中止） */
function delayAbortable(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
        }
        let timer = 0;
        const onAbort = () => {
            window.clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
        };
        timer = window.setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

/**
 * 发起一次 Agent Chat 请求并带回退重试：
 * - 响应头超时（默认 180s，可 localStorage 覆盖；可重试，但超时类只重试 1 次避免重复计费）
 * - 流式总超时（默认 300s，由上层控制，见 callAgentCompletion）
 * - 429 / 500 / 502 / 503 / 504 与网络类错误：指数退避重试（最多 3 次）
 * - 用户取消 / 4xx 确定性错误：直接抛出，不重试
 * 返回 { response, controller }，controller 供上层对流式阶段做总超时中止。
 */
async function requestAgentCompletionWithRetry(params: {
    endpoint: string;
    nativeChat?: NativeChatConfig;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
    onRetry?: (attempt: number, reason: string) => void;
}): Promise<{ response: Response; controller: AbortController }> {
    let lastError: Error | null = null;
    let lastWasTimeout = false;
    for (let attempt = 0; attempt < AGENT_COMPLETION_MAX_ATTEMPTS; attempt += 1) {
        const controller = new AbortController();
        const onOuterAbort = () => controller.abort();
        params.signal?.addEventListener('abort', onOuterAbort, { once: true });
        const headerTimer = window.setTimeout(
            () => controller.abort(new DOMException('Agent API 响应超时', 'TimeoutError')),
            AGENT_COMPLETION_HEADER_TIMEOUT_MS,
        );
        try {
            const response = await fetchNativeChatOrCompatible(params.endpoint, {
                method: 'POST',
                headers: params.headers,
                body: params.body,
                signal: controller.signal,
            }, params.nativeChat);
            if (response.ok) return { response, controller };
            const text = await response.text().catch(() => '');
            const status = response.status;
            const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 500);
            console.warn(`[Agent API] ${status} ${params.endpoint}${snippet ? ` · ${snippet}` : ''}`);
            if (AGENT_COMPLETION_RETRYABLE_STATUS.has(status)) {
                lastError = new Error(snippet || `Agent API 错误: ${status}`);
            } else {
                throw new Error(snippet || `Agent API 错误: ${status}`);
            }
        } catch (error) {
            if (error instanceof DOMException && error.name === 'TimeoutError') {
                lastWasTimeout = true;
                lastError = new Error(
                    `Agent API 响应超时（${AGENT_COMPLETION_HEADER_TIMEOUT_MS / 1000} 秒未返回；该请求可能仍在后端计费，请留意消费记录）`,
                );
            } else if (isRetryableAgentCompletionError(error)) {
                lastError = error instanceof Error ? error : new Error(String(error));
            } else {
                throw error; // 用户取消 / 确定性错误：不重试
            }
        } finally {
            window.clearTimeout(headerTimer);
            params.signal?.removeEventListener('abort', onOuterAbort);
        }
        const attemptLimit = lastWasTimeout
            ? AGENT_COMPLETION_TIMEOUT_MAX_ATTEMPTS - 1
            : AGENT_COMPLETION_MAX_ATTEMPTS - 1;
        if (attempt < attemptLimit) {
            const reason = lastError?.message || 'unknown';
            params.onRetry?.(attempt + 1, reason);
            await delayAbortable(AGENT_COMPLETION_BACKOFF_MS * 2 ** attempt, params.signal);
        }
    }
    throw lastError ?? new Error('Agent API 请求失败');
}

function cloneAgentApiMessage(message: AgentApiMessage): AgentApiMessage {
    if (message.role === 'tool') {
        return { role: 'tool', tool_call_id: message.tool_call_id, content: message.content };
    }
    if (!Array.isArray(message.content)) return { ...message };
    return {
        ...message,
        content: message.content.map((part) =>
            part.type === 'image_url'
                ? { type: 'image_url' as const, image_url: { url: part.image_url.url } }
                : part,
        ),
    };
}

/**
 * 官方 DeepSeek 拉不了图床：发送时才把 OSS 链临时转成 data:。
 * 循环里的 messages 继续挂公网链，避免整段 SSE 双持 base64。
 */
export async function materializeAgentMessagesForSend(
    messages: AgentApiMessage[],
    opts: { baseUrl: string; apiKey: string },
): Promise<AgentApiMessage[]> {
    if (!chatPrefersInlineImagesForBaseUrl(opts.baseUrl)) return messages;
    let cloned: AgentApiMessage[] | null = null;
    for (let i = 0; i < messages.length; i += 1) {
        const message = messages[i];
        if ((message.role !== 'user' && message.role !== 'assistant') || !Array.isArray(message.content)) {
            continue;
        }
        for (let p = 0; p < message.content.length; p += 1) {
            const part = message.content[p];
            if (part.type !== 'image_url') continue;
            const url = String(part.image_url?.url || '').trim();
            if (!canInlineOssPublicUrlForUnfetchableChat(url, { baseUrl: opts.baseUrl, useOss: true })) {
                continue;
            }
            const inlined = await resolveAgentImageUrlForApi(url, {
                useOss: true,
                ...CHAT_API_IMAGE_COMPRESS_DEFAULTS,
                purpose: 'chat',
                apiKey: opts.apiKey,
                baseUrl: opts.baseUrl,
            });
            if (!inlined || inlined === url) continue;
            if (!cloned) cloned = messages.map(cloneAgentApiMessage);
            const current = cloned[i];
            if ((current.role !== 'user' && current.role !== 'assistant') || !Array.isArray(current.content)) {
                continue;
            }
            current.content[p] = { type: 'image_url', image_url: { url: inlined } };
        }
    }
    return cloned ?? messages;
}

async function serializeAgentCompletionBody(
    makeBody: (messages: AgentApiMessage[]) => Record<string, unknown>,
    messages: AgentApiMessage[],
    opts: { baseUrl: string; apiKey: string },
): Promise<string> {
    const sendMessages = await materializeAgentMessagesForSend(messages, opts);
    const bodyStr = JSON.stringify(makeBody(sendMessages));
    if (sendMessages !== messages) scrubChatApiMessageInlineImages(sendMessages);
    return bodyStr;
}

/** finish_reason=length 截断续写（仅正文、不带工具，最多一次；失败不阻断） */
async function tryContinueTruncatedAgentCompletion(params: {
    useResponses: boolean;
    endpoint: string;
    nativeChat?: NativeChatConfig;
    apiKey: string;
    modelName: string;
    messages: AgentApiMessage[];
    assistantContent: string;
    signal?: AbortSignal;
    temperature: number;
    reasoningEffort?: ReasoningEffort;
    webSearchEnabled?: boolean;
}): Promise<{ content: string; reasoning: string; openRouterReply?: OpenRouterReplyInfo } | null> {
    const continuationMessages: AgentApiMessage[] = [
        ...params.messages,
        { role: 'assistant', content: params.assistantContent },
        { role: 'user', content: AGENT_TRUNCATION_CONTINUE_HINT },
    ];
    const makeBody = (messages: AgentApiMessage[]) =>
        params.useResponses
            ? buildResponsesBody({
                  modelName: params.modelName,
                  input: convertAgentMessagesToResponsesInput(messages),
                  stream: true,
                  tools: [],
                  toolChoice: 'none',
                  temperature: params.temperature,
                  reasoningEffort: params.reasoningEffort,
              })
            : applyReasoningEffortToChatCompletionsBody(
                  {
                      model: params.modelName,
                      messages,
                      stream: true,
                      temperature: params.temperature,
                  },
                  params.reasoningEffort,
                  { baseUrl: params.endpoint, webSearchEnabled: params.webSearchEnabled },
              );
    try {
        let bodyStr = await serializeAgentCompletionBody(makeBody, continuationMessages, {
            baseUrl: params.endpoint,
            apiKey: params.apiKey,
        });
        const response = await fetchNativeChatOrCompatible(params.endpoint, {
            method: 'POST',
            headers: {
                ...(isMimoOfficialUrl(params.endpoint)
                    ? mimoOfficialAuthHeaders(params.apiKey)
                    : {
                        ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
                        'Content-Type': 'application/json',
                    }),
                Accept: 'text/event-stream, application/json',
            },
            body: bodyStr,
            signal: params.signal,
        }, params.nativeChat);
        bodyStr = '';
        if (!response.ok) return null;
        const cont = await consumeOpenAiAgentToolCompletionStream(response);
        const info = isOpenRouterUrl(params.endpoint) ? mergeOpenRouterReplyInfo(undefined, { choices: [{ message: cont.message }] }) : undefined;
        return { content: cont.content, reasoning: cont.reasoning,
            ...(isOpenRouterUrl(params.endpoint) ? { openRouterReply: { ...info, usage: cont.usage } } : {}) };
    } catch {
        return null; // 续写失败不阻断：保留截断部分
    }
}

/** P1 防幻觉：执行前校验真实 nodeId 与可见模型白名单（chat-agent 路径，先于任何副作用） */
function validateAgentGenerationParams(
    action: string,
    payload: Record<string, unknown>,
    state: SafeCanvasAgentState,
): { ok: true } | { ok: false; error: string } {
    const nodeIds: string[] = [];
    const collect = (value: unknown) => {
        const s = String(value || '').trim();
        if (s) nodeIds.push(s);
    };
    switch (action) {
        case 'connect_nodes':
            collect(payload.from || payload.fromNodeId);
            collect(payload.to || payload.toNodeId);
            break;
        case 'connect_multi_refs': {
            collect(payload.to || payload.toNodeId);
            const list = Array.isArray(payload.fromNodes)
                ? payload.fromNodes
                : Array.isArray(payload.refs)
                  ? payload.refs
                  : Array.isArray(payload.from)
                    ? payload.from
                    : [];
            for (const item of list) collect(item);
            break;
        }
        case 'update_node':
        case 'select_node':
        case 'delete_node':
        case 'run_generation':
            collect(payload.nodeId || payload.id);
            break;
        case 'create_image_series':
            collect(payload.referenceNodeId || payload.referenceId || payload.from);
            break;
        default:
            break;
    }
    const nodes = state.nodes ?? [];
    for (const value of nodeIds) {
        if (nodes.some((n) => n.id === value)) continue;
        if (findAgentNodeIdByName(value, nodes, 'any')) continue;
        return {
            ok: false,
            error: `节点不存在: ${value}。请用 find_canvas_nodes 获取真实 nodeId，不要编造或猜测 id。`,
        };
    }
    // 模型白名单：仅 gen-image / gen-video；当前可见模型或画布上已用过的模型均放行
    if (action === 'create_node' || action === 'update_node') {
        let nodeType = '';
        if (action === 'create_node') {
            nodeType = String(payload.type || '').trim();
        } else {
            const nodeId = String(payload.nodeId || payload.id || '').trim();
            const target =
                nodes.find((n) => n.id === nodeId) ??
                (nodeId ? nodes.find((n) => n.nodeName === nodeId) : undefined);
            nodeType = target ? String(target.type || '') : '';
        }
        if (nodeType === 'gen-image' || nodeType === 'gen-video') {
            const settings =
                payload.settings && typeof payload.settings === 'object'
                    ? (payload.settings as Record<string, unknown>)
                    : {};
            const model = String(payload.model || settings.model || '').trim();
            if (model) {
                const known =
                    (state.visibleModels ?? []).some((m) => m.id === model) ||
                    nodes.some((n) => n.model === model);
                if (!known) {
                    return {
                        ok: false,
                        error: `模型不在当前可见列表: ${model}。请调用 list_generation_models 获取当前可用模型 id 后重试。`,
                    };
                }
            }
        }
    }
    return { ok: true };
}

function sanitizeCanvasAgentToolsForModel(
    tools: CanvasAgentToolList,
): CanvasAgentToolList {
    return stripUnsupportedChatToolSchema(tools);
}

function resolveChatCompletionsToolChoice(modelName: string, toolChoice: unknown): unknown {
    return resolveCanvasAgentToolChoice(modelName, toolChoice);
}

function applyVendorChatCompletionBody(
    body: Record<string, unknown>,
    modelName: string,
): Record<string, unknown> {
    const vendor = resolveCanvasAgentVendorControl(modelName);
    if (vendor.parallelToolCalls === false) {
        body.parallel_tool_calls = false;
    }
    return body;
}

async function callAgentCompletion(args: {
    baseUrl: string;
    apiKey: string;
    modelName: string;
    messages: AgentApiMessage[];
    signal?: AbortSignal;
    toolChoice?: unknown;
    apiProtocol?: ChatApiProtocol;
    nativeChat?: NativeChatConfig;
    webSearchEnabled?: boolean;
    tools?: CanvasAgentToolList;
    onStreamDelta?: (delta: {
        content: string;
        reasoning: string;
        toolCallCount: number;
        status?: string;
    }) => void;
    reasoningEffort?: ReasoningEffort;
    deterministicTools?: boolean;
}): Promise<{ message: Record<string, unknown> | null }> {
    const tools = sanitizeCanvasAgentToolsForModel(args.tools ?? buildCanvasAgentTools());
    if (isAntigravityModel(args.modelName)) return completeAntigravityHarnessTurn({ ...args, tools });
    if (isCodexChatModel(args.modelName)) {
        return completeCodexAgentTurn({ ...args, tools });
    }
    const vendor = resolveCanvasAgentVendorControl(args.modelName);
    const temperature = args.deterministicTools ? vendor.inquireTemperature : AGENT_TEMPERATURE;
    const useWebSearch = Boolean(args.webSearchEnabled);
    const officialMimo = usesMimoOfficialThinking(undefined, args.modelName, args.baseUrl);
    const effectiveNativeChat = args.nativeChat ?? (isGoogleOfficialUrl(args.baseUrl) ? { protocol: 'gemini' as const } : undefined);
    const useResponses = !isOpenRouterUrl(args.baseUrl) && !officialMimo && !effectiveNativeChat && (isOpenAiOfficialUrl(args.baseUrl) || args.apiProtocol === 'responses' || useWebSearch);
    const useTools = tools.length > 0;
    const responseTools = [
        ...(useTools ? convertChatToolsToResponsesTools(tools) : []),
        ...(useWebSearch ? [{ type: 'web_search_preview' as const }] : []),
    ];
    const endpoint = useResponses
        ? resolveOpenAiCompatResponsesUrl(args.baseUrl)
        : resolveOpenAiCompatChatCompletionsUrl(args.baseUrl);
    const buildBody = (messages: AgentApiMessage[], fallback = false) => {
        const toolChoice = fallback
            ? 'auto'
            : resolveChatCompletionsToolChoice(args.modelName, args.toolChoice);
        if (useResponses) {
            return buildResponsesBody({
                modelName: args.modelName,
                baseUrl: args.baseUrl,
                input: convertAgentMessagesToResponsesInput(messages),
                stream: true,
                tools: responseTools,
                toolChoice: useTools || useWebSearch ? toolChoice : undefined,
                temperature,
                reasoningEffort: args.reasoningEffort,
            });
        }
        return applyVendorChatCompletionBody(
            applyReasoningEffortToChatCompletionsBody(
                {
                    model: args.modelName,
                    messages,
                    ...(useTools ? { tools, tool_choice: toolChoice } : {}),
                    stream: true,
                    temperature,
                },
                args.reasoningEffort,
                { baseUrl: args.baseUrl, webSearchEnabled: args.webSearchEnabled },
            ),
            args.modelName,
        );
    };
    const sendCreds = { baseUrl: args.baseUrl, apiKey: args.apiKey };
    let bodyStr = await serializeAgentCompletionBody(
        (messages) => buildBody(messages),
        args.messages,
        sendCreds,
    );

    const requestId = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const headers: Record<string, string> = {
        ...(officialMimo || isMimoOfficialUrl(args.baseUrl)
            ? mimoOfficialAuthHeaders(args.apiKey)
            : {
                ...(args.apiKey ? { Authorization: `Bearer ${args.apiKey}` } : {}),
                'Content-Type': 'application/json',
            }),
        Accept: 'text/event-stream, application/json',
        // 幂等/追踪标记：重试场景供网关与日志定位（部分网关忽略该头）
        'X-Request-Id': requestId,
    };

    let response: Response;
    let controller: AbortController;
    try {
        ({ response, controller } = await requestAgentCompletionWithRetry({
            endpoint,
            nativeChat: effectiveNativeChat,
            headers,
            body: bodyStr,
            signal: args.signal,
            onRetry: (attempt, reason) => {
                args.onStreamDelta?.({
                    content: '',
                    reasoning: '',
                    toolCallCount: 0,
                    status: `请求重试第 ${attempt} 次：${reason.slice(0, 80)}`,
                });
            },
        }));
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!shouldRetryAgentCompletionForVendor(reason)) throw error;
        args.onStreamDelta?.({
            content: '',
            reasoning: '',
            toolCallCount: 0,
            status: '工具参数已按兼容格式重试',
        });
        bodyStr = await serializeAgentCompletionBody(
            (messages) => buildBody(messages, true),
            args.messages,
            sendCreds,
        );
        ({ response, controller } = await requestAgentCompletionWithRetry({
            endpoint,
            nativeChat: effectiveNativeChat,
            headers,
            body: bodyStr,
            signal: args.signal,
        }));
    }
    bodyStr = '';

    let lastNotifyAt = 0;
    let lastContentLen = 0;
    let lastReasoningLen = 0;
    let lastToolCount = 0;
    const throttledDelta = (delta: { content: string; reasoning: string; toolCallCount: number }) => {
        const now = Date.now();
        const contentGrew = delta.content.length !== lastContentLen;
        const reasoningGrew = delta.reasoning.length !== lastReasoningLen;
        const toolsGrew = delta.toolCallCount !== lastToolCount;
        if (!contentGrew && !reasoningGrew && !toolsGrew) return;
        // 节流，避免每 token 打爆 React 刷新；工具数变化立即通知
        if (!toolsGrew && now - lastNotifyAt < 80) return;
        lastNotifyAt = now;
        lastContentLen = delta.content.length;
        lastReasoningLen = delta.reasoning.length;
        lastToolCount = delta.toolCallCount;
        args.onStreamDelta?.(delta);
    };

    // 流式总超时：240s 未完成视为中断（不重试，由主循环优雅收尾）
    const streamTimer = window.setTimeout(
        () => controller.abort(new DOMException('Agent 流式响应超时', 'TimeoutError')),
        AGENT_COMPLETION_STREAM_TIMEOUT_MS,
    );
    let consumed: {
        message: Record<string, unknown>;
        content: string;
        reasoning: string;
        finishReason: string | null;
        usage?: import('../utils/chatCompletionStream').AgentToolStreamUsage;
    };
    // 用户取消：头部返回后重试函数已移除外层监听，这里在流式期间重新接线，
    // 让「停止」能立刻中断 reader（否则要等 240s 流式超时）。
    const onStreamAbort = () => controller.abort();
    if (args.signal) {
        if (args.signal.aborted) {
            controller.abort();
        } else {
            args.signal.addEventListener('abort', onStreamAbort, { once: true });
        }
    }
    try {
        consumed = await consumeOpenAiAgentToolCompletionStream(response, throttledDelta);
    } catch (error) {
        if (error instanceof DOMException && error.name === 'TimeoutError') {
            throw new Error('Agent 流式响应超时（240 秒未完成），已安全终止本轮推理。');
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
        }
        throw error;
    } finally {
        window.clearTimeout(streamTimer);
        args.signal?.removeEventListener('abort', onStreamAbort);
    }

    let { message, content, reasoning } = consumed;
    if (isOpenRouterUrl(args.baseUrl)) {
        const info = mergeOpenRouterReplyInfo(undefined, { choices: [{ message }] });
        message.openRouterReply = { ...info, usage: consumed.usage };
    }

    // P0.3：finish_reason=length 截断且无工具调用时，自动续写一次正文
    if (
        consumed.finishReason === 'length' &&
        (!Array.isArray(message.tool_calls) || message.tool_calls.length === 0) &&
        String(content || '').trim()
    ) {
        const continuation = await tryContinueTruncatedAgentCompletion({
            useResponses,
            endpoint,
            nativeChat: args.nativeChat,
            apiKey: args.apiKey,
            modelName: args.modelName,
            messages: args.messages,
            assistantContent: content,
            signal: args.signal,
            temperature: AGENT_TEMPERATURE,
            reasoningEffort: args.reasoningEffort,
            webSearchEnabled: args.webSearchEnabled,
        });
        if (continuation) {
            content = `${content}${continuation.content}`;
            reasoning = continuation.reasoning || reasoning;
            message = { role: 'assistant', content, ...(isOpenRouterUrl(args.baseUrl) ? { openRouterReply: continuation.openRouterReply } : {}) };
        }
    }

    // 流结束再推一次完整草稿，避免节流漏掉末尾
    if (content || reasoning || (Array.isArray(message.tool_calls) && message.tool_calls.length > 0)) {
        args.onStreamDelta?.({
            content,
            reasoning,
            toolCallCount: Array.isArray(message.tool_calls) ? message.tool_calls.length : 0,
        });
    }

    return { message };
}

function collectVisionImageParts(
    content: string | CanvasChatAgentUserPart[],
): CanvasChatAgentUserPart[] {
    if (!Array.isArray(content)) return [];
    return content.filter((part) => part.type === 'image_url');
}

function collectLookImageParts(
    content: string | CanvasChatAgentUserPart[],
    assets: readonly ChatAgentImageAssetHint[],
): CanvasChatAgentUserPart[] {
    const fromMessage = collectVisionImageParts(content);
    if (fromMessage.length > 0) return fromMessage;
    return assets
        .filter((asset) => asset.kind !== 'video')
        .map((asset) => {
            const url = String(asset.url || asset.displayUrl || '').trim();
            return url ? { type: 'image_url' as const, image_url: { url } } : null;
        })
        .filter((part): part is Extract<CanvasChatAgentUserPart, { type: 'image_url' }> => Boolean(part));
}

/** 出图前先看附件像素，得到可写进 prompt 的物件/文字名词。失败不阻断主循环。 */
async function readAttachedReferencePixelFacts(params: {
    baseUrl: string;
    apiKey: string;
    modelName: string;
    apiProtocol?: ChatApiProtocol;
    nativeChat?: NativeChatConfig;
    signal?: AbortSignal;
    userText: string;
    imageCount: number;
    imageParts: CanvasChatAgentUserPart[];
    standingBrief?: string;
    onStreamDelta?: (delta: { content: string; reasoning: string; toolCallCount: number }) => void;
    reasoningEffort?: ReasoningEffort;
}): Promise<string> {
    if (params.imageParts.length === 0 || params.imageCount <= 0) return '';
    const lookContent: CanvasChatAgentUserPart[] = [
        { type: 'text', text: buildPixelLookaheadUserPrompt(params.imageCount, params.userText, params.standingBrief) },
        ...params.imageParts,
    ];
    try {
        const { message } = await callAgentCompletion({
            baseUrl: params.baseUrl,
            apiKey: params.apiKey,
            modelName: params.modelName,
            apiProtocol: params.apiProtocol,
            nativeChat: params.nativeChat,
            signal: params.signal,
            tools: [],
            toolChoice: 'none',
            reasoningEffort: params.reasoningEffort,
            messages: [
                { role: 'system', content: buildPixelLookaheadSystemPrompt() },
                { role: 'user', content: lookContent },
            ],
            onStreamDelta: params.onStreamDelta,
        });
        const text = extractAssistantTextContent(message?.content).trim();
        if (text.length < 40) return '';
        if (isReferencePromptTemplateBoilerplate(text)) return '';
        const body = text.slice(0, 2400);
        const briefTail = /主要任务[\s\S]*$/.exec(text)?.[0] || '';
        return briefTail && !body.includes('主要任务')
            ? `${body}\n${briefTail.slice(0, 500)}`
            : body;
    } catch {
        return '';
    }
}

function generationPromptQualityRejectHint(prompt: string, pixelFacts?: string, skillBound = false): string {
    const value = String(prompt || '').trim();
    if (skillBound && isPixelLookaheadReport(value)) {
        return '当前 prompt 仍是上一轮看图分析原文。请按 Skill 正文和已选方向另写目标画面，不要粘贴逐图分析或主次标签报告。';
    }
    if (isReferencePromptAnalysisDump(value)) {
        return skillBound
            ? '当前 prompt 仍是分析转储。请按 Skill 正文和已选方向另写目标画面，不要粘贴逐图分析。'
            : '当前 prompt 仍是“参考图1完整分析 + 参考图2完整分析 + 最后再说重新设计”的分析转储。请改成目标优先：第一句直接定义最终成品；主体参考只写会保留的身份、动作和道具；视觉参考只写会采用的底色、轮廓、媒介、旧印刷质感和版式；最后明确新文字以及需要排除的旧文字。';
    }
    if (isReferencePromptTemplateBoilerplate(value)) {
        return '当前 prompt 还是空槽填空。请对着图片点名看见的构图结构、媒介、可见文字和具体道具，不要写头部轮廓/脸部五官/身体比例，也不要把系统禁令写进提示词。';
    }
    if (!skillBound && pixelFacts && !generationPromptReusesPixelFacts(value, pixelFacts)) {
        return '当前 prompt 没有复用【像素事实】里的物件名词。请把刚看见的文字、道具、媒介写进 brief。';
    }
    if (!value) {
        return '未写入提示词，不能发送生成任务。先 update_node 写出具体画面 prompt，再 run_generation。';
    }
    return skillBound
        ? '请按 Skill 正文和已选方向另写 payload.prompt，不要粘贴上一轮分析。'
        : '请看本轮图片，由你自己写一段目标成片到 payload.prompt。';
}

export async function executeAgentTool(
    bridge: CanvasChatAgentBridge,
    toolName: string,
    args: Record<string, unknown>,
    genPrefs: ChatAgentGenPrefs,
    apiKey: string,
    baseUrl: string,
    onUserChoice?: (request: AgentUserChoiceRequest) => Promise<string>,
    toolCallId?: string,
    signal?: AbortSignal,
    nodeIdContext?: AgentNodeIdContext,
    permissionContext?: AgentPermissionContext,
    creativeProjectRuntime?: CreativeProjectRuntime,
    loopRuntime?: AgentLoopRuntime,
    connectAllThisTurnRefs?: boolean,
): Promise<{
    content: string;
    ok: boolean;
    summary: string;
    nodeId?: string;
    targetNodeId?: string;
    submittedNodeIds?: string[];
    analyzedNodeIds?: string[];
    visionParts?: CanvasChatAgentUserPart[];
    taskSnapshot?: AgentTaskSnapshot;
}> {

    if (toolName === 'report_memory_usage') {
        const memoryIds = Array.isArray(args.memoryIds)
            ? args.memoryIds.map((id) => String(id || '').trim()).filter(Boolean).slice(0, 8)
            : [];
        if (!memoryIds.length || !loopRuntime?.reportMemoryUsage) {
            return {
                ok: true,
                summary: '本轮没有可上报的项目记忆',
                content: JSON.stringify({ ok: true, usedMemoryIds: [], ignoredMemoryIds: memoryIds }),
            };
        }
        const reported = loopRuntime.reportMemoryUsage(memoryIds, String(args.reason || '').trim());
        return {
            ok: true,
            summary: reported.usedIds.length > 0
                ? `已记录实际采用的项目记忆 ${reported.usedIds.length} 条`
                : '这些记忆未注入本轮或已经上报',
            content: JSON.stringify({
                ok: true,
                usedMemoryIds: reported.usedIds,
                ignoredMemoryIds: reported.ignoredIds,
            }),
        };
    }

    if (isDesignConnectorTool(toolName)) {
        const appName = designConnectorForTool(toolName)?.name || '';
        if (isDesignConnectorExecuteTool(toolName)) {
            const verdict = decideAgentToolApproval({ tool: 'run_command', agent: 'canvas', fileMode: loadLocalSkillPermission(), commandKind: 'command-destructive' });
            if (verdict.decision === 'deny') return { ok: false, summary: verdict.reason, content: JSON.stringify({ ok: false, error: verdict.reason }) };
            if (verdict.decision === 'ask' && !await ensureAgentToolApproved({ decision: 'ask', title: `允许在 ${appName} 执行脚本？`, summary: String(args.code || '').slice(0, 1000), tool: toolName, risk: verdict.risk, signal })) {
                return { ok: false, summary: `已取消 ${appName} 操作`, content: JSON.stringify({ ok: false, error: `用户拒绝了 ${appName} 脚本执行` }) };
            }
        }
        const result = await runDesignConnectorTool(toolName, args, loopRuntime?.fileWorkspaceRoot || '', signal);
        return { ok: true, summary: toolName.endsWith('_preview') ? `已检查 ${appName} 预览` : isDesignConnectorExecuteTool(toolName) ? `已执行 ${appName} 脚本` : `已读取 ${appName} 文档`,
            content: JSON.stringify({ ...result, preview: result.preview ? { path: result.preview.path, note: '真实图片已注入视觉上下文' } : undefined }),
            visionParts: result.preview ? [{ type: 'text', text: `${appName} 当前文档的真实预览。` }, { type: 'image_url', image_url: { url: result.preview.dataUrl } }] : undefined };
    }

    if (isCanvasFileTool(toolName)) {
        const rootPath = loopRuntime?.fileWorkspaceRoot || '';
        const toolPath = String(args.path || args.to || '').trim();
        let outsideWorkspace = false;
        let protectedPath = false;
        if (rootPath && toolPath) {
            try {
                const abs = resolveInsideLocalSkillRoot(rootPath, toolPath, 'full');
                outsideWorkspace = !isPathInsideLocalSkillRoot(rootPath, abs);
                protectedPath = isProtectedLocalSystemPath(abs);
            } catch {
                /* 路径解析失败时交给执行层报错 */
            }
        }
        const verdict = decideAgentToolApproval({
            tool: toolName,
            agent: 'canvas',
            skillId: loopRuntime?.activeSkillId,
            outsideWorkspace,
            protectedPath,
        });
        if (verdict.decision === 'deny') {
            return {
                ok: false,
                summary: verdict.reason,
                content: JSON.stringify({ ok: false, error: verdict.reason }),
            };
        }
        if (verdict.decision === 'ask') {
            const approved = await ensureAgentToolApproved({
                decision: 'ask',
                title: verdict.reason,
                summary: toolName,
                tool: toolName,
                risk: verdict.risk,
                signal,
            });
            if (!approved) {
                return {
                    ok: false,
                    summary: '用户拒绝了这次文件操作',
                    content: JSON.stringify({ ok: false, error: 'file_tool_denied' }),
                };
            }
        }
        const ran = await runAuthorizedFileTool({
            name: toolName,
            args,
            rootPath,
            access: localSkillPathAccess(loadLocalSkillPermission()),
        });
        return { ok: ran.ok, summary: ran.summary, content: JSON.stringify(ran.content) };
    }

    if (toolName === 'load_skill') {
        const library = loopRuntime?.skillLibrary ?? [];
        const skillId = String(args.skillId || '').trim();
        const name = String(args.name || '').trim();
        const nameKey = name.toLowerCase();
        let skill =
            library.find((item) => item.id === skillId) ||
            library.find((item) => item.name.trim().toLowerCase() === nameKey) ||
            library.find((item) => nameKey && item.name.trim().toLowerCase().includes(nameKey));
        if (!skill) {
            const fromDisk = findLocalFileSkill(skillId, name);
            const absPath = fromDisk?.absPath
                || (isLocalFileSkillId(skillId) ? pathFromLocalFileSkillId(skillId) : '');
            if (fromDisk || absPath) {
                skill = {
                    id: fromDisk?.id || skillId,
                    name: fromDisk?.name || skillNameFromFileName(absPath.split('/').pop() || name || absPath),
                    content: '',
                    filePath: fromDisk?.absPath || absPath,
                };
                library.push(skill);
            }
        }
        if (!skill) {
            return {
                ok: false,
                summary: '未找到 Skill',
                content: JSON.stringify({
                    ok: false,
                    error: 'skill_not_found',
                    available: library.map((item) => ({ id: item.id, name: item.name })),
                }),
            };
        }
        loopRuntime?.loadedSkillIds.add(skill.id);
        let body = skill.content.trim();
        if (!body && skill.filePath) {
            try {
                body = (await readLocalFileSkillContent(skill.filePath)).trim();
                if (body.length > MAX_LOAD_SKILL_CHARS) {
                    body = `${body.slice(0, MAX_LOAD_SKILL_CHARS)}\n…[已截断]`;
                }
                skill.content = body;
            } catch (error) {
                return {
                    ok: false,
                    summary: '读取本地 Skill 失败',
                    content: JSON.stringify({
                        ok: false,
                        error: 'skill_file_unreadable',
                        message: error instanceof Error ? error.message : String(error),
                    }),
                };
            }
        }
        return {
            ok: true,
            summary: `已加载 Skill「${skill.name}」`,
            content: JSON.stringify({
                ok: true,
                skillId: skill.id,
                name: skill.name,
                content: body.length > MAX_LOAD_SKILL_CHARS ? `${body.slice(0, MAX_LOAD_SKILL_CHARS)}\n…[已截断]` : body,
            }),
        };
    }

    if (
        (toolName === 'execute_canvas_action' || toolName === 'advance_creative_project_task') &&
        loopRuntime &&
        !isWriteCanvasToolAllowed(loopRuntime.loopMode)
    ) {
        return {
            ok: false,
            summary: loopRuntime.loopMode === 'plan' ? '计划态禁止改画布' : '观察态禁止改画布',
            content: JSON.stringify({
                ok: false,
                error: 'loop_mode_forbids_write',
                loopMode: loopRuntime.loopMode,
                hint:
                    loopRuntime.loopMode === 'plan'
                        ? '先 ask_user_choice 让用户确认方向或计划；批准后才会出现 execute_canvas_action。'
                        : '当前是分析/资产管理，不要创建生成节点。用户明确要求改画布时再执行。',
            }),
        };
    }

    if (toolName === 'todowrite') {
        const snapshot = snapshotFromTodoWriteArgs(args);
        if (!snapshot) {
            return {
                ok: false,
                summary: '任务清单无效',
                content: JSON.stringify({ ok: false, error: 'todowrite needs a non-empty todos list' }),
            };
        }
        return {
            ok: true,
            summary: `已更新任务清单：${snapshot.tasks.length} 项`,
            content: JSON.stringify({
                ok: true,
                taskIds: snapshot.tasks.map((task) => task.task_id),
                completed: snapshot.tasks.filter((task) => task.status === 'completed').length,
            }),
            taskSnapshot: snapshot,
        };
    }

        if (toolName === 'upsert_creative_project_plan') {
        const project = createCreativeProjectFromPlan(args, creativeProjectRuntime?.current);
        if (!project) {
            return {
                ok: false,
                summary: '创作计划无效',
                content: JSON.stringify({ ok: false, error: 'creative project needs a goal, styleBible or tasks' }),
            };
        }
        const planText = loopRuntime?.userText || '';
        const spokenQty = parseGenerationQuantity(planText);
        const canvasGoal = resolveAgentExpectedGenCount({
            userText: planText,
            chatImageCount: 0,
        });
        const detailSet = /详情页|电商详情|产品详情|产品页/.test(planText);
        const userQty = detailSet && canvasGoal.hasGenerationGoal && canvasGoal.expected > spokenQty
            ? canvasGoal.expected
            : spokenQty;
        const continuing = isChatAgentContinuationText(loopRuntime?.userText || '');
        const plannedQuantity = project.tasks.filter(isCreativeGenerationTask)
            .reduce((sum, task) => sum + task.quantity, 0);
        if (!continuing && userQty >= 1 && plannedQuantity !== userQty) {
            return {
                ok: false,
                summary: `计划数量不符：用户要求 ${userQty} 张，计划为 ${plannedQuantity} 张`,
                content: JSON.stringify({
                    ok: false, error: 'generation_quantity_mismatch', expectedQuantity: userQty, plannedQuantity,
                    hint: `请修正计划：生成任务的 quantity 总和必须为 ${userQty}。可以拆成独立任务，也可以一个任务生成多张；为每张写不同构图的提示词。已提交节点须保留在计划中，不能重复提交。无需询问用户是否继续。`,
                }),
            };
        }
        const capped = !continuing && userQty >= 1 ? clampCreativeProjectGenerationQuantity(project, userQty) : project;
        if (creativeProjectRuntime) {
            const ready =
                creativeProjectRuntime.planningRequired
                    ? capped
                    : approveCreativeProject(capped, { allPending: true });
            creativeProjectRuntime.current = ready;
            creativeProjectRuntime.definitionCommittedThisTurn = true;
            creativeProjectRuntime.notify(ready);
            const remaining = ready.tasks
                .filter(isCreativeGenerationTask)
                .reduce((sum, task) => (
                    sum + Math.max(0, Math.max(1, Math.floor(Number(task.quantity) || 1)) - (task.generationNodeIds?.length || 0))
                ), 0);
            if (remaining >= 2) loopRuntime?.syncExpectedGenCount?.(remaining);
            return {
                ok: true,
                summary:
                    ready.phase === 'awaiting_approval'
                        ? `已保存创作计划：${ready.tasks.length} 个任务，等待确认`
                        : `已保存创作计划：${ready.tasks.length} 个任务，可直接生成`,
                content: JSON.stringify({
                    ok: true,
                    phase: ready.phase,
                    taskIds: ready.tasks.map((task) => task.id),
                    autoApproved: ready.phase !== 'awaiting_approval',
                    generationQuantityCap: userQty >= 1 ? userQty : undefined,
                }),
            };
        }
        return {
            ok: true,
            summary: `已保存创作计划：${project.tasks.length} 个任务`,
            content: JSON.stringify({ ok: true, phase: project.phase, taskIds: project.tasks.map((task) => task.id) }),
        };
    }

    if (toolName === 'advance_creative_project_task') {
        const project = creativeProjectRuntime?.current;
        const next = project ? updateCreativeProjectTask(project, args) : null;
        if (!next) {
            return {
                ok: false,
                summary: '无法推进创作任务',
                content: JSON.stringify({ ok: false, error: 'no creative project or invalid taskId' }),
            };
        }
        if (creativeProjectRuntime) {
            creativeProjectRuntime.current = next;
            creativeProjectRuntime.notify(next);
        }
        return {
            ok: true,
            summary: `任务 ${String(args.taskId)} 已更新为 ${String(args.status)}`,
            content: JSON.stringify({ ok: true, phase: next.phase, taskId: args.taskId, status: args.status }),
        };
    }

    if (toolName === 'get_canvas_state') {
        const state = bridge.getState();
        const scopeRaw = String(args.scope || 'overview');
        const scope = ['overview', 'selection', 'viewport', 'lineage', 'all'].includes(scopeRaw)
            ? (scopeRaw as 'overview' | 'selection' | 'viewport' | 'lineage' | 'all')
            : 'overview';
        const nodeIds = Array.isArray(args.nodeIds)
            ? args.nodeIds.map((id) => String(id).trim()).filter(Boolean).slice(0, 40)
            : undefined;
        const result = queryCanvasAgentState(state, {
            scope,
            nodeIds,
            includeConnections:
                typeof args.includeConnections === 'boolean' ? args.includeConnections : undefined,
            sinceVersion: Number.isFinite(Number(args.sinceVersion)) ? Number(args.sinceVersion) : undefined,
            maxHops: Number.isFinite(Number(args.maxHops)) ? Number(args.maxHops) : undefined,
        });
        return {
            ok: true,
            summary: `读取画布状态（${scope}）`,
            content: JSON.stringify(slimAgentStatePayload(result)),
        };
    }

    if (toolName === 'find_canvas_nodes') {
        const query = String(args.query || '').trim().toLowerCase();
        const limit = Math.min(20, Math.max(1, Number(args.limit) || 10));
        const requestedTypes = Array.isArray(args.types)
            ? new Set(args.types.map((type) => String(type).trim()).filter(Boolean))
            : null;
        if (!query) {
            return {
                ok: false,
                summary: '缺少节点搜索词',
                content: JSON.stringify({ ok: false, error: 'find_canvas_nodes requires query' }),
            };
        }
        const state = bridge.getState();
        const matches = state.nodes
            .filter((node) => !requestedTypes || requestedTypes.has(node.type))
            .map((node) => {
                const searchable = [
                    node.id,
                    node.nodeName,
                    node.promptPreview,
                    node.textPreview,
                    node.outputPreview,
                    node.errorMsg,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();
                const exactName = String(node.nodeName || '').trim().toLowerCase() === query;
                const index = searchable.indexOf(query);
                return { node, exactName, index };
            })
            .filter((item) => item.exactName || item.index >= 0)
            .sort((a, b) => Number(b.exactName) - Number(a.exactName) || a.index - b.index)
            .slice(0, limit)
            .map(({ node }) => ({
                nodeId: node.id,
                nodeName: node.nodeName || node.id,
                type: node.type,
                hasOutput: Boolean(node.hasOutput),
                isSelected: Boolean(node.isSelected),
                promptPreview: node.promptPreview,
                contentPreview: node.textPreview || node.outputPreview,
            }));
        return {
            ok: true,
            summary: `找到 ${matches.length} 个匹配节点`,
            content: JSON.stringify({ ok: true, query: String(args.query), matches }),
        };
    }

    if (toolName === 'list_generation_models') {
        const state = bridge.getState();
        const media = String(args.mediaType || 'all');
        const models = state.visibleModels.filter((m) => {
            if (media === 'image') return m.type === 'Image';
            if (media === 'video') return m.type === 'Video';
            return m.type === 'Image' || m.type === 'Video';
        }).map((m) => ({
            ...m,
            capabilities: capabilitiesOfCanvasModel(m),
            costTier: costTierOfCanvasModel(m),
        }));
        return {
            ok: true,
            summary: `列出 ${models.length} 个模型`,
            content: JSON.stringify({ models }),
        };
    }

    if (toolName === 'get_project_report') {
        const state = bridge.getState();
        const intelligence = state.projectIntelligence;
        const canonicalAnchors = intelligence.assetAnchors.filter(
            (anchor) => anchor.role === 'canonical_reference',
        );
        const blockingChecks = intelligence.qualityChecks.filter(
            (check) => check.status === 'blocked',
        );
        const warningChecks = intelligence.qualityChecks.filter(
            (check) => check.status === 'warn',
        );
        const report = {
            projectId: state.projectId,
            projectName: state.projectName,
            currentPhase: intelligence.currentPhase,
            canonicalAnchors,
            versionGroups: intelligence.versionGroups,
            integrity: intelligence.integrity,
            qualityChecks: intelligence.qualityChecks,
            blockingChecks,
            warningChecks,
            risks: intelligence.risks,
            nextStep: intelligence.nextStep,
            stateVersion: state.stateVersion,
            generatedAt: Date.now(),
        };
        return {
            ok: true,
            summary: `项目审查报告：${blockingChecks.length} 个阻断，${warningChecks.length} 个提醒`,
            content: JSON.stringify(report),
        };
    }

    if (toolName === 'analyze_canvas_images') {
        const nodeIds = Array.isArray(args.nodeIds)
            ? [...new Set(args.nodeIds.map((id) => String(id).trim()).filter(Boolean))].slice(0, 4)
            : [];
        if (nodeIds.length === 0) {
            return {
                ok: false,
                summary: '缺少图片节点',
                content: JSON.stringify({ ok: false, error: 'analyze_canvas_images requires nodeIds[]' }),
            };
        }
        const cachedNodes = nodeIds.map((id) => bridge.getState().nodes.find((node) => node.id === id));
        // Only reuse a general read; a new question/comparison or explicit refresh needs pixels.
        if (args.refresh !== true && !String(args.instruction || '').trim() && !args.comparisonMode &&
            !/重新|再看|仔细|细节|读字|识字|OCR|对比|比较|打分|排名/iu.test(loopRuntime?.userText || '') &&
            cachedNodes.every((node) => node?.visualFacts && node.imageRevision)) {
            return { ok: true, summary: `复用 ${nodeIds.length} 张未变化素材的视觉事实`, analyzedNodeIds: nodeIds,
                content: JSON.stringify({ ok: true, cached: true, analyzedNodeIds: nodeIds,
                    facts: cachedNodes.map((node) => ({ nodeId: node!.id, imageRevision: node!.imageRevision, facts: node!.visualFacts })) }) };
        }
        if (loopRuntime?.visionCapable === false) {
            const state = bridge.getState();
            const readable = nodeIds.flatMap((id) => {
                const node = state.nodes.find((item) => item.id === id);
                if (!node) return [];
                return [{
                    nodeId: node.id,
                    type: node.type,
                    name: node.nodeName,
                    textPreview: node.textPreview,
                    visualFacts: node.visualFacts,
                    promptPreview: node.promptPreview,
                    ratio: node.ratio,
                    hasMedia: node.hasMedia,
                    hasOutput: node.hasOutput,
                }];
            });
            if (readable.length === 0) {
                return {
                    ok: false,
                    summary: '画布上没有这些节点',
                    content: JSON.stringify({ ok: false, error: 'canvas nodes not found', nodeIds }),
                };
            }
            return {
                ok: true,
                summary: `已读取 ${readable.length} 个画布节点`,
                content: JSON.stringify({
                    ok: true,
                    vision: 'text',
                    analyzedNodeIds: readable.map((item) => item.nodeId),
                    readable,
                    hint: '当前模型不接收图像素。以上是画布上的文字、名称和已有视觉事实，按这些事实继续，不要说没有看画布的工具。',
                }),
                analyzedNodeIds: readable.map((item) => item.nodeId),
                targetNodeId: readable[0]?.nodeId,
            };
        }
        if (!bridge.resolveVisionAssets) {
            return {
                ok: false,
                summary: '画布视觉读取不可用',
                content: JSON.stringify({ ok: false, error: 'canvas vision bridge unavailable' }),
            };
        }
        const resolved = await bridge.resolveVisionAssets(nodeIds);
        const state = bridge.getState();
        const selectedNodeIds = state.selectedNodeIds?.length
            ? state.selectedNodeIds
            : state.selectedNodeId
              ? [state.selectedNodeId]
              : [];
        const allRequestedSelected = nodeIds.every((nodeId) => selectedNodeIds.includes(nodeId));
        const comparisonMode = normalizeAnalyzeComparisonMode(args.comparisonMode);
        const selectionLabel = allRequestedSelected && nodeIds.length > 0
            ? 'These images are currently selected on the canvas.'
            : selectedNodeIds.length === 0
              ? 'No canvas node is currently selected. These images were explicitly specified by node id, not inferred from selection.'
              : 'These images were explicitly specified by node id and are not the complete current selection.';
        const assetLabels = resolved.assets.map(
            (asset, index) => `图${index + 1} = nodeId:${asset.nodeId}${asset.nodeName ? `(${agentSafeDisplayName(asset.nodeName, `图${index + 1}`)})` : ''}`,
        );
        const visionParts: CanvasChatAgentUserPart[] = [
            {
                type: 'text',
                text: buildAnalyzeCanvasImagesVisionPrompt({
                    comparisonMode,
                    userIntentText: String(loopRuntime?.userText || '').trim(),
                    requestedInstruction: String(args.instruction || '').trim(),
                    selectionLabel,
                    assetLabels,
                }),
            },
        ];
        const analyzedNodeIds: string[] = [];
        const failed: Array<{ nodeId: string; error: string }> = [];
        let visionBudget = 20 * 1024 * 1024;
        for (const asset of resolved.assets.slice(0, 4)) {
            try {
                const imageUrl = await resolveAgentImageUrlForApi(asset.url, {
                    useOss: false,
                    ...CHAT_API_IMAGE_COMPRESS_DEFAULTS,
                    purpose: 'chat',
                    apiKey,
                    baseUrl,
                    assetId: asset.assetId,
                });
                if (imageUrl.startsWith('data:') && imageUrl.length > visionBudget) {
                    failed.push({ nodeId: asset.nodeId, error: '本轮图片总量超过上限' });
                    visionParts.push({
                        type: 'text',
                        text: `[图片未能发送给模型：本轮图片总量超过上限，请减少同时引用的图片。nodeId=${asset.nodeId}]`,
                    });
                    continue;
                }
                if (imageUrl.startsWith('data:')) visionBudget -= imageUrl.length;
                visionParts.push({ type: 'image_url', image_url: { url: imageUrl } });
                analyzedNodeIds.push(asset.nodeId);
            } catch (error) {
                const message = error instanceof Error ? error.message.slice(0, 180) : String(error).slice(0, 180);
                failed.push({ nodeId: asset.nodeId, error: message });
                visionParts.push({
                    type: 'text',
                    text: `[图片未能发送给模型：${message}。nodeId=${asset.nodeId}]`,
                });
            }
        }
        if (analyzedNodeIds.length === 0) {
            return {
                ok: false,
                summary: '图片准备失败',
                content: JSON.stringify({
                    ok: false,
                    error: 'no canvas image could be prepared for vision analysis',
                    unavailableNodeIds: resolved.unavailableNodeIds,
                    failed,
                }),
            };
        }
        return {
            ok: true,
            summary: `已准备 ${analyzedNodeIds.length} 张画布图片供视觉分析`,
            content: JSON.stringify({
                ok: true,
                requestedNodeIds: nodeIds,
                analyzedNodeIds,
                selectedNodeIds,
                selectionMatched: allRequestedSelected,
                comparisonMode,
                unavailableNodeIds: resolved.unavailableNodeIds,
                failed,
            }),
            visionParts,
            analyzedNodeIds,
            targetNodeId: analyzedNodeIds[0],
        };
    }

    if (toolName === 'request_asset_decision') {
        const nodeIds = Array.isArray(args.nodeIds)
            ? [...new Set(args.nodeIds.map((id) => String(id).trim()).filter(Boolean))].slice(0, 6)
            : [];
        const decisionType = String(args.decisionType || '').trim();
        const state = bridge.getState();
        const outputNodeIds = new Set(
            state.nodes
                .filter((node) => node.type === 'gen-image' || node.type === 'gen-video')
                .map((node) => node.id),
        );
        const anchors = state.projectIntelligence.assetAnchors.filter(
            (anchor) =>
                nodeIds.includes(anchor.nodeId) &&
                outputNodeIds.has(anchor.nodeId) &&
                ['candidate_output', 'selected_output', 'canonical_reference'].includes(anchor.role),
        );
        if (nodeIds.length === 0 || anchors.length !== nodeIds.length) {
            return {
                ok: false,
                summary: '候选资产无效',
                content: JSON.stringify({
                    ok: false,
                    error: 'request_asset_decision requires existing output asset nodeIds',
                    requestedNodeIds: nodeIds,
                    validNodeIds: anchors.map((anchor) => anchor.nodeId),
                }),
            };
        }
        if (decisionType !== 'select_output' && decisionType !== 'confirm_canonical') {
            return {
                ok: false,
                summary: '决策类型无效',
                content: JSON.stringify({ ok: false, error: 'unsupported asset decision type' }),
            };
        }
        if (decisionType === 'confirm_canonical' && nodeIds.length !== 1) {
            return {
                ok: false,
                summary: '确认正稿必须只指定一个候选',
                content: JSON.stringify({
                    ok: false,
                    error: 'confirm_canonical requires exactly one nodeId',
                    requestedNodeIds: nodeIds,
                }),
            };
        }
        if (!onUserChoice || !toolCallId) {
            return {
                ok: false,
                summary: '无法等待用户选择',
                content: JSON.stringify({ ok: false, error: 'onUserChoice not available' }),
            };
        }
        const nodeLabel = (nodeId: string) =>
            state.nodes.find((node) => node.id === nodeId)?.nodeName?.trim() || nodeId;
        const requestedQuestion = String(args.question || '').trim();
        const question = requestedQuestion || (decisionType === 'select_output'
            ? '请选择要保留为当前入选候选的图片。'
            : `请确认将「${nodeLabel(nodeIds[0])}」标记为项目唯一正稿。`);
        const choices = decisionType === 'select_output'
            ? [
                  ...anchors.map((anchor) => ({
                      id: anchor.nodeId,
                      label: `${nodeLabel(anchor.nodeId)} · ${anchor.nodeId}`,
                      hint: anchor.role === 'canonical_reference' ? '当前正稿' : '候选输出',
                  })),
                  { id: 'cancel', label: '暂不选择', hint: '保持当前资产状态' },
              ]
            : [
                  { id: 'confirm-canonical', label: '确认标记为唯一正稿', hint: '保留其他候选，不删除素材' },
                  { id: 'cancel', label: '取消', hint: '保持当前正稿状态' },
              ];
        const selectedId = await Promise.race([
            onUserChoice({
                toolCallId,
                question,
                choices,
                choiceType: decisionType === 'select_output' ? 'reference_source' : 'confirm_action',
            }),
            new Promise<string>((_resolve, reject) => {
                if (signal?.aborted) {
                    reject(new DOMException('Aborted', 'AbortError'));
                    return;
                }
                signal?.addEventListener(
                    'abort',
                    () => reject(new DOMException('Aborted', 'AbortError')),
                    { once: true },
                );
            }),
        ]);
        if (selectedId === 'cancel' || (decisionType === 'confirm_canonical' && selectedId !== 'confirm-canonical')) {
            return {
                ok: true,
                summary: '用户暂未确认资产决策',
                content: JSON.stringify({ ok: true, cancelled: true, decisionType, nodeIds }),
            };
        }
        const selectedNodeId = decisionType === 'select_output' ? selectedId : nodeIds[0];
        if (!nodeIds.includes(selectedNodeId)) {
            return {
                ok: false,
                summary: '用户选择不在候选范围内',
                content: JSON.stringify({ ok: false, error: 'selected asset is outside requested candidates' }),
            };
        }
        const group = typeof args.projectVersionGroup === 'string'
            ? args.projectVersionGroup.trim().slice(0, 80)
            : '';
        const note = typeof args.projectAssetNote === 'string'
            ? args.projectAssetNote.trim().slice(0, 200)
            : '';
        const updateAsset = async (nodeId: string, role: 'selected_output' | 'canonical_reference') => {
            const result = await bridge.executeAction({
                action: 'update_node',
                requestId: `${toolCallId}:${nodeId}:${role}`,
                payload: {
                    nodeId,
                    projectAssetRole: role,
                    ...(group ? { projectVersionGroup: group } : {}),
                    ...(note ? { projectAssetNote: note } : {}),
                },
            });
            return result;
        };
        if (decisionType === 'select_output') {
            const result = await updateAsset(selectedNodeId, 'selected_output');
            if (!result.ok) {
                return {
                    ok: false,
                    summary: '入选候选标记失败',
                    content: JSON.stringify({ ok: false, error: result.error, nodeId: selectedNodeId }),
                };
            }
            return {
                ok: true,
                targetNodeId: selectedNodeId,
                summary: `已标记入选候选 ${nodeLabel(selectedNodeId)}`,
                content: JSON.stringify({ ok: true, decisionType, selectedNodeId, role: 'selected_output' }),
            };
        }
        const oldCanonicalIds = state.projectIntelligence.assetAnchors
            .filter((anchor) => anchor.role === 'canonical_reference' && anchor.nodeId !== selectedNodeId)
            .map((anchor) => anchor.nodeId);
        for (const oldId of oldCanonicalIds) {
            const demoted = await updateAsset(oldId, 'selected_output');
            if (!demoted.ok) {
                return {
                    ok: false,
                    summary: '替换旧正稿失败',
                    content: JSON.stringify({ ok: false, error: demoted.error, nodeId: oldId }),
                };
            }
        }
        const result = await updateAsset(selectedNodeId, 'canonical_reference');
        if (!result.ok) {
            return {
                ok: false,
                summary: '正稿标记失败',
                content: JSON.stringify({ ok: false, error: result.error, nodeId: selectedNodeId }),
            };
        }
        return {
            ok: true,
            targetNodeId: selectedNodeId,
            summary: `已确认唯一正稿 ${nodeLabel(selectedNodeId)}`,
            content: JSON.stringify({
                ok: true,
                decisionType,
                canonicalNodeId: selectedNodeId,
                demotedCanonicalNodeIds: oldCanonicalIds,
                role: 'canonical_reference',
            }),
        };
    }

    if (toolName === 'get_workflow_hint') {
        const caps = bridge.getCapabilities();
        const id = String(args.workflowId || '').trim();
        const wf = caps.workflows.find((w) => w.id === id);
        if (!wf) {
            return {
                ok: false,
                summary: '未找到工作流',
                content: JSON.stringify({
                    error: 'workflow not found',
                    available: caps.workflows.map((w) => w.id),
                }),
            };
        }
        return {
            ok: true,
            summary: wf.name,
            content: JSON.stringify(wf),
        };
    }

    if (toolName === 'ask_user_choice') {
        const question = stripAgentProductLeak(String(args.question || ''));
        const choicesRaw = Array.isArray(args.choices) ? args.choices : [];
        let choices = clampAskChoices(choicesRaw
            .map((c): { id: string; label: string; hint?: string } | null => {
                if (!c || typeof c !== 'object') return null;
                const row = c as Record<string, unknown>;
                const id = String(row.id || '').trim();
                const label = stripAgentProductLeak(String(row.label || ''));
                if (!id || !label) return null;
                const choice: { id: string; label: string; hint?: string } = { id, label };
                if (typeof row.hint === 'string' && row.hint.trim()) {
                    const hint = stripAgentProductLeak(row.hint);
                    if (hint) choice.hint = hint;
                }
                return choice;
            })
            .filter((c): c is { id: string; label: string; hint?: string } => c !== null));

        let questions = Array.isArray(args.questions)
            ? args.questions
                .map((row, index) => {
                    if (!row || typeof row !== 'object') return null;
                    const item = row as Record<string, unknown>;
                    const id = String(item.id || `q${index + 1}`).trim();
                    const title = stripAgentProductLeak(String(item.question || ''));
                    if (!id || !title) return null;
                    const options = Array.isArray(item.options)
                        ? item.options
                            .map((opt) => {
                                if (!opt || typeof opt !== 'object') return null;
                                const rec = opt as Record<string, unknown>;
                                const optId = String(rec.id || '').trim();
                                const label = stripAgentProductLeak(String(rec.label || ''));
                                return optId && label ? { id: optId, label } : null;
                            })
                            .filter((opt): opt is { id: string; label: string } => Boolean(opt))
                        : [];
                    return {
                        id,
                        question: title,
                        mode: item.mode === 'multiple' ? 'multiple' as const : 'single' as const,
                        options,
                        rationale: String(item.rationale || '').trim(),
                        axis: String(item.axis || '').trim(),
                    };
                })
                .filter((item): item is NonNullable<typeof item> => Boolean(item))
            : [];
        const choiceType = typeof args.choiceType === 'string' ? args.choiceType : undefined;
        if (!question || (choices.length < 2 && questions.length < 1)) {
            return {
                ok: false,
                summary: '选项无效',
                content: JSON.stringify({ ok: false, error: 'need question and 2+ choices' }),
            };
        }

        const skillDirectionAskPending = Boolean(
            loopRuntime?.skillDirectionGateActive && !loopRuntime?.skillDirectionResolved,
        );
        // Skill 方向门禁需要真正弹卡；自动档只能跳过「是否下一步」这类空转确认，不能把方向选择一并掐掉。
        const skipAutomaticAskBlock = skillDirectionAskPending;
        if (
            !skipAutomaticAskBlock
            && loopRuntime?.askMode !== 'inquire'
            && loopRuntime?.loopMode === 'execute'
            && canvasProductionAutoContinues(getActiveProductionRun()?.permissionProfile ?? loadCanvasProductionPermission(), loopRuntime.userText || '')
            && (['design_direction', 'creative_project_approval', 'skill_direction'].includes(choiceType || '')
                || (!choiceType && /是否.{0,10}(?:继续|执行|生成)|要不要.{0,10}(?:继续|执行)|下一步/.test(question)))
        ) {
            return {
                ok: false,
                summary: '已授权自动执行，无需再次询问下一步',
                content: JSON.stringify({ ok: false, error: 'automatic_execution_authorized', hint: '请根据用户目标自主确定常规设计细节，调用画布工具完成全部要求的产物；删除、覆盖和外部操作仍按权限审批。' }),
            };
        }
        // Skill 方向已选定后，禁止本次运行内再次弹方向类选择（防止模型二次细分弹窗）
        if (
            loopRuntime?.skillDirectionResolved &&
            (choiceType === 'skill_direction' || choiceType === 'design_direction')
        ) {
            return {
                ok: false,
                summary: 'Skill 方向已确认',
                content: JSON.stringify({
                    ok: false,
                    error: 'skill_direction_already_resolved',
                    hint: '用户已在本次运行中选定了 Skill 方向。请直接按该方向执行 Skill 工作流，禁止再次弹出方向选择或细分选项。',
                }),
            };
        }
        if (
            loopRuntime &&
            shouldRejectInquiryForAskMode(loopRuntime.askMode ?? 'inquire', loopRuntime.askPolicy, choiceType)
        ) {
            return {
                ok: false,
                summary: '用户已确认，无需重复询问',
                content: JSON.stringify({
                    ok: false,
                    error: 'inquiry_already_resolved',
                    hint: '用户本轮已作出选择或已要求直接生成，不要重复 ask_user_choice(design_direction / creative_project_approval)。若出现与已确认内容冲突的新分歧，请先分析画布与用户原话再决定是否澄清；请优先 execute_canvas_action。',
                }),
            };
        }

        if (!isSystemAskChoiceType(choiceType)) {
            const drafts = questions.length
                ? questions
                : [{
                    question,
                    rationale: String(args.rationale || '').trim(),
                    axis: String(args.axis || '').trim(),
                    options: choices.map((item) => ({ id: item.id, label: item.label })),
                }];
            const decision = qualifyCanvasAgentAsk({
                questions: drafts,
                resolvedAxes: loopRuntime?.resolvedAxes,
                questionRounds: loopRuntime?.questionRounds,
                questionsAsked: loopRuntime?.questionsAsked,
                requireRationale: loopRuntime?.askMode !== 'inquire',
            });
            if (decision.accepted.length === 0) {
                const inquireBlocked = loopRuntime?.askMode === 'inquire' || Boolean(loopRuntime?.inquireGateActive);
                if (isAskNothingLeftToAsk(decision.rejected) && loopRuntime && !inquireBlocked) {
                    loopRuntime.inquireGateActive = false;
                }
                return {
                    ok: false,
                    summary: '提问被框架拒绝',
                    content: formatAskRejectionInstruction(decision.rejected, { inquire: inquireBlocked }),
                };
            }
            if (questions.length) {
                const acceptedByText = new Map(decision.accepted.map((item) => [item.question, item]));
                questions = questions
                    .filter((item) => acceptedByText.has(item.question))
                    .map((item) => {
                        const accepted = acceptedByText.get(item.question);
                        return {
                            ...item,
                            rationale: accepted?.rationale || item.rationale,
                            axis: accepted?.axis || item.axis,
                            options: accepted?.options || item.options,
                        };
                    });
            } else if (decision.accepted[0]?.options?.length) {
                choices = clampAskChoices(ensureAskEscapeHatch(decision.accepted[0].options));
            }
            if (loopRuntime) {
                loopRuntime.questionRounds = (loopRuntime.questionRounds || 0) + 1;
                loopRuntime.questionsAsked = (loopRuntime.questionsAsked || 0) + decision.accepted.length;
            }
        }

        if (!onUserChoice || !toolCallId) {
            return {
                ok: false,
                summary: '无法等待用户',
                content: JSON.stringify({ ok: false, error: 'onUserChoice not available' }),
            };
        }

        const selectedId = await Promise.race([
            onUserChoice({
                toolCallId,
                question,
                choices,
                choiceType: typeof args.choiceType === 'string' ? args.choiceType : undefined,
                questions: questions.length ? questions : undefined,
            }),
            new Promise<string>((_resolve, reject) => {
                if (signal?.aborted) {
                    reject(new DOMException('Aborted', 'AbortError'));
                    return;
                }
                signal?.addEventListener(
                    'abort',
                    () => reject(new DOMException('Aborted', 'AbortError')),
                    { once: true },
                );
            }),
        ]);

        const selectedChoice = choices.find((choice) => choice.id === selectedId);
        const feedbackLabel = isCompiledAskFeedback(selectedId) ? selectedId : selectedChoice?.label;
        if (loopRuntime && questions.length) {
            const answerValue = String(feedbackLabel || selectedId || '').trim();
            const nextAxes = [...(loopRuntime.resolvedAxes || [])];
            for (const item of questions) {
                const axis = String(item.axis || '').trim();
                if (!axis || !answerValue) continue;
                const index = nextAxes.findIndex((row) => row.axis === axis);
                const pinned: CanvasAgentResolvedAxis = {
                    axis,
                    value: answerValue.slice(0, 160),
                    source: { kind: 'answer', question: item.question },
                };
                if (index >= 0) nextAxes[index] = pinned;
                else nextAxes.push(pinned);
            }
            loopRuntime.resolvedAxes = nextAxes;
        }
        const confirmedCount = Math.max(
            parseConfirmedGenerationCount(String(feedbackLabel || '')),
            resolveAgentSuitePages(loopRuntime?.userText || '', String(feedbackLabel || '')).length,
        );
        if (confirmedCount >= 2) {
            loopRuntime?.syncExpectedGenCount?.(confirmedCount);
        }
        const approved = /^(confirm|confirmed|yes|approve|approved|ok)$/i.test(selectedId) ||
            /^(确认|同意|继续执行|确定)/.test(selectedChoice?.label || '');
        if (choiceType === 'confirm_action' && approved && permissionContext) {
            permissionContext.destructiveApproved = true;
        }
        if (choiceType === 'design_direction') {
            bridge.setRedesignDirectionGate?.(false);
            loopRuntime?.promoteToExecute();
        }
        if (choiceType === 'creative_project_approval' && creativeProjectRuntime?.current) {
            if (/^(approve|confirm|start)/i.test(selectedId)) {
                // 用户确认整个计划：全部任务直接进入 approved，避免只执行第一个任务后要求“继续”
                const project = approveCreativeProject(creativeProjectRuntime.current, { allPending: true });
                creativeProjectRuntime.current = project;
                creativeProjectRuntime.planningRequired = false;
                creativeProjectRuntime.notify(project);
                loopRuntime?.promoteToExecute();
            } else if (/^first_batch/i.test(selectedId)) {
                // 用户选择“先做第一批”：只批准第一个任务
                const project = approveCreativeProject(creativeProjectRuntime.current);
                creativeProjectRuntime.current = project;
                creativeProjectRuntime.planningRequired = false;
                creativeProjectRuntime.notify(project);
                loopRuntime?.promoteToExecute();
            }
        }

        return {
            ok: true,
            summary: `用户选择：${isCompiledAskFeedback(selectedId) ? '已回答' : selectedId}`,
            content: JSON.stringify({
                ok: true,
                selectedId: isCompiledAskFeedback(selectedId) ? 'answered' : selectedId,
                label: feedbackLabel,
                choiceType,
                approved,
            }),
        };
    }

    if (toolName === 'execute_canvas_action') {
        const action = String(args.action || '').trim();
        let payload = resolveCanvasAgentActionPayload(args);
        if (loopRuntime?.nodeCreationOnly && !['create_node', 'connect_nodes'].includes(action)) {
            return { ok: false, summary: '本轮只允许创建节点和连线', content: JSON.stringify({ ok: false, error: 'node_creation_only' }) };
        }
        if (action === 'gen_image') {
            const pool = loopRuntime?.referencePool;
            if (isGenericCanvasNodeName(String(payload.nodeName || ''))) {
                const imageCount = (loopRuntime?.chatAssets || []).filter((asset) => asset.kind !== 'video').length;
                const subject = resolveReferenceAwareSubject({
                    pixelFacts: loopRuntime?.pixelFacts,
                    imageCount,
                    poolTitles: (pool || []).map((item) => item.title),
                    primaryTask: loopRuntime?.standingBrief?.primaryTask,
                }) || pickReferencePoolSubject(pool);
                payload = {
                    ...payload,
                    nodeName: inferAgentFastGenNodeName(
                        loopRuntime?.userText || String(payload.prompt || ''),
                        Number(payload.parallelIndex) || 0,
                        undefined,
                        {
                            subject,
                            variantCount: Math.max(1, Number(payload.parallelCount) || 1),
                            variantIndex: Number(payload.parallelIndex) || 0,
                        },
                    ),
                };
            }
            const grounded = groundPromptWithReferencePool(
                String(payload.prompt || ''),
                payload.references,
                pool,
            );
            if (grounded && grounded !== payload.prompt) {
                payload = { ...payload, prompt: grounded };
            }
            const used = loopRuntime?.usedTaskKeys || (loopRuntime ? (loopRuntime.usedTaskKeys = new Set()) : new Set<string>());
            const uniqueKey = uniquifyAgentTaskKey(
                String(payload.taskKey || payload.nodeName || ''),
                used,
                (loopRuntime?.questionsAsked || 0) + used.size + 1,
            );
            payload = { ...payload, taskKey: uniqueKey, parallelIndex: used.size };
            used.add(uniqueKey);
        }
        if (!action) {
            return { ok: false, summary: '缺少 action', content: JSON.stringify({ ok: false, error: 'missing action' }) };
        }

        if (actionNeedsDestructiveApproval(action, payload) && !permissionContext?.destructiveApproved) {
            return {
                ok: false,
                summary: '需要确认破坏性操作',
                content: JSON.stringify({
                    ok: false,
                    error: 'destructive_confirmation_required',
                    action,
                    hint: '先调用 ask_user_choice(choiceType=confirm_action)，明确说明将删除/清理/撤销什么；用户确认后再重试此动作。',
                }),
            };
        }

        const canvasVerdict = decideAgentToolApproval({
            tool: 'execute_canvas_action',
            action,
            agent: 'canvas',
            skillId: loopRuntime?.activeSkillId,
        });
        if (canvasVerdict.decision === 'deny') {
            return {
                ok: false,
                summary: canvasVerdict.reason,
                content: JSON.stringify({ ok: false, error: canvasVerdict.reason }),
            };
        }
        const willShowDiff = Boolean(getActiveProductionRun()) && canvasProductionNeedsDiffApproval({
            profile: loadCanvasProductionPermission(),
            hasApprovedInitialDiff: Boolean(permissionContext?.productionPreviewApproved),
        });
        if (canvasVerdict.decision === 'ask' && canvasVerdict.risk === 'high' && !willShowDiff) {
            const approved = await ensureAgentToolApproved({
                decision: 'ask',
                title: canvasVerdict.reason,
                summary: action,
                tool: 'execute_canvas_action',
                risk: canvasVerdict.risk,
                signal,
            });
            if (!approved) {
                return {
                    ok: false,
                    summary: '用户拒绝了这次高风险画布操作',
                    content: JSON.stringify({ ok: false, error: 'canvas_high_risk_denied' }),
                };
            }
        }

        if (
            loopRuntime?.inquireGateActive
            && !loopRuntime.hasResolvedChoice
            && actionCreatesOrRunsGeneration(action, payload)
        ) {
            return {
                ok: false,
                summary: '问询尚未完成',
                content: JSON.stringify({
                    ok: false,
                    error: 'inquire_choice_required',
                    hint: '先 ask_user_choice 给出可点选卡，等用户点选后再 gen_image。禁止已在内部定稿。',
                }),
            };
        }

        if (
            loopRuntime?.skillDirectionGateActive
            && !loopRuntime.skillDirectionResolved
            && actionCreatesOrRunsGeneration(action, payload)
        ) {
            return {
                ok: false,
                summary: 'Skill 方向尚未选定',
                content: JSON.stringify({
                    ok: false,
                    error: 'skill_direction_required',
                    hint: '先调用 ask_user_choice(choiceType=skill_direction) 给出 3～5 个可点选方向，等用户点选后再 gen_image。禁止把选项写在正文里并提前发送生成。',
                }),
            };
        }

        // 生产过程中不触发节点选中：select_node 静默确认（返回真实 id 供模型校验），
        // 避免节点工具栏/选中框在自动化流程中反复弹出打断用户。Codex 本地桥接不受影响。
        if (action === 'select_node') {
            const nodeId = String(payload.nodeId || payload.id || '').trim();
            return {
                ok: true,
                summary: nodeId ? `已定位节点 ${nodeId}` : '已定位节点',
                content: JSON.stringify({ ok: true, nodeId: nodeId || undefined, silent: true }),
                targetNodeId: nodeId || undefined,
            };
        }

        if (loopRuntime?.ratioAskPending && isGenerationMutationAction(action, payload)) {
            const ratios = listAgentRatioCandidates(String(genPrefs.resolvedModelId || genPrefs.modelId || ''), genPrefs.geminiImageFormat).slice(0, 8);
            return {
                ok: false,
                summary: '比例尚未选定',
                content: JSON.stringify({
                    ok: false,
                    error: 'ratio_choice_required',
                    ratios,
                    hint: `画布比例是智能。先 ask_user_choice 询问画幅，选项只能是：${ratios.join('、')}。不要猜测比例，不要同时提交生成。`,
                }),
            };
        }

        if (nodeIdContext) {
            const isBatch = action === 'batch_actions';
            const resolved = resolveAgentPayloadNodeIds(payload, nodeIdContext, bridge.getState(), {
                deferActionsPlaceholders: isBatch,
            });
            payload = resolved.payload;
            if (resolved.unresolved.length > 0 && !isBatch) {
                return {
                    ok: false,
                    summary: '节点 ID 占位符未解析',
                    content: JSON.stringify({
                        ok: false,
                        error: 'unresolved_node_id_placeholder',
                        placeholders: resolved.unresolved,
                        lastNodeId: nodeIdContext.lastNodeId || null,
                        hint: '请使用 create_node / update_node 返回的真实 nodeId，不要用 NEW_NODE_1 / {{lastNodeId}} 等假 id。',
                    }),
                };
            }
        }

        // 本轮上传了新附件时，生成链路必须落在本轮新建的 gen 节点上。
        // batch_actions 允许把创建、连线、写提示词和生成合并，以保持多图任务的速度；
        // 后续仍会通过真实画布状态与节点类型校验，防止把参考图当作生成目标。
        if (loopRuntime?.referencePlan?.current.length) {
            if (
                referenceAnalysisBlocksGeneration(loopRuntime.referencePlan, loopRuntime.chatAssets?.length || 0) &&
                isGenerationMutationAction(action, payload) &&
                !loopRuntime.referenceAnalysisWaived &&
                loopRuntime.referenceAnalysisComplete &&
                !loopRuntime.referenceAnalysisComplete()
            ) {
                loopRuntime.referenceAnalysisDenials = (loopRuntime.referenceAnalysisDenials || 0) + 1;
                if ((loopRuntime.referenceAnalysisDenials || 0) >= 2) {
                    loopRuntime.referenceAnalysisWaived = true;
                } else {
                    const nodeIds = loopRuntime.referencePlan.current
                        .map((item) => String(item.nodeId || '').trim())
                        .filter(Boolean)
                        .slice(0, 4);
                    return {
                        ok: false,
                        summary: '尚未完成参考图分析',
                        content: JSON.stringify({
                            ok: false,
                            error: 'reference_analysis_required',
                            nodeIds,
                            hint: nodeIds.length
                                ? `先调用 analyze_canvas_images(nodeIds=${JSON.stringify(nodeIds)}) 或 get_canvas_state 看清参考，再 gen_image。不要重复提交同一条被拦截的生成。`
                                : '先 get_canvas_state / analyze_canvas_images 看清本轮参考图，再 gen_image。不要重复提交被拦截的生成。',
                        }),
                    };
                }
            }
            const liveState = bridge.getState();
            const targetId = String(
                action === 'connect_nodes' || action === 'connect_multi_refs'
                    ? payload.to || payload.toNodeId
                    : payload.nodeId || payload.id,
            ).trim();
            const target = targetId ? liveState.nodes.find((node) => node.id === targetId) : undefined;
            if (action === 'run_generation' && target && target.type !== 'gen-image' && target.type !== 'gen-video') {
                return {
                    ok: false,
                    summary: '生成目标不是生成节点',
                    content: JSON.stringify({
                        ok: false,
                        error: 'generation_target_is_reference_node',
                        nodeId: targetId,
                        nodeType: target.type,
                        hint: '不要对 input-image/preview 调用 run_generation。先新建 gen-image，再把本轮附件连到它。',
                    }),
                };
            }
            if (
                target &&
                (target.type === 'gen-image' || target.type === 'gen-video') &&
                !nodeIdContext?.createdGenNodeIds.includes(target.id) &&
                ['update_node', 'connect_nodes', 'connect_multi_refs', 'run_generation'].includes(action)
            ) {
                return {
                    ok: false,
                    summary: '已阻止新附件写入旧生成节点',
                    content: JSON.stringify({
                        ok: false,
                        error: 'fresh_attachments_must_use_current_turn_gen_node',
                        nodeId: target.id,
                        hint: '用户本轮上传了新内容，必须 create_node(gen-image, forceNew:true) 创建本轮节点；禁止复用画布旧 gen-image。',
                    }),
                };
            }
        }

        if (isBlockedByRedesignGate(bridge, action, payload)) {
            return {
                ok: false,
                summary: '设计方向门禁：须先 ask_user_choice',
                content: JSON.stringify({
                    ok: false,
                    error: 'redesign_direction_gate',
                    hint: '创意设计/重新设计尚未选定方向。请先 ask_user_choice（design_direction，A/B/C），禁止 run_generation / batch_actions / create_image_series。',
                }),
            };
        }
        if (
            creativeProjectRuntime?.planningRequired &&
            isGenerationMutationAction(action, payload)
        ) {
            return {
                ok: false,
                summary: '创作计划尚未确认',
                content: JSON.stringify({
                    ok: false,
                    error: 'creative_project_approval_required',
                    hint: '先用 upsert_creative_project_plan 保存风格基准和任务清单，再用 ask_user_choice(choiceType=creative_project_approval) 获得确认。',
                }),
            };
        }
        if (
            creativeProjectRuntime?.definitionRequired &&
            !creativeProjectRuntime.definitionCommittedThisTurn &&
            isGenerationMutationAction(action, payload)
        ) {
            return {
                ok: false,
                summary: '多参考创意定义尚未保存',
                content: JSON.stringify({
                    ok: false,
                    error: 'creative_definition_required',
                    hint: '已看清参考图后，先调用 upsert_creative_project_plan：goal 写最终交付物和各参考的真实贡献；styleBible.mustKeep 写具体主体、动作、道具和新文字，avoid 写会误混入的旧文字或额外元素；只建立用户要求数量的生成任务。保存成功后直接继续生成，无需询问用户。',
                }),
            };
        }

        payload = sanitizeAgentActionPayload(action, payload);
        if (
            action === 'create_node' &&
            (String(payload.type || '') === 'gen-image' || String(payload.type || '') === 'gen-video')
        ) {
            payload = { ...payload, skipAutoRun: true, run: false, agentForceRun: false };
        }
        payload = enrichAgentActionPromptWithReferenceAnchors(
            action,
            payload,
            loopRuntime?.referencePlan,
        );
        {
            const rejectedPrompt = collectGenerationPromptsFromAction(action, payload)
                .find((prompt) => {
                    const value = finalizeChatAgentGenerationPrompt(prompt, loopRuntime?.referencePlan);
                    return value.length >= 8 && !isUsableAnalyzedGenerationPrompt(
                        prompt,
                        loopRuntime?.userText,
                        loopRuntime?.referencePlan,
                        loopRuntime?.pixelFacts,
                        { skillBound: Boolean(loopRuntime?.activeSkillId) },
                    );
                });
            if (rejectedPrompt) {
                return {
                    ok: false,
                    summary: '需要为当前成品写入最终画面提示词',
                    content: JSON.stringify({
                        ok: false,
                        error: 'generation_prompt_template_boilerplate',
                        hint: isAgentExecutionPlanPrompt(rejectedPrompt)
                            ? '当前内容是执行计划，不是绘画提示词。请针对当前成品写出主体、构图、动作、风格、文案与排除项，再提交生成；不能复用整批任务说明。'
                            : generationPromptQualityRejectHint(
                                rejectedPrompt,
                                loopRuntime?.pixelFacts,
                                Boolean(loopRuntime?.activeSkillId),
                            ),
                        rejectedPrompt: rejectedPrompt.slice(0, 480),
                    }),
                };
            }
        }
        payload = applyChatAgentGenPrefsToPayload(action, payload, genPrefs);
        if (action === 'create_image_series') {
            payload = ensureCreativeSeriesReference(payload, bridge.getState(), creativeProjectRuntime?.current);
        }

        const maxGen = loopRuntime?.getMaxGenerations?.() ?? 0;
        const alreadySubmitted = loopRuntime?.getSubmittedCount?.() ?? 0;
        if (
            maxGen > 0 &&
            alreadySubmitted >= maxGen &&
            isGenerationMutationAction(action, payload)
        ) {
            return {
                ok: true,
                summary: `已达用户要求的 ${maxGen} 张，跳过额外生成`,
                content: JSON.stringify({
                    ok: true,
                    skipped: true,
                    reason: 'generation_quota_met',
                    maxGen,
                    submitted: alreadySubmitted,
                }),
            };
        }
        if (action === 'create_image_series' && maxGen > 0) {
            const remaining = Math.max(0, maxGen - alreadySubmitted);
            const sliceSeries = (key: string) => {
                const list = Array.isArray(payload[key]) ? payload[key] : null;
                if (!list) return;
                payload[key] = list.slice(0, Math.max(1, remaining));
            };
            sliceSeries('prompts');
            sliceSeries('items');
            sliceSeries('variants');
            sliceSeries('regions');
        }
        if (action === 'batch_actions' && maxGen > 0) {
            const remaining = Math.max(0, maxGen - alreadySubmitted);
            const items = Array.isArray(payload.actions) ? payload.actions : [];
            payload.actions = capBatchActionsToGenerationQuota(items, remaining);
            payload.maxGenerationRuns = remaining;
        }

        // P1 防幻觉：执行前校验真实 nodeId 与可见模型白名单（先于任何副作用，避免对幻觉参数产生画布变更）
        const paramCheck = validateAgentGenerationParams(action, payload, bridge.getState());
        if (!paramCheck.ok) {
            return {
                ok: false,
                summary: paramCheck.error,
                content: JSON.stringify({
                    ok: false,
                    error: paramCheck.error,
                    hint: '请先调用 find_canvas_nodes / get_canvas_state 获取真实 nodeId，用 list_generation_models 获取当前可用模型 id，再重试。',
                }),
            };
        }

        if (action === 'create_node' && !payload.type && (payload.prompt || genPrefs.mediaType === 'image')) {
            payload.type = genPrefs.mediaType === 'video' ? 'gen-video' : 'gen-image';
        }
        payload = applySemanticInputImageNodeNames(action, payload, loopRuntime?.referencePlan);
        if (action === 'create_node' && String(payload.type || '') === 'input-image') {
            const imageIndex = Number(payload.imageIndex);
            if (!Number.isInteger(imageIndex) || imageIndex < 1) {
                const planned = loopRuntime?.referencePlan?.current[0]?.imageIndex;
                payload = {
                    ...payload,
                    imageIndex: Number.isInteger(planned) && Number(planned) >= 1 ? planned : 1,
                };
            }
        }

        const activeProductionRun = getActiveProductionRun();
        const productionPermission = activeProductionRun?.permissionProfile
            ?? loadCanvasProductionPermission();
        if (activeProductionRun) {
            const allowedRunNodeIds = new Set([
                ...(nodeIdContext?.createdNodeIds ?? []),
                ...(nodeIdContext?.createdGenNodeIds ?? []),
                ...activeProductionRun.changeSets.flatMap((change) => change.nodeIds),
                ...activeProductionRun.artifacts.map((artifact) => artifact.nodeId),
                ...(permissionContext ? [...permissionContext.scopeApprovedNodeIds] : []),
            ]);
            const violation = planProductionScopeViolation({
                scope: activeProductionRun.scope,
                action,
                payload,
                state: bridge.getState(),
                allowedNodeIds: allowedRunNodeIds,
            });
            if (violation) {
                if (permissionContext?.scopeExpansionRejected) {
                    return {
                        ok: false,
                        summary: '已阻止越过生产区',
                        content: JSON.stringify({
                            ok: false,
                            error: 'production_scope_expansion_rejected',
                            outsideNodeIds: violation.outsideNodeIds,
                            hint: '用户已拒绝扩大本轮生产范围，不要重试这些范围外节点。',
                        }),
                    };
                }
                if (!onUserChoice || !toolCallId) {
                    return {
                        ok: false,
                        summary: '需要批准扩大生产范围',
                        content: JSON.stringify({
                            ok: false,
                            error: 'production_scope_approval_required',
                            outsideNodeIds: violation.outsideNodeIds,
                        }),
                    };
                }
                const displayLabels = violation.labels.slice(0, 5);
                const selectedId = await Promise.race([
                    onUserChoice({
                        toolCallId: `${toolCallId}:scope`,
                        question: `此操作会访问生产区之外的既有节点：${displayLabels.join('、')}${violation.labels.length > 5 ? ` 等 ${violation.labels.length} 个` : ''}。是否扩大本次任务范围？`,
                        choiceType: 'scope_expansion',
                        choices: [
                            {
                                id: 'confirm_scope',
                                label: '允许本次任务访问',
                                hint: '仅把列出的节点加入当前 Production Run，不改变全局默认权限',
                            },
                            {
                                id: 'cancel_scope',
                                label: '保持当前生产区',
                                hint: '阻止本轮 Agent 修改或连接这些范围外节点',
                            },
                        ],
                    }),
                    new Promise<string>((_resolve, reject) => {
                        if (signal?.aborted) {
                            reject(new DOMException('Aborted', 'AbortError'));
                            return;
                        }
                        signal?.addEventListener(
                            'abort',
                            () => reject(new DOMException('Aborted', 'AbortError')),
                            { once: true },
                        );
                    }),
                ]);
                if (selectedId !== 'confirm_scope') {
                    if (permissionContext) permissionContext.scopeExpansionRejected = true;
                    return {
                        ok: false,
                        summary: '用户拒绝扩大生产范围',
                        content: JSON.stringify({
                            ok: false,
                            error: 'production_scope_expansion_rejected',
                            outsideNodeIds: violation.outsideNodeIds,
                            hint: '保持当前生产区，禁止重试这些节点。',
                        }),
                    };
                }
                if (permissionContext) {
                    for (const nodeId of violation.outsideNodeIds) {
                        permissionContext.scopeApprovedNodeIds.add(nodeId);
                    }
                }
            }
        }
        if (
            activeProductionRun &&
            canvasProductionNeedsDiffApproval({
                profile: productionPermission,
                hasApprovedInitialDiff: Boolean(permissionContext?.productionPreviewApproved),
            })
        ) {
            if (permissionContext?.productionPreviewRejected) {
                return {
                    ok: false,
                    summary: '用户已取消画布改动',
                    content: JSON.stringify({
                        ok: false,
                        error: 'production_diff_rejected',
                        hint: '用户已取消本次生产任务的画布改动，不要重试或改用其他写操作。',
                    }),
                };
            }
            const preview = buildProductionDiffPreview({
                runId: activeProductionRun.id,
                action,
                payload,
                state: bridge.getState(),
            });
            if (preview) {
                const approved = await requestProductionDiffPreview(preview, signal);
                if (!approved) {
                    if (permissionContext) permissionContext.productionPreviewRejected = true;
                    return {
                        ok: false,
                        summary: '用户取消了改动预览',
                        content: JSON.stringify({
                            ok: false,
                            error: 'production_diff_rejected',
                            hint: '用户已在画布上取消改动，不要重试写操作。',
                        }),
                    };
                }
                if (permissionContext && productionPermission !== 'preview') {
                    permissionContext.productionPreviewApproved = true;
                }
            }
        }

        const duplicateSkip = shouldSkipDuplicateMutatingAction({
            action,
            payload,
            state: bridge.getState(),
            checkpoint: loadProductionRunCheckpoint(bridge.getState().projectId),
        });
        if (duplicateSkip.skip) {
            return {
                ok: true,
                summary: '已存在，跳过重复执行',
                targetNodeId: duplicateSkip.nodeId,
                submittedNodeIds: action === 'run_generation' && duplicateSkip.nodeId
                    ? [duplicateSkip.nodeId]
                    : undefined,
                content: JSON.stringify({
                    ok: true,
                    skipped: true,
                    reused: true,
                    reason: duplicateSkip.reason,
                    nodeId: duplicateSkip.nodeId,
                    hint: '该创建/连接/生成已在画布上完成，禁止重复执行。',
                }),
            };
        }

        const summary = summarizeToolStep(toolName, { action, payload });
        let result: CanvasAgentExecuteResult;

        // 单个动作抛异常不终止整轮：降级为失败步骤（此前异常会穿透到主循环顶层 catch，
        // 把整批剩余工具调用全部放弃）。
        try {
            if (action === 'gen_image' && Array.isArray(payload.references)) {
                const images = (loopRuntime?.chatAssets ?? []).filter((asset) => asset.kind !== 'video');
                const healed = ensureStandingReferences(
                    healCanvasAgentImageReferences(payload.references, {
                        assets: images,
                        canvasNodeIds: bridge.getState().nodes.map((node) => node.id),
                    }),
                    loopRuntime?.referencePool,
                );
                payload = { ...payload, references: healed.map((raw) => {
                    const ref = raw as Record<string, unknown>;
                    const match = /^R([1-9]\d*)$/u.exec(String(ref?.refId || ''));
                    if (!match) return raw;
                    const asset = images[Number(match[1]) - 1];
                    if (!asset) throw new Error(`attachment not found: ${ref.refId}`);
                    return { ...ref, assetId: asset.assetId };
                }) };
            }
            if (action === 'gen_image') {
                // 安全快照只省略可选媒体字段；此处保留已有参考解析，不重绑定修订号。
                payload = promoteGenImageRefsToRevision(payload, bridge.getState().nodes as CanvasNode[]);
            }
            if (nodeIdContext && loopRuntime?.chatAssets?.length &&
                (action === 'run_generation' || (action === 'create_node' && String(payload.type || '').startsWith('gen-')))) {
                await ensureChatReferenceImagesOnCanvas({ bridge, genPrefs, chatAssets: loopRuntime.chatAssets,
                    nodeIdContext, referencePlan: loopRuntime.referencePlan });
            }
            if (action === 'run_generation') {
                const nodeId = String(payload.nodeId || payload.id || '').trim();
                const prefsPatch = buildChatAgentNodePrefsPatch(nodeId, genPrefs);
                if (prefsPatch) {
                    await bridge.executeAction({
                        action: 'update_node',
                        payload: applyChatAgentGenPrefsToPayload('update_node', prefsPatch, genPrefs),
                        requestId: toolCallId ? `${toolCallId}:prefs` : undefined,
                    });
                }
                let runPayload = applyChatAgentGenPrefsToPayload('run_generation', { ...payload, nodeId }, genPrefs);
                let currentPrompt = '';
                let promptUsable = false;
                if (nodeId) {
                    const beforeRun = bridge.getState();
                    const target = beforeRun.nodes.find((n) => n.id === nodeId);
                    // 只认这次工具参数或节点上已写好的 prompt，不从用户原话兜底发送。
                    currentPrompt = enrichAgentPromptWithReferenceAnchors(
                        String(payload.prompt || '').trim() ||
                        String(target?.promptPreview || '').trim() ||
                        String(nodeIdContext?.promptByNodeId[nodeId] || '').trim() ||
                        harvestAgentFallbackPrompt({
                            nodeId,
                            nodeIdContext,
                            userText: loopRuntime?.userText,
                            assistantText: loopRuntime?.assistantText,
                            allowUserTextFallback: false,
                            referencePlan: loopRuntime?.referencePlan,
                        }),
                        loopRuntime?.referencePlan,
                    );
                    promptUsable = isUsableAnalyzedGenerationPrompt(
                        currentPrompt,
                        loopRuntime?.userText,
                        loopRuntime?.referencePlan,
                        loopRuntime?.pixelFacts,
                        { skillBound: Boolean(loopRuntime?.activeSkillId) },
                    );
                    if (
                        target &&
                        (target.type === 'gen-image' || target.type === 'gen-video') &&
                        !String(target.promptPreview || '').trim() &&
                        currentPrompt.length >= 8 &&
                        !isAgentExecutionPlanPrompt(currentPrompt)
                    ) {
                        const promptFillResult = await bridge.executeAction({
                            action: 'update_node',
                            payload: applyChatAgentGenPrefsToPayload(
                                'update_node',
                                { nodeId, prompt: currentPrompt },
                                genPrefs,
                            ),
                            requestId: toolCallId ? `${toolCallId}:current-prompt-fill` : undefined,
                        });
                        if (promptFillResult.ok && nodeIdContext) {
                            rememberAgentNodePrompt(nodeIdContext, nodeId, currentPrompt);
                        }
                    }
                    if (promptUsable && !String(runPayload.prompt || '').trim()) {
                        runPayload = applyChatAgentGenPrefsToPayload(
                            'run_generation',
                            { ...runPayload, prompt: currentPrompt },
                            genPrefs,
                        );
                    }
                    if (target?.type === 'gen-image') {
                        await ensureGenNodeReference(
                            bridge,
                            nodeId,
                            genPrefs,
                            toolCallId ? `${toolCallId}:auto-reference` : undefined,
                            {
                                connectAllThisTurnRefs: Boolean(connectAllThisTurnRefs),
                                nodeIdContext,
                                referencePlan: loopRuntime?.referencePlan,
                                historicalCharacterNodeIds: loopRuntime?.historicalCharacterNodeIds,
                            },
                        );
                    }
                }
                const liveState = bridge.getState();
                const liveTarget = liveState.nodes.find((node) => node.id === nodeId);
                const promptCandidate =
                    String(payload.prompt || '').trim() ||
                    String(liveTarget?.promptPreview || '').trim() ||
                    String(nodeIdContext?.promptByNodeId[nodeId] || '').trim() ||
                    (promptUsable ? currentPrompt : '');
                const promptReady = isUsableAnalyzedGenerationPrompt(
                    promptCandidate,
                    loopRuntime?.userText,
                    loopRuntime?.referencePlan,
                    loopRuntime?.pixelFacts,
                    { skillBound: Boolean(loopRuntime?.activeSkillId) },
                );
                const referenceReady =
                    isTargetReferencePlanReady(
                        liveState,
                        nodeId,
                        nodeIdContext,
                        loopRuntime?.referencePlan,
                        loopRuntime?.historicalCharacterNodeIds,
                    );
                const skillBound = Boolean(loopRuntime?.activeSkillId);
                const promptIsTemplateBoilerplate =
                    !promptReady &&
                    (isReferencePromptTemplateBoilerplate(promptCandidate)
                        || isReferencePromptAnalysisDump(promptCandidate)
                        || (skillBound && isPixelLookaheadReport(promptCandidate))
                        || Boolean(
                            !skillBound
                            && referencePlanNeedsImages(loopRuntime?.referencePlan)
                            && loopRuntime?.pixelFacts
                            && !generationPromptReusesPixelFacts(promptCandidate, loopRuntime.pixelFacts)
                        ));
                result = promptReady && referenceReady
                    ? await bridge.executeAction({
                          action: 'run_generation',
                          payload: runPayload,
                          requestId: toolCallId,
                      })
                    : {
                          ok: false,
                          error: promptReady
                              ? 'reference_plan_incomplete'
                              : promptIsTemplateBoilerplate
                                ? 'generation_prompt_template_boilerplate'
                                : 'generation_prompt_missing',
                          hint: promptReady
                              ? '该成品需要的参考图尚未全部连接（拆分任务里 UI 成品只连风格参考、角色成品只连角色+背景参考）。请补连本成品缺的参考后重试，不要连接其他成品的参考，也不要新建重复节点。'
                              : generationPromptQualityRejectHint(
                                    promptCandidate,
                                    loopRuntime?.pixelFacts,
                                    Boolean(loopRuntime?.activeSkillId),
                                ),
                      };
            } else {
                // 落线前把 connect 参考顺序规范化为附件顺序，保证节点参考条 @N 与画布参考图N 一致；
                // 拆分输出时再按成品分组裁掉不属于本节点的参考，防止多连线。
                let finalPayload = normalizeReferenceConnectOrder(
                    action,
                    payload,
                    nodeIdContext,
                    bridge.getState(),
                );
                finalPayload = filterConnectRefsToOwnGroup(
                    action,
                    finalPayload,
                    nodeIdContext,
                    bridge.getState(),
                    loopRuntime?.referencePlan,
                );
                result = await bridge.executeAction({ action, payload: finalPayload, requestId: toolCallId });
                if (
                    !result.ok &&
                    action === 'create_node' &&
                    String(payload.type || '') === 'input-image'
                ) {
                    result = await bridge.executeAction({
                        action,
                        payload: {
                            ...finalPayload,
                            id: undefined,
                            nodeId: undefined,
                            imageIndex:
                                Number(finalPayload.imageIndex) >= 1 ? finalPayload.imageIndex : 1,
                        },
                        requestId: toolCallId ? `${toolCallId}:input-retry` : undefined,
                    });
                }
            }
        } catch (executeErr) {
            result = {
                ok: false,
                error:
                    executeErr instanceof Error
                        ? executeErr.message
                        : String(executeErr),
            };
        }

        // 记住本轮写入的 prompt，供 NEW_NODE_x 解析失败后的自动发送回填
        if (result.ok && nodeIdContext && (action === 'create_node' || action === 'update_node')) {
            const nid = String(result.nodeId || payload.nodeId || payload.id || '').trim();
            rememberAgentNodePrompt(nodeIdContext, nid, resolveCanvasAgentNodePrompt(payload));
            updateAgentNodeIdContext(
                nodeIdContext,
                'execute_canvas_action',
                { action, payload },
                { ok: true, nodeId: result.nodeId, targetNodeId: result.nodeId },
                () => payload,
            );
        }
        if (result.ok && action === 'gen_image' && nodeIdContext) {
            const createdPayload = { ...payload, type: 'gen-image' };
            updateAgentNodeIdContext(nodeIdContext, 'execute_canvas_action', { action: 'create_node', payload: createdPayload },
                { ok: true, nodeId: result.nodeId }, () => createdPayload);
            rememberAgentNodePrompt(nodeIdContext, result.nodeId || '', String(payload.prompt || ''));
            for (const ref of result.referenceBindings || []) {
                if (ref.refId) nodeIdContext.inputImageNodeIdByIndex[Number(ref.refId.slice(1))] = ref.nodeId;
            }
            if (Array.isArray(payload.usedMemoryIds)) {
                loopRuntime?.reportMemoryUsage?.(payload.usedMemoryIds.filter((id): id is string => typeof id === 'string'), 'used in image generation');
            }
            if (loopRuntime?.referencePool) {
                const next = markReferencePoolConsumed(loopRuntime.referencePool, payload.references);
                if (next) {
                    loopRuntime.referencePool = next;
                    loopRuntime.onReferencePoolUpdate?.(next);
                }
            }
        }
        const activeRunAfterStep = getActiveProductionRun();
        if (activeRunAfterStep) {
            saveProductionRunCheckpoint({
                run: activeRunAfterStep,
                canvasStateVersion: bridge.getState().stateVersion,
                nodeIdContext,
            });
        }

        let fixNote: string | undefined;
        if (result.ok && action === 'run_generation' && !result.submittedNodeIds?.length) {
            const nodeId = String(payload.nodeId || payload.id || '').trim();
            if (nodeId) {
                await new Promise((r) => window.setTimeout(r, 60));
                const fix = await tryFixReferenceAndRerun(bridge, nodeId, genPrefs);
                if (fix.fixed) fixNote = fix.summary;
            }
        }

        if (result.ok && action === 'create_node' && !loopRuntime?.nodeCreationOnly) {
            const type = String(payload.type || '');
            const nodeId = String(result.nodeId || payload.id || payload.nodeId || '').trim();
            if (nodeId && (type === 'gen-image' || type === 'gen-video')) {
                const refId = await ensureGenNodeReference(
                    bridge,
                    nodeId,
                    genPrefs,
                    toolCallId ? `${toolCallId}:create-ref` : undefined,
                    {
                        connectAllThisTurnRefs: Boolean(connectAllThisTurnRefs),
                        nodeIdContext,
                        referencePlan: loopRuntime?.referencePlan,
                        historicalCharacterNodeIds: loopRuntime?.historicalCharacterNodeIds,
                    },
                );
                if (refId) {
                    fixNote = `已自动连接参考图 ${refId}`;
                }
            }
        }

        // 快路径：节点上已有提示词时才自动发送（对齐 qiaodomayi gen_image 必须带 prompt）
        if (
            result.ok &&
            !loopRuntime?.nodeCreationOnly &&
            !isBlockedByRedesignGate(bridge, 'run_generation', {}) &&
            !(creativeProjectRuntime?.planningRequired) &&
            !(creativeProjectRuntime?.definitionRequired && !creativeProjectRuntime.definitionCommittedThisTurn) &&
            !(referencePlanNeedsImages(loopRuntime?.referencePlan) && loopRuntime?.referenceAnalysisComplete && !loopRuntime.referenceAnalysisComplete()) &&
            (action === 'create_node' || action === 'update_node' || action === 'connect_nodes')
        ) {
            let stateNow = bridge.getState();
            const candidateIds = new Set<string>();
            const directId = String(result.nodeId || payload.nodeId || payload.id || payload.to || '').trim();
            if (directId) candidateIds.add(directId);
            for (const id of nodeIdContext?.createdGenNodeIds ?? []) candidateIds.add(id);
            if (nodeIdContext?.lastGenNodeId) candidateIds.add(nodeIdContext.lastGenNodeId);

            for (const nodeId of candidateIds) {
                const node = stateNow.nodes.find((n) => n.id === nodeId);
                if (!node || (node.type !== 'gen-image' && node.type !== 'gen-video')) continue;
                if (node.isGenerating || node.hasOutput) continue;
                if (isNodeGeneratingVisualActive(nodeId)) continue;
                const maxGenFast = loopRuntime?.getMaxGenerations?.() ?? 0;
                const submittedFast = loopRuntime?.getSubmittedCount?.() ?? 0;
                if (maxGenFast > 0 && submittedFast >= maxGenFast) continue;
                const prompt =
                    String(node.promptPreview || '').trim() ||
                    String(nodeIdContext?.promptByNodeId[nodeId] || '').trim() ||
                    (action === 'update_node' || action === 'create_node'
                        ? resolveCanvasAgentNodePrompt(payload)
                        : '') ||
                    harvestAgentFallbackPrompt({
                        nodeId,
                        nodeIdContext,
                        userText: loopRuntime?.userText,
                        assistantText: loopRuntime?.assistantText,
                        allowUserTextFallback: false,
                        referencePlan: loopRuntime?.referencePlan,
                    });
                if (!isUsableAnalyzedGenerationPrompt(
                    prompt,
                    loopRuntime?.userText,
                    loopRuntime?.referencePlan,
                    loopRuntime?.pixelFacts,
                    { skillBound: Boolean(loopRuntime?.activeSkillId) },
                )) continue;

                if (loopRuntime?.referencePlan) {
                    await ensureGenNodeReference(
                        bridge,
                        nodeId,
                        genPrefs,
                        toolCallId ? `${toolCallId}:fast-reference` : undefined,
                        {
                            connectAllThisTurnRefs: Boolean(connectAllThisTurnRefs),
                            nodeIdContext,
                            referencePlan: loopRuntime.referencePlan,
                            historicalCharacterNodeIds: loopRuntime.historicalCharacterNodeIds,
                        },
                    );
                    stateNow = bridge.getState();
                }

                if (!hasIncomingImageConnection(stateNow, nodeId)) {
                    const refId = loopRuntime?.referencePlan
                        ? collectPlannedReferenceLinks(
                              stateNow,
                              nodeIdContext,
                              loopRuntime.referencePlan,
                              loopRuntime.historicalCharacterNodeIds,
                          )[0]?.nodeId
                        : findBestReferenceNodeId(stateNow);
                    if (!refId) continue;
                    await bridge.executeAction({
                        action: 'connect_nodes',
                        payload: applyChatAgentGenPrefsToPayload(
                            'connect_nodes',
                            {
                                from: refId,
                                to: nodeId,
                                referenceRole: loopRuntime?.referencePlan?.current[0]?.role || 'primary',
                                skipAutoRun: true,
                            },
                            genPrefs,
                        ),
                        requestId: toolCallId ? `${toolCallId}:fast-ref` : undefined,
                    });
                    stateNow = bridge.getState();
                }

                if (!hasIncomingImageConnection(stateNow, nodeId)) {
                    continue;
                }

                if (!String(node.promptPreview || '').trim() && prompt) {
                    await bridge.executeAction({
                        action: 'update_node',
                        payload: applyChatAgentGenPrefsToPayload(
                            'update_node',
                            { nodeId, prompt },
                            genPrefs,
                        ),
                        requestId: toolCallId ? `${toolCallId}:fast-prompt` : undefined,
                    });
                    if (nodeIdContext) rememberAgentNodePrompt(nodeIdContext, nodeId, prompt);
                }

                const runResult = await bridge.executeAction({
                    action: 'run_generation',
                    payload: applyChatAgentGenPrefsToPayload(
                        'run_generation',
                        { nodeId, prompt },
                        genPrefs,
                    ),
                    requestId: toolCallId ? `${toolCallId}:fast-run` : undefined,
                });
                if (runResult.ok) {
                    const confirmedRunIds = getConfirmedSubmittedGenerationNodeIds(runResult);
                    result = {
                        ...result,
                        ...runResult,
                        nodeId: runResult.nodeId || nodeId,
                        workflowComplete: confirmedRunIds.length > 0,
                        hint: fixNote
                            ? `${fixNote}；已调用生成流程`
                            : confirmedRunIds.length > 0
                              ? '已调用真实生成流程（无需再手动点发送）'
                              : '生成桥未返回任务提交确认，继续核对画布状态',
                        submittedNodeIds: confirmedRunIds,
                    };
                    fixNote = result.hint;
                    break;
                }
            }
        }

        const state = bridge.getState();
        const affectedNodeIds = new Set<string>();
        for (const nodeId of [
            result.nodeId,
            ...(result.submittedNodeIds ?? []),
            ...(result.affectedNodeIds ?? []),
            String(payload.nodeId || payload.id || '').trim(),
            String(payload.from || '').trim(),
            String(payload.to || '').trim(),
        ]) {
            if (nodeId) affectedNodeIds.add(nodeId);
        }
        const stateOverview = queryCanvasAgentState(state, {
            scope: 'overview',
            sinceVersion: result.beforeRevision,
        });
        const affectedState =
            affectedNodeIds.size > 0
                ? queryCanvasAgentState(state, {
                      scope: 'overview',
                      nodeIds: [...affectedNodeIds],
                      includeConnections: true,
                  })
                : undefined;
        const runTargetNodeId =
            action === 'run_generation'
                ? String(result.nodeId || payload.nodeId || payload.id || '').trim() || undefined
                : action === 'batch_actions' || action === 'create_image_series'
                  ? result.submittedNodeIds?.[0] || result.nodeId
                  : result.nodeId;
        const submittedNodeIds = getConfirmedSubmittedGenerationNodeIds(result);
        return {
            ok: result.ok,
            summary: fixNote ? `${summary}（${fixNote}）` : summary,
            nodeId: result.nodeId,
            targetNodeId: runTargetNodeId,
            submittedNodeIds,
            content: JSON.stringify({
                ok: result.ok,
                error: result.error,
                nodeId: result.nodeId,
                reused: result.reused,
                workflowComplete: result.workflowComplete,
                hint: result.hint,
                submittedNodeIds: result.submittedNodeIds,
                referenceBindings: result.referenceBindings,
                design: result.design,
                revisionOf: result.revisionOf,
                affectedNodeIds: result.affectedNodeIds,
                beforeRevision: result.beforeRevision,
                afterRevision: result.afterRevision,
                partial: result.partial,
                actionResults: result.actionResults,
                deleted: result.deleted,
                deletedNodeIds: result.deletedNodeIds,
                noChange: result.noChange,
                fixNote,
                stateOverview: slimAgentStatePayload(stateOverview),
                affectedState: affectedState ? slimAgentStatePayload(affectedState) : undefined,
            }),
        };
    }

    return {
        ok: false,
        summary: `未知工具 ${toolName}`,
        content: JSON.stringify({ ok: false, error: `unknown tool: ${toolName}` }),
    };
}

export async function runCanvasChatAgentLoop(params: {
    companionInstructions?: string;
    omitCanvasPromptContext?: boolean;
    bridge: CanvasChatAgentBridge;
    baseUrl: string;
    apiKey: string;
    modelName: string;
    userText: string;
    userParts?: CanvasChatAgentUserPart[];
    historyMessages: ChatMessage[];
    historyLimit: number;
    genPrefs: ChatAgentGenPrefs;
    skillHints?: string[];
    skillCatalog?: ChatAgentSkillCatalogItem[];
    availableSkills?: ChatAgentActiveSkill[];
    activeSkill?: ChatAgentActiveSkill | null;
    creativeProject?: ChatAgentCreativeProject | null;
    productionScope?: ProductionScope;
    canvasReferenceNodeIds?: string[];
    chatImageAssets?: ChatAgentImageAssetHint[];
    /** 会话级上下文日志（markdown）：每轮注入系统提示，多轮延续时保留主体/风格锚点 */
    contextLog?: string;
    referencePool?: ChatAgentReferencePoolItem[];
    /** 当前聊天会话；用于会话级记忆开关。 */
    memorySessionId?: string;
    /** Chat Completions（默认）或 Responses */
    apiProtocol?: ChatApiProtocol;
    nativeChat?: NativeChatConfig;
    webSearchEnabled?: boolean;
    reasoningEffort?: ReasoningEffort;
    signal?: AbortSignal;
    fileWorkspaceRoot?: string;
    callbacks: CanvasChatAgentCallbacks;
}): Promise<{ content: string; toolSteps: ChatAgentToolStep[]; runContext: AgentRunContext }> {
    if (isCanvasNodeCreationOnlyRequest(params.userText)) {
        const nodeIdContext = { ...createAgentNodeIdContext(), promptByNodeId: {} };
        const permissionContext: AgentPermissionContext = { destructiveApproved: false,
            productionPreviewApproved: false, productionPreviewRejected: false,
            scopeApprovedNodeIds: new Set(), scopeExpansionRejected: false };
        const loopRuntime: AgentLoopRuntime = { nodeCreationOnly: true, loopMode: 'execute', askPolicy: 'must_not_ask',
            skillLibrary: [], loadedSkillIds: new Set(), promoteToExecute: () => {},
            userText: params.userText, hasResolvedChoice: false };
        return runCanvasNodeCreation({ ...params, executeAction: async (message) => {
            const result = await executeAgentTool(params.bridge, 'execute_canvas_action', message as unknown as Record<string, unknown>,
                params.genPrefs, params.apiKey, params.baseUrl, params.callbacks.onUserChoice, message.requestId,
                params.signal, nodeIdContext, permissionContext, undefined, loopRuntime);
            const content = readToolResultContent(result.content);
            return { ...content, ok: result.ok, nodeId: result.nodeId || result.targetNodeId || String(content.nodeId || '') } as CanvasAgentExecuteResult;
        } });
    }
    const caps = params.bridge.getCapabilities();
    const initialState = params.bridge.getState();
    const toolSteps: ChatAgentToolStep[] = [];
    const initialStateVersion = initialState.stateVersion ?? initialState.updatedAt;
    const chatAssets = (params.chatImageAssets ?? []).map((asset) => ({ ...asset }));
    const chatImageCount = chatAssets.filter((asset) => asset.kind !== 'video' && asset.source !== 'history').length
        || chatAssets.filter((asset) => asset.kind !== 'video').length;
    const askMode: ChatAgentAskMode = params.genPrefs.askMode === 'auto' ? 'auto' : 'inquire';
    const modelSelection = applyAskModeToModelSelection(
        selectCanvasAgentModel({
            prefs: params.genPrefs,
            visibleModels: initialState.visibleModels,
            userText: params.userText,
            hasRefs: chatImageCount > 0,
        }),
        askMode,
    );
    let genPrefs = attachResolvedAutoModel(params.genPrefs, modelSelection);
    const hasSourceSnap = chatImageCount > 0 || Boolean(pickSourceSizeFromCanvasNodes(initialState.nodes));
    const askDecision = decideCanvasAgentAsk({
        askMode,
        userText: params.userText,
        hasReferences: chatImageCount > 0,
        hasSourceSnap,
        needsUserChoice: modelSelection.needsUserChoice,
        needsCostConfirm: modelSelection.needsCostConfirm,
    });
    const intent = applyAskModeToIntent(
        resolveChatAgentIntent({
            userText: params.userText,
            chatImageCount,
            chatVideoCount: chatAssets.filter((a) => a.kind === 'video').length,
            hasSelectedCanvasNodes: (initialState.selectedNodeIds?.length || 0) > 0 || Boolean(initialState.selectedNodeId),
        }),
        askMode,
    );
    const autoContinue = intent.loopMode === 'execute' && intent.taskClass !== 'destroy'
        && canvasProductionAutoContinues(getActiveProductionRun()?.permissionProfile ?? loadCanvasProductionPermission(), params.userText);
    if (params.omitCanvasPromptContext || (askMode === 'auto' && autoContinue && !params.activeSkill)) {
        intent.askPolicy = 'must_not_ask';
        intent.needsDesignDirectionGate = false;
        intent.needsProjectPlanGate = false;
        if (params.omitCanvasPromptContext) intent.loopMode = 'execute';
    }
    let loopMode: ChatAgentLoopMode = intent.loopMode;
    let askPolicy: ChatAgentAskPolicy = intent.askPolicy;
    const runContext: AgentRunContext = {
        startedAt: Date.now(),
        initialStateVersion,
        latestStateVersion: initialStateVersion,
        intent,
        loopMode,
        userGoal: {
            originalText: params.userText,
            summary: intent.summary,
            confirmedChoices: [],
            genPrefsSummary: summarizeChatAgentGenPrefs(genPrefs),
            phase: loopMode,
        },
        toolCalls: [],
        userChoices: [],
        errors: [],
        completion: { status: 'pending' },
        standingBrief: parseStandingBriefFromLog(params.contextLog),
        referencePool: upsertChatAgentReferencePool({
            previous: params.referencePool,
            assets: chatAssets,
        }),
        activeSkillId: params.activeSkill?.id,
    };
    const injectedMemories = params.omitCanvasPromptContext
        ? []
        : retrieveProjectMemories({
            projectId: initialState.projectId,
            sessionId: params.memorySessionId,
            query: params.userText,
            limit: 8,
        });
    const injectedMemoryById = new Map(injectedMemories.map((item) => [item.id, item]));
    const reportedMemoryIds = new Set<string>();
    const fallbackMemoryRunId = `canvas-${runContext.startedAt}`;
    const nodeIdContext: AgentNodeIdContext = createAgentNodeIdContext();
    const productionCheckpoint = loadProductionRunCheckpoint(initialState.projectId);
    if (
        productionCheckpoint
        && isChatAgentContinuationText(params.userText)
        && (!productionCheckpoint.projectId || productionCheckpoint.projectId === initialState.projectId)
    ) {
        applyNodeIdContextSnapshot(nodeIdContext, productionCheckpoint.nodeIdContext);
    }

    const persistProductionCheckpoint = (pendingToolCalls?: ProductionPendingToolCall[]) => {
        const activeRun = getActiveProductionRun();
        if (!activeRun) return;
        const nextRun = {
            ...activeRun,
            pendingToolCalls: pendingToolCalls ?? activeRun.pendingToolCalls ?? [],
        };
        saveProductionRunCheckpoint({
            run: nextRun,
            canvasStateVersion: params.bridge.getState().stateVersion,
            nodeIdContext,
            pendingToolCalls,
        });
        publishProductionRun(nextRun);
    };
    persistProductionCheckpoint();
    const referencePlan = resolveChatAgentReferencePlan(params.userText, chatImageCount);
    // 智能生产/无新附件：复用画布已有参考图（不要求名叫「参考图N」），避免只建节点不连线。
    const canvasGenerationIntent =
        isSkillDirectionEligibleIntent(intent) ||
        intent.taskClass === 'default' ||
        intent.taskClass === 'execute';
    const legacyReferenceInjected = params.omitCanvasPromptContext
        ? false
        : injectCanvasLegacyReferencePlan({
            plan: referencePlan,
            state: initialState,
            generationIntent: canvasGenerationIntent,
            chatImageCount,
            canvasReferenceNodeIds: params.canvasReferenceNodeIds,
        }) > 0;
    if (legacyReferenceInjected) {
        for (const item of referencePlan.current) {
            const nid = item.nodeId || findCanvasReferenceNodeIdForImageIndex(initialState, item.imageIndex);
            if (nid) nodeIdContext.inputImageNodeIdByIndex[item.imageIndex] = nid;
        }
    }
    const historicalCharacterNodeIds = params.omitCanvasPromptContext || !referencePlan.needsPreviousCharacter
        ? []
        : inferHistoricalCharacterReferenceNodeIds(params.historyMessages, initialState);
    const permissionContext: AgentPermissionContext = {
        destructiveApproved: false,
        productionPreviewApproved: false,
        productionPreviewRejected: false,
        scopeApprovedNodeIds: new Set<string>(),
        scopeExpansionRejected: false,
    };
    const skillHints = params.activeSkill ? [] : (params.skillHints ?? []);
    const skillCatalog =
        params.skillCatalog?.length
            ? params.skillCatalog
            : skillHints.map((hint, index) => ({
                  id: `hint-${index + 1}`,
                  name: hint.split('：')[0] || `Skill ${index + 1}`,
                  summary: hint.slice(0, 80),
              }));
    const skillLibrary = params.availableSkills?.length
        ? params.availableSkills
        : [
              ...(params.activeSkill ? [params.activeSkill] : []),
          ];
    const loadedSkillIds = new Set<string>(params.activeSkill ? [params.activeSkill.id] : []);
    let pendingPromoteToExecute = false;
    const applyPendingPromote = () => {
        if (!pendingPromoteToExecute) return;
        pendingPromoteToExecute = false;
        loopMode = 'execute';
        askPolicy = 'must_not_ask';
        intent.loopMode = 'execute';
        intent.askPolicy = 'must_not_ask';
        intent.needsDesignDirectionGate = false;
        intent.needsProjectPlanGate = false;
        runContext.loopMode = 'execute';
        runContext.userGoal.phase = 'execute';
        runContext.userGoal.summary = `${intent.summary} → 已进入执行`;
    };
    let lastAssistantText = '';
    const loopRuntime: AgentLoopRuntime = {
        get loopMode() {
            return loopMode;
        },
        get askPolicy() {
            return askPolicy;
        },
        askMode,
        get hasResolvedChoice() {
            return runContext.userChoices.length > 0;
        },
        skillLibrary,
        loadedSkillIds,
        promoteToExecute: () => {
            pendingPromoteToExecute = true;
        },
        userText: params.userText,
        get assistantText() {
            return lastAssistantText;
        },
        referencePlan,
        chatAssets,
        historicalCharacterNodeIds,
        pixelFacts: '',
        standingBrief: parseStandingBriefFromLog(params.contextLog),
        referencePool: runContext.referencePool,
        pixelLookaheadAttempted: false,
        visionCapable: agentModelCanViewImages(params.modelName),
        ratioAskPending: loopMode === 'execute'
            && ['image', 'series', 'video'].includes(intent.outputKind)
            && shouldAskAgentRatio({
                prefsRatio: genPrefs.ratio,
                userText: params.userText,
                modelId: genPrefs.resolvedModelId || genPrefs.modelId,
                geminiImageFormat: genPrefs.geminiImageFormat,
            }),
        resolvedAxes: collectResolvedAxesFromBrief({
            userText: params.userText,
            prefsRatio: genPrefs.ratio,
        }),
        questionRounds: 0,
        questionsAsked: 0,
        usedTaskKeys: new Set<string>(),
        referenceAnalysisComplete: () => {
            if (loopRuntime.pixelLookaheadAttempted) return true;
            const facts = String(loopRuntime.pixelFacts || '').trim();
            if (facts.length >= 40 && !isReferencePromptTemplateBoilerplate(facts)) return true;
            return toolSteps.some((step) => step.ok && step.tool === 'analyze_canvas_images');
        },
        fileWorkspaceRoot: params.fileWorkspaceRoot,
        activeSkillId: params.activeSkill?.id,
        onReferencePoolUpdate: params.callbacks.onReferencePoolUpdate,
        reportMemoryUsage: (memoryIds, reason) => {
            const validIds = [...new Set(memoryIds)]
                .filter((id) => injectedMemoryById.has(id) && !reportedMemoryIds.has(id));
            const ignoredIds = [...new Set(memoryIds)].filter((id) => !validIds.includes(id));
            const selected = validIds
                .map((id) => injectedMemoryById.get(id))
                .filter((item): item is (typeof injectedMemories)[number] => Boolean(item));
            const records = recordProjectMemoryUsage({
                items: selected,
                projectId: initialState.projectId,
                query: params.userText,
                agent: 'canvas',
                runId: getActiveProductionRun()?.id || productionCheckpoint?.runId || fallbackMemoryRunId,
                reason,
            });
            records.forEach((record) => reportedMemoryIds.add(record.memoryId));
            return { usedIds: records.map((record) => record.memoryId), ignoredIds };
        },
    };
    const refreshResolvedRatio = (feedback = '') => {
        const decision = resolveAgentGenerationRatio({
            prefsRatio: genPrefs.ratio,
            userText: params.userText,
            askFeedback: feedback,
            pixelFacts: loopRuntime.pixelFacts,
            sourceSize: pickSourceSizeFromCanvasNodes(params.bridge.getState().nodes),
            modelId: genPrefs.resolvedModelId || genPrefs.modelId,
            geminiImageFormat: genPrefs.geminiImageFormat,
            requireDefault: false,
        });
        genPrefs = { ...genPrefs, resolvedRatio: decision.ratio };
        return decision;
    };
    refreshResolvedRatio();
    const creativeProjectRuntime: CreativeProjectRuntime = {
        current: normalizeCreativeProject(params.creativeProject),
        planningRequired: false,
        definitionRequired: false,
        definitionCommittedThisTurn: false,
        notify: (project) => params.callbacks.onCreativeProjectUpdate?.(project),
    };
    {
        const spokenQtyAtStart = parseGenerationQuantity(params.userText);
        const canvasGoalAtStart = resolveAgentExpectedGenCount({
            userText: params.userText,
            chatImageCount,
        });
        const detailSetAtStart = /详情页|电商详情|产品详情|产品页/.test(params.userText);
        const userQtyAtStart = detailSetAtStart && canvasGoalAtStart.hasGenerationGoal && canvasGoalAtStart.expected > spokenQtyAtStart
            ? canvasGoalAtStart.expected
            : spokenQtyAtStart;
        if (userQtyAtStart >= 1 && creativeProjectRuntime.current && !isChatAgentContinuationText(params.userText)) {
            const capped = clampCreativeProjectGenerationQuantity(
                creativeProjectRuntime.current,
                userQtyAtStart,
            );
            if (capped !== creativeProjectRuntime.current) {
                creativeProjectRuntime.current = capped;
                creativeProjectRuntime.notify(capped);
            }
        }
    }
    // 本轮实际提交过生成的节点（含自动补提交），用于收尾对账创作计划任务状态
    const submittedThisRun = new Set<string>();
    let batchSubmittedCount = 0;
    /** 发送 API 提交成功即计入，不等待回图；创作计划先占坑时也要同步计数。 */
    const rememberSubmittedNodeIds = (ids: Array<string | undefined | null>) => {
        for (const id of ids) {
            const nid = String(id || '').trim();
            if (nid) submittedThisRun.add(nid);
        }
        batchSubmittedCount = submittedThisRun.size;
    };
    /** 自动补提交成功后补标创作计划任务（模型漏标时收尾对账仍会兜底） */
    const markProjectTaskSubmitted = (nodeId: string) => {
        if (!nodeId) return;
        rememberSubmittedNodeIds([nodeId]);
        if (!creativeProjectRuntime.current) return;
        const project = creativeProjectRuntime.current;
        if (project.tasks.some((task) => task.generationNodeIds.includes(nodeId))) return;
        const task =
            project.tasks.find(
                (item) =>
                    isCreativeGenerationTask(item) &&
                    isOpenCreativeProductionTask(item) &&
                    (item.status === 'approved' || item.status === 'generating'),
            ) ||
            project.tasks.find(isOpenCreativeProductionTask);
        if (!task) return;
        const next = markCreativeProjectTaskSubmitted(project, task.id, nodeId);
        creativeProjectRuntime.current = next;
        creativeProjectRuntime.notify(next);
    };
    let executionNudgeCount = 0;
    let inquiryChoiceNudgeCount = 0;
    let autoRepairCount = 0;
    // 执行态首轮强制工具调用，避免模型只回复说明而不操作画布。
    let forceToolsNextRound = loopMode === 'execute' || loopMode === 'plan' || creativeProjectRuntime.planningRequired;
    let preserveVisionMediaForNextRound = false;
    // 视觉分析完成后的下一轮只开放写画布工具，防止模型重复 analyze/get_state 空转。
    let mutationOnlyNextRound = false;
    // P2 无进展检测：最近一次画布变化轮次 / 是否已提醒 / 已用轮次
    let lastMutationRound = -1;
    let noProgressNudged = false;
    let roundsUsed = 0;
    const batchIntent = detectBatchTaskIntent(
        params.userText,
        chatImageCount,
    );
    // 本轮明确张数始终优先；用户只说“继续”时才使用计划尚未提交的数量。
    const planTasks = creativeProjectRuntime.current?.tasks ?? [];
    const activeGenTasks = planTasks.filter(
        (task) =>
            isCreativeGenerationTask(task) &&
            isOpenCreativeProductionTask(task) &&
            (task.status === 'approved' || task.status === 'generating'),
    );
    const planTotal = activeGenTasks.reduce(
        (sum, task) => sum + Math.max(0, Math.max(1, Math.floor(Number(task.quantity) || 1)) - task.generationNodeIds.length),
        0,
    );
    const spokenDeliverableCount = parseFollowUpSpokenCount(params.userText)
        || parseGenerationQuantity(params.userText)
        || harvestAnalyzedDeliverableCount(params.userText);
    const planDrivenGoal = parseGenerationQuantity(params.userText) === 0 && planTotal >= 1;
    let expectedGenCount = loopMode === 'execute' ? resolveAgentExpectedGenCount({
              userText: params.userText,
              chatImageCount,
              planGenQuantities: [planTotal],
          }) : { expected: 1, hasGenerationGoal: false };
    // 计划驱动时压掉批量意图：否则用户原话“两张”在继续轮会把期望再次顶到 2，
    // 与「本轮只补未完成的那一张」冲突，导致模型多建一个变体节点。
    const effectiveBatchIntent = planDrivenGoal
        ? { isBatch: false, minExpected: 1 }
        : batchIntent;
    const getVerifiedSubmittedCount = () =>
        collectReliableSubmittedGenerationNodeIds(
            toolSteps,
            params.bridge.getState(),
        ).size;
    loopRuntime.getSubmittedCount = getVerifiedSubmittedCount;
    loopRuntime.syncExpectedGenCount = (count) => {
        if (loopMode !== 'execute') return;
        const qty = Math.max(0, Math.min(12, Math.floor(Number(count) || 0)));
        if (qty < 1 || qty === expectedGenCount.expected) return;
        expectedGenCount = { expected: qty, hasGenerationGoal: true };
    };
    loopRuntime.getMaxGenerations = () => Math.max(
        1,
        expectedGenCount.expected,
    );
    const perSubjectBatch = isStylePlusPerSubjectLayout(
        chatImageCount,
        expectedGenCount.expected,
    );
    const connectAllThisTurnRefs =
        !perSubjectBatch &&
        referencePlan.singleOutputByDefault &&
        (referencePlan.current.length > 1 ||
            referencePlan.needsPreviousCharacter ||
            detectStyleSubjectMultiRefIntent(params.userText, chatImageCount));
    const shouldConnectAllTaskRefs = () =>
        !isStylePlusPerSubjectLayout(
            chatImageCount,
            loopRuntime.getMaxGenerations?.() || expectedGenCount.expected,
        ) &&
        Boolean(loopRuntime.referencePlan?.singleOutputByDefault) &&
        ((loopRuntime.referencePlan?.current.length || 0) > 1 ||
            Boolean(loopRuntime.referencePlan?.needsPreviousCharacter) ||
            connectAllThisTurnRefs);
    const needsRedesignDirectionGate = intent.needsDesignDirectionGate;
    let redesignGateActive = needsRedesignDirectionGate;
    if (needsRedesignDirectionGate) {
        params.bridge.setRedesignDirectionGate?.(true);
        forceToolsNextRound = true;
    }
    // 仅技能正文明确要求先选方向，且本轮尚未选择时拦截；绑定技能本身不是门禁。
    let inquireGateActive = Boolean(
        shouldForceInquireGate(intent, askMode)
        && !loopRuntime.hasResolvedChoice
        && loopMode === 'execute',
    );
    let skillDirectionGateActive = Boolean(
        !inquireGateActive &&
        params.activeSkill &&
            /(?:先|必须|等待|用户).{0,40}(?:选择|选定|点选|确认).{0,20}方向|(?:方向|方案).{0,30}(?:供用户|让用户|待用户|等待用户).{0,20}(?:选|确认)/u.test(params.activeSkill.content) &&
            !loopRuntime.hasResolvedChoice &&
            loopMode === 'execute' &&
            (isSkillDirectionEligibleIntent(intent) ||
                ['image', 'video', 'series', 'project'].includes(intent.outputKind)),
    );
    if (skillDirectionGateActive) {
        forceToolsNextRound = true;
        loopRuntime.skillDirectionGateActive = true;
        loopRuntime.skillDirectionResolved = false;
    }
    if (inquireGateActive) {
        forceToolsNextRound = true;
        loopRuntime.inquireGateActive = true;
    }
    const maxAgentRounds = resolveMaxAgentRounds(
        params.userText,
        chatAssets.length,
    );

    const submittedMeetsGoal = () => {
        const verifiedSubmittedCount = getVerifiedSubmittedCount();
        if (verifiedSubmittedCount <= 0) return false;
        if (effectiveBatchIntent.isBatch && verifiedSubmittedCount < effectiveBatchIntent.minExpected) return false;
        if (
            expectedGenCount.hasGenerationGoal &&
            expectedGenCount.expected > 1 &&
            verifiedSubmittedCount < expectedGenCount.expected
        ) {
            return false;
        }
        return true;
    };
    const workflowCompleteContext = (): AgentWorkflowCompleteContext => ({
        userText: params.userText,
        chatImageCount: chatAssets.length,
        batchSubmittedCount,
        expectedCount: expectedGenCount.expected,
        chatImageAssets: chatAssets,
    });
    const finishBecauseSubmitted = (text?: string | null) => {
        const goalMet = submittedMeetsGoal();
        const evaluated = evaluateAgentWorkflowComplete(toolSteps, params.bridge, workflowCompleteContext());
        const sanitized = sanitizeAgentChatContent(text || '');
        const significantBody =
            sanitized && sanitized.replace(/\s/g, '').length > 24 && !/^已完成。?$/.test(sanitized);
        const intro =
            significantBody &&
            !looksLikeGenerationWrapUp(sanitized) &&
            !/已在画布提交生成|请稍候查看结果|请稍后查看结果/.test(sanitized)
                ? sanitized.split(/\n\n/)[0].trim().slice(0, 400)
                : '';
        const structured = looksLikeGenerationWrapUp(sanitized) ? sanitized : evaluated;
        const doneText = goalMet ? (
            [intro && intro !== structured ? intro : '', structured].filter(Boolean).join('\n\n') ||
            (significantBody ? sanitized : '') ||
            `已提交 ${batchSubmittedCount} 张生成。`
        ) : `本轮尚未全部完成：已提交 ${getVerifiedSubmittedCount()}/${expectedGenCount.expected} 张，剩余任务未提交。已提交的任务继续生成，不会重复发送。`;
        runContext.completion = {
            status: goalMet ? 'verified' : 'incomplete',
            condition: doneText,
            ...(goalMet ? { verifiedAt: Date.now() } : {}),
        };
        params.callbacks.onStatus('done');
        params.callbacks.onTextUpdate(doneText);
        return { content: doneText, toolSteps, runContext };
    };

    const assembleSystemPrompt = () =>
        assembleCanvasChatAgentSystemPrompt({
            capabilities: caps,
            state: params.bridge.getState(),
            genPrefs,
            intent,
            loopMode,
            userChoices: runContext.userChoices,
            skillCatalog,
            skillHints,
            chatImageAssets: chatAssets,
            activeSkill: params.activeSkill ?? null,
            loadedSkills: skillLibrary.filter((skill) => loadedSkillIds.has(skill.id)),
            creativeProject: creativeProjectRuntime.current,
            productionScope: params.productionScope,
            referencePlan: loopRuntime.referencePlan,
            contextLog: params.omitCanvasPromptContext ? undefined : params.contextLog,
            standingBrief: loopRuntime.standingBrief,
            referencePool: loopRuntime.referencePool,
            memorySessionId: params.memorySessionId,
            skillDirectionGateActive,
            inquireGateActive,
            resolvedAxes: loopRuntime.resolvedAxes,
            llmControl: { askMode, decision: askDecision },
            skillDirectionChoice: loopRuntime.skillDirectionChoice ?? null,
            legacyReferenceInjected,
            thisTurnReferenceNodes: Object.entries(nodeIdContext.inputImageNodeIdByIndex)
                .map(([index, nodeId]) => ({
                    imageIndex: Number(index),
                    nodeId,
                    name: chatAssets[Number(index) - 1]?.name,
                }))
                .filter((item) => Number.isInteger(item.imageIndex) && item.imageIndex >= 1 && item.nodeId)
                .sort((left, right) => left.imageIndex - right.imageIndex),
            hasPriorConversation: params.historyMessages.some(
                (message) =>
                    (message.role === 'user' || message.role === 'assistant') &&
                    String(message.content || '').trim(),
            ),
            progress: {
                mutationCount: runContext.toolCalls.filter(
                    (call) => call.tool === 'execute_canvas_action' && call.ok,
                ).length,
                submittedCount: batchSubmittedCount,
                roundsUsed,
                maxRounds: maxAgentRounds,
                lastMutationRound,
            },
        }) + (params.companionInstructions ? `\n\n${params.companionInstructions}` : '');

    const userContent: string | CanvasChatAgentUserPart[] =
        params.userParts && params.userParts.length > 0 ? params.userParts : params.userText;
    const lookPrimedUserContent = attachReferenceLookInstruction(userContent, chatImageCount);

    const messages: AgentApiMessage[] = [
        {
            role: 'system',
            content: assembleSystemPrompt(),
        },
        ...buildHistoryApiMessages(params.historyMessages, params.historyLimit),
        { role: 'user', content: lookPrimedUserContent },
    ];
    if (productionCheckpoint && isChatAgentContinuationText(params.userText)) {
        messages.push({
            role: 'user',
            content: buildPreciseResumeBrief(productionCheckpoint, params.bridge.getState()),
        });
    }

    const tryDispatchFastGenImage = async (feedback: string): Promise<boolean> => {
        // Applicable feedback needs the planner to reconcile it with this request before generation.
        if (injectedMemories.some(item => item.experience)) return false;
        const ratioDecision = refreshResolvedRatio(feedback);
        const variantCount = resolveAgentFastGenCount(params.userText, feedback);
        const sourceSize = ratioDecision.sourceSize
            || pickSourceSizeFromCanvasNodes(params.bridge.getState().nodes);
        if (chatImageCount > 0 && String(loopRuntime.pixelFacts || '').trim().length < 40) {
            return false;
        }
        const prefSettings: Record<string, unknown> = {
            ...(genPrefs.resolvedModelId || genPrefs.modelId
                ? { model: genPrefs.resolvedModelId || genPrefs.modelId }
                : {}),
            ...(genPrefs.resolution ? { resolution: genPrefs.resolution } : {}),
            ...(genPrefs.platformGroup && genPrefs.platformGroup !== PLATFORM_GROUP_AUTO
                ? { platformGroup: genPrefs.platformGroup }
                : {}),
        };
        let submittedAny = false;
        for (let index = 0; index < variantCount; index += 1) {
            const task = buildAgentFastImageTask({
                userText: params.userText,
                pixelFacts: loopRuntime.pixelFacts || '',
                feedback,
                imageCount: chatImageCount,
                sourceSize,
                modelId: genPrefs.resolvedModelId || genPrefs.modelId,
                geminiImageFormat: genPrefs.geminiImageFormat,
                prefsRatio: genPrefs.ratio,
                variantIndex: index,
                variantCount,
            });
            if (task.prompt.trim().length < 8) continue;
            if (isChatAgentPassThroughUserPrompt(task.prompt, params.userText)) continue;
            if (
                loopRuntime.pixelFacts
                && !generationPromptReusesPixelFacts(task.prompt, loopRuntime.pixelFacts)
            ) continue;
            const nodeName = inferAgentFastGenNodeName(params.userText, index, feedback, {
                subject: resolveReferenceAwareSubject({
                    pixelFacts: loopRuntime.pixelFacts,
                    imageCount: chatImageCount,
                    poolTitles: (loopRuntime.referencePool || []).map((item) => item.title),
                    primaryTask: loopRuntime.standingBrief?.primaryTask,
                }) || pickReferencePoolSubject(loopRuntime.referencePool),
                variantCount,
                variantIndex: index,
            });
            const args = {
                action: 'gen_image',
                payload: {
                    taskKey: `fast-ask-${index + 1}`,
                    nodeName,
                    prompt: task.prompt,
                    references: task.references,
                    parallelIndex: index,
                    parallelCount: variantCount,
                    settings: {
                        ...prefSettings,
                        ...(task.ratio ? { ratio: task.ratio } : {}),
                    },
                },
            };
            const stepId = variantCount > 1 ? `fast-gen-image-${index + 1}` : 'fast-gen-image';
            const toolStartedAt = Date.now();
            params.callbacks.onStatus(
                'executing',
                variantCount > 1 ? `正在提交生成 ${index + 1}/${variantCount}…` : '正在提交生成…',
            );
            params.callbacks.onMindTrace?.({
                id: stepId,
                kind: 'execute',
                label: variantCount > 1 ? `提交生成 ${nodeName}` : '提交生成',
                command: 'gen_image',
                status: 'running',
                startedAt: toolStartedAt,
            });
            try {
                const result = await executeAgentTool(
                    params.bridge,
                    'execute_canvas_action',
                    args,
                    genPrefs,
                    params.apiKey,
                    params.baseUrl,
                    params.callbacks.onUserChoice,
                    stepId,
                    params.signal,
                    nodeIdContext,
                    permissionContext,
                    creativeProjectRuntime,
                    loopRuntime,
                    shouldConnectAllTaskRefs(),
                );
                const submittedIds = getConfirmedSubmittedGenerationNodeIds(result);
                if (submittedIds.length) rememberSubmittedNodeIds(submittedIds);
                updateAgentNodeIdContext(
                    nodeIdContext,
                    'execute_canvas_action',
                    args,
                    result,
                    resolveCanvasAgentActionPayload,
                );
                const generationReceipts = buildGenerationReceipts(
                    'execute_canvas_action',
                    args,
                    result,
                    params.bridge,
                    referencePlan,
                    nodeIdContext,
                    genPrefs,
                );
                const step: ChatAgentToolStep = {
                    id: stepId,
                    tool: 'execute_canvas_action',
                    action: 'gen_image',
                    summary: result.summary,
                    ok: result.ok,
                    status: result.ok ? 'done' : 'error',
                    command: 'gen_image',
                    targetNodeId: result.targetNodeId || result.nodeId,
                    submittedNodeIds: result.submittedNodeIds,
                    generation: generationReceipts[0],
                    generations: generationReceipts.length > 0 ? generationReceipts : undefined,
                };
                toolSteps.push(step);
                params.callbacks.onToolStep(step);
                params.callbacks.onMindTrace?.({
                    id: stepId,
                    kind: 'execute',
                    label: result.ok ? nodeName : result.summary,
                    command: 'gen_image',
                    ok: result.ok,
                    status: result.ok ? 'done' : 'error',
                    startedAt: toolStartedAt,
                    endedAt: Date.now(),
                });
                if (result.ok && submittedIds.length > 0) submittedAny = true;
            } catch (error) {
                if (error instanceof DOMException && error.name === 'AbortError') throw error;
            }
        }
        return submittedAny;
    };

    params.callbacks.onStatus('thinking', '理解任务…');
    params.callbacks.onMindTrace?.({
        id: 'intent-resolved',
        kind: 'plan',
        label: intent.summary,
        command: `task=${intent.taskClass} · mode=${loopMode} · ask=${askPolicy} · ${
            (intent.demandAtoms || []).join('+') || '需求未拆'
        }${intent.videoDepth && intent.videoDepth !== 'none' ? ` · 视频${intent.videoDepth}` : ''}`,
        status: 'done',
    });
    if (params.activeSkill) {
        params.callbacks.onMindTrace?.({
            id: 'skill-bound',
            kind: 'plan',
            label: `按 Skill「${params.activeSkill.name}」执行`,
            command: '已绑定用户选定的工作流',
            status: 'done',
        });
    }
    params.callbacks.onMindTrace?.({
        id: 'plan-start',
        kind: 'plan',
        label: '分析任务',
        command: 'Agent 启动',
        status: 'running',
    });

    const attachedImageParts = collectLookImageParts(userContent, chatAssets);
    const shouldLookFirst =
        loopMode === 'execute' &&
        attachedImageParts.length > 0 &&
        chatImageCount > 0;
    if (shouldLookFirst) {
        params.callbacks.onMindTrace?.({
            id: 'pixel-lookahead',
            kind: 'observe',
            label: '正在阅读参考图',
            command: announceAgentWork(
                '看参考',
                spokenDeliverableCount >= 2 ? `生成${spokenDeliverableCount}张` : '按分析出图',
            ) || (askMode === 'inquire' ? '先看再问' : '看图后发送'),
            status: 'running',
        });
        params.callbacks.onStatus('thinking', '正在阅读参考图…');
        const pixelFacts = await readAttachedReferencePixelFacts({
            baseUrl: params.baseUrl,
            apiKey: params.apiKey,
            modelName: params.modelName,
            apiProtocol: params.apiProtocol,
            nativeChat: params.nativeChat,
            signal: params.signal,
            userText: params.userText,
            imageCount: chatImageCount,
            imageParts: attachedImageParts,
            standingBrief: formatStandingBriefBlock(loopRuntime.standingBrief, { forLookahead: true }),
        });
        if (params.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
        }
        loopRuntime.pixelLookaheadAttempted = true;
        if (pixelFacts) {
            loopRuntime.pixelFacts = stripAgentProductLeak(pixelFacts);
            loopRuntime.standingBrief = mergeStandingBrief(
                loopRuntime.standingBrief,
                extractStandingBrief(loopRuntime.pixelFacts),
            );
            runContext.pixelFacts = loopRuntime.pixelFacts;
            runContext.standingBrief = loopRuntime.standingBrief;
            loopRuntime.referencePool = upsertChatAgentReferencePool({
                previous: loopRuntime.referencePool || params.referencePool,
                assets: chatAssets,
                pixelFacts: loopRuntime.pixelFacts,
                standingBrief: loopRuntime.standingBrief,
            });
            runContext.referencePool = loopRuntime.referencePool;
            params.callbacks.onReferencePoolUpdate?.(loopRuntime.referencePool);
            loopRuntime.resolvedAxes = collectResolvedAxesFromBrief({
                userText: params.userText,
                pixelFacts: loopRuntime.pixelFacts,
                prefsRatio: genPrefs.ratio,
                answers: (loopRuntime.resolvedAxes || [])
                    .filter((item) => item.source.kind === 'answer')
                    .map((item) => ({ axis: item.axis, question: item.source.kind === 'answer' ? item.source.question : '', value: item.value })),
            });
            const ratioAfterLook = refreshResolvedRatio();
            if (ratioAfterLook.ratio && ratioAfterLook.source === 'source_snap') {
                params.callbacks.onMindTrace?.({
                    id: 'ratio-snap',
                    kind: 'plan',
                    label: `比例按参考图吸附 ${ratioAfterLook.ratio}`,
                    command: ratioAfterLook.sourceSize
                        ? `${ratioAfterLook.sourceSize.width}×${ratioAfterLook.sourceSize.height}`
                        : '画幅吸附',
                    status: 'done',
                });
            }
            messages.push({
                role: 'user',
                content: buildPixelFactsInjectionMessage(
                    loopRuntime.pixelFacts,
                    formatStandingBriefBlock(loopRuntime.standingBrief),
                    Boolean(params.activeSkill),
                ),
            });
            params.callbacks.onMindTrace?.({
                id: 'pixel-lookahead',
                kind: 'observe',
                label: '参考素材分析完成',
                command: '已看清附件像素',
                status: 'done',
            });
        } else {
            params.callbacks.onMindTrace?.({
                id: 'pixel-lookahead',
                kind: 'observe',
                label: '参考图将随提问一并阅读',
                command: '预读未形成事实，本轮模型直接看图',
                status: 'done',
            });
        }
    }
    /**
     * 多张（>=2）不再走同步的模板快速通道。
     *
     * 原先的条件是 `resolveAgentFastGenCount(...) >= 2 || (auto && !needsSetPlanning)`，
     * 也就是**只要用户说要 2 张以上，就在这一处用模板一次性拼出全部 prompt 并提交**，
     * 模型根本没有机会为任何一张单独思考。
     *
     * 后果就是你看到的三个现象：
     *   - 节点名是「海报1 / 海报2」（`inferAgentFastGenNodeName` 的兜底模板）
     *   - 每张的差异是 `FAST_VARIANT_HINTS` 里按序号取的固定文案，不是想出来的
     *   - 第 4 张往后和第 1 张之间没有共同约束（风格契约在旧逻辑里会返回空串），越出越不像一套
     *
     * 走模型循环之后：
     *   - 每张 `gen_image` 是模型自己写的 prompt（这是 Qiaodoumayi 的形态）
     *   - 节点名由模型给（实测里会出现「百日宴邀请函 - 抱奶瓶款」这种）
     *   - 工具调用**本来就是逐个 await 执行**的（见下方 orderedToolCalls 循环），
     *     所以卡片会一张一张落下来，而不是整批弹出
     *   - 数量不够时已有补齐机制兜底：批量任务只回文字不调工具会被要求补齐剩余张数
     *     （见「批量任务尚未完成：已提交 X/Y 张」那段），auto 续跑也会继续补齐
     *
     * 单张仍然走快速通道 —— 那种情况下没有"每张不同"的问题，省一轮模型往返是划算的。
     */
    if (
        loopMode === 'execute' &&
        !params.activeSkill &&
        !isChatAgentContinuationText(params.userText) &&
        resolveAgentFastGenCount(params.userText) <= 1 &&
        askMode === 'auto' &&
        !loopRuntime.ratioAskPending &&
        !needsAgentSetPlanning(params.userText)
    ) {
        params.callbacks.onStatus('executing', '正在提交生成…');
        const launched = await tryDispatchFastGenImage('');
        if (launched && submittedMeetsGoal()) {
            return finishBecauseSubmitted('已提交生成。');
        }
    }
    if (skillDirectionGateActive) {
        // 原本这里是「本轮只调用 ask_user_choice」的硬性指令。改成建议：
        // Skill 正文要求先选方向，但判断「当前请求是否已经足够明确」的是模型。
        messages.push({
            role: 'user',
            content: loopRuntime.pixelFacts
                ? '本 Skill 要求先让用户选方向。如果当前请求还不够明确，本轮调用一次 ask_user_choice 给出 3～5 个从 Skill 步骤和已看见的特征推导的方向；若用户已经把方向说清楚了，直接执行，不要再确认一遍。不要写像素报告。'
                : '本 Skill 要求先让用户选方向。如果附件和用户原话还不足以定方向，本轮调用一次 ask_user_choice 给出 3～5 个方向；不足以判断时先看懂图再问。若方向已经明确，直接执行。',
        });
    } else if (
        inquireGateActive
        || (
            askMode === 'auto'
            && needsAgentSetPlanning(params.userText)
            && loopMode === 'execute'
            && !isChatAgentContinuationText(params.userText)
        )
    ) {
        messages.push({
            role: 'user',
            content: formatAgentDeliverablePlanNudge({
                askMode,
                userText: params.userText,
                hasPixelFacts: Boolean(loopRuntime.pixelFacts),
                skillName: params.activeSkill?.name,
            }),
        });
    }

    try {
    let progressMessageIndex = -1;
    for (let round = 0; round < maxAgentRounds; round += 1) {
        throwIfAborted(params.signal);
        applyPendingPromote();
        roundsUsed += 1;
        const mutationOnlyThisRound = mutationOnlyNextRound;
        mutationOnlyNextRound = false;
        if (round > 0 && loopMode === 'execute' && askPolicy === 'must_not_ask' && !hasCanvasMutationToolSteps(toolSteps)) {
            forceToolsNextRound = true;
        }
        const skillAskOnlyThisRound =
            skillDirectionGateActive && !loopRuntime.skillDirectionResolved;
        const inquireAskOnlyThisRound = Boolean(
            inquireGateActive
            && !skillAskOnlyThisRound
            && !mutationOnlyThisRound
            && !loopRuntime.ratioAskPending,
        );
        const ratioAskOnlyThisRound = Boolean(loopRuntime.ratioAskPending) && !skillAskOnlyThisRound;
        const canvasViewOnlyThisRound = Boolean(
            !ratioAskOnlyThisRound
            && !skillAskOnlyThisRound
            && !inquireAskOnlyThisRound
            && referenceAnalysisBlocksGeneration(loopRuntime.referencePlan, loopRuntime.chatAssets?.length || 0)
            && !loopRuntime.referenceAnalysisWaived
            && loopRuntime.referenceAnalysisComplete
            && !loopRuntime.referenceAnalysisComplete(),
        );
        const roundPlanId = `plan-round-${round}`;
        const roundStartedAt = Date.now();
        params.callbacks.onMindTrace?.({
            id: roundPlanId,
            kind: 'plan',
            label: skillAskOnlyThisRound
                ? '读取 Skill 并给出方向'
                : ratioAskOnlyThisRound
                  ? '询问画幅'
                : canvasViewOnlyThisRound
                  ? '查看画布'
                : inquireAskOnlyThisRound
                  ? canvasAgentProcessingStepLabels().selecting
                : mutationOnlyThisRound
                  ? '按选定方向执行'
                  : round === 0
                    ? canvasAgentProcessingStepLabels().analyzing
                    : canvasAgentProcessingStepLabels().choosing,
            command: skillAskOnlyThisRound
                ? `选定方向 · 第 ${round + 1} 轮`
                : inquireAskOnlyThisRound
                  ? `问询 · 第 ${round + 1} 轮`
                : mutationOnlyThisRound
                  ? `执行任务 · 第 ${round + 1} 轮`
                  : `模型推理 · 第 ${round + 1} 轮`,
            status: 'running',
        });

        prepareAgentMessagesForRound(
            messages,
            round,
            params.chatImageAssets ?? [],
            // 本地缓存只保留「上一轮刚看过」的那一张。目标没出完也把更早的 data: 换成文字，避免每轮重发像素。
            preserveVisionMediaForNextRound || (!isCanvasLocalCacheMode() && !submittedMeetsGoal()),
        );
        preserveVisionMediaForNextRound = false;
        if (messages[0]?.role === 'system') {
            messages[0] = { role: 'system', content: assembleSystemPrompt() };
        }
        // P0 稳定 system：进度改为每轮一条 user 消息（移除旧进度、追加到末尾，形成新 turn）
        {
            const progressText = buildAgentProgressMessage({
                mutationCount: runContext.toolCalls.filter(
                    (call) => call.tool === 'execute_canvas_action' && call.ok,
                ).length,
                submittedCount: batchSubmittedCount,
                roundsUsed,
                maxRounds: maxAgentRounds,
                lastMutationRound,
            });
            if (progressMessageIndex >= 0 && progressMessageIndex < messages.length) {
                messages.splice(progressMessageIndex, 1);
            }
            messages.push({ role: 'user', content: progressText });
            progressMessageIndex = messages.length - 1;
        }
        if (round === 0 && ratioAskOnlyThisRound) {
            messages.push({
                role: 'user',
                content: `${formatIntelligentRatioAskLine(genPrefs.resolvedModelId || genPrefs.modelId, genPrefs.geminiImageFormat)}\n本轮只调用 ask_user_choice，问要什么比例。`,
            });
        } else if (round === 0 && canvasViewOnlyThisRound) {
            messages.push({
                role: 'user',
                content: '本轮有新参考图。先调用 get_canvas_state 或 analyze_canvas_images 看清画布，不要 gen_image，也不要说没有读取画布的工具。',
            });
        }

        params.callbacks.onStatus(
            'thinking',
            skillAskOnlyThisRound
                ? `选定方向中 · 第 ${round + 1} 轮`
                : ratioAskOnlyThisRound
                  ? `询问画幅 · 第 ${round + 1} 轮`
                : canvasViewOnlyThisRound
                  ? `查看画布 · 第 ${round + 1} 轮`
                : mutationOnlyThisRound
                  ? `执行任务中 · 第 ${round + 1} 轮`
                  : `模型推理中 · 第 ${round + 1} 轮`,
        );
        const { message } = await callAgentCompletion({
            baseUrl: params.baseUrl,
            apiKey: params.apiKey,
            modelName: params.modelName,
            messages,
            signal: params.signal,
            apiProtocol: params.apiProtocol,
            nativeChat: params.nativeChat,
            webSearchEnabled: params.webSearchEnabled,
            reasoningEffort: skillAskOnlyThisRound || inquireAskOnlyThisRound ? 'low' : params.reasoningEffort,
            deterministicTools: skillAskOnlyThisRound || inquireAskOnlyThisRound,
            tools: selectCanvasAgentRoundTools({
                loopMode,
                taskClass: intent.taskClass,
                skillAskOnly: skillAskOnlyThisRound,
                inquireAskOnly: inquireAskOnlyThisRound,
                ratioAskOnly: ratioAskOnlyThisRound,
                canvasViewOnly: canvasViewOnlyThisRound,
                mutationOnly: mutationOnlyThisRound && !params.activeSkill,
                skillAlreadyBound: Boolean(params.activeSkill),
                skillDirectionResolved: Boolean(loopRuntime.skillDirectionResolved),
                allowCreativeDefinition:
                    creativeProjectRuntime.definitionRequired &&
                    !creativeProjectRuntime.definitionCommittedThisTurn,
                imageTaskOnly: params.activeSkill
                    ? !skillAskOnlyThisRound && loopMode === 'execute'
                    : isDirectImageTask(intent, false),
            }),
            toolChoice:
                forceToolsNextRound || mutationOnlyThisRound || skillAskOnlyThisRound || inquireAskOnlyThisRound || ratioAskOnlyThisRound || canvasViewOnlyThisRound
                    ? 'required'
                    : 'auto',
            onStreamDelta: (delta) => {
                if (delta.status) {
                    params.callbacks.onStatus('thinking', delta.status);
                }
                if (delta.reasoning) {
                    params.callbacks.onReasoning?.(delta.reasoning);
                }
                const visibleContent = stripChatAgentReasoningMarkup(delta.content);
                if (visibleContent) {
                    params.callbacks.onTextDraft?.(visibleContent);
                }
                if (delta.toolCallCount > 0) {
                    params.callbacks.onStatus(
                        'thinking',
                        skillAskOnlyThisRound
                            ? '正在给出方向选项…'
                            : inquireAskOnlyThisRound
                              ? '正在准备问询选项…'
                            : mutationOnlyThisRound
                              ? `正在组装画布动作 · ${delta.toolCallCount} 个工具`
                              : `模型推理中 · 第 ${round + 1} 轮 · 组装 ${delta.toolCallCount} 个工具`,
                    );
                } else if (visibleContent) {
                    const preview = visibleContent.replace(/\s+/g, ' ').slice(0, 36);
                    params.callbacks.onStatus(
                        'thinking',
                        skillAskOnlyThisRound
                            ? '正在给出方向选项…'
                            : inquireAskOnlyThisRound
                              ? '正在准备问询选项…'
                            : preview
                              ? `模型推理中 · ${preview}${visibleContent.length > 36 ? '…' : ''}`
                              : `模型推理中 · 第 ${round + 1} 轮`,
                    );
                }
            },
        });
        forceToolsNextRound = false;

        if (!message) throw new Error('Agent 未返回有效消息');
        if (message.codexUsage) params.callbacks.onCodexUsage?.(message.codexUsage as CodexChatUsage);
        if (message.openRouterReply) params.callbacks.onOpenRouterInfo?.(message.openRouterReply as OpenRouterReplyInfo);

        params.callbacks.onMindTrace?.({
            id: roundPlanId,
            kind: 'plan',
            label: skillAskOnlyThisRound
                ? '已准备方向选项'
                : mutationOnlyThisRound
                  ? '已规划执行动作'
                  : round === 0
                    ? '已完成工作流规划'
                    : '已规划下一步',
            command: `${skillAskOnlyThisRound ? '选定方向' : inquireAskOnlyThisRound ? '问询' : mutationOnlyThisRound ? '执行任务' : '模型推理'} · 用时 ${Math.max(0.1, (Date.now() - roundStartedAt) / 1000).toFixed(1)}s`,
            status: 'done',
        });
        if (round === 0) {
            params.callbacks.onMindTrace?.({
                id: 'plan-start',
                kind: 'plan',
                label: skillAskOnlyThisRound
                    ? '已读 Skill，等待选定方向'
                    : inquireAskOnlyThisRound
                      ? '等待用户选择方向'
                      : '已完成任务与画布分析',
                command: 'Agent 启动',
                status: 'done',
            });
        }

        const rawToolCalls = extractToolCallsFromMessage(message);
        const filteredTurn = filterCanvasAgentToolCalls(
            rawToolCalls,
            (call) => {
                const { args } = parseToolArguments(call.function?.arguments);
                return {
                    name: String(call.function?.name || ''),
                    action: typeof args.action === 'string' ? args.action : undefined,
                    payload: resolveCanvasAgentActionPayload(args),
                };
            },
            { askMode, inquireGateActive: inquireAskOnlyThisRound || inquireGateActive },
        );
        if (filteredTurn.dropped.length > 0) {
            params.callbacks.onMindTrace?.({
                id: `control-filter-${round}`,
                kind: 'plan',
                label: '同轮提问与生成冲突，已按控制层丢弃',
                command: filteredTurn.violations.map((item) => item.rule).join(',') || 'no_ask_while_generating',
                status: 'done',
            });
        }
        const toolCalls = filteredTurn.kept;
        const textContent = extractAssistantTextContent(message.content);
        if (textContent) lastAssistantText = textContent;
        const analyzedCount = harvestAnalyzedDeliverableCount(textContent);
        if (loopMode === 'execute' && analyzedCount >= 2 && analyzedCount > expectedGenCount.expected) {
            expectedGenCount = { expected: analyzedCount, hasGenerationGoal: true };
            const hasCountAxis = (loopRuntime.resolvedAxes || []).some((item) => item.axis === 'count');
            if (!hasCountAxis) {
                loopRuntime.resolvedAxes = [
                    ...(loopRuntime.resolvedAxes || []),
                    {
                        axis: 'count',
                        value: String(analyzedCount),
                        source: { kind: 'inferred', reason: '从本轮分析正文回收的交付件数' },
                    },
                ];
            }
        }

        if (textContent) {
            params.callbacks.onTextDraft?.(textContent);
        }

        if (toolCalls.length === 0) {
            const redesignGateBlocksExit =
                redesignGateActive && !hasDesignDirectionChoice(toolSteps);
            const skillGateBlocksExit =
                skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps);
            const inquireGateBlocksExit = Boolean(inquireGateActive && !skillAskOnlyThisRound);

            if (redesignGateBlocksExit && round < maxAgentRounds - 1) {
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-redesign-gate-${round}`,
                    kind: 'plan',
                    label: '提醒先征询设计方向',
                    command: '重新设计门禁：须 ask_user_choice',
                    status: 'done',
                });
                messages.push({
                    role: 'assistant',
                    content: preserveAssistantMessageContent(message, textContent),
                });
                messages.push({
                    role: 'user',
                    content: REDESIGN_DIRECTION_GATE_NUDGE,
                });
                params.callbacks.onStatus('thinking', '等待选定设计方向…');
                continue;
            }

            if (skillGateBlocksExit) {
                const pickedFromText = await tryCommitParsedSkillDirection({
                    text: textContent,
                    round,
                    onUserChoice: params.callbacks.onUserChoice,
                    signal: params.signal,
                    toolSteps,
                    callbacks: params.callbacks,
                });
                if (pickedFromText) {
                    skillDirectionGateActive = false;
                    loopRuntime.skillDirectionGateActive = false;
                    loopRuntime.skillDirectionResolved = true;
                    loopRuntime.skillDirectionChoice = {
                        id: pickedFromText.selectedId,
                        label: pickedFromText.label,
                    };
                    messages.push({
                        role: 'assistant',
                        content: preserveAssistantMessageContent(message, textContent),
                    });
                    messages.push({
                        role: 'user',
                        content: buildDirectionResolvedExecuteNudge(pickedFromText.label, params.activeSkill),
                    });
                    forceToolsNextRound = true;
                    mutationOnlyNextRound = true;
                    params.callbacks.onStatus('thinking', '已选定方向，开始执行…');
                    continue;
                }
                if (round < maxAgentRounds - 1) {
                    forceToolsNextRound = true;
                    params.callbacks.onMindTrace?.({
                        id: `nudge-skill-gate-${round}`,
                        kind: 'plan',
                        label: '提醒先给出 Skill 方向选项',
                        command: 'Skill 方向门禁：须 ask_user_choice(skill_direction)',
                        status: 'done',
                    });
                    messages.push({
                        role: 'assistant',
                        content: preserveAssistantMessageContent(message, textContent),
                    });
                    messages.push({
                        role: 'user',
                        content: SKILL_DIRECTION_GATE_NUDGE,
                    });
                    params.callbacks.onStatus('thinking', '等待选定 Skill 方向…');
                    continue;
                }
            }

            if (inquireGateBlocksExit && round < maxAgentRounds - 1) {
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-inquire-gate-${round}`,
                    kind: 'plan',
                    label: '提醒先向用户提问',
                    command: '问询门禁：须 ask_user_choice',
                    status: 'done',
                });
                messages.push({
                    role: 'assistant',
                    content: preserveAssistantMessageContent(message, textContent),
                });
                messages.push({
                    role: 'user',
                    content: formatInquireGateNudge(askDecision.trigger),
                });
                params.callbacks.onStatus('thinking', '等待用户选择方向…');
                continue;
            }

            // 生成 API 已提交达标：文字收尾即可，不要再开一轮发送/推理动画。
            if (submittedMeetsGoal()) {
                return finishBecauseSubmitted(textContent);
            }

            const needsInquiryChoice =
                !autoContinue &&
                !redesignGateBlocksExit &&
                !hasCanvasMutationToolSteps(toolSteps) &&
                !isAgentUserSelectionText(params.userText) &&
                messageLooksLikePendingUserInquiry(textContent);

            if (needsInquiryChoice && inquiryChoiceNudgeCount < 3 && round < maxAgentRounds - 1) {
                inquiryChoiceNudgeCount += 1;
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-inquiry-${round}`,
                    kind: 'plan',
                    label: '提醒用 ask_user_choice 展示选项',
                    command: '正文征询未走工具，自动续跑',
                    status: 'done',
                });
                messages.push({
                    role: 'assistant',
                    content: preserveAssistantMessageContent(message, textContent),
                });
                messages.push({
                    role: 'user',
                    content: buildUserInquiryChoiceNudge(textContent),
                });
                params.callbacks.onStatus('thinking', '等待你点选选项…');
                continue;
            }

            const shouldNudgeExecution =
                loopMode === 'execute' &&
                !redesignGateBlocksExit &&
                !skillGateBlocksExit &&
                !needsInquiryChoice &&
                executionNudgeCount < (autoContinue ? 3 : 1) &&
                round < maxAgentRounds - 1 &&
                ((autoContinue && ['image', 'video', 'series', 'project'].includes(intent.outputKind)) ||
                    isAgentUserSelectionText(params.userText) ||
                    assistantClaimsCanvasWork(textContent) ||
                    (assistantClaimsCompletedAll(textContent) && !hasCanvasMutationToolSteps(toolSteps)));

            if (shouldNudgeExecution) {
                executionNudgeCount += 1;
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-exec-${round}`,
                    kind: 'plan',
                    label: '提醒执行画布工具',
                    command: '模型未调用工具，自动续跑',
                    status: 'done',
                });
                messages.push({
                    role: 'assistant',
                    content: preserveAssistantMessageContent(message, textContent),
                });
                messages.push({
                    role: 'user',
                    content: loopRuntime.ratioAskPending
                    ? `${formatIntelligentRatioAskLine(genPrefs.resolvedModelId || genPrefs.modelId, genPrefs.geminiImageFormat)}\n本轮只调用 ask_user_choice。`
                    : canvasViewOnlyThisRound
                      ? '本轮有新参考图。先调用 get_canvas_state 或 analyze_canvas_images 看清，再 gen_image。不要重复提交被拦截的生成，也不要说没有看画布的工具。'
                      : AGENT_EXECUTION_NUDGE,
                });
                params.callbacks.onStatus('thinking', '继续执行画布操作…');
                continue;
            }

            // 批量任务：模型只回文字没调工具时，直接要求补齐剩余张数，不允许文字收尾
            if (
                expectedGenCount.expected > 1 &&
                batchSubmittedCount < expectedGenCount.expected &&
                round < maxAgentRounds - 1
            ) {
                const remaining = expectedGenCount.expected - batchSubmittedCount;
                const routing = !referencePlan.singleOutputByDefault
                    ? '按你对实际像素的理解，为每个独立成品选择真正需要的参考；不要套固定 UI/角色连线表。'
                    : '按该任务的实际参考职责完成节点连线后再发送。';
                messages.push({
                    role: 'user',
                    content: `批量任务尚未完成：已提交 ${batchSubmittedCount}/${expectedGenCount.expected} 张。${routing} 请立即调用 execute_canvas_action 补齐剩余 ${remaining} 张，不要只回复文字。`,
                });
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-batch-text-${round}`,
                    kind: 'plan',
                    label: `批量未完成 ${batchSubmittedCount}/${expectedGenCount.expected}`,
                    command: '文字回复不可收尾，强制继续提交',
                    status: 'done',
                });
                params.callbacks.onStatus('thinking', '批量任务未完成，强制继续提交…');
                continue;
            }

            // P0 画布真相完成闭环：模型只回文字时，用画布真实启动数量对账，缺额强制续跑
            // Skill / 设计方向还没选时不要拿「生成数量不足」续跑，否则会空转十几轮。
            {
                const truthRepair =
                    skillGateBlocksExit || redesignGateBlocksExit
                        ? null
                        : agentTruthShortfallRepair(params.bridge.getState(), expectedGenCount, submittedThisRun);
                if (truthRepair && round < maxAgentRounds - 1) {
                    messages.push({
                        role: 'assistant',
                        content: preserveAssistantMessageContent(message, textContent),
                    });
                    messages.push({ role: 'user', content: truthRepair });
                    forceToolsNextRound = true;
                    params.callbacks.onMindTrace?.({
                        id: `nudge-truth-text-${round}`,
                        kind: 'observe',
                        label: '画布真相对账：生成数量不足',
                        command: '强制续跑补齐目标数量',
                        status: 'done',
                    });
                    params.callbacks.onStatus('thinking', '生成数量不足，继续补齐…');
                    continue;
                }
            }

            const exitVerification = verifyAgentRunContext(runContext, params.bridge.getState());
            const hasMutations = hasCanvasMutationToolSteps(toolSteps);
            const needsRepair =
                !skillGateBlocksExit &&
                !redesignGateBlocksExit &&
                hasMutations &&
                autoRepairCount < MAX_AUTO_REPAIR_ROUNDS &&
                (exitVerification.status === 'error' || exitVerification.status === 'incomplete') &&
                Boolean(exitVerification.repairPrompt);
            if (needsRepair && round < maxAgentRounds - 1) {
                autoRepairCount += 1;
                messages.push({
                    role: 'assistant',
                    content: preserveAssistantMessageContent(message, textContent),
                });
                messages.push({ role: 'user', content: exitVerification.repairPrompt || '' });
                forceToolsNextRound = true;
                params.callbacks.onStatus('thinking', '验证未通过，继续修复…');
                continue;
            }

            const finalText =
                needsRepair
                ? `${exitVerification.message}\n${exitVerification.repairPrompt}`
                : redesignGateBlocksExit
                ? textContent || '请先选择设计方向，我再按你的选择生成。'
                : needsInquiryChoice
                  ? textContent || '请在下方点选选项，无需打字。'
                  : assistantClaimsCompletedAll(textContent) && !hasCanvasMutationToolSteps(toolSteps)
                    ? '画布操作未能真正执行（模型未调用工具）。请重试，或换用 Gemini 等工具调用更稳定的模型。'
                    : textContent ||
                      (hasCanvasMutationToolSteps(toolSteps) ||
                      messageHasPendingAgentConfirmation(textContent)
                          ? ''
                          : '已完成。');
            if (finalText) {
                const waitingForUser =
                    redesignGateBlocksExit ||
                    needsInquiryChoice ||
                    messageLooksLikePendingUserInquiry(finalText);
                runContext.completion = waitingForUser
                    ? { status: 'waiting', condition: 'waiting_for_user' }
                    : exitVerification.status === 'verified'
                      ? {
                            status: 'verified',
                            condition: exitVerification.message,
                            verifiedAt: Date.now(),
                        }
                      : {
                            status: exitVerification.status,
                            condition: exitVerification.message,
                        };
                params.callbacks.onStatus(
                    waitingForUser
                        ? 'waiting_choice'
                        : exitVerification.status === 'verified' || !hasMutations
                          ? 'done'
                          : 'thinking',
                );
                params.callbacks.onTextUpdate(finalText);
            } else {
                runContext.completion = {
                    status: exitVerification.status,
                    condition: exitVerification.message,
                    verifiedAt: exitVerification.status === 'verified' ? Date.now() : undefined,
                };
                params.callbacks.onStatus(exitVerification.status === 'waiting' ? 'waiting_choice' : 'done');
            }
            return { content: finalText, toolSteps, runContext };
        }

        messages.push({
            role: 'assistant',
            content: preserveAssistantMessageContent(message, textContent),
            tool_calls: toolCalls,
            ...(isOpenRouterUrl(params.baseUrl) && Array.isArray(message.reasoning_details) ? { reasoning_details: message.reasoning_details } : {}),
            ...(isOpenRouterUrl(params.baseUrl) && Array.isArray(message.annotations) ? { annotations: message.annotations } : {}),
        });

        if (textContent) {
            const thoughtPreview = stripAskConfirmationCopy(textContent);
            if (thoughtPreview) {
                params.callbacks.onMindTrace?.({
                    id: `thought-${round}`,
                    kind: 'thought',
                    label: 'Brief',
                    preview:
                        thoughtPreview.length > MAX_MIND_PREVIEW_CHARS
                            ? `${thoughtPreview.slice(0, MAX_MIND_PREVIEW_CHARS)}…`
                            : thoughtPreview,
                    status: 'done',
                });
            }
        }

        params.callbacks.onStatus('executing');

        const toolStepCountBeforeRound = toolSteps.length;
        // 方向门禁下优先处理用户选择。
        const toolPriority = (call: OpenAiToolCall) => {
            const name = String(call.function?.name || '');
            if (
                (redesignGateActive || skillDirectionGateActive || inquireAskOnlyThisRound) &&
                name === 'ask_user_choice'
            ) {
                return 0;
            }
            return 1;
        };
        const orderedToolCalls = [...toolCalls].sort((a, b) => toolPriority(a) - toolPriority(b));

        for (let callIndex = 0; callIndex < orderedToolCalls.length; callIndex += 1) {
            const call = orderedToolCalls[callIndex];
            if (params.signal?.aborted) {
                const remaining = orderedToolCalls.slice(callIndex);
                const pendingToolCalls = remaining.map((item) => {
                    const name = String(item.function?.name || '').trim() || 'execute_canvas_action';
                    const parsed = parseToolArguments(item.function?.arguments);
                    const action = typeof parsed.args.action === 'string' ? parsed.args.action : undefined;
                    const id = item.id || `${name}-${round}-${callIndex}`;
                    markReceiptAbortedBeforeDispatch({
                        requestId: id,
                        runId: getActiveProductionRun()?.id || productionCheckpoint?.runId || 'unknown',
                        projectId: params.bridge.getState().projectId,
                        tool: name,
                        action,
                    });
                    return {
                        toolCallId: id,
                        tool: name,
                        action,
                        summary: action ? `${name} · ${action}` : name,
                        abortReason: 'ABORTED_BEFORE_DISPATCH' as const,
                    };
                });
                persistProductionCheckpoint(pendingToolCalls);
                throwIfAborted(params.signal);
            }
            throwIfAborted(params.signal);
            const toolName = String(call.function?.name || '').trim();
            const { args, parseError } = parseToolArguments(call.function?.arguments);
            const stepId = call.id || `${toolName}-${round}-${toolSteps.length}`;

            // P1 防幻觉：模型拼出坏 JSON 参数时，不静默执行空参数，直接回传 repair 提示
            if (parseError) {
                const stepSummary = `工具参数解析失败（${toolName}）`;
                const command = String(call.function?.name || toolName);
                const metaText = `参数 JSON 解析失败: ${parseError.slice(0, 100)}`;
                params.callbacks.onStatus('executing', stepSummary);
                params.callbacks.onMindTrace?.({
                    id: stepId,
                    kind: traceKindForTool(toolName),
                    label: stepSummary,
                    command,
                    status: 'error',
                    ok: false,
                });
                params.callbacks.onToolStepStart?.({
                    id: stepId,
                    tool: toolName,
                    summary: stepSummary,
                    command,
                    meta: metaText,
                });
                recordAgentToolResult(runContext, {
                    toolCallId: stepId,
                    tool: toolName,
                    ok: false,
                    content: JSON.stringify({ ok: false, error: parseError }),
                    summary: stepSummary,
                });
                const step: ChatAgentToolStep = {
                    id: stepId,
                    tool: toolName,
                    summary: stepSummary,
                    ok: false,
                    status: 'error',
                    command,
                    meta: metaText,
                };
                toolSteps.push(step);
                params.callbacks.onToolStep(step);
                messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    content: JSON.stringify({
                        ok: false,
                        error: 'tool_arguments_json_parse_error',
                        detail: parseError,
                        hint: '请重新调用该工具，确保 arguments 是合法完整的 JSON 对象；不要拼接残缺 JSON。',
                    }),
                });
                continue;
            }

            const stepSummary = summarizeToolStep(toolName, args);
            const command = buildToolCommand(toolName, args);
            const toolStartedAt = Date.now();

            /**
             * 同轮出现多个生成调用时，把批次位置带进进度文案。
             *
             * 用户看到的是「生成图片（第 2/3 张）」，而不是三次一模一样的「生成图片」。
             * 这是"一张张发"观感的一半 —— 另一半是循环本身逐个 await
             * （每张落定了才做下一张），所以卡片一张张出现而不是整批弹出。
             * 单张时不加后缀。
             */
            const isGenAction = (item: (typeof orderedToolCalls)[number]): boolean => {
                const { args: itemArgs } = parseToolArguments(item.function?.arguments);
                return itemArgs.action === 'gen_image' || itemArgs.action === 'create_image_series';
            };
            const genBatchTotal = orderedToolCalls.filter(isGenAction).length;
            const shownSummary = genBatchTotal > 1 && isGenAction(call)
                ? `${stepSummary}（第 ${orderedToolCalls.slice(0, callIndex).filter(isGenAction).length + 1}/${genBatchTotal} 张）`
                : stepSummary;

            if (toolName === 'ask_user_choice') {
                params.callbacks.onStatus('waiting_choice', shownSummary);
            } else {
                params.callbacks.onStatus('executing', shownSummary);
            }

            params.callbacks.onMindTrace?.({
                id: stepId,
                kind: traceKindForTool(toolName),
                label: shownSummary,
                command,
                status: 'running',
                startedAt: toolStartedAt,
            });

            params.callbacks.onToolStepStart?.({
                id: stepId,
                tool: toolName,
                action: typeof args.action === 'string' ? args.action : undefined,
                summary: shownSummary,
                command,
            });

            let result: Awaited<ReturnType<typeof executeAgentTool>>;
            try {
                result = await executeAgentTool(
                params.bridge,
                toolName,
                args,
                genPrefs,
                params.apiKey,
                params.baseUrl,
                params.callbacks.onUserChoice,
                call.id,
                params.signal,
                nodeIdContext,
                permissionContext,
                creativeProjectRuntime,
                loopRuntime,
                shouldConnectAllTaskRefs(),
            );
            } catch (toolError) {
                if (toolError instanceof DOMException && toolError.name === 'AbortError') {
                    const remaining = orderedToolCalls.slice(callIndex + 1);
                    persistProductionCheckpoint(remaining.map((item, index) => {
                        const name = String(item.function?.name || '').trim() || 'execute_canvas_action';
                        const parsed = parseToolArguments(item.function?.arguments);
                        const action = typeof parsed.args.action === 'string' ? parsed.args.action : undefined;
                        const id = item.id || `${name}-${round}-remain-${index}`;
                        markReceiptAbortedBeforeDispatch({
                            requestId: id,
                            runId: getActiveProductionRun()?.id || productionCheckpoint?.runId || 'unknown',
                            projectId: params.bridge.getState().projectId,
                            tool: name,
                            action,
                        });
                        return {
                            toolCallId: id,
                            tool: name,
                            action,
                            summary: action ? `${name} · ${action}` : name,
                            abortReason: 'ABORTED_BEFORE_DISPATCH' as const,
                        };
                    }));
                }
                throw toolError;
            }
            recordAgentToolResult(runContext, {
                toolCallId: stepId,
                tool: toolName,
                action: typeof args.action === 'string' ? args.action : undefined,
                ok: result.ok,
                content: result.content,
                targetNodeId: result.targetNodeId,
                submittedNodeIds: result.submittedNodeIds,
                summary: result.summary,
            });
            if (
                result.ok &&
                toolName === 'execute_canvas_action' &&
                isGenerationMutationAction(
                    String(args.action || '').trim(),
                    args.payload && typeof args.payload === 'object'
                        ? args.payload as Record<string, unknown>
                        : resolveCanvasAgentActionPayload(args),
                )
            ) {
                const refreshedState = params.bridge.getState();
                runContext.latestStateVersion =
                    refreshedState.stateVersion ?? refreshedState.updatedAt;
            }

            if (result.ok && toolName === 'execute_canvas_action' && creativeProjectRuntime?.current) {
                const action = String(args.action || '').trim();
                if (isGenerationMutationAction(action, resolveCanvasAgentActionPayload(args))) {
                    const generationNodeIds = getConfirmedSubmittedGenerationNodeIds(result);
                    rememberSubmittedNodeIds(generationNodeIds);
                    if (generationNodeIds.length > 0) {
                        let advanced = creativeProjectRuntime.current;
                        generationNodeIds.forEach((nodeId, index) => {
                            // 每个真实 dispatch ack 单独归属：quantity=1 的并列任务逐项打勾；
                            // quantity=N 的单任务会持续接收直到数量满足后再打勾。
                            const openTasks = advanced.tasks
                                .filter(isOpenCreativeProductionTask)
                                .filter((item) => item.generationNodeIds.length < Math.max(1, item.quantity));
                            const pendingTasks = openTasks.filter((item) => item.status === 'pending');
                            const remaining = generationNodeIds.length - index;
                            const task =
                                openTasks.find((item) => isCreativeGenerationTask(item)
                                    && (item.status === 'approved' || item.status === 'generating'))
                                || openTasks.find((item) => item.status === 'approved' || item.status === 'generating')
                                || pendingTasks.find((item) => item.quantity === remaining)
                                || pendingTasks.find((item) => item.quantity <= remaining)
                                || pendingTasks[0];
                            if (task) advanced = markCreativeProjectTaskSubmitted(advanced, task.id, nodeId);
                        });
                        creativeProjectRuntime.current = advanced;
                        creativeProjectRuntime.notify(advanced);
                    }
                }
            }

            updateAgentNodeIdContext(nodeIdContext, toolName, args, result, resolveCanvasAgentActionPayload);

            const meta = buildToolResultMeta(toolName, args, result, params.bridge);

            const generationReceipts = buildGenerationReceipts(
                toolName,
                args,
                result,
                params.bridge,
                referencePlan,
                nodeIdContext,
                genPrefs,
            );
            const durationSeconds = Math.max(1, Math.round((Date.now() - toolStartedAt) / 1000));
            for (const receipt of generationReceipts) {
                receipt.durationSeconds = durationSeconds;
            }
            const step: ChatAgentToolStep = {
                id: stepId,
                tool: toolName,
                action: typeof args.action === 'string' ? args.action : undefined,
                summary: result.summary,
                ok: result.ok,
                status: result.ok ? 'done' : 'error',
                command,
                meta,
                targetNodeId: result.targetNodeId,
                submittedNodeIds: result.submittedNodeIds,
                analyzedNodeIds: result.analyzedNodeIds,
                generation: generationReceipts[0],
                generations: generationReceipts.length > 0 ? generationReceipts : undefined,
                taskSnapshot: result.taskSnapshot,
            };
            toolSteps.push(step);
            params.callbacks.onMindTrace?.({
                id: stepId,
                kind: traceKindForTool(toolName),
                label: result.summary,
                command,
                meta,
                ok: result.ok,
                status: result.ok ? 'done' : 'error',
                startedAt: toolStartedAt,
                endedAt: Date.now(),
            });
            params.callbacks.onToolStep(step);

            if (result.ok && toolName === 'execute_canvas_action') {
                // 只统计执行桥明确确认的提交，不再用 targetNodeId 推断成功。
                const submittedIds = getConfirmedSubmittedGenerationNodeIds(result);
                if (submittedIds.length > 0) {
                    rememberSubmittedNodeIds(submittedIds);
                }
            }

            messages.push({
                role: 'tool',
                tool_call_id: call.id,
                content: compactToolResultContentForApi(toolName, result.content, result.summary),
            });
            if (
                !result.ok &&
                String(result.content || '').includes('generation_prompt_template_boilerplate')
            ) {
                // 模板提示词被质量门拦截后，下一轮必须继续携带原图像素，
                // 否则模型只能看到 assetId 文本，无法完成真正的视觉重写。
                preserveVisionMediaForNextRound = true;
            }
            if (result.visionParts?.some((part) => part.type === 'image_url')) {
                messages.push({ role: 'user', content: result.visionParts });
                preserveVisionMediaForNextRound = true;
            }

            if (toolName === 'analyze_canvas_images' && !result.ok) {
                loopRuntime.referenceAnalysisDenials = (loopRuntime.referenceAnalysisDenials || 0) + 1;
                if ((loopRuntime.referenceAnalysisDenials || 0) >= 2) {
                    loopRuntime.referenceAnalysisWaived = true;
                }
            }
            if (toolName === 'ask_user_choice') {
                if (result.ok) {
                    try {
                        const parsed = JSON.parse(result.content) as { label?: string; selectedId?: string };
                        const decision = refreshResolvedRatio(`${parsed.label || ''} ${parsed.selectedId || ''}`);
                        if (decision.ratio) loopRuntime.ratioAskPending = false;
                    } catch {
                        /* 选择结果不是 JSON 时保持比例提问 */
                    }
                }
                if (result.ok) {
                    try {
                        const parsed = JSON.parse(result.content) as { label?: string };
                        const label = String(parsed.label || '');
                        const qty = Math.max(
                            parseConfirmedGenerationCount(label),
                            resolveAgentSuitePages(params.userText, label).length,
                        );
                        if (qty >= 2) loopRuntime.syncExpectedGenCount?.(qty);
                    } catch {
                        /* 选择结果不是 JSON 时忽略，executeAgentTool 里已经同步过 */
                    }
                }
                if (!loopRuntime.inquireGateActive) inquireGateActive = false;
                params.callbacks.onStatus('thinking', '准备下一轮推理…');
                const choiceType = String(args.choiceType || '');
                if (result.ok && choiceType === 'design_direction') {
                    redesignGateActive = false;
                }
                // Skill 方向门禁：用户只要做出了有效选择（无论模型用 skill_direction
                // 还是 design_direction/other 承接），即视为方向已定，按 Skill 逻辑执行，
                // 不再反复弹方向选项；同时记录选定方向，后续生成提示词必须按此方向写。
                if (inquireGateActive && result.ok) {
                    inquireGateActive = false;
                    loopRuntime.inquireGateActive = false;
                    let answeredQty = 0;
                    try {
                        const parsed = JSON.parse(result.content) as { label?: string };
                        const label = String(parsed.label || '');
                        answeredQty = Math.max(
                            parseConfirmedGenerationCount(label),
                            resolveAgentSuitePages(params.userText, label).length,
                        );
                    } catch {
                        answeredQty = 0;
                    }
                    if (answeredQty >= 2) {
                        loopRuntime.syncExpectedGenCount?.(answeredQty);
                    }
                    messages.push({
                        role: 'user',
                        content: [
                            formatAgentDeliverablePlanNudge({
                                askMode: 'auto',
                                userText: answeredQty >= 2
                                    ? `${params.userText} ${answeredQty}张`
                                    : params.userText,
                                hasPixelFacts: Boolean(loopRuntime.pixelFacts),
                            }),
                            params.activeSkill
                                ? `用户已回答。现在按 Skill「${params.activeSkill.name}」正文和已选方向另写 payload.prompt 并连续 gen_image；构图、文案层级和必须保留项以 Skill 为准，不要另起通用海报，不要粘贴上一轮分析原文。`
                                : '用户已回答规划问题。现在按该回答写完整组提示词并连续 gen_image，每张职责不同。',
                        ].join(''),
                    });
                    mutationOnlyNextRound = true;
                    forceToolsNextRound = true;
                    if (params.activeSkill && !loopRuntime.skillDirectionChoice) {
                        try {
                            const parsed = JSON.parse(result.content) as {
                                selectedId?: string;
                                label?: string;
                            };
                            loopRuntime.skillDirectionChoice = {
                                id: parsed.selectedId || '',
                                label: parsed.label || parsed.selectedId || '已确认方向',
                            };
                            loopRuntime.skillDirectionResolved = true;
                        } catch {
                            loopRuntime.skillDirectionChoice = { id: '', label: '已确认方向' };
                            loopRuntime.skillDirectionResolved = true;
                        }
                    }
                }
                if (skillDirectionGateActive && result.ok) {
                    skillDirectionGateActive = false;
                    loopRuntime.skillDirectionGateActive = false;
                    loopRuntime.skillDirectionResolved = true;
                    try {
                        const parsed = JSON.parse(result.content) as {
                            selectedId?: string;
                            label?: string;
                        };
                        loopRuntime.skillDirectionChoice = {
                            id: parsed.selectedId || '',
                            label: parsed.label || parsed.selectedId || '已确认方向',
                        };
                    } catch {
                        loopRuntime.skillDirectionChoice = { id: '', label: '已确认方向' };
                    }
                    mutationOnlyNextRound = true;
                }
            }
        }

        // 本轮发送 API 已提交达标：立刻收尾，不再开下一轮推理/发送动画。
        if (submittedMeetsGoal()) {
            return finishBecauseSubmitted(textContent);
        }

        // P2 无进展检测数据：本轮是否产生了成功的画布变化
        const roundHadMutation = toolSteps
            .slice(toolStepCountBeforeRound)
            .some((step) => step.ok && step.tool === 'execute_canvas_action');
        const roundHadVisualAnalysis = toolSteps
            .slice(toolStepCountBeforeRound)
            .some((step) => step.ok && step.tool === 'analyze_canvas_images');
        if (roundHadMutation) {
            lastMutationRound = round;
            noProgressNudged = false;
        }

        // 看完参考后推进执行。像素已预读、方向已定或已成功看过一次，就不再开第二轮 analyze。
        if (
            loopMode === 'execute' &&
            roundHadVisualAnalysis &&
            !roundHadMutation &&
            expectedGenCount.hasGenerationGoal &&
            !submittedMeetsGoal() &&
            !skillDirectionGateActive &&
            !redesignGateActive &&
            !inquireGateActive &&
            round < maxAgentRounds - 1
        ) {
            const successfulAnalyzeCount = toolSteps.filter(
                (step) => step.ok && step.tool === 'analyze_canvas_images',
            ).length;
            forceToolsNextRound = true;
            const routing = !referencePlan.singleOutputByDefault
                ? '按看图结论为每个成品自由选择参考并分别提交；可并列工具调用或用有序 batch_actions，一次提交完整任务链。'
                : '把刚才分析里点名的可见物体、颜色、媒介写进 prompt，创建目标 gen-image，连上参考并 run_generation。';
            const allowAnotherLook = shouldAllowAnotherReferenceLook({
                successfulAnalyzeCount,
                hasPixelFacts: Boolean(loopRuntime.pixelFacts?.trim()),
                directionResolved: Boolean(loopRuntime.skillDirectionResolved),
            });
            if (!allowAnotherLook) mutationOnlyNextRound = true;
            const grounded =
                'prompt 必须复用刚才点名的可见名词（物件、文字原文、媒介）。不要改写成空槽填空句，也不要把系统禁令写进绘画提示词。';
            messages.push({
                role: 'user',
                content: loopRuntime.skillDirectionResolved
                    ? buildDirectionResolvedExecuteNudge(loopRuntime.skillDirectionChoice?.label, params.activeSkill)
                    : allowAnotherLook
                      ? `已完成参考图读取。${grounded} ${routing} 当前提交 ${batchSubmittedCount}/${expectedGenCount.expected}。若某张图仍未看清，可以再 analyze_canvas_images 一次。`
                      : `参考图已看清。${grounded} ${routing} 当前提交 ${batchSubmittedCount}/${expectedGenCount.expected}。立刻执行画布写操作，不要再分析或把像素报告写进正文。`,
            });
            params.callbacks.onMindTrace?.({
                id: `analysis-to-execute-${round}`,
                kind: 'plan',
                label: loopRuntime.skillDirectionResolved
                    ? '方向已选定，切换到执行'
                    : allowAnotherLook
                      ? '参考图已读取，可执行或补看一次'
                      : '参考图已看清，切换到执行',
                command: loopRuntime.skillDirectionResolved
                    ? '下一轮只建节点并发送'
                    : allowAnotherLook
                      ? '下一轮仍可分析一次，优先落实创意定义'
                      : '下一轮保存创意定义并执行画布动作',
                status: 'done',
            });
            params.callbacks.onStatus(
                'thinking',
                loopRuntime.skillDirectionResolved
                    ? '已选定方向，开始创建并发送任务…'
                    : allowAnotherLook
                      ? '参考图已读取，开始落实到提示词…'
                      : '参考图分析完成，开始创建并发送任务…',
            );
            continue;
        }

        if (
            loopMode === 'execute' &&
            referencePlanNeedsImages(referencePlan) &&
            !loopRuntime.referenceAnalysisComplete?.() &&
            !loopRuntime.skillDirectionResolved &&
            !skillDirectionGateActive &&
            expectedGenCount.hasGenerationGoal &&
            !submittedMeetsGoal() &&
            round < maxAgentRounds - 1
        ) {
            const explicitReferenceIds = referencePlan.current
                .map((item) => nodeIdContext.inputImageNodeIdByIndex[item.imageIndex])
                .filter(Boolean);
            const analyzeHint = explicitReferenceIds.length
                ? `对已显式采用的节点调用 analyze_canvas_images(nodeIds=[${explicitReferenceIds.join(', ')}])`
                : '直接重新查看本轮对话附件；先决定“采用/不采用”和像素短名称，只为正向参考显式创建 input-image 后再调用 analyze_canvas_images';
            // 下一轮继续携带附件像素。附件没有被模型采用时，不得为了分析兜底而自动落到画布。
            preserveVisionMediaForNextRound = true;
            forceToolsNextRound = true;
            messages.push({
                role: 'user',
                content: `请先${analyzeHint}。附件默认只留在对话视觉上下文，禁止把全部附件强制放上画布。看清后把一段由你撰写的目标成片写进 gen_image 的 payload.prompt（提到 @1/@2 时写出看见的构图结构、媒介、可见文字和具体道具），正向参考写入 references，不要连线。不要把用户原话或空槽填空句当绘画提示词。`,
            });
            params.callbacks.onMindTrace?.({
                id: `need-analyze-${round}`,
                kind: 'observe',
                label: '需要先分析参考图再写提示词',
                command: analyzeHint,
                status: 'done',
            });
            params.callbacks.onStatus('thinking', '先看清参考图，再写提示词…');
            continue;
        }

        if (
            loopMode === 'execute' &&
            loopRuntime.skillDirectionResolved &&
            !roundHadMutation &&
            expectedGenCount.hasGenerationGoal &&
            !submittedMeetsGoal() &&
            round < maxAgentRounds - 1
        ) {
            mutationOnlyNextRound = true;
            forceToolsNextRound = true;
            messages.push({
                role: 'user',
                content: buildDirectionResolvedExecuteNudge(loopRuntime.skillDirectionChoice?.label, params.activeSkill),
            });
            params.callbacks.onMindTrace?.({
                id: `direction-to-execute-${round}`,
                kind: 'plan',
                label: '方向已选定，切换到执行',
                command: '下一轮只建节点并发送',
                status: 'done',
            });
            params.callbacks.onStatus('thinking', '已选定方向，开始创建并发送任务…');
            continue;
        }

        const verification = verifyAgentRunContext(runContext, params.bridge.getState());
        const holdForDirectionChoice =
            (skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps))
            || (redesignGateActive && !hasDesignDirectionChoice(toolSteps));
        if (
            !holdForDirectionChoice &&
            (verification.status === 'error' || verification.status === 'incomplete') &&
            verification.repairPrompt &&
            autoRepairCount < MAX_AUTO_REPAIR_ROUNDS &&
            round < maxAgentRounds - 1
        ) {
            autoRepairCount += 1;
            runContext.completion = {
                status: verification.status,
                condition: verification.message,
            };
            messages.push({ role: 'user', content: verification.repairPrompt });
            forceToolsNextRound = true;
            params.callbacks.onMindTrace?.({
                id: `verify-repair-${round}`,
                kind: 'observe',
                label: verification.message,
                command: 'verify → repair',
                status: 'error',
            });
            params.callbacks.onStatus('thinking', '验证未通过，正在修复…');
            continue;
        }

        // 修复次数已用尽：先尝试自动点发送，再按成功/失败收尾
        if (
            (verification.status === 'error' || verification.status === 'incomplete') &&
            hasCanvasMutationToolSteps(toolSteps) &&
            autoRepairCount >= MAX_AUTO_REPAIR_ROUNDS
        ) {
            // 设计方向门禁未解除：不要用「未能触发生成」收尾，改走征询等待
            if (redesignGateActive && !hasDesignDirectionChoice(toolSteps)) {
                if (round < maxAgentRounds - 1) {
                    messages.push({
                        role: 'user',
                        content: REDESIGN_DIRECTION_GATE_NUDGE,
                    });
                    forceToolsNextRound = true;
                    params.callbacks.onStatus('thinking', '等待选定设计方向…');
                    continue;
                }
                const planText = textContent?.trim();
                if (planText) {
                    params.callbacks.onStatus('waiting_choice');
                    params.callbacks.onTextUpdate(planText);
                    runContext.completion = { status: 'waiting', condition: 'waiting_for_design_direction' };
                    return { content: planText, toolSteps, runContext };
                }
            }
            // Skill 方向门禁未解除：同样改走征询等待，不要收尾
            if (skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps)) {
                if (round < maxAgentRounds - 1) {
                    messages.push({
                        role: 'user',
                        content: SKILL_DIRECTION_GATE_NUDGE,
                    });
                    forceToolsNextRound = true;
                    params.callbacks.onStatus('thinking', '等待选定 Skill 方向…');
                    continue;
                }
                const planText = textContent?.trim();
                if (planText) {
                    params.callbacks.onStatus('waiting_choice');
                    params.callbacks.onTextUpdate(planText);
                    runContext.completion = { status: 'waiting', condition: 'waiting_for_skill_direction' };
                    return { content: planText, toolSteps, runContext };
                }
            }
            const autoRun = await tryAutoSubmitReadyGenerations({
                bridge: params.bridge,
                genPrefs,
                toolSteps,
                runContext,
                callbacks: params.callbacks,
                signal: params.signal,
                nodeIdContext,
                userText: params.userText,
                assistantText: textContent,
                onTaskSubmitted: markProjectTaskSubmitted,
                connectAllThisTurnRefs: shouldConnectAllTaskRefs(),
                referencePlan: loopRuntime.referencePlan,
                historicalCharacterNodeIds: loopRuntime.historicalCharacterNodeIds,
                allowSemanticAutoSubmit: true,
                analysisComplete: Boolean(loopRuntime.referenceAnalysisComplete?.()),
                creativeDefinitionReady:
                    !creativeProjectRuntime.definitionRequired || creativeProjectRuntime.definitionCommittedThisTurn,
                pixelFacts: loopRuntime.pixelFacts,
            });
                if (autoRun.submitted > 0) {
                rememberSubmittedNodeIds(autoRun.nodeIds);
                await new Promise((r) => window.setTimeout(r, 40));
            }
            const afterAutoVerification = verifyAgentRunContext(runContext, params.bridge.getState());
            const completionAfterAuto =
                evaluateAgentWorkflowComplete(toolSteps, params.bridge, workflowCompleteContext()) ||
                (autoRun.submitted > 0 && submittedMeetsGoal()
                    ? `已自动触发生成 ${autoRun.submitted} 张。`
                    : null);
            if (!submittedMeetsGoal() && round < maxAgentRounds - 1) {
                messages.push({
                    role: 'user',
                    content: `任务尚未完成：当前只提交 ${batchSubmittedCount}/${expectedGenCount.expected} 张。不要总结或停止；请按参考图职责创建缺少的独立成品，完成该节点所需的全部参考连线和具体提示词后再 run_generation。`,
                });
                forceToolsNextRound = true;
                params.callbacks.onStatus('thinking', '已发送部分任务，继续补齐剩余生成…');
                continue;
            }
            const rawSoftDone =
                completionAfterAuto ||
                (afterAutoVerification.status === 'verified'
                    ? textContent || afterAutoVerification.message
                    : null) ||
                (batchSubmittedCount > 0
                    ? textContent || '画布操作已提交。'
                    : `未能触发生成：${verification.message}${
                          runContext.errors.length
                              ? `（${runContext.errors
                                    .slice(-2)
                                    .map((e) => e.message)
                                    .join('；')}）`
                              : ''
                      }。请检查绘画节点提示词后手动点发送，或再说一次「继续生成」。`);
            const softDone = sanitizeAgentChatContent(rawSoftDone) || rawSoftDone;
            runContext.completion = {
                status: autoRun.submitted > 0 || afterAutoVerification.status === 'verified' ? 'verified' : verification.status,
                condition: softDone,
                verifiedAt: Date.now(),
            };
            params.callbacks.onStatus('done');
            params.callbacks.onTextUpdate(softDone);
            return { content: softDone, toolSteps, runContext };
        }

        if (redesignGateActive && !hasDesignDirectionChoice(toolSteps) && round < maxAgentRounds - 1) {
            messages.push({
                role: 'user',
                content: REDESIGN_DIRECTION_GATE_NUDGE,
            });
            forceToolsNextRound = true;
            params.callbacks.onMindTrace?.({
                id: `nudge-redesign-post-${round}`,
                kind: 'plan',
                label: '设计任务：尚未征询方向',
                command: '继续要求 ask_user_choice',
                status: 'done',
            });
            params.callbacks.onStatus('thinking', '等待选定设计方向…');
            continue;
        }

        if (skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps)) {
            const pickedFromText = await tryCommitParsedSkillDirection({
                text: textContent,
                round,
                onUserChoice: params.callbacks.onUserChoice,
                signal: params.signal,
                toolSteps,
                callbacks: params.callbacks,
            });
            if (pickedFromText) {
                skillDirectionGateActive = false;
                loopRuntime.skillDirectionGateActive = false;
                loopRuntime.skillDirectionResolved = true;
                loopRuntime.skillDirectionChoice = {
                    id: pickedFromText.selectedId,
                    label: pickedFromText.label,
                };
                messages.push({
                    role: 'user',
                    content: buildDirectionResolvedExecuteNudge(pickedFromText.label, params.activeSkill),
                });
                forceToolsNextRound = true;
                mutationOnlyNextRound = true;
                params.callbacks.onStatus('thinking', '已选定方向，开始执行…');
                continue;
            }
            if (round < maxAgentRounds - 1) {
                messages.push({
                    role: 'user',
                    content: SKILL_DIRECTION_GATE_NUDGE,
                });
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-skill-post-${round}`,
                    kind: 'plan',
                    label: 'Skill 任务：尚未给出方向选项',
                    command: '继续要求 ask_user_choice(skill_direction)',
                    status: 'done',
                });
                params.callbacks.onStatus('thinking', '等待选定 Skill 方向…');
                continue;
            }
        }

        if (redesignGateActive && !hasDesignDirectionChoice(toolSteps)) {
            const planText = textContent?.trim();
            if (planText) {
                params.callbacks.onStatus('waiting_choice');
                params.callbacks.onTextUpdate(planText);
                runContext.completion = { status: 'waiting', condition: 'waiting_for_design_direction' };
                return { content: planText, toolSteps, runContext };
            }
        }
        if (skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps)) {
            const planText = textContent?.trim();
            if (planText) {
                params.callbacks.onStatus('waiting_choice');
                params.callbacks.onTextUpdate(planText);
                runContext.completion = { status: 'waiting', condition: 'waiting_for_skill_direction' };
                return { content: planText, toolSteps, runContext };
            }
        }

        const batchTarget = Math.max(1, expectedGenCount.expected);
        if (
            expectedGenCount.expected > 1 &&
            batchSubmittedCount < batchTarget &&
            round < maxAgentRounds - 1
        ) {
            const splitHint = !referencePlan.singleOutputByDefault
                ? '按实际画面职责补齐独立成品；每个节点只连它真正需要的参考，可并列调用工具或使用有序 batch_actions。'
                : '按用户要求补齐剩余变体，并完成各自所需参考连线后发送。';
            messages.push({
                role: 'user',
                content: `批量任务尚未完成：已提交 ${batchSubmittedCount}/${batchTarget} 张。${splitHint} 禁止提交第 ${batchTarget + 1} 张。`,
            });
            params.callbacks.onMindTrace?.({
                id: `nudge-batch-${round}`,
                kind: 'plan',
                label: `批量续跑 ${batchSubmittedCount}/${batchTarget}`,
                command: '尚有未提交生成，自动提醒继续',
                status: 'done',
            });
            params.callbacks.onStatus('thinking', '继续提交剩余批量生成…');
            continue;
        }

        // P0 画布真相完成闭环：工具执行后仍用画布真实启动数量对账，缺额强制续跑
        {
            const truthRepair = agentTruthShortfallRepair(params.bridge.getState(), expectedGenCount, submittedThisRun);
            if (truthRepair && round < maxAgentRounds - 1) {
                messages.push({ role: 'user', content: truthRepair });
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-truth-${round}`,
                    kind: 'observe',
                    label: '画布真相对账：生成数量不足',
                    command: '强制续跑补齐目标数量',
                    status: 'done',
                });
                params.callbacks.onStatus('thinking', '生成数量不足，继续补齐…');
                continue;
            }
        }

        // P2 无进展检测：连续多轮无画布变化 → 先提醒模型核对画布并推进，再显式终止（避免空转到轮次上限）
        const stallRounds = lastMutationRound >= 0 ? round - lastMutationRound : 0;
        if (loopMode === 'execute' && stallRounds >= 2) {
            const generationIncomplete =
                expectedGenCount.hasGenerationGoal && !submittedMeetsGoal();
            if (stallRounds >= 4 || (noProgressNudged && stallRounds >= 3)) {
                const finalText = generationIncomplete
                    ? `生成任务执行受阻：目标 ${expectedGenCount.expected} 张，当前已提交 ${batchSubmittedCount} 张；连续 ${stallRounds} 轮没有成功写入画布。请再次发送「继续」，系统会直接从创建节点和连线开始，不再重复分析图片。`
                    : `已连续 ${stallRounds} 轮没有产生新的画布变化（最近一次变化在第 ${lastMutationRound + 1} 轮）。为避免空转，本轮先停在这里。你可以告诉我下一步要做什么；需要的话我可以先重新读取画布。`;
                runContext.completion = { status: 'incomplete', condition: finalText };
                params.callbacks.onStatus('done');
                params.callbacks.onTextUpdate(finalText);
                return { content: finalText, toolSteps, runContext };
            }
            if (round < maxAgentRounds - 1) {
                noProgressNudged = true;
                if (generationIncomplete) mutationOnlyNextRound = true;
                messages.push({
                    role: 'user',
                    content: generationIncomplete
                        ? (loopRuntime.referenceAnalysisComplete?.()
                            ? `目标生成尚未完成（${batchSubmittedCount}/${expectedGenCount.expected}）。停止空转读取；调用 execute_canvas_action(gen_image)，用完整 prompt 和明确 references 提交剩余成品。无需为普通生成额外保存计划。`
                            : `目标生成尚未完成（${batchSubmittedCount}/${expectedGenCount.expected}）。先 analyze_canvas_images 看清参考图，再创建节点、连线，把看见的构图/媒介/角色特征写进 prompt 后 run_generation。`)
                        : NO_PROGRESS_NUDGE,
                });
                forceToolsNextRound = true;
                params.callbacks.onMindTrace?.({
                    id: `nudge-stall-${round}`,
                    kind: 'observe',
                    label: `连续 ${stallRounds} 轮无画布变化`,
                    command: '自动提醒重新核对画布并推进目标',
                    status: 'done',
                });
                params.callbacks.onStatus('thinking', '连续多轮无变化，提醒模型核对画布…');
                continue;
            }
        }

        const completionText =
            redesignGateActive && !hasDesignDirectionChoice(toolSteps)
                ? null
                : skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps)
                  ? null
                  : evaluateAgentWorkflowComplete(toolSteps, params.bridge, workflowCompleteContext());
        if (!redesignGateActive && !skillDirectionGateActive) {
            const autoRun = await tryAutoSubmitReadyGenerations({
                bridge: params.bridge,
                genPrefs,
                toolSteps,
                runContext,
                callbacks: params.callbacks,
                signal: params.signal,
                nodeIdContext,
                userText: params.userText,
                assistantText: textContent,
                onTaskSubmitted: markProjectTaskSubmitted,
                connectAllThisTurnRefs: shouldConnectAllTaskRefs(),
                referencePlan: loopRuntime.referencePlan,
                historicalCharacterNodeIds: loopRuntime.historicalCharacterNodeIds,
                allowSemanticAutoSubmit: true,
                analysisComplete: Boolean(loopRuntime.referenceAnalysisComplete?.()),
                creativeDefinitionReady:
                    !creativeProjectRuntime.definitionRequired || creativeProjectRuntime.definitionCommittedThisTurn,
                pixelFacts: loopRuntime.pixelFacts,
            });
                if (autoRun.submitted > 0) {
                rememberSubmittedNodeIds(autoRun.nodeIds);
                await new Promise((r) => window.setTimeout(r, 40));
                const doneText =
                    evaluateAgentWorkflowComplete(toolSteps, params.bridge, workflowCompleteContext()) || `已自动触发生成 ${autoRun.submitted} 张。`;
                if (submittedMeetsGoal()) {
                    return finishBecauseSubmitted(doneText);
                }
                if (round < maxAgentRounds - 1) {
                    messages.push({
                        role: 'user',
                        content: `只完成了 ${batchSubmittedCount}/${expectedGenCount.expected} 张。继续创建并提交缺少的独立成品；不得复用已提交节点冒充第二张。`,
                    });
                    forceToolsNextRound = true;
                    params.callbacks.onStatus('thinking', '继续补齐剩余生成…');
                    continue;
                }
            }
            const stateNow = params.bridge.getState();
            const thisTurnGenIds = collectCurrentTaskGenNodeIds(
                stateNow,
                nodeIdContext,
                loopRuntime.referencePlan,
                loopRuntime.historicalCharacterNodeIds,
            );
            const allowUnreferencedIdle = params.omitCanvasPromptContext || !referencePlanNeedsImages(loopRuntime.referencePlan);
            const thisTurnIdleGens = stateNow.nodes.filter((node) => {
                if (node.type !== 'gen-image' && node.type !== 'gen-video') return false;
                if (node.isGenerating || node.hasOutput) return false;
                const isThisTurn = thisTurnGenIds.has(node.id) || nodeIdContext.createdGenNodeIds.includes(node.id)
                    || stateNow.connections.some((connection) =>
                        connection.to === node.id && nodeIdContext.createdInputImageNodeIds.includes(connection.from),
                    );
                if (!isThisTurn) return false;
                return hasIncomingImageConnection(stateNow, node.id) || allowUnreferencedIdle;
            });
            const idleNeedsPrompt = thisTurnIdleGens.some(
                (node) => String(node.promptPreview || '').trim().length < 8,
            );
            const idleReadyToRun = thisTurnIdleGens.some((node) => generationNodeCanAutoSubmit(
                stateNow,
                node.id,
                String(nodeIdContext.promptByNodeId[node.id] || '').trim(),
                allowUnreferencedIdle,
            ));
            if (idleNeedsPrompt && round < maxAgentRounds - 1) {
                mutationOnlyNextRound = true;
                forceToolsNextRound = true;
                messages.push({
                    role: 'user',
                    content: '绘画节点已连上参考，但还没有写入画面提示词。先 update_node 写出具体 prompt，再 run_generation。没有提示词禁止发送生成任务。',
                });
                params.callbacks.onStatus('thinking', '等待写入提示词…');
                continue;
            }
            if (idleReadyToRun && round < maxAgentRounds - 1) {
                mutationOnlyNextRound = true;
                forceToolsNextRound = true;
                messages.push({
                    role: 'user',
                    content: '绘画节点已写好提示词并连上参考，立即对该节点调用 run_generation 发送生成任务，不要再创建参考图，也不要只写正文。',
                });
                params.callbacks.onStatus('thinking', '节点已就绪，正在发送生成…');
                continue;
            }
        }
        if (completionText && !params.bridge.getState().nodes.some((node) =>
            generationNodeCanAutoSubmit(
                params.bridge.getState(),
                node.id,
                String(nodeIdContext.promptByNodeId[node.id] || '').trim(),
                params.omitCanvasPromptContext || !referencePlanNeedsImages(loopRuntime.referencePlan),
            ),
        )) {
            return finishBecauseSubmitted(completionText);
        }

        params.callbacks.onStatus('thinking', '准备下一轮推理…');
    }

    {
        const autoRun =
            redesignGateActive && !hasDesignDirectionChoice(toolSteps)
                ? { submitted: 0, nodeIds: [] as string[] }
                : skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps)
                  ? { submitted: 0, nodeIds: [] as string[] }
                  : await tryAutoSubmitReadyGenerations({
                      bridge: params.bridge,
                      genPrefs,
                      toolSteps,
                      runContext,
                      callbacks: params.callbacks,
                      signal: params.signal,
                      nodeIdContext,
                      userText: params.userText,
                      assistantText: lastAssistantText,
                      onTaskSubmitted: markProjectTaskSubmitted,
                      connectAllThisTurnRefs: shouldConnectAllTaskRefs(),
                      referencePlan: loopRuntime.referencePlan,
                      historicalCharacterNodeIds: loopRuntime.historicalCharacterNodeIds,
                      allowSemanticAutoSubmit: true,
                      analysisComplete: Boolean(loopRuntime.referenceAnalysisComplete?.()),
                      creativeDefinitionReady:
                          !creativeProjectRuntime.definitionRequired || creativeProjectRuntime.definitionCommittedThisTurn,
                      pixelFacts: loopRuntime.pixelFacts,
                  });
        if (autoRun.submitted > 0) {
            rememberSubmittedNodeIds(autoRun.nodeIds);
            await new Promise((r) => window.setTimeout(r, 40));
        }
    }
    if (submittedMeetsGoal()) {
        return finishBecauseSubmitted(lastAssistantText);
    }
    const completionText =
        redesignGateActive && !hasDesignDirectionChoice(toolSteps)
            ? null
            : skillDirectionGateActive && !hasSkillDirectionChoice(toolSteps)
              ? null
              : evaluateAgentWorkflowComplete(toolSteps, params.bridge, workflowCompleteContext());
    const refreshedFinalVerification = verifyAgentRunContext(runContext, params.bridge.getState());
    if (completionText) {
        return finishBecauseSubmitted(completionText);
    }

    if (batchSubmittedCount > 0) {
        const partial =
            batchSubmittedCount < expectedGenCount.expected
                ? `已提交 ${batchSubmittedCount}/${expectedGenCount.expected} 张生成（已达最大工具轮次 ${maxAgentRounds}，剩余请再次发送「继续」）。`
                : `${refreshedFinalVerification.message}（已达最大工具轮次 ${maxAgentRounds}）。`;
        return finishBecauseSubmitted(partial);
    }

    runContext.completion = {
        status: refreshedFinalVerification.status,
        condition: refreshedFinalVerification.message,
    };
    throw new Error(`Agent 超过最大工具轮次（${maxAgentRounds}）`);
    } catch (error) {
        // P0 优雅断点：网络/服务中断时保留已成功步骤，告知用户可「继续」恢复
    if (error instanceof DOMException && error.name === 'AbortError') {
            persistProductionCheckpoint();
            throw error;
        }
        const message = error instanceof Error ? error.message : String(error);
        const succeededSteps = toolSteps.filter((step) => step.ok && step.tool === 'execute_canvas_action');
        const finalText =
            succeededSteps.length > 0
                ? `画布操作中断：已成功执行 ${succeededSteps.length} 个画布操作（${succeededSteps
                      .map((step) => step.action || step.tool)
                      .slice(0, 5)
                      .join('、')}${succeededSteps.length > 5 ? '…' : ''}）。原因：${message}。请再次发送「继续」，我会基于当前画布状态接着完成，不会重复已成功的操作。`
                : `操作中断：${message}。请稍后重试，或更换模型后再次发送。`;
        runContext.completion = { status: 'error', condition: message };
        params.callbacks.onStatus('done');
        params.callbacks.onTextUpdate(finalText);
        return { content: finalText, toolSteps, runContext };
    } finally {
        params.bridge.setRedesignDirectionGate?.(false);
        // P0 断连自动重连：Agent 跑完（正常/中断）后，对本轮新建的空闲生成节点做连接对账，
        // 丢失参考连线的自动补连（只补不删、幂等）。对账失败不阻断收尾。
        if (runContext.loopMode === 'execute' && hasCanvasMutationToolSteps(toolSteps)) {
            try {
                // 把本轮参考计划按「每个目标成品该连哪些参考（含职责）」传进去，
                // 对账才能补全整组计划参考（图2+图3 → 成品2），而不是只补一条「最佳参考」。
                const reconcileState = params.bridge.getState();
                const plannedByTarget = buildReconcilePlannedLinksByTarget(
                    reconcileState,
                    nodeIdContext,
                    loopRuntime.referencePlan,
                    loopRuntime.historicalCharacterNodeIds || [],
                    nodeIdContext.createdGenNodeIds,
                );
                const created = new Set(nodeIdContext.createdGenNodeIds);
                const urlDirectIds = new Set(
                    reconcileState.nodes
                        .filter((node) => created.has(node.id) && Array.isArray(node.generationReferences))
                        .map((node) => node.id),
                );
                const wireTargets = nodeIdContext.createdGenNodeIds.filter((id) => !urlDirectIds.has(id));
                if (wireTargets.length > 0) {
                    const reconcilePlan = planAgentConnectionReconcile(reconcileState, {
                        targetNodeIds: wireTargets,
                        plannedLinksByTarget: plannedByTarget,
                    });
                    for (const edge of reconcilePlan.reconnect) {
                        await params.bridge.executeAction({
                            action: 'connect_nodes',
                            payload: applyChatAgentGenPrefsToPayload(
                                'connect_nodes',
                                {
                                    from: edge.from,
                                    to: edge.to,
                                    referenceRole: edge.role || 'primary',
                                    skipAutoRun: true,
                                },
                                genPrefs,
                            ),
                        });
                    }
                }
            } catch {
                // 对账失败不影响收尾
            }
        }
        // 收尾对账：Agent 跑完（正常/中断）后用画布真实节点状态修正创作计划任务与阶段，
        // 让「已完成」如实显示在聊天对话列表中。
        // 提交节点集 = 标记块记录 ∪ 工具步骤记录（兜底：任何路径提交过的节点都能归属到任务）
        if (creativeProjectRuntime.current) {
            const submittedSet = new Set<string>(submittedThisRun);
            for (const nodeId of collectSubmittedGenerationNodeIds(toolSteps)) {
                submittedSet.add(nodeId);
            }
            const synced = syncCreativeProjectWithCanvas(
                creativeProjectRuntime.current,
                params.bridge.getState(),
                submittedSet,
            );
            if (synced !== creativeProjectRuntime.current) {
                creativeProjectRuntime.current = synced;
                creativeProjectRuntime.notify(synced);
            }
        }
        const finalState = params.bridge.getState();
        const submittedNodeIds = [...new Set([
            ...submittedThisRun,
            ...collectSubmittedGenerationNodeIds(toolSteps),
        ])];
        const submittedTargets = new Set(submittedNodeIds);
        const nodeTypeById = new Map(finalState.nodes.map((node) => [node.id, node.type]));
        const referenceNodeIds = [...new Set(finalState.connections
            .filter((connection) => submittedTargets.has(connection.to))
            .filter((connection) => ['input-image', 'preview'].includes(nodeTypeById.get(connection.from) || ''))
            .map((connection) => connection.from))];
        runContext.executionSummary = {
            referenceNodeIds,
            memoryIds: [...reportedMemoryIds],
            submittedNodeIds,
            completedTaskIds: creativeProjectRuntime.current?.tasks
                .filter((task) => task.status === 'completed')
                .map((task) => task.id) ?? [],
            failedActionCount: runContext.toolCalls.filter((call) => !call.ok).length,
            retryActionCount: runContext.toolCalls.filter((call) => call.action === 'retry_step').length,
        };
    }
}
