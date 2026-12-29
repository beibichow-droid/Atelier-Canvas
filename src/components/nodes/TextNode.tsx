import { createTaskCompletionNotifier } from '../../utils/taskCompletionNotification';
import { appendRequestHeaders } from '../../config/providerHeaders';
import { fetchNativeChatOrCompatible } from '../../features/apiAccess/nativeChatTransport';
import {
    type TextNodeFontSize,
    textNodeBaseFontClass,
    normalizeTextNodeFontSize,
    normalizeTextNodeDuplicateLines,
    stabilizeTextNodeToolbarSerialization,
    finalizeTextNodeStorageText,
    textNodeHasInlineMarkdown,
    getTextNodeEditorScrollHost,
    stripTextNodeEditorLeadingChrome,
    initTextNodeEditorContent,
    serializeTextNodeRichEditor,
    applyRichEditorMarkdownAction,
    readTextNodeToolbarState,
    applyTextToolbarActionToPlainValue,
    readPlainTextToolbarState,
    placeCaretInTextNodeRichEditor,
    ensureTextNodeEditorHasVisibleCaret,
    getTextNodeEditorCaretTextOffset,
    setTextNodeEditorCaretTextOffset,
    type TextToolbarAction,
    type TextToolbarState,
    DEFAULT_TEXT_TOOLBAR_STATE,
} from './textNode/textNodeRichText';
import { TextNodeToolbar } from './textNode/TextNodeToolbar';
import {
    UPLOAD_LIGHTBOX_EXIT_MS,
    UPLOAD_LIGHTBOX_MOTION_EASE,
    UPLOAD_LIGHTBOX_MOTION_MS,
    type UploadFullscreenRect,
} from './inputImage/UploadFullscreenView';
import { createTextNodeStream } from './textNode/textNodeStream';
import { TextNodeBodyPreview, TextNodeCodexDetails } from './textNode/TextNodeBodyPreview';
import React, { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';

import { withCodexChatModels, isCodexChatModel, useCodexChatCatalog, codexEffortOptions } from '../../utils/codexChat';
import { runCodexConversation } from '../../services/codexChat.service';
import { ANTIGRAVITY_MODELS, antigravityVariant, isAntigravityModel } from '../../config/antigravityModels';
import { GEMINI_WEB_MODELS, geminiWebMode } from '../../config/geminiWebModels';
import { generateGeminiWebText } from '../../app/workspaceBrowser/geminiWebChat';
import { workspaceBrowserBridge } from '../../app/workspaceBrowser/workspaceBrowserBridge';
import { generateAntigravityText } from '../../services/antigravityChat';
import type { ChatMessage } from '../../types';
import { ArrowUp, Braces, Eye, EyeOff, Text, Loader2 } from 'lucide-react';
import { ChatModelDropdown } from '../UI/ChatModelDropdown';
import { useAntigravityVariants } from '../UI/AntigravityModelList';
import { NodeParamDropdown } from '../UI/NodeParamDropdown';
import { PromptEnhanceControl } from '../UI/PromptEnhanceControl';
import { VoiceInputControl } from '../../features/voiceInput';
import { rememberTextNodeChatModel, resolvePreferredTextNodeChatModelId } from '../../utils/promptEnhance';
import { GeminiApiFormatDropdown } from '../UI/GeminiApiFormatDropdown';
import { OpenRouterReplyDetails } from '../UI/OpenRouterReplyDetails';
import type { OpenRouterReplyInfo } from '../../utils/openRouterResponse';
import { isOpenRouterModel } from '../../config/openRouterModels';
import { PLATFORM_GROUP_AUTO, PLATFORM_GROUP_MODEL_KEY } from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { isSoonStudioOpenRouterSend, openRouterSoonChatHeaders, prepareOpenRouterChatFetch, resolveOpenRouterSoonChatCompletionsUrl } from '../../utils/openRouterSoon';
import { allowsLocalNoAuth, isLoopbackApiUrl, localChatOutputLimit } from '../../utils/localApiAuth';
import { localModelCommand } from '../../services/localModels';
import { isDeepSeekOfficialChatModel, isDeepSeekOfficialUrl, resolveOpenAiCompatChatCompletionsUrl, resolveOpenAiCompatResponsesUrl } from '../../utils/deepseekOfficial';
import { isJevChatModel } from '../../features/apiAccess/providerModelGroup';
import {
    formatMimoOfficialRequestError,
    isMimoOfficialChatModel,
    isMimoOfficialMediaDownloadError,
    isMimoOfficialUrl,
    mimoOfficialAuthHeaders,
    mimoOfficialVideoShouldInline,
    shouldShowMimoOfficialVideoSendMode,
    toMimoOfficialMediaPart,
    type MimoOfficialVideoSendMode,
} from '../../utils/mimoOfficial';
import { MimoOfficialVideoSendDropdown, useMimoOfficialVideoSendMode } from '../UI/MimoOfficialVideoSendDropdown';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { isImageInfoJsonDefaultDraft, prettyPrintImageInfoJson } from '../../utils/imageInfoJson';
import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { GenConnectedImagesStrip } from './genImageVideo/GenConnectedImagesStrip';
import type { ActiveReferenceStripRow } from './genImageVideo/GenConnectedImagesStrip';
import { PromptInputWithTags } from './genImageVideo/PromptInputWithTags';
import { isPromptComposerPopupEventTarget, PromptComposerPopup } from './PromptComposerPopup';
import { usePromptExpandMode } from '../../utils/promptExpandMode';
import type { AtMentionImageAssetItem } from './genImageVideo/types/genImageVideoNodeTypes';
import { useConnectedReferenceStripRows } from '../../hooks/useConnectedReferenceStripRows';
import { getGenNodePromptEditorElement, flushGenNodePromptEditor } from '../../utils/genNodePromptContentEditable';
import type { PromptReferenceDisplayItem } from '../../utils/referenceStripAtTag';
import type { CanvasNode, Connection, ViewState } from '../../types';
import { useLazyContents } from '../../hooks/useLazyContent';
import { useGenPromptLiveCanvasView } from '../../hooks/useGenPromptLiveCanvasView';
import { useFloatingPromptPanelBoundary } from '../../hooks/useFloatingPromptPanelBoundary';
import { useApplyCanvasLockedUiScale } from '../../hooks/useApplyCanvasLockedUiScale';
import { canvasToolbarClearance } from '../../utils/canvasNodeLabelScale';


import { parseColorPins } from '../../utils/canvasColorPins';
import { coerceCanvasMediaUrl } from '../../utils/image';
import { isMediaUnavailablePlaceholderUrl } from '../../utils/urlConverter';
import { getGenImageVideoOutputUrlAndAssetId } from '../../utils/genNodeOutputUrl';
import { collectReferenceUrlsFromSourceNode } from '../../utils/resolveNodeReferenceUrl';
import { resolveInputImageAssetIdForDownstream } from '../../utils/editImageHistoryLocalCache';
import { assetStore } from '../../utils/assetStore';
import { selectCanvasNodeForInteraction } from '../../utils/canvasSelectionGuard';
import { setGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { yieldToMain } from '../../utils/yieldToMain';
import { resetCanvasInteracting, shouldDeferCanvasStreamingFrame } from '../../utils/canvasDragState';
import {
    GEN_FLOATING_PROMPT_CARD_SURFACE_DARK,
    GEN_FLOATING_PROMPT_CARD_SURFACE_LIGHT,
    GEN_FLOATING_PROMPT_PANEL_CARD_CLASS,
    GEN_FLOATING_PROMPT_PANEL_HOST_CLASS,
    GEN_FLOATING_PROMPT_PROMPT_GROUP_CLASS,
    GEN_FLOATING_PROMPT_PROMPT_INNER_CLASS,
    GEN_FLOATING_PROMPT_COLLAPSED_PX,
    GEN_FLOATING_REFERENCE_STRIP_ROW_PX,
    TEXT_NODE_FLOATING_PROMPT_PANEL_HOST_STYLE,
    getCanvasLockedUiScale,
} from '../../constants/genPromptComposerLayout';
import { contentStore } from '../../utils/contentStore';
import {
    buildSidebarFollowedResponsesBody,
    collapseExactDuplicatedText,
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
    resolveMergedChatModelSelection,
    resolveReasoningEffortForModel,
    supportsReasoningEffortForModel,
    type ReasoningEffort,
} from '../../utils/reasoningEffort';
import {
    CHAT_API_IMAGE_COMPRESS_DEFAULTS,
    resolveAgentImageUrlForApi,
    resolveChatReferenceVideoUrlForApi,
    resolveOriginalImageBlobForGenApi,
    urlToVideoBlob,
} from '../../utils/agentAliyunOssMedia';
import {
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
    getMediaHostingProvider,
    isGlobalOssUploadEnabled,
    isMediaHostingOssConfigured,
    type MediaHostingProvider,
} from '../../utils/mediaHostingOss';
import {
    shouldSkipAutoStoryChatRun,
} from '../../utils/storyScriptFormat';
import { tryPlaceCaretInTextareaFromPoint } from '../../utils/domSelectionFromPoint';
import {
    PromptTextareaWithAssetAtMention,
    isAssetAtMentionFloatingTarget,
    isGenPromptRefFloatingTarget,
    type AssetAtMentionItem,
} from '../UI/PromptTextareaWithAssetAtMention';
import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';
import {
    collectMaterialAtMentionEntries,
    getMaterialAtMentionCategoryNames,
} from '../../utils/materialAtMention';
import { createNode } from '../../utils/nodeFactory';
import { generateId } from '../../utils/helpers';
import { isVideoUrl } from '../../utils/image';
import { apiConfigManager } from '../../config/api.manager';
import type { ApiConfig } from '../../config/api.types';
import { ensureBuiltinArkProxy, isSeedanceArkBuiltinProxyUrl } from '../../utils/seedanceArkUrl';
import {
    hasDirectTextOrAgentUpstream,
    collectDirectUpstreamTextAndAgentNodes,
    mergeGenNodePromptWithUpstream,
    readTextNodeLocalDisplayText,
    resolveGenNodeTextFromUpstream,
    resolveTextNodeDisplayedBodyText,
    isTextNodeUpstreamBodyLocked,
    shouldPersistTextNodeAsLocalDisplay,
} from '../../utils/genNodeUpstreamText';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { stripChatAgentReasoningMarkup } from '../../utils/chatAgentReferenceSemantics';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { toastError, toastInfo, toastWarning } from '../../utils/toastStore';
import {
    buildApiRequestFailureMessage,
    buildLocalChatRequestFailureMessage,
    buildEmptyModelOutputMessage,
    formatGenerationFailureAlert,
    hintHasHiddenReasoning,
} from '../../utils/apiGenerationErrorMessage';
import {
    isGeminiChatModel,
    normalizeGeminiApiFormat,
    type GeminiChatApiFormat,
} from '../../utils/geminiChatApi';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface ApiConfigItem extends Pick<ApiConfig, 'isCustom' | 'localNoAuth' | 'localLlm' | 'chatProtocol' | 'chatCapabilities' | 'requestHeaders'> {
    nativeChat?: import('../../features/apiAccess/nativeChatTransport').NativeChatConfig;
    id: string;
    type: string;
    provider?: string;
    modelName?: string;
    key?: string;
    url?: string;
    savedApiKeyId?: string;
}

/** 素材库 @ 菜单缩略图预览 URL 缓存：多个 text-node 共享同一批素材的解析结果，避免重复并发拉取 */
const materialAtMentionPreviewUrlCache = new Map<string, Promise<string | null>>();
const MATERIAL_AT_MENTION_PREVIEW_CACHE_LIMIT = 256;

function cacheMaterialAtMentionPreview(id: string, pending: Promise<string | null>): void {
    materialAtMentionPreviewUrlCache.set(id, pending);
    while (materialAtMentionPreviewUrlCache.size > MATERIAL_AT_MENTION_PREVIEW_CACHE_LIMIT) {
        const oldest = materialAtMentionPreviewUrlCache.keys().next().value as string | undefined;
        if (!oldest) break;
        materialAtMentionPreviewUrlCache.delete(oldest);
    }
}

/** 透明拖拽层上判定「双击进入编辑」的时间与位移阈值（拖节点后允许略大位移） */
const TEXT_NODE_DOUBLE_CLICK_MS = 500;
const TEXT_NODE_DOUBLE_CLICK_PX = 18;
/** 与 GenMediaTopToolbar 一致：正常缩放用固定间距，缩小时抬到标题之上 */
const TEXT_NODE_TOOLBAR_ABOVE_LABEL_GAP_PX = 48;
const TEXT_NODE_BODY_CLICK_PX = 18;

function ImageInfoJsonContextChip({
    isDark,
    prompt,
    showPreview,
    onTogglePreview,
}: {
    isDark: boolean;
    prompt: string;
    showPreview: boolean;
    onTogglePreview: () => void;
}) {
    useUiLanguage();
    const [armed, setArmed] = useState(false);
    const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-sky-700';
    return (
        <div className="relative h-9 w-9 shrink-0" title={prompt || tUi("转成 JSON 模板")}>
            {armed ? (
                <button
                    type="button"
                    className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                        showPreview
                            ? isDark
                                ? 'border-zinc-500 bg-[#1f1f1f] text-zinc-200'
                                : 'border-zinc-400 bg-zinc-100 text-zinc-800'
                            : isDark
                              ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                              : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                    }`}
                    title={showPreview ? tUi("隐藏 JSON 模板") : tUi("查看 JSON 模板")}
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                    }}
                    onClick={(e) => {
                        e.stopPropagation();
                        onTogglePreview();
                        if (showPreview) setArmed(false);
                    }}
                >
                    {showPreview ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                </button>
            ) : (
                <button
                    type="button"
                    className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                        isDark
                            ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                            : 'border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-300 hover:bg-sky-100'
                    }`}
                    title={tUi("转成 JSON（点击显示眼睛预览）")}
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                    }}
                    onClick={(e) => {
                        e.stopPropagation();
                        setArmed(true);
                    }}
                >
                    <Braces size={16} strokeWidth={1.75} className={labelCls} />
                </button>
            )}
        </div>
    );
}

function focusGenPromptEditorAtEnd(nodeId: string) {
    lockTextNodeComposerPageScroll();
    const el = getGenNodePromptEditorElement(nodeId);
    if (!el?.isConnected) return;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    if (!range.startContainer.isConnected) return;
    const sel = window.getSelection();
    if (!sel) return;
    try {
        sel.removeAllRanges();
        sel.addRange(range);
    } catch {
        /* 编辑器刚被 React 替换时 Range 已脱离 document */
    }
}

function isTextNodeEditBlurIgnored(related: EventTarget | null): boolean {
    if (!(related instanceof HTMLElement)) return false;
    return Boolean(
        related.closest(
            '.text-node-rich-toolbar, [data-text-node-external-composer], [data-gen-prompt-panel], [data-gen-prompt-panel-host]',
        ),
    );
}

function focusTextareaAtEnd(textarea: HTMLTextAreaElement) {
    lockTextNodeComposerPageScroll();
    textarea.focus({ preventScroll: true });
    const len = textarea.value.length;
    try {
        textarea.setSelectionRange(len, len);
    } catch {
        /* ignore */
    }
}

/** 聚焦 composer 时 WebView 可能误滚 document，导致画布底部留白、导航小窗上移（与生图节点一致） */
function lockTextNodeComposerPageScroll() {
    if (typeof window === 'undefined') return;
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
}

function readTextNodeFullscreenOrigin(el: HTMLElement | null): UploadFullscreenRect | null {
    if (!el) return null;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return null;
    return { left: box.left, top: box.top, width: box.width, height: box.height };
}

function textNodeFullscreenDestRect(): UploadFullscreenRect {
    const pad = 32;
    const width = Math.min(1024, Math.max(window.innerWidth - pad * 2, 1));
    const height = Math.min(900, Math.max(window.innerHeight - pad * 2, 1));
    return {
        left: (window.innerWidth - width) / 2,
        top: (window.innerHeight - height) / 2,
        width,
        height,
    };
}

function installTextNodeFullscreenExitShield(durationMs = UPLOAD_LIGHTBOX_EXIT_MS + 40) {
    if (typeof document === 'undefined') return;
    document.querySelector('[data-text-node-fullscreen-shield]')?.remove();
    const shield = document.createElement('div');
    shield.setAttribute('data-text-node-fullscreen-shield', 'true');
    shield.style.cssText = 'position:fixed;inset:0;z-index:10001;pointer-events:auto;';
    document.body.appendChild(shield);
    window.setTimeout(() => shield.remove(), durationMs);
}

interface TextNodeProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    connections?: Connection[];
    nodes?: CanvasNode[];
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    materialLibraryTree?: MaterialLibraryFolder | null;
    getMaterialLibraryPreviewUrl?: (asset: MaterialLibraryAsset) => Promise<string | null>;
    apiConfigs?: ApiConfigItem[];
    globalApiKey?: string;
    getConnectedInputImages?: (nodeId: string) => string[];
    getOrderedInputItems?: (nodeId: string) => Array<{ url: string; type: 'image' | 'video' | 'audio'; assetId?: string }>;
    activeDropdown?: { nodeId: string; type: string } | null;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    view?: ViewState;
    selectedNodeId?: string | null;
    setSelectedNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedNodeIds?: React.Dispatch<React.SetStateAction<Set<string>>>;
    /** 文字节点生成中改用骨架条，不再吃全局「生成动画」开关 */
    enableGenerationNodeAnimation?: boolean;
    onStartCompactRefCanvasPick?: (nodeId: string, mode?: 'default' | 'oref' | 'sref') => void;
    compactRefCanvasPickTargetId?: string | null;
}

// 视觉反推/引用图片使用画布全局 Chat 模型列表，不再写死

/** 将流式/API 里的 content 统一成字符串（兼容 string、多段 {text}、嵌套） */
const normalizeAssistantContent = (raw: unknown): string => {
    if (raw == null) return '';
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw)) {
        return raw
            .map((part) => {
                if (typeof part === 'string') return part;
                if (part && typeof part === 'object') {
                    const o = part as Record<string, unknown>;
                    if (typeof o.text === 'string') return o.text;
                    if (typeof o.content === 'string') return o.content;
                }
                return '';
            })
            .join('');
    }
    return String(raw);
};

/** 从 OpenAI 兼容流式 chunk 提取增量文本（与 useChat / useScriptWriter 对齐，兼容多种代理） */
const extractDeltaTextFromChunk = (json: Record<string, unknown>): string => {
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const deltaObj = (d0?.delta ?? json.delta) as Record<string, unknown> | undefined;
    let c: unknown =
        deltaObj?.content ??
        d0?.text ??
        json.content ??
        deltaObj?.text;
    if (c == null || c === '') {
        return '';
    }
    return normalizeAssistantContent(c);
};

/** 连线 / 模版 JSON 中 url、prompt、content 偶发为非 string */
function normalizeMediaUrl(u: unknown): string {
    return coerceCanvasMediaUrl(u) ?? (typeof u === 'string' ? u : '');
}

/** 与 getConnectedInputItems / 引用条展示 URL 一致的别名键集合 */
function collectReferenceAliasKeysForSourceNode(src: CanvasNode): Set<string> {
    const aliasUrls = new Set<string>();
    collectReferenceUrlsFromSourceNode(src).forEach((u) => {
        const normalized = normalizeMediaUrl(u);
        if (normalized && !isMediaUnavailablePlaceholderUrl(normalized)) aliasUrls.add(normalized);
        if (u && !isMediaUnavailablePlaceholderUrl(u)) aliasUrls.add(u);
    });
    if (src.type === 'input-image') {
        const content = typeof src.content === 'string' ? src.content.trim() : '';
        if (content && !isMediaUnavailablePlaceholderUrl(content)) {
            aliasUrls.add(content);
            aliasUrls.add(normalizeMediaUrl(content));
        }
        const imageUrl = (src.settings as Record<string, unknown> | undefined)?.imageUrl;
        if (typeof imageUrl === 'string' && imageUrl.trim() && !isMediaUnavailablePlaceholderUrl(imageUrl.trim())) {
            aliasUrls.add(imageUrl.trim());
            aliasUrls.add(normalizeMediaUrl(imageUrl.trim()));
        }
        const assetId = resolveInputImageAssetIdForDownstream(src);
        if (assetId) aliasUrls.add(assetId);
    } else if (src.type === 'gen-image' || src.type === 'gen-video') {
        const out = getGenImageVideoOutputUrlAndAssetId(src);
        if (out?.assetId) aliasUrls.add(out.assetId);
    }
    return aliasUrls;
}

type TextNodeReferenceItem = {
    url: string;
    type: 'image' | 'video' | 'audio';
    originalUrl?: string;
    assetId?: string;
    sourceNodeId?: string;
    isLoading?: boolean;
    hasError?: boolean;
};

function coercePlainText(v: unknown): string {
    if (v == null || v === '') return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object' && v !== null) {
        const o = v as Record<string, unknown>;
        if (typeof o.text === 'string') return o.text;
        if (typeof o.content === 'string') return o.content;
    }
    return String(v);
}

const extractMessageTextFromChunk = (json: Record<string, unknown>): string => {
    const choices = json.choices as unknown[] | undefined;
    const d0 = (choices?.[0] ?? null) as Record<string, unknown> | null;
    const msg = d0?.message as Record<string, unknown> | undefined;
    const nested = json.data as Record<string, unknown> | undefined;
    const nestedChoices = nested?.choices as unknown[] | undefined;
    const nd0 = (nestedChoices?.[0] ?? null) as Record<string, unknown> | null;
    const nmsg = nd0?.message as Record<string, unknown> | undefined;
    const topMsg = json.message;
    const raw =
        msg?.content ??
        (typeof topMsg === 'string' ? topMsg : (topMsg as Record<string, unknown> | undefined)?.content) ??
        nmsg?.content;
    return normalizeAssistantContent(raw);
};

