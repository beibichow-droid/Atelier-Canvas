import { fetchNativeChatOrCompatible } from '../../features/apiAccess/nativeChatTransport';
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Bot, Sparkles, Loader2, Image as ImageIcon, Video, ChevronDown, ChevronUp, Save, Trash2, Play, Edit, Minimize2, Maximize2, X, Upload, Download, Cloud, SlidersHorizontal, BookOpen, Wrench, Square, ArrowLeft } from 'lucide-react';
import type { CanvasNode, ChatMessage, Connection, PromptItem } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { useLazyContents } from '../../hooks/useLazyContent';
import { assetStore } from '../../utils/assetStore';
import { getSavedSkills, deleteSavedSkill, updateSavedSkill, addSavedSkill, importSavedSkillsFromFileText, SAVED_SKILLS_CHANGED_EVENT, type SavedSkillItem } from '../../config/savedSkills';
import { readLocalFileSkillContent } from '../../config/localFileSkills';
import { LocalFileSkillBrowser } from '../panels/LocalFileSkillBrowser';
import { estimatePayloadSize, truncatePrompt, coerceCanvasMediaUrl } from '../../utils/image';
import { buildApiRequestFailureMessage, buildEmptyModelOutputMessage, formatGenerationFailureAlert } from '../../utils/apiGenerationErrorMessage';
import { getVideoDisplayUrl, createThumbnailForAi } from '../../utils/helpers';
import { isMediaUnavailablePlaceholderUrl } from '../../utils/urlConverter';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import {
    extractGeminiOfficialText,
    isGeminiChatModel,
    normalizeGeminiApiFormat,
    type GeminiChatApiFormat,
} from '../../utils/geminiChatApi';
import {
    buildSidebarFollowedResponsesBody,
    consumeResponsesApiTextStream,
    isResponsesWebSearchUnsupportedError,
    shouldRetryWithLegacyWebSearchTool,
    shouldUseResponsesApiProtocol,
    supportsWebSearchForModel,
} from '../../utils/webSearchChat';
import {
    DEFAULT_REASONING_EFFORT,
    applyReasoningEffortToChatCompletionsBody,
    getReasoningEffortOptionsForModel,
    normalizeReasoningEffortForModel,
    resolveChatMaxTokensForModel,
    resolveMergedChatModelSelection,
    resolveReasoningEffortForModel,
    supportsReasoningEffortForModel,
    type ReasoningEffort,
} from '../../utils/reasoningEffort';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { withWireFingerWorldOffset } from '../../utils/connectingWireFingerOffset';
import {
    CHAT_API_IMAGE_COMPRESS_DEFAULTS,
    describeAgentImageDelivery,
    resolveOriginalImageBlobForGenApi,
    urlToVideoBlob,
    resolveAgentImageUrlForApi,
    resolveChatReferenceVideoUrlForApi,
} from '../../utils/agentAliyunOssMedia';
import {
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    getMediaHostingProvider,
    getMediaHostingProviderDisplayName,
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    type MediaHostingProvider,
} from '../../utils/mediaHostingOss';
import {
    downloadPromptLibraryFromPromptWordsOss,
    downloadSavedSkillsFromPromptWordsOss,
    PROMPT_LIBRARY_RESTORED_EVENT,
    uploadPromptLibraryToPromptWordsOss,
    uploadSavedSkillsToPromptWordsOss,
} from '../../utils/promptWordsOssBackup';
import { isMediaHostingBackupConfigured } from '../../utils/mediaHostingBackupStorage';
import { withCodexChatModels, isCodexChatModel } from '../../utils/codexChat';
import { isAntigravityModel, withAntigravityModels } from '../../config/antigravityModels';
import { antigravityReferenceModeFromSettings, generateAntigravityText } from '../../services/antigravityChat';
import { GEMINI_WEB_MODELS, geminiWebMode } from '../../config/geminiWebModels';
import { generateGeminiWebText } from '../../app/workspaceBrowser/geminiWebChat';
import { workspaceBrowserBridge } from '../../app/workspaceBrowser/workspaceBrowserBridge';
import { runCodexConversation } from '../../services/codexChat.service';
import { ChatModelDropdown } from '../UI/ChatModelDropdown';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { NodeParamDropdown } from '../UI/NodeParamDropdown';
import { MimoOfficialVideoSendDropdown, useMimoOfficialVideoSendMode } from '../UI/MimoOfficialVideoSendDropdown';
import {
    isMimoOfficialChatModel,
    isMimoOfficialUrl,
    mimoOfficialVideoShouldInline,
    shouldShowMimoOfficialVideoSendMode,
    toMimoOfficialMediaPart,
} from '../../utils/mimoOfficial';
import { GeminiApiFormatDropdown } from '../UI/GeminiApiFormatDropdown';
import { OpenRouterReplyDetails } from '../UI/OpenRouterReplyDetails';
import { mergeOpenRouterReplyInfo, type OpenRouterReplyInfo } from '../../utils/openRouterResponse';
import { isOpenRouterModel } from '../../config/openRouterModels';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import {
    PLATFORM_GROUP_AUTO,
    PLATFORM_GROUP_MODEL_KEY,
} from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { openRouterSoonGroupHeaders, prepareOpenRouterChatFetch } from '../../utils/openRouterSoon';
import { isDeepSeekOfficialChatModel, isDeepSeekOfficialUrl, resolveOpenAiCompatChatCompletionsUrl, resolveOpenAiCompatResponsesUrl } from '../../utils/deepseekOfficial';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { apiConfigManager } from '../../config/api.manager';
import { getGenImageVideoOutputUrlAndAssetId } from '../../utils/genNodeOutputUrl';
import {
    getInputImageDisplayUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    resolveInputImageUrlForDownstream,
} from '../../utils/globalOssMaterial';
import { ConnectedReferenceStripMediaThumb } from './ConnectedReferenceStripMediaThumb';
import { isCanvasViewInteracting, shouldDeferCanvasStreamingFrame } from '../../utils/canvasDragState';
import {
    canDisplayConnectedRefImmediately,
    coerceReferenceStripLightImageUrl,
    inferReferenceStripMediaType,
    resolveConnectedRefAssetId,
    resolveReferenceStripSyncDisplayUrl,
    buildReferenceStripSlotKey,
} from '../../utils/connectedReferenceStripUtils';
import { resolveCustomAgentDropInputType } from '../../utils/customAgentConnectionDrop';
import { runLocalPreviewWork } from '../../utils/localPreviewWorkQueue';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface CustomAgentNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    connections?: Connection[];
    nodes?: CanvasNode[];
    apiConfigs?: ApiConfig[];
    globalApiKey?: string;
    getConnectedInputImages?: (nodeId: string) => string[];
    /** 获取连接的输入项（含图片/视频/音频），用于 Agent 检测视频素材并放宽 payload 大小限制 */
    getConnectedInputItems?: (nodeId: string) => Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }>;
    /** 获取连接的输入项（含图片/视频/音频），并应用 inputItemOrder（支持拖拽调换顺序） */
    getOrderedInputItems?: (nodeId: string) => Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }>;
    promptLibrary?: PromptItem[];
    setPromptLibrary?: React.Dispatch<React.SetStateAction<PromptItem[]>>;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    generateId?: () => string;
    view?: { x: number; y: number; zoom: number };
    canvasRef?: React.RefObject<HTMLDivElement>;
    connectingSource?: string | null;
    connectingTarget?: string | null;
    connectingInputType?: string | null;
    setConnectingSource?: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingTarget?: React.Dispatch<React.SetStateAction<string | null>>;
    setConnectingInputType?: React.Dispatch<React.SetStateAction<string | null>>;
    setMousePos?: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
    getConnectedImageForInput?: (nodeId: string, inputType: string) => string | null;
    dataVersion?: number; // 【新增】全局数据版本号，用于强制刷新上游数据
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
}

// 与画布/图片生成节点共用的统一存储键（与 config/prompts.ts 中的 PROMPT_LIBRARY_KEY 一致）
const PROMPT_LIBRARY_KEY = 'qiaodoumayi_prompt_library';

/** 连线 / 模版反序列化后 url 偶发为非 string，与 InputImageNode 的 coerce 对齐 */
function normalizeConnectedMediaUrl(u: unknown): string {
    return coerceCanvasMediaUrl(u) ?? (typeof u === 'string' ? u : '');
}

function isHeavyAgentPreviewImageUrl(url: string | undefined): boolean {
    if (!url) return false;
    return url.startsWith('blob:') || (url.startsWith('data:image') && url.length > 100_000);
}

const MAX_COLLAPSED_AGENT_THUMBS = 7;

function resolveAgentPlatformGroup(modelId: string, saved?: unknown): string {
    const fromNode = String(saved ?? '').trim();
    if (fromNode) return fromNode;
    return getModelSettings(modelId)?.platformGroup || PLATFORM_GROUP_AUTO;
}

/** 折叠 Agent：优先保留视频项，避免仅展示前 N 张图时把视频挤掉 */
function pickCollapsedAgentMediaItems(
    all: Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }>,
    maxVisible: number,
) {
    const media = all.filter((it) => it.type === 'image' || it.type === 'video');
    if (media.length <= maxVisible) return media;

    let visible = media.slice(0, maxVisible);
    const visibleUrls = new Set(visible.map((i) => i.url));

    for (const videoItem of media.filter((i) => i.type === 'video')) {
        if (visibleUrls.has(videoItem.url)) continue;
        let replaced = false;
        for (let i = visible.length - 1; i >= 0; i--) {
            if (visible[i].type === 'image') {
                visible = [...visible];
                visibleUrls.delete(visible[i].url);
                visible[i] = videoItem;
                visibleUrls.add(videoItem.url);
                replaced = true;
                break;
            }
        }
        if (!replaced) break;
    }
    return visible;
}

const isTauriEnv = () => typeof window !== 'undefined' && ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);

/** 显示确认弹窗（Tauri 下 window.confirm 可能不显示，改用 dialog.ask） */
async function confirmAsync(message: string, title = '确认删除'): Promise<boolean> {
    if (isTauriEnv()) {
        try {
            const { ask } = await import('@tauri-apps/plugin-dialog');
            return await ask(tUi(message), { title: tUi(title), kind: 'warning', okLabel: tUi('删除'), cancelLabel: tUi('取消') });
        } catch {
            return window.confirm(tUi(message));
        }
    }
    return window.confirm(tUi(message));
}

/** 写入常用提示词库到 localStorage；不做条数/字数裁剪，仅配额不足时提示用户 */
function safeSetPromptLibrary(key: string, data: PromptItem[]): void {
    try {
        localStorage.setItem(key, JSON.stringify(data));
    } catch (e: unknown) {
        if (e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22)) {
            console.warn('[Agent提示词库] 本地存储配额不足，未写入（未自动删减内容）');
            alert(
                tUi("本地存储空间不足，无法保存常用提示词库。请清理浏览器为本站保留的空间、删除部分条目，或导出备份后删减再试。")
            );
            return;
        }
        throw e;
    }
}

// 默认提示词模板
const DEFAULT_AGENT_PROMPTS: PromptItem[] = [
    { id: 'template-1', name: '【角色板】', prompt: '你是一位专业的角色设计师，擅长根据参考图片创建详细的角色描述...' },
    { id: 'template-2', name: '【分镜版】', prompt: '你是一位经验丰富的分镜师，能够将故事情节转化为视觉化的分镜脚本...' },
    { id: 'template-3', name: '【情绪版】', prompt: '你是一位情感设计专家，擅长捕捉和表达情绪氛围...' },
    { id: 'template-4', name: '【高清放大】', prompt: '你是一位图像增强专家，专注于提升图片质量和细节...' },
    { id: 'template-5', name: '【九宫格分镜脚本】', prompt: '你是一位视觉叙事专家，擅长创建九宫格分镜脚本...' },
];

