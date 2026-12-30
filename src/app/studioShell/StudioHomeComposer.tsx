import { useStudioHarnessSettings } from '../../utils/studioHarnessSettings';
import { ArrowUp, Settings2, SlidersHorizontal, ChevronDown, ChevronRight, Folder, Plus, Square, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import { antigravityVariant } from '../../config/antigravityModels';
import { geminiWebMode, geminiVideoMode } from '../../config/geminiWebModels';
import { flowVideoModel } from '../../config/flowWebModels';
import { withToolVisionChatModels } from '../../utils/toolVisionModels';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { toastSuccess } from '../../utils/toastStore';
import { StudioHomeWebModels } from './StudioHomeWebModels';
import { openStudioGenerationPrompt } from './studioGenerationPromptTransfer';
import { GeminiApiFormatDropdown } from '../../components/UI/GeminiApiFormatDropdown';
import { isGeminiChatModel, type GeminiChatApiFormat } from '../../utils/geminiChatApi';
import { PromptEnhanceControl } from '../../components/UI/PromptEnhanceControl';
import {
    appendChatAttachmentFiles,
    CHAT_FILE_ACCEPT,
    CHAT_MAX_ATTACHMENTS,
    type ChatPanelAttachmentFile,
} from '../../components/panels/chatAttachmentFiles';
import { ChatInputAttachThumb } from '../../components/panels/ChatInputAttachThumb';
import { ChatAttachHoverPreview } from '../../components/panels/ChatAttachHoverPreview';
import { PromptInputWithTags } from '../../components/nodes/genImageVideo/PromptInputWithTags';
import { VoiceInputControl, useVoiceSession } from '../../features/voiceInput';
import { dispatchGenPromptAtMentionApply } from '../../utils/atMentionPromptApply';
import { mentionedDesignConnectors, useEnabledDesignConnectorIds } from '../../utils/designConnectors';
import { STUDIO_CONNECTORS } from './studioConnectorCatalog';
import {
    buildGenPromptTextWithInsert,
    extractGenNodePromptFromContentEditable,
    GEN_PROMPT_FLUSH_EVENT,
    getGenNodePromptEditorElement,
} from '../../utils/genNodePromptContentEditable';
import type { PromptReferenceDisplayItem } from '../../utils/referenceStripAtTag';
import { ChatLocalSkillPermissionPopover } from '../../components/panels/ChatLocalSkillPermissionPopover';
import { SessionHarnessPresetPopover } from '../../components/panels/SessionHarnessPresetPopover';
import type { LocalSkillPermissionMode } from '../../utils/localSkillPermission';
import { isCodexChatModel, useCodexChatCatalog, codexEffortOptions } from '../../utils/codexChat';
import { getReasoningEffortOptionsForModel, normalizeReasoningEffortForModel, supportsReasoningEffortForModel, type ReasoningEffort } from '../../utils/reasoningEffort';
import { StudioHomeModeToggle } from './StudioHomeModeToggle';
import type { StudioHomeProductMode } from './studioHomeMode';
import { formatStudioProjectTime } from './studioShellStore';
import { useStudioHomeThreads } from './studioHomeThreads';
import { apiConfigManager } from '../../config';
import { revokeChatComposerEphemeralPreview, revokeChatComposerEphemeralPreviews } from '../../utils/chatLocalMedia';
import { Typewriter } from './Typewriter';
import { useModelListDisplay } from '../../hooks/useModelListDisplay';
import { listStudioHomeChatModels } from './studioHomeChat';
import { STUDIO_HOME_CHAT_HISTORY_OPTIONS } from './studioHomeChatMessages';
import { isDeepSeekOfficialChatModel } from '../../utils/deepseekOfficial';
import { isMimoOfficialChatModel, shouldShowMimoOfficialVideoSendMode } from '../../utils/mimoOfficial';
import { MimoOfficialVideoSendDropdown, useMimoOfficialVideoSendMode } from '../../components/UI/MimoOfficialVideoSendDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { isOpenRouterModel } from '../../config/openRouterModels';
import { supportsDeepSeekOfficialWebSearch } from '../../utils/deepseekAnthropicChat';
import { createStudioDeepSeekTranscriber } from './studioDeepSeekSpeech';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { localSkillWorkspaceName, sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { listStudioHomeLocalSkillWorkspaces } from './studioHomeLocalSkill';
import { useStudioContentTheme } from './studioContentTheme';
import { truncateLabelHead3 } from '../../config/api.constants';
import { ChatAgentSkillPicker } from '../../components/panels/ChatAgentSkillPicker';
import { HarnessSkillPackagePicker } from '../../components/panels/HarnessSkillPackagePicker';
import { StudioHarnessImagePrefs } from './StudioHarnessImagePrefs';
import { mergeChatAgentGenPrefs, saveChatAgentGenPrefs, saveChatAgentVideoPrefs } from '../../utils/chatAgentGenPrefs';
import { currentHarnessImagePrefs, currentHarnessVideoPrefs } from './studioHarnessImages';
import { StudioMessageQuote } from './StudioMessageQuote';
import type { StudioHomeLocalSkillQuote } from './studioHomeLocalSkillMessages';
import './studioHarnessComposer.css';
import { WorkspaceTooltip } from '../../features/projectWorkspace/WorkspaceTooltip';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { openProviderWebsite } from '../../features/apiAccess/openProviderWebsite';
import { findPromptWebLinks } from '../../utils/promptWebLinks';


const CHAT_SUGGESTIONS = [
    '帮我梳理一个创作思路',
    '把这段文案润色得更自然',
    '总结这段内容的重点',
    '帮我优化图片生成提示词',
];

const HARNESS_SUGGESTIONS = [
    '帮我写一篇文案，把灵感变成作品',
    '把常用流程写成一个专属 Skill',
    '根据我的想法，生成一张图片',
    '分析本地文件，提炼重点和结论',
    '整理资料，生成一份清晰的报告',
    '读取工作区内容，帮我找到关键信息',
];

export const STUDIO_HOME_PROMPT_NODE_ID = 'studio-home-chat';

function hasFileDrag(event: DragEvent) {
    return Array.from(event.dataTransfer?.types || []).includes('Files');
}

function attachmentPreviewKind(file: ChatPanelAttachmentFile): 'image' | 'video' | 'none' {
    const src = String(file.preview || '').trim();
    if (!src) return 'none';
    const video = Boolean(file.isVideo || file.type?.startsWith('video/'));
    const looksLikeVideo = video && (
        src.startsWith('blob:') ||
        /\/videos\//i.test(src) ||
        /\.(mp4|webm|mov|m4v|ogg)(\?|#|$)/i.test(src)
    );
    if (looksLikeVideo) return 'video';
    if (video || file.isImage || file.type?.startsWith('image/')) return 'image';
    return 'none';
}

export function StudioHomeComposer({
    value,
    onChange,
    files,
    onFilesChange,
    onOpenAttachment,
    quotedFrom,
    onClearQuote,
    modelId,
    onModelChange,
    reasoningEffort,
    onReasoningChange,
    geminiApiFormat = 'openai',
    onGeminiApiFormatChange,
    webSearchEnabled = false,
    onWebSearchChange,
    sending,
    voiceEnabled = true,
    placement = 'home',
    hasMessages = true,
    productMode = 'chat',
    workspaceLabel,
    workspacePath,
    onPickWorkspace,
    onCreateWorkspace,
    preparingWorkspace = false,
    onSelectWorkspace,
    permission = 'ask',
    onPermissionChange,
    preset = 'standard',
    onPresetChange,
    onOpenHarnessSettings,
    platformGroup = '',
    onPlatformGroupChange,
    historyCount = 50,
    onHistoryChange,
    onSubmit,
    onCancel,
    canvasSkillId,
    onCanvasSkillChange,
    skillPackageId,
    onSkillPackageChange,
    skillPackageScope,
    skillPackageRoot,
}: {
    value: string;
    voiceEnabled?: boolean;
    onChange: (next: string) => void;
    files: ChatPanelAttachmentFile[];
    onFilesChange: (next: ChatPanelAttachmentFile[] | ((prev: ChatPanelAttachmentFile[]) => ChatPanelAttachmentFile[])) => void;
    onOpenAttachment?: (file: ChatPanelAttachmentFile) => void;
    quotedFrom?: StudioHomeLocalSkillQuote | null;
    onClearQuote?: () => void;
    modelId: string;
    onModelChange: (modelId: string) => void;
    reasoningEffort: ReasoningEffort;
    onReasoningChange: (effort: ReasoningEffort) => void;
    geminiApiFormat?: GeminiChatApiFormat;
    onGeminiApiFormatChange?: (format: GeminiChatApiFormat) => void;
    webSearchEnabled?: boolean;
    onWebSearchChange?: (enabled: boolean) => void;
    sending: boolean;
    placement?: 'home' | 'thread';
    hasMessages?: boolean;
    productMode?: StudioHomeProductMode;
    workspaceLabel?: string;
    workspacePath?: string;
    onPickWorkspace?: () => void;
    onCreateWorkspace?: () => void;
    preparingWorkspace?: boolean;
    onSelectWorkspace?: (path: string) => void;
    permission?: LocalSkillPermissionMode;
    onPermissionChange?: (mode: LocalSkillPermissionMode) => void;
    preset?: string;
    onPresetChange?: (id: string) => void;
    onOpenHarnessSettings?: () => void;
    platformGroup?: string;
    onPlatformGroupChange?: (group: string) => void;
    historyCount?: number;
    onHistoryChange?: (count: number) => void;
    onSubmit: (text: string, interrupt?: boolean) => void;
    onCancel: () => void;
    canvasSkillId?: string;
    onCanvasSkillChange?: (id: string | null) => void;
    /** 技能包：会话范围和工作区目录用于建制作文件夹。 */
    skillPackageId?: string;
    onSkillPackageChange?: (id: string | null) => void;
    skillPackageScope?: string;
    skillPackageRoot?: string;
}) {
    const uiLanguage = useUiLanguage();
    const webChat = geminiWebMode(modelId);
    const localTools = productMode === 'local-skill' && !webChat;
    const musePill = productMode === 'chat' && placement === 'thread';
    const [optionsOpen, setOptionsOpen] = useState(false);
    const topControlsRef = useRef<HTMLDivElement>(null);
    const optionsBtnRef = useRef<HTMLButtonElement>(null);
    const suggestions = useMemo(() => (localTools ? HARNESS_SUGGESTIONS : CHAT_SUGGESTIONS).map(text => tUi(text)), [localTools, uiLanguage]);
    const { isDark } = useStudioContentTheme();
    const enabledConnectors = useEnabledDesignConnectorIds();
    const connectorMentions = useMemo(() => {
        if (!localTools) return [];
        const enabled = new Set(enabledConnectors.split(','));
        return STUDIO_CONNECTORS.filter(item => item.runtime && enabled.has(item.runtime.id)).map(({ runtime, name, icon: Icon, description }) => (
            { id: runtime!.id, name, token: runtime!.mention, icon: <Icon size={18} className="shrink-0" />, searchText: `${name} ${description}` }
        ));
    }, [localTools, enabledConnectors]);
    const [imagePrefs, setImagePrefs] = useState(currentHarnessImagePrefs);
    const [videoPrefs, setVideoPrefs] = useState(currentHarnessVideoPrefs);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const workspaceBtnRef = useRef<HTMLButtonElement>(null);
    const dragDepth = useRef(0);
    const fieldRef = useRef<HTMLDivElement>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const inputResize = useRef<{ pointerId: number; startY: number; height: number; next: number; raf: number | null } | null>(null);
    const [inputHeight, setInputHeight] = useState<number | null>(null);
    const [isResizingInput, setIsResizingInput] = useState(false);
    const clampInputHeight = (height: number) => Math.max(36, Math.min(240, Math.round(height)));
    const resizeInput = (height: number) => setInputHeight(clampInputHeight(height));
    // 拖动中直接写 CSS 变量并按帧合并，不走 React 渲染；松手再提交 state
    const finishInputResize = () => {
        const drag = inputResize.current;
        if (!drag) return;
        inputResize.current = null;
        if (drag.raf !== null) window.cancelAnimationFrame(drag.raf);
        fieldRef.current?.style.setProperty('--studio-composer-input-height', `${drag.next}px`);
        setInputHeight(drag.next);
        setIsResizingInput(false);
    };
    useEffect(() => () => {
        const raf = inputResize.current?.raf;
        if (raf != null) window.cancelAnimationFrame(raf);
    }, []);
    const [suggestionIndex, setSuggestionIndex] = useState(0);
    const [editorHasContent, setEditorHasContent] = useState(Boolean(value));
    useEffect(() => { setEditorHasContent(Boolean(value)); }, [value]);
    const [models, setModels] = useState(listStudioHomeChatModels);
    const [activeDropdown, setActiveDropdown] = useState<ChatModelDropdownActive>(null);
    const [dragActive, setDragActive] = useState(false);
    const [attachHover, setAttachHover] = useState<{
        rect: DOMRect;
        previewSrc: string;
        fileName: string;
        isVideo: boolean;
    } | null>(null);
    const [hint, setHint] = useState('');
    const openPromptLink = (event: React.MouseEvent | React.KeyboardEvent) => {
        const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-prompt-url]');
        if (!link || productMode !== 'local-skill') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'click' && !window.getSelection()?.isCollapsed) return;
        const url = findPromptWebLinks(link.textContent || '')[0];
        if (url?.start === 0) void openProviderWebsite(url.href).catch(() => setHint('无法打开链接，请复制网址后在浏览器打开'));
    };
    const [importing, setImporting] = useState(0);
    const importActive = useRef(true);
    useEffect(() => { importActive.current = true; return () => { importActive.current = false; }; }, []);
    const [workspaceOpen, setWorkspaceOpen] = useState(false);
    const [workspaceShowAll, setWorkspaceShowAll] = useState(false);
    const threads = useStudioHomeThreads();
    const { isModelHiddenInList } = useModelListDisplay();
    const voiceSession = useVoiceSession(STUDIO_HOME_PROMPT_NODE_ID);
    const voiceBusy = voiceSession.status !== 'idle';
    const promptReferenceItems = useMemo((): PromptReferenceDisplayItem[] => files.map((file, index) => {
        const kind = attachmentPreviewKind(file);
        return {
            position1Based: index + 1,
            mediaType: kind === 'video' ? 'video' : 'image',
            nodeName: file.displayName || file.name || `${kind === 'video' ? '视频' : '图片'}${index + 1}`,
            thumbSrc: kind === 'none' ? undefined : file.preview,
        };
    }), [files]);
    const expanded = !!quotedFrom || files.length > 0 || value.includes('\n') || value.length > (musePill ? 28 : 72);
    const hasDraft = Boolean(value.trim() || editorHasContent || files.length > 0);
    const syncEditorHasContent = () => {
        const editor = getGenNodePromptEditorElement(STUDIO_HOME_PROMPT_NODE_ID);
        setEditorHasContent(Boolean(editor && extractGenNodePromptFromContentEditable(editor).trim()));
    };
    useEffect(() => {
        if (quotedFrom) getGenNodePromptEditorElement(STUDIO_HOME_PROMPT_NODE_ID)?.focus();
    }, [quotedFrom]);
    const antigravity = antigravityVariant(modelId);
    const listedModels = useMemo(() => withToolVisionChatModels(models, [modelId])
        .filter(item => item.id === modelId || !isModelHiddenInList(item.id)), [models, modelId, isModelHiddenInList]);
    const selectedConfig = listedModels.find((item) => item.id === modelId);
    const selectWebModel = (id: string) => {
        setActiveDropdown(null);
        if (geminiWebMode(id)) { onModelChange(id); return; }
        const video = !!(flowVideoModel(id) || geminiVideoMode(id));
        if (!localTools) {
            const editor = getGenNodePromptEditorElement(STUDIO_HOME_PROMPT_NODE_ID);
            openStudioGenerationPrompt(editor ? extractGenNodePromptFromContentEditable(editor) : value, video ? 'video' : 'image', id);
            return;
        }
        const next = mergeChatAgentGenPrefs(video ? videoPrefs : imagePrefs, { auto: false, modelId: id, platformGroup: undefined });
        if (video) { setVideoPrefs(next); saveChatAgentVideoPrefs(next); }
        else { setImagePrefs(next); saveChatAgentGenPrefs(next); }
        toastSuccess(tUi(video ? '已更新视频生成模型' : '已更新图片生成模型'));
    };
    // 官渠 DeepSeek 时语音输入改用 DeepSeek ASR，其余模型保持浏览器识别 / Whisper
    const deepSeekTranscribe = useMemo(() => createStudioDeepSeekTranscriber(modelId), [modelId]);
    const deepSeekWebSearch = supportsDeepSeekOfficialWebSearch(modelId, apiConfigManager.getResolvedModelBaseUrl(modelId) || selectedConfig?.url, selectedConfig?.modelName);
    const googleWebSearch = modelId.startsWith('google:');
    const codexSelected = isCodexChatModel(modelId);
    useOpenRouterSendPlatform();
    const showKeyPicker = Boolean(
        onPlatformGroupChange &&
        !codexSelected && !antigravity && !webChat &&
        selectedConfig &&
        (productMode === 'local-skill' || shouldShowGatewayKeyPicker(selectedConfig, apiConfigManager.getGlobalBaseUrl())),
    );
    const codexCatalog = useCodexChatCatalog(codexSelected);
    const codexModel = codexCatalog.catalog?.models.find((item) => `codex-chat:${item.model}` === modelId);
    const codexOptions = useMemo(() => codexEffortOptions(codexModel), [codexModel]);
    const showReasoning = !antigravity && (codexSelected || supportsReasoningEffortForModel(modelId, selectedConfig?.modelName));
    const showGeminiFormat = !webChat && !antigravity && productMode !== 'local-skill' && !selectedConfig?.nativeChat && isGeminiChatModel(modelId, selectedConfig?.modelName) && Boolean(onGeminiApiFormatChange);
    const [mimoVideoSendMode, setMimoVideoSendMode] = useMimoOfficialVideoSendMode();
    const showMimoVideoSend = shouldShowMimoOfficialVideoSendMode({
        modelId,
        url: selectedConfig?.url,
        hasVideo: files.some((file) => Boolean(file.isVideo) || String(file.type || '').startsWith('video/')),
    });
    const showHistory = productMode === 'chat' && !codexSelected && !isDeepSeekOfficialChatModel(modelId) && !isMimoOfficialChatModel(modelId) && Boolean(onHistoryChange);

    useEffect(() => {
        const sync = () => setModels(listStudioHomeChatModels());
        sync();
        const unsub = apiConfigManager.subscribe(sync);
        return () => {
            unsub();
        };
    }, []);

    useEffect(() => {
        if (listedModels.length === 0) return;
        if (!modelId || !listedModels.some((item) => item.id === modelId)) {
            onModelChange(listedModels[0].id);
        }
    }, [modelId, listedModels, onModelChange]);

    useEffect(() => {
        if (!codexSelected || !codexOptions.length) return;
        if (!codexOptions.some((item) => item.value === reasoningEffort)) {
            onReasoningChange(codexModel?.defaultReasoningEffort || codexOptions[0].value);
        }
    }, [codexSelected, codexOptions, reasoningEffort, onReasoningChange, codexModel]);

    useEffect(() => {
        if (!workspaceOpen) {
            setWorkspaceShowAll(false);
            return;
        }
        const onDown = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (!target) return;
            if (workspaceBtnRef.current?.contains(target)) return;
            if (target.closest('[data-studio-workspace-menu]')) return;
            setWorkspaceOpen(false);
        };
        document.addEventListener('pointerdown', onDown, true);
        return () => document.removeEventListener('pointerdown', onDown, true);
    }, [workspaceOpen]);

    useEffect(() => {
        if (!optionsOpen) return;
        const onDown = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (!target) return;
            if (topControlsRef.current?.contains(target)) return;
            if (target.closest('.node-dropdown-menu, .studio-content-menu, .sketch-chat-popover, [role="menu"], [role="listbox"]')) return;
            setOptionsOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (activeDropdown) return;
            setOptionsOpen(false);
            optionsBtnRef.current?.focus();
        };
        document.addEventListener('pointerdown', onDown, true);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDown, true);
            document.removeEventListener('keydown', onKey);
        };
    }, [optionsOpen, activeDropdown]);

    const workspaces = listStudioHomeLocalSkillWorkspaces();
    const visibleWorkspaces = workspaceShowAll ? workspaces : workspaces.slice(0, 5);
    const hiddenWorkspaceCount = Math.max(0, workspaces.length - 5);
    const workspaceTime = (path: string) =>
        threads.find((thread) => thread.kind === 'local-skill' && sameLocalSkillRoot(thread.rootPath, path))?.updatedAt;

    const preferences = useStudioHarnessSettings();
    const submit = (alternate = false) => {
        if (preparingWorkspace) return;
        if (importing || files.some(file => file._pendingToken)) {
            setHint('正在读取附件，完成后即可发送');
            return;
        }
        const editor = getGenNodePromptEditorElement(STUDIO_HOME_PROMPT_NODE_ID);
        if (editor) editor.dispatchEvent(new CustomEvent(GEN_PROMPT_FLUSH_EVENT));
        const live = editor ? extractGenNodePromptFromContentEditable(editor) : value;
        const text = live.trim() || (files.length ? '' : placement === 'home' && productMode === 'chat' ? suggestions[suggestionIndex] || '' : '');
        const offline = localTools ? mentionedDesignConnectors(text).find(connector => !connector.enabled()) : undefined;
        if (offline) {
            setHint(`${offline.name} 连接器已停用，请先在工具页连接后再发送`);
            return;
        }
        if (!text && files.length === 0) {
            setHint(placement === 'thread' ? '先写一句后续要求，或附上参考文件' : '先写一句创作说明，或附上参考文件');
            return;
        }
        setHint('');
        onSubmit(text, productMode === 'local-skill' && sending ? (alternate ? preferences.busySend !== 'interrupt' : preferences.busySend === 'interrupt') : undefined);
    };

    const insertAttachmentTag = (index: number) => {
        const tag = `@${index + 1}`;
        const el = getGenNodePromptEditorElement(STUDIO_HOME_PROMPT_NODE_ID);
        setHint('');
        if (el) {
            const next = buildGenPromptTextWithInsert(el, tag);
            dispatchGenPromptAtMentionApply(el, { text: next.text, cursor: next.cursor, pillUpgrade: true });
            el.focus();
            return;
        }
        onChange(`${value}${tag}`);
    };

    const addFiles = (picked: File[]) => {
        if (preparingWorkspace) return;
        const remaining = CHAT_MAX_ATTACHMENTS - files.length;
        if (remaining <= 0) {
            setHint(`最多只能附加 ${CHAT_MAX_ATTACHMENTS} 个文件，请先移除部分附件`);
            return;
        }
        if (picked.length > remaining) {
            setHint(`还可以再附加 ${remaining} 个文件（最多 ${CHAT_MAX_ATTACHMENTS} 个）`);
        } else {
            setHint('');
        }
        setImporting(count => count + 1);
        void appendChatAttachmentFiles(picked.slice(0, Math.max(0, remaining)), files.length,
            onFilesChange,
            { warnUnsupported: true },
        ).finally(() => { if (importActive.current) setImporting(count => count - 1); });
    };

    const endDrag = () => {
        dragDepth.current = 0;
        setDragActive(false);
    };

    const placeholder = sending
        ? (productMode === 'local-skill' ? (preferences.busySend === 'queue' ? '补充要求，发送后并入当前任务' : '补充要求，发送后停止当前轮并处理') : '处理中…')
        : quotedFrom ? '描述你想如何修改或使用这段内容'
        : productMode === 'local-skill'
            ? (placement === 'home' ? '' : workspaceLabel ? '提出后续变更要求' : '选择本地工作区后开始')
        : placement === 'thread'
            ? (musePill ? '消息' : (hasMessages ? '继续对话，或描述你想改的地方' : '输入消息，或附上文件开始对话'))
            : '';

    const hasSessionOptions = musePill && (showHistory || showGeminiFormat || showMimoVideoSend || showKeyPicker || isOpenRouterModel(modelId) || deepSeekWebSearch || googleWebSearch);

    const modelDropdownNode = (
        <ChatModelDropdown
            scopeId="studio-home-chat"
            dropdownType="studio-home-chat-model"
            value={modelId}
            models={listedModels}
            isDark={isDark}
            activeDropdown={activeDropdown}
            setActiveDropdown={setActiveDropdown}
            onSelect={onModelChange}
            buttonLabel={webChat && selectedConfig ? `Gemini · ${tUi(selectedConfig.provider)}` : undefined}
            renderWebChannel={isTauriEnvironment() ? (channel, search) => (
                <StudioHomeWebModels channel={channel} search={search} isDark={isDark} chatId={modelId}
                    usePrefs={localTools} onSelect={selectWebModel}
                    imageId={localTools && !imagePrefs.auto ? imagePrefs.modelId : undefined}
                    videoId={localTools && !videoPrefs.auto ? videoPrefs.modelId : undefined} />
            ) : undefined}
            isModelHiddenInList={isModelHiddenInList}
            variant={productMode === 'local-skill' ? 'harness' : 'canvas'}
            menuPlacement={musePill ? 'above' : (productMode === 'local-skill' ? 'auto' : 'above')}
            menuAlign={musePill ? 'end' : undefined}
            menuMaxHeight={productMode === 'local-skill' ? 360 : undefined}
            showChannelBar
            buttonVariant="transparent"
            className="studio-home-model-picker !flex-none"
            menuClassName="studio-content-menu"
            effort={showReasoning ? {
                value: codexSelected ? reasoningEffort : normalizeReasoningEffortForModel(modelId, reasoningEffort, selectedConfig?.modelName),
                options: codexSelected ? codexOptions : getReasoningEffortOptionsForModel(modelId, selectedConfig?.modelName),
                onSelect: onReasoningChange,
                unavailableMessage: codexSelected ? (codexCatalog.loading ? '正在读取 Codex 思考档位…' : codexCatalog.error || '当前 Codex 未提供此模型的思考档位，请检测 Chat 连接') : undefined,
                onRetry: codexSelected ? codexCatalog.refresh : undefined,
            } : undefined}
        />
    );

    const attachInputNode = (
        <input
            ref={fileInputRef}
            type="file"
            accept={CHAT_FILE_ACCEPT}
            multiple
            className="hidden"
            onChange={(event) => {
                const picked = Array.from(event.target.files || []);
                event.target.value = '';
                if (picked.length) addFiles(picked);
            }}
        />
    );

    const sendButtonNode = (
        <button
            type="button"
            className="studio-send"
            onClick={() => {
                if (sending) onCancel();
                else submit();
            }}
            disabled={preparingWorkspace || (sending ? false : importing > 0 || files.some(file => !!file._pendingToken) || !value.trim() && files.length === 0)}
            aria-label={sending ? tUi("停止") : tUi("发送")}
        >
            {sending ? <Square size={12} strokeWidth={0} fill="currentColor" /> : <ArrowUp size={16} strokeWidth={2.2} />}
        </button>
    );

    const museControlsNode = musePill ? (
        <div ref={topControlsRef} className="studio-muse-controls">
            {modelDropdownNode}
            <button
                ref={optionsBtnRef}
                type="button"
                className={`studio-muse-controls__opts${optionsOpen ? ' is-open' : ''}${hasSessionOptions ? '' : ' is-minimal'}`}
                aria-label={tUi('会话选项')}
                aria-haspopup="dialog"
                aria-expanded={optionsOpen}
                title={tUi('会话选项')}
                onClick={() => setOptionsOpen((open) => !open)}
            >
                <SlidersHorizontal size={13.5} strokeWidth={1.8} />
            </button>
            {optionsOpen ? (
                <div className="studio-muse-options" role="dialog" aria-label={tUi('会话选项')}>
                    <div className="studio-muse-options__row">
                        <span className="studio-muse-options__label">{tUi('模式')}</span>
                        <StudioHomeModeToggle mode={productMode} locked />
                    </div>
                    {showHistory ? (
                        <div className="studio-muse-options__row">
                            <span className="studio-muse-options__label">{tUi('上下文')}</span>
                            <NodeParamDropdown
                                scopeId="studio-home-chat"
                                dropdownType="studio-home-history"
                                value={String(historyCount)}
                                options={STUDIO_HOME_CHAT_HISTORY_OPTIONS}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={(next) => onHistoryChange?.(Number(next))}
                                menuPlacement="above"
                                buttonVariant="bare"
                                className="studio-home-history-picker"
                                menuClassName="sketch-chat-popover studio-content-menu"
                                minMenuWidth={128}
                            />
                        </div>
                    ) : null}
                    {showGeminiFormat ? (
                        <div className="studio-muse-options__row">
                            <span className="studio-muse-options__label">{tUi('接口格式')}</span>
                            <GeminiApiFormatDropdown
                                nodeId="studio-home-chat"
                                dropdownType="studio-home-gemini-format"
                                value={geminiApiFormat}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={onGeminiApiFormatChange!}
                                menuPlacement="above"
                                buttonVariant="bare"
                                buttonClassName="studio-home-effort-picker shrink-0 text-xs"
                                menuClassName="w-44"
                            />
                        </div>
                    ) : null}
                    {showMimoVideoSend ? (
                        <div className="studio-muse-options__row">
                            <span className="studio-muse-options__label">{tUi('视频发送')}</span>
                            <MimoOfficialVideoSendDropdown
                                nodeId="studio-home-chat"
                                dropdownType="studio-home-mimo-video-send"
                                value={mimoVideoSendMode}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={setMimoVideoSendMode}
                                menuPlacement="above"
                                buttonVariant="bare"
                                buttonClassName="studio-home-effort-picker shrink-0 text-xs"
                            />
                        </div>
                    ) : null}
                    {(isOpenRouterModel(modelId) || deepSeekWebSearch || googleWebSearch) && onWebSearchChange ? (
                        <div className="studio-muse-options__row">
                            <span className="studio-muse-options__label">{tUi('联网搜索')}</span>
                            <label className="studio-muse-options__switch" title={googleWebSearch ? 'Google 官方 Search Grounding 实时联网搜索' : deepSeekWebSearch ? 'DeepSeek 官方联网搜索与读链接' : 'OpenRouter 平台联网搜索；按平台计费'}>
                                <input type="checkbox" checked={webSearchEnabled} onChange={event => onWebSearchChange(event.target.checked)} />
                                <span>{webSearchEnabled ? tUi('已开启') : tUi('已关闭')}</span>
                            </label>
                        </div>
                    ) : null}
                    {showKeyPicker ? (
                        <div className="studio-muse-options__row">
                            <span className="studio-muse-options__label">{tUi('线路 / Key')}</span>
                            <PlatformGroupPicker
                                nodeId="studio-home-chat"
                                platformGroup={platformGroup}
                                modelName={selectedConfig?.modelName}
                                modelId={modelId}
                                modelConfigId={modelId}
                                isDark={isDark}
                                onGroupChange={onPlatformGroupChange}
                                compact
                                buttonVariant="bare"
                                persistModelSettings
                                menuPlacement="above"
                                className="studio-home-key-picker"
                                menuClassName="studio-content-menu"
                            />
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    ) : null;

    return (
        <div
            ref={rootRef}
            className={`studio-composer${musePill ? ' is-muse-pill' : ''}`}
            data-chat-file-drop-zone="studio-home"
            data-composer-placement={placement}
            data-composer-mode={productMode}
            data-composer-muse={musePill ? 'true' : undefined}
            data-composer-has-draft={hasDraft ? 'true' : 'false'}
            data-composer-layout={expanded ? 'expanded' : 'single-line'}
            data-composer-drag-active={dragActive ? 'true' : 'false'}
            data-composer-busy={sending ? 'true' : 'false'}
            onDragEnter={(event) => {
                if ((sending && productMode !== 'local-skill') || !hasFileDrag(event)) return;
                event.preventDefault();
                dragDepth.current += 1;
                setDragActive(true);
            }}
            onDragOver={(event) => {
                if ((sending && productMode !== 'local-skill') || !hasFileDrag(event)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
            }}
            onDragLeave={() => {
                dragDepth.current = Math.max(0, dragDepth.current - 1);
                if (dragDepth.current === 0) setDragActive(false);
            }}
            onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                endDrag();
                if (sending && productMode !== 'local-skill') return;
                addFiles(Array.from(event.dataTransfer.files || []));
            }}
            onDragEnd={endDrag}
        >
            <div className="studio-composer__box">
                <div
                    className={`studio-composer-resize sketch-chat-input-resize-wrap ${isResizingInput ? 'sketch-chat-input-resize-wrap--active' : ''}`}
                    role="separator"
                    aria-label={tUi("调整输入框高度")}
                    aria-orientation="horizontal"
                    aria-valuemin={36}
                    aria-valuemax={240}
                    aria-valuenow={inputHeight ?? 36}
                    tabIndex={0}
                    title={tUi("上下拖动调整输入框高度")}
                    onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const height = fieldRef.current?.getBoundingClientRect().height ?? 36;
                        inputResize.current = {
                            pointerId: event.pointerId,
                            startY: event.clientY,
                            height,
                            next: clampInputHeight(height),
                            raf: null,
                        };
                        event.currentTarget.setPointerCapture(event.pointerId);
                        setIsResizingInput(true);
                    }}
                    onPointerMove={(event) => {
                        const drag = inputResize.current;
                        if (drag?.pointerId !== event.pointerId) return;
                        drag.next = clampInputHeight(drag.height + drag.startY - event.clientY);
                        if (drag.raf !== null) return;
                        drag.raf = window.requestAnimationFrame(() => {
                            drag.raf = null;
                            fieldRef.current?.style.setProperty('--studio-composer-input-height', `${drag.next}px`);
                        });
                    }}
                    onPointerUp={finishInputResize}
                    onPointerCancel={finishInputResize}
                    onLostPointerCapture={finishInputResize}
                    onKeyDown={(event) => {
                        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                        event.preventDefault();
                        event.stopPropagation();
                        resizeInput((fieldRef.current?.getBoundingClientRect().height ?? 36) + (event.key === 'ArrowUp' ? 20 : -20));
                    }}
                >
                    <div className="sketch-chat-input-resize-handle" />
                </div>
                <div className="studio-composer-drop" aria-hidden={!dragActive}>
                    {tUi("拖放到此处以附加")}</div>
                {quotedFrom && <StudioMessageQuote quote={quotedFrom} onClear={onClearQuote} />}
                {files.length || importing ? (
                    <div className="studio-attach-strip">
                        <div className="studio-attach-scroll">
                            {files.map((file, index) => {
                                const kind = attachmentPreviewKind(file);
                                if (kind === 'image' || kind === 'video' || file._pendingEncode) {
                                    return (
                                        <ChatInputAttachThumb
                                            key={`${file._assetId || file.name || 'f'}-${index}`}
                                            file={file}
                                            isDark={isDark}
                                            onSelect={() => insertAttachmentTag(index)}
                                            onHover={(rect, previewSrc, fileName, isVideo) => {
                                                setAttachHover({ rect, previewSrc, fileName, isVideo });
                                            }}
                                            onLeave={() => setAttachHover(null)}
                                            onRemove={() => {
                                                setAttachHover(null);
                                                onFilesChange((prev) => {
                                                    revokeChatComposerEphemeralPreview(prev[index]);
                                                    return prev.filter((_, itemIndex) => itemIndex !== index);
                                                });
                                                setHint('');
                                            }}
                                        />
                                    );
                                }
                                return (
                                <div key={`${file._assetId || file.name || 'f'}-${index}`} className="studio-attach-chip">
                                    {onOpenAttachment && !file.isImage && !file.isVideo ? <button type="button" className="studio-attach-read"
                                        title={tUi("阅读 {0}", file.displayName || file.name)} onClick={() => onOpenAttachment(file)}>
                                        {file.displayName || file.name || tUi("附件")}
                                    </button> : <span>{file.displayName || file.name || tUi("附件")}</span>}
                                    <button
                                        type="button"
                                        aria-label={tUi("移除附件")}
                                        onClick={() => {
                                            onFilesChange((prev) => {
                                                revokeChatComposerEphemeralPreview(prev[index]);
                                                return prev.filter((_, itemIndex) => itemIndex !== index);
                                            });
                                            setHint('');
                                        }}
                                    >
                                        <X size={10} strokeWidth={2.4} />
                                    </button>
                                </div>
                                );
                            })}
                        </div>
                        {importing ? <span className="studio-attach-status" role="status">{tUi("正在读取附件…")}</span> : null}
                        {files.length > 1 ? (
                            <button
                                type="button"
                                className="studio-attach-clear"
                                onClick={() => {
                                    setAttachHover(null);
                                    onFilesChange((prev) => {
                                        revokeChatComposerEphemeralPreviews(prev);
                                        return [];
                                    });
                                    setHint('');
                                }}
                            >
                                {tUi("清除")}</button>
                        ) : null}
                    </div>
                ) : null}
                <ChatAttachHoverPreview preview={attachHover} isDark={isDark} />
                <div className={`studio-muse-input-row${musePill ? ' is-muse' : ''}`}>
                    {musePill && !expanded ? (
                        <button
                            type="button"
                            className="studio-icon-btn studio-muse-plus"
                            aria-label={tUi("上传图片或视频")}
                            title={tUi("上传图片或视频（最多{0}个）", CHAT_MAX_ATTACHMENTS)}
                            disabled={preparingWorkspace || sending}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <Plus size={18} strokeWidth={1.85} />
                        </button>
                    ) : null}
                    {musePill ? attachInputNode : null}
                    <div
                        ref={fieldRef}
                        className="studio-composer-field"
                        onClickCapture={openPromptLink}
                        onKeyDownCapture={(event) => {
                            if (event.key === 'Enter' && event.target instanceof HTMLAnchorElement) openPromptLink(event);
                        }}
                        style={inputHeight === null ? undefined : { '--studio-composer-input-height': `${inputHeight}px` } as CSSProperties}
                        onCompositionStartCapture={() => setEditorHasContent(true)}
                        onCompositionEndCapture={syncEditorHasContent}
                        onInputCapture={syncEditorHasContent}
                        onPasteCapture={(event) => {
                            const pasted = Array.from(event.clipboardData?.files || []);
                            if (!pasted.length) return;
                            event.preventDefault();
                            event.stopPropagation();
                            addFiles(pasted);
                        }}
                    >
                        {!value && !editorHasContent && !voiceBusy ? (
                            <span className="studio-composer-placeholder">
                                {placeholder ? tUi(placeholder) : (
                                    <Typewriter key={`${productMode}-${uiLanguage}`} text={suggestions} onActiveIndexChange={setSuggestionIndex} />
                                )}
                            </span>
                        ) : null}
                        <PromptInputWithTags
                            detectWebLinks={productMode === 'local-skill'}
                            disabled={preparingWorkspace}
                            nodeId={STUDIO_HOME_PROMPT_NODE_ID}
                            nodeType="studio-chat"
                            value={value}
                            onChange={(next) => {
                                setHint('');
                                onChange(next);
                            }}
                            placeholder=""
                            isDark={isDark}
                            editorLabel={placement === 'thread' ? tUi("后续要求") : tUi("创作说明")}
                            atMentionVariant="studio"
                            atMentionPreferAbove
                            promptReferenceItems={promptReferenceItems}
                            connectorAtMentionItems={connectorMentions}
                            auxiliaryPromptEditMode
                            compactFloatingPromptPanel
                            onEnterSubmit={
                                productMode !== 'local-skill' || preferences.sendKey === 'enter'
                                    ? () => {
                                        if (sending && productMode !== 'local-skill') onCancel();
                                        else submit();
                                    }
                                    : undefined
                            }
                            onCmdEnterSubmit={() => {
                                if (sending && productMode !== 'local-skill') onCancel();
                                else submit(productMode === 'local-skill' && preferences.sendKey === 'enter');
                            }}
                        />
                    </div>
                    {musePill && !expanded ? (
                        <div className={`studio-muse-actions${isDark ? ' sketch-chat-toolbar-dark' : ''}`}>
                            {museControlsNode}
                            <span className="studio-muse-actions__sep" aria-hidden="true" />
                            {hasDraft && !sending && !voiceBusy ? (
                                <PromptEnhanceControl
                                    kind="chat"
                                    value={value}
                                    onChange={onChange}
                                    isDark={isDark}
                                    scopeId="studio-home-chat"
                                    mediaCount={files.length}
                                    disabled={sending}
                                    variant="icon"
                                    fallbackModelId={codexSelected || antigravity || webChat ? undefined : modelId}
                                    reasoningEffort={reasoningEffort}
                                />
                            ) : null}
                            {voiceEnabled && (voiceBusy || (!hasDraft && !sending)) ? (
                                <VoiceInputControl
                                    nodeId="studio-home-chat"
                                    value={value}
                                    onChange={onChange}
                                    isDark={isDark}
                                    disabled={sending}
                                    transcribe={deepSeekTranscribe}
                                />
                            ) : null}
                            {(sending || hasDraft || !voiceEnabled) ? sendButtonNode : null}
                        </div>
                    ) : null}
                </div>
                {musePill && expanded ? (
                    <div className={`studio-muse-expanded-bar${isDark ? ' sketch-chat-toolbar-dark' : ''}`}>
                        <button
                            type="button"
                            className="studio-icon-btn studio-muse-plus"
                            aria-label={tUi("上传图片或视频")}
                            title={tUi("上传图片或视频（最多{0}个）", CHAT_MAX_ATTACHMENTS)}
                            disabled={preparingWorkspace || sending}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <Plus size={18} strokeWidth={1.85} />
                        </button>
                        <div className="studio-muse-actions">
                            {museControlsNode}
                            <span className="studio-muse-actions__sep" aria-hidden="true" />
                            {hasDraft && !sending && !voiceBusy ? (
                                <PromptEnhanceControl
                                    kind="chat"
                                    value={value}
                                    onChange={onChange}
                                    isDark={isDark}
                                    scopeId="studio-home-chat"
                                    mediaCount={files.length}
                                    disabled={sending}
                                    variant="icon"
                                    fallbackModelId={codexSelected || antigravity || webChat ? undefined : modelId}
                                    reasoningEffort={reasoningEffort}
                                />
                            ) : null}
                            {voiceEnabled && (voiceBusy || (!hasDraft && !sending)) ? (
                                <VoiceInputControl
                                    nodeId="studio-home-chat"
                                    value={value}
                                    onChange={onChange}
                                    isDark={isDark}
                                    disabled={sending}
                                    transcribe={deepSeekTranscribe}
                                />
                            ) : null}
                            {(sending || hasDraft || !voiceEnabled) ? sendButtonNode : null}
                        </div>
                    </div>
                ) : null}
                {hint && !importing ? <p className="studio-composer-hint" role="status">{hint}</p> : null}
                {!musePill ? (
                <div className="studio-composer-bar">
                    <div className="studio-composer-bar-left">
                        <button
                            type="button"
                            className="studio-icon-btn"
                            aria-label={tUi("上传图片或视频")}
                            title={tUi("上传图片或视频（最多{0}个）", CHAT_MAX_ATTACHMENTS)}
                            disabled={preparingWorkspace || (sending && productMode !== 'local-skill')}
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <Plus size={16} strokeWidth={1.75} />
                        </button>
                        {attachInputNode}
                        {modelDropdownNode}
                        {showMimoVideoSend ? (
                            <MimoOfficialVideoSendDropdown
                                nodeId="studio-home-chat"
                                dropdownType="studio-home-mimo-video-send"
                                value={mimoVideoSendMode}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={setMimoVideoSendMode}
                                menuPlacement="above"
                                buttonVariant="bare"
                                buttonClassName="studio-home-effort-picker shrink-0 text-xs"
                            />
                        ) : null}
                        {showGeminiFormat ? (
                            <GeminiApiFormatDropdown
                                nodeId="studio-home-chat"
                                dropdownType="studio-home-gemini-format"
                                value={geminiApiFormat}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={onGeminiApiFormatChange!}
                                menuPlacement="above"
                                buttonVariant="bare"
                                buttonClassName="studio-home-effort-picker shrink-0 text-xs"
                                menuClassName="w-44"
                            />
                        ) : null}
                        {(isOpenRouterModel(modelId) || deepSeekWebSearch || googleWebSearch) && onWebSearchChange ? <label className="sketch-chat-web-chip" title={googleWebSearch ? 'Google 官方 Search Grounding 实时联网搜索' : deepSeekWebSearch ? 'DeepSeek 官方联网搜索与读链接' : 'OpenRouter 平台联网搜索；按平台计费'}>
                            <input type="checkbox" checked={webSearchEnabled} onChange={event => onWebSearchChange(event.target.checked)} />
                            <span>联网</span>
                        </label> : null}
                        {localTools ? <><span className="studio-composer-sep" aria-hidden="true" /><span className="studio-harness-icon-tools">
                            <StudioHarnessImagePrefs prefs={imagePrefs} onChange={next => { setImagePrefs(next); saveChatAgentGenPrefs(next); }} imageConfigs={apiConfigManager.getConfigsByType('Image')} isDark={isDark} />
                            <StudioHarnessImagePrefs prefs={videoPrefs} onChange={next => { setVideoPrefs(next); saveChatAgentVideoPrefs(next); }} imageConfigs={[]} videoConfigs={apiConfigManager.getConfigsByType('Video')} isDark={isDark} />
                            <ChatAgentSkillPicker
                                variant="harness"
                                isDark={isDark}
                                value={canvasSkillId}
                                onChange={(id) => onCanvasSkillChange?.(id)}
                                menuPlacement="auto"
                                disabled={sending}
                                title={tUi("选择本次对话使用的 Skill")}
                            />
                            {onSkillPackageChange ? (
                                <HarnessSkillPackagePicker value={skillPackageId} scope={skillPackageScope} rootPath={skillPackageRoot}
                                    onChange={onSkillPackageChange} disabled={sending} isDark={isDark} />
                            ) : null}
                        </span></> : null}
                    </div>
                    <div className={`studio-composer-bar-right${isDark ? ' sketch-chat-toolbar-dark' : ''}`}>
                        <PromptEnhanceControl
                            kind="chat"
                            value={value}
                            onChange={onChange}
                            isDark={isDark}
                            scopeId="studio-home-chat"
                            mediaCount={files.length}
                            disabled={sending}
                            variant="icon"
                            fallbackModelId={codexSelected || antigravity || webChat ? undefined : modelId}
                            reasoningEffort={reasoningEffort}
                        />
                        {voiceEnabled && <VoiceInputControl
                            nodeId="studio-home-chat"
                            value={value}
                            onChange={onChange}
                            isDark={isDark}
                            disabled={sending}
                            transcribe={deepSeekTranscribe}
                        />}
                        {sending && productMode === 'local-skill' && (value.trim() || files.length > 0) ? <button type="button" className="studio-send" title={preferences.busySend === 'queue' ? tUi("并入当前任务") : tUi("停止当前轮并发送")} aria-label={preferences.busySend === 'queue' ? tUi("并入当前任务") : tUi("停止当前轮并发送")} onClick={() => submit()}><ArrowUp size={16} /></button> : null}
                        {sendButtonNode}
                    </div>
                </div>
                ) : null}
            </div>
            <WorkspaceTooltip rootRef={rootRef} />
            {!musePill ? (
            <div className="studio-composer-dock">
                <StudioHomeModeToggle mode={productMode} locked={placement === 'thread'} />
                {showHistory ? (
                    <NodeParamDropdown
                        scopeId="studio-home-chat"
                        dropdownType="studio-home-history"
                        value={String(historyCount)}
                        options={STUDIO_HOME_CHAT_HISTORY_OPTIONS}
                        isDark={isDark}
                        activeDropdown={activeDropdown}
                        setActiveDropdown={setActiveDropdown}
                        onSelect={(next) => onHistoryChange?.(Number(next))}
                        menuPlacement="above"
                        buttonVariant="bare"
                        className="studio-home-history-picker"
                        menuClassName="sketch-chat-popover studio-content-menu"
                        minMenuWidth={120}
                    />
                ) : null}
                {productMode === 'local-skill' ? (
                    <>
                        <button
                            ref={workspaceBtnRef}
                            type="button"
                            className={`studio-pill studio-home-workspace-picker${workspaceOpen ? ' is-open' : ''}`}
                            aria-haspopup="menu"
                            aria-expanded={workspaceOpen}
                            title={workspacePath || workspaceLabel || tUi("选择本地工作区")}
                            onClick={() => setWorkspaceOpen((open) => !open)}
                        >
                            <Folder size={14} strokeWidth={1.75} />
                            <span>{workspaceLabel ? truncateLabelHead3(workspaceLabel, 5) : tUi('选择工作区')}</span>
                            {workspaceOpen ? <ChevronDown size={12} strokeWidth={2} /> : <ChevronRight size={12} strokeWidth={2} />}
                        </button>
                        <FloatingPortalMenu
                            open={workspaceOpen}
                            anchorRef={workspaceBtnRef}
                            isDark={isDark}
                            placement="above"
                            dataPortalAttr="data-studio-workspace-menu"
                            className="studio-workspace-menu studio-content-menu"
                        >
                            {onCreateWorkspace && <button type="button" onClick={() => { setWorkspaceOpen(false); onCreateWorkspace(); }}><Plus size={15} /><span>{tUi('新建工作区')}</span></button>}
                            {workspaces.length === 0 ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setWorkspaceOpen(false);
                                        onPickWorkspace?.();
                                    }}
                                >
                                    <Folder size={15} strokeWidth={1.75} />
                                    <span>{tUi("选择本机工作区目录")}</span>
                                </button>
                            ) : (
                                <>
                                    {visibleWorkspaces.map((path) => {
                                        const active = sameLocalSkillRoot(path, workspacePath);
                                        const updatedAt = workspaceTime(path);
                                        return (
                                            <button
                                                key={path}
                                                type="button"
                                                className={active ? 'is-active' : ''}
                                                title={path}
                                                onClick={() => {
                                                    if (!active) onSelectWorkspace?.(path);
                                                    setWorkspaceOpen(false);
                                                }}
                                            >
                                                <Folder size={15} strokeWidth={1.75} />
                                                <span>{localSkillWorkspaceName(path)}</span>
                                                {updatedAt ? (
                                                    <em className="studio-workspace-menu__time">
                                                        {formatStudioProjectTime(updatedAt)}
                                                    </em>
                                                ) : null}
                                            </button>
                                        );
                                    })}
                                    {hiddenWorkspaceCount > 0 ? (
                                        <button
                                            type="button"
                                            className="studio-workspace-menu__more"
                                            onClick={() => setWorkspaceShowAll((open) => !open)}
                                        >
                                            {workspaceShowAll ? tUi("收起显示") : tUi("展开显示（{0}）", hiddenWorkspaceCount)}
                                        </button>
                                    ) : null}
                                    <div role="separator" />
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setWorkspaceOpen(false);
                                            onPickWorkspace?.();
                                        }}
                                    >
                                        <Plus size={15} strokeWidth={1.75} />
                                        <span>{tUi("添加本机工作区")}</span>
                                    </button>
                                </>
                            )}
                        </FloatingPortalMenu>
                    </>
                ) : null}
                <div className="studio-composer-dock-end">
                    {productMode === 'local-skill' && webChat && <span className="text-xs opacity-65">{tUi('网页对话，不调用本地工具')}</span>}
                    {localTools ? (
                        <>
                            <button type="button" className="studio-pill" aria-label={tUi("Harness 设置")} title={tUi("对话设置、插件和 Agent 预设")} onClick={onOpenHarnessSettings}><Settings2 size={14} /></button>
                            <div className="studio-home-preset-picker">
                                <SessionHarnessPresetPopover disabled={sending} value={preset} onChange={(next) => onPresetChange?.(next)} labelLimit={5} isDark={isDark} />
                            </div>
                            <ChatLocalSkillPermissionPopover
                                value={permission}
                                onChange={(next) => onPermissionChange?.(next)}
                                isDark={isDark}
                                workspaceLabel={workspaceLabel}
                                showCanvasAccess={false}
                                coding
                            />
                        </>
                    ) : null}
                    {showKeyPicker ? (
                        <PlatformGroupPicker
                            nodeId={productMode === 'local-skill' ? 'studio-home-local-skill' : 'studio-home-chat'}
                            platformGroup={platformGroup}
                            modelName={selectedConfig?.modelName}
                            modelId={modelId}
                            modelConfigId={modelId}
                            isDark={isDark}
                            onGroupChange={onPlatformGroupChange}
                            compact
                            truncateHead3={productMode === 'local-skill'}
                            truncateHeadLen={productMode === 'local-skill' ? 5 : undefined}
                            buttonVariant="bare"
                            persistModelSettings={productMode !== 'local-skill'}
                            menuPlacement="above"
                            className="studio-home-key-picker"
                            menuClassName="studio-content-menu"
                        />
                    ) : null}
                </div>
            </div>
            ) : null}
        </div>
    );
}