// 清洗 LLM 返回的文本 - 智能保留用户要求的格式
const cleanPromptText = (text: string): string => {
    const withoutReasoning = stripChatAgentReasoningMarkup(text);
    let cleaned = withoutReasoning;
    
    // 移除常见的解释性前缀和后缀
    const prefixes = [
        /^Here is the prompt:?\s*/i,
        /^好的[，,]?这是提示词[：:]\s*/i,
        /^以下是提示词[：:]\s*/i,
        /^Prompt[：:]\s*/i,
        /^提示词[：:]\s*/i,
        /^根据.*?[，,]?生成.*?[：:]\s*/i,
        /^我.*?整理.*?[：:]\s*/i,
    ];
    
    for (const prefix of prefixes) {
        cleaned = cleaned.replace(prefix, '');
    }
    
    // 移除常见的结尾说明
    const suffixes = [
        /\n*希望.*?满意.*$/i,
        /\n*如果.*?需要.*?修改.*$/i,
        /\n*以上.*?供参考.*$/i,
    ];
    
    for (const suffix of suffixes) {
        cleaned = cleaned.replace(suffix, '');
    }
    
    // 模型经常把整段 Markdown 包进一个代码围栏；只剥掉外层围栏，保留内部格式。
    const outerMarkdownFence = cleaned.match(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)\n```\s*$/i);
    if (outerMarkdownFence) cleaned = outerMarkdownFence[1];
    
    // 保留段落分隔（最多两个连续换行）
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
    
    // 移除首尾空白
    cleaned = cleaned.trim();

    // Responses 流偶发 delta+done 整段翻倍；写入前折叠精确重复
    cleaned = collapseExactDuplicatedText(cleaned);

    // 部分模型返回整段包在代码块或格式被剥光后为空，避免写入空串导致界面走「上游占位」分支而看起来像消失
    if (!cleaned && withoutReasoning.trim()) return collapseExactDuplicatedText(withoutReasoning.trim());

    return cleaned;
};

interface TextNodeAIComposerProps {
    openRouterReply?: OpenRouterReplyInfo;
    node: CanvasNode;
    isDark: boolean;
    value: string;
    submitDisabled: boolean;
    modelsEmpty: boolean;
    isAnalyzing: boolean;
    hasMediaConnection: boolean;
    selectedModel: string;
    platformGroup?: string;
    chatModels: ApiConfigItem[];
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    webSearchEnabled: boolean;
    supportsWebSearch: boolean;
    useOssForApi: boolean;
    showOssToggle: boolean;
    ossImageBase64: boolean;
    showOssImageBase64: boolean;
    mediaHostingProvider: MediaHostingProvider;
    isPromptExpanded: boolean;
    activeReferenceStripRows: ActiveReferenceStripRow[];
    genReferenceStripThumbs: Record<string, string>;
    promptReferenceItems: PromptReferenceDisplayItem[];
    onRemoveImage: (imgSrc: string, e: React.MouseEvent) => void;
    onReorderImages: (fromIdx: number, toIdx: number) => void;
    onChange: (value: string) => void;
    onSelectModel: (modelId: string) => void;
    showGeminiFormatDropdown?: boolean;
    geminiApiFormat?: GeminiChatApiFormat;
    onGeminiApiFormatChange?: (format: GeminiChatApiFormat) => void;
    showReasoningEffortDropdown?: boolean;
    showMimoVideoSendDropdown?: boolean;
    mimoVideoSendMode?: MimoOfficialVideoSendMode;
    onMimoVideoSendModeChange?: (mode: MimoOfficialVideoSendMode) => void;
    reasoningEffort?: ReasoningEffort;
    codexReasoningOptions?: ReturnType<typeof codexEffortOptions>;
    codexReasoningUnavailableMessage?: string;
    onRetryCodexReasoning?: () => void;
    codexDetails?: React.ReactNode;
    onReasoningEffortChange?: (effort: ReasoningEffort) => void;
    onToggleWebSearch: (enabled: boolean) => void;
    onToggleOss: (enabled: boolean) => void;
    onToggleOssImageBase64: (enabled: boolean) => void;
    onPromptExpandedChange: (expanded: boolean) => void;
    onComposerPopupToggle?: () => void;
    onSubmit: () => void;
    /** 画布平移/缩放变化时重测溢出，避免放大钮不出现 */
    promptOverflowRemeasureKey?: string | number;
    assetAtMentionItems?: AtMentionImageAssetItem[];
    assetAtMentionCategories?: string[];
    onSelectAssetAtMention?: (item: AtMentionImageAssetItem) => void | Promise<void>;
    platformModelName?: string;
    showPlatformGroupPicker?: boolean;
    onPlatformGroupChange?: (group: string) => void;
    /** 上游文字 / Agent：进参考缩略条正方形标签（对齐绘画节点） */
    upstreamTextNodes?: CanvasNode[];
    upstreamAgentNodes?: CanvasNode[];
    showUpstreamTextPreview?: boolean;
    onToggleUpstreamTextPreview?: () => void;
    onRemoveUpstreamNode?: (nodeId: string, e: React.MouseEvent) => void;
    onAddFromCanvas?: () => void;
    canvasPickActive?: boolean;
    imageInfoJsonPrompt?: string;
    showImageInfoJsonPreview?: boolean;
    onToggleImageInfoJsonPreview?: () => void;
}

const DEFAULT_TEXT_NODE_CHAT_MODEL_ID = 'gemini-3.1-pro';
const LEGACY_TEXT_NODE_CHAT_MODEL_ID_MAP: Record<string, string> = {
    'gemini-3-pro': DEFAULT_TEXT_NODE_CHAT_MODEL_ID,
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
    'minimax-m2.5-highspeed': DEFAULT_TEXT_NODE_CHAT_MODEL_ID,
    'minimax-m2.7': DEFAULT_TEXT_NODE_CHAT_MODEL_ID,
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

function normalizeTextNodeChatModelId(modelId: string | undefined | null): string {
    const id = String(modelId || '').trim();
    if (!id) return DEFAULT_TEXT_NODE_CHAT_MODEL_ID;
    return resolveMergedChatModelSelection(LEGACY_TEXT_NODE_CHAT_MODEL_ID_MAP[id] || id).id;
}

function resolveAvailableTextNodeChatModelId(modelId: string | undefined | null, chatModels: ApiConfigItem[]): string {
    const normalized = normalizeTextNodeChatModelId(modelId);
    if (chatModels.some((c) => c.id === normalized)) return normalized;
    return normalized;
}

const TextNodeAIComposer: React.FC<TextNodeAIComposerProps> = ({
    openRouterReply,
    node,
    isDark,
    value,
    submitDisabled,
    modelsEmpty,
    isAnalyzing,
    hasMediaConnection,
    selectedModel,
    platformGroup = '',
    chatModels,
    activeDropdown,
    setActiveDropdown,
    webSearchEnabled,
    supportsWebSearch,
    useOssForApi,
    showOssToggle,
    ossImageBase64,
    showOssImageBase64,
    mediaHostingProvider,
    isPromptExpanded,
    activeReferenceStripRows,
    genReferenceStripThumbs,
    promptReferenceItems,
    onRemoveImage,
    onReorderImages,
    onChange,
    onSelectModel,
    showGeminiFormatDropdown = false,
    geminiApiFormat = 'openai',
    onGeminiApiFormatChange,
    showReasoningEffortDropdown = false,
    showMimoVideoSendDropdown = false,
    mimoVideoSendMode = 'url',
    onMimoVideoSendModeChange,
    reasoningEffort = DEFAULT_REASONING_EFFORT,
    codexReasoningOptions,
    codexReasoningUnavailableMessage,
    onRetryCodexReasoning,
    codexDetails,
    onReasoningEffortChange,
    onToggleWebSearch,
    onToggleOss,
    onToggleOssImageBase64,
    onPromptExpandedChange,
    onComposerPopupToggle,
    onSubmit,
    promptOverflowRemeasureKey,
    assetAtMentionItems = [],
    assetAtMentionCategories = [],
    onSelectAssetAtMention,
    platformModelName,
    showPlatformGroupPicker = false,
    onPlatformGroupChange,
    upstreamTextNodes = [],
    upstreamAgentNodes = [],
    showUpstreamTextPreview = false,
    onToggleUpstreamTextPreview,
    onRemoveUpstreamNode,
    onAddFromCanvas,
    canvasPickActive = false,
    imageInfoJsonPrompt,
    showImageInfoJsonPreview = false,
    onToggleImageInfoJsonPreview,
}) => {
    useUiLanguage();
    const antigravityModel = antigravityVariant(selectedModel);
    const { variants } = useAntigravityVariants(!!antigravityModel?.effort);
    const effortOptions = antigravityModel?.effort ? variants
        .filter(v => v.family.id === antigravityModel.family.id && v.effortLabel)
        .map(v => ({ value: v.config.id, label: v.effortLabel! })) : [];
    const canChangeAntigravityEffort = effortOptions.some(option => option.value !== selectedModel);
    const [genPromptExpandControl, setGenPromptExpandControl] = useState<React.ReactNode>(null);
    const seedanceMaterialInputRef = useRef<HTMLInputElement>(null);
    const seedanceReplaceIndexRef = useRef<number | null>(null);

    // 外壳（缩放补偿 / 入场动画）由父级稳定挂载，此处只渲染正文，避免 bodyReady 换根导致 scale 滞后
    return (
        <>
            {/* 与绘画一致：无图时也渲染参考条占位（+）；上游文字/Agent 进同排正方形标签 */}
            <GenConnectedImagesStrip
                isDark={isDark}
                node={node}
                currentModel=""
                activeReferenceStripRows={activeReferenceStripRows}
                genReferenceStripThumbs={genReferenceStripThumbs}
                genPromptExpandControl={genPromptExpandControl}
                hasTextEditData={false}
                hasMoveObjectData={false}
                lightingNodeCount={0}
                lightingPromptSummary=""
                markersFeedback={{ hasMarkers: false, markerDescriptions: [] }}
                isSeedanceLikeMaterialsModel={false}
                seedanceMaterialsCount={0}
                seedanceMaterialInputRef={seedanceMaterialInputRef}
                seedanceReplaceIndexRef={seedanceReplaceIndexRef}
                onReorderImages={onReorderImages}
                onRemoveImage={onRemoveImage}
                onUpdatePrompt={onChange}
                onOpenSeedanceMaterialLightbox={() => {}}
                onSetSeedanceReplaceMenu={() => {}}
                upstreamTextNodes={upstreamTextNodes}
                upstreamAgentNodes={upstreamAgentNodes}
                showUpstreamTextPreview={showUpstreamTextPreview}
                onToggleUpstreamTextPreview={onToggleUpstreamTextPreview}
                onRemoveUpstreamNode={onRemoveUpstreamNode}
                onAddFromCanvas={onAddFromCanvas}
                canvasPickActive={canvasPickActive}
                extraStripItems={
                    imageInfoJsonPrompt && onToggleImageInfoJsonPreview ? (
                        <ImageInfoJsonContextChip
                            isDark={isDark}
                            prompt={imageInfoJsonPrompt}
                            showPreview={showImageInfoJsonPreview}
                            onTogglePreview={onToggleImageInfoJsonPreview}
                        />
                    ) : null
                }
            />
            <div className={`qiaodoumayi-aux-prompt-group ${GEN_FLOATING_PROMPT_PROMPT_GROUP_CLASS}`}>
                <div className={`qiaodoumayi-aux-prompt-inner ${GEN_FLOATING_PROMPT_PROMPT_INNER_CLASS}`}>
                    <PromptInputWithTags
                        nodeId={node.id}
                        nodeType="text-node"
                        value={value}
                        onChange={onChange}
                        placeholder={tUi("描述任何你想要生成的内容；输入 @ 打开我的资产库")}
                        isDark={isDark}
                        assetAtMentionItems={assetAtMentionItems}
                        assetAtMentionCategories={assetAtMentionCategories}
                        onSelectAssetAtMention={onSelectAssetAtMention}
                        promptExpanded={isPromptExpanded}
                        onPromptExpandedChange={onPromptExpandedChange}
                        onComposerPopupToggle={onComposerPopupToggle}
                        promptOverflowRemeasureKey={promptOverflowRemeasureKey}
                        expandControlOnReferenceStrip
                        onExpandControlChange={setGenPromptExpandControl}
                        promptReferenceItems={promptReferenceItems}
                        onCmdEnterSubmit={submitDisabled ? undefined : onSubmit}
                        compactFloatingPromptPanel
                    />
                </div>
            </div>
            {codexDetails}
            <OpenRouterReplyDetails info={openRouterReply} />
            <div data-node-header-toolbar className="qiaodoumayi-aux-gen-toolbar flex h-14 shrink-0 items-center gap-2">
                <ChatModelDropdown
                    scopeId={node.id}
                    dropdownType="text-node-ai-composer-model"
                    scrollToSelected={false}
                    value={selectedModel}
                    models={chatModels}
                    isDark={isDark}
                    activeDropdown={activeDropdown}
                    setActiveDropdown={setActiveDropdown}
                    onSelect={onSelectModel}
                    buttonLabel={canChangeAntigravityEffort ? antigravityModel?.label : undefined}
                    disabled={modelsEmpty}
                    menuPlacement="above"
                    showChannelBar
                    menuMaxHeight={360}
                    leadingIcon={<Text size={13} />}
                    effort={showReasoningEffortDropdown && onReasoningEffortChange ? {
                        value: codexReasoningOptions ? reasoningEffort : normalizeReasoningEffortForModel(selectedModel, reasoningEffort, platformModelName || chatModels.find((m) => m.id === selectedModel)?.modelName || selectedModel),
                        options: codexReasoningOptions ?? getReasoningEffortOptionsForModel(selectedModel, platformModelName || chatModels.find((m) => m.id === selectedModel)?.modelName || selectedModel),
                        onSelect: onReasoningEffortChange,
                        unavailableMessage: codexReasoningUnavailableMessage,
                        onRetry: onRetryCodexReasoning,
                    } : undefined}
                />
                {canChangeAntigravityEffort && <NodeParamDropdown
                    scopeId={node.id}
                    dropdownType="text-node-antigravity-effort"
                    ariaLabel="思考程度"
                    buttonTitle={tUi('思考程度')}
                    value={selectedModel}
                    unmatchedLabel={antigravityModel?.effortLabel}
                    options={effortOptions}
                    translateLabels={false}
                    isDark={isDark}
                    activeDropdown={activeDropdown}
                    setActiveDropdown={setActiveDropdown}
                    onSelect={onSelectModel}
                    menuPlacement="above"
                    menuZIndex={10100}
                />}
                {showGeminiFormatDropdown && onGeminiApiFormatChange ? (
                    <GeminiApiFormatDropdown
                        nodeId={node.id}
                        dropdownType="text-node-gemini-api-format"
                        value={geminiApiFormat}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={onGeminiApiFormatChange}
                        buttonClassName="shrink-0 text-xs"
                        menuClassName="w-44"
                    />
                ) : null}
                {showMimoVideoSendDropdown && onMimoVideoSendModeChange ? (
                    <MimoOfficialVideoSendDropdown
                        nodeId={node.id}
                        dropdownType="text-node-mimo-video-send"
                        value={mimoVideoSendMode}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={onMimoVideoSendModeChange}
                        buttonClassName="shrink-0 text-xs"
                    />
                ) : null}
                {showPlatformGroupPicker && onPlatformGroupChange ? (
                    <PlatformGroupPicker
                        nodeId={node.id}
                        platformGroup={platformGroup}
                        modelName={platformModelName || chatModels.find((m) => m.id === selectedModel)?.modelName || selectedModel}
                        modelId={selectedModel}
                        modelConfigId={chatModels.find((m) => m.id === selectedModel)?.id}
                        isDark={isDark}
                        onGroupChange={onPlatformGroupChange}
                        compact
                        buttonVariant="square"
                    />
                ) : null}
                {supportsWebSearch ? (
                    <label
                        className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}${modelsEmpty ? ' opacity-50 pointer-events-none' : ''}`}
                        title={isOpenRouterModel(selectedModel) ? 'OpenRouter 平台联网搜索；按平台计费' : tUi("启用联网搜索")}
                    >
                        <input
                            type="checkbox"
                            checked={webSearchEnabled}
                            disabled={modelsEmpty}
                            onChange={(e) => onToggleWebSearch(e.target.checked)}
                            className="h-3 w-3 cursor-pointer"
                        />
                        <span className="whitespace-nowrap">{tUi("联网")}</span>
                    </label>
                ) : null}
                {showOssToggle ? (
                    <label
                        className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}${modelsEmpty ? ' opacity-50 pointer-events-none' : ''}`}
                        title={getMediaHostingNodeToggleTitle(mediaHostingProvider)}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <input
                            type="checkbox"
                            checked={useOssForApi}
                            disabled={modelsEmpty}
                            onChange={(e) => onToggleOss(e.target.checked)}
                            className="h-3 w-3 cursor-pointer"
                        />
                        <span className="whitespace-nowrap">{getMediaHostingNodeToggleLabel(mediaHostingProvider)}</span>
                    </label>
                ) : null}
                {showOssImageBase64 ? (
                    <label
                        className={`sketch-chat-web-chip${isDark ? ' sketch-chat-web-chip--dark' : ''}${modelsEmpty ? ' opacity-50 pointer-events-none' : ''}`}
                        title={tUi("图片改用 Base64 发送，视频仍走 OSS 链接")}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <input
                            type="checkbox"
                            checked={ossImageBase64}
                            disabled={modelsEmpty}
                            onChange={(e) => onToggleOssImageBase64(e.target.checked)}
                            className="h-3 w-3 cursor-pointer"
                        />
                        <span className="whitespace-nowrap">B64</span>
                    </label>
                ) : null}
                <span className="qiaodoumayi-aux-submit-wrap ml-auto inline-flex shrink-0 items-center gap-0.5">
                    <PromptEnhanceControl
                        kind="text"
                        value={value}
                        onChange={onChange}
                        isDark={isDark}
                        scopeId={node.id}
                        mediaCount={activeReferenceStripRows.length}
                        disabled={submitDisabled || isAnalyzing}
                        fallbackModelId={selectedModel}
                        reasoningEffort={reasoningEffort}
                    />
                    <VoiceInputControl
                        nodeId={node.id}
                        value={value}
                        onChange={onChange}
                        isDark={isDark}
                        disabled={submitDisabled || isAnalyzing}
                    />
                    <button
                        type="button"
                        disabled={submitDisabled}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (submitDisabled) return;
                            onSubmit();
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`qiaodoumayi-aux-submit rounded-md border p-1.5 active:scale-95 ${
                            submitDisabled && !isAnalyzing
                                ? isDark
                                    ? 'cursor-not-allowed border-white/15 text-white/40'
                                    : 'cursor-not-allowed border-zinc-200 text-zinc-400'
                                : isDark
                                  ? 'border-white/30 bg-transparent text-white hover:bg-white/5'
                                  : 'border-gray-300 bg-transparent text-gray-900 hover:bg-black/5'
                        }`}
                        title={tUi("运行")}
                    >
                        {isAnalyzing ? (
                            <Loader2 size={12} className="animate-spin shrink-0" />
                        ) : (
                            <ArrowUp size={16} strokeWidth={2.4} className="shrink-0" aria-hidden />
                        )}
                    </button>
                </span>
            </div>
        </>
    );
};

const TextNode: React.FC<TextNodeProps> = ({ 
    node, 
    isDark, 
    updateNode,
    connections = [],
    nodes = [],
    setConnections,
    setNodes,
    materialLibraryTree,
    getMaterialLibraryPreviewUrl,
    apiConfigs = [],
    globalApiKey = '',
    getConnectedInputImages,
    getOrderedInputItems,
    activeDropdown = null,
    setActiveDropdown = () => {},
    view = { x: 0, y: 0, zoom: 1 },
    selectedNodeId = null,
    setSelectedNodeId,
    setSelectedNodeIds,
    enableGenerationNodeAnimation: _enableGenerationNodeAnimation = true,
    onStartCompactRefCanvasPick,
    compactRefCanvasPickTargetId = null,
}) => {
    useUiLanguage();
    // 连接引用、删除和 URL 修复共享索引，避免一次渲染多次遍历整张画布。
    const nodeById = useMemo(() => new Map(nodes.map((item) => [item.id, item])), [nodes]);
    const isCanvasReferencePickActive = compactRefCanvasPickTargetId === node.id;
    const handleStartCanvasReferencePick = useCallback(() => {
        onStartCompactRefCanvasPick?.(node.id, 'default');
    }, [node.id, onStartCompactRefCanvasPick]);
    const [selectedModel, setSelectedModel] = useState(() =>
        normalizeTextNodeChatModelId(
            resolvePreferredTextNodeChatModelId(node.settings?.textNodeChatModel as string | undefined),
        ),
    );
    const chatModels = useMemo(() => {
        const merged = withCodexChatModels((apiConfigs || []).filter((c: ApiConfigItem) => c.type === 'Chat'));
        merged.push(...ANTIGRAVITY_MODELS);
        if (workspaceBrowserBridge.native) merged.push(...GEMINI_WEB_MODELS);
        if (selectedModel && !merged.some((c) => c.id === selectedModel)) {
            const current = antigravityVariant(selectedModel)?.config ?? (apiConfigs || []).find((c: ApiConfigItem) => c.id === selectedModel);
            merged.push(current ?? { id: selectedModel, modelName: selectedModel, type: 'Chat' });
        }
        return merged;
    }, [apiConfigs, selectedModel]);
    const chatModelIdsKey = useMemo(() => chatModels.map((c) => c.id).join(','), [chatModels]);
    const effectiveSelectedModel = useMemo(
        () => resolveAvailableTextNodeChatModelId(selectedModel, chatModels),
        [selectedModel, chatModels],
    );
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const selectedChatConfig = useMemo(
        () => chatModels.find((c) => c.id === effectiveSelectedModel),
        [chatModels, effectiveSelectedModel],
    );
    const selectedChatModelName = selectedChatConfig?.modelName || effectiveSelectedModel;
    const codexSelected = isCodexChatModel(effectiveSelectedModel);
    const antigravitySelected = isAntigravityModel(effectiveSelectedModel);
    const webMode = geminiWebMode(effectiveSelectedModel);
    const accountChat = antigravitySelected || Boolean(webMode);
    const codexCatalog = useCodexChatCatalog(codexSelected);
    const codexModel = codexCatalog.catalog?.models.find((m) => `codex-chat:${m.model}` === effectiveSelectedModel);
    const codexOptions = codexEffortOptions(codexModel);
    const [textStream] = useState(createTextNodeStream);
    const setCodexLiveReply = textStream.setReply;
    const selectedModelIsGemini = isGeminiChatModel(effectiveSelectedModel, selectedChatModelName);
    const selectedModelSupportsReasoningEffort = supportsReasoningEffortForModel(
        effectiveSelectedModel,
        selectedChatModelName,
    );
    const [geminiApiFormat, setGeminiApiFormat] = useState<GeminiChatApiFormat>(() =>
        normalizeGeminiApiFormat(node.settings?.textNodeGeminiApiFormat),
    );
    useEffect(() => {
        setGeminiApiFormat(normalizeGeminiApiFormat(node.settings?.textNodeGeminiApiFormat));
    }, [node.settings?.textNodeGeminiApiFormat]);
    const [mimoVideoSendMode, setMimoVideoSendMode] = useMimoOfficialVideoSendMode();
    const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(() =>
        normalizeReasoningEffortForModel(
            effectiveSelectedModel,
            resolveMergedChatModelSelection(node.settings?.textNodeChatModel as string).effort ??
                node.settings?.textNodeReasoningEffort,
            selectedChatModelName,
        ),
    );
    useEffect(() => {
        setReasoningEffort(normalizeReasoningEffortForModel(
            effectiveSelectedModel,
            node.settings?.textNodeReasoningEffort,
            selectedChatModelName,
        ));
    }, [node.settings?.textNodeReasoningEffort, effectiveSelectedModel, selectedChatModelName]);
    const codexEffort = codexOptions.find((o) => o.value === node.settings?.textNodeReasoningEffort)?.value
        || codexModel?.defaultReasoningEffort || reasoningEffort;
    const isComposerPlatformGroupPickerAvailable = useShowGatewayKeyPicker(selectedChatConfig, globalBaseUrl);
    const [showComposerPlatformGroupPicker, setShowComposerPlatformGroupPicker] = useState(
        () => isComposerPlatformGroupPickerAvailable,
    );
    useEffect(() => {
        if (isComposerPlatformGroupPickerAvailable) {
            setShowComposerPlatformGroupPicker(true);
            return;
        }
        if (selectedChatConfig) {
            setShowComposerPlatformGroupPicker(false);
        }
    }, [isComposerPlatformGroupPickerAvailable, selectedChatConfig]);
    const resolveComposerPlatformGroup = useCallback(
        (modelId: string) => {
            const saved = String((node.settings as Record<string, unknown> | undefined)?.platformGroup ?? '').trim();
            if (saved) return saved;
            const mem = getModelSettings(modelId);
            return mem?.platformGroup || PLATFORM_GROUP_AUTO;
        },
        [node.settings?.platformGroup],
    );
    const [composerPlatformGroup, setComposerPlatformGroup] = useState(() =>
        resolveComposerPlatformGroup(
            normalizeTextNodeChatModelId(
                resolvePreferredTextNodeChatModelId(node.settings?.textNodeChatModel as string | undefined),
            ),
        ),
    );
    useEffect(() => {
        const modelId = resolveAvailableTextNodeChatModelId(
            resolvePreferredTextNodeChatModelId((node.settings?.textNodeChatModel as string) || selectedModel),
            chatModels,
        );
        setComposerPlatformGroup(resolveComposerPlatformGroup(modelId));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅切换节点时重置分组
    }, [node.id]);
    useEffect(() => {
        const externalRaw = resolvePreferredTextNodeChatModelId(node.settings?.textNodeChatModel as string | undefined);
        const external = externalRaw ? resolveAvailableTextNodeChatModelId(externalRaw, chatModels) : '';
        if (external && external !== selectedModel) {
            setSelectedModel(external);
            setComposerPlatformGroup(resolveComposerPlatformGroup(external));
            if (external !== externalRaw) {
                const mergedEffort = resolveMergedChatModelSelection(externalRaw).effort;
                updateNode(node.id, {
                    settings: {
                        ...(nodeSettingsRef.current || {}),
                        textNodeChatModel: external,
                        platformGroup: resolveComposerPlatformGroup(external),
                        ...(mergedEffort ? { textNodeReasoningEffort: mergedEffort } : {}),
                    },
                });
                if (mergedEffort) setReasoningEffort(mergedEffort);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅响应外部 settings 写入
    }, [node.settings?.textNodeChatModel, chatModelIdsKey]);
    useEffect(() => {
        if (chatModels.length === 0) return;
        if (effectiveSelectedModel !== selectedModel) {
            setSelectedModel(effectiveSelectedModel);
            const mem = getModelSettings(effectiveSelectedModel);
            setComposerPlatformGroup(mem?.platformGroup || PLATFORM_GROUP_AUTO);
            updateNode(node.id, {
                settings: {
                    ...(nodeSettingsRef.current || {}),
                    textNodeChatModel: effectiveSelectedModel,
                    platformGroup: mem?.platformGroup || PLATFORM_GROUP_AUTO,
                },
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅在 Chat 列表变化时校正
    }, [chatModelIdsKey, effectiveSelectedModel, selectedModel, node.id, updateNode]);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    useEffect(() => {
        setNodeGeneratingVisual(node.id, isAnalyzing);
        return () => {
            setNodeGeneratingVisual(node.id, false);
        };
    }, [isAnalyzing, node.id]);
    const setStreamingContent = textStream.setText;
    const streamRenderRafRef = useRef<number | null>(null);
    const pendingStreamTextRef = useRef('');
    const textRequestAbortRef = useRef<AbortController | null>(null);
    useEffect(() => {
        return () => {
            textRequestAbortRef.current?.abort();
            textRequestAbortRef.current = null;
            if (streamRenderRafRef.current !== null) {
                cancelAnimationFrame(streamRenderRafRef.current);
                streamRenderRafRef.current = null;
            }
            pendingStreamTextRef.current = '';
        };
    }, []);
    const [webSearchEnabled, setWebSearchEnabled] = useState(Boolean(node.settings?.textNodeWebSearchEnabled));
    /** 勾选后：参考图/视频先上传用户阿里云 OSS，以公网 URL 调用 Chat API（与绘画/视频节点 genUseAliyunOss 一致） */
    const [genUseAliyunOss, setGenUseAliyunOss] = useState(
        () => Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss),
    );
    const [globalOssUploadEnabled, setGlobalOssUploadEnabled] = useState(() => isGlobalOssUploadEnabled());
    const [ossConfigured, setOssConfigured] = useState(() => isMediaHostingOssConfigured());
    const [mediaHostingProvider, setMediaHostingProvider] = useState<MediaHostingProvider>(() =>
        getMediaHostingProvider(),
    );
    const useOssForApi = genUseAliyunOss || globalOssUploadEnabled;
    const [ossImageBase64, setOssImageBase64] = useState(
        () => Boolean((node.settings as Record<string, unknown> | undefined)?.ossImageBase64),
    );
    const nodeSettingsRef = useRef(node.settings);
    useEffect(() => {
        nodeSettingsRef.current = node.settings;
    }, [node.settings]);
    useEffect(() => {
        setGenUseAliyunOss(Boolean((node.settings as Record<string, unknown> | undefined)?.genUseAliyunOss));
        setOssImageBase64(Boolean((node.settings as Record<string, unknown> | undefined)?.ossImageBase64));
    }, [node.id, node.settings?.genUseAliyunOss, node.settings?.ossImageBase64]);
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
    const [isTextEditing, setIsTextEditing] = useState(false);
    const isTextEditingRef = useRef(false);
    // 避免每次渲染都重新解析标签，导致工具栏标签按钮跟着重渲染
    const textNodeColorPins = useMemo(() => parseColorPins(node), [node.settings]);
    const [textToolbarState, setTextToolbarState] = useState<TextToolbarState>(DEFAULT_TEXT_TOOLBAR_STATE);
    const [plainTextEditDraft, setPlainTextEditDraft] = useState('');
    const textNodeRichEditorRef = useRef<HTMLDivElement | null>(null);
    const textNodePlainTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const textEditInitPendingRef = useRef(false);
    const editInitTextRef = useRef('');
    const editInitMarkdownRef = useRef(false);
    const savedEditorSelectionRef = useRef<Range | null>(null);
    const fullscreenRichEditorRef = useRef<HTMLDivElement | null>(null);
    const fullscreenEditInitPendingRef = useRef(false);
    const fullscreenCaretTextOffsetRef = useRef<number | null>(null);

    const contentAreaRef = useRef<HTMLDivElement>(null);
    const textNodeBodyRef = useRef<HTMLDivElement>(null);
    const textNodePreviewRef = useRef<HTMLDivElement | null>(null);
    const textNodeRootRef = useRef<HTMLDivElement>(null);
    const textBodyPointerRef = useRef<{ x: number; y: number } | null>(null);
    const textBodyPointerListenersRef = useRef<{
        move: (ev: MouseEvent | PointerEvent) => void;
        up: (ev: MouseEvent | PointerEvent) => void;
    } | null>(null);
    const [composerDraft, setComposerDraft] = useState(() => (node.settings?.textNodeDraftPrompt as string) || '');
    const [isComposerOpen, setIsComposerOpen] = useState(() => Boolean(node.settings?.textNodeComposerOpen));
    const isComposerOpenRef = useRef(isComposerOpen);
    const [isFullscreenEditing, setIsFullscreenEditing] = useState(Boolean(node.settings?.textNodeFullscreen));
    const textFsCardRef = useRef<HTMLDivElement | null>(null);
    const textFsOriginRef = useRef<UploadFullscreenRect | null>(null);
    const textFsSurfaceRef = useRef('');
    const textFsCloseGenRef = useRef(0);
    const textFsReducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const textFsEnterMs = textFsReducedMotion ? 0 : UPLOAD_LIGHTBOX_MOTION_MS;
    const textFsExitMs = textFsReducedMotion ? 0 : UPLOAD_LIGHTBOX_EXIT_MS;
    const [textFsPhase, setTextFsPhase] = useState<'enter' | 'show' | 'exit'>(
        node.settings?.textNodeFullscreen ? 'show' : 'enter',
    );
    const [textFsOn, setTextFsOn] = useState(Boolean(node.settings?.textNodeFullscreen));
    const [textFsDest, setTextFsDest] = useState<UploadFullscreenRect | null>(() =>
        typeof window !== 'undefined' && node.settings?.textNodeFullscreen
            ? textNodeFullscreenDestRect()
            : null,
    );
    const [showUpstreamTextPreview, setShowUpstreamTextPreview] = useState(false);
    const [showImageInfoJsonPreview, setShowImageInfoJsonPreview] = useState(false);
    /** 记录拖拽层上一次按下，用于在 mousedown 阶段识别双击（dblclick 易被 preventDefault 阻断） */
    const composerFocusTokenRef = useRef(0);
    const textDragOverlayLastDownRef = useRef<{ t: number; x: number; y: number } | null>(null);
    /** 双击进编辑后待用：记录**视口**点击坐标，待 textarea 高度稳定后用与「生图提示词」一致的像素探测落光标 */
    const pendingTextDoubleClickViewportRef = useRef<{ clientX: number; clientY: number } | null>(null);
    /** 进入编辑前预览区滚动位置，避免切换 DOM 后首行/末行被裁切 */
    const pendingTextEditScrollRef = useRef<{ scrollTop: number; scrollLeft: number } | null>(null);
    /** 退出编辑前编辑器滚动位置，挂回预览区，避免点外退出后跳回顶部 */
    const pendingPreviewScrollRestoreRef = useRef<{ scrollTop: number; scrollLeft: number } | null>(null);
    /** 异步分析期间 node 会更新，避免完成时用陈旧 closure 覆盖 settings（打包后更易触发竞态） */
    const nodeRef = useRef(node);
    const nodesRef = useRef(nodes);
    const connectionsRef = useRef(connections);
    useEffect(() => {
        nodeRef.current = node;
    }, [node]);
    nodesRef.current = nodes;
    connectionsRef.current = connections;
    isComposerOpenRef.current = isComposerOpen;
    const commitNodeSettings = useCallback(
        (patch: Record<string, unknown>, extra?: { prompt?: string; content?: string }) => {
            const latest = nodeRef.current;
            const nextSettings = { ...(nodeSettingsRef.current || latest?.settings || {}), ...patch };
            nodeSettingsRef.current = nextSettings;
            if (latest) {
                nodeRef.current = extra
                    ? { ...latest, settings: nextSettings, ...extra }
                    : { ...latest, settings: nextSettings };
            }
            updateNode(node.id, extra ? { settings: nextSettings, ...extra } : { settings: nextSettings });
        },
        [node.id, updateNode],
    );
    /** composer 草稿防抖：本地 state 立即更新，settings 写入合帧，避免每键触发 App 全树 JSON.stringify 深比较 */
    const composerDraftRef = useRef(composerDraft);
    const composerDraftTimerRef = useRef<number | null>(null);
    useEffect(() => {
        composerDraftRef.current = composerDraft;
    }, [composerDraft]);
    useEffect(() => {
        return () => {
            if (composerDraftTimerRef.current !== null) {
                window.clearTimeout(composerDraftTimerRef.current);
                composerDraftTimerRef.current = null;
                updateNode(node.id, {
                    settings: {
                        ...(nodeRef.current?.settings || nodeSettingsRef.current || {}),
                        textNodeDraftPrompt: composerDraftRef.current,
                    },
                });
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 卸载时 flush 待写草稿
    }, [node.id, updateNode]);
    useEffect(() => {
        isTextEditingRef.current = isTextEditing;
    }, [isTextEditing]);
    if (!isTextEditing) isTextEditingRef.current = false;
    useEffect(() => {
        const external = node.settings?.textNodeDraftPrompt as string | undefined;
        if (typeof external === 'string' && external !== composerDraft) {
            setComposerDraft(external);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅同步外部写入
    }, [node.id, node.settings?.textNodeDraftPrompt]);
    useEffect(() => {
        const external = node.settings?.textNodeComposerOpen;
        if (typeof external === 'boolean' && external !== isComposerOpen) {
            isComposerOpenRef.current = external;
            setIsComposerOpen(external);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅同步外部写入
    }, [node.id, node.settings?.textNodeComposerOpen]);
    useEffect(() => {
        if (!node.settings?.textNodeFocusComposerNonce) return;
        isComposerOpenRef.current = true;
        setIsComposerOpen(true);
        updateNode(node.id, {
            settings: {
                ...(nodeSettingsRef.current || {}),
                textNodeComposerOpen: true,
                textNodeFocusComposerNonce: undefined,
            },
        });
        lockTextNodeComposerPageScroll();
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                lockTextNodeComposerPageScroll();
                focusGenPromptEditorAtEnd(node.id);
            });
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅响应 focus nonce
    }, [node.settings?.textNodeFocusComposerNonce]);

    useEffect(() => {
        // 进入编辑即采用富文本选区状态；格式化过与否不应影响工具栏的激活反馈。
        const usesRichInlineEditor = isTextEditing && !isAnalyzing;
        if (!usesRichInlineEditor && !isFullscreenEditing) {
            savedEditorSelectionRef.current = null;
            setTextToolbarState(readPlainTextToolbarState(
                String(node.settings?.text ?? node.prompt ?? '')
            ));
            return;
        }
        // selectionchange 在拖选/输入时高频触发，合并到每帧一次读取工具栏状态
        let rafId = 0;
        const onSelectionChange = () => {
            if (rafId) return;
            rafId = requestAnimationFrame(() => {
                rafId = 0;
                readSelectionState();
            });
        };
        const readSelectionState = () => {
            const editor = isFullscreenEditing
                ? fullscreenRichEditorRef.current
                : textNodeRichEditorRef.current;
            const sel = window.getSelection();
            if (!editor || !sel || sel.rangeCount === 0) return;
            if (!sel.anchorNode || !editor.contains(sel.anchorNode)) return;
            savedEditorSelectionRef.current = sel.getRangeAt(0).cloneRange();
            const nextState = readTextNodeToolbarState(editor, sel);
            setTextToolbarState((previous) => (
                previous.block === nextState.block &&
                previous.bold === nextState.bold &&
                previous.italic === nextState.italic &&
                previous.bulletList === nextState.bulletList &&
                previous.numberedList === nextState.numberedList
                    ? previous
                    : nextState
            ));
        };
        document.addEventListener('selectionchange', onSelectionChange);
        return () => {
            document.removeEventListener('selectionchange', onSelectionChange);
            if (rafId) cancelAnimationFrame(rafId);
        };
    }, [
        isTextEditing,
        isFullscreenEditing,
        node.prompt,
        node.settings?.text,
        isAnalyzing,
    ]);
    
    // 获取有序的输入项（图片+视频），支持拖拽调换顺序；附带 sourceNodeId 便于从上游节点直接取 blob
    const orderedItems = useMemo(() => {
        const raw = getOrderedInputItems
            ? getOrderedInputItems(node.id)
            : (getConnectedInputImages ? getConnectedInputImages(node.id).map((url) => ({ url, type: 'image' as const })) : []);

        const sourceByUrl = new Map<string, string>();
        if (connections && nodes) {
            connections
                .filter((c) => c.to === node.id && (!c.inputType || c.inputType === 'default'))
                .forEach((conn) => {
                    const src = nodeById.get(conn.from);
                    if (!src) return;
                    collectReferenceAliasKeysForSourceNode(src).forEach((u) => {
                        sourceByUrl.set(u, conn.from);
                    });
                });
        }

        return raw
            .map((it) => {
                const itemAssetId = 'assetId' in it && typeof it.assetId === 'string' ? it.assetId : undefined;
                let url = normalizeMediaUrl(it.url);
                let aid = itemAssetId ? itemAssetId.trim() : '';
                const sourceNodeId =
                    (aid ? sourceByUrl.get(aid) : undefined) ||
                    sourceByUrl.get(url) ||
                    sourceByUrl.get(it.url);

                // 连线项 URL 失效时，直接从上游 gen 节点取画布正在显示的 blob/content
                if (sourceNodeId && nodes) {
                    const src = nodeById.get(sourceNodeId);
                    if (src && (src.type === 'gen-image' || src.type === 'gen-video')) {
                        const out = getGenImageVideoOutputUrlAndAssetId(src);
                        if (out?.url && !isMediaUnavailablePlaceholderUrl(out.url)) {
                            url = normalizeMediaUrl(out.url);
                            aid = out.assetId || aid;
                        }
                    }
                }

                const safeUrl = url && !isMediaUnavailablePlaceholderUrl(url) ? url : '';
                return { ...it, url: safeUrl, assetId: aid || itemAssetId, sourceNodeId };
            })
            .filter((it) => it.url.length > 0 || !!(it.assetId && String(it.assetId).trim()));
    }, [getOrderedInputItems, getConnectedInputImages, connections, nodeById, node.id, node.settings?.inputItemOrder]);

    const connectedImages = useMemo(
        () => orderedItems.map((it) => it.url).filter((u) => typeof u === 'string' && u.trim().length > 0),
        [orderedItems],
    );
    const connectedImageItems = useMemo(
        () =>
            orderedItems.map((it) => ({
                url: it.url,
                type: it.type,
                assetId: it.assetId,
            })),
        [orderedItems],
    );
    const {
        activeReferenceStripRows,
        genReferenceStripThumbs,
        promptReferenceItems,
    } = useConnectedReferenceStripRows({
        nodeId: node.id,
        connectedImages,
        connectedImageItems,
        connections,
        nodes,
    });

    const hasInputItems = orderedItems.length > 0;
    /** 按连线判断视觉反推模式，避免媒体 URL 懒加载时 orderedItems 长度抖动触发 settings 循环更新 */
    const hasMediaConnection = useMemo(
        () =>
            (connections || []).some(
                (c) => c.to === node.id && (!c.inputType || c.inputType === 'default'),
            ),
        [connections, node.id],
    );

    // 同步到 node.settings，供 CanvasNodeWrapper 与其它模块读取视觉反推模式
    useEffect(() => {
        const prevModel = node.settings?.textNodeChatModel as string | undefined;
        const prevHasImage = node.settings?.textNodeHasImageInput as boolean | undefined;
        const prevWebSearch = Boolean(node.settings?.textNodeWebSearchEnabled);
        if (prevModel === effectiveSelectedModel && prevHasImage === hasMediaConnection && prevWebSearch === webSearchEnabled) {
            return;
        }
        updateNode(node.id, {
            settings: {
                ...nodeSettingsRef.current,
                textNodeChatModel: effectiveSelectedModel,
                textNodeHasImageInput: hasMediaConnection,
                textNodeWebSearchEnabled: webSearchEnabled,
            },
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 不依赖 node.settings 引用，避免 updateNode 后反复触发
    }, [effectiveSelectedModel, hasMediaConnection, webSearchEnabled, node.id, updateNode]);

    const handleSelectComposerModel = useCallback(
        (modelId: string) => {
            setSelectedModel(modelId);
            rememberTextNodeChatModel(modelId);
            const mem = getModelSettings(modelId);
            const nextGroup = mem?.platformGroup || PLATFORM_GROUP_AUTO;
            setComposerPlatformGroup(nextGroup);
            updateNode(node.id, {
                settings: {
                    ...(nodeSettingsRef.current || {}),
                    textNodeChatModel: modelId,
                    platformGroup: nextGroup,
                },
            });
        },
        [node.id, updateNode],
    );

    const handleGeminiApiFormatChange = useCallback(
        (format: GeminiChatApiFormat) => {
            setGeminiApiFormat(format);
            updateNode(node.id, {
                settings: { ...(nodeSettingsRef.current || {}), textNodeGeminiApiFormat: format },
            });
        },
        [node.id, updateNode],
    );

    const handleReasoningEffortChange = useCallback(
        (effort: ReasoningEffort) => {
            setReasoningEffort(effort);
            updateNode(node.id, {
                settings: { ...(nodeSettingsRef.current || {}), textNodeReasoningEffort: effort },
            });
        },
        [node.id, updateNode],
    );

    const handleComposerPlatformGroupChange = useCallback(
        (group: string) => {
            setComposerPlatformGroup(group);
            updateNode(node.id, {
                settings: {
                    ...(nodeSettingsRef.current || {}),
                    platformGroup: group,
                },
            });
        },
        [node.id, updateNode],
    );

    const assetAtMentionCategories = useMemo(
        () =>
            isComposerOpen || isTextEditing
                ? getMaterialAtMentionCategoryNames(materialLibraryTree ?? null)
                : [],
        [materialLibraryTree, isComposerOpen, isTextEditing],
    );
    const materialAtMentionBase = useMemo(
        () =>
            isComposerOpen || isTextEditing
                ? collectMaterialAtMentionEntries(materialLibraryTree ?? null, { kinds: ['image', 'video'] })
                : [],
        [materialLibraryTree, isComposerOpen, isTextEditing],
    );
    const [materialAtMentionThumbByPath, setMaterialAtMentionThumbByPath] = useState<Record<string, string>>({});
    useEffect(() => {
        if (!isComposerOpen && !isTextEditing) {
            setMaterialAtMentionThumbByPath({});
            return;
        }
        if (!getMaterialLibraryPreviewUrl || materialAtMentionBase.length === 0) {
            setMaterialAtMentionThumbByPath({});
            return;
        }
        let cancelled = false;
        (async () => {
            const next: Record<string, string> = {};
            await Promise.all(
                materialAtMentionBase.slice(0, 160).map(async (entry) => {
                    try {
                        let pending = materialAtMentionPreviewUrlCache.get(entry.id);
                        if (!pending) {
                            pending = Promise.resolve(getMaterialLibraryPreviewUrl(entry.materialAsset)).catch(
                                () => {
                                    materialAtMentionPreviewUrlCache.delete(entry.id);
                                    return null;
                                },
                            );
                            cacheMaterialAtMentionPreview(entry.id, pending);
                        }
                        const url = await pending;
                        if (url) next[entry.id] = url;
                    } catch {
                        /* ignore */
                    }
                }),
            );
            if (!cancelled) setMaterialAtMentionThumbByPath(next);
        })();
        return () => {
            cancelled = true;
        };
    }, [getMaterialLibraryPreviewUrl, materialAtMentionBase, isComposerOpen, isTextEditing]);
    const assetAtMentionItems = useMemo<AssetAtMentionItem[]>(
        () =>
            materialAtMentionBase.map((entry) => ({
                id: entry.id,
                name: entry.name,
                category: entry.category,
                thumbnailUrl: materialAtMentionThumbByPath[entry.id] || '',
                materialAsset: entry.materialAsset,
                canvasMediaKind: entry.canvasMediaKind,
            })),
        [materialAtMentionBase, materialAtMentionThumbByPath],
    );
    const canvasAtMentionItems = useMemo<AssetAtMentionItem[]>(() => {
        // @ 菜单仅在 composer / 编辑态可见；常态直接返回空，避免每次渲染全量遍历画布节点
        if (!isComposerOpen && !isTextEditing) return [];
        const items: AssetAtMentionItem[] = [];
        for (const n of nodes) {
            if (n.id === node.id) continue;
            if (n.type === 'input-image') {
                const fromContent = typeof n.content === 'string' ? n.content.trim() : '';
                const fromSettings = (n.settings as Record<string, unknown> | undefined)?.imageUrl;
                const imageUrl =
                    fromContent || (typeof fromSettings === 'string' ? fromSettings.trim() : '');
                if (!imageUrl) continue;
                const isVideo =
                    (n.settings as Record<string, unknown> | undefined)?.mediaType === 'video' ||
                    isVideoUrl(imageUrl);
                items.push({
                    id: `canvas-${n.id}`,
                    name: n.nodeName || (isVideo ? '画布视频' : '画布图片'),
                    category: '从画布上选择',
                    thumbnailUrl: imageUrl,
                    fromCanvas: true,
                    sourceCanvasNodeId: n.id,
                    canvasSourceNodeType: 'input-image',
                    canvasMediaKind: isVideo ? 'video' : 'image',
                });
                continue;
            }
            if (n.type === 'gen-image' || n.type === 'gen-video') {
                const resolved = getGenImageVideoOutputUrlAndAssetId(n);
                if (!resolved?.url) continue;
                const asVideo = n.type === 'gen-video' || isVideoUrl(resolved.url);
                items.push({
                    id: `canvas-${n.id}`,
                    name: n.nodeName || (n.type === 'gen-video' ? '画布 AI 视频' : '画布 AI 绘画'),
                    category: '从画布上选择',
                    thumbnailUrl: resolved.url,
                    fromCanvas: true,
                    sourceCanvasNodeId: n.id,
                    canvasSourceNodeType: n.type === 'gen-image' ? 'gen-image' : 'gen-video',
                    canvasMediaKind: asVideo ? 'video' : 'image',
                });
            }
        }
        return items;
    }, [node.id, nodes, isComposerOpen, isTextEditing]);
    const mergedAtMentionItems = useMemo<AssetAtMentionItem[]>(
        () => [...canvasAtMentionItems, ...assetAtMentionItems],
        [canvasAtMentionItems, assetAtMentionItems],
    );
    const handleSelectAssetAtMention = useCallback(
        async (item: AssetAtMentionItem) => {
            if (item.fromCanvas && item.sourceCanvasNodeId && setConnections) {
                const sourceId = item.sourceCanvasNodeId;
                if (sourceId === node.id) return;
                const sourceNode = nodes.find((n) => n.id === sourceId);
                if (!sourceNode) return;
                if (sourceNode.type === 'input-image') {
                    const c = typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
                    const iu = (sourceNode.settings as Record<string, unknown> | undefined)?.imageUrl;
                    const url = c || (typeof iu === 'string' ? iu.trim() : '');
                    if (!url) return;
                } else if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
                    const out = getGenImageVideoOutputUrlAndAssetId(sourceNode);
                    if (!out?.url) return;
                } else {
                    return;
                }
                setConnections((prev) => {
                    const exists = prev.some(
                        (c) =>
                            c.from === sourceId &&
                            c.to === node.id &&
                            (!c.inputType || c.inputType === 'default'),
                    );
                    if (exists) return prev;
                    return [
                        ...prev,
                        { id: generateId(), from: sourceId, to: node.id, inputType: 'default' },
                    ];
                });
                return;
            }

            const materialAsset = item.materialAsset;
            if (!materialAsset || !setNodes || !setConnections) return;

            const { resolveMaterialLibraryAssetForCanvas } = await import(
                '../../utils/materialLibraryCanvasResolve'
            );
            const resolved = await resolveMaterialLibraryAssetForCanvas(materialAsset);
            let finalImageUrl = resolved?.content || item.thumbnailUrl || '';
            if (!finalImageUrl && getMaterialLibraryPreviewUrl) {
                finalImageUrl = (await getMaterialLibraryPreviewUrl(materialAsset)) || '';
            }
            if (!finalImageUrl) return;

            const textNode = nodes.find((n) => n.id === node.id);
            const baseX = textNode?.x ?? node.x;
            const baseY = textNode?.y ?? node.y;
            const existingLeftInputCount = connections.filter((c) => {
                if (c.to !== node.id || (c.inputType && c.inputType !== 'default')) return false;
                const src = nodes.find((n) => n.id === c.from);
                return src?.type === 'input-image';
            }).length;
            const newNodeId = generateId();
            const isVideoMaterial = materialAsset.kind === 'video';
            const baseTitle = materialAsset.name.replace(/\.[^/.]+$/, '');
            setNodes((prev) => {
                const targetX = baseX - 690;
                const targetY = baseY - 32 + existingLeftInputCount * 102;
                const base = createNode(newNodeId, 'input-image', targetX, targetY, undefined, undefined, prev);
                const nextNode: CanvasNode = {
                    ...base,
                    width: isVideoMaterial ? 95 : 95,
                    height: isVideoMaterial ? 68 : 68,
                    content: finalImageUrl,
                    prompt: isVideoMaterial ? materialAsset.name : base.prompt,
                    settings: {
                        ...(base.settings || {}),
                        ...(isVideoMaterial ? { mediaType: 'video' as const } : {}),
                        ...(resolved?.settingsExtras || {}),
                        _materialLibraryPath: materialAsset.path,
                        ...(finalImageUrl.startsWith('blob:') ? { _blobUrl: finalImageUrl } : {}),
                        ...(isVideoMaterial ? { musicTitle: baseTitle } : {}),
                    },
                };
                return [...prev, nextNode];
            });
            setConnections((prev) => [
                ...prev,
                { id: generateId(), from: newNodeId, to: node.id, inputType: 'default' },
            ]);
        },
        [connections, getMaterialLibraryPreviewUrl, node.id, node.x, node.y, nodes, setConnections, setNodes],
    );

    useEffect(() => {
        const prev = Boolean(node.settings?.textNodeIsAnalyzing);
        if (prev === isAnalyzing) return;
        commitNodeSettings({ textNodeIsAnalyzing: isAnalyzing });
    }, [isAnalyzing, commitNodeSettings, node.settings?.textNodeIsAnalyzing]);

    // 从 default 端口连接的上游文字/Agent/小说节点聚合文本（与绘画节点共用 resolveGenNodeTextFromUpstream）
    const { textFromUpstreamTextNodes, upstreamTextNodeCount, connectedUpstreamTextNodes, connectedAgentNodes } =
        useMemo(() => {
            const { textNodes, agentNodes } = collectDirectUpstreamTextAndAgentNodes(
                node.id,
                connections,
                nodes,
            );
            const merged = resolveGenNodeTextFromUpstream({
                nodeId: node.id,
                connections,
                nodes,
            }).trim();
            return {
                textFromUpstreamTextNodes: merged || null,
                upstreamTextNodeCount: textNodes.length + agentNodes.length,
                connectedUpstreamTextNodes: textNodes,
                connectedAgentNodes: agentNodes,
            };
        }, [connections, nodes, node.id]);
    const textFromUpstreamRef = useRef(textFromUpstreamTextNodes);
    textFromUpstreamRef.current = textFromUpstreamTextNodes;

    const handleRemoveUpstreamNode = useCallback(
        (sourceNodeId: string, e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const id = String(sourceNodeId || '').trim();
            if (!id || !setConnections) return;
            setConnections((prev) =>
                prev.filter((conn) => !(conn.to === node.id && conn.from === id)),
            );
        },
        [node.id, setConnections],
    );

    const setComposerOpen = useCallback(
        (open: boolean) => {
            if (isComposerOpenRef.current === open) {
                if (open) setGenPromptPanelOpen(node.id, true);
                return;
            }
            isComposerOpenRef.current = open;
            if (!open) {
                flushGenNodePromptEditor(node.id);
            }
            setIsComposerOpen(open);
            setGenPromptPanelOpen(node.id, open);
            commitNodeSettings({ textNodeComposerOpen: open });
            if (!open) {
                setActiveDropdown((prev) => (prev?.nodeId === node.id ? null : prev));
            }
        },
        [commitNodeSettings, node.id, setActiveDropdown]
    );

    const [composerBodyReady, setComposerBodyReady] = useState(false);
    useEffect(() => {
        if (!isComposerOpen) {
            setComposerBodyReady(false);
            return;
        }
        let cancelled = false;
        void yieldToMain().then(() => {
            if (!cancelled) setComposerBodyReady(true);
        });
        return () => {
            cancelled = true;
        };
    }, [isComposerOpen]);

    useEffect(() => {
        return () => {
            setGenPromptPanelOpen(node.id, false);
        };
    }, [node.id]);

    /** 单击/双击交互：在点击当下置顶节点（z-index），与绘画节点一致 */
    const restoreTextNodeCanvasSelection = useCallback(() => {
        // 打开编辑/提示词：强制单选以抬升 z-index；拖拽层勿调用（否则框选多选会被拆掉）
        selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds, 500, {
            forceSingle: true,
        });
    }, [node.id, setSelectedNodeId, setSelectedNodeIds]);

    const clearTextBodyPointerListeners = useCallback(() => {
        const listeners = textBodyPointerListenersRef.current;
        if (!listeners) return;
        window.removeEventListener('pointermove', listeners.move);
        window.removeEventListener('pointerup', listeners.up);
        window.removeEventListener('pointercancel', listeners.up);
        window.removeEventListener('mousemove', listeners.move);
        window.removeEventListener('mouseup', listeners.up);
        textBodyPointerListenersRef.current = null;
        textBodyPointerRef.current = null;
    }, []);

    const openComposerPanel = useCallback(() => {
        if (textEditInitPendingRef.current || isTextEditingRef.current) return;
        restoreTextNodeCanvasSelection();
        lockTextNodeComposerPageScroll();
        const focusToken = composerFocusTokenRef.current + 1;
        composerFocusTokenRef.current = focusToken;
        setComposerOpen(true);
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                lockTextNodeComposerPageScroll();
                if (composerFocusTokenRef.current !== focusToken) return;
                if (textEditInitPendingRef.current || isTextEditingRef.current) return;
                focusGenPromptEditorAtEnd(node.id);
            });
        });
    }, [restoreTextNodeCanvasSelection, setComposerOpen]);

    useEffect(() => {
        if (!isComposerOpen) return;
        const onDocPointerDown = (evt: PointerEvent) => {
            const target = evt.target as HTMLElement | null;
            if (!target) return;
            if (isPromptComposerPopupEventTarget(target)) return;
            if (textNodeRootRef.current?.contains(target)) return;
            if (isAssetAtMentionFloatingTarget(target) || isGenPromptRefFloatingTarget(target)) return;
            if (
                target.closest('.node-dropdown-menu') ||
                target.closest('.node-dropdown-button') ||
                target.closest('[data-model-select-area]') ||
                target.closest('[data-text-node-external-composer]')
            ) {
                return;
            }
            setComposerOpen(false);
        };
        window.addEventListener('pointerdown', onDocPointerDown, true);
        return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
    }, [isComposerOpen, setComposerOpen]);

    // 切换至其它节点时收起提示词面板。选中本身不打开，避免 Alt 复制后副本自动弹出。
    useEffect(() => {
        if (selectedNodeId !== node.id && isComposerOpen) {
            setComposerOpen(false);
        }
    }, [selectedNodeId, node.id, isComposerOpen, setComposerOpen]);

    useEffect(
        () => () => {
            clearTextBodyPointerListeners();
        },
        [clearTextBodyPointerListeners]
    );

    const localDisplayText = readTextNodeLocalDisplayText(
        node.settings as Record<string, unknown> | undefined,
    );
    const ownStoredText = ((node.settings?.text as string) || node.prompt || '');
    const isUpstreamTextLocked = isTextNodeUpstreamBodyLocked({
        hasUpstreamText: Boolean(textFromUpstreamTextNodes),
        aiGenerated: node.settings?.aiGenerated === true,
        showUpstreamPreview: showUpstreamTextPreview,
    });

    useEffect(() => {
        if (!textFromUpstreamTextNodes) {
            setShowUpstreamTextPreview(false);
        }
    }, [textFromUpstreamTextNodes]);
    const showTextDragOverlay = !isTextEditing;
    const textNodeUserFormatted = Boolean(node.settings?.textNodeUserFormatted);
    const isImageInfoJsonNode = Boolean(node.settings?.imageInfoJson);
    const imageInfoJsonHiddenPrompt = String(
        (node.settings?.hiddenPromptTemplate as string | undefined) || '',
    ).trim();
    const showImageInfoJsonPromptPreview =
        isImageInfoJsonNode &&
        showImageInfoJsonPreview &&
        !isAnalyzing &&
        node.settings?.aiGenerated !== true &&
        imageInfoJsonHiddenPrompt.length > 0;
    const textNodeFontSize = normalizeTextNodeFontSize(node.settings?.textNodeFontSize);
    const textNodeBodyFontClass = textNodeBaseFontClass(textNodeFontSize);
    const useMarkdownPreview = !isAnalyzing && !isImageInfoJsonNode;
    // qiaodomayi 始终在富文本编辑面中处理选区；即使当前内容尚未包含 Markdown，
    // 也不能退回 textarea，否则工具栏无法准确反映选中的粗体、斜体和列表状态。
    const useRichTextEditor = !isAnalyzing && !isUpstreamTextLocked;
    const displayedTextValueRaw = useMemo(
        () => {
            if (showImageInfoJsonPromptPreview) return imageInfoJsonHiddenPrompt;
            return resolveTextNodeDisplayedBodyText({
                isAnalyzing,
                streamingContent: '',
                aiGenerated: node.settings?.aiGenerated === true,
                ownText: ownStoredText,
                localDisplayText,
                upstreamText: textFromUpstreamTextNodes,
                showUpstreamPreview: showUpstreamTextPreview,
            });
        },
        [
            showImageInfoJsonPromptPreview,
            imageInfoJsonHiddenPrompt,
            isAnalyzing,
            node.settings?.aiGenerated,
            ownStoredText,
            localDisplayText,
            textFromUpstreamTextNodes,
            showUpstreamTextPreview,
        ],
    );
    // 非流式态 normalize 成本较高（逐行正则），正文/连接未变时跳过
    const displayedTextValue = useMemo(
        () =>
            isAnalyzing
                ? displayedTextValueRaw
                : finalizeTextNodeStorageText(displayedTextValueRaw),
        [isAnalyzing, displayedTextValueRaw],
    );
    const agentTypeToken = node.settings?._agentTypeToken;
    const agentTypeSource = String(node.settings?.text || node.prompt || node.content || '');
    const [agentTypedText, setAgentTypedText] = useState<string | null>(null);
    useEffect(() => {
        const token = Number(agentTypeToken || 0);
        const full = agentTypeSource;
        // token 会随项目保存；只对刚写入的内容播放打字效果，重新打开项目时直接显示全文。
        if (!token || Date.now() - token > 5000 || !full.trim() || isTextEditing) {
            setAgentTypedText(null);
            return;
        }
        let index = 0;
        const step = Math.max(1, Math.ceil(full.length / 48));
        setAgentTypedText('');
        const timer = window.setInterval(() => {
            index = Math.min(full.length, index + step);
            setAgentTypedText(full.slice(0, index));
            if (index >= full.length) {
                window.clearInterval(timer);
                setAgentTypedText(null);
            }
        }, 32);
        return () => window.clearInterval(timer);
    }, [agentTypeToken, agentTypeSource, isTextEditing]);
    const textNodeBodyDisplayValue = agentTypedText ?? displayedTextValue;
    const autoTextHeight = node.settings?.textNodeAutoHeight === true;
    useLayoutEffect(() => {
        // 只测量自然内容高度；生成期间不向画布提交中间尺寸。
        if (!autoTextHeight || isAnalyzing || isFullscreenEditing) return;
        const content = isTextEditing
            ? textNodeRichEditorRef.current
            : textNodePreviewRef.current?.firstElementChild as HTMLElement | null;
        if (!content) return;
        let frame = 0;
        const measure = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const latest = nodeRef.current;
                if (!content.isConnected || latest.settings?.textNodeAutoHeight !== true) return;
                const shell = content.closest<HTMLElement>('.node-wrapper');
                const width = Number(latest.settings?.hasCustomSize ? latest.settings.savedNodeWidth ?? latest.width : latest.width);
                if (shell && Math.abs(shell.offsetWidth - width) > 1) return;
                const height = Math.max(250, Math.min(600, Math.ceil(content.offsetHeight + 24)));
                if (Math.abs(height - latest.height) < 1 && Number(latest.settings?.savedNodeHeight ?? height) === height) return;
                // 节点壳与连线命中也读取 savedNodeHeight，必须一起提交。
                const settings = { ...(nodeSettingsRef.current || latest.settings), savedNodeHeight: height };
                nodeSettingsRef.current = settings;
                nodeRef.current = { ...latest, height, settings };
                updateNode(node.id, { height, settings });
            });
        };
        const observer = new ResizeObserver(measure);
        observer.observe(content);
        measure();
        return () => { observer.disconnect(); cancelAnimationFrame(frame); };
    }, [autoTextHeight, isAnalyzing, isFullscreenEditing, isTextEditing, node.id, updateNode]);
    const enterTextEditMode = useCallback(
        (clientX: number, clientY: number) => {
            if (isTextEditing || isTextEditingRef.current) return;
            if (isAnalyzing || isTextNodeUpstreamBodyLocked({
                hasUpstreamText: Boolean(textFromUpstreamTextNodes),
                aiGenerated: node.settings?.aiGenerated === true,
                showUpstreamPreview: showUpstreamTextPreview,
            })) {
                if (!isAnalyzing && textFromUpstreamTextNodes && !node.settings?.aiGenerated) {
                    toastInfo('正文由上游节点提供，点击眼睛查看后可编辑、复制');
                }
                return;
            }
            isTextEditingRef.current = true;
            composerFocusTokenRef.current += 1;
            getGenNodePromptEditorElement(node.id)?.blur();
            editInitTextRef.current = displayedTextValue;
            setPlainTextEditDraft(displayedTextValue);
            editInitMarkdownRef.current = useRichTextEditor;
            const preview = textNodePreviewRef.current;
            pendingPreviewScrollRestoreRef.current = null;
            pendingTextEditScrollRef.current = preview
                ? { scrollTop: preview.scrollTop, scrollLeft: preview.scrollLeft }
                : null;
            pendingTextDoubleClickViewportRef.current = { clientX, clientY };
            textEditInitPendingRef.current = true;
            // 双击第一下可能已触发节点拖拽并挂上 canvas-interacting（Electron 下会阻断输入）
            // 强制重置引用计数并移除 class，确保文本编辑可正常获得输入焦点
            resetCanvasInteracting();
            // 先只切编辑态，提示词/选中延后到微任务：避免首帧编辑器被父树重挂，光标要切走再切回才出现
            setIsTextEditing(true);
            queueMicrotask(() => {
                if (!isTextEditingRef.current) return;
                setComposerOpen(true);
                restoreTextNodeCanvasSelection();
            });
        },
        [isAnalyzing, isTextEditing, node.settings?.aiGenerated, restoreTextNodeCanvasSelection, setComposerOpen, showUpstreamTextPreview, textFromUpstreamTextNodes, displayedTextValue, useRichTextEditor]
    );

    const revealInlineEditorCaret = useCallback(() => {
        if (useRichTextEditor) {
            const editor = textNodeRichEditorRef.current;
            if (!editor?.isConnected) return false;
            const pending = pendingTextDoubleClickViewportRef.current;
            if (pending) {
                placeCaretInTextNodeRichEditor(
                    editor,
                    pending.clientX,
                    pending.clientY,
                    pendingTextEditScrollRef.current ?? undefined,
                );
            } else {
                ensureTextNodeEditorHasVisibleCaret(editor);
            }
            const sel = window.getSelection();
            if (sel?.rangeCount && editor.contains(sel.anchorNode)) {
                pendingTextDoubleClickViewportRef.current = null;
                pendingTextEditScrollRef.current = null;
                return true;
            }
            return false;
        }
        const textarea = textNodePlainTextareaRef.current;
        if (!textarea?.isConnected) return false;
        const pending = pendingTextDoubleClickViewportRef.current;
        if (pending) {
            if (!tryPlaceCaretInTextareaFromPoint(
                textarea,
                pending.clientX,
                pending.clientY,
                pendingTextEditScrollRef.current ?? undefined,
            )) {
                focusTextareaAtEnd(textarea);
            }
        } else {
            focusTextareaAtEnd(textarea);
        }
        pendingTextDoubleClickViewportRef.current = null;
        pendingTextEditScrollRef.current = null;
        return true;
    }, [useRichTextEditor]);

    useLayoutEffect(() => {
        if (!isTextEditing || isAnalyzing || isUpstreamTextLocked) return;
        revealInlineEditorCaret();
        let inner = 0;
        const outer = requestAnimationFrame(() => {
            revealInlineEditorCaret();
            inner = requestAnimationFrame(() => {
                revealInlineEditorCaret();
            });
        });
        return () => {
            cancelAnimationFrame(outer);
            cancelAnimationFrame(inner);
        };
    }, [isTextEditing, isAnalyzing, isUpstreamTextLocked, revealInlineEditorCaret]);

    const handleTextDragOverlayPointerDown = useCallback(
        (e: React.PointerEvent | React.MouseEvent) => {
            if (e.button !== 0) return;
            // 按下即选中，但不要 forceSingle：框选多选中拖节点应整组移动。
            // 单击开提示词由 pointerup → openComposerPanel 再 forceSingle。
            selectCanvasNodeForInteraction(node.id, setSelectedNodeId, setSelectedNodeIds);
            const now = Date.now();
            const prev = textDragOverlayLastDownRef.current;
            if (
                prev &&
                now - prev.t <= TEXT_NODE_DOUBLE_CLICK_MS &&
                Math.abs(e.clientX - prev.x) <= TEXT_NODE_DOUBLE_CLICK_PX &&
                Math.abs(e.clientY - prev.y) <= TEXT_NODE_DOUBLE_CLICK_PX
            ) {
                textDragOverlayLastDownRef.current = null;
                clearTextBodyPointerListeners();
                e.stopPropagation();
                e.preventDefault();
                window.dispatchEvent(
                    new MouseEvent('mouseup', {
                        bubbles: true,
                        cancelable: true,
                        view: window,
                        clientX: e.clientX,
                        clientY: e.clientY,
                        button: 0,
                    })
                );
                enterTextEditMode(e.clientX, e.clientY);
                return;
            }
            textDragOverlayLastDownRef.current = { t: now, x: e.clientX, y: e.clientY };
            window.getSelection()?.removeAllRanges();

            clearTextBodyPointerListeners();
            textBodyPointerRef.current = { x: e.clientX, y: e.clientY };
            const onMove = (ev: MouseEvent | PointerEvent) => {
                const start = textBodyPointerRef.current;
                if (!start) return;
                if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > TEXT_NODE_BODY_CLICK_PX) {
                    textBodyPointerRef.current = null;
                }
            };
            const onUp = (ev: MouseEvent | PointerEvent) => {
                const start = textBodyPointerRef.current;
                clearTextBodyPointerListeners();
                if (!start) return;
                if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > TEXT_NODE_BODY_CLICK_PX) return;
                openComposerPanel();
            };
            textBodyPointerListenersRef.current = { move: onMove, up: onUp };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
        },
        [clearTextBodyPointerListeners, enterTextEditMode, node.id, openComposerPanel, setSelectedNodeId, setSelectedNodeIds]
    );

    const persistTextValue = useCallback(
        (nextText: string, markAiGenerated = false, userFormatted?: boolean) => {
            const persistLocalDisplay = shouldPersistTextNodeAsLocalDisplay({
                hasUpstreamText: Boolean(textFromUpstreamRef.current),
                aiGenerated: nodeSettingsRef.current?.aiGenerated === true,
                markAiGenerated,
            });
            if (persistLocalDisplay) {
                const nextSettings = {
                    ...(nodeSettingsRef.current || {}),
                    textNodeDisplayText: nextText.trim() ? nextText : undefined,
                    ...(userFormatted !== undefined ? { textNodeUserFormatted: userFormatted } : {}),
                };
                nodeSettingsRef.current = nextSettings;
                updateNode(node.id, { settings: nextSettings });
                return;
            }
            const nextSettings = {
                ...(nodeSettingsRef.current || {}),
                text: nextText,
                aiGenerated: markAiGenerated,
                textNodeDisplayText: undefined,
                ...(userFormatted !== undefined ? { textNodeUserFormatted: userFormatted } : {}),
            };
            nodeSettingsRef.current = nextSettings;
            updateNode(node.id, {
                settings: nextSettings,
                prompt: nextText,
                content: nextText,
            });
        },
        [node.id, updateNode]
    );

    // 仅当正文被上游锁住时才退出编辑。没有上游的普通节点双击进编辑也会触发
    // persistTextValue 换引用，旧条件把「无上游 + 正在编辑」误判成过期态，会立刻踢出编辑。
    useEffect(() => {
        const hasUpstream = Boolean(textFromUpstreamTextNodes);
        const nowLocked = isTextNodeUpstreamBodyLocked({
            hasUpstreamText: hasUpstream,
            aiGenerated: node.settings?.aiGenerated === true,
            showUpstreamPreview: showUpstreamTextPreview,
        });
        if (isTextEditingRef.current && nowLocked) {
            const rich = textNodeRichEditorRef.current;
            const plain = textNodePlainTextareaRef.current;
            const live = rich
                ? serializeTextNodeRichEditor(rich)
                : plain?.value ?? editInitTextRef.current;
            const next = finalizeTextNodeStorageText(live);
            if (next.trim()) {
                persistTextValue(next, false, textNodeHasInlineMarkdown(next));
            }
            isTextEditingRef.current = false;
            setIsTextEditing(false);
            return;
        }
        if (!hasUpstream) {
            // 上游消失：把遗留的本地显示稿写回正文
            const leftoverDisplay = readTextNodeLocalDisplayText(
                nodeSettingsRef.current as Record<string, unknown> | undefined,
            );
            if (!leftoverDisplay.trim()) return;
            persistTextValue(
                leftoverDisplay,
                false,
                Boolean(nodeSettingsRef.current?.textNodeUserFormatted),
            );
        }
    }, [node.settings?.aiGenerated, persistTextValue, showUpstreamTextPreview, textFromUpstreamTextNodes]);

    const attachTextNodeRichEditor = useCallback(
        (editor: HTMLDivElement | null) => {
            textNodeRichEditorRef.current = editor;
            if (!editor) return;
            const hasNestedShell = Boolean(editor.querySelector(':scope > .text-node-rich-root'));
            const shouldInit = textEditInitPendingRef.current || !editor.childElementCount || hasNestedShell;
            if (!shouldInit) return;
            textEditInitPendingRef.current = false;
            initTextNodeEditorContent(
                editor,
                editInitTextRef.current,
                isDark,
                true
            );
            revealInlineEditorCaret();
        },
        [isDark, revealInlineEditorCaret]
    );

    const attachTextNodePlainTextarea = useCallback((textarea: HTMLTextAreaElement | null) => {
        textNodePlainTextareaRef.current = textarea;
        if (!textarea || !textEditInitPendingRef.current) return;
        textEditInitPendingRef.current = false;
        revealInlineEditorCaret();
    }, [revealInlineEditorCaret]);

    const captureEditorScrollForPreviewRestore = useCallback(() => {
        const editor = textNodeRichEditorRef.current ?? textNodePlainTextareaRef.current;
        if (!editor) return;
        const host = getTextNodeEditorScrollHost(editor);
        pendingPreviewScrollRestoreRef.current = {
            scrollTop: host.scrollTop,
            scrollLeft: host.scrollLeft,
        };
    }, []);

    const attachTextNodePreview = useCallback((el: HTMLDivElement | null) => {
        textNodePreviewRef.current = el;
        if (!el) return;
        const scroll = pendingPreviewScrollRestoreRef.current;
        if (!scroll) return;
        el.scrollTop = scroll.scrollTop;
        el.scrollLeft = scroll.scrollLeft;
        // 双 rAF：兼容 Strict Mode 同步卸载/挂载，避免第一次 attach 清掉 pending 后第二次挂到顶部
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (pendingPreviewScrollRestoreRef.current === scroll) {
                    pendingPreviewScrollRestoreRef.current = null;
                }
            });
        });
    }, []);

    const exitPlainTextEdit = useCallback(
        (value: string) => {
            const next = finalizeTextNodeStorageText(value);
            editInitTextRef.current = next;
            captureEditorScrollForPreviewRestore();
            if (next !== displayedTextValueRaw) {
                persistTextValue(next, false, false);
            }
            isTextEditingRef.current = false;
            setIsTextEditing(false);
        },
        [captureEditorScrollForPreviewRestore, displayedTextValueRaw, persistTextValue]
    );

    const attachFullscreenRichEditor = useCallback(
        (editor: HTMLDivElement | null) => {
            fullscreenRichEditorRef.current = editor;
            if (!editor) return;
            const shouldInit = fullscreenEditInitPendingRef.current || !editor.innerHTML.trim();
            if (!shouldInit) return;
            const initText = fullscreenEditInitPendingRef.current ? editInitTextRef.current : displayedTextValue;
            fullscreenEditInitPendingRef.current = false;
            const useMd = !isImageInfoJsonNode && !isAnalyzing;
            initTextNodeEditorContent(editor, initText, isDark, useMd);
            stripTextNodeEditorLeadingChrome(editor);
            const caretOffset = fullscreenCaretTextOffsetRef.current;
            if (caretOffset != null) {
                fullscreenCaretTextOffsetRef.current = null;
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        setTextNodeEditorCaretTextOffset(editor, caretOffset);
                        stripTextNodeEditorLeadingChrome(editor);
                        const scroller = editor.closest('[data-scrollable="true"]');
                        if (scroller) scroller.scrollTop = 0;
                    });
                });
                return;
            }
            editor.focus();
            stripTextNodeEditorLeadingChrome(editor);
        },
        [displayedTextValue, isAnalyzing, isDark, isImageInfoJsonNode]
    );

    const updateComposerDraft = useCallback(
        (next: string) => {
            setComposerDraft(next);
            composerDraftRef.current = next;
            if (composerDraftTimerRef.current !== null) {
                window.clearTimeout(composerDraftTimerRef.current);
            }
            composerDraftTimerRef.current = window.setTimeout(() => {
                composerDraftTimerRef.current = null;
                commitNodeSettings({ textNodeDraftPrompt: next });
            }, 300);
        },
        [commitNodeSettings]
    );

    const finishCloseTextFullscreen = useCallback(() => {
        setIsFullscreenEditing(false);
        setTextFsPhase('enter');
        setTextFsOn(false);
        setTextFsDest(null);
        textFsOriginRef.current = null;
        queueMicrotask(() => {
            updateNode(node.id, {
                settings: { ...(nodeSettingsRef.current || {}), textNodeFullscreen: false },
            });
        });
        requestAnimationFrame(() => {
            restoreTextNodeCanvasSelection();
        });
    }, [node.id, restoreTextNodeCanvasSelection, updateNode]);

    const handleToggleFullscreen = useCallback(() => {
        const next = !isFullscreenEditing;
        const currentBodyText = isAnalyzing ? textStream.getSnapshot().text : displayedTextValue;
        if (next) {
            fullscreenEditInitPendingRef.current = true;
            restoreTextNodeCanvasSelection();
            let caretOffset: number | null = null;
            if (isTextEditing) {
                if (useRichTextEditor && textNodeRichEditorRef.current) {
                    const editor = textNodeRichEditorRef.current;
                    caretOffset = getTextNodeEditorCaretTextOffset(editor);
                    editInitTextRef.current = normalizeTextNodeDuplicateLines(
                        serializeTextNodeRichEditor(editor)
                    );
                    editInitMarkdownRef.current = true;
                    nodeSettingsRef.current = {
                        ...(nodeSettingsRef.current || {}),
                        text: editInitTextRef.current,
                        textNodeUserFormatted: true,
                    };
                } else if (textNodePlainTextareaRef.current) {
                    const textarea = textNodePlainTextareaRef.current;
                    caretOffset = textarea.selectionStart ?? 0;
                    editInitTextRef.current = normalizeTextNodeDuplicateLines(textarea.value);
                    editInitMarkdownRef.current = false;
                    nodeSettingsRef.current = {
                        ...(nodeSettingsRef.current || {}),
                        text: editInitTextRef.current,
                        textNodeUserFormatted: false,
                    };
                } else {
                    editInitTextRef.current = currentBodyText || '';
                    editInitMarkdownRef.current = textNodeUserFormatted && !isAnalyzing;
                }
                setIsTextEditing(false);
            } else {
                editInitTextRef.current = currentBodyText || '';
                editInitMarkdownRef.current = textNodeUserFormatted && !isAnalyzing;
            }
            // 对齐 Word：进入全屏编辑时光标统一落在正文最前面
            void caretOffset;
            fullscreenCaretTextOffsetRef.current = 0;
            textFsCloseGenRef.current += 1;
            const origin = readTextNodeFullscreenOrigin(contentAreaRef.current);
            textFsOriginRef.current = origin;
            const shell = contentAreaRef.current?.closest('.node-wrapper');
            textFsSurfaceRef.current = shell ? window.getComputedStyle(shell).backgroundColor : '';
            setTextFsDest(textNodeFullscreenDestRect());
            setTextFsPhase(origin ? 'enter' : 'show');
            setTextFsOn(!origin);
            setIsFullscreenEditing(true);
            // 动画结束后再写回节点，避免展开过程中触发整个画布重渲染
            window.setTimeout(() => {
                updateNode(node.id, {
                    settings: { ...(nodeSettingsRef.current || {}), textNodeFullscreen: true },
                });
            }, origin ? textFsEnterMs + 32 : 0);
            return;
        }
        if (textFsPhase === 'exit') return;
        const editor = fullscreenRichEditorRef.current;
        let persistFullscreenText = () => {};
        if (editor) {
            const serialized = normalizeTextNodeDuplicateLines(serializeTextNodeRichEditor(editor));
            editInitTextRef.current = serialized;
            const markdown = editInitMarkdownRef.current || textNodeUserFormatted;
            // 收起动画期间不写节点，结束后再保存，避免动画中途重渲染画布
            persistFullscreenText = () => persistTextValue(serialized, false, markdown);
        }
        const origin =
            readTextNodeFullscreenOrigin(contentAreaRef.current) ?? textFsOriginRef.current;
        textFsOriginRef.current = origin;
        installTextNodeFullscreenExitShield(origin ? textFsExitMs + 48 : 80);
        restoreTextNodeCanvasSelection();
        const closeGen = ++textFsCloseGenRef.current;
        if (!origin) {
            persistFullscreenText();
            finishCloseTextFullscreen();
            return;
        }
        setTextFsPhase('exit');
        setTextFsOn(false);
        window.setTimeout(() => {
            persistFullscreenText();
            if (textFsCloseGenRef.current !== closeGen) return;
            finishCloseTextFullscreen();
        }, textFsExitMs + 48);
    }, [
        displayedTextValue,
        finishCloseTextFullscreen,
        textStream,
        isAnalyzing,
        isFullscreenEditing,
        isTextEditing,
        node.id,
        persistTextValue,
        restoreTextNodeCanvasSelection,
        textFsPhase,
        textFsExitMs,
        textFsEnterMs,
        textNodeUserFormatted,
        updateNode,
        useRichTextEditor,
    ]);

    useLayoutEffect(() => {
        if (!isFullscreenEditing || textFsPhase !== 'enter' || !textFsOriginRef.current) return undefined;
        setTextFsDest(textNodeFullscreenDestRect());
        let timer: number | undefined;
        // 先绘制节点原位，再展开，避免首帧直接跳到放大尺寸。
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                setTextFsOn(true);
                timer = window.setTimeout(() => setTextFsPhase('show'), textFsEnterMs);
            });
        });
        return () => {
            cancelAnimationFrame(frame);
            window.clearTimeout(timer);
        };
    }, [isFullscreenEditing, textFsPhase, textFsEnterMs]);

    useEffect(() => {
        if (!isFullscreenEditing) return;
        const resize = () => setTextFsDest(textNodeFullscreenDestRect());
        window.addEventListener('resize', resize);
        return () => window.removeEventListener('resize', resize);
    }, [isFullscreenEditing]);

    useEffect(() => {
        if (!isFullscreenEditing || isAnalyzing || isUpstreamTextLocked) return;
        if (fullscreenCaretTextOffsetRef.current != null) return;
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                fullscreenRichEditorRef.current?.focus();
            });
        });
    }, [isFullscreenEditing, isAnalyzing, isUpstreamTextLocked]);

    const handleCopyText = useCallback(() => {
        const editor = isFullscreenEditing ? fullscreenRichEditorRef.current : textNodeRichEditorRef.current;
        if (editor && !isAnalyzing) {
            void navigator.clipboard?.writeText(serializeTextNodeRichEditor(editor));
            return;
        }
        const text =
            (isAnalyzing ? (showImageInfoJsonPromptPreview ? imageInfoJsonHiddenPrompt : textStream.getSnapshot().text) : '') ||
            textNodeBodyDisplayValue ||
            displayedTextValue ||
            localDisplayText ||
            (node.settings?.text as string) ||
            node.prompt ||
            '';
        if (!text) return;
        void navigator.clipboard?.writeText(text);
    }, [displayedTextValue, localDisplayText, node.prompt, node.settings?.text, textNodeBodyDisplayValue, isAnalyzing, isFullscreenEditing, showImageInfoJsonPromptPreview, imageInfoJsonHiddenPrompt, textStream]);

    useEffect(() => {
        if (!showUpstreamTextPreview || isTextEditing || isAnalyzing) return;
        if (selectedNodeId !== node.id) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c')) return;
            if (window.getSelection()?.toString().trim()) return;
            const target = e.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === 'INPUT' ||
                    target.tagName === 'TEXTAREA' ||
                    target.isContentEditable)
            ) {
                return;
            }
            const text = (textNodeBodyDisplayValue || '').trim();
            if (!text) return;
            e.preventDefault();
            e.stopPropagation();
            void navigator.clipboard?.writeText(text);
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [
        isAnalyzing,
        isTextEditing,
        node.id,
        selectedNodeId,
        showUpstreamTextPreview,
        textNodeBodyDisplayValue,
    ]);

    const handleBackgroundColorChange = useCallback(
        (color: string) => {
            setActiveDropdown((prev) => (prev?.nodeId === node.id ? null : prev));
            const nextSettings = {
                ...(nodeSettingsRef.current || {}),
                textNodeBackgroundColor: color || undefined,
            };
            nodeSettingsRef.current = nextSettings;
            updateNode(node.id, { settings: nextSettings });
        },
        [node.id, setActiveDropdown, updateNode]
    );

    const schedulePersistFromEditor = useCallback(
        (userFormatted = true, editorOverride?: HTMLElement | null) => {
            queueMicrotask(() => {
                const editor = editorOverride ?? textNodeRichEditorRef.current;
                if (!editor) return;
                const serialized = finalizeTextNodeStorageText(serializeTextNodeRichEditor(editor));
                const previous = String(
                    nodeSettingsRef.current?.textNodeDisplayText
                    ?? nodeSettingsRef.current?.text
                    ?? nodeRef.current?.prompt
                    ?? '',
                );
                const next = stabilizeTextNodeToolbarSerialization(serialized, previous);
                if (next !== serialized) {
                    const caret = getTextNodeEditorCaretTextOffset(editor);
                    initTextNodeEditorContent(editor, next, isDark, true);
                    setTextNodeEditorCaretTextOffset(editor, Math.min(caret, editor.innerText.length));
                }
                const liveSelection = window.getSelection();
                if (liveSelection?.rangeCount && editor.contains(liveSelection.anchorNode)) {
                    savedEditorSelectionRef.current = liveSelection.getRangeAt(0).cloneRange();
                    setTextToolbarState(readTextNodeToolbarState(editor, liveSelection));
                }
                editInitTextRef.current = next;
                const usesInlineMarkdown = textNodeHasInlineMarkdown(next);
                editInitMarkdownRef.current = usesInlineMarkdown;
                persistTextValue(next, false, usesInlineMarkdown);
            });
        },
        [isDark, persistTextValue]
    );

    const applyNodeFontSize = useCallback(
        (size: TextNodeFontSize) => {
            let liveText = displayedTextValueRaw || '';
            if (isFullscreenEditing && fullscreenRichEditorRef.current) {
                liveText = serializeTextNodeRichEditor(fullscreenRichEditorRef.current);
            } else if (isTextEditing && textNodeRichEditorRef.current) {
                liveText = serializeTextNodeRichEditor(textNodeRichEditorRef.current);
            } else if (isTextEditing && textNodePlainTextareaRef.current) {
                liveText = textNodePlainTextareaRef.current.value;
            }
            const cleanedText = finalizeTextNodeStorageText(liveText);
            const usesInlineMarkdown = textNodeHasInlineMarkdown(cleanedText);
            if (isTextEditing && usesInlineMarkdown !== textNodeUserFormatted) {
                editInitTextRef.current = cleanedText;
                editInitMarkdownRef.current = usesInlineMarkdown;
                setPlainTextEditDraft(cleanedText);
                textEditInitPendingRef.current = true;
            }
            const persistLocalDisplay = shouldPersistTextNodeAsLocalDisplay({
                hasUpstreamText: Boolean(textFromUpstreamRef.current),
                aiGenerated: nodeSettingsRef.current?.aiGenerated === true,
            });
            if (persistLocalDisplay) {
                const nextSettings = {
                    ...(nodeSettingsRef.current || {}),
                    textNodeDisplayText: cleanedText.trim() ? cleanedText : undefined,
                    textNodeFontSize: size,
                    textNodeUserFormatted: usesInlineMarkdown,
                };
                nodeSettingsRef.current = nextSettings;
                updateNode(node.id, { settings: nextSettings });
                return;
            }
            updateNode(node.id, {
                settings: {
                    ...(nodeSettingsRef.current || {}),
                    text: cleanedText,
                    textNodeDisplayText: undefined,
                    textNodeFontSize: size,
                    textNodeUserFormatted: usesInlineMarkdown,
                },
                prompt: cleanedText,
                content: cleanedText,
            });
        },
        [displayedTextValueRaw, isFullscreenEditing, isTextEditing, node.id, textNodeUserFormatted, updateNode]
    );

    const applyMarkdownAction = useCallback(
        (action: TextToolbarAction) => {
            if (isUpstreamTextLocked || isAnalyzing) return;
            if (action === 'sizeSmall' || action === 'sizeMedium' || action === 'sizeLarge') {
                const size: TextNodeFontSize =
                    action === 'sizeSmall' ? 'sm' : action === 'sizeLarge' ? 'lg' : 'md';
                applyNodeFontSize(size);
                return;
            }
            const richEditor =
                isFullscreenEditing && fullscreenRichEditorRef.current
                    ? fullscreenRichEditorRef.current
                    : isTextEditing && textNodeRichEditorRef.current
                        ? textNodeRichEditorRef.current
                        : null;
            if (richEditor) {
                const selectionBeforeAction = window.getSelection();
                const liveRange = selectionBeforeAction?.rangeCount &&
                    richEditor.contains(selectionBeforeAction.anchorNode) &&
                    richEditor.contains(selectionBeforeAction.focusNode)
                    ? selectionBeforeAction.getRangeAt(0).cloneRange()
                    : savedEditorSelectionRef.current;
                applyRichEditorMarkdownAction(richEditor, action, liveRange, isDark);
                const liveSelection = window.getSelection();
                if (liveSelection?.rangeCount && richEditor.contains(liveSelection.anchorNode)) {
                    savedEditorSelectionRef.current = liveSelection.getRangeAt(0).cloneRange();
                    setTextToolbarState(readTextNodeToolbarState(richEditor, liveSelection));
                }
                schedulePersistFromEditor(true, richEditor);
                requestAnimationFrame(() => {
                    setTextToolbarState(readTextNodeToolbarState(richEditor, window.getSelection()));
                });
                return;
            }

            const plainEditor = isTextEditing ? textNodePlainTextareaRef.current : null;
            const sourceText = plainEditor?.value ?? displayedTextValueRaw ?? '';
            const selectionStart = plainEditor?.selectionStart ?? 0;
            const selectionEnd = plainEditor?.selectionEnd ?? sourceText.length;
            const nextText = applyTextToolbarActionToPlainValue(
                sourceText,
                selectionStart,
                selectionEnd,
                action
            );
            editInitTextRef.current = nextText;
            editInitMarkdownRef.current = true;
            textEditInitPendingRef.current = true;
            setPlainTextEditDraft(nextText);
            persistTextValue(nextText, false, textNodeHasInlineMarkdown(nextText));
            setTextToolbarState(readPlainTextToolbarState(nextText));
        },
        [
            applyNodeFontSize,
            displayedTextValueRaw,
            isAnalyzing,
            isDark,
            isFullscreenEditing,
            isTextEditing,
            isUpstreamTextLocked,
            persistTextValue,
            schedulePersistFromEditor,
        ]
    );

    // 文本区滚轮：capture 阶段优先于画布缩放；非编辑态滚动预览层，编辑态滚动对应编辑器
    useEffect(() => {
        const area = contentAreaRef.current;
        if (!area) return;

        const handleWheel = (e: WheelEvent) => {
            const editorOrPreview = isTextEditing
                ? textNodeRichEditorRef.current ?? textNodePlainTextareaRef.current
                : textNodePreviewRef.current;
            const scrollEl = editorOrPreview ? getTextNodeEditorScrollHost(editorOrPreview) : null;
            if (!scrollEl || scrollEl.scrollHeight <= scrollEl.clientHeight + 1) return;
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
            scrollEl.scrollTop = Math.max(0, Math.min(maxScroll, scrollEl.scrollTop + e.deltaY));
        };

        area.addEventListener('wheel', handleWheel, { passive: false, capture: true });

        return () => {
            area.removeEventListener('wheel', handleWheel, { capture: true });
        };
        // 处理函数只依赖 isTextEditing 与 refs；收窄依赖避免流式/正文变化时反复重建监听
    }, [isTextEditing]);

    // 懒加载图片/视频 URL（处理 content_ref 等；引用条用小缩略，减轻解码与显存）
    const urlsToLoad = useMemo(() => orderedItems.map(i => i.url), [orderedItems]);
    // blob/data 直接显示；content_ref 才走缩略图懒加载（避免 ref 失效时落成 N/A 占位图）
    const lazyResults = useLazyContents(urlsToLoad, {
        useThumbnail: true,
        preferConstantDisplay: true,
        useOriginal: urlsToLoad.some((u) => {
            if (typeof u !== 'string') return false;
            if (u.startsWith('blob:') || u.startsWith('data:video/')) return true;
            if (u.startsWith('data:image/') && u.length < 120_000) return true;
            if ((u.startsWith('http://') || u.startsWith('https://')) && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u)) {
                return true;
            }
            return false;
        }),
    });
    const loadedItems = useMemo(() => {
        return orderedItems.map((item, idx) => {
            const lazy = lazyResults[idx];
            const resolved = normalizeMediaUrl(lazy?.content);
            const rawUrl = item.url;
            const urlFromLazy =
                resolved && !isMediaUnavailablePlaceholderUrl(resolved) ? resolved : '';
            const urlFromRaw =
                rawUrl && !isMediaUnavailablePlaceholderUrl(rawUrl) ? rawUrl : '';
            const displayUrl = urlFromLazy || urlFromRaw;
            const placeholderOnly =
                isMediaUnavailablePlaceholderUrl(rawUrl) ||
                isMediaUnavailablePlaceholderUrl(resolved);
            return {
                ...item,
                originalUrl: rawUrl || item.assetId || '',
                url: displayUrl,
                isLoading: lazy?.isLoading ?? false,
                hasError: (lazy?.hasError ?? false) && !displayUrl && placeholderOnly,
            };
        });
    }, [orderedItems, lazyResults]);
    const waitingForReferencePreview = !accountChat && hasInputItems && loadedItems.some(item => item.isLoading);

    // 用于移除连接的 imageSourceMap（url / assetId -> sourceNodeId），与 getConnectedInputItems 展示 URL 一致
    const imageSourceMap = useMemo(() => {
        if (!connections || !nodes) return new Map<string, string>();
        const map = new Map<string, string>();
        const incoming = connections.filter(c => c.to === node.id && (!c.inputType || c.inputType === 'default'));
        incoming.forEach(conn => {
            const sourceNode = nodeById.get(conn.from);
            if (!sourceNode) return;
            collectReferenceAliasKeysForSourceNode(sourceNode).forEach((key) => {
                if (key) map.set(key, conn.from);
            });
        });
        return map;
    }, [connections, nodeById, node.id]);

    const handleRemoveItem = useCallback((item: TextNodeReferenceItem, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!setConnections) return;

        const disconnect = (sourceNodeId: string) => {
            setConnections((prev) =>
                prev.filter(
                    (conn) =>
                        !(
                            conn.from === sourceNodeId &&
                            conn.to === node.id &&
                            (!conn.inputType || conn.inputType === 'default')
                        ),
                ),
            );
        };

        if (item.sourceNodeId) {
            disconnect(item.sourceNodeId);
            return;
        }

        const lookupKeys = [
            item.originalUrl,
            item.url,
            item.assetId,
            item.originalUrl ? normalizeMediaUrl(item.originalUrl) : '',
            item.url ? normalizeMediaUrl(item.url) : '',
        ].filter((k): k is string => Boolean(k && String(k).trim()));

        for (const key of lookupKeys) {
            const sourceNodeId = imageSourceMap.get(key);
            if (sourceNodeId) {
                disconnect(sourceNodeId);
                return;
            }
        }

        if (!connections || !nodes) return;
        const lookupSet = new Set(lookupKeys);
        const incoming = connections.filter(
            (c) => c.to === node.id && (!c.inputType || c.inputType === 'default'),
        );
        for (const conn of incoming) {
            const src = nodeById.get(conn.from);
            if (!src) continue;
            const aliasKeys = collectReferenceAliasKeysForSourceNode(src);
            const matches = [...lookupSet].some(
                (key) => aliasKeys.has(key) || aliasKeys.has(normalizeMediaUrl(key)),
            );
            if (matches) {
                disconnect(conn.from);
                return;
            }
        }
    }, [imageSourceMap, node.id, setConnections, connections, nodeById]);

    const handleReorderItems = useCallback(
        (fromIdx: number, toIdx: number) => {
            if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= orderedItems.length || toIdx >= orderedItems.length) {
                return;
            }
            const arr = [...orderedItems];
            const [removed] = arr.splice(fromIdx, 1);
            arr.splice(toIdx, 0, removed);
            updateNode(node.id, { settings: { ...node.settings, inputItemOrder: arr.map((i) => i.url) } });
        },
        [orderedItems, node.id, node.settings, updateNode],
    );

    const handleRemoveReferenceImage = useCallback(
        (imgSrc: string, e: React.MouseEvent) => {
            const trimmed = String(imgSrc || '').trim();
            const item =
                orderedItems.find((it) => it.url === trimmed) ||
                loadedItems.find((it) => it.url === trimmed || it.originalUrl === trimmed);
            if (item) {
                handleRemoveItem(
                    {
                        url: item.url,
                        type: item.type,
                        originalUrl: 'originalUrl' in item && typeof item.originalUrl === 'string' ? item.originalUrl : item.url,
                        assetId: item.assetId,
                        sourceNodeId: item.sourceNodeId,
                    },
                    e,
                );
                return;
            }
            handleRemoveItem({ url: trimmed, type: 'image' }, e);
        },
        [handleRemoveItem, loadedItems, orderedItems],
    );

    // 长按拖拽调换顺序
    const handleReorderReferenceImages = useCallback(
        (fromIdx: number, toIdx: number) => {
            handleReorderItems(fromIdx, toIdx);
        },
        [handleReorderItems],
    );
    
    // 处理 AI 分析
    const handleAnalyze = useCallback(async (directiveOverride?: string) => {
        if (isAnalyzing) return;

        const isAutoRun = autoChatRunRef.current;
        autoChatRunRef.current = false;
        if (
            isAutoRun &&
            shouldSkipAutoStoryChatRun(nodeRef.current?.settings as Record<string, unknown> | undefined)
        ) {
            return;
        }

        // 生成瞬间从最新 nodes 读取上游，避免闭包/渲染滞后导致「已连线但读不到文字」
        const latestNodes = nodesRef.current;
        const latestConnections = connectionsRef.current;
        const upstreamMerged = resolveGenNodeTextFromUpstream({
            nodeId: node.id,
            connections: latestConnections,
            nodes: latestNodes,
        }).trim();
        const hasUpstreamConn = hasDirectTextOrAgentUpstream(
            node.id,
            latestConnections,
            latestNodes,
        );

        // 视觉反推：已接参考图且上游文字节点仍连接时，**用户指令一律以合并后的上游文案为准**（含第二次及以后点击「运行」）。
        // 若仅在「首次运行前」用上游、运行后因 aiGenerated 改回「本节点 text 优先」，会把上次 AI 输出（例如整段 ```svg）误当下一次的用户指令发给模型，导致继续吐代码而不跟上游新需求。
        const explicitDirective = (directiveOverride || '').trim();
        const latestSettings = nodeRef.current?.settings as Record<string, unknown> | undefined;
        const hiddenTemplate = String(latestSettings?.hiddenPromptTemplate || '').trim();
        const useHiddenImageInfoJson =
            Boolean(latestSettings?.imageInfoJson) &&
            hiddenTemplate &&
            (!explicitDirective || isImageInfoJsonDefaultDraft(explicitDirective));
        const useUpstreamAsDirective =
            !explicitDirective && !useHiddenImageInfoJson && hasInputItems && upstreamMerged.length > 0;
        let userInput: string;
        if (useHiddenImageInfoJson) {
            userInput = hiddenTemplate;
        } else if (useUpstreamAsDirective) {
            userInput = upstreamMerged;
        } else if (explicitDirective) {
            userInput = mergeGenNodePromptWithUpstream(
                explicitDirective,
                upstreamMerged || textFromUpstreamTextNodes || '',
                hasUpstreamConn,
            );
        } else {
            const localText = ((node.settings?.text as string) || node.prompt || '').trim();
            userInput = mergeGenNodePromptWithUpstream(
                localText,
                upstreamMerged || textFromUpstreamTextNodes || '',
                hasUpstreamConn,
            );
        }
        
        // 检查是否有有效的输入
        const hasValidInput = userInput.trim().length > 0;
        const hasValidItems = accountChat ? hasInputItems : loadedItems.some(it => it.url && !it.isLoading && !it.hasError);
        
        if (!hasValidInput && !hasValidItems) {
            toastWarning('请输入文字或连接图片/视频');
            return;
        }
        
        // 如果有连接的图片但还在加载中
        if (waitingForReferencePreview) {
            toastWarning('内容正在加载中，请稍候...');
            return;
        }
        
        setIsTextEditing(false);
        pendingStreamTextRef.current = '';
        if (streamRenderRafRef.current !== null) {
            cancelAnimationFrame(streamRenderRafRef.current);
            streamRenderRafRef.current = null;
        }
        setStreamingContent('');
        textStream.setStatus('正在生成…');
        setNodeGeneratingVisual(node.id, true);
        setIsAnalyzing(true);
        commitNodeSettings({ textNodeIsAnalyzing: true });
        const requestController = new AbortController();
        textRequestAbortRef.current?.abort();
        textRequestAbortRef.current = requestController;
        const notifyCompletion = createTaskCompletionNotifier('analysis', {
            id: crypto.randomUUID(), label: '文字分析',
            modelName: apiConfigs.find(config => config.id === effectiveSelectedModel)?.modelName || effectiveSelectedModel,
            signal: requestController.signal,
        });
        
        try {
            if (codexSelected || accountChat) {
                const settings = nodeRef.current.settings || {};
                const currentText = String(settings.text || nodeRef.current.prompt || '');
                const prompt = userInput || '请根据参考素材完成创作任务。';
                const history = settings.codexTextOutput === currentText
                    ? (settings.codexTextMessages as ChatMessage[] | undefined) || [] : [];
                const messages: ChatMessage[] = [...history, {
                    id: crypto.randomUUID(), role: 'user', content: prompt,
                    files: loadedItems.filter((item) => item.url && !item.isLoading && !item.hasError).map((item, index) => ({
                        name: `参考${index + 1}`, type: item.type === 'video' ? 'video/mp4' : item.type === 'audio' ? 'audio/mpeg' : 'image/png',
                        preview: item.url, isImage: item.type === 'image', isVideo: item.type === 'video', isAudio: item.type === 'audio', _assetId: item.assetId,
                    })),
                }];
                setCodexLiveReply(null);
                let reply: ChatMessage;
                if (webMode) {
                    const content = await generateGeminiWebText({
                        mode: webMode, effort: reasoningEffort, prompt, signal: requestController.signal,
                        onText: setStreamingContent, onStatus: textStream.setStatus,
                        references: () => Promise.all(orderedItems.map(item => {
                            const source = item.url || `local-asset://${item.assetId}`;
                            return item.type === 'image' ? resolveOriginalImageBlobForGenApi(source, item.assetId) : urlToVideoBlob(source, item.assetId);
                        })),
                    });
                    reply = { id: crypto.randomUUID(), role: 'assistant', content };
                } else if (antigravitySelected) {
                    const content = await generateAntigravityText(effectiveSelectedModel, prompt, requestController.signal, setStreamingContent, orderedItems);
                    reply = { id: crypto.randomUUID(), role: 'assistant', content };
                } else reply = await runCodexConversation({
                    messages, modelId: effectiveSelectedModel, effort: codexEffort, webSearch: webSearchEnabled,
                    instructions: '你是专业的提示词工程师和创意总监。根据用户指令与参考素材完成创作，直接输出可用结果；不要主动描述图片或添加解释性前缀。默认使用中文，遵守用户的格式要求。',
                    placeholder: { id: crypto.randomUUID(), role: 'assistant', content: '' },
                    signal: requestController.signal,
                    onUpdate: (message) => { setStreamingContent(message.content); setCodexLiveReply(message); },
                    onFiles: (id, files) => { const message = messages.find((m) => m.id === id); if (message) message.files = files; },
                });
                requestController.signal.throwIfAborted();
                if (String(nodeRef.current.settings?.text || nodeRef.current.prompt || '') !== currentText) {
                    throw new Error('文本已修改，本次回复未覆盖新内容');
                }
                const body = webMode ? reply.content.trim() : cleanPromptText(reply.content);
                const cleanedPrompt = settings.imageInfoJson ? prettyPrintImageInfoJson(body) : body;
                setCodexLiveReply(reply);
                textStream.setStatus('');
                commitNodeSettings(
                    {
                        text: cleanedPrompt,
                        aiGenerated: true,
                        textNodeUserFormatted: textNodeHasInlineMarkdown(cleanedPrompt),
                        textNodeDisplayText: undefined,
                        _executeTrigger: undefined,
                        _chatCompletedAt: Date.now(),
                        codexTextMessages: codexSelected ? [...messages, reply] : undefined,
                        codexTextOutput: codexSelected ? cleanedPrompt : undefined,
                    },
                    { prompt: cleanedPrompt, content: cleanedPrompt },
                );
                if (cleanedPrompt.trim()) notifyCompletion();
                return;
            }
            // 获取 API 配置
            const activeChatModel = effectiveSelectedModel;
            commitNodeSettings({ textNodeOpenRouterReply: undefined });
            const chatConfig = apiConfigs.find(c => c.type === 'Chat' && c.id === activeChatModel);
            const fetchChatCompletions = (url: string, init: RequestInit) => {
                const prepared = prepareOpenRouterChatFetch(url, activeChatModel, chatConfig?.modelName, init);
                return fetchNativeChatOrCompatible(prepared.url, prepared.init, chatConfig?.nativeChat, prepared.liveStream);
            };
            const resolvedBaseUrl = (
                apiConfigManager.getResolvedModelBaseUrl(chatConfig?.id || activeChatModel) ||
                chatConfig?.url ||
                'https://ai.comfly.org'
            ).replace(/\/+$/, '');
            if (isSeedanceArkBuiltinProxyUrl(resolvedBaseUrl)) {
                await ensureBuiltinArkProxy();
            }
            const useOfficialModelKey =
                isDeepSeekOfficialChatModel(chatConfig?.id || activeChatModel) ||
                isDeepSeekOfficialUrl(resolvedBaseUrl) ||
                isMimoOfficialChatModel(chatConfig?.id || activeChatModel) ||
                isMimoOfficialUrl(resolvedBaseUrl);
            const apiKey = resolveNodeApiKey(
                chatConfig?.key,
                globalApiKey,
                undefined,
                {
                    // 官渠 DeepSeek / MiMo 强制「模型 Key」，避免底栏第三方分组 sk- 盖掉
                    platformGroup: useOfficialModelKey ? PLATFORM_GROUP_MODEL_KEY : composerPlatformGroup,
                    modelId: chatConfig?.id || activeChatModel,
                    modelName: chatConfig?.modelName || activeChatModel,
                    baseUrl: resolvedBaseUrl,
                    modelSavedApiKeyId: chatConfig?.savedApiKeyId,
                },
            );
            const baseUrl = resolvedBaseUrl;
            const localChat = chatConfig?.isCustom && isLoopbackApiUrl(baseUrl);
            const localOutputLimit = localChatOutputLimit(chatConfig, baseUrl);
            const maxTokens = Math.min(16000, localOutputLimit ?? 16000);
            const officialMimoChat =
                isMimoOfficialChatModel(chatConfig?.id || activeChatModel) || isMimoOfficialUrl(baseUrl);
            
            if (!apiKey && !allowsLocalNoAuth(chatConfig, baseUrl)) {
                toastWarning('请先配置 API Key');
                textStream.setStatus('');
                setIsAnalyzing(false);
                return;
            }
            const soonOpenRouterChat = isSoonStudioOpenRouterSend() && isOpenRouterModel(activeChatModel);
            const chatCompletionsUrl = soonOpenRouterChat
                ? resolveOpenRouterSoonChatCompletionsUrl()
                : resolveOpenAiCompatChatCompletionsUrl(baseUrl);
            const chatHeaders = appendRequestHeaders(officialMimoChat
                ? mimoOfficialAuthHeaders(apiKey)
                : {
                    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                    'Content-Type': 'application/json',
                    ...(soonOpenRouterChat ? openRouterSoonChatHeaders(chatConfig?.modelName || activeChatModel) : {}),
                }, chatConfig?.requestHeaders);
            const reasoningCtx = {
                modelId: chatConfig?.id || activeChatModel,
                baseUrl,
                webSearchEnabled: webSearchEnabled && supportsWebSearchForModel(activeChatModel),
                platformGroup: composerPlatformGroup,
            };
            
            // 系统提示词 - 更强的指令遵循模式
            const systemPrompt = localChat
                ? '按用户要求用中文回答。分析图片时，以本次附图实际可见的主体、动作、颜色和构图为依据；看不清的内容明确说明，不编造场景。用户要求创作或提示词时再进行创作。默认简洁，遵守用户指定的格式。'
                : `你是一个专业的AI提示词工程师和创意总监。你的任务是：严格按照用户的指令要求，使用提供的参考图片/视频来完成任务。

【核心原则】
1. 用户的指令是最高优先级 - 必须严格执行用户要求的任务
2. 图片只是参考素材 - 不要主动描述图片，除非用户明确要求
3. 输出要直接可用 - 生成的内容应该可以直接用于AI绘画/视频生成

【禁止行为】
❌ 不要自作主张描述图片内容（除非用户要求"描述图片"）
❌ 不要添加解释性前缀（如"好的，这是..."、"以下是..."）
❌ 不要分别列举每张图片的内容（除非用户要求）
❌ 不要偏离用户的指令去做其他事情
❌ 除非用户明确要求输出矢量图/网页图或「用代码复现」，否则禁止输出 SVG、HTML、Mermaid 等绘图源代码来「复刻」参考图；用户要提示词/说明文字就只给自然语言提示词或说明

【必须遵守】
✅ 如果用户要求"生成提示词"，就输出提示词，不要描述图片
✅ 如果用户要求"结合图一和图二"，就合成元素，不要分别描述
✅ 如果用户要求"规划场景"，就输出场景方案，不要分析图片
✅ 严格遵守用户指定的格式要求（如字数、段落数等）
✅ 用中文输出（除非用户要求英文）

记住：你是在执行用户的创作指令，不是在写图片分析报告！`;
            
            // 构建消息内容 - 先放图片，再放指令
            const messageContent: any[] = [];
            const videoAssetIdByUrl = new Map<string, string>();
            
            // 1. 添加参考图片和视频（使用加载后的实际内容）
            const validItems = loadedItems.filter(it => it.url && !it.isLoading && !it.hasError);
            if (localChat && validItems.length !== orderedItems.length) {
                throw new Error('参考素材未完整加载，请重新连接图片后发送；本次没有发送纯文字请求。');
            }
            if (localChat && validItems.length > 0) textStream.setStatus('正在读取参考素材…');
            
            if (validItems.length > 0) {
                for (let i = 0; i < validItems.length; i++) {
                    const item = validItems[i];
                    const rawUpstream = typeof item.originalUrl === 'string' ? item.originalUrl.trim() : '';
                    const upstream =
                        rawUpstream &&
                        (rawUpstream.startsWith('http') ||
                            rawUpstream.startsWith('blob:') ||
                            rawUpstream.startsWith('data:') ||
                            rawUpstream.startsWith('content_ref:') ||
                            rawUpstream.startsWith('local-asset:'))
                            ? rawUpstream
                            : item.url;
                    let mediaUrl = normalizeMediaUrl(upstream);
                    if (!mediaUrl) {
                        if (localChat) throw new Error(`参考素材 ${i + 1} 为空，请重新连接后发送。`);
                        continue;
                    }

                    try {
                        if (item.type === 'video') {
                            mediaUrl = await resolveChatReferenceVideoUrlForApi(mediaUrl, {
                                useOss: useOssForApi,
                                apiKey,
                                baseUrl,
                                assetId: item.assetId,
                                forceInline: officialMimoChat && mimoOfficialVideoShouldInline(mimoVideoSendMode),
                            });
                        } else {
                            mediaUrl = await resolveAgentImageUrlForApi(mediaUrl, {
                                useOss: !localChat && useOssForApi,
                                ...CHAT_API_IMAGE_COMPRESS_DEFAULTS,
                                assetId: item.assetId,
                                purpose: 'chat',
                                apiKey,
                                baseUrl,
                                imageAsBase64: localChat || ossImageBase64,
                            });
                            if (localChat && !mediaUrl.startsWith('data:image/')) {
                                throw new Error('本地识图需要可读取的图片内容，请重新连接参考图。');
                            }
                        }
                    } catch (error) {
                        console.error(`[TextNode] Failed to resolve media ${i + 1}:`, error);
                        const errMsg = error instanceof Error ? error.message : '媒体处理失败';
                        const alert = `${item.type === 'video' ? '视频' : '图片'}${i + 1}处理失败：${errMsg}`;
                        toastError(alert);
                        textStream.setStatus(alert);
                        setIsAnalyzing(false);
                        return;
                    }

                    // 图片：image_url 格式
                    const isImageBase64 = mediaUrl.startsWith('data:image/');
                    const isImageHttp = mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://');
                    const isVideoBase64 = mediaUrl.startsWith('data:video/');
                    const isVideoHttp = item.type === 'video' && (mediaUrl.startsWith('http://') || mediaUrl.startsWith('https://'));

                    if (item.type === 'video' && (isVideoBase64 || isVideoHttp)) {
                        if (item.assetId) videoAssetIdByUrl.set(mediaUrl, item.assetId);
                        messageContent.push(
                            officialMimoChat
                                ? toMimoOfficialMediaPart('video', mediaUrl)
                                : {
                                    type: 'image_url',
                                    image_url: { url: mediaUrl, detail: 'high' },
                                },
                        );
                    } else if (isImageBase64 || isImageHttp) {
                        messageContent.push(
                            officialMimoChat
                                ? toMimoOfficialMediaPart('image', mediaUrl)
                                : {
                                    type: 'image_url',
                                    image_url: { url: mediaUrl, detail: 'high' },
                                },
                        );
                    } else if (!isVideoBase64 && !isVideoHttp && !isImageBase64 && !isImageHttp) {
                        if (localChat) throw new Error(`参考素材 ${i + 1} 格式无效，本次未发送。`);
                        console.warn(
                            `[TextNode] Skipping invalid URL format:`,
                            typeof mediaUrl === 'string' ? mediaUrl.slice(0, 50) : mediaUrl
                        );
                    }
                }
            }
            
            // 2. 构建用户指令文本
            const userPrompt = userInput.trim();
            
            // 如果用户没有输入任何内容，给出明确的默认指令
            const hasVideo = validItems.some(it => it.type === 'video');
            const defaultPrompt = hasVideo
                ? '请基于这段视频，分析其内容、风格和节奏，生成适合AI绘画/视频的提示词或场景描述。'
                : '请基于这张图片，生成一个适合AI绘画的详细提示词（Prompt）。要求：保留图片的核心视觉元素、风格、氛围，输出格式为单段连贯的提示词文本。';
            
            const isImageInfoJsonRun = Boolean(
                (nodeRef.current?.settings as Record<string, unknown> | undefined)?.imageInfoJson,
            );
            let wrappedInstruction = '';
            if (isImageInfoJsonRun) {
                if (!messageContent.some((part: { type?: string }) => part.type === 'image_url' || part.type === 'video_url')) {
                    throw new Error('参考图还没准备好，请等缩略图出现后再发送');
                }
                wrappedInstruction = userPrompt || hiddenTemplate;
            } else if (validItems.length > 0) {
                const actualPrompt = userPrompt || defaultPrompt;
                const mediaCount = validItems.length;
                const mediaLabel = validItems.some(it => it.type === 'video') ? '参考图片/视频' : '张参考图片';
                wrappedInstruction = localChat
                    ? actualPrompt
                    : `【任务】\n${actualPrompt}\n\n【说明】上方已提供 ${mediaCount} ${mediaLabel}，请严格按照任务要求完成，直接输出结果，不要描述媒体内容。`;
            } else {
                wrappedInstruction = userPrompt || '请根据当前上下文生成一份清晰、可直接使用的文本内容。';
            }
            
            messageContent.push({
                type: 'text',
                text: wrappedInstruction
            });
            
            const modelNameForApi = chatConfig?.modelName || activeChatModel;
            const hasMedia = messageContent.some((m: any) => m.type === 'image_url' || m.type === 'video_url');
            if (localChat) {
                textStream.setStatus(hasMedia ? `已发送 ${validItems.length} 份参考素材，等待本地模型读取并回复…` : '等待本地模型回复…');
            }
            let userContent = hasMedia ? messageContent : (messageContent.find((m: any) => m.type === 'text')?.text || '请输入你的需求');
            const chatModelIsGemini = isGeminiChatModel(activeChatModel, modelNameForApi);
            const useGeminiOfficial = !chatConfig?.nativeChat && chatModelIsGemini && geminiApiFormat === 'gemini-official';
            const canUseWebSearch = webSearchEnabled && chatConfig?.chatCapabilities?.tools !== false && supportsWebSearchForModel(activeChatModel);
            const reasoningEffortForApi = resolveReasoningEffortForModel(
                activeChatModel,
                reasoningEffort,
                modelNameForApi,
            );
            // 跟随侧栏 Chat/Responses；联网无图时仍自动 Responses
            const jevChat = isJevChatModel(activeChatModel) || isJevChatModel(modelNameForApi);
            const canUseResponsesApi = !isOpenRouterModel(activeChatModel) && !jevChat && !officialMimoChat && !chatConfig?.nativeChat && shouldUseResponsesApiProtocol({
                modelId: activeChatModel,
                baseUrl, modelName: modelNameForApi,
                useGeminiOfficial,
                webSearchEnabled: canUseWebSearch,
                hasMedia,
                protocol: chatConfig?.isCustom ? chatConfig.chatProtocol : undefined,
            });
            const apiMessages = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userContent },
            ];

            let lastStreamFlushAt = 0;
            const flushStreamingContent = () => {
                streamRenderRafRef.current = null;
                // 拖动/缩放中不逐帧重渲染整个文本节点，按间隔落一次
                if (shouldDeferCanvasStreamingFrame(lastStreamFlushAt)) {
                    streamRenderRafRef.current = requestAnimationFrame(flushStreamingContent);
                    return;
                }
                lastStreamFlushAt = performance.now();
                setStreamingContent(pendingStreamTextRef.current);
            };
            const scheduleStreamingContent = (next: string) => {
                pendingStreamTextRef.current = stripChatAgentReasoningMarkup(next);
                if (localChat && pendingStreamTextRef.current) textStream.setStatus('');
                if (streamRenderRafRef.current !== null) return;
                streamRenderRafRef.current = requestAnimationFrame(flushStreamingContent);
            };

            let response: Response | null = null;
            let usedResponsesEndpoint = false;
            if (canUseResponsesApi) {
                const postResponses = (toolType?: 'web_search_preview' | 'web_search' | null) =>
                    fetchWithTauriProxy(resolveOpenAiCompatResponsesUrl(baseUrl), {
                        method: 'POST',
                        headers: chatHeaders,
                        body: JSON.stringify(
                            {
                                ...buildSidebarFollowedResponsesBody({
                                    modelName: modelNameForApi,
                                    modelId: activeChatModel,
                                    baseUrl,
                                    messages: apiMessages,
                                    webSearch: toolType != null,
                                    stream: true,
                                    toolType: toolType || 'web_search_preview',
                                    reasoningEffort: reasoningEffortForApi,
                                }),
                                ...(localOutputLimit ? { max_output_tokens: maxTokens } : {}),
                            },
                        ),
                        signal: requestController.signal,
                    });

                console.log(
                    `[TextNode] 跟随侧栏使用 Responses API${canUseWebSearch ? '（联网）' : ''}`,
                );
                let responsesTry = await postResponses(canUseWebSearch ? 'web_search_preview' : null);
                if (!responsesTry.ok) {
                    let errorText = await responsesTry.text();
                    let retriedResponse: Response | null = null;
                    if (
                        canUseWebSearch &&
                        shouldRetryWithLegacyWebSearchTool(responsesTry.status, errorText)
                    ) {
                        console.warn('[TextNode] 网关不识别 web_search_preview，重试 web_search...');
                        retriedResponse = await postResponses('web_search');
                        if (retriedResponse.ok) {
                            response = retriedResponse;
                            usedResponsesEndpoint = true;
                        } else {
                            errorText = await retriedResponse.text();
                        }
                    }
                    if (!response) {
                        if (
                            canUseWebSearch &&
                            isResponsesWebSearchUnsupportedError(responsesTry.status, errorText)
                        ) {
                            // 侧栏显式 Responses：去掉联网工具再试；否则回退 chat/completions
                            console.warn('[TextNode] 联网工具不可用，Responses 改为无工具重试…');
                            responsesTry = await postResponses(null);
                            if (responsesTry.ok) {
                                response = responsesTry;
                                usedResponsesEndpoint = true;
                            } else {
                                console.warn('[TextNode] Responses 失败，回退 chat/completions');
                                response = await fetchChatCompletions(chatCompletionsUrl, {
                                    method: 'POST',
                                    headers: chatHeaders,
                                    body: JSON.stringify(
                                        applyReasoningEffortToChatCompletionsBody(
                                            {
                                                model: modelNameForApi,
                                                messages: [
                                                    { role: 'system', content: systemPrompt },
                                                    { role: 'user', content: userContent },
                                                ],
                                                max_tokens: maxTokens,
                                                temperature: 0.7,
                                                stream: true,
                                            },
                                            reasoningEffortForApi,
                                            reasoningCtx,
                                        ),
                                    ),
                                    signal: requestController.signal,
                                });
                            }
                        } else {
                            throw new Error(localChat
                                ? buildLocalChatRequestFailureMessage(responsesTry.status, errorText)
                                : buildApiRequestFailureMessage(responsesTry.status));
                        }
                    }
                } else {
                    response = responsesTry;
                    usedResponsesEndpoint = true;
                }
            } else if (useGeminiOfficial) {
                console.log('[TextNode] 使用 Gemini 官方格式 streamGenerateContent');
                response = await postAgentChatRequest({
                    format: 'gemini-official',
                    baseUrl,
                    apiKey,
                    modelName: modelNameForApi,
                    messages: apiMessages,
                    stream: true,
                    reasoningEffort: reasoningEffortForApi,
                    signal: requestController.signal,
                });
            } else {
                const chatBody = applyReasoningEffortToChatCompletionsBody(
                    {
                        model: modelNameForApi,
                        messages: [
                            { role: 'system', content: systemPrompt },
                            { role: 'user', content: userContent }
                        ],
                        max_tokens: maxTokens,
                        temperature: 0.7,
                        stream: true
                    },
                    reasoningEffortForApi,
                    reasoningCtx,
                );
                if (isOpenRouterModel(activeChatModel)) {
                    console.log('[TextNode] OpenRouter chat', {
                        url: chatCompletionsUrl,
                        model: chatBody.model,
                        soon: isSoonStudioOpenRouterSend(),
                        hasMedia,
                        group: chatBody.group,
                        keyGroup: composerPlatformGroup,
                    });
                }
                response = await fetchChatCompletions(chatCompletionsUrl, {
                    method: 'POST',
                    headers: chatHeaders,
                    body: JSON.stringify(chatBody),
                    signal: requestController.signal,
                });
            }

            if (!response) {
                throw new Error('API 请求未返回有效响应');
            }

            if (!response.ok) {
                const errorText = await response.text();
                console.error('[TextNode] API error:', errorText);
                const httpVideos = Array.isArray(userContent)
                    ? userContent.filter((part: { type?: string; video_url?: { url?: string } }) => (
                        part?.type === 'video_url' && /^https?:\/\//i.test(String(part.video_url?.url || ''))
                    ))
                    : [];
                if (
                    officialMimoChat
                    && isMimoOfficialMediaDownloadError(response.status, errorText)
                    && httpVideos.length > 0
                ) {
                    console.warn('[TextNode] 小米拉不到图床视频 URL，改走 base64 内联重试');
                    const retriedParts = [];
                    for (const part of userContent as Array<{ type?: string; video_url?: { url?: string }; text?: string; image_url?: { url?: string } }>) {
                        const videoUrl = String(part?.video_url?.url || '').trim();
                        if (part?.type === 'video_url' && /^https?:\/\//i.test(videoUrl)) {
                            const inlined = await resolveChatReferenceVideoUrlForApi(videoUrl, {
                                useOss: useOssForApi,
                                apiKey,
                                baseUrl,
                                forceInline: true,
                                assetId: videoAssetIdByUrl.get(videoUrl),
                            });
                            retriedParts.push(toMimoOfficialMediaPart('video', inlined));
                        } else {
                            retriedParts.push(part);
                        }
                    }
                    userContent = retriedParts;
                    response = await fetchChatCompletions(chatCompletionsUrl, {
                        method: 'POST',
                        headers: chatHeaders,
                        body: JSON.stringify(
                            applyReasoningEffortToChatCompletionsBody(
                                {
                                    model: modelNameForApi,
                                    messages: [
                                        { role: 'system', content: systemPrompt },
                                        { role: 'user', content: userContent },
                                    ],
                                    max_tokens: maxTokens,
                                    temperature: 0.7,
                                    stream: true,
                                },
                                reasoningEffortForApi,
                                reasoningCtx,
                            ),
                        ),
                        signal: requestController.signal,
                    });
                    if (!response.ok) {
                        const retryText = await response.text();
                        console.error('[TextNode] API error after inline retry:', retryText);
                        throw new Error(formatMimoOfficialRequestError(response.status, retryText));
                    }
                } else {
                    throw new Error(
                        officialMimoChat
                            ? formatMimoOfficialRequestError(response.status, errorText)
                            : localChat
                                ? buildLocalChatRequestFailureMessage(response.status, errorText)
                                : buildApiRequestFailureMessage(response.status),
                    );
                }
            }

            let aiResponse = '';
            let streamMeta: { hadReasoningDelta?: boolean; finishReason?: string } | undefined;
            if (usedResponsesEndpoint || response.url.includes('/v1/responses')) {
                aiResponse = await consumeResponsesApiTextStream(response, scheduleStreamingContent);
            } else {
                aiResponse = await readAgentChatStream({
                    response,
                    format: useGeminiOfficial ? 'gemini-official' : 'openai',
                    onDelta: scheduleStreamingContent,
                    logPrefix: '[TextNode]',
                    onOpenRouterInfo: isOpenRouterModel(activeChatModel) ? info => commitNodeSettings({ textNodeOpenRouterReply: info }) : undefined,
                    onComplete: (meta) => {
                        streamMeta = meta;
                    },
                });
            }

            if (!aiResponse.trim() && !localChat) {
                console.warn('[TextNode] 正文为空，自动重试一次');
                scheduleStreamingContent('');
                textStream.setStatus(
                    hintHasHiddenReasoning(streamMeta)
                        ? '这次只回了思考、没有正文。正在重试一次…'
                        : '网关返回的 content 是空的。正在重试一次…',
                );
                const retryResponse = useGeminiOfficial
                    ? await postAgentChatRequest({
                          format: 'gemini-official',
                          baseUrl,
                          apiKey,
                          modelName: modelNameForApi,
                          messages: apiMessages,
                          stream: true,
                          reasoningEffort: reasoningEffortForApi,
                          signal: requestController.signal,
                      })
                    : await fetchChatCompletions(chatCompletionsUrl, {
                          method: 'POST',
                          headers: chatHeaders,
                          body: JSON.stringify(
                              applyReasoningEffortToChatCompletionsBody(
                                  {
                                      model: modelNameForApi,
                                      messages: [
                                          { role: 'system', content: systemPrompt },
                                          { role: 'user', content: userContent },
                                      ],
                                      max_tokens: maxTokens,
                                      temperature: 0.7,
                                      stream: true,
                                  },
                                  reasoningEffortForApi,
                                  reasoningCtx,
                              ),
                          ),
                          signal: requestController.signal,
                      });
                if (retryResponse.ok) {
                    aiResponse = await readAgentChatStream({
                        response: retryResponse,
                        format: useGeminiOfficial ? 'gemini-official' : 'openai',
                        onDelta: scheduleStreamingContent,
                        logPrefix: '[TextNode] [空响应重试]',
                        onOpenRouterInfo: isOpenRouterModel(activeChatModel) ? info => commitNodeSettings({ textNodeOpenRouterReply: info }) : undefined,
                        onComplete: (meta) => {
                            streamMeta = meta;
                        },
                    });
                }
            }

            if (!aiResponse.trim()) {
                throw new Error(localChat ? '本地模型未返回正文，请查看本地对话运行日志并检查模型与识图文件是否配套。' : buildEmptyModelOutputMessage(streamMeta));
            }

            if (streamRenderRafRef.current !== null) {
                cancelAnimationFrame(streamRenderRafRef.current);
                streamRenderRafRef.current = null;
            }
            textStream.setStatus('');
            const cleanedPrompt = Boolean(
                (nodeRef.current?.settings as Record<string, unknown> | undefined)?.imageInfoJson,
            )
                ? prettyPrintImageInfoJson(cleanPromptText(aiResponse))
                : cleanPromptText(aiResponse);
            const hasDisplayFormatting = textNodeHasInlineMarkdown(cleanedPrompt);
            
            requestController.signal.throwIfAborted();
            // 更新当前节点的内容（合并最新 settings，避免异步结束时陈旧 node 覆盖导致丢字或丢 aiGenerated）
            commitNodeSettings(
                {
                    text: cleanedPrompt,
                    aiGenerated: true,
                    textNodeUserFormatted: hasDisplayFormatting,
                    textNodeDisplayText: undefined,
                    _executeTrigger: undefined,
                    _chatCompletedAt: Date.now(),
                },
                { prompt: cleanedPrompt, content: cleanedPrompt },
            );
            notifyCompletion();
            
        } catch (error) {
            if (error instanceof Error && error.name === 'AbortError') return;
            console.error('[TextNode] AI analysis failed:', error);
            if (streamRenderRafRef.current !== null) {
                cancelAnimationFrame(streamRenderRafRef.current);
                streamRenderRafRef.current = null;
            }
            pendingStreamTextRef.current = '';
            setStreamingContent('');
            let errorMessage = error instanceof Error ? error.message : '未知错误';
            if (/task status before retrying/i.test(errorMessage) && isSoonStudioOpenRouterSend() && isOpenRouterModel(effectiveSelectedModel)) {
                // Soon 已鉴权并开流，失败发生在上游模型侧（upstream_stream_error），不是 Key 问题。
                errorMessage = hasMediaConnection
                    ? 'Soon OpenRouter 上游生成失败（Key 已通过）。常见原因是上游拉不到参考图链接：打开 B64 内联图片后重试，或换一个模型。'
                    : 'Soon OpenRouter 上游生成失败（Key 已通过）。该模型可能暂时不可用，请稍后重试或换一个模型。';
            }
            const failedConfig = apiConfigs.find(c => c.type === 'Chat' && c.id === effectiveSelectedModel);
            if (failedConfig?.localLlm && isLoopbackApiUrl(failedConfig.url || '')) {
                const connectionFailed = /failed to fetch|network|connection|load failed|运行失败/i.test(errorMessage);
                if (connectionFailed) {
                    errorMessage = `本地对话连接中断，请查看服务运行日志并重启对话服务。${errorMessage}`;
                    try {
                        const state = await localModelCommand<{ runtimeError?: string }>('local_llm_status', { providerId: failedConfig.localLlm.providerId });
                        if (state.runtimeError) errorMessage = state.runtimeError;
                    } catch { /* Preserve the request failure if the desktop backend is unavailable. */ }
                }
            }
            if (requestController.signal.aborted) return;
            const alert = formatGenerationFailureAlert(errorMessage);
            textStream.setStatus(alert);
            toastError(alert);
        } finally {
            if (requestController.signal.aborted) {
                pendingStreamTextRef.current = '';
                setStreamingContent('');
                textStream.setStatus('');
            }
            if (textRequestAbortRef.current === requestController) {
                textRequestAbortRef.current = null;
            }
            setIsAnalyzing(false);
        }
    }, [
        node.id,
        hasMediaConnection,
        node.prompt,
        node.settings?.text,
        node.settings?.aiGenerated,
        orderedItems,
        loadedItems,
        effectiveSelectedModel,
        webSearchEnabled,
        apiConfigs,
        globalApiKey,
        updateNode,
        isAnalyzing,
        textFromUpstreamTextNodes,
        hasInputItems,
        useOssForApi,
        ossImageBase64,
        geminiApiFormat,
        mimoVideoSendMode,
        reasoningEffort,
        codexEffort,
        antigravitySelected,
        accountChat,
        webMode,
        codexSelected,
        waitingForReferencePreview,
        composerPlatformGroup,
        commitNodeSettings,
    ]);

    const executeTriggerRef = useRef<number>(0);
    const executeInitializedRef = useRef(false);
    const pendingExecuteRef = useRef(false);
    const autoChatRunRef = useRef(false);
    const executeTimerRef = useRef<number | null>(null);

    const runFromExecuteTrigger = useCallback(
        (waitMs: number) => {
            if (executeTimerRef.current !== null) {
                window.clearTimeout(executeTimerRef.current);
            }
            executeTimerRef.current = window.setTimeout(() => {
                executeTimerRef.current = null;
                const latestSettings = nodeRef.current?.settings as Record<string, unknown> | undefined;
                if (shouldSkipAutoStoryChatRun(latestSettings)) {
                    pendingExecuteRef.current = false;
                    return;
                }
                if (isAnalyzing) {
                    pendingExecuteRef.current = true;
                    return;
                }
                if (waitingForReferencePreview) {
                    pendingExecuteRef.current = true;
                    return;
                }
                pendingExecuteRef.current = false;
                autoChatRunRef.current = true;
                void handleAnalyze();
            }, waitMs);
        },
        [handleAnalyze, isAnalyzing, waitingForReferencePreview]
    );

    useEffect(() => {
        return () => {
            if (executeTimerRef.current !== null) {
                window.clearTimeout(executeTimerRef.current);
                executeTimerRef.current = null;
            }
        };
    }, []);

    useEffect(() => {
        const trigger = node.settings?._executeTrigger as number | undefined;
        if (!trigger) {
            if (!executeInitializedRef.current) executeInitializedRef.current = true;
            return;
        }
        if (shouldSkipAutoStoryChatRun(node.settings as Record<string, unknown> | undefined)) {
            executeInitializedRef.current = true;
            executeTriggerRef.current = trigger;
            return;
        }
        if (!executeInitializedRef.current) {
            executeInitializedRef.current = true;
            executeTriggerRef.current = trigger;
            runFromExecuteTrigger(250);
            return;
        }
        if (trigger !== executeTriggerRef.current && !isAnalyzing) {
            executeTriggerRef.current = trigger;
            runFromExecuteTrigger(150);
        }
    }, [node.settings?._executeTrigger, handleAnalyze, isAnalyzing, runFromExecuteTrigger, node.settings]);

    useEffect(() => {
        if (!pendingExecuteRef.current || isAnalyzing) return;
        if (shouldSkipAutoStoryChatRun(node.settings as Record<string, unknown> | undefined)) {
            pendingExecuteRef.current = false;
            return;
        }
        if (waitingForReferencePreview) return;
        pendingExecuteRef.current = false;
        autoChatRunRef.current = true;
        void handleAnalyze();
    }, [waitingForReferencePreview, isAnalyzing, handleAnalyze, node.settings]);

    const handleSubmitComposer = useCallback(() => {
        flushGenNodePromptEditor(node.id);
        const draft = composerDraftRef.current.trim();
        void handleAnalyze(draft);
    }, [handleAnalyze, node.id]);
    const handleComposerPromptExpandedChange = useCallback(
        (expanded: boolean) => {
            updateNode(node.id, {
                settings: {
                    ...(nodeSettingsRef.current || {}),
                    textNodeComposerPromptExpanded: expanded,
                },
            });
        },
        [node.id, updateNode]
    );
    const showTextNodeChrome = selectedNodeId === node.id || isComposerOpen || isTextEditing;
    const isComposerPromptExpanded = Boolean(node.settings?.textNodeComposerPromptExpanded);
    const promptExpandMode = usePromptExpandMode();
    const [composerPopup, setComposerPopup] = useState(false);
    const closeComposerPopup = useCallback(() => setComposerPopup(false), []);
    const promptCanvasView = useGenPromptLiveCanvasView(view, isComposerOpen || showTextNodeChrome);
    /** 提示词面板始终锁定屏幕尺寸。 */
    const z2 = Number(promptCanvasView.zoom || 1);
    const textPromptZoomCompScale = getCanvasLockedUiScale(z2);
    const textPromptPanelHostRef = useRef<HTMLDivElement | null>(null);
    /** 仅随缩放档位/展开态重测溢出；不含画布 x/y，避免平移时整框与底栏抖动 */
    const textComposerPromptRemeasureKey = useMemo(
        () => `${textPromptZoomCompScale}:${isComposerPromptExpanded ? 1 : 0}`,
        [textPromptZoomCompScale, isComposerPromptExpanded],
    );
    const textPromptBoundary = useFloatingPromptPanelBoundary({
        hostRef: textPromptPanelHostRef,
        open: isComposerOpen && (!compactRefCanvasPickTargetId || isCanvasReferencePickActive),
        zoom: promptCanvasView.zoom,
        remeasureKey: `${Math.round(promptCanvasView.x)}:${Math.round(promptCanvasView.y)}:${textComposerPromptRemeasureKey}`,
    });
    const textPromptZoomCompBelowRef = useRef<HTMLDivElement | null>(null);
    const textPromptZoomCompAboveRef = useRef<HTMLDivElement | null>(null);
    const zoomCompStyleBelow = useMemo((): React.CSSProperties => ({
        transition: 'none',
    }), []);
    useApplyCanvasLockedUiScale(textPromptZoomCompBelowRef, '50% 0%', isComposerOpen && !composerPopup);
    useEffect(() => {
        if (promptExpandMode !== 'popup' || !isComposerOpen) setComposerPopup(false);
    }, [promptExpandMode, isComposerOpen]);

    const handleComposerHostWheel = useCallback((e: React.WheelEvent) => {
        e.stopPropagation();
        const scrollEl = (e.currentTarget as HTMLElement).querySelector('[data-scrollable="true"]') as HTMLElement | null;
        if (!scrollEl) return;
        const maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
        if (maxScroll <= 0) return;
        e.preventDefault();
        scrollEl.scrollTop = Math.max(0, Math.min(maxScroll, scrollEl.scrollTop + e.deltaY));
    }, []);
    // 与 GenMediaTopToolbar 一致：外层只定锚点间距，内层同帧 scale(1/zoom)
    useApplyCanvasLockedUiScale(textPromptZoomCompAboveRef, '50% 100%', showTextNodeChrome);
    const textNodeBackgroundColor = (node.settings?.textNodeBackgroundColor as string | undefined) || '';
    const resolvedTextNodeBackground = textNodeBackgroundColor || 'transparent';
    const textFsRect = !textFsOn && textFsOriginRef.current
        ? textFsOriginRef.current
        : textFsDest;
    // 用 transform 从节点原位缩放到全屏卡片，避免动画 left/top/width/height 每帧重排正文
    const textFsTransform = (() => {
        const from = textFsRect;
        const to = textFsDest;
        if (!from || !to || from === to || to.width < 1 || to.height < 1) return 'none';
        return `translate3d(${from.left - to.left}px, ${from.top - to.top}px, 0) scale(${from.width / to.width}, ${from.height / to.height})`;
    })();
    const textFsContentStyle: React.CSSProperties = {
        width: textFsDest ? textFsDest.width - 2 : undefined,
        opacity: textFsOn && textFsPhase !== 'exit' ? 1 : 0,
        transition: `opacity ${textFsReducedMotion ? 0 : 140}ms ease ${textFsPhase === 'enter' && textFsOn && !textFsReducedMotion ? 100 : 0}ms`,
    };

    return (
        <div
            ref={textNodeRootRef}
            className="relative h-full w-full overflow-visible transition-colors pointer-events-none bg-transparent"
        >
            {showTextNodeChrome && !isFullscreenEditing ? (
                <div
                    className="pointer-events-auto absolute left-1/2 bottom-full z-[120] -translate-x-1/2"
                    style={{ marginBottom: canvasToolbarClearance(TEXT_NODE_TOOLBAR_ABOVE_LABEL_GAP_PX) }}
                    onMouseDownCapture={() => restoreTextNodeCanvasSelection()}
                >
                    <div
                        ref={textPromptZoomCompAboveRef}
                        data-text-node-chrome=""
                        style={{ transition: 'none', willChange: 'transform' }}
                    >
                        <TextNodeToolbar
                            isDark={isDark}
                            isFullscreen={isFullscreenEditing}
                            backgroundColor={textNodeBackgroundColor}
                            activeState={textToolbarState}
                            onAction={applyMarkdownAction}
                            onBackgroundColorChange={handleBackgroundColorChange}
                            onCopy={handleCopyText}
                            onToggleFullscreen={handleToggleFullscreen}
                            nodeId={node.id}
                            colorPins={textNodeColorPins}
                        />
                    </div>
                </div>
            ) : null}
            {/* 正文区：仅占节点壳内高度；AI 输入框在下方节点外展开 */}
            <div
                ref={contentAreaRef}
                data-aux-gen-preview
                className={`pointer-events-auto relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl px-4 py-3${
                    selectedNodeId === node.id ? ' nowheel' : ''
                }`}
                style={{
                    backgroundColor: resolvedTextNodeBackground,
                    visibility: isFullscreenEditing ? 'hidden' : undefined,
                }}
            >
                {/* 文本区：非编辑态用透明层接管指针，避免 readonly textarea 仍被浏览器划选 */}
                <div ref={textNodeBodyRef} className="relative w-full flex-1 min-h-0" data-text-node-body>
                    {isAnalyzing || !isTextEditing ? (
                        <TextNodeBodyPreview
                            stream={textStream}
                            isAnalyzing={isAnalyzing}
                            antigravitySelected={antigravitySelected}
                            text={textNodeBodyDisplayValue}
                            streamTextOverride={showImageInfoJsonPromptPreview ? imageInfoJsonHiddenPrompt : undefined}
                            isDark={isDark}
                            fontClass={textNodeBodyFontClass}
                            imageInfoJson={isImageInfoJsonNode && (isAnalyzing || node.settings?.aiGenerated === true)}
                            markdown={useMarkdownPreview}
                            previewRef={attachTextNodePreview}
                            placeholder={textFromUpstreamTextNodes
                                ? tUi("文字由上游节点提供，点击眼睛查看后可编辑、复制")
                                : tUi("双击开始编辑...")}
                        />
                    ) : useRichTextEditor ? (
                        <div
                            key="text-node-rich-editor"
                            data-scrollable="true"
                            data-node-text-editing="1"
                            className="pointer-events-auto absolute inset-0 z-20 min-h-0 w-full overflow-y-auto overflow-x-hidden"
                            style={{ overscrollBehavior: 'contain' }}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <div
                                ref={attachTextNodeRichEditor}
                                data-node-type="text-node-rich-editor"
                                data-node-id={node.id}
                                data-node-text-editing="1"
                                contentEditable={!isAnalyzing && !isUpstreamTextLocked}
                                suppressContentEditableWarning
                                tabIndex={0}
                                role="textbox"
                                aria-label={tUi("文本节点正文")}
                                aria-multiline="true"
                                className={`text-node-rich-root canvas-text-markdown flow-root ${autoTextHeight ? 'min-h-0' : 'min-h-full'} w-full select-text outline-none ${textNodeBodyFontClass}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onBlur={(e) => {
                                    if (isUpstreamTextLocked) return;
                                    if (isTextNodeEditBlurIgnored(e.relatedTarget)) return;
                                    const next = finalizeTextNodeStorageText(
                                        serializeTextNodeRichEditor(e.currentTarget)
                                    );
                                    editInitTextRef.current = next;
                                    captureEditorScrollForPreviewRestore();
                                    if (next !== displayedTextValueRaw) {
                                        persistTextValue(
                                            next,
                                            false,
                                            textNodeHasInlineMarkdown(next)
                                        );
                                    }
                                    isTextEditingRef.current = false;
                                    setIsTextEditing(false);
                                }}
                            />
                        </div>
                    ) : (
                        <PromptTextareaWithAssetAtMention
                            key="text-node-plain-editor"
                            wrapperClassName="pointer-events-auto absolute inset-0 z-20 min-h-0 select-text"
                            inputRef={attachTextNodePlainTextarea}
                            data-scrollable="true"
                            data-node-type="text-node"
                            data-node-id={node.id}
                            data-node-text-editing="1"
                            readOnly={isAnalyzing || isUpstreamTextLocked}
                            tabIndex={0}
                            value={plainTextEditDraft}
                            isDark={isDark}
                            items={mergedAtMentionItems}
                            categories={assetAtMentionCategories}
                            onSelectAsset={(item) => void handleSelectAssetAtMention(item)}
                            enableAssetAtMention={false}
                            className={`text-node-rich-root canvas-text-markdown box-border block h-full min-h-0 w-full resize-none overflow-y-auto overflow-x-hidden rounded border-0 bg-transparent outline-none ${textNodeBodyFontClass}`}
                            onMouseDown={(e) => e.stopPropagation()}
                            onChange={(next) => {
                                setPlainTextEditDraft(next);
                                editInitTextRef.current = next;
                            }}
                            onBlur={(e) => {
                                if (isUpstreamTextLocked) return;
                                if (isTextNodeEditBlurIgnored(e.relatedTarget)) return;
                                exitPlainTextEdit(plainTextEditDraft);
                            }}
                        />
                    )}
                    {showTextDragOverlay ? (
                        <div
                            data-text-node-drag-overlay
                            className="pointer-events-auto absolute inset-0 z-10 cursor-grab touch-none"
                            title={
                                showUpstreamTextPreview && textFromUpstreamTextNodes && !node.settings?.aiGenerated
                                    ? tUi("双击编辑或用工具栏复制，仅影响本节点显示")
                                    : undefined
                            }
                            onPointerDown={handleTextDragOverlayPointerDown}
                            onDoubleClick={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                textDragOverlayLastDownRef.current = null;
                                // 若 mousedown 双击退火失败（拖节点后常见），由 dblclick 兜底
                                if (!isTextEditingRef.current) {
                                    enterTextEditMode(e.clientX, e.clientY);
                                }
                            }}
                        />
                    ) : null}
                </div>
            </div>
            {isComposerOpen ? (
                <div
                    ref={textPromptPanelHostRef}
                    data-gen-prompt-panel-host
                    data-gen-prompt-panel="true"
                    data-floating-placement={textPromptBoundary.offset.placement}
                    className={`${GEN_FLOATING_PROMPT_PANEL_HOST_CLASS}${compactRefCanvasPickTargetId && !isCanvasReferencePickActive ? ' hidden' : ''}`}
                    style={{ ...TEXT_NODE_FLOATING_PROMPT_PANEL_HOST_STYLE, ...textPromptBoundary.style }}
                    onMouseDown={(e) => {
                        restoreTextNodeCanvasSelection();
                        e.stopPropagation();
                    }}
                    onWheel={handleComposerHostWheel}
                >
                    {/* 稳定外壳：首帧即挂上 zoom 补偿 ref + 入场淡入；正文延后挂载不影响尺寸 */}
                    <PromptComposerPopup open={composerPopup} isDark={isDark} onClose={closeComposerPopup}>
                    <div
                        ref={textPromptZoomCompBelowRef}
                        data-text-node-external-composer
                        data-qiaodoumayi-aux-composer="text"
                        className={`text-node-ai-composer qiaodoumayi-aux-gen-composer gen-prompt-panel-enter ${GEN_FLOATING_PROMPT_PANEL_CARD_CLASS} ${
                            isDark
                                ? `${GEN_FLOATING_PROMPT_CARD_SURFACE_DARK} text-zinc-100`
                                : `${GEN_FLOATING_PROMPT_CARD_SURFACE_LIGHT} text-zinc-900`
                        }`}
                        style={composerPopup ? undefined : zoomCompStyleBelow}
                        onMouseDown={(e) => e.stopPropagation()}
                        onWheel={(e) => e.stopPropagation()}
                    >
                        {!composerBodyReady ? (
                            <div
                                className="w-full"
                                style={{ minHeight: GEN_FLOATING_PROMPT_COLLAPSED_PX + GEN_FLOATING_REFERENCE_STRIP_ROW_PX }}
                                aria-hidden
                            />
                        ) : (
                            <TextNodeAIComposer
                                openRouterReply={isOpenRouterModel(effectiveSelectedModel) ? node.settings?.textNodeOpenRouterReply as OpenRouterReplyInfo | undefined : undefined}
                                node={node}
                                isDark={isDark}
                                value={composerDraft}
                                submitDisabled={isAnalyzing || chatModels.length === 0}
                                modelsEmpty={chatModels.length === 0}
                                isAnalyzing={isAnalyzing}
                                hasMediaConnection={hasMediaConnection}
                                selectedModel={effectiveSelectedModel}
                                platformGroup={composerPlatformGroup}
                                chatModels={chatModels}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                webSearchEnabled={webSearchEnabled}
                                supportsWebSearch={!accountChat && (codexSelected || supportsWebSearchForModel(effectiveSelectedModel))}
                                useOssForApi={useOssForApi}
                                showOssToggle={!codexSelected && !accountChat && !globalOssUploadEnabled && ossConfigured}
                                ossImageBase64={ossImageBase64}
                                showOssImageBase64={!codexSelected && !accountChat}
                                mediaHostingProvider={mediaHostingProvider}
                                isPromptExpanded={composerPopup || isComposerPromptExpanded}
                                onComposerPopupToggle={
                                    promptExpandMode === 'popup'
                                        ? () => setComposerPopup((open) => !open)
                                        : undefined
                                }
                                activeReferenceStripRows={activeReferenceStripRows}
                                genReferenceStripThumbs={genReferenceStripThumbs}
                                promptReferenceItems={promptReferenceItems}
                                onRemoveImage={handleRemoveReferenceImage}
                                onReorderImages={handleReorderReferenceImages}
                                onChange={updateComposerDraft}
                                onSelectModel={handleSelectComposerModel}
                                showGeminiFormatDropdown={!accountChat && selectedModelIsGemini}
                                geminiApiFormat={geminiApiFormat}
                                onGeminiApiFormatChange={handleGeminiApiFormatChange}
                                showReasoningEffortDropdown={!antigravitySelected && (codexSelected || selectedModelSupportsReasoningEffort)}
                                showMimoVideoSendDropdown={shouldShowMimoOfficialVideoSendMode({
                                    modelId: effectiveSelectedModel,
                                    url: selectedChatConfig?.url,
                                    hasVideo: loadedItems.some((it) => it.type === 'video' && Boolean(it.url) && !it.hasError),
                                })}
                                mimoVideoSendMode={mimoVideoSendMode}
                                onMimoVideoSendModeChange={setMimoVideoSendMode}
                                reasoningEffort={codexSelected ? codexEffort : reasoningEffort}
                                codexReasoningOptions={codexSelected ? codexOptions : undefined}
                                codexReasoningUnavailableMessage={codexCatalog.loading ? '正在读取 Codex 思考档位…' : codexCatalog.error || '当前 Codex 未提供此模型的思考档位，请检测 Chat 连接'}
                                onRetryCodexReasoning={codexSelected ? codexCatalog.refresh : undefined}
                                codexDetails={codexSelected ? <TextNodeCodexDetails stream={textStream}
                                    savedReply={(node.settings?.codexTextMessages as ChatMessage[] | undefined)?.slice(-1)[0]} /> : undefined}
                                onReasoningEffortChange={handleReasoningEffortChange}
                                onToggleWebSearch={setWebSearchEnabled}
                                onToggleOss={(next) => {
                                    setGenUseAliyunOss(next);
                                    updateNode(node.id, {
                                        settings: { ...(nodeSettingsRef.current || {}), genUseAliyunOss: next },
                                    });
                                }}
                                onToggleOssImageBase64={(next) => {
                                    setOssImageBase64(next);
                                    updateNode(node.id, {
                                        settings: { ...(nodeSettingsRef.current || {}), ossImageBase64: next },
                                    });
                                }}
                                onPromptExpandedChange={handleComposerPromptExpandedChange}
                                onSubmit={handleSubmitComposer}
                                promptOverflowRemeasureKey={textComposerPromptRemeasureKey}
                                assetAtMentionItems={mergedAtMentionItems}
                                assetAtMentionCategories={assetAtMentionCategories}
                                onSelectAssetAtMention={handleSelectAssetAtMention}
                                showPlatformGroupPicker={!codexSelected && !accountChat && showComposerPlatformGroupPicker}
                                onPlatformGroupChange={handleComposerPlatformGroupChange}
                                upstreamTextNodes={connectedUpstreamTextNodes}
                                upstreamAgentNodes={connectedAgentNodes}
                                showUpstreamTextPreview={showUpstreamTextPreview}
                                onToggleUpstreamTextPreview={() =>
                                    setShowUpstreamTextPreview((open) => !open)
                                }
                                onRemoveUpstreamNode={
                                    setConnections ? handleRemoveUpstreamNode : undefined
                                }
                                onAddFromCanvas={handleStartCanvasReferencePick}
                                canvasPickActive={isCanvasReferencePickActive}
                                imageInfoJsonPrompt={
                                    isImageInfoJsonNode ? imageInfoJsonHiddenPrompt : undefined
                                }
                                showImageInfoJsonPreview={showImageInfoJsonPreview}
                                onToggleImageInfoJsonPreview={
                                    isImageInfoJsonNode
                                        ? () => setShowImageInfoJsonPreview((open) => !open)
                                        : undefined
                                }
                            />
                        )}
                    </div>
                    </PromptComposerPopup>
                </div>
            ) : null}
            {isFullscreenEditing && typeof document !== 'undefined'
                ? createPortal(
                    <div
                        data-text-node-fullscreen-overlay
                        className={`fixed inset-0 z-[10000] ${isDark ? 'theme-dark' : 'theme-light'}`}
                        role="dialog"
                        aria-modal="true"
                        aria-label={tUi("全屏文本正文")}
                        onKeyDown={(e) => {
                            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
                            e.preventDefault();
                            e.stopPropagation();
                            handleToggleFullscreen();
                        }}
                        onMouseDown={(e) => {
                            e.stopPropagation();
                            if (e.button !== 0 || e.target !== e.currentTarget) return;
                            handleToggleFullscreen();
                        }}
                    >
                        <div
                            className="absolute inset-0 bg-black/80"
                            style={{
                                opacity: textFsPhase === 'exit' ? 0 : textFsOn ? 1 : 0,
                                transition: `opacity ${
                                    textFsPhase === 'exit' ? textFsExitMs : textFsEnterMs
                                }ms ${UPLOAD_LIGHTBOX_MOTION_EASE}`,
                            }}
                            onMouseDown={(e) => {
                                e.stopPropagation();
                                if (e.button !== 0) return;
                                handleToggleFullscreen();
                            }}
                        />
                        <div
                            ref={textFsCardRef}
                            data-text-node-fullscreen-ui
                            className={`flex flex-col overflow-hidden rounded-2xl border shadow-2xl ${
                                isDark ? 'border-white/15 text-zinc-100' : 'border-zinc-200 text-zinc-900'
                            }`}
                            style={{
                                position: 'fixed',
                                ...(textFsDest ?? textNodeFullscreenDestRect()),
                                transformOrigin: '0 0',
                                transform: textFsTransform,
                                willChange: textFsPhase === 'show' ? undefined : 'transform',
                                backgroundColor: textNodeBackgroundColor || textFsSurfaceRef.current || (isDark ? 'var(--design-surface, #1f1f1f)' : 'var(--design-surface, #fff)'),
                                transition: textFsOriginRef.current
                                    ? `transform ${textFsPhase === 'exit' ? textFsExitMs : textFsEnterMs}ms ${UPLOAD_LIGHTBOX_MOTION_EASE}`
                                    : 'none',
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <div style={textFsContentStyle} className={`flex flex-wrap items-center justify-center gap-2 border-b px-3 py-1.5 ${isDark ? 'border-white/10' : 'border-zinc-200'}`}>
                                <TextNodeToolbar
                                    isDark={isDark}
                                    isFullscreen={isFullscreenEditing}
                                    backgroundColor={textNodeBackgroundColor}
                                    activeState={textToolbarState}
                                    onAction={applyMarkdownAction}
                                    onBackgroundColorChange={handleBackgroundColorChange}
                                    onCopy={handleCopyText}
                                    onToggleFullscreen={handleToggleFullscreen}
                                    nodeId={node.id}
                                    colorPins={textNodeColorPins}
                                />
                            </div>
                            <div
                                data-scrollable="true"
                                className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
                                style={{ ...textFsContentStyle, overscrollBehavior: 'contain' }}
                            >
                                <div
                                    ref={attachFullscreenRichEditor}
                                    data-node-type="text-node-rich-editor-fullscreen"
                                    data-node-id={node.id}
                                    contentEditable={!isAnalyzing && !isUpstreamTextLocked}
                                    suppressContentEditableWarning
                                    tabIndex={0}
                                    role="textbox"
                                    aria-label={tUi("全屏文本正文")}
                                    aria-multiline="true"
                                    className={`text-node-rich-root canvas-text-markdown mx-auto min-h-full w-full max-w-[800px] bg-transparent p-6 outline-none ${textNodeBodyFontClass}`}
                                    onMouseDown={(e) => {
                                        e.stopPropagation();
                                        if (e.button !== 0 || isAnalyzing || isUpstreamTextLocked) return;
                                        placeCaretInTextNodeRichEditor(e.currentTarget, e.clientX, e.clientY);
                                    }}
                                    onBlur={(e) => {
                                        if (isUpstreamTextLocked) return;
                                        const related = e.relatedTarget as HTMLElement | null;
                                        if (related?.closest('.text-node-rich-toolbar')) return;
                                        const next = finalizeTextNodeStorageText(
                                            serializeTextNodeRichEditor(e.currentTarget)
                                        );
                                        editInitTextRef.current = next;
                                        if (next !== displayedTextValueRaw) {
                                            persistTextValue(
                                                next,
                                                false,
                                                textNodeHasInlineMarkdown(next)
                                            );
                                        }
                                    }}
                                />
                            </div>
                        </div>
                    </div>,
                    document.body
                )
                : null}
        </div>
    );
};

export default TextNode;