const CustomAgentNodeComponent: React.FC<CustomAgentNodeProps> = ({
    node,
    isDark,
    updateNode,
    connections = [],
    nodes = [],
    apiConfigs = [],
    globalApiKey = '',
    getConnectedInputImages,
    getConnectedInputItems,
    getOrderedInputItems,
    promptLibrary: externalPromptLibrary,
    setPromptLibrary: setExternalPromptLibrary,
    setNodes,
    setConnections,
    generateId,
    view,
    canvasRef,
    connectingSource,
    connectingTarget,
    connectingInputType,
    setConnectingSource,
    setConnectingTarget,
    setConnectingInputType,
    setMousePos,
    getConnectedImageForInput,
    dataVersion, // 【新增】接收全局数据版本号
    activeDropdown = null,
    setActiveDropdown = () => {},
}) => {
    useUiLanguage();
    // Refs for uncontrolled textareas
    const systemPromptRef = React.useRef<HTMLTextAreaElement>(null);
    const userPromptRef = React.useRef<HTMLTextAreaElement>(null);
    const outputContentRef = React.useRef<HTMLTextAreaElement>(null);
    const updateTimeoutRefs = React.useRef<{
        systemPrompt: ReturnType<typeof setTimeout> | null;
        userPrompt: ReturnType<typeof setTimeout> | null;
        outputContent: ReturnType<typeof setTimeout> | null;
    }>({ systemPrompt: null, userPrompt: null, outputContent: null });
    const isInternalUpdateRef = React.useRef<{
        systemPrompt: boolean;
        userPrompt: boolean;
        outputContent: boolean;
    }>({ systemPrompt: false, userPrompt: false, outputContent: false });
    
    // Chat 模型列表：接口模型 + Codex 账号模型（Codex 走渠道条，不作为新建节点的默认项）
    const apiChatModels = useMemo(
        () => withCodexChatModels(apiConfigs.filter(c => c.type === 'Chat')),
        [apiConfigs],
    );
    // 完整 Agent 常驻时复用节点索引，避免每个连接派生区都对整张画布执行 nodes.find。
    const nodeIdMap = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);

    // 状态管理：优先使用已选模型，若不在列表中则使用第一个 Chat 模型
    const defaultModelId = apiChatModels.find((c) => !isCodexChatModel(c.id))?.id || apiChatModels[0]?.id || 'gemini-3-pro';
            const [modelStage1, setModelStage1] = useState(node.settings?.modelStage1 as string || defaultModelId);
            const [modelStage2, setModelStage2] = useState(node.settings?.modelStage2 as string || defaultModelId);
    const chatModels = useMemo(() => {
        const models = withAntigravityModels(apiChatModels, modelStage1, modelStage2);
        return workspaceBrowserBridge.native ? [...models, ...GEMINI_WEB_MODELS.filter(web => !models.some(m => m.id === web.id))] : models;
    }, [apiChatModels, modelStage1, modelStage2]);
    const [geminiWebStatus, setGeminiWebStatus] = useState('');
            const [webSearchEnabledStage1, setWebSearchEnabledStage1] = useState(Boolean(node.settings?.agentWebSearchEnabled));
            /** Gemini 模型 API 格式：openai 兼容（默认）| gemini-official 官方 generateContent */
            const [geminiApiFormat, setGeminiApiFormat] = useState<GeminiChatApiFormat>(() =>
                normalizeGeminiApiFormat(node.settings?.agentGeminiApiFormat),
            );
            const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(() =>
                normalizeReasoningEffortForModel(
                    node.settings?.modelStage1 as string | undefined,
                    node.settings?.agentReasoningEffort,
                ),
            );
            const [mimoVideoSendMode, setMimoVideoSendMode] = useMimoOfficialVideoSendMode();
            /** 勾选后：引用媒体先上传用户阿里云 OSS，以公网 URL 调用 Chat；不勾选走画布默认（压缩/base64/视频上传） */
            const [agentUseAliyunOss, setAgentUseAliyunOss] = useState(Boolean(node.settings?.agentUseAliyunOss));
            const [ossImageBase64, setOssImageBase64] = useState(Boolean(node.settings?.ossImageBase64));
            /** 设置 → 画布功能 → 图床「全局素材上传」已开时隐藏节点 OSS 勾选（与绘画/视频、视觉反推一致） */
            const [globalOssUploadEnabled, setGlobalOssUploadEnabled] = useState(() => isGlobalOssUploadEnabled());
            const [ossConfigured, setOssConfigured] = useState(() => isMediaHostingOssConfigured());
            const [mediaHostingProvider, setMediaHostingProvider] = useState<MediaHostingProvider>(() =>
                getMediaHostingProvider(),
            );
            const mediaHostingDisplayName = getMediaHostingProviderDisplayName(mediaHostingProvider);

            // 【新增】跟踪流式响应的 finish_reason，判断是否被截断
            const [isTruncated, setIsTruncated] = useState(false);
            // API 流式输出有内容时为 true，用于在流式完成后立即显示续写/洗稿按钮（无需用户手动输入才显示）
            const [hasStreamingOutput, setHasStreamingOutput] = useState(false);
            const hasStreamingOutputSetRef = React.useRef(false);
            // 【取消生成】用于 AbortController，用户点击取消时中断 fetch
            const abortControllerRef = React.useRef<AbortController | null>(null);
            const generateEpochRef = React.useRef(0);
            React.useEffect(() => {
                return () => {
                    abortControllerRef.current?.abort();
                    abortControllerRef.current = null;
                };
            }, []);

    // 【修复】输出内容使用本地 state，避免节点移出视窗再回来后因 remount 导致内容消失
    const outputContentFromSettings = (node.settings?.outputContent as string) || '';
    const [localOutputContent, setLocalOutputContent] = useState(outputContentFromSettings);
    // 用 ref 保存最新输出内容，卸载时 cleanup 可读到（textarea ref 在卸载时可能已为 null）
    const lastOutputContentRef = React.useRef(localOutputContent);
    /** 流式渲染：与文字节点一致，每帧最多一次 setState，避免多节点并发时每 SSE chunk 打穿主线程 */
    const pendingStreamTextRef = React.useRef<string | null>(null);
    const streamRenderRafRef = React.useRef<number | null>(null);
    const lastStreamFlushAtRef = React.useRef(0);
    React.useEffect(() => {
        lastOutputContentRef.current = localOutputContent;
    }, [localOutputContent]);
    // 当 node.settings.outputContent 从外部更新（如运行/续写/洗稿完成）或节点重新进入视窗时，同步到本地
    React.useEffect(() => {
        const external = (node.settings?.outputContent as string) || '';
        if (external !== localOutputContent) {
            if (streamRenderRafRef.current !== null) {
                cancelAnimationFrame(streamRenderRafRef.current);
                streamRenderRafRef.current = null;
            }
            pendingStreamTextRef.current = null;
            setLocalOutputContent(external);
            // 非受控 textarea：外部落库后直接同步 DOM（无需等 localOutputContent effect 下一帧）
            if (outputContentRef.current && outputContentRef.current.value !== external) {
                outputContentRef.current.value = external;
            }
        }
        // 仅同步外部变更，不依赖 localOutputContent 避免循环
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [node.settings?.outputContent, node.id]);

    React.useEffect(() => {
        const external = normalizeGeminiApiFormat(node.settings?.agentGeminiApiFormat);
        setGeminiApiFormat(external);
    }, [node.settings?.agentGeminiApiFormat]);

    React.useEffect(() => {
        setReasoningEffort(normalizeReasoningEffortForModel(
            modelStage1,
            node.settings?.agentReasoningEffort,
        ));
    }, [node.settings?.agentReasoningEffort, modelStage1]);

    // 当 chatModels 变化且当前选中的模型不在列表中时，同步为第一个模型
    const chatModelIdsKey = useMemo(() => chatModels.map(c => c.id).join(','), [chatModels]);
    React.useEffect(() => {
        if (chatModels.length === 0) return;
        const firstId = chatModels.find((c) => !isCodexChatModel(c.id) && !isAntigravityModel(c.id))?.id || chatModels[0].id;
        const remapChatModelId = (id: string) => {
            if (chatModels.some((c) => c.id === id)) return id;
            const mergedId = resolveMergedChatModelSelection(id).id;
            if (mergedId !== id && chatModels.some((c) => c.id === mergedId)) return mergedId;
            return firstId;
        };
        const next1 = remapChatModelId(modelStage1);
        const next2 = remapChatModelId(modelStage2);
        const valid1 = next1 === modelStage1;
        const valid2 = next2 === modelStage2;
        if (!valid1 || !valid2) {
            if (!valid1) setModelStage1(next1);
            if (!valid2) setModelStage2(next2);
            const mergedEffort =
                resolveMergedChatModelSelection(modelStage1).effort ||
                resolveMergedChatModelSelection(modelStage2).effort;
            // 【修复】使用nodeSettingsRef.current获取最新settings，避免闭包中的旧node.settings覆盖其他更新
            updateNode(node.id, {
                settings: {
                    ...nodeSettingsRef.current,
                    ...(!valid1 && { modelStage1: next1 }),
                    ...(!valid2 && { modelStage2: next2 }),
                    ...(mergedEffort && { agentReasoningEffort: mergedEffort }),
                },
            });
            if (mergedEffort) setReasoningEffort(mergedEffort);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在 Chat 模型列表变化时同步
    }, [chatModelIdsKey]);
    // 运行中状态：既在本地 state 里维护，也同步到 node.settings，避免节点在缩放/卸载后丢失「进行中」状态
    const [isGenerating, setIsGenerating] = useState<boolean>(() => {
        return Boolean(node.settings?._agentRunning);
    });
    const [promptLibraryOpen, setPromptLibraryOpen] = useState(false);
    const [agentViewTab, setAgentViewTab] = useState<'run' | 'config'>('run');
    // 智能体运行态计时（仅在 isGenerating 为 true 时递增，用于展示高级感运作阶段与耗时）
    const [runElapsedMs, setRunElapsedMs] = useState(0);
    useEffect(() => {
        if (!isGenerating) {
            setRunElapsedMs(0);
            return;
        }
        const startedAt = Date.now();
        setRunElapsedMs(0);
        const timer = window.setInterval(() => {
            setRunElapsedMs(Date.now() - startedAt);
        }, 200);
        return () => window.clearInterval(timer);
    }, [isGenerating]);
    const [savedSkillsOpen, setSavedSkillsOpen] = useState(false);
    const [skillLibrarySource, setSkillLibrarySource] = useState<'cache' | 'browse'>('cache');
    const [savedSkillsList, setSavedSkillsList] = useState<SavedSkillItem[]>([]);
    useEffect(() => {
        const onSavedSkillsChanged = () => setSavedSkillsList(getSavedSkills());
        window.addEventListener(SAVED_SKILLS_CHANGED_EVENT, onSavedSkillsChanged);
        return () => window.removeEventListener(SAVED_SKILLS_CHANGED_EVENT, onSavedSkillsChanged);
    }, []);
    const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
    const [editingSkillForm, setEditingSkillForm] = useState({ name: '', content: '' });
    const savedSkillsImportInputRef = useRef<HTMLInputElement>(null);
    const [promptWordsOssBusy, setPromptWordsOssBusy] = useState(false);
    const [promptWordsOssAvailable, setPromptWordsOssAvailable] = useState(() => isMediaHostingBackupConfigured());
    useEffect(() => {
        const refresh = () => setPromptWordsOssAvailable(isMediaHostingBackupConfigured());
        refresh();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, refresh);
    }, []);
    const [promptLibraryEditorOpen, setPromptLibraryEditorOpen] = useState(false);
    const [editingPromptId, setEditingPromptId] = useState<string | null>(null);
    const [promptForm, setPromptForm] = useState({ name: '', prompt: '' });
    
    // 本地提示词库（当外部未传入时使用，与画布/图片节点共用同一 storage key 以保持同步）
    const [localPromptLibrary, setLocalPromptLibrary] = useState<PromptItem[]>(() => {
        try {
            const saved = localStorage.getItem(PROMPT_LIBRARY_KEY);
            if (saved) {
                return JSON.parse(saved);
            }
            return DEFAULT_AGENT_PROMPTS;
        } catch {
            return DEFAULT_AGENT_PROMPTS;
        }
    });
    const effectivePromptLibrary = externalPromptLibrary ?? localPromptLibrary;
    const setEffectivePromptLibrary = setExternalPromptLibrary ?? setLocalPromptLibrary;

    useEffect(() => {
        const onPromptLibraryRestored = () => {
            try {
                const saved = localStorage.getItem(PROMPT_LIBRARY_KEY);
                if (saved) {
                    const parsed = JSON.parse(saved) as PromptItem[];
                    if (Array.isArray(parsed)) setEffectivePromptLibrary(parsed);
                }
            } catch {
                /* ignore */
            }
        };
        window.addEventListener(PROMPT_LIBRARY_RESTORED_EVENT, onPromptLibraryRestored);
        return () => window.removeEventListener(PROMPT_LIBRARY_RESTORED_EVENT, onPromptLibraryRestored);
    }, [setEffectivePromptLibrary]);

    const handlePromptLibraryCloudBackup = useCallback(async () => {
        if (promptWordsOssBusy) return;
        setPromptWordsOssBusy(true);
        try {
            await uploadPromptLibraryToPromptWordsOss(undefined, effectivePromptLibrary);
            alert(tUi("常用提示词库已备份到云端（Prompt words/prompt_library.json）"));
        } catch (e) {
            alert(tUi("云端备份失败：{0}", (e instanceof Error ? e.message : String(e))));
        } finally {
            setPromptWordsOssBusy(false);
        }
    }, [promptWordsOssBusy, effectivePromptLibrary]);

    const handlePromptLibraryCloudDownload = useCallback(async () => {
        if (promptWordsOssBusy) return;
        setPromptWordsOssBusy(true);
        try {
            const items = await downloadPromptLibraryFromPromptWordsOss();
            setEffectivePromptLibrary(items);
            alert(tUi("已从云端恢复常用提示词库（共 {0} 项）", items.length));
        } catch (e) {
            alert(tUi("云端下载失败：{0}", (e instanceof Error ? e.message : String(e))));
        } finally {
            setPromptWordsOssBusy(false);
        }
    }, [promptWordsOssBusy, setEffectivePromptLibrary]);

    const handleSavedSkillsCloudBackup = useCallback(async () => {
        if (promptWordsOssBusy) return;
        setPromptWordsOssBusy(true);
        try {
            await uploadSavedSkillsToPromptWordsOss();
            alert(tUi("Skill 库已备份到云端（Prompt words/saved_skills.json）"));
        } catch (e) {
            alert(tUi("云端备份失败：{0}", (e instanceof Error ? e.message : String(e))));
        } finally {
            setPromptWordsOssBusy(false);
        }
    }, [promptWordsOssBusy]);

    const handleSavedSkillsCloudDownload = useCallback(async () => {
        if (promptWordsOssBusy) return;
        setPromptWordsOssBusy(true);
        try {
            const skills = await downloadSavedSkillsFromPromptWordsOss();
            setSavedSkillsList(skills);
            alert(tUi("已从云端恢复 Skill 库（共 {0} 项）", skills.length));
        } catch (e) {
            alert(tUi("云端下载失败：{0}", (e instanceof Error ? e.message : String(e))));
        } finally {
            setPromptWordsOssBusy(false);
        }
    }, [promptWordsOssBusy]);
    
    // 同步外部变化到 DOM
    React.useEffect(() => {
        if (isInternalUpdateRef.current.systemPrompt) {
            isInternalUpdateRef.current.systemPrompt = false;
            return;
        }
        const externalValue = (node.settings?.systemPrompt as string) || '';
        if (systemPromptRef.current && systemPromptRef.current.value !== externalValue) {
            systemPromptRef.current.value = externalValue;
        }
    }, [node.settings?.systemPrompt]);
    
    React.useEffect(() => {
        if (isInternalUpdateRef.current.userPrompt) {
            isInternalUpdateRef.current.userPrompt = false;
            return;
        }
        const externalValue = (node.settings?.userPrompt as string) || '';
        if (userPromptRef.current && userPromptRef.current.value !== externalValue) {
            userPromptRef.current.value = externalValue;
        }
    }, [node.settings?.userPrompt]);
    
    // 保持 ref 与本地 state 一致，供 applyStreamingOutput 等直接写 ref 时使用
    React.useEffect(() => {
        if (outputContentRef.current && outputContentRef.current.value !== localOutputContent) {
            outputContentRef.current.value = localOutputContent;
        }
    }, [localOutputContent]);

    // 不在 useEffect 里根据 outputContent 清空 hasStreamingOutput，避免流式结束后 store 未及时更新导致按钮闪退
    // 仅当用户主动清空输出区时在 onChange 里清除（见下方 textarea onChange）

    // 【新增】监听输出区域高度变化并持久化，避免移出视窗后高度重置
    // 使用 ref 记录是否已初始化高度和保存的高度
    // 【移除】不再需要手动调整高度相关的 ref，输出内容区域现在自动跟随主 UI 框大小变化
    // 保存最新的 node.settings 引用，避免闭包问题
    const nodeSettingsRef = React.useRef(node.settings);
    nodeSettingsRef.current = node.settings;
    const reportOpenRouterInfo = React.useCallback((info: OpenRouterReplyInfo) => {
        const settings = { ...nodeSettingsRef.current, agentOpenRouterReply: info };
        nodeSettingsRef.current = settings;
        updateNode(node.id, { settings });
    }, [node.id, updateNode]);
    const updateNodeRef = React.useRef(updateNode);
    updateNodeRef.current = updateNode;

    useEffect(() => {
        const sync = () => {
            setGlobalOssUploadEnabled(isGlobalOssUploadEnabled());
            setOssConfigured(isMediaHostingOssConfigured());
            setMediaHostingProvider(getMediaHostingProvider());
        };
        sync();
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, sync);
    }, []);

    const clearAgentPromptDebounceTimers = React.useCallback(() => {
        if (updateTimeoutRefs.current.systemPrompt) {
            clearTimeout(updateTimeoutRefs.current.systemPrompt);
            updateTimeoutRefs.current.systemPrompt = null;
        }
        if (updateTimeoutRefs.current.userPrompt) {
            clearTimeout(updateTimeoutRefs.current.userPrompt);
            updateTimeoutRefs.current.userPrompt = null;
        }
        if (updateTimeoutRefs.current.outputContent) {
            clearTimeout(updateTimeoutRefs.current.outputContent);
            updateTimeoutRefs.current.outputContent = null;
        }
    }, []);

    const buildLatestAgentSettings = React.useCallback((): Record<string, any> => {
        const latestSettings: Record<string, any> = { ...nodeSettingsRef.current };
        if (systemPromptRef.current) latestSettings.systemPrompt = systemPromptRef.current.value;
        if (userPromptRef.current) latestSettings.userPrompt = userPromptRef.current.value;
        if (outputContentRef.current) latestSettings.outputContent = outputContentRef.current.value;
        return latestSettings;
    }, []);

    const handleModelStage1Select = React.useCallback(
        (modelId: string) => {
            clearAgentPromptDebounceTimers();
            setModelStage1(modelId);
            const nextGroup = getModelSettings(modelId)?.platformGroup || PLATFORM_GROUP_AUTO;
            updateNode(node.id, {
                settings: {
                    ...buildLatestAgentSettings(),
                    modelStage1: modelId,
                    platformGroup: nextGroup,
                },
            });
        },
        [buildLatestAgentSettings, clearAgentPromptDebounceTimers, node.id, updateNode]
    );

    const handleModelStage2Select = React.useCallback(
        (modelId: string) => {
            clearAgentPromptDebounceTimers();
            setModelStage2(modelId);
            const nextGroup = getModelSettings(modelId)?.platformGroup || PLATFORM_GROUP_AUTO;
            updateNode(node.id, {
                settings: {
                    ...buildLatestAgentSettings(),
                    modelStage2: modelId,
                    platformGroupStage2: nextGroup,
                },
            });
        },
        [buildLatestAgentSettings, clearAgentPromptDebounceTimers, node.id, updateNode]
    );

    const handleGeminiApiFormatChange = React.useCallback(
        (format: GeminiChatApiFormat) => {
            setGeminiApiFormat(format);
            updateNode(node.id, {
                settings: { ...buildLatestAgentSettings(), agentGeminiApiFormat: format },
            });
        },
        [buildLatestAgentSettings, node.id, updateNode],
    );

    const handleReasoningEffortChange = React.useCallback(
        (effort: ReasoningEffort) => {
            setReasoningEffort(effort);
            updateNode(node.id, {
                settings: { ...buildLatestAgentSettings(), agentReasoningEffort: effort },
            });
        },
        [buildLatestAgentSettings, node.id, updateNode],
    );

    const stage1ChatConfig = useMemo(
        () => chatModels.find((c) => c.id === modelStage1),
        [chatModels, modelStage1],
    );
    const stage1ModelName = stage1ChatConfig?.modelName || modelStage1;
    const stage1WebMode = geminiWebMode(modelStage1);
    const stage2WebMode = geminiWebMode(modelStage2);
    const stage1IsGemini = !stage1WebMode && !isAntigravityModel(modelStage1) && isGeminiChatModel(modelStage1, stage1ModelName);
    const stage1SupportsReasoningEffort = supportsReasoningEffortForModel(modelStage1, stage1ModelName);
    const stage2ChatConfig = useMemo(
        () => chatModels.find((c) => c.id === modelStage2),
        [chatModels, modelStage2],
    );
    const stage2ModelName = stage2ChatConfig?.modelName || modelStage2;
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const showStage1PlatformGroupPicker = useShowGatewayKeyPicker(stage1ChatConfig, globalBaseUrl);
    const showStage2PlatformGroupPicker = useShowGatewayKeyPicker(stage2ChatConfig, globalBaseUrl);
    const platformGroup = useMemo(
        () => resolveAgentPlatformGroup(modelStage1, node.settings?.platformGroup),
        [modelStage1, node.settings?.platformGroup],
    );
    const platformGroupStage2 = useMemo(
        () => resolveAgentPlatformGroup(modelStage2, node.settings?.platformGroupStage2),
        [modelStage2, node.settings?.platformGroupStage2],
    );

    const handlePlatformGroupChange = React.useCallback(
        (group: string) => {
            updateNode(node.id, {
                settings: { ...buildLatestAgentSettings(), platformGroup: group },
            });
        },
        [buildLatestAgentSettings, node.id, updateNode],
    );

    const handlePlatformGroupStage2Change = React.useCallback(
        (group: string) => {
            updateNode(node.id, {
                settings: { ...buildLatestAgentSettings(), platformGroupStage2: group },
            });
        },
        [buildLatestAgentSettings, node.id, updateNode],
    );

    const resolveAgentChatAuth = React.useCallback(
        (modelId: string, group: string) => {
            const chatConfig = apiConfigs.find((c) => c.type === 'Chat' && c.id === modelId);
            const resolvedBaseUrl = (
                apiConfigManager.getResolvedModelBaseUrl(chatConfig?.id || modelId) ||
                chatConfig?.url ||
                'https://ai.comfly.org'
            ).replace(/\/+$/, '');
            const useOfficialModelKey =
                isDeepSeekOfficialChatModel(chatConfig?.id || modelId) ||
                isDeepSeekOfficialUrl(resolvedBaseUrl) ||
                isMimoOfficialChatModel(chatConfig?.id || modelId) ||
                isMimoOfficialUrl(resolvedBaseUrl);
            const apiKey = resolveNodeApiKey(chatConfig?.key, globalApiKey, undefined, {
                platformGroup: useOfficialModelKey ? PLATFORM_GROUP_MODEL_KEY : group,
                modelId: chatConfig?.id || modelId,
                modelName: chatConfig?.modelName || modelId,
                baseUrl: resolvedBaseUrl,
                modelSavedApiKeyId: chatConfig?.savedApiKeyId,
            });
            return { chatConfig, apiKey, baseUrl: resolvedBaseUrl, soonGroupHeaders: openRouterSoonGroupHeaders(group) };
        },
        [apiConfigs, globalApiKey],
    );

    // 当外部 settings 中的运行状态变化时，同步到本地 isGenerating
    React.useEffect(() => {
        const running = Boolean(node.settings?._agentRunning);
        setIsGenerating(running);
    }, [node.settings?._agentRunning]);

    /**
     * 将流式输出刷入受控 state（每动画帧最多一次），形成「打字机」效果。
     * 对齐 TextNode scheduleStreamingContent：不逐 chunk setState，多节点并发时减轻主线程压力。
     * 当有内容时设置 hasStreamingOutput，使续写/洗稿按钮在流式完成后即显示。
     */
    const flushStreamingOutputFrame = React.useCallback(() => {
        streamRenderRafRef.current = null;
        const text = pendingStreamTextRef.current;
        if (text === null) return;
        // 拖动/缩放中改 value + 读 scrollHeight 都会强制重排，多 Agent 并发时和跟手抢帧
        if (shouldDeferCanvasStreamingFrame(lastStreamFlushAtRef.current)) {
            streamRenderRafRef.current = requestAnimationFrame(flushStreamingOutputFrame);
            return;
        }
        lastStreamFlushAtRef.current = performance.now();
        // 非受控 textarea：流式期间直写 DOM，不 setState，避免每帧重渲染整个 5000+ 行组件
        const textarea = outputContentRef.current;
        if (textarea) textarea.value = text;
        lastOutputContentRef.current = text;
        if (text.length > 0 && !hasStreamingOutputSetRef.current) {
            hasStreamingOutputSetRef.current = true;
            setHasStreamingOutput(true); // 仅首次有内容时触发一次重渲染（显示续写/洗稿按钮）
        }
        requestAnimationFrame(() => {
            const textarea = outputContentRef.current;
            if (textarea) textarea.scrollTop = textarea.scrollHeight;
        });
    }, []);

    /** 取消待执行 rAF，并立刻写入最终文案（流式结束 / 取消 / 卸载） */
    const flushStreamingOutputNow = React.useCallback((text?: string) => {
        if (streamRenderRafRef.current !== null) {
            cancelAnimationFrame(streamRenderRafRef.current);
            streamRenderRafRef.current = null;
        }
        let finalText = text !== undefined ? text : pendingStreamTextRef.current;
        pendingStreamTextRef.current = null;
        // 非受控 textarea：取消时 pending 可能已被 rAF 消费，从 DOM 兜底读取已流出的部分文案，避免 localOutputContent 与 DOM 脱节
        if ((finalText === null || finalText === undefined) && outputContentRef.current) {
            finalText = outputContentRef.current.value || null;
        }
        if (finalText === null || finalText === undefined) return;
        setLocalOutputContent(finalText);
        lastOutputContentRef.current = finalText;
        if (finalText.length > 0 && !hasStreamingOutputSetRef.current) {
            hasStreamingOutputSetRef.current = true;
            setHasStreamingOutput(true);
        }
        const textarea = outputContentRef.current;
        if (textarea) {
            // 非受控 textarea：落库后直接同步 DOM，确保 UI 立即显示最终文案
            if (textarea.value !== finalText) textarea.value = finalText;
            textarea.scrollTop = textarea.scrollHeight;
        }
    }, []);

    const applyStreamingOutput = React.useCallback((text: string) => {
        pendingStreamTextRef.current = text;
        lastOutputContentRef.current = text; // 卸载兜底：即使尚未 flush 到 state 也能读到最新流式文案
        if (streamRenderRafRef.current !== null) return;
        streamRenderRafRef.current = requestAnimationFrame(flushStreamingOutputFrame);
    }, [flushStreamingOutputFrame]);
    
    // 【移除手动调整高度逻辑】输出内容区域现在自动跟随主 UI 框大小变化，无需手动调整
    
    // 清理定时器并保存当前输入值
    React.useEffect(() => {
        return () => {
            if (streamRenderRafRef.current !== null) {
                cancelAnimationFrame(streamRenderRafRef.current);
                streamRenderRafRef.current = null;
            }
            if (pendingStreamTextRef.current !== null) {
                lastOutputContentRef.current = pendingStreamTextRef.current;
                pendingStreamTextRef.current = null;
            }
            Object.values(updateTimeoutRefs.current).forEach(timeout => {
                if (timeout) clearTimeout(timeout);
            });
            
            // 立即保存所有当前值
            const updates: Record<string, any> = {};
            let hasChanges = false;
            
            // 【修复】使用nodeSettingsRef.current获取最新settings，避免cleanup闭包中的旧值
            const latestSettings = nodeSettingsRef.current || {};
            
            if (systemPromptRef.current) {
                const currentValue = systemPromptRef.current.value;
                const savedValue = (latestSettings.systemPrompt as string) || '';
                if (currentValue !== savedValue && (currentValue.trim() || !savedValue.trim())) {
                    updates.systemPrompt = currentValue;
                    hasChanges = true;
                }
            }
            
            if (userPromptRef.current) {
                const currentValue = userPromptRef.current.value;
                const savedValue = (latestSettings.userPrompt as string) || '';
                if (currentValue !== savedValue && (currentValue.trim() || !savedValue.trim())) {
                    updates.userPrompt = currentValue;
                    hasChanges = true;
                }
            }
            
            // 【修复】卸载时 outputContentRef.current 可能已为 null，用 lastOutputContentRef 兜底。
            // 空 textarea.value（''）不能用 ?? 回退，否则会把流式/已保存输出写成空串，Agent 节点变空壳。
            const savedOutput = (latestSettings.outputContent as string) || '';
            const fromDom = outputContentRef.current?.value;
            const fromLive = lastOutputContentRef.current || '';
            const outputValue =
                (typeof fromDom === 'string' && fromDom.trim() ? fromDom : '') ||
                (fromLive.trim() ? fromLive : '') ||
                fromDom ||
                fromLive;
            if (outputValue !== savedOutput && (String(outputValue || '').trim() || !savedOutput.trim())) {
                updates.outputContent = outputValue;
                hasChanges = true;
            }
            
            if (hasChanges) {
                updateNodeRef.current(node.id, { 
                    settings: { ...latestSettings, ...updates }
                });
            }
        };
    }, [node.id]); // 【修复】仅依赖 node.id；updateNode 通过 ref 使用，避免因父组件每次传入新引用导致 cleanup 反复执行引发无限重渲染/抖动
    
    // 仅在使用本地库时写入 localStorage；外部传入时由 App 统一保存
    const promptLibrarySaveTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingLibraryRef = React.useRef<PromptItem[] | null>(null);
    useEffect(() => {
        if (setExternalPromptLibrary) return;
        pendingLibraryRef.current = localPromptLibrary;
        const id = setTimeout(() => {
            safeSetPromptLibrary(PROMPT_LIBRARY_KEY, localPromptLibrary);
            promptLibrarySaveTimeoutRef.current = null;
            pendingLibraryRef.current = null;
        }, 400);
        promptLibrarySaveTimeoutRef.current = id;
        return () => {
            if (promptLibrarySaveTimeoutRef.current) {
                clearTimeout(promptLibrarySaveTimeoutRef.current);
                promptLibrarySaveTimeoutRef.current = null;
            }
            if (pendingLibraryRef.current) {
                safeSetPromptLibrary(PROMPT_LIBRARY_KEY, pendingLibraryRef.current);
                pendingLibraryRef.current = null;
            }
        };
    }, [localPromptLibrary, setExternalPromptLibrary]);
    
    // 获取连接的输入媒体 - 【修复】添加依赖，实时更新
    // 不仅要监听connections变化，还要监听nodes变化（节点内容可能改变）
    // 【关键修复】创建一个依赖键，包含所有连接节点的content，确保内容变化时触发更新
    const connectedNodesContentKey = useMemo(() => {
        const incomingConnections = connections.filter(c => 
            c.to === node.id && (!c.inputType || c.inputType === 'default')
        );
        
        // 获取所有连接节点的content，作为依赖键
        const contentKeys = incomingConnections.map(conn => {
            const sourceNode = nodeIdMap.get(conn.from);
            if (!sourceNode) return '';
            
            // 对于预览节点，使用selectedPreviewImage或previewMjImages
            if (sourceNode.type === 'preview') {
                if (sourceNode.selectedPreviewImage) {
                    return `${conn.from}:${sourceNode.selectedPreviewImage}`;
                } else if (sourceNode.previewMjImages && Array.isArray(sourceNode.previewMjImages)) {
                    return `${conn.from}:${(sourceNode.previewMjImages as string[])[0] || ''}`;
                }
            }
            
            // 对于其他节点，使用content
            return `${conn.from}:${sourceNode.content || ''}`;
        });
        
        return contentKeys.join('|');
    }, [connections, nodeIdMap, node.id]);
    
    // 【新增】从 getOrderedInputItems（优先）获取所有媒体项，然后分离图片和视频
    const orderedInputItemsAll = useMemo(() => {
        const items = getOrderedInputItems
            ? getOrderedInputItems(node.id)
            : (getConnectedInputItems ? getConnectedInputItems(node.id) : []);
        return items.map((it) => {
            const url = normalizeConnectedMediaUrl(it.url);
            return {
                ...it,
                url,
                assetId: resolveConnectedRefAssetId(url, it.assetId),
            };
        });
    }, [getOrderedInputItems, getConnectedInputItems, node.id, connectedNodesContentKey, dataVersion]);

    /** 单次遍历同时生成展示 URL 与 API 所需 assetId 对齐数组。 */
    const { connectedImages, connectedVideos, orderedImageItems, orderedVideoItems } = useMemo(() => {
        const images: string[] = [];
        const videos: string[] = [];
        const imageItems: typeof orderedInputItemsAll = [];
        const videoItems: typeof orderedInputItemsAll = [];
        for (const item of orderedInputItemsAll) {
            if (!item.url) continue;
            if (item.type === 'image') {
                images.push(item.url);
                imageItems.push(item);
            } else if (item.type === 'video') {
                videos.push(item.url);
                videoItems.push(item);
            }
        }
        return {
            connectedImages: images,
            connectedVideos: videos,
            orderedImageItems: imageItems,
            orderedVideoItems: videoItems,
        };
    }, [orderedInputItemsAll]);

    const hasInputMedia = connectedImages.length > 0 || connectedVideos.length > 0;
    
    // 懒加载连接的图片内容（处理 content_ref:xxx 格式的引用）
    const connectedImagesKey = useMemo(() => {
        // 使用connectedImages的内容作为key，确保内容变化时key也变化
        return connectedImages.join('|');
    }, [connectedImages]);
    
    const lazyImageResults = useLazyContents(connectedImages, { useThumbnail: true, preferConstantDisplay: true });
    const loadedImages = useMemo(() => {
        const results = lazyImageResults.map((result, idx) => ({
            // originalUrl 用于“叉叉取消引用”时定位 sourceNodeId（避免 lazy content 替换导致映射失败）
            originalUrl: connectedImages[idx],
            url: result.content || connectedImages[idx],
            isLoading: result.isLoading,
            hasError: result.hasError
        }));
        // 【修复】移除不必要的控制台日志
        // console.log('[CustomAgentNode] loadedImages updated:', results.length, results.map(r => r.url?.substring(0, 50)));
        return results;
    }, [lazyImageResults, connectedImagesKey]); // 使用connectedImagesKey作为依赖

    const connectedVideosKey = useMemo(() => connectedVideos.join('|'), [connectedVideos]);
    const lazyVideoResults = useLazyContents(connectedVideos, {
        shouldLoadContent: true,
        preferConstantDisplay: true,
    });
    const loadedVideos = useMemo(
        () =>
            lazyVideoResults.map((result, idx) => ({
                originalUrl: connectedVideos[idx],
                url: result.content || connectedVideos[idx],
                isLoading: result.isLoading,
                hasError: result.hasError,
            })),
        [lazyVideoResults, connectedVideosKey]
    );

    const [referenceMediaThumbs, setReferenceMediaThumbs] = useState<Record<string, string>>({});
    const referenceMediaThumbInflightRef = useRef<Set<string>>(new Set());
    const referenceMediaThumbReadyRef = useRef<Set<string>>(new Set());
    const referenceMediaThumbMountedRef = useRef(true);

    useEffect(() => {
        referenceMediaThumbMountedRef.current = true;
        return () => {
            referenceMediaThumbMountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        loadedImages.forEach((image) => {
            if (!image.url || image.isLoading || image.hasError) return;
            const displayCandidate = getVideoDisplayUrl(image.url) || image.url;
            if (!isHeavyAgentPreviewImageUrl(displayCandidate)) return;

            const key = image.originalUrl || displayCandidate;
            if (referenceMediaThumbs[key]) return;
            if (referenceMediaThumbReadyRef.current.has(key)) return;
            if (referenceMediaThumbInflightRef.current.has(key)) return;

            referenceMediaThumbInflightRef.current.add(key);
            void runLocalPreviewWork(() => createThumbnailForAi(displayCandidate, 160))
                .then(({ url: smallUrl }) => {
                    referenceMediaThumbReadyRef.current.add(key);
                    if (!referenceMediaThumbMountedRef.current) return;
                    setReferenceMediaThumbs((prev) => (prev[key] ? prev : { ...prev, [key]: smallUrl }));
                })
                .catch(() => {
                    referenceMediaThumbInflightRef.current.delete(key);
                });
        });
    }, [loadedImages, referenceMediaThumbs]);

    const getAgentReferenceDisplayUrl = useCallback((url: string | undefined, originalUrl: string | undefined) => {
        if (originalUrl && referenceMediaThumbs[originalUrl]) return referenceMediaThumbs[originalUrl];
        if (url && referenceMediaThumbs[url]) return referenceMediaThumbs[url];
        const light = coerceReferenceStripLightImageUrl(url);
        if (!light) return '';
        if (!canDisplayConnectedRefImmediately(light) && !light.startsWith('content_ref:')) return '';
        if (!isHeavyAgentPreviewImageUrl(light)) return light;
        return referenceMediaThumbs[String(originalUrl || url)] || referenceMediaThumbs[String(url)] || '';
    }, [referenceMediaThumbs]);

    /** 引用媒体条：图片+视频统一顺序（与文字节点提示词下方缩略图一致） */
    const referenceMediaItems = useMemo(
        () => orderedInputItemsAll.filter((it) => it.type === 'image' || it.type === 'video'),
        [orderedInputItemsAll],
    );
    const antigravityReferenceMode = antigravityReferenceModeFromSettings(node.settings?.antigravityReferenceMode);

    const generateAccountText = useCallback(async (
        modelId: string, prompt: string, signal: AbortSignal, onText: (text: string) => void,
        items: typeof referenceMediaItems = [],
    ) => {
        const mode = geminiWebMode(modelId);
        if (!mode) return generateAntigravityText(modelId, prompt, signal, onText, items, antigravityReferenceMode);
        try {
            return await generateGeminiWebText({
                mode, effort: normalizeReasoningEffortForModel(modelId, reasoningEffort),
                prompt, signal, onText, onStatus: setGeminiWebStatus,
                references: () => Promise.all(items.map(item => {
                    const url = item.url || `local-asset://${item.assetId}`;
                    return item.type === 'image' ? resolveOriginalImageBlobForGenApi(url, item.assetId) : urlToVideoBlob(url, item.assetId);
                })),
            });
        } finally {
            if (!abortControllerRef.current || abortControllerRef.current.signal === signal) setGeminiWebStatus('');
        }
    }, [reasoningEffort, antigravityReferenceMode]);

    const loadedImageByUrl = useMemo(() => {
        const map = new Map<string, (typeof loadedImages)[number]>();
        loadedImages.forEach((img) => map.set(img.originalUrl, img));
        return map;
    }, [loadedImages]);

    const loadedVideoByUrl = useMemo(() => {
        const map = new Map<string, (typeof loadedVideos)[number]>();
        loadedVideos.forEach((video) => map.set(video.originalUrl, video));
        return map;
    }, [loadedVideos]);

    // 引用媒体长按拖拽调换顺序 + 叉叉取消引用（图片/视频共用一套索引）
    const [draggedItemIndex, setDraggedItemIndex] = useState<number | null>(null);
    const [hoveredItemIndex, setHoveredItemIndex] = useState<number | null>(null);

    // 旧项目保存时远程图可能落成 N/A 占位：按连线 assetId 从 assetStore 恢复缩略图
    useEffect(() => {
        const imageItems = orderedInputItemsAll.filter((it) => it.type === 'image' && it.assetId);
        if (imageItems.length === 0) return;

        let cancelled = false;
        void (async () => {
            for (const item of imageItems) {
                const orig = normalizeConnectedMediaUrl(item.url);
                if (
                    orig &&
                    !isMediaUnavailablePlaceholderUrl(orig) &&
                    (orig.startsWith('content_ref:') || orig.startsWith('blob:') || orig.startsWith('data:image/'))
                ) {
                    continue;
                }
                const key = orig || item.assetId || '';
                if (!key || referenceMediaThumbs[key]) continue;
                try {
                    let recovered = await assetStore.getAssetUrl(item.assetId!);
                    if (!recovered) {
                        const { resolveLocalCachedDisplayUrls } = await import(
                            '../../utils/historyLocalAssetResolve'
                        );
                        const local = await resolveLocalCachedDisplayUrls(item.assetId!);
                        recovered = local?.displayUrl || null;
                    }
                    if (!recovered || cancelled || !referenceMediaThumbMountedRef.current) continue;
                    setReferenceMediaThumbs((prev) =>
                        prev[key] ? prev : { ...prev, [key]: recovered, [item.assetId!]: recovered }
                    );
                } catch {
                    /* ignore */
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [orderedInputItemsAll, referenceMediaThumbs]);

    const imageSourceMap = useMemo(() => {
        // originalUrl -> sourceNodeId
        const map = new Map<string, string>();
        const incoming = connections.filter(c => c.to === node.id && (!c.inputType || c.inputType === 'default'));
        incoming.forEach(conn => {
            const sourceNode = nodeIdMap.get(conn.from);
            if (!sourceNode) return;

            const getUrlsForSource = (): string[] => {
                const urls: string[] = [];
                const push = (raw: unknown) => {
                    const s = normalizeConnectedMediaUrl(raw);
                    if (s && !urls.includes(s)) urls.push(s);
                };

                if (sourceNode.type === 'preview') {
                    if (sourceNode.selectedPreviewImage) {
                        push(sourceNode.selectedPreviewImage);
                        return urls;
                    }
                    if (sourceNode.previewMjImages && Array.isArray(sourceNode.previewMjImages) && (sourceNode.previewMjImages as string[]).length > 0) {
                        push((sourceNode.previewMjImages as unknown[])[0]);
                        return urls;
                    }
                    push(sourceNode.content);
                    return urls;
                }

                if (sourceNode.type === 'input-image' || sourceNode.type === 'video-input' || sourceNode.type === 'rh-app') {
                    push(sourceNode.content);
                    if (sourceNode.type === 'input-image') {
                        const st = (sourceNode.settings || {}) as Record<string, unknown>;
                        // 全局 OSS：getConnectedInputItems 用下游原片 URL（videos/），
                        // 而 content 常为封面 thumbnails/；两侧都要能反查 sourceNode
                        push(st[OSS_REMOTE_URL_SETTING_KEY]);
                        push(st[OSS_THUMBNAIL_URL_SETTING_KEY]);
                        push(st.videoPosterUrl);
                        push(sourceNode.videoPosterUrl);
                        push(resolveInputImageUrlForDownstream(sourceNode));
                        push(getInputImageDisplayUrl(sourceNode));
                    }
                    if (sourceNode.type === 'video-input') {
                        const st = (sourceNode.settings || {}) as Record<string, unknown>;
                        push(st[OSS_REMOTE_URL_SETTING_KEY]);
                        push(st._assetId ? `local-asset://${String(st._assetId).trim()}` : '');
                    }
                    const genImages = sourceNode.settings?.generatedImages as Array<{ fullUrl: string }> | undefined;
                    if (genImages?.length) {
                        genImages.forEach((img) => push(img.fullUrl));
                    }
                    return urls;
                }

                if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
                    // 连线 URL 是下游原图（images/），content 常为列表封面。两侧都要能反查到源节点。
                    const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
                    push(out?.url);
                    push(sourceNode.content);
                    const st = (sourceNode.settings || {}) as Record<string, unknown>;
                    push(st[OSS_REMOTE_URL_SETTING_KEY]);
                    push(st[OSS_THUMBNAIL_URL_SETTING_KEY]);
                    push(st.videoPosterUrl);
                    push(sourceNode.videoPosterUrl);
                    const genImages = st.generatedImages as
                        | Array<{ fullUrl?: string; thumbUrl?: string; url?: string }>
                        | undefined;
                    genImages?.forEach((img) => {
                        push(img.fullUrl);
                        push(img.thumbUrl);
                        push(img.url);
                    });
                    return urls;
                }

                push(sourceNode.content);
                return urls;
            };

            getUrlsForSource().forEach((url) => {
                if (url) map.set(url, conn.from);
            });
        });
        return map;
    }, [connections, nodeIdMap, node.id]);

    const collapsedStripRows = useMemo(() => {
        const items = pickCollapsedAgentMediaItems(orderedInputItemsAll, MAX_COLLAPSED_AGENT_THUMBS);
        return items.map((item) => {
            const sourceNodeId = imageSourceMap.get(item.url);
            const sourceNode = sourceNodeId ? nodeIdMap.get(sourceNodeId) : undefined;
            const mediaType = inferReferenceStripMediaType(item.url, item.type, sourceNode);

            let displaySrc = item.url;
            if (mediaType === 'image') {
                const loaded = loadedImages.find((img) => img.originalUrl === item.url);
                const resolved = loaded ? getVideoDisplayUrl(loaded.url) || loaded.url : item.url;
                displaySrc =
                    coerceReferenceStripLightImageUrl(
                        resolveReferenceStripSyncDisplayUrl(item.url, sourceNode),
                    ) ||
                    getAgentReferenceDisplayUrl(resolved, item.url) ||
                    '';
            } else {
                displaySrc = resolveReferenceStripSyncDisplayUrl(item.url, sourceNode);
            }

            const loadedImage = loadedImages.find((img) => img.originalUrl === item.url);
            const loadedVideo = loadedVideos.find((v) => v.originalUrl === item.url);

            return {
                rawUrl: item.url,
                displaySrc,
                mediaType,
                sourceNode,
                assetId: item.assetId,
                isLoading:
                    mediaType === 'image'
                        ? Boolean(loadedImage?.isLoading)
                        : Boolean(loadedVideo?.isLoading),
            };
        });
    }, [
        orderedInputItemsAll,
        imageSourceMap,
        nodeIdMap,
        loadedImages,
        loadedVideos,
        getAgentReferenceDisplayUrl,
    ]);

    const handleRemoveImage = useCallback((originalUrl: string, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!setConnections) return;
        const sourceNodeId = imageSourceMap.get(originalUrl);
        if (!sourceNodeId) return;
        setConnections(prev =>
            prev.filter(conn =>
                !(
                    conn.from === sourceNodeId &&
                    conn.to === node.id &&
                    (!conn.inputType || conn.inputType === 'default')
                )
            )
        );
    }, [imageSourceMap, node.id, setConnections]);

    const handleReorderItems = useCallback(
        (fromIdx: number, toIdx: number) => {
            if (
                fromIdx === toIdx ||
                fromIdx < 0 ||
                toIdx < 0 ||
                fromIdx >= referenceMediaItems.length ||
                toIdx >= referenceMediaItems.length
            ) {
                return;
            }

            const mediaItems = [...referenceMediaItems];
            const [removed] = mediaItems.splice(fromIdx, 1);
            mediaItems.splice(toIdx, 0, removed);

            const mediaUrlOrder = mediaItems.map((it) => it.url);
            let mediaIdx = 0;
            const nextOrder = orderedInputItemsAll.map((it) => {
                if (it.type === 'image' || it.type === 'video') {
                    const url = mediaUrlOrder[mediaIdx++];
                    return url ?? it.url;
                }
                return it.url;
            });

            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    inputItemOrder: nextOrder,
                },
            });
            setDraggedItemIndex(null);
        },
        [referenceMediaItems, orderedInputItemsAll, node.id, node.settings, updateNode],
    );

    const handleRemoveVideo = useCallback((originalUrl: string, e: React.MouseEvent) => {
        handleRemoveImage(originalUrl, e);
    }, [handleRemoveImage]);
    
    // 获取节点设置
    const systemPrompt = (node.settings?.systemPrompt as string) || '';
    const userPrompt = (node.settings?.userPrompt as string) || '';
    // 当前输出内容以 localOutputContent 为准（与 textarea 受控一致），node.settings 仅作同步源
    const outputContent = localOutputContent;
    // 从 settings 读取截断状态
    const savedIsTruncated = (node.settings?.isTruncated as boolean) || false;
    // 如果状态变化，同步到本地状态
    React.useEffect(() => {
        setIsTruncated(savedIsTruncated);
    }, [savedIsTruncated]);

    // 获取连接到本节点「元提示词」的上游节点列表（按连接顺序，同源多线只计一次）
    const connectedMetaPromptNodes = useMemo(() => {
        const conns = connections.filter(c => c.to === node.id && c.inputType === 'agent_meta_prompt');
        const list: CanvasNode[] = [];
        const seen = new Set<string>();
        for (const conn of conns) {
            if (!conn.from || seen.has(conn.from)) continue;
            const source = nodeIdMap.get(conn.from);
            if (source && (source.type === 'text-node' || source.type === 'custom-agent')) {
                seen.add(conn.from);
                list.push(source);
            }
        }
        return list;
    }, [connections, nodeIdMap, node.id]);

    // 获取连接到本节点「用户需求」的上游节点列表（按连接顺序，支持多连）
    const connectedUserInputNodes = useMemo(() => {
        const list: CanvasNode[] = [];
        const seen = new Set<string>();
        const pushSource = (fromId: string) => {
            if (seen.has(fromId)) return;
            const source = nodeIdMap.get(fromId);
            if (
                source &&
                (source.type === 'text-node' ||
                    source.type === 'custom-agent' ||
                    source.type === 'novel-input')
            ) {
                seen.add(fromId);
                list.push(source);
            }
        };
        for (const conn of connections) {
            if (conn.to !== node.id) continue;
            if (conn.inputType === 'agent_user_input') {
                pushSource(conn.from);
                continue;
            }
            // 兼容未指定 inputType 的文字节点连线（拨盘/菜单建连），避免仍读旧缓存
            if (!conn.inputType) {
                const source = nodeIdMap.get(conn.from);
                if (source?.type === 'text-node' || source?.type === 'novel-input') {
                    pushSource(conn.from);
                }
            }
        }
        return list;
    }, [connections, nodeIdMap, node.id]);

    // 兼容旧逻辑：元提示词「第一个」连接节点（用于指示器等）
    const connectedMetaPromptTextNode = useMemo(() => connectedMetaPromptNodes[0] ?? null, [connectedMetaPromptNodes]);

    // 兼容旧逻辑：用户需求「第一个」连接节点（用于指示器等）
    const connectedUserInputTextNode = useMemo(() => connectedUserInputNodes[0] ?? null, [connectedUserInputNodes]);

    // 获取连接到元提示词的agent节点（用于显示指示器）- 取第一个 Agent 节点
    const connectedMetaPromptAgentNode = useMemo(() => 
        connectedMetaPromptNodes.find(n => n.type === 'custom-agent') ?? null
    , [connectedMetaPromptNodes]);

    // 获取连接到用户需求的agent节点（用于显示指示器）- 取第一个 Agent 节点
    const connectedUserInputAgentNode = useMemo(() => 
        connectedUserInputNodes.find(n => n.type === 'custom-agent') ?? null
    , [connectedUserInputNodes]);

    // 获取连接的agent节点（用于引用output）- 使用Set和reduce优化查找
    const connectedAgentNodes = useMemo(() => {
        // 定义允许的输入类型集合
        const allowedInputTypes = new Set(['agent_meta_prompt', 'agent_user_input', 'agent_output', undefined]);
        
        // 使用reduce收集符合条件的连接
        const validConnections = connections.reduce<Connection[]>((acc, conn) => {
            if (conn.to === node.id && allowedInputTypes.has(conn.inputType)) {
                acc.push(conn);
            }
            return acc;
        }, []);
        
        // 收集所有agent节点
        const agentNodes: CanvasNode[] = [];
        for (const conn of validConnections) {
            const sourceNode = nodeIdMap.get(conn.from);
            if (sourceNode?.type === 'custom-agent') {
                agentNodes.push(sourceNode);
            }
        }
        
        return agentNodes;
    }, [connections, nodeIdMap, node.id]);

    // 从连接的元提示词节点按顺序拼接内容（支持多节点，连接顺序 = 拼接顺序）
    const metaPromptFromUpstream = useMemo(() => {
        if (connectedMetaPromptNodes.length === 0) return '';
        const parts: string[] = [];
        for (const n of connectedMetaPromptNodes) {
            const latest = nodeIdMap.get(n.id) || n;
            const text = latest.type === 'custom-agent'
                ? ((latest.settings?.outputContent as string) || '').trim()
                : ((latest.settings?.text as string) || latest.prompt || latest.content || '').trim();
            if (text) parts.push(text);
        }
        return parts.join('\n\n');
    }, [connectedMetaPromptNodes, nodeIdMap]);

    // 从连接的用户需求节点按顺序拼接内容（支持多节点，连接顺序 = 拼接顺序）
    const userInputFromUpstream = useMemo(() => {
        if (connectedUserInputNodes.length === 0) return '';
        const parts: string[] = [];
        for (const n of connectedUserInputNodes) {
            const latest = nodeIdMap.get(n.id) || n;
            const text = latest.type === 'custom-agent'
                ? ((latest.settings?.outputContent as string) || '').trim()
                : ((latest.settings?.text as string) || latest.prompt || latest.content || '').trim();
            if (text) parts.push(text);
        }
        return parts.join('\n\n');
    }, [connectedUserInputNodes, nodeIdMap, dataVersion]);

    // 从连接的agent节点获取output内容 - 使用节点映射表优化查找
    const agentOutputFromUpstream = useMemo(() => {
        if (connectedAgentNodes.length === 0) return '';
        
        // 收集所有非空的输出内容
        const outputContents: string[] = [];
        for (const agentNode of connectedAgentNodes) {
            const latestNode = nodeIdMap.get(agentNode.id) || agentNode;
            const outputContent = ((latestNode.settings?.outputContent as string) || '').trim();
            if (outputContent.length > 0) {
                outputContents.push(outputContent);
            }
        }
        
        return outputContents.join('\n\n');
    }, [connectedAgentNodes, nodeIdMap]);

    // 获取下游连接的节点 - 使用Set和Map优化查找性能
    const getDownstreamNodes = useCallback(() => {
        // 使用reduce构建下游节点ID集合
        const downstreamIdSet = connections.reduce<Set<string>>((acc, conn) => {
            if (conn.from === node.id) {
                acc.add(conn.to);
            }
            return acc;
        }, new Set());
        
        const result: CanvasNode[] = [];
        downstreamIdSet.forEach(id => {
            const foundNode = nodeIdMap.get(id);
            if (foundNode) {
                result.push(foundNode);
            }
        });
        
        return result;
    }, [connections, nodeIdMap, node.id]);

    // 自动将输出内容发送到下游的文本节点 - 使用for循环和条件判断优化
    const sendOutputToDownstreamTextNodes = useCallback((content: string) => {
        if (!content.trim() || !setNodes) return;
        
        const downstreamNodes = getDownstreamNodes();
        
        // 使用for循环收集文本节点，避免多次遍历
        const textNodes: CanvasNode[] = [];
        for (let i = 0; i < downstreamNodes.length; i++) {
            if (downstreamNodes[i].type === 'text-node') {
                textNodes.push(downstreamNodes[i]);
            }
        }
        
        if (textNodes.length === 0) {
            console.log('[CustomAgentNode] No downstream text nodes found');
            return;
        }
        
        console.log('[CustomAgentNode] Sending output to downstream text nodes:', {
            contentLength: content.length,
            textNodesCount: textNodes.length,
            textNodeIds: textNodes.map(n => n.id)
        });
        
        // 使用for循环更新每个下游文本节点的内容
        for (const textNode of textNodes) {
            // 提取当前文本节点的内容，使用不同的字段访问策略
            const settingsText = (textNode.settings?.text as string) || '';
            const promptText = textNode.prompt || '';
            const currentText = settingsText || promptText;
            
            // 判断是否需要更新：内容为空或内容与输出一致
            const shouldUpdate = !currentText.trim() || currentText === content;
            
            if (shouldUpdate) {
                updateNode(textNode.id, {
                    settings: {
                        ...textNode.settings,
                        text: content
                    },
                    prompt: content
                });
                console.log(`[CustomAgentNode] Updated text node ${textNode.id} with output content`);
            } else {
                console.log(`[CustomAgentNode] Skipped updating text node ${textNode.id} as it has manual content`);
            }
        }
    }, [getDownstreamNodes, updateNode, setNodes]);

    const getAgentInputTypeForSource = useCallback((requestedInputType: string): string => {
        if (!connectingSource || connectingSource === node.id) return requestedInputType;
        const sourceNode = nodeIdMap.get(connectingSource);
        return resolveCustomAgentDropInputType(sourceNode, requestedInputType);
    }, [connectingSource, node.id, nodeIdMap]);

    // 处理输入端口的鼠标按下事件
    const handleInputMouseDown = useCallback((e: React.MouseEvent, inputType: string) => {
        e.stopPropagation();
        e.preventDefault();
        if (canvasRef?.current && view && setMousePos) {
            const rect = canvasRef.current.getBoundingClientRect();
            const worldX = (e.clientX - rect.left - view.x) / view.zoom;
            const worldY = (e.clientY - rect.top - view.y) / view.zoom;
            setMousePos(withWireFingerWorldOffset(worldX, worldY, view.zoom));
        }
        if (setConnectingTarget) setConnectingTarget(node.id);
        if (setConnectingInputType) setConnectingInputType(inputType as any);
    }, [node.id, canvasRef, view, setMousePos, setConnectingTarget, setConnectingInputType]);

    // 处理输入端口的鼠标释放事件
    const handleInputMouseUp = useCallback((e: React.MouseEvent, inputType: string) => {
        (e as any).__handledByCustomAgent = true;
        e.stopPropagation();
        e.preventDefault();

        const effectiveInputType = getAgentInputTypeForSource(inputType);

        if (connectingSource && connectingSource !== node.id && setConnections && generateId) {
            const exists = connections.some(c => 
                c.from === connectingSource && c.to === node.id && (c.inputType || 'default') === effectiveInputType
            );
            if (!exists) {
                const allowMultiple =
                    effectiveInputType === 'default' ||
                    effectiveInputType === 'agent_user_input' ||
                    effectiveInputType === 'agent_meta_prompt';
                if (!allowMultiple) {
                    setConnections(prev => prev.filter(c => 
                        !(c.to === node.id && (c.inputType || 'default') === effectiveInputType)
                    ));
                }
                setConnections(prev => [...prev, {
                    id: generateId(),
                    from: connectingSource,
                    to: node.id,
                    inputType: effectiveInputType as Connection['inputType']
                }]);
            }
            if (setConnectingSource) {
                setConnectingSource(null);
            }
        }
    }, [node.id, connectingSource, connections, setConnections, generateId, setConnectingSource, getAgentInputTypeForSource]);

    // 处理区域拖拽连接（自动识别区域并设置inputType）
    const handleAreaMouseUp = useCallback((e: React.MouseEvent, inputType: string) => {
        const target = e.target as HTMLElement;

        // 元提示词区块内：勿把松手落在模型/联网/提示词库工具栏上误判为接到输入口
        if (target.closest('[data-node-header-toolbar]')) return;

        // 拉线进入时：标签行单独 capture 处理，避免与区块 capture 重复触发
        if (connectingSource && target.closest('[data-agent-wire-drop-row]')) return;

        // 检查是否点击在连接点上（如果是，让连接点自己的 handler 处理，这里跳过）
        const clickedOnConnectionPoint = target.closest('[data-input-type]');
        if (clickedOnConnectionPoint) return;
        
        // 【核心修复 1】立即打上"已处理"标记，防止外部菜单弹出
        (e as any).__handledByCustomAgent = true;
        
        // 【核心修复 2】检查连线状态
        // 如果没有正在连线 (connectingSource 为空)，则恢复默认行为（比如点击输入框打字）
        if (!connectingSource) {
            // 如果点的是交互元素（按钮、输入框等），允许默认操作，不要拦截
            if (target.tagName === 'BUTTON' || 
                target.tagName === 'INPUT' || 
                target.tagName === 'TEXTAREA' ||
                target.tagName === 'SELECT' ||
                target.closest('button') ||
                target.closest('input') ||
                target.closest('select')) {
                return;
            }
        }
        
        // 【核心修复 3】强制阻止事件冒泡和默认行为
        e.stopPropagation();
        e.preventDefault();
        
        const effectiveInputType = getAgentInputTypeForSource(inputType);

        // 执行连接逻辑
        if (connectingSource && connectingSource !== node.id && setConnections && generateId) {
            const exists = connections.some(c => 
                c.from === connectingSource && c.to === node.id && (c.inputType || 'default') === effectiveInputType
            );
            if (!exists) {
                // 引用媒体(default)、用户需求、元提示词都允许多条连线，不删旧连接。
                const allowMultiple =
                    effectiveInputType === 'default' ||
                    effectiveInputType === 'agent_user_input' ||
                    effectiveInputType === 'agent_meta_prompt';
                if (!allowMultiple) {
                    setConnections(prev => prev.filter(c => 
                        !(c.to === node.id && (c.inputType || 'default') === effectiveInputType)
                    ));
                }
                // 添加新连接
                setConnections(prev => [...prev, {
                    id: generateId(),
                    from: connectingSource,
                    to: node.id,
                    inputType: effectiveInputType as Connection['inputType']
                }]);
                console.log(`[CustomAgentNode] ✅ Connected to ${effectiveInputType} via Area Drop`);
            }
            // 清理状态
            if (setConnectingSource) {
                setConnectingSource(null);
            }
        }
    }, [node.id, connectingSource, connections, setConnections, generateId, setConnectingSource, getAgentInputTypeForSource]);
    
    // 应用提示词模板
    const applyPromptTemplate = useCallback((template: PromptItem) => {
        // 【修复】使用nodeSettingsRef.current获取最新settings
        updateNode(node.id, {
            settings: {
                ...nodeSettingsRef.current,
                systemPrompt: template.prompt,
                appliedPromptName: template.name,
                appliedSkillName: undefined,
            }
        });
        if (systemPromptRef.current) {
            systemPromptRef.current.value = template.prompt;
            isInternalUpdateRef.current.systemPrompt = true;
        }
        setPromptLibraryOpen(false);
    }, [node.id, updateNode]);
    
    // 应用已保存的 Skill（来自 Chat Skill 模式保存的内容）
    const applySavedSkill = useCallback((skill: SavedSkillItem) => {
        // 【修复】使用nodeSettingsRef.current获取最新settings
        updateNode(node.id, {
            settings: {
                ...nodeSettingsRef.current,
                systemPrompt: skill.content,
                appliedSkillName: skill.name,
                appliedPromptName: undefined,
            }
        });
        if (systemPromptRef.current) {
            systemPromptRef.current.value = skill.content;
            isInternalUpdateRef.current.systemPrompt = true;
        }
        setSavedSkillsOpen(false);
    }, [node.id, updateNode]);

    const applyLocalFileSkill = useCallback(async (absPath: string, name: string, id: string) => {
        try {
            const content = await readLocalFileSkillContent(absPath);
            applySavedSkill({ id, name, content, createdAt: 0 });
        } catch (error) {
            alert(error instanceof Error ? tUi(error.message) : tUi(String(error)));
        }
    }, [applySavedSkill]);

    const handleSavedSkillsImportClick = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        savedSkillsImportInputRef.current?.click();
    }, []);

    const handleSavedSkillsImportFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
        e.stopPropagation();
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
            const text = await file.text();
            const result = importSavedSkillsFromFileText(file.name, text);
            if (!result.ok) {
                alert(tUi(result.message));
                return;
            }
            setSavedSkillsList(getSavedSkills());
            if (typeof window !== 'undefined' && (window as any).__toastSuccess) {
                const lower = file.name.toLowerCase();
                if (lower.endsWith('.txt') || lower.endsWith('.md')) {
                    const kb = (new TextEncoder().encode(text).length / 1024).toFixed(1);
                    (window as any).__toastSuccess(`已导入 ${file.name} 为 Skill（约 ${kb} KB，无字数截断）`);
                } else {
                    (window as any).__toastSuccess(`已导入 ${result.added} 项 Skill`);
                }
            }
        } catch {
            alert(tUi("读取文件失败。"));
        }
    }, []);
    
    // 保存新模板
    const savePromptTemplate = useCallback(() => {
        if (!promptForm.name.trim() || !promptForm.prompt.trim()) {
            alert(tUi("请填写模板名称和内容"));
            return;
        }
        
        if (editingPromptId) {
            // 编辑现有模板
            setEffectivePromptLibrary(prev => prev.map(p =>
                p.id === editingPromptId ? { ...p, name: promptForm.name, prompt: promptForm.prompt } : p
            ));
        } else {
            // 添加新模板
            const newTemplate: PromptItem = {
                id: `custom-${Date.now()}`,
                name: promptForm.name,
                prompt: promptForm.prompt
            };
            setEffectivePromptLibrary(prev => [...prev, newTemplate]);
        }
        
        setPromptForm({ name: '', prompt: '' });
        setEditingPromptId(null);
        setPromptLibraryEditorOpen(false);
    }, [promptForm, editingPromptId, setEffectivePromptLibrary]);

    // 删除模板（使用 confirmAsync 以在 Tauri 下正确显示确认弹窗）
    const deletePromptTemplate = useCallback(async (id: string) => {
        const confirmed = await confirmAsync('确定要删除这个模板吗？');
        if (confirmed) {
            setEffectivePromptLibrary(prev => prev.filter(p => p.id !== id));
        }
    }, [setEffectivePromptLibrary]);
    
    // 编辑模板
    const editPromptTemplate = useCallback((template: PromptItem) => {
        setPromptForm({ name: template.name, prompt: template.prompt });
        setEditingPromptId(template.id);
        setPromptLibraryEditorOpen(true);
    }, []);
    
    // 保存当前系统提示词为模板
    const saveCurrentAsTemplate = useCallback(() => {
        if (!systemPrompt.trim()) {
            alert(tUi("请先输入元提示词"));
            return;
        }
        setPromptForm({ name: '', prompt: systemPrompt });
        setEditingPromptId(null);
        setPromptLibraryEditorOpen(true);
    }, [systemPrompt]);

    // LLM 分析与生成
    const handleGenerate = useCallback(async () => {
        if (isGenerating) return;
        
        // 【修复】清除待执行的textarea debounce定时器，避免生成过程中被旧的debounce覆盖
        if (updateTimeoutRefs.current.systemPrompt) {
            clearTimeout(updateTimeoutRefs.current.systemPrompt);
            updateTimeoutRefs.current.systemPrompt = null;
        }
        if (updateTimeoutRefs.current.userPrompt) {
            clearTimeout(updateTimeoutRefs.current.userPrompt);
            updateTimeoutRefs.current.userPrompt = null;
        }
        
        // 【修复】从ref读取最新的textarea值，避免debounce未触发导致的状态不同步
        // 这确保即使用户刚刚输入（debounce还没来得及保存），生成也使用最新的输入
        const currentSystemPrompt = systemPromptRef.current?.value ?? systemPrompt;
        const currentUserPrompt = userPromptRef.current?.value ?? userPrompt;
        
        // 【修复】立即将最新的textarea值同步到node.settings，确保后续逻辑都使用一致的状态
        if (currentSystemPrompt !== systemPrompt || currentUserPrompt !== userPrompt) {
            isInternalUpdateRef.current.systemPrompt = true;
            isInternalUpdateRef.current.userPrompt = true;
            updateNode(node.id, {
                settings: {
                    ...nodeSettingsRef.current,
                    systemPrompt: currentSystemPrompt,
                    userPrompt: currentUserPrompt,
                }
            });
        }
        
        // 【修复】合并当前输入和上游节点内容，优先使用当前节点关键词，然后引用上游节点的关键词
        let finalSystemPrompt = '';
        const systemPromptParts: string[] = [];
        // 优先使用当前节点的元提示词（从ref读取的最新值）
        if (currentSystemPrompt.trim()) {
            systemPromptParts.push(currentSystemPrompt.trim());
        }
        // 【修复】然后引用连接到元提示词输入点的上游文字节点内容
        if (metaPromptFromUpstream.trim()) {
            systemPromptParts.push(metaPromptFromUpstream.trim());
        }
        // 【新增】然后引用上游Agent节点的输出
        if (agentOutputFromUpstream.trim()) {
            systemPromptParts.push(`[引用Agent输出]:\n${agentOutputFromUpstream.trim()}`);
        }
        finalSystemPrompt = systemPromptParts.join('\n\n');
        
        let finalUserPrompt = '';
        const userPromptParts: string[] = [];
        // 优先使用当前节点的用户需求（从ref读取的最新值）
        if (currentUserPrompt.trim()) {
            userPromptParts.push(currentUserPrompt.trim());
        }
        // 【修复】然后引用连接到用户需求输入点的上游文字节点内容
        if (userInputFromUpstream.trim()) {
            userPromptParts.push(userInputFromUpstream.trim());
        }
        // 【新增】然后引用上游Agent节点的输出
        if (agentOutputFromUpstream.trim()) {
            userPromptParts.push(`[引用Agent输出]:\n${agentOutputFromUpstream.trim()}`);
        }
        finalUserPrompt = userPromptParts.join('\n\n');
        
        if (!finalSystemPrompt.trim() && !finalUserPrompt.trim()) {
            alert(tUi("请至少输入元提示词或用户需求，或连接上游文字节点/Agent节点"));
            return;
        }
        
        console.log('[CustomAgentNode] Generating with merged prompts:', {
            systemPrompt: currentSystemPrompt.length,
            metaPromptFromUpstream: metaPromptFromUpstream.length,
            agentOutputFromUpstream: agentOutputFromUpstream.length,
            finalSystemPrompt: finalSystemPrompt.length,
            userPrompt: currentUserPrompt.length,
            userInputFromUpstream: userInputFromUpstream.length,
            finalUserPrompt: finalUserPrompt.length
        });
        
        // 标记为运行中：本地 state + 节点 settings（用于在缩放/重新挂载后恢复状态）
        setIsGenerating(true);
        hasStreamingOutputSetRef.current = false; // 新一轮流式输出时再设置 hasStreamingOutput，以显示续写/洗稿
        if (streamRenderRafRef.current !== null) {
            cancelAnimationFrame(streamRenderRafRef.current);
            streamRenderRafRef.current = null;
        }
        pendingStreamTextRef.current = null;
        const requestController = new AbortController();
        abortControllerRef.current = requestController;
        const generateEpoch = ++generateEpochRef.current;
        updateNode(node.id, {
            settings: {
                ...nodeSettingsRef.current,
                _agentRunning: true,
                agentOpenRouterReply: undefined,
            },
        });
        
        try {
            if (stage1WebMode || isAntigravityModel(modelStage1) || isCodexChatModel(modelStage1)) {
                let aiResponse: string;
                if (stage1WebMode || isAntigravityModel(modelStage1)) {
                    aiResponse = await generateAccountText(modelStage1, [finalSystemPrompt, finalUserPrompt].filter(Boolean).join('\n\n'),
                        requestController.signal, applyStreamingOutput, referenceMediaItems);
                } else {
                    if (connectedVideos.length > 0) {
                        throw new Error('Codex 模型暂不支持视频参考，请断开视频或改用 API 模型');
                    }
                    const files = loadedImages
                        .filter((image) => !image.hasError && !image.isLoading && image.url)
                        .map((image, index) => ({
                            name: `参考${index + 1}`,
                            type: 'image/png',
                            preview: image.url,
                            isImage: true,
                        }));
                    const reply = await runCodexConversation({
                        messages: [{
                            id: crypto.randomUUID(),
                            role: 'user',
                            content: finalUserPrompt.trim() || '请根据元提示词与参考素材完成任务。',
                            files,
                        } satisfies ChatMessage],
                        modelId: modelStage1,
                        effort: reasoningEffort,
                        webSearch: webSearchEnabledStage1,
                        instructions: finalSystemPrompt.trim() || '你是专业创作助手。直接输出可用结果，遵守用户的格式要求。',
                        placeholder: { id: crypto.randomUUID(), role: 'assistant', content: '' },
                        signal: requestController.signal,
                        onUpdate: (message) => applyStreamingOutput(message.content),
                        onFiles: () => {},
                    });
                    aiResponse = reply.content;
                }
                if (generateEpoch !== generateEpochRef.current) return;
                if (!aiResponse.trim()) throw new Error(buildEmptyModelOutputMessage());
                const newSettings = {
                    ...nodeSettingsRef.current,
                    outputContent: aiResponse,
                    modelStage1,
                    modelStage2,
                    isTruncated: false,
                    _agentRunning: false,
                };
                nodeSettingsRef.current = newSettings;
                updateNode(node.id, { settings: newSettings });
                flushStreamingOutputNow(aiResponse);
                sendOutputToDownstreamTextNodes(aiResponse);
                return;
            }
            // 获取 API 配置
            const { chatConfig, apiKey, baseUrl, soonGroupHeaders } = resolveAgentChatAuth(modelStage1, platformGroup);
            const fetchChatCompletions = (url: string, init: RequestInit) => {
                const prepared = prepareOpenRouterChatFetch(url, modelStage1, chatConfig?.modelName, init);
                return fetchNativeChatOrCompatible(prepared.url, prepared.init, chatConfig?.nativeChat, prepared.liveStream);
            };
            
            if (!apiKey) {
                alert(tUi("请先配置 API Key"));
                setIsGenerating(false);
                return;
            }
            
            // 构建消息内容
            const messageContent: any[] = [];
            
            // 【优化】参考图原图直发策略：尽量不压缩
            // 你希望 10MB 左右的图片直接发原图，因此把硬上限/最大边放宽到原图级别，
            // 让 `compressImageForAPI` 在 <= 10MB 且尺寸允许时跳过 Canvas 重编码。
            const imageCount = loadedImages.filter(img => !img.hasError).length;
            const targetSizeBytes = CHAT_API_IMAGE_COMPRESS_DEFAULTS.targetSizeBytes;
            const maxSizePerImage = CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxSizePerImage;
            const maxDimension = CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxDimension;
            
            console.log(`[CustomAgentNode] 图片压缩策略: ${imageCount}张图片, 目标大小${(targetSizeBytes / 1024).toFixed(0)}KB, 上限${(maxSizePerImage / 1024).toFixed(0)}KB, 最大边${maxDimension}px`);
            
            // 【内存优化+压缩】添加图片 - 处理Blob URL并压缩
            if (connectedImages.length > 0) {
                // 使用loadedImages（已经通过useLazyContents处理过的图片）
                for (let i = 0; i < loadedImages.length; i++) {
                    const imageData = loadedImages[i];
                    
                    // 跳过加载失败的图片
                    if (imageData.hasError) {
                        console.warn(`[CustomAgentNode] Skipping failed image ${i}`);
                        continue;
                    }
                    
                    // 如果还在加载中，等待加载完成
                    if (imageData.isLoading) {
                        console.log(`[CustomAgentNode] Waiting for image ${i} to load...`);
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                    
                    let imageUrl = imageData.originalUrl || imageData.url;

                    try {
                        imageUrl = await resolveAgentImageUrlForApi(imageUrl, {
                            useOss: agentUseAliyunOss,
                            targetSizeBytes,
                            maxSizePerImage,
                            maxDimension,
                            assetId: orderedImageItems[i]?.assetId,
                            purpose: 'chat',
                            apiKey,
                            baseUrl,
                            imageAsBase64: ossImageBase64,
                        });
                        console.log(
                            `[CustomAgentNode] Image ${i + 1} processed (${describeAgentImageDelivery(imageUrl)}): ${
                                typeof imageUrl === 'string' ? imageUrl.slice(0, 96) : imageUrl
                            }`
                        );
                    } catch (error) {
                        console.error(`[CustomAgentNode] Failed to process image ${i + 1}:`, error);
                        const errMsg = error instanceof Error ? error.message : '图片处理失败';
                        alert(tUi("图片{0}处理失败：{1}", i + 1, errMsg));
                        setIsGenerating(false);
                        return;
                    }
                    
                    messageContent.push({
                        type: 'image_url',
                        image_url: {
                            url: imageUrl,
                            detail: imageCount > 4 ? 'low' : 'high' // 图片过多时使用 low detail 节省 token
                        }
                    });
                    if (ossImageBase64) {
                        await new Promise((resolve) => setTimeout(resolve, 0));
                    }
                }
            }
            
            // 【新增】添加视频（如果支持）
            if (connectedVideos.length > 0) {
                console.log(`[CustomAgentNode] 添加 ${connectedVideos.length} 个视频到消息内容`);
                const officialMimoChat =
                    isMimoOfficialChatModel(modelStage1) ||
                    isMimoOfficialChatModel(chatConfig?.id) ||
                    isMimoOfficialUrl(baseUrl);
                for (let i = 0; i < connectedVideos.length; i++) {
                    let videoUrl = connectedVideos[i];
                    
                    try {
                        videoUrl = await resolveChatReferenceVideoUrlForApi(videoUrl, {
                            useOss: agentUseAliyunOss,
                            apiKey,
                            baseUrl,
                            assetId: orderedVideoItems[i]?.assetId,
                            forceInline: officialMimoChat && mimoOfficialVideoShouldInline(mimoVideoSendMode),
                        });
                    } catch (error) {
                        console.error(`[CustomAgentNode] Failed to resolve video ${i + 1} for API:`, error);
                        const errMsg = error instanceof Error ? error.message : '视频上传失败';
                        alert(tUi("视频{0}处理失败：{1}", i + 1, errMsg));
                        setIsGenerating(false);
                        return;
                    }
                    
                    messageContent.push(
                        officialMimoChat
                            ? toMimoOfficialMediaPart('video', videoUrl)
                            : {
                                type: 'image_url',
                                image_url: {
                                    url: videoUrl,
                                    detail: 'high'
                                }
                            },
                    );
                    
                    console.log(
                        `[CustomAgentNode] 视频 ${i + 1} 已添加: ${
                            typeof videoUrl === 'string' ? `${videoUrl.slice(0, 50)}...` : String(videoUrl)
                        }`
                    );
                }
            }
            
            // 【优化】仅对用户需求进行智能截断，元提示词保持完整
            // 元提示词来自 MD 文件，属于「配置」，不截断以保证完整性
            const truncatedUser = truncatePrompt(finalUserPrompt, 50000, 35000, 10000);
            if (truncatedUser.wasTruncated) {
                console.warn(`[CustomAgentNode] 用户需求过长已截断: ${finalUserPrompt.length} → ${truncatedUser.text.length}`);
            }
            const safeSystemPrompt = finalSystemPrompt;
            const safeUserPrompt = truncatedUser.text;
            
            // 构建用户指令
            let userInstruction = '';
            if (safeUserPrompt.trim()) {
                userInstruction = safeUserPrompt.trim();
            }
            
            if (hasInputMedia) {
                userInstruction = `[参考媒体已提供: ${connectedImages.length} 张图片${connectedVideos.length > 0 ? `, ${connectedVideos.length} 个视频` : ''}]\n\n${userInstruction}`;
            }
            
            messageContent.push({
                type: 'text',
                text: userInstruction || '请分析提供的内容并生成执行方案。'
            });
            
            const currentModelName = chatConfig?.modelName || modelStage1;
            
            // 【修复】无图片时使用纯字符串作为用户消息内容，提升兼容性
            const hasImages = messageContent.some((item: any) => item.type === 'image_url' || item.type === 'video_url');
            const userTextContent = userInstruction || '请分析提供的内容并生成执行方案。';
            
            // 【修复】GPT 5.x 系列模型不支持 system/developer 角色
            // 将系统提示词直接合并到用户消息中，确保指令被严格遵循
            const isGpt5Model = currentModelName.startsWith('gpt-5');
            const effectiveSystemPrompt = safeSystemPrompt || 'You are an intelligent creative director. Analyze the provided content and create a detailed execution plan.';
            
            let apiMessages: Array<{role: string; content: any}>;
            
            if (isGpt5Model) {
                // GPT 5.x：不使用 system 消息，将系统指令合并到 user 消息中
                const mergedUserText = `[指令要求]\n${effectiveSystemPrompt}\n\n[用户输入]\n${userTextContent}`;
                console.log('[CustomAgentNode] GPT 5.x detected, merging system prompt into user message for model:', currentModelName);
                
                if (hasImages) {
                    // 有图片时：替换最后一个 text 元素
                    const updatedContent = messageContent.map((item: any, idx: number) => 
                        idx === messageContent.length - 1 && item.type === 'text'
                            ? { type: 'text', text: mergedUserText }
                            : item
                    );
                    apiMessages = [{ role: 'user', content: updatedContent }];
                } else {
                    apiMessages = [{ role: 'user', content: mergedUserText }];
                }
            } else {
                // 其他模型：正常使用 system + user 消息结构
                const userContent = hasImages ? messageContent : userTextContent;
                apiMessages = [
                    { role: 'system', content: effectiveSystemPrompt },
                    { role: 'user', content: userContent }
                ];
            }
            
            // 【移除大小限制】AGET节点不限制大小发送
            // 使用 stream: true 避免长时间等待导致代理超时断连
            const hasVideo = connectedVideos.length > 0;
            // 移除大小限制，设置为非常大的值，实际不限制
            const PAYLOAD_WARNING_THRESHOLD = Infinity; // 不限制警告阈值
            const PAYLOAD_HARD_LIMIT = Infinity; // 不限制硬上限
            
            // 辅助函数：估算并尝试降级
            const tryBuildOptimizedPayload = async (): Promise<{
                requestBody: any;
                payloadSize: number;
                wasOptimized: boolean;
                optimizationSteps: string[];
            }> => {
                let currentMessages = apiMessages;
                let currentSystemPrompt = safeSystemPrompt;
                let currentUserPrompt = safeUserPrompt;
                let currentImageContent = messageContent.filter((item: any) => item.type === 'image_url');
                let optimizationSteps: string[] = [];
                let wasOptimized = false;
                
                // 构建初始请求体
                let requestBody = {
                    model: currentModelName,
                    messages: isGpt5Model 
                        ? [{ role: 'user', content: hasImages 
                            ? messageContent.map((item: any, idx: number) => 
                                idx === messageContent.length - 1 && item.type === 'text'
                                    ? { type: 'text', text: `[指令要求]\n${currentSystemPrompt}\n\n[用户输入]\n${currentUserPrompt}` }
                                    : item
                            )
                            : `[指令要求]\n${currentSystemPrompt}\n\n[用户输入]\n${currentUserPrompt}`
                        }]
                        : [
                            { role: 'system', content: currentSystemPrompt },
                            { role: 'user', content: hasImages ? messageContent : currentUserPrompt }
                        ],
                    max_tokens: 16000,
                    temperature: 0.7,
                    stream: true
                };
                
                let payloadSize = estimatePayloadSize(requestBody);
                let payloadMB = (payloadSize / 1024 / 1024).toFixed(2);
                console.log(`[CustomAgentNode] 初始 payload 大小: ${payloadMB}MB`);
                
                // 【移除降级优化】AGET节点不限制大小，不再进行降级优化
                
                return { requestBody, payloadSize, wasOptimized, optimizationSteps };
            };
            
            // 执行优化
            const { requestBody, payloadSize, wasOptimized, optimizationSteps } = await tryBuildOptimizedPayload();
            const payloadMB = (payloadSize / 1024 / 1024).toFixed(2);
            
            console.log(`[CustomAgentNode] 最终 payload 大小: ${payloadMB}MB (streaming模式)`);
            
            // 【移除大小限制检查】AGET节点不限制大小，直接发送
            
            const useGeminiOfficial = !chatConfig?.nativeChat && stage1IsGemini && geminiApiFormat === 'gemini-official';
            const canUseWebSearch = webSearchEnabledStage1 && supportsWebSearchForModel(modelStage1);
            const reasoningEffortForApi = resolveReasoningEffortForModel(
                modelStage1,
                reasoningEffort,
                currentModelName,
            );
            applyReasoningEffortToChatCompletionsBody(
                requestBody as Record<string, unknown>,
                reasoningEffortForApi,
                { modelId: modelStage1, baseUrl, webSearchEnabled: webSearchEnabledStage1 && supportsWebSearchForModel(modelStage1), platformGroup },
            );
            requestBody.max_tokens = resolveChatMaxTokensForModel(
                modelStage1,
                typeof requestBody.model === 'string' ? requestBody.model : currentModelName,
                reasoningEffortForApi,
                requestBody.max_tokens,
            );
            // 跟随侧栏 Chat/Responses（有图也可）；联网无媒时仍自动 Responses
            const canUseResponsesApi = !isOpenRouterModel(modelStage1) && !chatConfig?.nativeChat && shouldUseResponsesApiProtocol({
                modelId: modelStage1,
                baseUrl, modelName: currentModelName,
                useGeminiOfficial,
                webSearchEnabled: canUseWebSearch,
                hasMedia: hasImages || hasVideo,
            });

            let streamMeta: { hadReasoningDelta?: boolean; finishReason?: string } | undefined;
            const readChatStream = (streamResponse: Response, prefix = '[CustomAgentNode]') =>
                readAgentChatStream({
                    response: streamResponse,
                    format: useGeminiOfficial ? 'gemini-official' : 'openai',
                    onDelta: applyStreamingOutput,
                    onTruncated: setIsTruncated,
                    logPrefix: prefix,
                    onOpenRouterInfo: isOpenRouterModel(modelStage1) ? info => {
                        if (generateEpoch === generateEpochRef.current) reportOpenRouterInfo(info);
                    } : undefined,
                    onComplete: (meta) => {
                        streamMeta = meta;
                    },
                });
            const postChatCompletions = () =>
                fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json',
                        ...soonGroupHeaders,
                    },
                    body: JSON.stringify(requestBody),
                    signal: abortControllerRef.current?.signal,
                });

            const executeOnce = async (): Promise<string> => {
                let response: Response | undefined;
                let usedResponsesEndpoint = false;
                if (canUseResponsesApi) {
                const responsesMessages = (requestBody.messages || apiMessages) as Array<{
                    role: string;
                    content: any;
                }>;
                const postResponses = (toolType?: 'web_search_preview' | 'web_search' | null) =>
                    fetchWithTauriProxy(resolveOpenAiCompatResponsesUrl(baseUrl), {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify(
                            buildSidebarFollowedResponsesBody({
                                modelName: currentModelName,
                                modelId: modelStage1,
                                baseUrl,
                                messages: responsesMessages,
                                webSearch: toolType != null,
                                stream: true,
                                toolType: toolType || 'web_search_preview',
                                reasoningEffort: reasoningEffortForApi,
                            }),
                        ),
                        signal: abortControllerRef.current?.signal,
                    });

                console.log(
                    `[CustomAgentNode] 跟随侧栏使用 Responses API${canUseWebSearch ? '（联网）' : ''}`,
                );
                let responsesTry = await postResponses(canUseWebSearch ? 'web_search_preview' : null);
                if (!responsesTry.ok) {
                    let errText = await responsesTry.text().catch(() => '');
                    let errStatus = responsesTry.status;
                    let retriedOk = false;
                    if (
                        canUseWebSearch &&
                        shouldRetryWithLegacyWebSearchTool(errStatus, errText)
                    ) {
                        console.warn('[CustomAgentNode] 网关不识别 web_search_preview，重试 web_search...');
                        const retryResponse = await postResponses('web_search');
                        if (retryResponse.ok) {
                            response = retryResponse;
                            usedResponsesEndpoint = true;
                            retriedOk = true;
                        } else {
                            errStatus = retryResponse.status;
                            errText = await retryResponse.text().catch(() => '');
                        }
                    }
                    if (!retriedOk) {
                        if (
                            canUseWebSearch &&
                            isResponsesWebSearchUnsupportedError(errStatus, errText)
                        ) {
                            console.warn('[CustomAgentNode] 联网工具不可用，Responses 改为无工具重试…');
                            responsesTry = await postResponses(null);
                            if (responsesTry.ok) {
                                response = responsesTry;
                                usedResponsesEndpoint = true;
                            } else {
                                console.warn('[CustomAgentNode] Responses 失败，回退 chat/completions');
                                response = await postChatCompletions();
                            }
                        } else {
                            if (errText) {
                                console.error('[CustomAgentNode] API error:', errStatus, errText);
                            }
                            throw new Error(buildApiRequestFailureMessage(errStatus));
                        }
                    }
                } else {
                    response = responsesTry;
                    usedResponsesEndpoint = true;
                }
            } else if (useGeminiOfficial) {
                console.log('[CustomAgentNode] 使用 Gemini 官方格式 streamGenerateContent');
                response = await postAgentChatRequest({
                    format: 'gemini-official',
                    baseUrl,
                    apiKey,
                    modelName: currentModelName,
                    messages: apiMessages,
                    signal: abortControllerRef.current?.signal,
                    stream: true,
                    reasoningEffort: reasoningEffortForApi,
                });
            } else {
                response = await postChatCompletions();
            }

            if (!response) {
                throw new Error(buildApiRequestFailureMessage(0));
            }
            
            if (!response.ok) {
                const errorBody = await response.text().catch(() => '');
                let errorMsg = '';
                
                if (response.status === 413) {
                    errorMsg = `网关拒绝了这次请求（HTTP 413）。本地正文约 ${payloadMB}MB，图片若是公网原图链接，网关拉取原图后会超出限制。\n\n建议：\n1. 减少连接的图片数量（当前 ${imageCount} 张，建议减少至 1-2 张）\n2. 缩短元提示词或用户需求\n3. 检查网络连接是否正常`;
                } else if (response.status === 429) {
                    errorMsg = 'API 请求频率过高，请稍后重试';
                } else {
                    if (errorBody) {
                        console.error('[CustomAgentNode] API error:', response.status, errorBody);
                    }
                    errorMsg = buildApiRequestFailureMessage(response.status);
                }
                
                throw new Error(errorMsg);
            }
            
            let aiResponse = '';
            if (usedResponsesEndpoint || response.url.includes('/v1/responses')) {
                aiResponse = await consumeResponsesApiTextStream(response, applyStreamingOutput);
            } else {
                aiResponse = await readChatStream(response);

                if (aiResponse.length > 0 && aiResponse.length < 50) {
                    console.warn(`[CustomAgentNode] 流式响应较短 (${aiResponse.length} 字符)，可能被截断`);
                } else if (aiResponse.trim().startsWith('{') || aiResponse.trim().startsWith('[')) {
                    try {
                        JSON.parse(aiResponse);
                        setIsTruncated(false);
                    } catch (e) {
                        console.warn(`[CustomAgentNode] JSON 格式验证失败，可能被截断:`, e);
                        const openBraces = (aiResponse.match(/\{/g) || []).length;
                        const closeBraces = (aiResponse.match(/\}/g) || []).length;
                        const openBrackets = (aiResponse.match(/\[/g) || []).length;
                        const closeBrackets = (aiResponse.match(/\]/g) || []).length;
                        if (openBraces > closeBraces || openBrackets > closeBrackets) {
                            setIsTruncated(true);
                        }
                    }
                }
            }

                return aiResponse;
            };

            const aiResponse = await executeOnce();
            if (!aiResponse.trim()) {
                throw new Error(buildEmptyModelOutputMessage(streamMeta));
            }
            
            // 【修复】Stage 2 洗稿仅在用户点击「洗稿」按钮时执行，运行按钮只做 Stage 1，避免重复发送 token
            // modelStage2 下拉框仅用于洗稿功能，不在此处触发
            
            if (generateEpoch !== generateEpochRef.current) return;
            // 更新输出内容 - 【修复】使用nodeSettingsRef.current获取最新settings（API调用期间settings可能已更新）
            const newSettings = {
                ...nodeSettingsRef.current,
                outputContent: aiResponse,
                modelStage1,
                modelStage2,
                isTruncated: isTruncated, // 保存截断状态
                _agentRunning: false, // 与 outputContent 同帧落库，避免 finally 再单独 setNodes
            };
            nodeSettingsRef.current = newSettings; // 【关键】立即更新 ref，避免 finally 里 updateNode 用旧 ref 覆盖掉 outputContent
            updateNode(node.id, { settings: newSettings });
            
            // 流式结束后立刻 flush（取消待执行 rAF），确保 UI 与 store 一致
            flushStreamingOutputNow(aiResponse);
            
            // 自动将输出内容发送到下游的文本节点
            sendOutputToDownstreamTextNodes(aiResponse);
            
            console.log('[CustomAgentNode] Generation completed:', aiResponse);
            
        } catch (error) {
            // 用户点击取消时不提示错误
            if (error instanceof Error && error.name === 'AbortError') {
                console.log('[CustomAgentNode] Generation cancelled by user');
                flushStreamingOutputNow(); // 保留已流出的部分文案
                return;
            }
            console.error('[CustomAgentNode] Generation failed:', error);
            flushStreamingOutputNow();
            const errMsg = error instanceof Error ? error.message : '未知错误';
            // 针对常见网络错误给出更友好的提示
            let userMsg = errMsg;
            if (errMsg.includes('Failed to fetch') || errMsg.includes('ERR_CONNECTION') || errMsg.includes('NetworkError')) {
                const currentImageCount = loadedImages.filter(img => !img.hasError).length;
                userMsg = `网络连接失败（请求内容可能过大）。\n\n建议：\n1. 减少连接的图片数量（当前 ${currentImageCount} 张，建议减少至 1-2 张）\n2. 缩短元提示词或用户需求\n3. 检查网络连接是否正常`;
            } else if (errMsg.includes('请求内容过大') || errMsg.includes('Payload')) {
                userMsg = errMsg; // 保持原有的详细错误信息
            }
            alert(tUi(formatGenerationFailureAlert(userMsg)));
        } finally {
            if (abortControllerRef.current === requestController) {
                abortControllerRef.current = null;
            }
            // 运行结束（成功/失败都需要重置运行状态）
            setIsGenerating(false);
            // 成功路径已在 outputContent 落库时一并写入 _agentRunning:false，避免重复 setNodes；
            // 取消/失败路径仍在此兜底落库 _agentRunning:false。
            if ((nodeSettingsRef.current as Record<string, any>)?._agentRunning !== false) {
                updateNode(node.id, {
                    settings: {
                        ...nodeSettingsRef.current,
                        _agentRunning: false,
                    },
                });
            }
        }
    }, [
        node,
        systemPrompt,
        userPrompt,
        metaPromptFromUpstream,
        userInputFromUpstream,
        agentOutputFromUpstream,
        modelStage1,
        platformGroup,
        geminiApiFormat,
        reasoningEffort,
        stage1IsGemini,
        connectedImages,
        connectedVideos,
        hasInputMedia,
        agentUseAliyunOss,
        ossImageBase64,
        referenceMediaItems,
        generateAccountText,
        stage1WebMode,
        orderedImageItems,
        orderedVideoItems,
        resolveAgentChatAuth,
        updateNode,
        isGenerating,
        webSearchEnabledStage1,
        sendOutputToDownstreamTextNodes,
        applyStreamingOutput,
        flushStreamingOutputNow,
    ]);
    
    // 【取消生成】用户点击取消按钮时中断正在进行的请求
    const handleCancelGenerate = React.useCallback(() => {
        generateEpochRef.current += 1;
        const controller = abortControllerRef.current;
        abortControllerRef.current = null;
        controller?.abort();
        flushStreamingOutputNow();
        setIsGenerating(false);
        const nextSettings = {
            ...nodeSettingsRef.current,
            _agentRunning: false,
        };
        nodeSettingsRef.current = nextSettings;
        updateNode(node.id, { settings: nextSettings });
    }, [flushStreamingOutputNow, node.id, updateNode]);
    
    // Phase 1.5: 继续生成（续写：从当前输出末尾追加，逻辑与旧版一致）
    const handleContinueGenerate = useCallback(async () => {
        const currentOutput = (outputContentRef.current?.value ?? outputContent).trim();
        if (!currentOutput) {
            alert(tUi("请先生成内容后再续写"));
            return;
        }
        if (isCodexChatModel(modelStage1)) {
            alert(tUi("Codex 模型请重新运行。续写仍使用 API 渠道模型。"));
            return;
        }
        
        setIsGenerating(true);
        setIsTruncated(false); // 重置截断状态
        if (streamRenderRafRef.current !== null) {
            cancelAnimationFrame(streamRenderRafRef.current);
            streamRenderRafRef.current = null;
        }
        pendingStreamTextRef.current = null;
        const requestController = new AbortController();
        abortControllerRef.current = requestController;
        
        try {
            // 【重要】重新读取 Agent 的完整上下文逻辑
            // 1. 读取最新的元提示词和用户需求（包括上游节点内容）
            const currentSystemPrompt = systemPromptRef.current?.value ?? systemPrompt;
            const currentUserPrompt = userPromptRef.current?.value ?? userPrompt;
            
            // 合并上游节点的内容（与 handleGenerate 相同的逻辑）
            let finalSystemPrompt = '';
            const systemPromptParts: string[] = [];
            if (currentSystemPrompt.trim()) {
                systemPromptParts.push(currentSystemPrompt.trim());
            }
            if (metaPromptFromUpstream.trim()) {
                systemPromptParts.push(metaPromptFromUpstream.trim());
            }
            if (agentOutputFromUpstream.trim()) {
                systemPromptParts.push(`[引用Agent输出]:\n${agentOutputFromUpstream.trim()}`);
            }
            finalSystemPrompt = systemPromptParts.join('\n\n');
            
            let finalUserPrompt = '';
            const userPromptParts: string[] = [];
            if (currentUserPrompt.trim()) {
                userPromptParts.push(currentUserPrompt.trim());
            }
            if (userInputFromUpstream.trim()) {
                userPromptParts.push(userInputFromUpstream.trim());
            }
            if (agentOutputFromUpstream.trim()) {
                userPromptParts.push(`[引用Agent输出]:\n${agentOutputFromUpstream.trim()}`);
            }
            finalUserPrompt = userPromptParts.join('\n\n');

            if (stage1WebMode || isAntigravityModel(modelStage1)) {
                const prompt = [finalSystemPrompt, finalUserPrompt, '请从以下已有内容末尾续写，只输出新增部分。', currentOutput].filter(Boolean).join('\n\n');
                const suffix = await generateAccountText(modelStage1, prompt, requestController.signal,
                    text => applyStreamingOutput(currentOutput + text), referenceMediaItems);
                requestController.signal.throwIfAborted();
                const result = currentOutput + suffix;
                updateNode(node.id, { settings: { ...nodeSettingsRef.current, outputContent: result, isTruncated: false } });
                flushStreamingOutputNow(result);
                sendOutputToDownstreamTextNodes(result);
                return;
            }
            const { chatConfig, apiKey, baseUrl } = resolveAgentChatAuth(modelStage1, platformGroup);
            const fetchChatCompletions = (url: string, init: RequestInit) => {
                const prepared = prepareOpenRouterChatFetch(url, modelStage1, chatConfig?.modelName, init);
                return fetchNativeChatOrCompatible(prepared.url, prepared.init, chatConfig?.nativeChat, prepared.liveStream);
            };
            if (!apiKey) {
                alert(tUi("请先配置 API Key"));
                setIsGenerating(false);
                return;
            }

            // 2. 重新读取图片（与 handleGenerate 相同的逻辑）
            const messageContent: any[] = [];
            const imageCount = loadedImages.filter(img => !img.hasError).length;
            const targetSizeBytes = CHAT_API_IMAGE_COMPRESS_DEFAULTS.targetSizeBytes;
            const maxSizePerImage = CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxSizePerImage;
            const maxDimension = CHAT_API_IMAGE_COMPRESS_DEFAULTS.maxDimension;
            
            if (connectedImages.length > 0) {
                for (let i = 0; i < loadedImages.length; i++) {
                    const imageData = loadedImages[i];
                    
                    if (imageData.hasError) {
                        console.warn(`[CustomAgentNode] Skipping failed image ${i}`);
                        continue;
                    }
                    
                    if (imageData.isLoading) {
                        console.log(`[CustomAgentNode] Waiting for image ${i} to load...`);
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                    
                    let imageUrl = imageData.originalUrl || imageData.url;

                    try {
                        imageUrl = await resolveAgentImageUrlForApi(imageUrl, {
                            useOss: agentUseAliyunOss,
                            targetSizeBytes,
                            maxSizePerImage,
                            maxDimension,
                            assetId: orderedImageItems[i]?.assetId,
                            purpose: 'chat',
                            apiKey,
                            baseUrl,
                            imageAsBase64: ossImageBase64,
                        });
                    } catch (error) {
                        console.error(`[CustomAgentNode] [续写] Failed to process image ${i + 1}:`, error);
                        continue;
                    }
                    
                    messageContent.push({
                        type: 'image_url',
                        image_url: {
                            url: imageUrl,
                            detail: imageCount > 4 ? 'low' : 'high'
                        }
                    });
                    if (ossImageBase64) {
                        await new Promise((resolve) => setTimeout(resolve, 0));
                    }
                }
            }
            
            // 获取 API 配置（续写请求用，图片已在上方解析）
            const continueModelName = chatConfig?.modelName || modelStage1;
            const isContinueGpt5 = continueModelName.startsWith('gpt-5');
            
            // 3. 构建继续生成的提示词（包含完整的上下文）
            // 系统提示词：原始元提示词 + 续写指令
            const continueSystemContent = `${finalSystemPrompt}

---

【续写指令】
你正在继续完成一个被截断的响应。用户已经提供了完整的上下文（包括元提示词、用户需求和图片），以及当前已生成的部分内容。

请从"当前已生成内容"的末尾无缝继续，完成剩余部分。

要求：
1. **无缝衔接**：从当前内容的最后一个字符或最后一个句子自然继续，不要重复已生成的内容
2. **保持格式**：如果当前内容是 JSON，请继续完成 JSON 结构；如果是文本，请继续文本内容
3. **保持风格**：保持与当前内容相同的风格和语调
4. **完成内容**：确保完成所有未完成的部分，特别是如果当前内容是 JSON，请补全所有缺失的字段和闭合括号
5. **参考上下文**：请参考用户提供的元提示词、用户需求和图片，确保续写的内容符合原始要求

如果当前内容是 JSON 且不完整，请：
- 补全缺失的字段值
- 添加缺失的闭合括号和方括号
- 确保 JSON 格式完整且有效
- 参考元提示词中的 JSON 结构要求

如果当前内容是文本，请：
- 继续完成未完成的句子或段落
- 保持逻辑连贯性
- 确保内容完整`;

            // 用户消息：包含图片 + 用户需求 + 当前已生成内容（使用当前输出框内容，支持手动编辑后续写）
            const hasImages = messageContent.length > 0;
            const continueUserText = `${finalUserPrompt ? `[用户需求]\n${finalUserPrompt}\n\n` : ''}[当前已生成内容（请从此处继续完成）]\n\n${currentOutput}`;
            
            if (hasImages) {
                messageContent.push({
                    type: 'text',
                    text: continueUserText
                });
            }
            
            // 【修复】GPT 5.x 系列：将系统指令合并到用户消息中
            let continueMessages: Array<{role: string; content: any}>;
            if (isContinueGpt5) {
                console.log('[CustomAgentNode] [续写] GPT 5.x detected, merging system prompt into user message');
                if (hasImages) {
                    const updatedContent = messageContent.map((item: any, idx: number) => 
                        idx === messageContent.length - 1 && item.type === 'text'
                            ? { type: 'text', text: `[指令要求]\n${continueSystemContent}\n\n${continueUserText}` }
                            : item
                    );
                    continueMessages = [{ role: 'user', content: updatedContent }];
                } else {
                    continueMessages = [
                        { role: 'user', content: `[指令要求]\n${continueSystemContent}\n\n${continueUserText}` }
                    ];
                }
            } else {
                const userContent = hasImages ? messageContent : continueUserText;
                continueMessages = [
                    { role: 'system', content: continueSystemContent },
                    { role: 'user', content: userContent }
                ];
            }
            
            console.log('[CustomAgentNode] [续写] 使用完整上下文继续生成:', {
                systemPromptLength: finalSystemPrompt.length,
                userPromptLength: finalUserPrompt.length,
                imageCount: messageContent.filter((item: any) => item.type === 'image_url').length,
                currentOutputLength: currentOutput.length
            });
            
            const useGeminiOfficialContinue = !chatConfig?.nativeChat && stage1IsGemini && geminiApiFormat === 'gemini-official';
            const canUseWebSearchForContinue = webSearchEnabledStage1 && supportsWebSearchForModel(modelStage1);
            const reasoningEffortForContinue = resolveReasoningEffortForModel(
                modelStage1,
                reasoningEffort,
                continueModelName,
            );
            const continueMaxTokens = resolveChatMaxTokensForModel(
                modelStage1,
                continueModelName,
                reasoningEffortForContinue,
            );
            const canUseResponsesForContinue = !isOpenRouterModel(modelStage1) && !chatConfig?.nativeChat && shouldUseResponsesApiProtocol({
                modelId: modelStage1,
                baseUrl, modelName: continueModelName,
                useGeminiOfficial: useGeminiOfficialContinue,
                webSearchEnabled: canUseWebSearchForContinue,
                hasMedia: hasImages,
            });

            // 调用 API 继续生成
            let response: Response | undefined;
            let usedResponsesEndpointContinue = false;
            if (canUseResponsesForContinue) {
                const postResponses = (toolType?: 'web_search_preview' | 'web_search' | null) =>
                    fetchWithTauriProxy(resolveOpenAiCompatResponsesUrl(baseUrl), {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify(
                            buildSidebarFollowedResponsesBody({
                                modelName: continueModelName,
                                modelId: modelStage1,
                                baseUrl,
                                messages: continueMessages as Array<{ role: string; content: any }>,
                                webSearch: toolType != null,
                                stream: true,
                                toolType: toolType || 'web_search_preview',
                                reasoningEffort: reasoningEffortForContinue,
                            }),
                        ),
                        signal: abortControllerRef.current?.signal,
                    });

                console.log(
                    `[CustomAgentNode] [续写] 跟随侧栏使用 Responses API${canUseWebSearchForContinue ? '（联网）' : ''}`,
                );
                let responsesTry = await postResponses(
                    canUseWebSearchForContinue ? 'web_search_preview' : null,
                );
                if (!responsesTry.ok) {
                    let errText = await responsesTry.text().catch(() => '');
                    let errStatus = responsesTry.status;
                    let retriedOk = false;
                    if (
                        canUseWebSearchForContinue &&
                        shouldRetryWithLegacyWebSearchTool(errStatus, errText)
                    ) {
                        console.warn('[CustomAgentNode] [续写] 网关不识别 web_search_preview，重试 web_search...');
                        const retryResponse = await postResponses('web_search');
                        if (retryResponse.ok) {
                            response = retryResponse;
                            usedResponsesEndpointContinue = true;
                            retriedOk = true;
                        } else {
                            errStatus = retryResponse.status;
                            errText = await retryResponse.text().catch(() => '');
                        }
                    }
                    if (!retriedOk) {
                        if (
                            canUseWebSearchForContinue &&
                            isResponsesWebSearchUnsupportedError(errStatus, errText)
                        ) {
                            console.warn('[CustomAgentNode] [续写] 联网工具不可用，Responses 改为无工具重试…');
                            responsesTry = await postResponses(null);
                            if (responsesTry.ok) {
                                response = responsesTry;
                                usedResponsesEndpointContinue = true;
                            } else {
                                console.warn('[CustomAgentNode] [续写] Responses 失败，回退 chat/completions');
                                response = await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                                    method: 'POST',
                                    headers: {
                                        Authorization: `Bearer ${apiKey}`,
                                        'Content-Type': 'application/json',
                                    },
                                    body: JSON.stringify(
                                        applyReasoningEffortToChatCompletionsBody(
                                            {
                                                model: continueModelName,
                                                messages: continueMessages,
                                                max_tokens: continueMaxTokens,
                                                temperature: 0.7,
                                                stream: true,
                                            },
                                            reasoningEffortForContinue,
                                            { modelId: modelStage1, baseUrl, webSearchEnabled: canUseWebSearchForContinue },
                                        ),
                                    ),
                                    signal: abortControllerRef.current?.signal,
                                });
                            }
                        } else {
                            if (errText) {
                                console.error('[CustomAgentNode] API error:', errStatus, errText);
                            }
                            throw new Error(buildApiRequestFailureMessage(errStatus));
                        }
                    }
                } else {
                    response = responsesTry;
                    usedResponsesEndpointContinue = true;
                }
            } else if (useGeminiOfficialContinue) {
                response = await postAgentChatRequest({
                    format: 'gemini-official',
                    baseUrl,
                    apiKey,
                    modelName: continueModelName,
                    messages: continueMessages,
                    signal: abortControllerRef.current?.signal,
                    stream: true,
                    reasoningEffort: reasoningEffortForContinue,
                });
            } else {
                response = await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(
                        applyReasoningEffortToChatCompletionsBody(
                            {
                                model: continueModelName,
                                messages: continueMessages,
                                max_tokens: continueMaxTokens,
                                temperature: 0.7,
                                stream: true
                            },
                            reasoningEffortForContinue,
                            { modelId: modelStage1, baseUrl, webSearchEnabled: canUseWebSearchForContinue },
                        ),
                    ),
                    signal: abortControllerRef.current?.signal,
                });
            }

            if (!response) {
                throw new Error(buildApiRequestFailureMessage(0));
            }
            
            if (!response.ok) {
                throw new Error(buildApiRequestFailureMessage(response.status));
            }
            
            let continuedResponse = '';
            if (usedResponsesEndpointContinue || response.url.includes('/v1/responses')) {
                continuedResponse = await consumeResponsesApiTextStream(response, (text) =>
                    applyStreamingOutput(currentOutput + text),
                );
            } else {
                continuedResponse = await readAgentChatStream({
                    response,
                    format: useGeminiOfficialContinue ? 'gemini-official' : 'openai',
                    onDelta: (text) => applyStreamingOutput(currentOutput + text),
                    onTruncated: setIsTruncated,
                    logPrefix: '[CustomAgentNode] [续写]',
                    onOpenRouterInfo: isOpenRouterModel(modelStage1) ? reportOpenRouterInfo : undefined,
                });
            }
            
            if (!continuedResponse.trim()) {
                console.warn('[CustomAgentNode] [续写] 正文为空，自动重试一次');
                const retryResponse = useGeminiOfficialContinue
                    ? await postAgentChatRequest({
                          format: 'gemini-official',
                          baseUrl,
                          apiKey,
                          modelName: continueModelName,
                          messages: continueMessages,
                          signal: abortControllerRef.current?.signal,
                          stream: true,
                          reasoningEffort: reasoningEffortForContinue,
                      })
                    : await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                          method: 'POST',
                          headers: {
                              Authorization: `Bearer ${apiKey}`,
                              'Content-Type': 'application/json',
                          },
                          body: JSON.stringify(
                              applyReasoningEffortToChatCompletionsBody(
                                  {
                                      model: continueModelName,
                                      messages: continueMessages,
                                      max_tokens: continueMaxTokens,
                                      temperature: 0.7,
                                      stream: true,
                                  },
                                  reasoningEffortForContinue,
                                  { modelId: modelStage1, baseUrl, webSearchEnabled: canUseWebSearchForContinue },
                              ),
                          ),
                          signal: abortControllerRef.current?.signal,
                      });
                if (retryResponse.ok) {
                    continuedResponse = await readAgentChatStream({
                        response: retryResponse,
                        format: useGeminiOfficialContinue ? 'gemini-official' : 'openai',
                        onDelta: (text) => applyStreamingOutput(currentOutput + text),
                        onTruncated: setIsTruncated,
                        logPrefix: '[CustomAgentNode] [续写重试]',
                        onOpenRouterInfo: isOpenRouterModel(modelStage1) ? reportOpenRouterInfo : undefined,
                    });
                }
            }

            if (!continuedResponse.trim()) {
                throw new Error(buildEmptyModelOutputMessage());
            }
            
            // 将续写内容追加到现有内容（与旧版一致：追加不覆盖）
            const finalContent = currentOutput + continuedResponse;
            
            // 更新输出内容
            updateNode(node.id, {
                settings: {
                    ...nodeSettingsRef.current,
                    outputContent: finalContent,
                    modelStage1,
                    modelStage2,
                    isTruncated: isTruncated
                }
            });
            
            flushStreamingOutputNow(finalContent);
            
            // 自动将输出内容发送到下游的文本节点
            sendOutputToDownstreamTextNodes(finalContent);
            
            console.log('[CustomAgentNode] Continue generation completed');
            
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') {
                console.log('[CustomAgentNode] Continue generation cancelled by user');
                flushStreamingOutputNow();
                return;
            }
            console.error('[CustomAgentNode] Continue generation failed:', error);
            flushStreamingOutputNow();
            const errMsg = error instanceof Error ? error.message : '未知错误';
            alert(tUi(formatGenerationFailureAlert(errMsg).replace(/^生成失败：/, '继续生成失败：')));
        } finally {
            if (abortControllerRef.current === requestController) {
                abortControllerRef.current = null;
            }
            setIsGenerating(false);
        }
    }, [
        outputContent,
        modelStage1,
        platformGroup,
        geminiApiFormat,
        reasoningEffort,
        stage1IsGemini,
        systemPrompt,
        userPrompt,
        metaPromptFromUpstream,
        userInputFromUpstream,
        agentOutputFromUpstream,
        connectedImages,
        loadedImages,
        agentUseAliyunOss,
        ossImageBase64,
        referenceMediaItems,
        generateAccountText,
        stage1WebMode,
        orderedImageItems,
        resolveAgentChatAuth,
        updateNode,
        sendOutputToDownstreamTextNodes,
        isTruncated,
        applyStreamingOutput,
        flushStreamingOutputNow,
    ]);
    
    // Phase 2: 洗稿/改写输出内容
    const handleRefineOutput = useCallback(async () => {
        if (!outputContent.trim()) {
            alert(tUi("请先生成内容"));
            return;
        }
        if (isCodexChatModel(modelStage2)) {
            alert(tUi("洗稿请改用 API 渠道模型。Codex 模型请使用运行。"));
            return;
        }
        
        setIsGenerating(true);
        const requestController = new AbortController();
        abortControllerRef.current = requestController;
        
        try {
            const refineSystemContent = `你是一位专业的内容改写专家。请对用户提供的文本进行改写，要求：

1. **保持核心意思不变**：确保改写后的内容表达的核心思想、关键信息与原文完全一致
2. **改变表达方式**：使用不同的词汇、句式、结构来表达相同的内容
3. **保持专业性**：如果原文是专业内容（如分镜脚本、技术文档），改写后也要保持专业性
4. **保持格式**：如果原文有特定格式（如表格、列表、编号），改写后也要保持相同格式
5. **保持长度**：改写后的内容长度应与原文相近，不要过度精简或扩充
6. **自然流畅**：改写后的文本要读起来自然流畅，符合中文表达习惯

改写技巧：
- 同义词替换：使用意思相近的词汇
- 句式转换：主动句改被动句，或调整句子结构
- 顺序调整：在不影响逻辑的情况下调整内容顺序
- 细节丰富：适当增加描述性细节，但不改变核心意思

注意：不要添加原文没有的信息，也不要删除重要信息。`;
            const refineUserContent = `请改写以下内容，保持相同意思但换一种表达方式：\n\n${outputContent}`;

            if (stage2WebMode || isAntigravityModel(modelStage2)) {
                const result = await generateAccountText(modelStage2, refineSystemContent + '\n\n' + refineUserContent,
                    requestController.signal, applyStreamingOutput);
                requestController.signal.throwIfAborted();
                updateNode(node.id, { settings: { ...nodeSettingsRef.current, outputContent: result } });
                flushStreamingOutputNow(result);
                return;
            }
            // 获取 API 配置
            const { chatConfig, apiKey, baseUrl } = resolveAgentChatAuth(modelStage2, platformGroupStage2);
            const fetchChatCompletions = (url: string, init: RequestInit) => {
                const prepared = prepareOpenRouterChatFetch(url, modelStage2, chatConfig?.modelName, init);
                return fetchNativeChatOrCompatible(prepared.url, prepared.init, chatConfig?.nativeChat, prepared.liveStream);
            };
            
            if (!apiKey) {
                alert(tUi("请先配置 API Key"));
                setIsGenerating(false);
                return;
            }
            
            const refineModelName = chatConfig?.modelName || modelStage2;
            const isRefineGpt5 = refineModelName.startsWith('gpt-5');
            const refineReasoningEffort = resolveReasoningEffortForModel(
                modelStage2,
                reasoningEffort,
                refineModelName,
            );
            
            // 【修复】GPT 5.x 系列：将系统指令合并到用户消息中
            let refineMessages: Array<{role: string; content: string}>;
            if (isRefineGpt5) {
                console.log('[CustomAgentNode] GPT 5.x detected for refine, merging system prompt into user message');
                refineMessages = [
                    { role: 'user', content: `[指令要求]\n${refineSystemContent}\n\n[用户输入]\n${refineUserContent}` }
                ];
            } else {
                refineMessages = [
                    { role: 'system', content: refineSystemContent },
                    { role: 'user', content: refineUserContent }
                ];
            }
            
            // 调用 API 进行洗稿改写
            const useGeminiOfficialRefine =
                !chatConfig?.nativeChat && isGeminiChatModel(modelStage2, refineModelName) && geminiApiFormat === 'gemini-official';
            const response = useGeminiOfficialRefine
                ? await postAgentChatRequest({
                      format: 'gemini-official',
                      baseUrl,
                      apiKey,
                      modelName: refineModelName,
                      messages: refineMessages,
                      signal: abortControllerRef.current?.signal,
                      stream: false,
                      reasoningEffort: refineReasoningEffort,
                  })
                : await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                      method: 'POST',
                      headers: {
                          Authorization: `Bearer ${apiKey}`,
                          'Content-Type': 'application/json',
                      },
                      body: JSON.stringify(
                          applyReasoningEffortToChatCompletionsBody(
                              {
                                  model: refineModelName,
                                  messages: refineMessages,
                                  max_tokens: 16000,
                                  temperature: 0.7,
                                  stream: false,
                              },
                              refineReasoningEffort,
                              { modelId: modelStage2, baseUrl },
                          ),
                      ),
                      signal: abortControllerRef.current?.signal,
                  });
            
            if (!response.ok) {
                throw new Error(buildApiRequestFailureMessage(response.status));
            }
            
            const data = await response.json();
            const rewrittenContent = useGeminiOfficialRefine
                ? extractGeminiOfficialText(data)
                : data.choices?.[0]?.message?.content || '';
            if (isOpenRouterModel(modelStage2)) {
                const info = mergeOpenRouterReplyInfo(undefined, data);
                if (info) reportOpenRouterInfo(info);
            }
            
            if (!rewrittenContent) {
                throw new Error(buildEmptyModelOutputMessage());
            }
            
            // 更新输出内容 - 【修复】使用nodeSettingsRef.current获取最新settings
            updateNode(node.id, {
                settings: {
                    ...nodeSettingsRef.current,
                    outputContent: rewrittenContent
                }
            });
            
            console.log('[CustomAgentNode] Content rewriting completed');
            
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') {
                console.log('[CustomAgentNode] Content rewriting cancelled by user');
                return;
            }
            console.error('[CustomAgentNode] Content rewriting failed:', error);
            alert(tUi("改写失败: {0}", error instanceof Error ? error.message : '未知错误'));
        } finally {
            if (abortControllerRef.current === requestController) {
                abortControllerRef.current = null;
            }
            setIsGenerating(false);
        }
    }, [outputContent, modelStage2, stage2WebMode, generateAccountText, platformGroupStage2, geminiApiFormat, resolveAgentChatAuth, updateNode, node, applyStreamingOutput, flushStreamingOutputNow]);
    
    // Phase 3: 智能节点分发逻辑（增强版 - 使用 LLM 格式化）
    const handleSmartDispatch = useCallback(async () => {
        if (!outputContent.trim()) {
            alert(tUi("请先生成内容"));
            return;
        }
        
        if (!setNodes || !generateId || !view) {
            console.warn('[CustomAgentNode] Missing required props for node creation');
            return;
        }
        
        setIsGenerating(true);
        
        try {
            const content = outputContent;
            
            // 检测镜头数量
            const storyboardPatterns = [
                /(?:shot|镜头|场景|scene)\s*[:\d]+/gi,
                /第[一二三四五六七八九十\d]+(?:镜|个镜头|场景)/gi,
                /\d+\.\s*(?:镜头|场景|shot)/gi,
                /\*\*\d+\*\*/g, // 匹配 **01**, **02** 等格式
                /\|\s*\*\*\d+\*\*/g, // 匹配 | **01** 等格式
                /【镜头\s*\d+】/g, // 匹配 【镜头1】 等格式
                /镜头\s*\d+[:：]/g, // 匹配 镜头1: 等格式
            ];
            
            let shotCount = 0;
            storyboardPatterns.forEach(pattern => {
                const matches = content.match(pattern);
                if (matches && matches.length > shotCount) {
                    shotCount = matches.length;
                }
            });
            
            console.log('[CustomAgentNode] Detected shot count:', shotCount);
            
            // 计算新节点位置（在当前节点右侧）
            const newX = node.x + node.width + 100;
            let newY = node.y;
            
            const newNodes: CanvasNode[] = [];
            const newConnections: Connection[] = [];
            
            // 获取 API 配置
            const { chatConfig, apiKey, baseUrl } = resolveAgentChatAuth(modelStage1, platformGroup);
            const fetchChatCompletions = (url: string, init: RequestInit) => {
                const prepared = prepareOpenRouterChatFetch(url, modelStage1, chatConfig?.modelName, init);
                return fetchNativeChatOrCompatible(prepared.url, prepared.init, chatConfig?.nativeChat, prepared.liveStream);
            };
            
            if (!apiKey) {
                throw new Error('请先配置 API Key');
            }
            
            if (shotCount >= 3) {
                // Condition A: 3个或更多镜头 - 使用 LLM 格式化为分镜表
                console.log('[CustomAgentNode] Creating storyboard node with LLM formatting...');
                
                try {
                    // 调用 LLM 格式化分镜内容
                    const response = await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            model: chatConfig?.modelName || modelStage1,
                            messages: [
                                {
                                    role: 'system',
                                    content: `你是一位专业的分镜脚本格式化专家。请将用户提供的文本（可能是表格、列表或混乱文本）整理为规范的分镜表格式。

输出要求：
1. 每个镜头必须包含以下字段（用 | 分隔）：
   镜头编号 | 场景描述 | 镜头类型 | 运镜方式 | 时长

2. 格式示例：
   镜头1 | 极近特写男主角眼睛，紫色瞳孔，锐利眼神 | 特写 | 固定镜头 | 3s
   镜头2 | 中景镜头，极斗篷男人坐在未来王座上 | 中景 | 缓慢推进 | 5s

3. 镜头类型选项：特写、近景、中景、全景、远景
4. 运镜方式选项：固定镜头、推进、拉远、横移、跟随、旋转、升降、急剧变焦
5. 时长格式：Xs（如 3s, 5s, 10s）

6. 如果原文是表格格式（如 | **01** | 内容 |），请提取其中的关键信息
7. 如果原文没有明确的镜头类型或运镜，请根据场景描述智能推断
8. 每行一个镜头，不要添加额外的解释文字
9. 保持场景描述简洁清晰，突出视觉重点
10. 去除 HTML 标签（如 <br>）和 Markdown 格式（如 **）`
                                },
                                {
                                    role: 'user',
                                    content: `请将以下内容整理为规范的分镜表格式：\n\n${content}`
                                }
                            ],
                            max_tokens: 16000,
                            temperature: 0.3
                        })
                    });
                    
                    if (!response.ok) {
                        throw new Error(`LLM 格式化失败: ${response.status}`);
                    }
                    
                    const data = await response.json();
                    const formattedContent = data.choices?.[0]?.message?.content || content;
                    
                    console.log('[CustomAgentNode] Formatted storyboard content:', formattedContent);
                    
                    // 解析格式化后的内容为 shots 数组
                    const shots: any[] = [];
                    const lines = formattedContent.split('\n').filter((line: string) => line.trim());
                    
                    lines.forEach((line: string, index: number) => {
                        // 解析格式：镜头编号 | 场景描述 | 镜头类型 | 运镜方式 | 时长
                        const parts = line.split('|').map((p: string) => p.trim());
                        
                        if (parts.length >= 5) {
                            const shotId = generateId();
                            shots.push({
                                id: shotId,
                                scene_number: '1',
                                shot_number: `${index + 1}`,
                                shot_type: parts[2] || '中景', // 镜头类型
                                camera_angle: '平视',
                                camera_movement: parts[3] || '固定镜头', // 运镜方式
                                description: parts[1] || '', // 场景描述
                                dialogue: '',
                                sound_effects: '',
                                duration: parts[4] || '5s', // 时长
                                image_url: '',
                                video_url: '',
                                status: 'draft',
                                model: 'sora-2',
                                ratio: '16:9',
                                prompt: parts[1] || '' // 使用场景描述作为初始提示词
                            });
                        } else if (line.includes('镜头') || line.includes('Shot')) {
                            // 备用解析：如果不是标准格式，尝试提取基本信息
                            const shotId = generateId();
                            shots.push({
                                id: shotId,
                                scene_number: '1',
                                shot_number: `${index + 1}`,
                                shot_type: '中景',
                                camera_angle: '平视',
                                camera_movement: '固定镜头',
                                description: line,
                                dialogue: '',
                                sound_effects: '',
                                duration: '5s',
                                image_url: '',
                                video_url: '',
                                status: 'draft',
                                model: 'sora-2',
                                ratio: '16:9',
                                prompt: line
                            });
                        }
                    });
                    
                    console.log('[CustomAgentNode] Parsed shots:', shots);
                    
                    // 创建分镜表节点，使用格式化后的内容和解析的 shots
                    const storyboardNode: CanvasNode = {
                        id: generateId(),
                        type: 'storyboard-node',
                        x: newX,
                        y: newY,
                        width: 600,
                        height: 500,
                        prompt: formattedContent,
                        settings: {
                            shots: shots,
                            projectTitle: '智能分镜表'
                        },
                        shots: shots // 同时设置到顶层，兼容旧版本
                    };
                    newNodes.push(storyboardNode);
                    
                    // 创建连接
                    newConnections.push({
                        id: generateId(),
                        from: node.id,
                        to: storyboardNode.id
                    });
                    
                } catch (error) {
                    console.error('[CustomAgentNode] LLM formatting failed:', error);
                    // 如果 LLM 格式化失败，使用原始内容创建分镜表
                    const storyboardNode: CanvasNode = {
                        id: generateId(),
                        type: 'storyboard-node',
                        x: newX,
                        y: newY,
                        width: 600,
                        height: 500,
                        prompt: content,
                        settings: {
                            projectTitle: '智能分镜表'
                        },
                        shots: []
                    };
                    newNodes.push(storyboardNode);
                    
                    newConnections.push({
                        id: generateId(),
                        from: node.id,
                        to: storyboardNode.id
                    });
                }
                
            } else if (shotCount >= 1 && shotCount <= 2) {
                // Condition B: 1-2个镜头 - 使用 LLM 提取每个镜头的提示词，创建独立的视频节点
                console.log('[CustomAgentNode] Creating individual video nodes with LLM extraction...');
                
                try {
                    // 调用 LLM 提取镜头提示词
                    const response = await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            model: chatConfig?.modelName || modelStage1,
                            messages: [
                                {
                                    role: 'system',
                                    content: `你是一位专业的视频提示词提取专家。请从用户提供的文本中提取每个镜头的描述，并转换为适合 AI 视频生成的提示词。

输出要求：
1. 每个镜头一行，使用 "---" 分隔
2. 每行只包含该镜头的视觉描述，去除多余的说明文字
3. 提示词要简洁、清晰、突出视觉重点
4. 不要添加镜头编号或额外的解释

格式示例：
极近特写男主角眼睛，紫色瞳孔，锐利眼神，暗黑风格
---
中景镜头，男人坐在未来王座上，穿着黑色斗篷，赛博朋克风格`
                                },
                                {
                                    role: 'user',
                                    content: `请从以下内容中提取每个镜头的视频生成提示词：\n\n${content}`
                                }
                            ],
                            max_tokens: 16000,
                            temperature: 0.3
                        })
                    });
                    
                    if (!response.ok) {
                        throw new Error(`LLM 提取失败: ${response.status}`);
                    }
                    
                    const data = await response.json();
                    const extractedContent = data.choices?.[0]?.message?.content || content;
                    
                    console.log('[CustomAgentNode] Extracted prompts:', extractedContent);
                    
                    // 解析提取的提示词（用 --- 分隔）
                    const prompts = extractedContent
                        .split('---')
                        .map((p: string) => p.trim())
                        .filter((p: string) => p.length > 0)
                        .slice(0, 2); // 最多2个
                    
                    // 为每个提示词创建独立的视频节点
                    prompts.forEach((prompt: string, index: number) => {
                        const videoNode: CanvasNode = {
                            id: generateId(),
                            type: 'gen-video',
                            x: newX,
                            y: newY + index * 450, // 垂直排列
                            width: 320,
                            height: 420,
                            prompt: prompt,
                            settings: {
                                modelId: 'sora-2',
                                ratio: '16:9',
                                duration: '5s'
                            }
                        };
                        newNodes.push(videoNode);
                        
                        // 创建连接
                        newConnections.push({
                            id: generateId(),
                            from: node.id,
                            to: videoNode.id
                        });
                    });
                    
                } catch (error) {
                    console.error('[CustomAgentNode] LLM extraction failed:', error);
                    // 如果 LLM 提取失败，使用简单分割
                    const lines = content.split('\n').filter((line: string) => 
                        line.trim() && (line.includes('镜头') || line.includes('Shot') || line.includes('场景'))
                    ).slice(0, 2);
                    
                    lines.forEach((line: string, index: number) => {
                        const cleanedPrompt = line
                            .replace(/^(?:镜头|Shot|场景)\s*\d*\s*[:：]?\s*/i, '')
                            .trim();
                        
                        const videoNode: CanvasNode = {
                            id: generateId(),
                            type: 'gen-video',
                            x: newX,
                            y: newY + index * 450,
                            width: 320,
                            height: 420,
                            prompt: cleanedPrompt || content,
                            settings: {
                                modelId: 'sora-2',
                                ratio: '16:9',
                                duration: '5s'
                            }
                        };
                        newNodes.push(videoNode);
                        
                        newConnections.push({
                            id: generateId(),
                            from: node.id,
                            to: videoNode.id
                        });
                    });
                }
                
            } else {
                // Condition C: 没有明确的镜头描述 - 使用 LLM 智能判断内容类型
                console.log('[CustomAgentNode] No clear shot structure, using LLM to analyze content type...');
                
                try {
                    // 调用 LLM 判断内容类型
                    const response = await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            model: chatConfig?.modelName || modelStage1,
                            messages: [
                                {
                                    role: 'system',
                                    content: `你是一位专业的内容分析专家。请判断用户提供的文本内容是关于图片设计还是视频设计。

判断标准：
1. **图片内容**的特征：
   - 描述静态场景、画面、构图
   - 强调光影、色彩、质感、氛围
   - 使用"场景"、"画面"、"构图"、"静态"等词汇
   - 描述多个独立的场景设计方案
   - 强调产品摄影、视觉设计、平面设计

2. **视频内容**的特征：
   - 描述动态过程、运镜、镜头运动
   - 强调时间流程、动作、转场
   - 使用"推进"、"拉远"、"跟随"、"旋转"等运镜词汇
   - 描述连续的故事情节或动作序列
   - 强调视频拍摄、动画制作

输出要求：
- 只输出一个词："图片" 或 "视频"
- 不要添加任何解释或额外文字`
                                },
                                {
                                    role: 'user',
                                    content: `请判断以下内容是关于图片设计还是视频设计：\n\n${content.substring(0, 1000)}`
                                }
                            ],
                            max_tokens: 10,
                            temperature: 0.1
                        })
                    });
                    
                    if (!response.ok) {
                        throw new Error(`LLM 判断失败: ${response.status}`);
                    }
                    
                    const data = await response.json();
                    const contentType = (data.choices?.[0]?.message?.content || '').trim().toLowerCase();
                    
                    console.log('[CustomAgentNode] LLM detected content type:', contentType);
                    console.log('[CustomAgentNode] Full LLM response:', data.choices?.[0]?.message?.content);
                    
                    // 更宽松的判断条件
                    const isImage = contentType.includes('图片') || 
                                   contentType.includes('图像') || 
                                   contentType.includes('image') ||
                                   contentType.includes('picture') ||
                                   contentType.includes('photo') ||
                                   content.includes('场景') && content.includes('画面');
                    
                    const isVideo = contentType.includes('视频') || 
                                   contentType.includes('video') ||
                                   contentType.includes('动画');
                    
                    console.log('[CustomAgentNode] isImage:', isImage, 'isVideo:', isVideo);
                    
                    if (isImage || (!isVideo && content.includes('场景'))) {
                        // 创建图片生成节点 - 使用 LLM 智能提取场景
                        console.log('[CustomAgentNode] Creating image nodes with LLM extraction...');
                        
                        try {
                            // 调用 LLM 提取图片场景提示词
                            const response2 = await fetchChatCompletions(resolveOpenAiCompatChatCompletionsUrl(baseUrl), {
                            method: 'POST',
                            headers: {
                                'Authorization': `Bearer ${apiKey}`,
                                'Content-Type': 'application/json'
                            },
                            body: JSON.stringify({
                                model: chatConfig?.modelName || modelStage1,
                                messages: [
                                    {
                                        role: 'system',
                                        content: `你是一位专业的图片提示词提取专家。请从用户提供的文本中提取每个场景的图片生成提示词。

输出要求：
1. **识别文本中所有的场景**（可能是5个、10个、20个或更多）
2. 每个场景一行，使用 "---" 分隔
3. 每行只包含该场景的视觉描述，适合 AI 图片生成
4. 提示词要简洁、清晰、突出视觉重点
5. 包含关键元素：主体、环境、风格、光影、色彩
6. 不要添加场景编号或额外的解释
7. **重要**：如果场景描述中提到产品或主体物品，在提示词末尾标注 [参考:图一]
8. 如果场景描述中明确提到参考其他图片（如"图二"、"参考场景"），在提示词末尾标注对应的引用（如 [参考:图二]）

格式示例：
极简风格产品摄影，金属质感风扇，暗黑背景，聚光灯打光，高级感 [参考:图一]
---
未来科技场景，风扇悬浮在沙漠中，外星地表风格，微光照明 [参考:图一] [参考:图二]
---
极简沙漠场景，风扇立在沙丘上，日落光影，温暖色调 [参考:图一]
---
水下场景，风扇在清澈水中，气泡环绕，蓝色调 [参考:图一]

注意：
- 提取文本中所有的场景，不要遗漏
- 大部分场景都应该包含产品（图一），除非场景描述明确不需要产品
- 保持原文的场景顺序`
                                    },
                                    {
                                        role: 'user',
                                        content: `请从以下内容中提取所有场景的图片生成提示词（不要遗漏任何场景）：\n\n${content}`
                                    }
                                ],
                                max_tokens: 16000, // 增加 token 限制以支持更多场景
                                temperature: 0.7
                            })
                        });
                        
                        if (!response2.ok) {
                            const errorText = await response2.text();
                            console.error('[CustomAgentNode] LLM extraction API error:', response2.status, errorText);
                            throw new Error(`LLM 提取失败: ${response2.status}`);
                        }
                        
                        const data2 = await response2.json();
                        const extractedContent = data2.choices?.[0]?.message?.content || '';
                        
                        console.log('[CustomAgentNode] Extracted image prompts:', extractedContent);
                        console.log('[CustomAgentNode] Connected images count:', connectedImages.length);
                        console.log('[CustomAgentNode] Connections to this node:', connections.filter(c => c.to === node.id));
                        
                        // 解析提取的提示词（用 --- 分隔）
                        const prompts = extractedContent
                            .split('---')
                            .map((p: string) => p.trim())
                            .filter((p: string) => p.length > 0);
                        
                        console.log(`[CustomAgentNode] Parsed ${prompts.length} scenes from LLM response`);
                        
                        // 不再限制数量，提取所有场景
                        if (prompts.length === 0) {
                            throw new Error('LLM 未返回有效的场景提示词');
                        }
                        
                        // 为每个提示词创建独立的图片节点
                        prompts.forEach((prompt: string, index: number) => {
                            // 检测所有的图片引用
                            const refMatches = prompt.match(/\[参考[:：]?图([一二三四五六1-6])\]/g) || [];
                            let cleanPrompt = prompt.replace(/\[参考[:：]?图[一二三四五六1-6]\]/g, '').trim();
                            
                            console.log(`[CustomAgentNode] Scene ${index + 1}: Found ${refMatches.length} references:`, refMatches);
                            
                            const imageNode: CanvasNode = {
                                id: generateId(),
                                type: 'gen-image',
                                x: newX + (index % 3) * 340, // 每行最多3个
                                y: newY + Math.floor(index / 3) * 360,
                                width: 320,
                                height: 340,
                                prompt: cleanPrompt,
                                settings: {
                                    modelId: 'nano-banana',
                                    ratio: '1:1'
                                }
                            };
                            newNodes.push(imageNode);
                            
                            // 创建从 Custom Agent 到图片节点的连接
                            newConnections.push({
                                id: generateId(),
                                from: node.id,
                                to: imageNode.id
                            });
                            
                            // 处理所有检测到的图片引用
                            if (refMatches.length > 0 && connectedImages.length > 0) {
                                // 找到连接到当前 Custom Agent 节点的输入图片节点
                                const inputImageConnections = connections.filter(
                                    conn => conn.to === node.id
                                );
                                
                                console.log(`[CustomAgentNode] Scene ${index + 1}: Input image connections:`, inputImageConnections.length);
                                
                                refMatches.forEach((refMatch: string) => {
                                    const refNumberMatch = refMatch.match(/图([一二三四五六1-6])/);
                                    if (!refNumberMatch) return;
                                    
                                    const refNumber = refNumberMatch[1];
                                    
                                    // 转换中文数字到阿拉伯数字
                                    const chineseNumbers: { [key: string]: number } = {
                                        '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6,
                                        '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6
                                    };
                                    const imageIndex = (chineseNumbers[refNumber] || 1) - 1;
                                    
                                    console.log(`[CustomAgentNode] Scene ${index + 1}: Processing reference 图${refNumber}, imageIndex=${imageIndex}`);
                                    
                                    // 查找对应的输入图片节点
                                    if (imageIndex >= 0 && imageIndex < inputImageConnections.length) {
                                        const sourceNodeId = inputImageConnections[imageIndex].from;
                                        
                                        console.log(`[CustomAgentNode] Connecting source node ${sourceNodeId} to image node ${imageNode.id}`);
                                        
                                        // 创建从输入图片节点到新图片节点的连接
                                        newConnections.push({
                                            id: generateId(),
                                            from: sourceNodeId,
                                            to: imageNode.id,
                                            inputType: 'default'
                                        });
                                        
                                        console.log(`[CustomAgentNode] ✅ Connected reference image ${imageIndex + 1} (图${refNumber}) to scene ${index + 1}`);
                                    } else {
                                        console.warn(`[CustomAgentNode] ⚠️ Image index ${imageIndex} out of range (have ${inputImageConnections.length} connections)`);
                                    }
                                });
                            } else if (refMatches.length > 0) {
                                console.warn(`[CustomAgentNode] ⚠️ Scene ${index + 1}: References detected but no connected images`);
                            }
                        });
                        
                    } catch (error) {
                        console.error('[CustomAgentNode] LLM extraction failed:', error);
                        // 如果 LLM 提取失败，使用简单逻辑创建5个节点
                        const cleanedPrompt = content
                            .replace(/^(?:生成|创建|画|绘制|请|帮我).*?[:：]\s*/gm, '')
                            .replace(/\d+\s*[张幅个]\s*(?:图片|图像|画面)\s*[:：]?\s*/gi, '')
                            .replace(/^[#\-*]\s*/gm, '')
                            .trim();
                        
                        for (let i = 0; i < 5; i++) {
                            const imageNode: CanvasNode = {
                                id: generateId(),
                                type: 'gen-image',
                                x: newX + (i % 3) * 340,
                                y: newY + Math.floor(i / 3) * 360,
                                width: 320,
                                height: 340,
                                prompt: cleanedPrompt,
                                settings: {
                                    modelId: 'nano-banana',
                                    ratio: '1:1'
                                }
                            };
                            newNodes.push(imageNode);
                            
                            newConnections.push({
                                id: generateId(),
                                from: node.id,
                                to: imageNode.id
                            });
                        }
                    }
                    
                    } else if (isVideo) {
                        // 创建视频生成节点
                        console.log('[CustomAgentNode] Creating video node');
                    
                    // 清洗提示词
                    let cleanedPrompt = content
                        .replace(/^(?:生成|创建|制作|请|帮我).*?[:：]\s*/gm, '')
                        .replace(/视频\s*[:：]?\s*/gi, '')
                        .replace(/^[#\-*]\s*/gm, '')
                        .trim();
                    
                    const videoNode: CanvasNode = {
                        id: generateId(),
                        type: 'gen-video',
                        x: newX,
                        y: newY,
                        width: 320,
                        height: 420,
                        prompt: cleanedPrompt,
                        settings: {
                            modelId: 'sora-2',
                            ratio: '16:9',
                            duration: '5s'
                        }
                    };
                    newNodes.push(videoNode);
                    
                    // 创建连接
                    newConnections.push({
                        id: generateId(),
                        from: node.id,
                        to: videoNode.id
                    });
                    
                } else {
                    // 默认：创建文本节点
                    console.log('[CustomAgentNode] Creating text node (default)');
                    
                    const textNode: CanvasNode = {
                        id: generateId(),
                        type: 'text-node',
                        x: newX,
                        y: newY,
                        width: 300,
                        height: 200,
                        prompt: content,
                        settings: {
                            text: content
                        }
                    };
                    newNodes.push(textNode);
                    
                    // 创建连接
                    newConnections.push({
                        id: generateId(),
                        from: node.id,
                        to: textNode.id
                    });
                }
                
                } catch (error) {
                    console.error('[CustomAgentNode] LLM content type detection failed:', error);
                    
                    // 如果 LLM 判断失败，使用关键词检测作为备用方案
                    const hasSceneKeywords = /场景|画面|构图|光影|色彩|质感/i.test(content);
                    const hasVideoKeywords = /运镜|推进|拉远|跟随|旋转|镜头运动/i.test(content);
                    
                    if (hasSceneKeywords && !hasVideoKeywords) {
                        // 备用方案：创建 5 个图片节点
                        console.log('[CustomAgentNode] Fallback: Creating 5 image nodes based on keywords');
                        
                        const cleanedPrompt = content
                            .replace(/^(?:你好|我是|仔细观察).*?[:：]\s*/gm, '')
                            .replace(/^[#\-*]\s*/gm, '')
                            .substring(0, 500)
                            .trim();
                        
                        for (let i = 0; i < 5; i++) {
                            const imageNode: CanvasNode = {
                                id: generateId(),
                                type: 'gen-image',
                                x: newX + (i % 3) * 340,
                                y: newY + Math.floor(i / 3) * 360,
                                width: 320,
                                height: 340,
                                prompt: cleanedPrompt,
                                settings: {
                                    modelId: 'nano-banana',
                                    ratio: '1:1'
                                }
                            };
                            newNodes.push(imageNode);
                            
                            newConnections.push({
                                id: generateId(),
                                from: node.id,
                                to: imageNode.id
                            });
                            
                            // 尝试连接引用图片（图一、图二）
                            if (i < 2 && connectedImages.length > i) {
                                const inputImageConnections = connections.filter(
                                    conn => conn.to === node.id
                                );
                                
                                if (inputImageConnections.length > i) {
                                    const sourceNodeId = inputImageConnections[i].from;
                                    
                                    newConnections.push({
                                        id: generateId(),
                                        from: sourceNodeId,
                                        to: imageNode.id,
                                        inputType: 'default'
                                    });
                                    
                                    console.log(`[CustomAgentNode] Fallback: Connected reference image ${i + 1} to image node ${i + 1}`);
                                }
                            }
                        }
                    } else {
                        // 默认：创建文本节点
                        const textNode: CanvasNode = {
                            id: generateId(),
                            type: 'text-node',
                            x: newX,
                            y: newY,
                            width: 300,
                            height: 200,
                            prompt: content,
                            settings: {
                                text: content
                            }
                        };
                        newNodes.push(textNode);
                        
                        newConnections.push({
                            id: generateId(),
                            from: node.id,
                            to: textNode.id
                        });
                    }
                }
            }
            
            // 添加节点和连接到画布
            if (newNodes.length > 0) {
                setNodes(prev => [...prev, ...newNodes]);
                
                // 创建连接
                if (setConnections && newConnections.length > 0) {
                    setConnections(prev => [...prev, ...newConnections]);
                }
                
                console.log('[CustomAgentNode] Smart dispatch completed:', {
                    nodesCreated: newNodes.length,
                    connectionsCreated: newConnections.length,
                    types: newNodes.map(n => n.type)
                });
            }
            
        } catch (error) {
            console.error('[CustomAgentNode] Smart dispatch failed:', error);
            alert(tUi("智能分发失败: {0}", error instanceof Error ? error.message : '未知错误'));
        } finally {
            setIsGenerating(false);
        }
        
    }, [outputContent, node, setNodes, setConnections, generateId, view, connections, modelStage1, platformGroup, resolveAgentChatAuth]);

    // 【新增】监听外部执行触发
    const executeTriggerRef = React.useRef<number>(0);
    const isInitializedRef = React.useRef(false);
    
    React.useEffect(() => {
        const trigger = node.settings?._executeTrigger as number;
        
        // 【修复】首次渲染时不执行，避免导入时自动执行
        if (!isInitializedRef.current) {
            isInitializedRef.current = true;
            // 记录当前的 trigger 值，但不执行
            if (trigger) {
                executeTriggerRef.current = trigger;
            }
            return;
        }
        
        if (trigger && trigger !== executeTriggerRef.current && !isGenerating) {
            executeTriggerRef.current = trigger;
            console.log('[CustomAgentNode] 检测到外部执行触发，开始执行:', node.id);
            // 延迟执行，确保状态已更新
            setTimeout(() => {
                handleGenerate();
            }, 100);
        }
    }, [node.settings?._executeTrigger, handleGenerate, node.id, isGenerating]);

    // ==================== 折叠/展开逻辑 ====================
    const isCollapsed = !!(node.settings?.isCollapsed);
    const defaultExpandedH = 800;
    const defaultExpandedW = 620;
    /** 折叠后卡片宽度：偏「方」、避免沿用展开时的 620px 细长条 */
    const COLLAPSED_AGENT_WIDTH = 268;
    const getAgentCollapsedHeight = (hasMedia: boolean) => (hasMedia ? 116 : 92);

    const handleToggleCollapse = useCallback(() => {
        const willCollapse = !isCollapsed;
        const hasCustomSize = !!(node.settings as Record<string, unknown>)?.hasCustomSize;
        if (willCollapse) {
            const hasMedia = connectedImages.length > 0 || connectedVideos.length > 0;
            const collapsedH = getAgentCollapsedHeight(hasMedia);
            const effectiveHeight = (hasCustomSize && (node.settings as Record<string, unknown>).savedNodeHeight != null)
                ? (node.settings as Record<string, unknown>).savedNodeHeight as number
                : (node.height || defaultExpandedH);
            const effectiveWidth = (hasCustomSize && (node.settings as Record<string, unknown>).savedNodeWidth != null)
                ? (node.settings as Record<string, unknown>).savedNodeWidth as number
                : (node.width || defaultExpandedW);
            updateNode(node.id, {
                width: COLLAPSED_AGENT_WIDTH,
                height: collapsedH,
                settings: {
                    ...(node.settings || {}),
                    isCollapsed: true,
                    _expandedHeight: effectiveHeight,
                    _expandedWidth: effectiveWidth,
                    savedNodeHeight: collapsedH,
                    ...(hasCustomSize ? { savedNodeWidth: COLLAPSED_AGENT_WIDTH } : {}),
                },
            });
        } else {
            const savedHeight = (node.settings?._expandedHeight as number) || defaultExpandedH;
            const savedWidth = (node.settings?._expandedWidth as number) || defaultExpandedW;
            const finalHeight = Math.max(savedHeight, 400);
            updateNode(node.id, {
                width: savedWidth,
                height: finalHeight,
                settings: {
                    ...(node.settings || {}),
                    isCollapsed: false,
                    savedNodeHeight: hasCustomSize ? finalHeight : undefined,
                    ...(hasCustomSize ? { savedNodeWidth: savedWidth } : {}),
                },
            });
        }
    }, [isCollapsed, node.id, node.height, node.width, node.settings, updateNode, connectedImages.length, connectedVideos.length]);

    // 折叠状态下，连接图片/视频变化时动态调整高度
    useEffect(() => {
        if (!isCollapsed || isCanvasViewInteracting()) return;
        const hasMedia = connectedImages.length > 0 || connectedVideos.length > 0;
        const targetH = getAgentCollapsedHeight(hasMedia);
        if (node.height !== targetH) {
            updateNode(node.id, {
                height: targetH,
                settings: { ...node.settings, savedNodeHeight: targetH },
            });
        }
    }, [isCollapsed, connectedImages.length, connectedVideos.length]); // eslint-disable-line react-hooks/exhaustive-deps

    // 旧存档：已折叠但宽度仍为展开态（细长条）时，自动收为紧凑宽度
    useEffect(() => {
        if (!isCollapsed || isCanvasViewInteracting()) return;
        const w = (node.settings as Record<string, unknown>)?.hasCustomSize && (node.settings as Record<string, unknown>).savedNodeWidth != null
            ? (node.settings as Record<string, unknown>).savedNodeWidth as number
            : node.width;
        if (typeof w === 'number' && w > COLLAPSED_AGENT_WIDTH + 8) {
            const hasCustomSize = !!(node.settings as Record<string, unknown>)?.hasCustomSize;
            updateNode(node.id, {
                width: COLLAPSED_AGENT_WIDTH,
                settings: {
                    ...(node.settings || {}),
                    ...(hasCustomSize ? { savedNodeWidth: COLLAPSED_AGENT_WIDTH } : {}),
                    ...((node.settings?._expandedWidth as number) == null
                        ? { _expandedWidth: w }
                        : {}),
                },
            });
        }
    }, [isCollapsed, node.id, node.width, node.settings]); // eslint-disable-line react-hooks/exhaustive-deps

    const hasMetaPromptExtraParams = !stage1WebMode && !isAntigravityModel(modelStage1) && (
        stage1IsGemini ||
        shouldShowMimoOfficialVideoSendMode({
            modelId: modelStage1,
            url: stage1ChatConfig?.url,
            hasVideo: connectedVideos.length > 0,
        }) ||
        stage1SupportsReasoningEffort ||
        showStage1PlatformGroupPicker ||
        supportsWebSearchForModel(modelStage1) ||
        (!globalOssUploadEnabled && ossConfigured) ||
        globalOssUploadEnabled ||
        agentUseAliyunOss);

    const appliedSkillName = typeof node.settings?.appliedSkillName === 'string'
        ? node.settings.appliedSkillName.trim()
        : '';
    const appliedPromptName = typeof node.settings?.appliedPromptName === 'string'
        ? node.settings.appliedPromptName.trim()
        : '';
    const trimmedRoleFirstLine = (() => {
        if (appliedSkillName) {
            return appliedSkillName.length > 20 ? `${appliedSkillName.slice(0, 20)}…` : appliedSkillName;
        }
        if (appliedPromptName) {
            return appliedPromptName.length > 20 ? `${appliedPromptName.slice(0, 20)}…` : appliedPromptName;
        }
        const lines = systemPrompt.split(/\r?\n/);
        for (const raw of lines) {
            const line = raw.trim();
            if (!line) continue;
            if (/^```/.test(line) || /^---+$/.test(line) || /^<!--/.test(line)) continue;
            const cleaned = line
                .replace(/^#{1,6}\s*/, '')
                .replace(/^[-*+>\s]+/, '')
                .replace(/^(?:name|title)\s*[:：]\s*/i, '')
                .replace(/\*\*/g, '')
                .trim();
            if (!cleaned) continue;
            return cleaned.length > 20 ? `${cleaned.slice(0, 20)}…` : cleaned;
        }
        return '';
    })();
    const hasConfigEquipped = Boolean(
        systemPrompt.trim() ||
        connectedMetaPromptNodes.length > 0 ||
        webSearchEnabledStage1 ||
        agentUseAliyunOss ||
        ossImageBase64
    );
    const hasOutputReady = Boolean(outputContent.trim() || hasStreamingOutput);
    const outputCharCount = outputContent.trim().length;

    // 构建智能体实时运作阶段（根据当前真实挂载的 Skill / 角色 / 连接节点 / 参考素材 / 联网动态生成）
    const agentRunStages = (() => {
        const stages: Array<{ key: string; label: string }> = [];
        const contextParts: string[] = [];
        const totalConn = connectedUserInputNodes.length + connectedMetaPromptNodes.length;
        if (totalConn > 0) contextParts.push(`${totalConn} ${tUi("个上游节点")}`);
        if (connectedImages.length > 0) contextParts.push(`${connectedImages.length} ${tUi("张参考图")}`);
        if (connectedVideos.length > 0) contextParts.push(`${connectedVideos.length} ${tUi("个视频")}`);
        if (contextParts.length > 0) {
            stages.push({
                key: 'context',
                label: `${tUi("读取上下文")} · ${contextParts.join(' · ')}`,
            });
        }
        if (appliedSkillName) {
            stages.push({
                key: 'skill',
                label: `${tUi("载入 Skill")} · ${appliedSkillName}`,
            });
        } else if (systemPrompt.trim()) {
            const looksLikeSkill = /```|skill|#{1,3}\s|---\s*$/im.test(systemPrompt.slice(0, 260));
            stages.push({
                key: 'role',
                label: looksLikeSkill
                    ? `${tUi("载入 Skill 规则")}${trimmedRoleFirstLine ? ` · ${trimmedRoleFirstLine}` : ''}`
                    : `${tUi("载入角色设定")}${trimmedRoleFirstLine ? ` · ${trimmedRoleFirstLine}` : ''}`,
            });
        }
        if (webSearchEnabledStage1) {
            stages.push({
                key: 'web',
                label: tUi("检索联网实时信息"),
            });
        }
        const rawModelLabel = stage1ChatConfig?.provider
            ? getModelProviderDisplayLabel(stage1ChatConfig.provider)
            : (stage1ModelName || modelStage1 || 'Agent');
        const shortModel = rawModelLabel
            .trim()
            .replace(/[-_]+/g, ' ')
            .replace(/\b(gpt|o[1-9]|glm|qwen|deepseek|claude|gemini|pro|flash|mini|nano|ultra|sonnet|opus|haiku|medium|high|low|max)\b/gi, (w) => {
                const lower = w.toLowerCase();
                if (lower === 'gpt' || lower === 'glm') return lower.toUpperCase();
                return lower.charAt(0).toUpperCase() + lower.slice(1);
            })
            .trim() || 'Agent';
        stages.push({
            key: 'think',
            label: `${shortModel} ${tUi("深度思考与生成中")}`,
        });
        return stages;
    })();

    const activeRunStageIndex = (() => {
        if (!isGenerating) return -1;
        if (hasStreamingOutput) return agentRunStages.length;
        const stepIdx = Math.floor(runElapsedMs / 950);
        return Math.min(stepIdx, Math.max(0, agentRunStages.length - 1));
    })();

    const activeRunStageText = (() => {
        if (!isGenerating) return '';
        if (geminiWebStatus) return geminiWebStatus;
        if (hasStreamingOutput) {
            return `${tUi("流式生成中")} · ${outputCharCount} ${tUi("字")}`;
        }
        return agentRunStages[activeRunStageIndex]?.label || tUi("智能体运作中...");
    })();
    const runElapsedLabel = `${(runElapsedMs / 1000).toFixed(1)}s`;

    // 折叠状态：高级简约胶囊（状态呼吸点 + 角色摘要 + 缩略图 + 主模型 + 运行 + 展开）
    if (isCollapsed) {
        const hasMedia = connectedImages.length > 0 || connectedVideos.length > 0;
        return (
            <div
                data-node-edge-chrome="true"
                data-agent-card=""
                className={`relative w-full h-full flex flex-col pointer-events-auto rounded-2xl overflow-visible px-3 py-2.5 gap-1.5 justify-center transition-all ${
                    isDark
                        ? `bg-[#18181b]/95 border ${isGenerating ? 'border-white/30 shadow-[0_0_24px_-10px_rgba(255,255,255,0.28)]' : 'border-white/[0.08]'}`
                        : `bg-white/95 border ${isGenerating ? 'border-black/30 shadow-[0_0_20px_-10px_rgba(0,0,0,0.2)]' : 'border-black/[0.08]'}`
                }`}
            >
                {/* 顶行：状态光点 + 角色摘要 / 媒体计数 + 展开 */}
                <div className="flex items-center justify-between gap-1.5 shrink-0 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isGenerating
                                    ? isDark ? 'bg-zinc-100 text-zinc-100 agent-status-pulse' : 'bg-zinc-900 text-zinc-900 agent-status-pulse'
                                    : hasOutputReady
                                        ? isDark ? 'bg-zinc-300' : 'bg-zinc-700'
                                        : isDark ? 'bg-zinc-600' : 'bg-zinc-400'
                            }`}
                        />
                        {hasMedia ? (
                            <div className="flex items-center gap-1.5 min-w-0">
                                <div className="flex -space-x-1.5 items-center min-w-0 overflow-hidden">
                                    {collapsedStripRows.map((row, idx) => (
                                        <div
                                            key={buildReferenceStripSlotKey({
                                                idx,
                                                sourceNodeId: row.sourceNode?.id,
                                                assetId: row.assetId,
                                            })}
                                            className={`relative shrink-0 w-5 h-5 rounded-full border overflow-hidden ${
                                                isDark ? 'border-zinc-900 bg-zinc-800' : 'border-white bg-zinc-200'
                                            }`}
                                            style={{ zIndex: collapsedStripRows.length - idx }}
                                        >
                                            <ConnectedReferenceStripMediaThumb
                                                rawUrl={row.rawUrl}
                                                displaySrc={row.displaySrc}
                                                mediaType={row.mediaType}
                                                sourceNode={row.sourceNode}
                                                alt=""
                                                className="h-full w-full object-cover"
                                                isDark={isDark}
                                                isLoading={row.isLoading}
                                                useThumbnail
                                                preferConstantDisplay
                                                blobRecoveryAssetIds={row.assetId ? [row.assetId] : undefined}
                                            />
                                            {row.mediaType === 'video' && (
                                                <div className="pointer-events-none absolute bottom-0 right-0 z-[2] flex h-2.5 w-2.5 items-center justify-center rounded-full bg-black/80 ring-1 ring-white/50">
                                                    <Play size={4} className="ml-px text-white" fill="white" />
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                                <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                    {connectedImages.length + connectedVideos.length}
                                    {connectedVideos.length > 0 ? tUi(" 个") : tUi(" 张")}
                                </span>
                            </div>
                        ) : (
                            <span className={`text-[11px] font-medium truncate ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                {trimmedRoleFirstLine || (isGenerating ? tUi("智能体运作中...") : tUi("Agent 就绪"))}
                            </span>
                        )}
                    </div>
                    <button
                        onClick={handleToggleCollapse}
                        className={`shrink-0 p-1 rounded-md transition-colors ${
                            isDark ? 'text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200' : 'text-zinc-400 hover:bg-black/[0.06] hover:text-zinc-700'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        title={tUi("展开节点")}
                    >
                        <Maximize2 size={12} />
                    </button>
                </div>

                {/* 底行：模型选择 + 运行 / 取消 */}
                <div className="flex items-center gap-1.5 shrink-0 min-w-0">
                    <div className="flex-1 min-w-0">
                        <ChatModelDropdown
                            scopeId={node.id}
                            dropdownType="agent-model-collapsed"
                            value={modelStage1}
                            models={chatModels}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={handleModelStage1Select}
                            showChannelBar
                            menuPlacement="below"
                            menuMaxHeight={360}
                            buttonTitle="元提示词预览模型"
                            className="w-full !flex-none"
                        />
                    </div>
                    <button
                        onClick={handleGenerate}
                        disabled={isGenerating}
                        className={`agent-run-btn shrink-0 h-7 px-2.5 text-[11px] font-medium rounded-lg flex items-center gap-1 transition-colors ${
                            isGenerating
                                ? isDark ? 'bg-white/[0.06] text-zinc-400 cursor-not-allowed' : 'bg-black/[0.06] text-zinc-500 cursor-not-allowed'
                                : isDark
                                    ? 'bg-zinc-100 hover:bg-white text-zinc-950'
                                    : 'bg-zinc-900 hover:bg-zinc-800 text-white'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        title={tUi("运行")}
                    >
                        {isGenerating ? <Loader2 size={11} className="animate-spin" /> : <Play size={11} />}
                        <span>{tUi("运行")}</span>
                    </button>
                    {isGenerating && (
                        <button
                            onClick={handleCancelGenerate}
                            className={`shrink-0 h-7 px-2 text-[11px] rounded-lg flex items-center justify-center transition-colors ${
                                isDark ? 'bg-red-500/15 text-red-300 hover:bg-red-500/25' : 'bg-red-50 text-red-600 hover:bg-red-100'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi("取消生成")}
                        >
                            <X size={12} />
                        </button>
                    )}
                </div>
            </div>
        );
    }

    /** 有上游正拉线连入本节点时，挂载隐形投放命中层（不改变默认 UI） */
    const wireLinkActive = !!(connectingSource && connectingSource !== node.id);

    return (
        <div
            data-agent-card=""
            className={`relative w-full h-full flex flex-col transition-all pointer-events-auto rounded-2xl overflow-hidden ${
                isDark
                    ? `bg-[#18181b] ${isGenerating ? 'ring-1 ring-inset ring-white/25' : ''}`
                    : `bg-transparent ${isGenerating ? 'ring-1 ring-inset ring-black/25' : ''}`
            }`}
        >
            {/* 方案 B 顶部驾驶舱栏：双态分段器 + Stage 1 主模型 + 折叠 */}
            <div
                className={`relative z-[210] flex-shrink-0 px-3.5 py-2.5 flex items-center justify-between gap-2 border-b ${
                    isDark ? 'border-white/[0.06] bg-white/[0.015]' : 'border-black/[0.06] bg-black/[0.015]'
                }`}
                data-node-header-toolbar
            >
                {/* 左侧：运行台 / 设定与装备 分段切换 */}
                <div
                    className={`inline-flex items-center p-0.5 rounded-xl border shrink-0 ${
                        isDark ? 'bg-black/45 border-white/[0.06]' : 'bg-black/[0.04] border-black/[0.06]'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <button
                        type="button"
                        onClick={() => setAgentViewTab('run')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                            agentViewTab === 'run'
                                ? isDark
                                    ? 'bg-white/[0.12] text-zinc-100 shadow-sm'
                                    : 'bg-white text-zinc-900 shadow-sm'
                                : isDark
                                    ? 'text-zinc-400 hover:text-zinc-200'
                                    : 'text-zinc-500 hover:text-zinc-800'
                        }`}
                    >
                        <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isGenerating
                                    ? isDark ? 'bg-zinc-100 text-zinc-100 agent-status-pulse' : 'bg-zinc-900 text-zinc-900 agent-status-pulse'
                                    : hasOutputReady
                                        ? isDark ? 'bg-zinc-300' : 'bg-zinc-700'
                                        : isDark ? 'bg-zinc-500' : 'bg-zinc-400'
                            }`}
                        />
                        <span>{tUi("运行台")}</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setAgentViewTab('config')}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-all ${
                            agentViewTab === 'config'
                                ? isDark
                                    ? 'bg-white/[0.12] text-zinc-100 shadow-sm'
                                    : 'bg-white text-zinc-900 shadow-sm'
                                : isDark
                                    ? 'text-zinc-400 hover:text-zinc-200'
                                    : 'text-zinc-500 hover:text-zinc-800'
                        }`}
                        title={tUi("配置角色设定、词库、Skill、模型参数与洗稿模型")}
                    >
                        <SlidersHorizontal size={10} className="opacity-80" />
                        <span>{tUi("设定与装备")}</span>
                        {hasConfigEquipped && (
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isDark ? 'bg-zinc-300' : 'bg-zinc-700'}`} />
                        )}
                    </button>
                </div>

                {/* 右侧：Stage 1 主模型 + 折叠按钮 */}
                <div className="qiaodoumayi-aux-gen-toolbar flex min-h-[26px] min-w-0 flex-1 items-center justify-end gap-1 overflow-visible">
                    <div className="qiaodoumayi-aux-gen-params flex min-w-0 items-center gap-1 overflow-visible">
                        <ChatModelDropdown
                            scopeId={node.id}
                            dropdownType="agent-model-stage1"
                            value={modelStage1}
                            models={chatModels}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={handleModelStage1Select}
                            showChannelBar
                            menuPlacement="below"
                            menuAlign="end"
                            menuMaxHeight={360}
                            leadingIcon={<Bot size={12} className="shrink-0 opacity-80" />}
                            className="!flex-none shrink-0 min-w-0 max-w-[10.5rem]"
                            effort={stage1SupportsReasoningEffort ? {
                                value: normalizeReasoningEffortForModel(modelStage1, reasoningEffort, stage1ModelName),
                                options: getReasoningEffortOptionsForModel(modelStage1, stage1ModelName),
                                onSelect: handleReasoningEffortChange,
                            } : undefined}
                        />
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                handleToggleCollapse();
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`relative z-10 inline-flex shrink-0 items-center justify-center rounded-lg p-1.5 transition-colors ${
                                isDark ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100' : 'text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900'
                            }`}
                            title={tUi("折叠节点")}
                            aria-label={tUi("折叠节点")}
                        >
                            <Minimize2 size={12} />
                        </button>
                    </div>
                </div>
            </div>

            {/* 内容区域：双视图使用 hidden 切换以始终保活非受控 textarea refs */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {/* ==================== 视图 1：运行台 ==================== */}
                <div className={`${agentViewTab === 'run' ? 'flex' : 'hidden'} flex-1 min-h-0 flex-col overflow-hidden`}>
                    <div className="flex-1 min-h-0 px-3.5 pt-2.5 pb-2 flex flex-col gap-2.5 overflow-y-auto agent-scroll-track overflow-x-visible">
                        {/* 角色装配微条：端口圆点与下方「任务需求」严格左对齐 */}
                        <div
                            className="relative flex items-center justify-between gap-2 shrink-0"
                            data-agent-wire-drop-section="agent_meta_prompt"
                            onMouseUpCapture={(e) => handleAreaMouseUp(e, 'agent_meta_prompt')}
                        >
                            {wireLinkActive && (
                                <div
                                    className="agent-wire-drop-capture"
                                    aria-hidden
                                    onMouseUpCapture={(e) => handleAreaMouseUp(e, 'agent_meta_prompt')}
                                />
                            )}
                            <div className="agent-wire-drop-row-host !min-h-[26px] relative flex items-center flex-1 min-w-0 gap-1">
                                <div
                                    className={`agent-input-port-row !min-h-[26px] relative flex items-center min-w-0 flex-1 gap-1.5${
                                        wireLinkActive ? ' agent-input-port-row--linking' : ''
                                    }`}
                                    data-input-type="agent_meta_prompt"
                                    data-agent-wire-drop-row="agent_meta_prompt"
                                    onMouseUpCapture={(e) => {
                                        if (connectingSource && connectingSource !== node.id) {
                                            handleInputMouseUp(e, 'agent_meta_prompt');
                                        }
                                    }}
                                >
                                    <div
                                        className="agent-input-port-dot-hit"
                                        title={tUi("元提示词输入 - 可连接多个文字/Agent节点，按连接顺序拼接")}
                                        data-input-type="agent_meta_prompt"
                                        onMouseDown={(e) => handleInputMouseDown(e, 'agent_meta_prompt')}
                                        onMouseUpCapture={(e) => handleInputMouseUp(e, 'agent_meta_prompt')}
                                        onContextMenu={(e) => e.preventDefault()}
                                    >
                                        <div
                                            className={`agent-input-port-dot-visual transition-all ${
                                                connectedMetaPromptTextNode
                                                    ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
                                                    : systemPrompt.trim()
                                                        ? isDark
                                                            ? 'bg-zinc-100 shadow-[0_0_8px_rgba(255,255,255,0.45)]'
                                                            : 'bg-zinc-900 shadow-[0_0_6px_rgba(0,0,0,0.25)]'
                                                        : isDark ? 'bg-zinc-600 hover:bg-zinc-400' : 'bg-zinc-400 hover:bg-zinc-600'
                                            }`}
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setAgentViewTab('config')}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className={`flex items-center justify-between gap-2 min-w-0 flex-1 text-left text-[11px] rounded-lg px-2 py-1 -ml-1.5 border transition-colors ${
                                            wireLinkActive ? 'pointer-events-none select-none' : ''
                                        } ${
                                            isDark
                                                ? 'bg-white/[0.025] border-white/[0.06] hover:border-white/[0.14] hover:bg-white/[0.04]'
                                                : 'bg-black/[0.025] border-black/[0.06] hover:border-black/[0.14] hover:bg-black/[0.04]'
                                        }`}
                                        title={tUi("点击前往「设定与装备」编辑角色设定、词库与 Skill")}
                                    >
                                        <span className="flex items-center gap-1.5 min-w-0">
                                            <span className={`shrink-0 font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                                {appliedSkillName ? 'Skill' : tUi("角色")}
                                            </span>
                                            <span className={`truncate ${
                                                trimmedRoleFirstLine
                                                    ? isDark ? 'text-zinc-200' : 'text-zinc-800'
                                                    : isDark ? 'text-zinc-500' : 'text-zinc-400'
                                            }`}>
                                                {trimmedRoleFirstLine || tUi("点击设定角色 / 词库 / Skill")}
                                            </span>
                                        </span>
                                        <span className="flex items-center gap-1 shrink-0 text-[10px]">
                                            {connectedMetaPromptNodes.length > 0 && (
                                                <span className={`px-1.5 py-0.5 rounded-md ${
                                                    isDark ? 'bg-white/[0.08] text-zinc-200' : 'bg-black/[0.07] text-zinc-700'
                                                }`}>
                                                    {connectedMetaPromptNodes.length}{tUi(" 连接")}
                                                </span>
                                            )}
                                            {webSearchEnabledStage1 && (
                                                <span className={`px-1.5 py-0.5 rounded-md ${
                                                    isDark ? 'bg-white/[0.08] text-zinc-200' : 'bg-black/[0.07] text-zinc-700'
                                                }`}>
                                                    {tUi("联网")}
                                                </span>
                                            )}
                                        </span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Media Section: 引用媒体 */}
                        {hasInputMedia && (
                            <div
                                className={`relative flex flex-col gap-1.5 px-2.5 py-2 rounded-xl border ${
                                    isDark ? 'bg-white/[0.02] border-white/[0.05]' : 'bg-black/[0.02] border-black/[0.05]'
                                }`}
                                onMouseUp={(e) => {
                                    if (connectingSource && connectingSource !== node.id) {
                                        handleAreaMouseUp(e, 'default');
                                    }
                                }}
                            >
                                <div className="flex items-center justify-between gap-1.5 leading-none" title={tUi("引用媒体：连接的图片/视频会随请求一起发送")}>
                                    <div className="flex items-center gap-1.5">
                                        <span className={`text-[11px] font-medium tracking-wide ${
                                            isDark ? 'text-zinc-400' : 'text-zinc-500'
                                        }`}>
                                            {tUi("参考素材")}
                                        </span>
                                        <span className={`text-[10px] tabular-nums ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                            · {connectedImages.length}{tUi(" 图")}{connectedVideos.length > 0 && tUi(" · {0} 视频", connectedVideos.length)}
                                        </span>
                                    </div>
                                    {isAntigravityModel(modelStage1) && <NodeParamDropdown
                                        scopeId={node.id}
                                        dropdownType="agent-antigravity-reference-mode"
                                        value={antigravityReferenceMode}
                                        options={[{ value: 'original', label: '发送附件' }, { value: 'visual', label: '发送画面' }, { value: 'link-only', label: '仅发送链接' }]}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        onSelect={value => updateNode(node.id, { settings: { ...nodeSettingsRef.current, antigravityReferenceMode: value } })}
                                        ariaLabel={tUi("参考素材发送方式")}
                                        buttonTitle={tUi("发送附件可读取完整视频，有公网链接时一并附上。发送画面最多抽取 8 帧。仅发送链接只传网址。")}
                                        buttonVariant="bare"
                                        menuPlacement="below"
                                    />}
                                </div>
                                <div
                                    className="flex min-w-0 flex-wrap gap-1.5 items-center overflow-visible pt-0.5"
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        e.dataTransfer.dropEffect = 'move';
                                    }}
                                >
                                    {referenceMediaItems.map((item, idx) => {
                                        const isVideo = item.type === 'video';
                                        const mediaUrl = item.url;

                                        if (isVideo) {
                                            const loadedVideo = loadedVideoByUrl.get(mediaUrl);
                                            const sourceNodeId = imageSourceMap.get(mediaUrl);
                                            const sourceNode = sourceNodeId ? nodeIdMap.get(sourceNodeId) : undefined;
                                            const displaySrc = resolveReferenceStripSyncDisplayUrl(mediaUrl, sourceNode);

                                            return (
                                                <div
                                                    key={buildReferenceStripSlotKey({
                                                        idx,
                                                        sourceNodeId: sourceNode?.id,
                                                        assetId: item.assetId,
                                                    })}
                                                    data-image-reorder-thumb
                                                    className={`relative shrink-0 cursor-grab active:cursor-grabbing touch-none select-none ${draggedItemIndex === idx ? 'opacity-60 scale-95' : ''}`}
                                                    title={tUi("长按拖拽可调换顺序")}
                                                    draggable
                                                    onMouseEnter={() => setHoveredItemIndex(idx)}
                                                    onMouseLeave={() => setHoveredItemIndex(null)}
                                                    onDragStart={(e) => {
                                                        if ((e.target as HTMLElement).closest('button')) {
                                                            e.preventDefault();
                                                            return;
                                                        }
                                                        e.dataTransfer.setData('text/plain', String(idx));
                                                        e.dataTransfer.effectAllowed = 'move';
                                                        e.stopPropagation();
                                                        setDraggedItemIndex(idx);
                                                    }}
                                                    onDragEnd={() => setDraggedItemIndex(null)}
                                                    onDragEnter={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        e.dataTransfer.dropEffect = 'move';
                                                    }}
                                                    onDragOver={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        e.dataTransfer.dropEffect = 'move';
                                                    }}
                                                    onDrop={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        const from = Number(e.dataTransfer.getData('text/plain'));
                                                        if (!Number.isNaN(from) && from !== idx) {
                                                            handleReorderItems(from, idx);
                                                        }
                                                    }}
                                                >
                                                    <span
                                                        className="absolute -top-1 -left-1 w-3.5 h-3.5 text-[8px] font-semibold rounded-full bg-zinc-700 text-white select-none flex items-center justify-center border border-white/70 shadow-sm leading-none pointer-events-none z-[10]"
                                                        style={{ pointerEvents: 'none' }}
                                                    >
                                                        {idx + 1}
                                                    </span>

                                                    <button
                                                        onClick={(e) => handleRemoveVideo(mediaUrl, e)}
                                                        className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center transition-opacity ${
                                                            hoveredItemIndex === idx ? 'opacity-100' : 'opacity-0'
                                                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                                                        style={{ zIndex: 31 }}
                                                        title={tUi("取消引用")}
                                                    >
                                                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                                        </svg>
                                                    </button>

                                                    <div
                                                        className={`relative w-9 h-9 rounded-lg border overflow-hidden ${
                                                            isDark ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-300 bg-zinc-200'
                                                        }`}
                                                    >
                                                        <ConnectedReferenceStripMediaThumb
                                                            rawUrl={mediaUrl}
                                                            displaySrc={displaySrc}
                                                            mediaType="video"
                                                            sourceNode={sourceNode}
                                                            alt={tUi("媒体 {0}", idx + 1)}
                                                            className="w-full h-full object-cover"
                                                            isDark={isDark}
                                                            isLoading={loadedVideo?.isLoading}
                                                            useThumbnail
                                                            preferConstantDisplay
                                                            blobRecoveryAssetIds={
                                                                item.assetId ? [item.assetId] : undefined
                                                            }
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        }

                                        const loadedImage = loadedImageByUrl.get(mediaUrl);
                                        const sourceNodeId = imageSourceMap.get(mediaUrl);
                                        const sourceNode = sourceNodeId ? nodeIdMap.get(sourceNodeId) : undefined;
                                        const resolvedImageUrl = getVideoDisplayUrl(loadedImage?.url || mediaUrl) || loadedImage?.url || mediaUrl;
                                        const displayUrl =
                                            coerceReferenceStripLightImageUrl(
                                                resolveReferenceStripSyncDisplayUrl(mediaUrl, sourceNode),
                                            ) ||
                                            getAgentReferenceDisplayUrl(resolvedImageUrl, mediaUrl) ||
                                            '';

                                        return (
                                            <div
                                                key={buildReferenceStripSlotKey({
                                                    idx,
                                                    sourceNodeId,
                                                    assetId: item.assetId,
                                                })}
                                                data-image-reorder-thumb
                                                className={`relative shrink-0 cursor-grab active:cursor-grabbing touch-none select-none ${draggedItemIndex === idx ? 'opacity-60 scale-95' : ''}`}
                                                title={tUi("长按拖拽可调换顺序")}
                                                draggable
                                                onMouseEnter={() => setHoveredItemIndex(idx)}
                                                onMouseLeave={() => setHoveredItemIndex(null)}
                                                onDragStart={(e) => {
                                                    if ((e.target as HTMLElement).closest('button')) {
                                                        e.preventDefault();
                                                        return;
                                                    }
                                                    e.dataTransfer.setData('text/plain', String(idx));
                                                    e.dataTransfer.effectAllowed = 'move';
                                                    e.stopPropagation();
                                                    setDraggedItemIndex(idx);
                                                }}
                                                onDragEnd={() => setDraggedItemIndex(null)}
                                                onDragEnter={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    e.dataTransfer.dropEffect = 'move';
                                                }}
                                                onDragOver={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    e.dataTransfer.dropEffect = 'move';
                                                }}
                                                onDrop={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    const from = Number(e.dataTransfer.getData('text/plain'));
                                                    if (!Number.isNaN(from) && from !== idx) {
                                                        handleReorderItems(from, idx);
                                                    }
                                                }}
                                            >
                                                <span
                                                    className="absolute -top-1 -left-1 w-3.5 h-3.5 text-[8px] font-semibold rounded-full bg-zinc-700 text-white select-none flex items-center justify-center border border-white/70 shadow-sm leading-none pointer-events-none z-[10]"
                                                    style={{ pointerEvents: 'none' }}
                                                >
                                                    {idx + 1}
                                                </span>

                                                <button
                                                    onClick={(e) => handleRemoveImage(mediaUrl, e)}
                                                    className={`absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center transition-opacity ${
                                                        hoveredItemIndex === idx ? 'opacity-100' : 'opacity-0'
                                                    } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                                                    style={{ zIndex: 31 }}
                                                    title={tUi("取消引用")}
                                                >
                                                    <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg">
                                                        <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                                    </svg>
                                                </button>

                                                <div
                                                    className={`relative w-9 h-9 rounded-lg border overflow-hidden ${
                                                        isDark ? 'border-zinc-700 bg-zinc-800' : 'border-zinc-300 bg-zinc-200'
                                                    }`}
                                                >
                                                    <ConnectedReferenceStripMediaThumb
                                                        rawUrl={mediaUrl}
                                                        displaySrc={displayUrl}
                                                        mediaType="image"
                                                        sourceNode={sourceNode}
                                                        alt={tUi("媒体 {0}", idx + 1)}
                                                        className="w-full h-full object-cover"
                                                        isDark={isDark}
                                                        isLoading={Boolean(loadedImage?.isLoading) && !displayUrl}
                                                        useThumbnail
                                                        preferConstantDisplay
                                                        blobRecoveryAssetIds={item.assetId ? [item.assetId] : undefined}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* 任务需求区 */}
                        <div
                            className="flex flex-col gap-1.5 relative shrink-0"
                            data-agent-wire-drop-section="agent_user_input"
                            onMouseUpCapture={(e) => handleAreaMouseUp(e, 'agent_user_input')}
                        >
                            {wireLinkActive && (
                                <div
                                    className="agent-wire-drop-capture"
                                    aria-hidden
                                    onMouseUpCapture={(e) => handleAreaMouseUp(e, 'agent_user_input')}
                                />
                            )}
                            <div className="agent-wire-drop-row-host !min-h-[24px] relative flex items-center gap-1">
                                <div
                                    className={`agent-input-port-row !min-h-[24px] relative flex items-center flex-1 min-w-0 gap-1.5${
                                        wireLinkActive ? ' agent-input-port-row--linking' : ''
                                    }`}
                                    data-input-type="agent_user_input"
                                    data-agent-wire-drop-row="agent_user_input"
                                    onMouseUpCapture={(e) => {
                                        if (connectingSource && connectingSource !== node.id) {
                                            handleInputMouseUp(e, 'agent_user_input');
                                        }
                                    }}
                                >
                                    <div
                                        className="agent-input-port-dot-hit"
                                        title={tUi("用户需求输入 - 可连接多个文字/Agent节点，按连接顺序拼接")}
                                        data-input-type="agent_user_input"
                                        onMouseDown={(e) => handleInputMouseDown(e, 'agent_user_input')}
                                        onMouseUpCapture={(e) => handleInputMouseUp(e, 'agent_user_input')}
                                        onContextMenu={(e) => e.preventDefault()}
                                    >
                                        <div
                                            className={`agent-input-port-dot-visual transition-all ${
                                                connectedUserInputTextNode
                                                    ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
                                                    : userPrompt.trim()
                                                        ? isDark
                                                            ? 'bg-zinc-100 shadow-[0_0_8px_rgba(255,255,255,0.45)]'
                                                            : 'bg-zinc-900 shadow-[0_0_6px_rgba(0,0,0,0.25)]'
                                                        : isDark ? 'bg-zinc-600 hover:bg-zinc-400' : 'bg-zinc-400 hover:bg-zinc-600'
                                            }`}
                                        />
                                    </div>
                                    <label
                                        className={`text-[11px] font-medium tracking-wide${
                                            wireLinkActive ? ' pointer-events-none select-none' : ''
                                        } ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}
                                    >
                                        <span title={tUi("用户需求：这次要 AI 完成的具体任务")}>{tUi("任务需求")}</span>
                                        {connectedUserInputNodes.length > 0 && (
                                            <span
                                                className={`ml-1.5 text-[10px] font-normal ${isDark ? 'text-emerald-400/80' : 'text-emerald-600'}`}
                                                title={tUi("已连接{0}个节点{1}，按顺序拼接", connectedUserInputNodes.length, connectedUserInputAgentNode ? '，含Agent' : '')}
                                            >
                                                · {connectedUserInputNodes.length}{tUi(" 个连接")}
                                            </span>
                                        )}
                                    </label>
                                </div>
                            </div>
                            <textarea
                                ref={userPromptRef}
                                data-node-id={node.id}
                                data-scrollable="true"
                                data-agent-body-textarea="true"
                                defaultValue={userPrompt}
                                onChange={(e) => {
                                    isInternalUpdateRef.current.userPrompt = true;

                                    if (updateTimeoutRefs.current.userPrompt) {
                                        clearTimeout(updateTimeoutRefs.current.userPrompt);
                                    }
                                    updateTimeoutRefs.current.userPrompt = setTimeout(() => {
                                        updateNode(node.id, {
                                            settings: { ...nodeSettingsRef.current, userPrompt: e.target.value }
                                        });
                                    }, 100);
                                }}
                                placeholder={connectedUserInputNodes.length > 0
                                    ? tUi("可继续输入，与上方连接内容按顺序拼接")
                                    : tUi("这次要做什么？例如：为这款手机写 6 页详情页方案（也可连接文字/Agent 节点）")}
                                className={`resize-y outline-none text-[12px] px-3 py-2 min-h-[60px] rounded-xl border overflow-y-auto agent-scroll-track leading-relaxed w-full transition-colors ${
                                    isDark
                                        ? 'bg-white/[0.03] border-white/[0.06] focus:border-white/[0.16] text-zinc-200 placeholder-zinc-600'
                                        : 'bg-black/[0.025] border-black/[0.06] focus:border-black/[0.18] text-zinc-800 placeholder-zinc-400'
                                }`}
                                style={{ maxHeight: 'none', ...(wireLinkActive ? { pointerEvents: 'none' as const } : {}) }}
                                onMouseDown={(e) => e.stopPropagation()}
                            />
                        </div>

                        {/* 智能体输出终端（Inset Bay） */}
                        <div className={`flex flex-col flex-1 min-h-[150px] rounded-xl border overflow-hidden ${
                            isDark
                                ? 'bg-black/35 border-white/[0.06]'
                                : 'bg-black/[0.025] border-black/[0.07]'
                        }`}>
                            {/* 终端状态头栏 + 实时运作阶段播报 / 续写洗稿微胶囊 */}
                            <div className={`relative flex items-center justify-between gap-2 px-3 py-2 border-b flex-shrink-0 ${
                                isDark ? 'border-white/[0.05]' : 'border-black/[0.05]'
                            }`}>
                                {isGenerating && (
                                    <div className={`agent-bay-shimmer h-[1.5px] ${isDark ? 'bg-white/15' : 'bg-black/15'}`} />
                                )}
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                        isGenerating
                                            ? isDark ? 'bg-zinc-100 text-zinc-100 agent-status-pulse' : 'bg-zinc-900 text-zinc-900 agent-status-pulse'
                                            : hasOutputReady
                                                ? isDark ? 'bg-zinc-300' : 'bg-zinc-700'
                                                : isDark ? 'bg-zinc-600' : 'bg-zinc-400'
                                    }`} />
                                    <span className={`text-[11px] font-medium truncate ${
                                        isGenerating
                                            ? isDark ? 'text-zinc-100' : 'text-zinc-900'
                                            : isDark ? 'text-zinc-400' : 'text-zinc-500'
                                    }`}>
                                        {isGenerating
                                            ? activeRunStageText
                                            : hasOutputReady
                                                ? `${tUi("生成结果")} · ${outputCharCount} ${tUi("字")}`
                                                : tUi("输出终端 · 空闲")}
                                    </span>
                                </div>

                                {isGenerating ? (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <span className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                                            isDark ? 'bg-white/[0.06] text-zinc-300' : 'bg-black/[0.05] text-zinc-600'
                                        }`}>
                                            {runElapsedLabel}
                                        </span>
                                    </div>
                                ) : hasOutputReady ? (
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button
                                            type="button"
                                            onClick={handleContinueGenerate}
                                            disabled={isGenerating}
                                            className={`inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[11px] transition-colors whitespace-nowrap ${
                                                isGenerating
                                                    ? 'opacity-40 cursor-not-allowed'
                                                    : isDark
                                                        ? 'bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200'
                                                        : 'bg-black/[0.05] hover:bg-black/[0.1] text-zinc-700'
                                            }`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            title={tUi("继续生成内容，从当前内容末尾续写")}
                                        >
                                            <Play size={9} />
                                            <span>{tUi("续写")}</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleRefineOutput}
                                            disabled={isGenerating}
                                            className={`inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[11px] transition-colors whitespace-nowrap ${
                                                isGenerating
                                                    ? 'opacity-40 cursor-not-allowed'
                                                    : isDark
                                                        ? 'bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100'
                                                        : 'bg-black/[0.08] hover:bg-black/[0.14] text-zinc-900'
                                            }`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            title={tUi("使用 Stage 2 洗稿模型（{0}）改写内容；可在「设定与装备」切换洗稿模型", stage2ModelName || modelStage2)}
                                        >
                                            <Sparkles size={9} />
                                            <span>{tUi("洗稿")}</span>
                                        </button>
                                    </div>
                                ) : null}
                            </div>

                            <OpenRouterReplyDetails info={node.settings?.agentOpenRouterReply as OpenRouterReplyInfo | undefined} />

                            {/* 智能体首字到达前的运作步骤脉络（高级简约单色风） */}
                            {isGenerating && !hasOutputReady && (
                                <div className="flex-1 min-h-0 px-3.5 py-3 flex flex-col justify-center gap-2 overflow-y-auto rh-scroll-minimal">
                                    {agentRunStages.map((stage, idx) => {
                                        const isDone = idx < activeRunStageIndex;
                                        const isCurrent = idx === activeRunStageIndex;
                                        return (
                                            <div
                                                key={stage.key}
                                                className={`flex items-center gap-2.5 text-[11px] transition-opacity duration-300 ${
                                                    isCurrent
                                                        ? isDark ? 'text-zinc-100 opacity-100' : 'text-zinc-900 opacity-100'
                                                        : isDone
                                                            ? isDark ? 'text-zinc-400 opacity-85' : 'text-zinc-500 opacity-85'
                                                            : isDark ? 'text-zinc-600 opacity-45' : 'text-zinc-400 opacity-45'
                                                }`}
                                            >
                                                <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                                                    {isDone ? (
                                                        <span className={`text-[10px] font-semibold ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>✓</span>
                                                    ) : isCurrent ? (
                                                        <span className={`w-1.5 h-1.5 rounded-full ${isDark ? 'bg-zinc-100 text-zinc-100 agent-status-pulse' : 'bg-zinc-900 text-zinc-900 agent-status-pulse'}`} />
                                                    ) : (
                                                        <span className={`w-1 h-1 rounded-full ${isDark ? 'bg-zinc-700' : 'bg-zinc-300'}`} />
                                                    )}
                                                </span>
                                                <span className={`truncate ${isCurrent ? 'font-medium' : ''}`}>{stage.label}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            <textarea
                                ref={outputContentRef}
                                data-node-id={node.id}
                                data-scrollable="true"
                                data-agent-body-textarea="true"
                                defaultValue={outputContentFromSettings}
                                onChange={(e) => {
                                    const v = e.target.value;
                                    setLocalOutputContent(v);
                                    if (!v.trim()) setHasStreamingOutput(false);
                                    if (updateTimeoutRefs.current.outputContent) {
                                        clearTimeout(updateTimeoutRefs.current.outputContent);
                                    }
                                    updateTimeoutRefs.current.outputContent = setTimeout(() => {
                                        updateNode(node.id, {
                                            settings: { ...nodeSettingsRef.current, outputContent: v }
                                        });
                                    }, 100);
                                }}
                                placeholder={tUi("点击下方「运行智能体」启动运作\n\n新结果覆盖 · 产出后可一键续写或换模型洗稿")}
                                className={`resize-none outline-none text-[12px] px-3 py-2.5 flex-1 min-h-0 overflow-y-auto agent-scroll-track leading-relaxed w-full transition-colors ${
                                    isGenerating && !hasOutputReady ? 'hidden' : ''
                                } ${
                                    isDark
                                        ? 'bg-transparent text-zinc-200 placeholder-zinc-600'
                                        : 'bg-transparent text-zinc-800 placeholder-zinc-400'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            />
                        </div>
                    </div>

                    {/* 运行台底部主控区 */}
                    <div className="flex-shrink-0 px-3.5 pb-3 pt-1">
                        <div className="flex gap-2">
                            <button
                                onClick={handleGenerate}
                                disabled={isGenerating}
                                className={`agent-run-btn flex-1 min-w-0 h-9 px-3 text-xs font-medium rounded-xl transition-all flex items-center justify-center gap-1.5 ${
                                    isGenerating
                                        ? isDark
                                            ? 'bg-white/[0.07] text-zinc-200 cursor-not-allowed border border-white/[0.14]'
                                            : 'bg-black/[0.06] text-zinc-700 cursor-not-allowed border border-black/[0.14]'
                                        : isDark
                                            ? 'bg-zinc-100 text-zinc-950 hover:bg-white shadow-sm'
                                            : 'bg-zinc-900 text-white hover:bg-zinc-800 shadow-sm'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                title={tUi("使用 Stage 1 模型生成，新结果覆盖输出")}
                            >
                                {isGenerating ? (
                                    <>
                                        <Loader2 size={13} className="animate-spin" />
                                        <span className="truncate">{geminiWebStatus || tUi("智能体运作中...")}</span>
                                    </>
                                ) : (
                                    <>
                                        <Play size={13} />
                                        <span>{tUi("运行智能体")}</span>
                                    </>
                                )}
                            </button>
                            {isGenerating && (
                                <button
                                    onClick={handleCancelGenerate}
                                    className={`flex-shrink-0 h-9 px-3 text-xs font-medium rounded-xl transition-colors flex items-center justify-center gap-1.5 border ${
                                        isDark
                                            ? 'bg-red-500/15 border-red-500/25 text-red-300 hover:bg-red-500/25'
                                            : 'bg-red-50 border-red-200 text-red-600 hover:bg-red-100'
                                    }`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    title={tUi("取消生成")}
                                >
                                    <Square size={11} />
                                    <span>{tUi("停止")}</span>
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* ==================== 视图 2：设定与装备 ==================== */}
                <div className={`${agentViewTab === 'config' ? 'flex' : 'hidden'} flex-1 min-h-0 flex-col overflow-hidden`}>
                    <div className="flex-1 min-h-0 px-3.5 pt-3 pb-2 flex flex-col gap-3 overflow-y-auto agent-scroll-track overflow-x-visible">
                        {/* 区块 1：角色设定（元提示词） + 词库 / Skill 快捷触发 */}
                        <div
                            className="flex flex-col gap-2 relative"
                            data-agent-wire-drop-section="agent_meta_prompt"
                            onMouseUpCapture={(e) => handleAreaMouseUp(e, 'agent_meta_prompt')}
                        >
                            {wireLinkActive && (
                                <div
                                    className="agent-wire-drop-capture"
                                    aria-hidden
                                    onMouseUpCapture={(e) => handleAreaMouseUp(e, 'agent_meta_prompt')}
                                />
                            )}
                            <div className="flex items-center justify-between gap-2 min-w-0">
                                <div className="agent-wire-drop-row-host !min-h-[26px] relative flex items-center shrink-0 min-w-0 gap-1">
                                    <div
                                        className={`agent-input-port-row !min-h-[26px] relative flex items-center min-w-0 gap-1.5${
                                            wireLinkActive ? ' agent-input-port-row--linking' : ''
                                        }`}
                                        data-input-type="agent_meta_prompt"
                                        data-agent-wire-drop-row="agent_meta_prompt"
                                        onMouseUpCapture={(e) => {
                                            if (connectingSource && connectingSource !== node.id) {
                                                handleInputMouseUp(e, 'agent_meta_prompt');
                                            }
                                        }}
                                    >
                                        <div
                                            className="agent-input-port-dot-hit"
                                            title={tUi("元提示词输入 - 可连接多个文字/Agent节点，按连接顺序拼接")}
                                            data-input-type="agent_meta_prompt"
                                            onMouseDown={(e) => handleInputMouseDown(e, 'agent_meta_prompt')}
                                            onMouseUpCapture={(e) => handleInputMouseUp(e, 'agent_meta_prompt')}
                                            onContextMenu={(e) => e.preventDefault()}
                                        >
                                            <div
                                                className={`agent-input-port-dot-visual transition-all ${
                                                    connectedMetaPromptTextNode
                                                        ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
                                                        : systemPrompt.trim()
                                                            ? isDark
                                                                ? 'bg-zinc-100 shadow-[0_0_8px_rgba(255,255,255,0.45)]'
                                                                : 'bg-zinc-900 shadow-[0_0_6px_rgba(0,0,0,0.25)]'
                                                            : isDark ? 'bg-zinc-600 hover:bg-zinc-400' : 'bg-zinc-400 hover:bg-zinc-600'
                                                }`}
                                            />
                                        </div>
                                        <span
                                            className={`text-[11px] font-medium tracking-wide ${
                                                wireLinkActive ? 'pointer-events-none select-none' : ''
                                            } ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}
                                            title={tUi("元提示词：设定 AI 的身份、风格与规则")}
                                        >
                                            {tUi("角色设定")}
                                        </span>
                                        {connectedMetaPromptNodes.length > 0 && (
                                            <span
                                                className={`text-[10px] font-normal ${isDark ? 'text-emerald-400/80' : 'text-emerald-600'}`}
                                                title={tUi("已连接{0}个节点{1}，按顺序拼接", connectedMetaPromptNodes.length, connectedMetaPromptAgentNode ? '，含Agent' : '')}
                                            >
                                                · {connectedMetaPromptNodes.length}{tUi(" 连接")}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setPromptLibraryOpen((open) => !open);
                                            setSavedSkillsOpen(false);
                                        }}
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition-colors ${
                                            promptLibraryOpen
                                                ? isDark
                                                    ? 'bg-white/[0.12] border-white/[0.16] text-zinc-100'
                                                    : 'bg-black/[0.08] border-black/[0.12] text-zinc-900'
                                                : isDark
                                                    ? 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.07]'
                                                    : 'bg-black/[0.025] border-black/[0.07] text-zinc-600 hover:bg-black/[0.06]'
                                        }`}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        title={tUi("常用提示词库")}
                                    >
                                        <BookOpen size={11} />
                                        <span>{tUi("词库")}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = !savedSkillsOpen;
                                            setSavedSkillsOpen(next);
                                            setPromptLibraryOpen(false);
                                            if (next) setSavedSkillsList(getSavedSkills());
                                        }}
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition-colors ${
                                            savedSkillsOpen
                                                ? isDark
                                                    ? 'bg-white/[0.14] border-white/[0.22] text-zinc-100'
                                                    : 'bg-black/[0.09] border-black/[0.14] text-zinc-900'
                                                : isDark
                                                    ? 'bg-white/[0.03] border-white/[0.07] text-zinc-300 hover:bg-white/[0.07]'
                                                    : 'bg-black/[0.025] border-black/[0.07] text-zinc-600 hover:bg-black/[0.06]'
                                        }`}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        title={tUi("本地缓存来自对话保存；本地浏览直接读取电脑文件夹中的 .md，不写入缓存")}
                                    >
                                        <Wrench size={11} />
                                        <span>Skill</span>
                                    </button>
                                </div>
                            </div>

                            {/* Skill 库浮层：本地缓存（对话保存）与本地浏览（磁盘 .md）分开 */}
                            {savedSkillsOpen && (
                                <div className={`rounded-xl border p-2.5 ${
                                    isDark ? 'bg-[#121215] border-white/[0.07]' : 'bg-zinc-50 border-black/[0.07]'
                                }`}>
                                    <div className="flex items-center justify-between mb-3 gap-2">
                                        <div className={`flex items-center gap-0.5 shrink-0 rounded-lg p-0.5 ${isDark ? 'bg-white/[0.04]' : 'bg-black/[0.04]'}`}>
                                            <button
                                                type="button"
                                                onClick={() => setSkillLibrarySource('cache')}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                    skillLibrarySource === 'cache'
                                                        ? isDark
                                                            ? 'bg-white/10 text-zinc-100 border-transparent'
                                                            : 'bg-white text-zinc-900 border-transparent shadow-sm'
                                                        : isDark
                                                            ? 'border-transparent text-zinc-300 hover:text-white'
                                                            : 'border-transparent text-zinc-500 hover:text-zinc-800'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                {tUi("本地缓存")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setSkillLibrarySource('browse')}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                    skillLibrarySource === 'browse'
                                                        ? isDark
                                                            ? 'bg-white/10 text-zinc-100 border-transparent'
                                                            : 'bg-white text-zinc-900 border-transparent shadow-sm'
                                                        : isDark
                                                            ? 'border-transparent text-zinc-300 hover:text-white'
                                                            : 'border-transparent text-zinc-500 hover:text-zinc-800'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                title={tUi("直接读取电脑文件夹里的 .md Skill，不写入本地缓存")}
                                            >
                                                {tUi("本地浏览")}
                                            </button>
                                        </div>
                                        <div className="flex items-center gap-2 flex-wrap justify-end">
                                            {skillLibrarySource === 'cache' ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        disabled={!promptWordsOssAvailable || promptWordsOssBusy}
                                                        onClick={() => void handleSavedSkillsCloudBackup()}
                                                        className={`px-2 py-1 text-[10px] rounded-md border transition-colors flex items-center gap-1 shrink-0 ${
                                                            isDark
                                                                ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white disabled:opacity-30'
                                                                : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900 disabled:opacity-30'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        title={
                                                            promptWordsOssAvailable
                                                                ? tUi("备份到 {0}：Prompt words/saved_skills.json", mediaHostingDisplayName)
                                                                : tUi("需在桌面端并配置 {0}", mediaHostingDisplayName)
                                                        }
                                                    >
                                                        <Cloud size={10} />
                                                        {tUi("云端备份")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={!promptWordsOssAvailable || promptWordsOssBusy}
                                                        onClick={() => void handleSavedSkillsCloudDownload()}
                                                        className={`px-2 py-1 text-[10px] rounded-md border transition-colors flex items-center gap-1 shrink-0 ${
                                                            isDark
                                                                ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white disabled:opacity-30'
                                                                : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900 disabled:opacity-30'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        title={
                                                            promptWordsOssAvailable
                                                                ? tUi("从 {0} 覆盖恢复 Skill 库", mediaHostingDisplayName)
                                                                : tUi("需在桌面端并配置 {0}", mediaHostingDisplayName)
                                                        }
                                                    >
                                                        <Download size={10} />
                                                        {tUi("云端下载")}
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            setEditingSkillId('__new__');
                                                            setEditingSkillForm({ name: '', content: '' });
                                                        }}
                                                        className={`px-2 py-1 text-[10px] rounded-md border transition-colors flex items-center gap-1 ${
                                                            isDark
                                                                ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                                : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        title={tUi("新建并保存一个 Skill 到库中")}
                                                    >
                                                        <Save size={10} />
                                                        {tUi("新建保存")}
                                                    </button>
                                                    <input
                                                        ref={savedSkillsImportInputRef}
                                                        type="file"
                                                        accept=".json,.txt,.md,application/json,text/plain,text/markdown"
                                                        className="hidden"
                                                        aria-hidden
                                                        onChange={(e) => void handleSavedSkillsImportFileChange(e)}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={handleSavedSkillsImportClick}
                                                        className={`px-2 py-1 text-[10px] rounded-md border transition-colors flex items-center gap-1 ${
                                                            isDark
                                                                ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                                : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        title={tUi("从 JSON / TXT / MD 导入到本地 Skill 库（TXT·MD 全文不限字数）")}
                                                    >
                                                        <Upload size={10} />
                                                        {tUi("导入")}
                                                    </button>
                                                </>
                                            ) : null}
                                            <button
                                                onClick={() => setSavedSkillsOpen(false)}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                    isDark
                                                        ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                        : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                {tUi("收起")}
                                            </button>
                                        </div>
                                    </div>
                                    {skillLibrarySource === 'browse' ? (
                                        <LocalFileSkillBrowser
                                            isDark={isDark}
                                            variant="node"
                                            onApply={(entry) => void applyLocalFileSkill(entry.absPath, entry.name, entry.id)}
                                        />
                                    ) : (
                                        <>
                                            <div className={`text-[10px] mb-2 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                                {tUi("来自对话保存，共 ")}{savedSkillsList.length}{tUi(" 项（写入本地缓存）")}
                                            </div>
                                            <div className="grid grid-cols-3 gap-1 max-h-48 overflow-y-auto rh-scroll-minimal mb-1">
                                                {savedSkillsList.length === 0 ? (
                                                    <div className={`col-span-3 py-4 text-center text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                                        {tUi("暂无保存的 Skill。在 Chat 中切换到「Skill」模式，与 AI 制作 Skill 后对助手回复点击「保存为 Skill」即可在此应用。")}
                                                    </div>
                                                ) : (
                                                    savedSkillsList.map((skill) => (
                                                        <div
                                                            key={skill.id}
                                                            className={`group flex items-center justify-between pl-3 pr-1 py-1 rounded-lg border transition-colors ${
                                                                isDark
                                                                    ? 'border-transparent bg-white/[0.03] hover:bg-white/[0.06]'
                                                                    : 'border-transparent bg-black/[0.03] hover:bg-black/[0.05]'
                                                            }`}
                                                        >
                                                            <span className={`text-[11px] truncate flex-1 mr-2 ${
                                                                isDark ? 'text-zinc-100' : 'text-zinc-800'
                                                            }`} title={skill.name}>
                                                                {skill.name}
                                                            </span>
                                                            <div className="flex items-center gap-1 shrink-0">
                                                                <button
                                                                    data-gen-prompt-apply
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        applySavedSkill(skill);
                                                                    }}
                                                                    onPointerDown={(e) => e.stopPropagation()}
                                                                    onMouseDown={(e) => e.stopPropagation()}
                                                                    className={`relative z-10 px-2 py-1 text-[10px] rounded-md border transition-colors shrink-0 ${
                                                                        isDark
                                                                            ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                                            : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                                    }`}
                                                                >
                                                                    {tUi("应用")}
                                                                </button>
                                                                <button
                                                                    onClick={() => {
                                                                        setEditingSkillId(skill.id);
                                                                        setEditingSkillForm({ name: skill.name, content: skill.content });
                                                                    }}
                                                                    className={`p-1 rounded transition-colors ${
                                                                        isDark
                                                                            ? 'text-zinc-200 hover:text-white hover:bg-white/[0.08] opacity-0 group-hover:opacity-100'
                                                                            : 'text-zinc-400 hover:text-zinc-900 hover:bg-black/[0.05] opacity-0 group-hover:opacity-100'
                                                                    }`}
                                                                    onMouseDown={(e) => e.stopPropagation()}
                                                                    title={tUi("编辑")}
                                                                >
                                                                    <Edit size={12} />
                                                                </button>
                                                                <button
                                                                    onClick={async () => {
                                                                        const ok = await confirmAsync('确定从 Skill 库中删除该项？');
                                                                        if (ok) {
                                                                            deleteSavedSkill(skill.id);
                                                                            setSavedSkillsList(getSavedSkills());
                                                                        }
                                                                    }}
                                                                    className={`p-1 rounded transition-colors ${
                                                                        isDark
                                                                            ? 'text-zinc-200 hover:text-white hover:bg-white/[0.08] opacity-0 group-hover:opacity-100'
                                                                            : 'text-zinc-400 hover:text-zinc-900 hover:bg-black/[0.05] opacity-0 group-hover:opacity-100'
                                                                    }`}
                                                                    onMouseDown={(e) => e.stopPropagation()}
                                                                    title={tUi("删除")}
                                                                >
                                                                    <Trash2 size={12} />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ))
                                                )}
                                            </div>

                                            {/* Skill 编辑器 - 新建或编辑 */}
                                            {editingSkillId && (
                                                <div className={`p-3 rounded-lg border ${
                                                    isDark ? 'bg-white/[0.03] border-white/[0.06]' : 'bg-white border-black/[0.06]'
                                                }`}>
                                                    <div className={`text-[10px] font-medium mb-2 ${
                                                        isDark ? 'text-zinc-300' : 'text-zinc-700'
                                                    }`}>
                                                        {editingSkillId === '__new__' ? tUi("新建 Skill") : tUi("编辑 Skill")}
                                                    </div>
                                                    <input
                                                        type="text"
                                                        value={editingSkillForm.name}
                                                        onChange={(e) => setEditingSkillForm({ ...editingSkillForm, name: e.target.value })}
                                                        placeholder={tUi("Skill 名称")}
                                                        className={`w-full px-2 py-1.5 text-[11px] rounded-md border outline-none mb-2 ${
                                                            isDark
                                                                ? 'bg-transparent border-white/[0.08] text-zinc-200 placeholder-zinc-600 focus:border-white/20'
                                                                : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                    />
                                                    <textarea
                                                        data-node-id={node.id}
                                                        data-scrollable="true"
                                                        value={editingSkillForm.content}
                                                        onChange={(e) => setEditingSkillForm({ ...editingSkillForm, content: e.target.value })}
                                                        placeholder={tUi("Skill 内容...")}
                                                        className={`w-full px-2 py-1.5 text-[12px] rounded-md border outline-none resize-none h-32 rh-scroll-minimal leading-relaxed ${
                                                            isDark
                                                                ? 'bg-transparent border-white/[0.08] text-zinc-200 placeholder-zinc-600 focus:border-white/20'
                                                                : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                    />
                                                    <div className="flex gap-2 mt-2">
                                                        <button
                                                            onClick={() => {
                                                                if (!editingSkillForm.name.trim() || !editingSkillForm.content.trim()) {
                                                                    alert(tUi("请填写名称和内容"));
                                                                    return;
                                                                }
                                                                if (editingSkillId === '__new__') {
                                                                    addSavedSkill({
                                                                        name: editingSkillForm.name.trim(),
                                                                        content: editingSkillForm.content
                                                                    });
                                                                    setSavedSkillsList(getSavedSkills());
                                                                } else {
                                                                    updateSavedSkill(editingSkillId, {
                                                                        name: editingSkillForm.name.trim(),
                                                                        content: editingSkillForm.content
                                                                    });
                                                                    setSavedSkillsList(getSavedSkills());
                                                                }
                                                                setEditingSkillId(null);
                                                                setEditingSkillForm({ name: '', content: '' });
                                                            }}
                                                            className={`flex-1 px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                                isDark
                                                                    ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                                    : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                            }`}
                                                            onMouseDown={(e) => e.stopPropagation()}
                                                        >
                                                            {editingSkillId === '__new__' ? tUi("保存到 Skill 库") : tUi("保存修改")}
                                                        </button>
                                                        <button
                                                            onClick={() => {
                                                                setEditingSkillId(null);
                                                                setEditingSkillForm({ name: '', content: '' });
                                                            }}
                                                            className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                                isDark
                                                                    ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                                    : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                            }`}
                                                            onMouseDown={(e) => e.stopPropagation()}
                                                        >
                                                            {tUi("取消")}
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            )}

                            {/* 提示词库浮层 */}
                            {promptLibraryOpen && (
                                <div className={`rounded-xl border p-2.5 ${
                                    isDark ? 'bg-[#121215] border-white/[0.07]' : 'bg-zinc-50 border-black/[0.07]'
                                }`}>
                                    <div className="flex items-center justify-between mb-3">
                                        <span className={`text-[10px] font-medium ${
                                            isDark ? 'text-zinc-300' : 'text-zinc-700'
                                        }`}>
                                            {tUi("常用提示词库 (")}{effectivePromptLibrary.length}{tUi(" 项)")}
                                        </span>
                                        <div className="flex items-center gap-2 flex-wrap justify-end">
                                            <button
                                                type="button"
                                                disabled={!promptWordsOssAvailable || promptWordsOssBusy}
                                                onClick={() => void handlePromptLibraryCloudBackup()}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors flex items-center gap-1 shrink-0 ${
                                                    isDark
                                                        ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white disabled:opacity-30'
                                                        : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900 disabled:opacity-30'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                title={
                                                    promptWordsOssAvailable
                                                        ? tUi("备份到 {0}：Prompt words/prompt_library.json", mediaHostingDisplayName)
                                                        : tUi("需在桌面端并配置 {0}", mediaHostingDisplayName)
                                                }
                                            >
                                                <Cloud size={10} />
                                                {tUi("云端备份")}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={!promptWordsOssAvailable || promptWordsOssBusy}
                                                onClick={() => void handlePromptLibraryCloudDownload()}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors flex items-center gap-1 shrink-0 ${
                                                    isDark
                                                        ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white disabled:opacity-30'
                                                        : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900 disabled:opacity-30'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                title={
                                                    promptWordsOssAvailable
                                                        ? tUi("从 {0} 覆盖恢复常用提示词库", mediaHostingDisplayName)
                                                        : tUi("需在桌面端并配置 {0}", mediaHostingDisplayName)
                                                }
                                            >
                                                <Download size={10} />
                                                {tUi("云端下载")}
                                            </button>
                                            <button
                                                onClick={() => {
                                                    setPromptForm({ name: '', prompt: '' });
                                                    setEditingPromptId(null);
                                                    setPromptLibraryEditorOpen(true);
                                                }}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                    isDark
                                                        ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                        : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                {tUi("新建")}
                                            </button>
                                            <button
                                                onClick={saveCurrentAsTemplate}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                    isDark
                                                        ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                        : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                {tUi("保存当前")}
                                            </button>
                                            <button
                                                onClick={() => setPromptLibraryOpen(false)}
                                                className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                    isDark
                                                        ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                        : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                {tUi("收起")}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-3 gap-1 max-h-48 overflow-y-auto rh-scroll-minimal mb-1">
                                        {effectivePromptLibrary.map((template) => (
                                            <div
                                                key={template.id}
                                                className={`group flex items-center justify-between pl-3 pr-1 py-1 rounded-lg border transition-colors ${
                                                    isDark
                                                        ? 'border-transparent bg-white/[0.03] hover:bg-white/[0.06]'
                                                        : 'border-transparent bg-black/[0.03] hover:bg-black/[0.05]'
                                                }`}
                                            >
                                                <span
                                                    className={`text-[11px] truncate flex-1 mr-2 ${
                                                        isDark ? 'text-zinc-100' : 'text-zinc-800'
                                                    }`}
                                                    title={template.name}
                                                >
                                                    {template.name}
                                                </span>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    <button
                                                        data-gen-prompt-apply
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            applyPromptTemplate(template);
                                                        }}
                                                        onPointerDown={(e) => e.stopPropagation()}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        className={`relative z-10 px-2 py-1 text-[10px] rounded-md border transition-colors shrink-0 ${
                                                            isDark
                                                                ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                                : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                        }`}
                                                    >
                                                        {tUi("应用")}
                                                    </button>
                                                    <button
                                                        onClick={() => editPromptTemplate(template)}
                                                        className={`p-1 rounded transition-colors ${
                                                            isDark
                                                                ? 'text-zinc-200 hover:text-white hover:bg-white/[0.08] opacity-0 group-hover:opacity-100'
                                                                : 'text-zinc-400 hover:text-zinc-900 hover:bg-black/[0.05] opacity-0 group-hover:opacity-100'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        title={tUi("编辑")}
                                                    >
                                                        <Edit size={12} />
                                                    </button>
                                                    <button
                                                        onClick={() => deletePromptTemplate(template.id)}
                                                        className={`p-1 rounded transition-colors ${
                                                            isDark
                                                                ? 'text-zinc-200 hover:text-white hover:bg-white/[0.08] opacity-0 group-hover:opacity-100'
                                                                : 'text-zinc-400 hover:text-zinc-900 hover:bg-black/[0.05] opacity-0 group-hover:opacity-100'
                                                        }`}
                                                        onMouseDown={(e) => e.stopPropagation()}
                                                        title={tUi("删除")}
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {promptLibraryEditorOpen && (
                                        <div className={`p-3 rounded-lg border ${
                                            isDark ? 'bg-white/[0.03] border-white/[0.06]' : 'bg-white border-black/[0.06]'
                                        }`}>
                                            <div className={`text-[10px] font-medium mb-2 ${
                                                isDark ? 'text-zinc-300' : 'text-zinc-700'
                                            }`}>
                                                {editingPromptId ? tUi("编辑模板") : tUi("新建模板")}
                                            </div>
                                            <input
                                                type="text"
                                                value={promptForm.name}
                                                onChange={(e) => setPromptForm({ ...promptForm, name: e.target.value })}
                                                placeholder={tUi("自定义名称 (例如: 柔光人像)")}
                                                className={`w-full px-2 py-1.5 text-[11px] rounded-md border outline-none mb-2 ${
                                                    isDark
                                                        ? 'bg-transparent border-white/[0.08] text-zinc-200 placeholder-zinc-600 focus:border-white/20'
                                                        : 'bg-white border-zinc-300 text-zinc-800 placeholder-zinc-400'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            />
                                            <textarea
                                                data-node-id={node.id}
                                                data-scrollable="true"
                                                value={promptForm.prompt}
                                                onChange={(e) => setPromptForm({ ...promptForm, prompt: e.target.value })}
                                                placeholder={tUi("输入提示词内容...")}
                                                className={`w-full px-2 py-1.5 text-[12px] rounded-md outline-none resize-none h-24 rh-scroll-minimal leading-relaxed ${
                                                    isDark
                                                        ? 'bg-[#1f1f1f]/50 text-zinc-200 placeholder-zinc-600'
                                                        : 'bg-transparent text-zinc-800 placeholder-zinc-400'
                                                }`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            />
                                            <div className="flex gap-2 mt-2">
                                                <button
                                                    onClick={savePromptTemplate}
                                                    className={`flex-1 px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                        isDark
                                                            ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                            : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                    }`}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                >
                                                    {editingPromptId ? tUi("保存修改") : tUi("添加到常用提示词库")}
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        setPromptLibraryEditorOpen(false);
                                                        setPromptForm({ name: '', prompt: '' });
                                                        setEditingPromptId(null);
                                                    }}
                                                    className={`px-2 py-1 text-[10px] rounded-md border transition-colors ${
                                                        isDark
                                                            ? 'border-transparent text-zinc-100 hover:bg-white/[0.08] hover:text-white'
                                                            : 'border-transparent text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
                                                    }`}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                >
                                                    {tUi("取消")}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            <textarea
                                ref={systemPromptRef}
                                data-node-id={node.id}
                                data-scrollable="true"
                                data-agent-body-textarea="true"
                                defaultValue={systemPrompt}
                                onChange={(e) => {
                                    isInternalUpdateRef.current.systemPrompt = true;

                                    if (updateTimeoutRefs.current.systemPrompt) {
                                        clearTimeout(updateTimeoutRefs.current.systemPrompt);
                                    }
                                    updateTimeoutRefs.current.systemPrompt = setTimeout(() => {
                                        const val = e.target.value;
                                        updateNode(node.id, {
                                            settings: {
                                                ...nodeSettingsRef.current,
                                                systemPrompt: val,
                                                ...(!val.trim() ? { appliedSkillName: undefined, appliedPromptName: undefined } : {}),
                                            }
                                        });
                                    }, 100);
                                }}
                                placeholder={connectedMetaPromptTextNode
                                    ? tUi("输入元提示词（生成时会自动合并上游文字节点内容）...")
                                    : tUi("AI 扮演谁、用什么风格？例如：你是资深电商文案，语言简洁有力")}
                                className={`resize-y outline-none text-[12px] px-3 py-2.5 min-h-[108px] rounded-xl border overflow-y-auto agent-scroll-track leading-relaxed w-full transition-colors ${
                                    isDark
                                        ? 'bg-black/30 border-white/[0.07] focus:border-white/[0.18] text-zinc-200 placeholder-zinc-600'
                                        : 'bg-black/[0.025] border-black/[0.07] focus:border-black/[0.18] text-zinc-800 placeholder-zinc-400'
                                }`}
                                style={{ maxHeight: 'none', ...(wireLinkActive ? { pointerEvents: 'none' as const } : {}) }}
                                onMouseDown={(e) => e.stopPropagation()}
                            />
                        </div>

                        {/* 区块 2：模型高级参数（联网 / API 格式 / 平台分组 / OSS 等） */}
                        {hasMetaPromptExtraParams && (
                            <div
                                className={`rounded-xl border p-2.5 space-y-2 ${
                                    isDark ? 'bg-white/[0.02] border-white/[0.06]' : 'bg-black/[0.02] border-black/[0.06]'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <div className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                    {tUi("主模型参数与能力")}
                                </div>
                                <div
                                    className="qiaodoumayi-aux-gen-toolbar flex min-h-[26px] flex-wrap items-center gap-1.5"
                                    data-node-header-toolbar
                                >
                                    <div className="qiaodoumayi-aux-gen-params flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                                        {stage1IsGemini && (
                                            <GeminiApiFormatDropdown
                                                nodeId={node.id}
                                                dropdownType="agent-gemini-api-format"
                                                value={geminiApiFormat}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                onSelect={handleGeminiApiFormatChange}
                                                buttonClassName="shrink-0 text-xs"
                                                menuClassName="w-44"
                                                menuPlacement="below"
                                            />
                                        )}
                                        {shouldShowMimoOfficialVideoSendMode({
                                            modelId: modelStage1,
                                            url: stage1ChatConfig?.url,
                                            hasVideo: connectedVideos.length > 0,
                                        }) ? (
                                            <MimoOfficialVideoSendDropdown
                                                nodeId={node.id}
                                                dropdownType="agent-mimo-video-send"
                                                value={mimoVideoSendMode}
                                                isDark={isDark}
                                                activeDropdown={activeDropdown}
                                                setActiveDropdown={setActiveDropdown}
                                                onSelect={setMimoVideoSendMode}
                                                buttonClassName="shrink-0 text-xs"
                                            />
                                        ) : null}
                                        {showStage1PlatformGroupPicker ? (
                                            <PlatformGroupPicker
                                                nodeId={node.id}
                                                platformGroup={platformGroup}
                                                modelName={stage1ModelName}
                                                modelId={modelStage1}
                                                modelConfigId={stage1ChatConfig?.id}
                                                isDark={isDark}
                                                nodeSettings={node.settings as Record<string, unknown> | undefined}
                                                updateNode={updateNode}
                                                onGroupChange={handlePlatformGroupChange}
                                                compact
                                                buttonVariant="square"
                                                menuPlacement="below"
                                                className="shrink-0"
                                            />
                                        ) : null}
                                        {supportsWebSearchForModel(modelStage1) && (
                                            <label
                                                className={`sketch-chat-web-chip shrink-0${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                title={isOpenRouterModel(modelStage1) ? 'OpenRouter 平台联网搜索；按平台计费' : tUi("勾选后启用联网搜索（仅文本场景）")}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={webSearchEnabledStage1}
                                                    onChange={(e) => {
                                                        const next = e.target.checked;
                                                        setWebSearchEnabledStage1(next);
                                                        const latestSettings: Record<string, any> = { ...nodeSettingsRef.current };
                                                        updateNode(node.id, {
                                                            settings: { ...latestSettings, agentWebSearchEnabled: next }
                                                        });
                                                    }}
                                                    className="h-3 w-3 cursor-pointer"
                                                />
                                                <span className="whitespace-nowrap">{tUi("联网")}</span>
                                            </label>
                                        )}
                                        {!globalOssUploadEnabled && ossConfigured ? (
                                            <label
                                                className={`sketch-chat-web-chip shrink-0${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                title={getMediaHostingNodeToggleTitle(mediaHostingProvider)}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={agentUseAliyunOss}
                                                    onChange={(e) => {
                                                        const next = e.target.checked;
                                                        setAgentUseAliyunOss(next);
                                                        const latestSettings: Record<string, any> = { ...nodeSettingsRef.current };
                                                        updateNode(node.id, {
                                                            settings: { ...latestSettings, agentUseAliyunOss: next },
                                                        });
                                                    }}
                                                    className="h-3 w-3 cursor-pointer"
                                                />
                                                <span className="whitespace-nowrap">{getMediaHostingNodeToggleLabel(mediaHostingProvider)}</span>
                                            </label>
                                        ) : null}
                                        {(globalOssUploadEnabled || agentUseAliyunOss) ? (
                                            <label
                                                className={`sketch-chat-web-chip shrink-0${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                title={tUi("图片改用 Base64 发送，视频仍走 OSS 链接")}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={ossImageBase64}
                                                    onChange={(e) => {
                                                        const next = e.target.checked;
                                                        setOssImageBase64(next);
                                                        const latestSettings: Record<string, any> = { ...nodeSettingsRef.current };
                                                        updateNode(node.id, {
                                                            settings: { ...latestSettings, ossImageBase64: next },
                                                        });
                                                    }}
                                                    className="h-3 w-3 cursor-pointer"
                                                />
                                                <span className="whitespace-nowrap">B64</span>
                                            </label>
                                        ) : null}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* 区块 3：后处理 · 洗稿模型（Stage 2） */}
                        <div
                            className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                                isDark ? 'bg-white/[0.02] border-white/[0.06]' : 'bg-black/[0.02] border-black/[0.06]'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <div className="min-w-0">
                                <div className={`text-[11px] font-medium ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                                    {tUi("洗稿模型 (Stage 2)")}
                                </div>
                                <div className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                    {tUi("产出后点击「洗稿」时用于改写表达")}
                                </div>
                            </div>
                            <div className="qiaodoumayi-aux-gen-toolbar flex min-h-[26px] items-center justify-end gap-1 overflow-visible shrink-0">
                                <div className="qiaodoumayi-aux-gen-params flex items-center gap-1 overflow-visible">
                                    <ChatModelDropdown
                                        scopeId={node.id}
                                        dropdownType="agent-model-stage2"
                                        value={modelStage2}
                                        models={chatModels}
                                        isDark={isDark}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        onSelect={handleModelStage2Select}
                                        showChannelBar
                                        menuPlacement="below"
                                        menuAlign="end"
                                        menuMaxHeight={360}
                                        leadingIcon={<Sparkles size={12} className="shrink-0 opacity-80" />}
                                        className="!flex-none shrink-0 min-w-0 max-w-[10rem]"
                                    />
                                    {!stage2WebMode && !isAntigravityModel(modelStage2) && showStage2PlatformGroupPicker ? (
                                        <PlatformGroupPicker
                                            nodeId={node.id}
                                            platformGroup={platformGroupStage2}
                                            modelName={stage2ModelName}
                                            modelId={modelStage2}
                                            modelConfigId={stage2ChatConfig?.id}
                                            isDark={isDark}
                                            nodeSettings={node.settings as Record<string, unknown> | undefined}
                                            updateNode={updateNode}
                                            onGroupChange={handlePlatformGroupStage2Change}
                                            compact
                                            buttonVariant="square"
                                            menuPlacement="below"
                                            className="shrink-0"
                                            truncateHeadLen={5}
                                        />
                                    ) : null}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 设定页底部：返回运行台 */}
                    <div className="flex-shrink-0 px-3.5 pb-3 pt-1">
                        <button
                            type="button"
                            onClick={() => setAgentViewTab('run')}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`w-full h-9 px-3 text-xs font-medium rounded-xl transition-colors flex items-center justify-center gap-1.5 ${
                                isDark
                                    ? 'bg-white/[0.07] hover:bg-white/[0.12] text-zinc-200'
                                    : 'bg-black/[0.05] hover:bg-black/[0.09] text-zinc-800'
                            }`}
                        >
                            <ArrowLeft size={13} />
                            <span>{tUi("完成配置，返回运行台")}</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// 使用 React.memo 优化性能，避免不必要的重渲染
const CustomAgentNode = React.memo(CustomAgentNodeComponent);

export { CustomAgentNode };
export default CustomAgentNode;
