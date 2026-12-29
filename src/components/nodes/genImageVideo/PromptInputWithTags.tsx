import React, { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Music, Video } from 'lucide-react';
import { GenPromptAtMentionDropdown } from './GenPromptAtMentionDropdown';
import { splitPromptConnectorTags } from '../../../utils/promptConnectorTags';
import {
    AT_MENTION_DROPDOWN_MAX_HEIGHT,
    AT_MENTION_DROPDOWN_WIDTH,
    computeAtMentionDropdownPosition,
} from '../../../utils/atMentionDropdownPosition';
import { isGenPromptRefFloatingTarget } from '../../UI/PromptTextareaWithAssetAtMention';
import { findActiveAtMentionRange, isBareAtMentionTrigger } from '../../../utils/atMentionText';
import {
    getCursorOffsetInGenPromptEditable,
    getAtMentionAnchorClientRect,
    getPlainTextOffsetBeforeElement,
    normalizeGenNodePromptEditableDom,
    readGenPromptSelectionOffsets,
    saveGenPromptCursorPos,
    setCursorToOffsetInEditable,
    setGenPromptSelectionInEditable,
} from '../../../utils/promptEditableCursor';
import {
    extractGenNodePromptFromContentEditable,
    GEN_PROMPT_APPLY_TEXT_EVENT,
    GEN_PROMPT_FLUSH_EVENT,
    GEN_PROMPT_PENDING_REF_PILL_UPGRADE,
    genNodePromptTextsEquivalent,
    genPromptPasteNeedsRichRebuild,
    insertPlainTextAtGenPromptSelection,
    replacePromptReferenceTokenAtPill,
    type GenPromptApplyTextDetail,
} from '../../../utils/genNodePromptContentEditable';
import {
    PROMPT_INNER_SCROLL_CLASS,
    PROMPT_WRAPPER_COLLAPSED_CLASS,
    PROMPT_WRAPPER_EXPANDED_CLASS,
} from '../../../utils/promptScrollShellClasses';
import {
    PROMPT_EXPANDED_ABSOLUTE_MAX_PX,
    PROMPT_EXPANDED_MIN_PX,
    computeGenPromptExpandedMaxHeightPx,
} from './constants/genPromptLayoutConstants';
import {
    GEN_FLOATING_PROMPT_COLLAPSED_PX,
    GEN_FLOATING_PROMPT_EXPANDED_PX,
} from '../../../constants/genPromptComposerLayout';
import { useIsCanvasViewInteracting } from '../../../hooks/useIsCanvasViewInteracting';
import type { AtMentionImageAssetItem, SeedanceMaterialItem } from './types/genImageVideoNodeTypes';
import { parsePromptReferenceTokenPosition, referenceStripSlotTag, referenceStripTypeLabel, removePromptReferenceTokenAtOffset, type PromptReferenceDisplayItem } from '../../../utils/referenceStripAtTag';
import { PromptExpandButton } from '../PromptExpandButton';
import { PromptComposerPopup } from '../PromptComposerPopup';
import { usePromptExpandMode } from '../../../utils/promptExpandMode';
import { useVoiceSession } from '../../../features/voiceInput';
import '../../../features/voiceInput/voiceInput.css';
import { PromptRefPillSwitchPopover } from './PromptRefPillSwitchPopover';
import { PromptReferenceHoverPreview } from './PromptReferenceHoverPreview';
import { splitPromptByMagicItems } from '../../../utils/focusEditPrompt';
import type { MagicItemPayload } from '../../../types/focusEdit';
import { FOCUS_EDIT_LEVEL_LABELS } from '../../../types/focusEdit';
import {
    tryAppendPromptMarkdownSegmentToDom,
    markPromptMarkdownDomDirty,
} from '../../../utils/textNodeMarkdownDom';
import {
    appendPromptTextSegmentToDom,
    createSmartEditProtocolChip,
    promptRefPillsNeedContentRefresh,
    promptRefTagsNeedPillRender,
    refreshPromptReferencePillsInDom,
} from '../../../utils/promptReferenceTagDom';
import { SMART_EDIT_PROTOCOL_TAG_RE, splitPromptByProtocolTags } from '../../../features/smartEdit/protocol';
import {
    appendPromptChipCaretAnchor,
    findChipToRemoveOnDeleteKey,
    normalizePromptChipEditableDom,
    stripSpuriousChipSpacesOnly,
    placeCursorBeforePromptChip,
} from '../../../utils/promptChipCaret';
import { tryPlaceCaretInGenPromptEditableFromPoint } from '../../../utils/domSelectionFromPoint';
import {
    buildGenPromptTextAfterAtMentionSelect,
    buildGenPromptTextAfterReferenceSlotSelect,
    dispatchGenPromptAtMentionApply,
} from '../../../utils/atMentionPromptApply';
import {
    buildAtMentionNavItems,
    type AtMentionNavItem,
    type AtMentionConnectorItem,
} from '../../../utils/atMentionDropdownNav';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../../utils/ossThumbLodUrl';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { countPromptCharacters } from '../../../utils/promptCharacterCount';
import { findPromptWebLinks, refreshPromptWebLinks } from '../../../utils/promptWebLinks';


/** 只动画提示词壳高度，底栏保持文档流，避免 translate 叠到文字上 */
const PROMPT_SHELL_EXPAND_MS = 150;
/**
 * 打字停顿多久后把编辑区文案写回 node.prompt。写回会触发 App 整树渲染，原来 220ms
 * 在连续打字时约每 0.2s 一次；生成按钮 / useGeneration 读取前都会 flushGenNodePromptEditor，
 * 失焦、提交、卸载也会立即 flush，所以拉长停顿不会读到旧稿。
 */
const PROMPT_PARENT_SYNC_IDLE_MS = 600;
const PROMPT_SHELL_EXPAND_EASE = 'cubic-bezier(0.2, 0, 0, 1)';

function cancelPromptShellAnimations(anims: Animation[]) {
    for (const anim of anims) {
        try {
            anim.cancel();
        } catch {
            /* ignore */
        }
    }
}

function playPromptShellHeight(shell: HTMLElement, fromPx: number, toPx: number): {
    animations: Animation[];
    finished: Promise<void>;
} {
    const anim = shell.animate(
        [{ height: `${fromPx}px` }, { height: `${toPx}px` }],
        {
            duration: PROMPT_SHELL_EXPAND_MS,
            easing: PROMPT_SHELL_EXPAND_EASE,
            fill: 'forwards',
        },
    );
    const finished = anim.finished.catch(() => undefined).then(() => {
        try {
            anim.commitStyles();
        } catch {
            /* WebView 偶发 */
        }
        try {
            anim.cancel();
        } catch {
            /* ignore */
        }
        shell.style.height = `${toPx}px`;
    });
    return { animations: [anim], finished };
}

/**
 * 绘画/视频提示词区：关闭 markdown 加粗/斜体等富文本渲染，仅普通字符 + @参考 pill。
 * 用于验证「有加粗就光标跳动」；确认后可改回走 tryAppendPromptMarkdownSegmentToDom。
 */
const GEN_PROMPT_PLAIN_TEXT_DISPLAY = true;
const EMPTY_CONNECTOR_MENTIONS: AtMentionConnectorItem[] = [];

export interface PromptInputWithTagsProps {
    nodeId: string;
    editorLabel?: string;
    referenceSectionLabel?: string;
    atMentionVariant?: 'default' | 'studio';
    connectorAtMentionItems?: AtMentionConnectorItem[];
    detectWebLinks?: boolean;
    nodeType?: string;
    value: string;
    onChange: (newValue: string) => void;
    onDeleteTag?: (tagContent: string) => void; // 删除标签时的回调，用于同步删除镜头节点
    placeholder: string;
    isDark: boolean;
    videoUrl?: string; // 视频URL，用于显示tooltip
    /** Jimeng Seedance 多素材：输入 @ 时弹出引用列表（图片1/视频1 等） */
    seedanceMaterials?: SeedanceMaterialItem[];
    /** AI 绘画：输入 @ 弹出资产分类面板 */
    assetAtMentionItems?: AtMentionImageAssetItem[];
    assetAtMentionCategories?: string[];
    onSelectAssetAtMention?: (item: AtMentionImageAssetItem) => void | Promise<void>;
    /** 内联「运镜」面板打开时：显示文本光标/可选中文本，便于看到插入位置 */
    auxiliaryPromptEditMode?: boolean;
    /** 提示词区纵向展开（由节点 settings 持久化） */
    promptExpanded?: boolean;
    onPromptExpandedChange?: (expanded: boolean) => void;
    /** 画布功能选了「弹出」且父级要把整块编辑界面挪走时，点放大走这里，不拉高本区 */
    onComposerPopupToggle?: () => void;
    /** 紧凑模式悬浮提示词面板：外层 max-h 较小，展开时须用 max-h-full 避免内容画出卡片 */
    compactFloatingPromptPanel?: boolean;
    /** 紧凑预览区点击打开面板后，请求输入框直接进入编辑态 */
    compactAutoFocusSeq?: number;
    /** 画布 zoom / 补偿 scale 等变化时传入，驱动重新测量是否溢出（否则双箭头展开按钮可能不出现） */
    promptOverflowRemeasureKey?: string | number;
    /** 有参考图缩略图行时，放大钮挂到该行右侧而非提示词壳内 */
    expandControlOnReferenceStrip?: boolean;
    /** 子组件上报放大钮节点，供参考图行 trailing 渲染 */
    onExpandControlChange?: (control: React.ReactNode) => void;
    /** 工作区 Dock 等场景始终显示展开/收起按钮，不必等到文本溢出。 */
    alwaysShowExpandControl?: boolean;
    /** 焦点编辑 magic_item 缩略图缓存 markId → dataUrl */
    focusEditThumbCache?: Record<string, string>;
    /** 参考条槽位元数据：用于将 @1 渲染为带缩略图的 pill（底层仍存 @1） */
    promptReferenceItems?: PromptReferenceDisplayItem[];
    /** Ctrl/Cmd+Enter 快捷提交（文字节点 composer 等） */
    onCmdEnterSubmit?: () => void;
    /** Enter（非 Shift）提交；对话/harness 底栏用。弹层打开时仍优先选中 @ 项。 */
    onEnterSubmit?: () => void;
    /** 底部创作输入框：@ 菜单优先贴在光标上方。 */
    atMentionPreferAbove?: boolean;
    /** 向外暴露 contentEditable，供参考图缩略条按当前光标插入 @ 标签 */
    editorRef?: React.Ref<HTMLDivElement | null>;
    /** 生成期间锁定编辑 */
    disabled?: boolean;
    /** 改图等场景：粘贴单个 http(s) 图片链接时转成参考图，而不是正文 */
    onPasteReferenceUrl?: (url: string) => void | Promise<void>;
}

export const PromptInputWithTags: React.FC<PromptInputWithTagsProps> = ({
    nodeId,
    editorLabel,
    referenceSectionLabel,
    atMentionVariant,
    connectorAtMentionItems = EMPTY_CONNECTOR_MENTIONS,
    detectWebLinks = false,
    nodeType,
    value,
    onChange,
    onDeleteTag: _onDeleteTag,
    placeholder,
    isDark,
    videoUrl,
    seedanceMaterials,
    assetAtMentionItems,
    assetAtMentionCategories,
    onSelectAssetAtMention,
    auxiliaryPromptEditMode = false,
    promptExpanded = false,
    onPromptExpandedChange: onPromptExpandedChangeProp,
    onComposerPopupToggle,
    compactFloatingPromptPanel = false,
    compactAutoFocusSeq = 0,
    promptOverflowRemeasureKey,
    expandControlOnReferenceStrip = false,
    onExpandControlChange,
    alwaysShowExpandControl = false,
    focusEditThumbCache = {},
    promptReferenceItems = [],
    onCmdEnterSubmit,
    onEnterSubmit,
    atMentionPreferAbove = false,
    editorRef: externalEditorRef,
    disabled = false,
    onPasteReferenceUrl,
}) => {
    useUiLanguage();
    const voiceSession = useVoiceSession(nodeId);
    const voiceListening = voiceSession.status !== 'idle';
    const editableRef = useRef<HTMLDivElement>(null);
    const connectorIconsRef = useRef<HTMLDivElement>(null);
    /** 包住提示词编辑区，内容过高时在此容器内滚动，避免滚轮冒泡到画布缩放 */
    const promptScrollContainerRef = useRef<HTMLDivElement>(null);
    const [isFocused, setIsFocused] = useState(false);
    const [isPromptEditing, setIsPromptEditing] = useState(false);
    const updateTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** 大段粘贴：延后父级 setNodes，先让浏览器画出 DOM，避免卡手 */
    const pasteParentSyncRafRef = useRef<number | null>(null);
    /**
     * 本地 DOM 已超前、父级 node.prompt 尚未追上（220ms 防抖 / 粘贴 rAF+startTransition）。
     * 失焦或 isGenerating 触发的 value 回写不得在此期间用旧空串盖掉 DOM。
     */
    const pendingParentSyncRef = useRef(false);
    const lastValueRef = useRef(value);
    const valueRef = useRef(value);
    valueRef.current = value;
    const isComposingRef = useRef(false); // 【新增】IME composition状态
    const [showAtDropdown, setShowAtDropdown] = useState(false);
    const [showAssetAtDropdown, setShowAssetAtDropdown] = useState(false);
    const [assetDropdownPos, setAssetDropdownPos] = useState<{ left: number; top: number }>({ left: 24, top: 120 });
    const [assetDropdownAnchored, setAssetDropdownAnchored] = useState(false);
    const [assetCategoryView, setAssetCategoryView] = useState<string | null>(null);
    const [atMentionSearchQuery, setAtMentionSearchQuery] = useState('');
    const [assetAtActiveIndex, setAssetAtActiveIndex] = useState(0);
    const [atCursor, setAtCursor] = useState(0);
    const [atActiveIndex, setAtActiveIndex] = useState(0);
    const pendingCursorAfterRef = useRef<number | null>(null);
    /** 单击落点视口坐标：进编辑 / DOM 归一化后按像素还原光标，避免甩到文末 */
    const pendingPromptClickViewportRef = useRef<{ clientX: number; clientY: number } | null>(null);
    /** pill 上 mousedown 起点：用于区分「单击 pill」与「拖选文字经过/起于 pill」 */
    const promptRefPillPointerRef = useRef<{ x: number; y: number; pill: HTMLElement } | null>(null);
    /** 主键按下期间禁止 pill 悬停 setState / DOM 升级，否则拖选（尤其反向）会被重渲染打断 */
    const promptMouseDragRef = useRef(false);
    const suppressAssetDropdownBlurCloseRef = useRef(false);
    const showAssetAtDropdownRef = useRef(false);
    const measureAtAnchorSuppressedRef = useRef(false);
    const assetDropdownRef = useRef<HTMLDivElement>(null);
    const repositionThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** 程序化写 DOM 期间屏蔽 onInput，避免 innerHTML 重建触发回写 node.prompt 形成闪动环 */
    const programmaticPromptDomWriteRef = useRef(0);
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    /** DOM 实时文案（含缩略图 @ 插入等 execCommand 路径），placeholder 不能仅看 value 防抖 */
    const [liveEditorText, setLiveEditorText] = useState(value);
    useEffect(() => {
        if (!detectWebLinks) return;
        const timer = window.setTimeout(() => {
            if (editableRef.current && !isComposingRef.current && !promptMouseDragRef.current) {
                programmaticPromptDomWriteRef.current += 1;
                try { refreshPromptWebLinks(editableRef.current); }
                finally { programmaticPromptDomWriteRef.current -= 1; }
            }
        }, 250);
        return () => window.clearTimeout(timer);
    }, [detectWebLinks, liveEditorText, isFocused, promptReferenceItems, connectorAtMentionItems]);
    const showCharacterCount = nodeType?.startsWith('gen-') === true;
    const characterCount = useMemo(
        () => showCharacterCount ? countPromptCharacters(liveEditorText) : 0,
        [liveEditorText, showCharacterCount],
    );
    const [refPillSwitchMenu, setRefPillSwitchMenu] = useState<{
        anchorRect: DOMRect;
        currentPosition1Based: number;
    } | null>(null);
    const [protocolPromptTip, setProtocolPromptTip] = useState<{
        raw: string;
        left: number;
        bottom: number;
    } | null>(null);
    const activeRefPillElRef = useRef<HTMLElement | null>(null);
    const refPillSwitchPopoverRef = useRef<HTMLDivElement>(null);
    const suppressRefPillSwitchBlurCloseRef = useRef(false);
    const showRefPillSwitchMenuRef = useRef(false);
    const promptReferenceItemsRef = useRef(promptReferenceItems);
    promptReferenceItemsRef.current = promptReferenceItems;
    const openedRefPillMenuThisGestureRef = useRef(false);

    /** 将 contentEditable 当前文案同步到 node.prompt（与父级 value 对比，而非 lastValueRef） */
    const flushPendingPromptToParent = useCallback(() => {
        if (updateTimeoutRef.current) {
            clearTimeout(updateTimeoutRef.current);
            updateTimeoutRef.current = null;
        }
        if (pasteParentSyncRafRef.current != null) {
            window.cancelAnimationFrame(pasteParentSyncRafRef.current);
            pasteParentSyncRafRef.current = null;
        }
        if (isComposingRef.current) return;
        if (programmaticPromptDomWriteRef.current > 0) return;
        // 卸载 cleanup 时 DOM ref 可能已空：回退 lastValueRef（handleInput 已实时维护）
        const currentValue = editableRef.current
            ? extractGenNodePromptFromContentEditable(editableRef.current)
            : lastValueRef.current;
        // Agent 已写入父级、编辑区还是空的：禁止把空 DOM 回写成 prompt=''
        if (!String(currentValue || '').trim() && String(valueRef.current || '').trim()) {
            return;
        }
        // 父级已被增强/Agent 写成新稿，DOM 仍是旧稿：卸载或失焦时不要把旧稿盖回去
        if (
            !pendingParentSyncRef.current &&
            !genNodePromptTextsEquivalent(valueRef.current, currentValue) &&
            genNodePromptTextsEquivalent(currentValue, lastValueRef.current)
        ) {
            return;
        }
        lastValueRef.current = currentValue;
        setLiveEditorText(currentValue);
        if (!genNodePromptTextsEquivalent(currentValue, valueRef.current)) {
            pendingParentSyncRef.current = true;
            onChangeRef.current(currentValue);
        } else {
            pendingParentSyncRef.current = false;
        }
    }, []);

    const effectivePromptEditing = isPromptEditing || auxiliaryPromptEditMode;
    const effectivePromptEditingRef = useRef(effectivePromptEditing);
    const hasContentRef = useRef(false);
    effectivePromptEditingRef.current = effectivePromptEditing;
    const supportsAssetAtMention =
        nodeType === 'gen-image' ||
        nodeType === 'gen-video' ||
        nodeType === 'text-node' ||
        nodeType === 'studio-chat';
    const atMentionFolderCategories = useMemo(() => {
        const items = assetAtMentionItems || [];
        const folders: Array<{ id: string; label: string; count: number }> = [];
        const canvasCount = items.filter((i) => i.fromCanvas).length;
        if (canvasCount > 0) {
            folders.push({ id: 'from-canvas', label: '从画布上选择', count: canvasCount });
        }
        for (const cat of assetAtMentionCategories || []) {
            folders.push({
                id: cat,
                label: cat,
                count: items.filter((i) => !i.fromCanvas && i.category === cat).length,
            });
        }
        return folders;
    }, [assetAtMentionItems, assetAtMentionCategories]);

    const closeAssetAtDropdown = useCallback(() => {
        showAssetAtDropdownRef.current = false;
        setAssetDropdownAnchored(false);
        setShowAssetAtDropdown(false);
        setAssetCategoryView(null);
        setAtMentionSearchQuery('');
        setAssetAtActiveIndex(0);
    }, []);

    const atMentionNavItems = useMemo(
        () =>
            buildAtMentionNavItems({
                categoryView: assetCategoryView,
                connectedNodes: promptReferenceItems,
                folderCategories: atMentionFolderCategories,
                assetItems: assetAtMentionItems || [],
                searchQuery: atMentionSearchQuery,
                connectors: connectorAtMentionItems,
            }),
        [
            assetCategoryView,
            promptReferenceItems,
            atMentionFolderCategories,
            assetAtMentionItems,
            atMentionSearchQuery,
            connectorAtMentionItems,
        ],
    );

    useEffect(() => {
        setAssetAtActiveIndex(0);
    }, [atMentionSearchQuery, assetCategoryView]);

    useEffect(() => {
        if (assetAtActiveIndex < atMentionNavItems.length) return;
        setAssetAtActiveIndex(atMentionNavItems.length > 0 ? atMentionNavItems.length - 1 : 0);
    }, [assetAtActiveIndex, atMentionNavItems.length]);

    const applyAtMentionSelectionToPrompt = useCallback(
        (insert: string, options?: { pillUpgrade?: boolean; replaceAdjacentRef?: boolean }) => {
            const editable = editableRef.current;
            if (!editable) return;
            const { text: nextText, cursor } = options?.replaceAdjacentRef
                ? buildGenPromptTextAfterReferenceSlotSelect(editable, insert)
                : buildGenPromptTextAfterAtMentionSelect(editable, insert);
            const domText = extractGenNodePromptFromContentEditable(editable);
            if (genNodePromptTextsEquivalent(nextText, domText)) return;

            if (updateTimeoutRef.current) {
                clearTimeout(updateTimeoutRef.current);
                updateTimeoutRef.current = null;
            }

            dispatchGenPromptAtMentionApply(editable, {
                text: nextText,
                cursor,
                pillUpgrade: options?.pillUpgrade,
            });
            lastValueRef.current = nextText;
            setLiveEditorText(nextText);
            setIsPromptEditing(true);
            if (!genNodePromptTextsEquivalent(nextText, valueRef.current)) {
                onChangeRef.current(nextText);
            }
        },
        [],
    );

    const handleInsertReferenceSlot = useCallback(
        (position1Based: number) => {
            const tag = referenceStripSlotTag(position1Based);
            const pillUpgrade = promptReferenceItems.some((r) => r.position1Based === position1Based);
            applyAtMentionSelectionToPrompt(tag, { pillUpgrade, replaceAdjacentRef: true });
            closeAssetAtDropdown();
            requestAnimationFrame(() => {
                editableRef.current?.focus({ preventScroll: true });
            });
        },
        [applyAtMentionSelectionToPrompt, closeAssetAtDropdown, promptReferenceItems],
    );

    const handleSelectAssetFromDropdown = useCallback(
        (item: AtMentionImageAssetItem) => {
            applyAtMentionSelectionToPrompt('');
            void Promise.resolve(onSelectAssetAtMention?.(item));
            closeAssetAtDropdown();
            requestAnimationFrame(() => {
                editableRef.current?.focus({ preventScroll: true });
            });
        },
        [applyAtMentionSelectionToPrompt, closeAssetAtDropdown, onSelectAssetAtMention],
    );

    const activateAtMentionNavItem = useCallback(
        (item: AtMentionNavItem) => {
            if (item.kind === 'connector') {
                applyAtMentionSelectionToPrompt(item.item.token);
                closeAssetAtDropdown();
                requestAnimationFrame(() => editableRef.current?.focus({ preventScroll: true }));
                return;
            }
            if (item.kind === 'connected') {
                handleInsertReferenceSlot(item.position1Based);
                return;
            }
            if (item.kind === 'folder') {
                setAssetCategoryView(item.categoryId);
                setAssetAtActiveIndex(0);
                return;
            }
            if (item.kind === 'asset') {
                handleSelectAssetFromDropdown(item.item);
                return;
            }
            if (item.kind === 'back') {
                setAssetCategoryView(null);
                setAssetAtActiveIndex(0);
            }
        },
        [handleInsertReferenceSlot, handleSelectAssetFromDropdown, applyAtMentionSelectionToPrompt, closeAssetAtDropdown],
    );

    
    // 渲染内容到 DOM 的通用函数
    const renderContentToDOM = useCallback((targetValue: string) => {
        if (!editableRef.current) return;
        const domText = extractGenNodePromptFromContentEditable(editableRef.current);
        const needsRefPillUpgrade = promptRefTagsNeedPillRender(editableRef.current, targetValue);
        const protocolTagCount = (targetValue.match(new RegExp(SMART_EDIT_PROTOCOL_TAG_RE.source, 'gi')) || []).length;
        const needsProtocolChip =
            protocolTagCount > 0 &&
            editableRef.current.querySelectorAll('[data-smart-edit-protocol]').length < protocolTagCount;
        const connectorCount = splitPromptConnectorTags(targetValue, connectorAtMentionItems).filter(part => part.item).length;
        const needsConnectorChip = editableRef.current.querySelectorAll('[data-prompt-connector]').length !== connectorCount;
        if (genNodePromptTextsEquivalent(domText, targetValue) && !needsRefPillUpgrade && !needsProtocolChip && !needsConnectorChip) return;
        
        programmaticPromptDomWriteRef.current += 1;
        try {
        const parts = splitPromptByMagicItems(targetValue);
        editableRef.current.innerHTML = '';
        
        parts.forEach(part => {
            if (part.type === 'magic_item' && editableRef.current) {
                const payload = part.payload as MagicItemPayload;
                const span = document.createElement('span');
                span.setAttribute('data-magic-item', 'true');
                span.setAttribute('data-magic-raw', part.content);
                span.setAttribute('data-mark-id', payload._markId);
                span.contentEditable = 'false';
                span.className = `inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap align-middle ${
                    isDark
                        ? 'bg-[#1f1f1f] text-zinc-100 border border-zinc-600/80'
                        : 'bg-white text-zinc-800 border border-zinc-300'
                }`;
                span.style.cssText = 'vertical-align: middle; cursor: default; user-select: none; margin: 0 2px;';

                const thumbUrl = focusEditThumbCache[payload._markId];
                if (thumbUrl) {
                    const img = document.createElement('img');
                    img.src = resolveCompactUiThumbnailUrl(thumbUrl);
                    img.alt = '';
                    img.className = 'h-4 w-4 rounded-full object-cover shrink-0 border border-white/20';
                    img.draggable = false;
                    img.onerror = () => {
                        recoverCompactUiThumbnailImage(img);
                    };
                    span.appendChild(img);
                } else {
                    const icon = document.createElement('span');
                    icon.className = `inline-flex h-4 w-4 items-center justify-center rounded-full shrink-0 ${
                        isDark ? 'bg-zinc-700/60 text-zinc-300' : 'bg-zinc-200 text-zinc-600'
                    }`;
                    icon.textContent = '✦';
                    span.appendChild(icon);
                }

                const textSpan = document.createElement('span');
                textSpan.textContent = payload.label_name;
                span.appendChild(textSpan);

                if (payload.level && FOCUS_EDIT_LEVEL_LABELS[payload.level]) {
                    const levelSpan = document.createElement('span');
                    levelSpan.className = isDark ? 'text-[9px] text-zinc-500 shrink-0' : 'text-[9px] text-zinc-400 shrink-0';
                    levelSpan.textContent = FOCUS_EDIT_LEVEL_LABELS[payload.level];
                    span.appendChild(levelSpan);
                }

                editableRef.current.appendChild(span);
                appendPromptChipCaretAnchor(editableRef.current);
            } else if (part.type === 'text' && editableRef.current) {
                const pieces = splitPromptByProtocolTags(part.content);
                let protocolIndex = editableRef.current.querySelectorAll('[data-smart-edit-protocol]').length;
                for (const piece of pieces) {
                    if (!editableRef.current) break;
                    if (piece.type === 'protocol') {
                        protocolIndex += 1;
                        editableRef.current.appendChild(
                            createSmartEditProtocolChip(piece.raw, piece.kind, protocolIndex),
                        );
                        appendPromptChipCaretAnchor(editableRef.current);
                        continue;
                    }
                    const useMarkdown =
                        !GEN_PROMPT_PLAIN_TEXT_DISPLAY &&
                        tryAppendPromptMarkdownSegmentToDom(
                            editableRef.current,
                            piece.text,
                            { isDark, refItems: promptReferenceItems },
                        );
                    if (!useMarkdown) {
                        for (const part of splitPromptConnectorTags(piece.text, connectorAtMentionItems)) {
                            if (!part.item) {
                                let offset = 0;
                                for (const link of detectWebLinks ? findPromptWebLinks(part.text) : []) {
                                    appendPromptTextSegmentToDom(editableRef.current, part.text.slice(offset, link.start), { isDark, refItems: promptReferenceItems });
                                    editableRef.current.appendChild(document.createTextNode(link.text));
                                    offset = link.start + link.text.length;
                                }
                                appendPromptTextSegmentToDom(editableRef.current, part.text.slice(offset), { isDark, refItems: promptReferenceItems });
                                continue;
                            }
                            const chip = document.createElement('span');
                            chip.dataset.promptConnector = part.item.id;
                            chip.dataset.connectorRaw = part.text;
                            chip.contentEditable = 'false';
                            chip.className = 'prompt-connector-chip';
                            chip.title = part.item.token;
                            const icon = Array.from(connectorIconsRef.current?.children || [])
                                .find(el => (el as HTMLElement).dataset.connectorIcon === part.item!.id)?.firstChild;
                            if (icon) chip.appendChild(icon.cloneNode(true));
                            chip.appendChild(document.createTextNode(part.item.name));
                            editableRef.current.appendChild(chip);
                            appendPromptChipCaretAnchor(editableRef.current);
                        }
                    }
                }
            }
        });
            normalizeGenNodePromptEditableDom(editableRef.current);
            normalizePromptChipEditableDom(editableRef.current, { restoreCursor: false });
        } finally {
            programmaticPromptDomWriteRef.current = Math.max(0, programmaticPromptDomWriteRef.current - 1);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusEditThumbCache, isDark, promptReferenceItems, connectorAtMentionItems, detectWebLinks]);

    useEffect(() => {
        if (!editableRef.current || isFocused || isComposingRef.current) return;
        if (!connectorAtMentionItems.length && !editableRef.current.querySelector('[data-prompt-connector]')) return;
        renderContentToDOM(extractGenNodePromptFromContentEditable(editableRef.current));
    }, [connectorAtMentionItems, isFocused, renderContentToDOM]);
    
    // 【修复】组件挂载时立即渲染初始内容
    useEffect(() => {
        if (editableRef.current && value) {
            renderContentToDOM(value);
            lastValueRef.current = value;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // 只在挂载时执行一次

    // 切换「纯文本显示」后强制重绘，去掉已渲染的 <strong> 等富文本壳
    useEffect(() => {
        if (!GEN_PROMPT_PLAIN_TEXT_DISPLAY || !editableRef.current) return;
        renderContentToDOM(value);
        lastValueRef.current = value;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [GEN_PROMPT_PLAIN_TEXT_DISPLAY, nodeId]);
    
    // 值变化时更新 DOM：聚焦/组字期间不重写；外部整段替换（模板库等）除外
    useEffect(() => {
        if (isComposingRef.current) {
            return;
        }

        if (isFocused) {
            const domText = editableRef.current
                ? extractGenNodePromptFromContentEditable(editableRef.current)
                : lastValueRef.current;
            if (genNodePromptTextsEquivalent(value, domText)) {
                lastValueRef.current = value;
                return;
            }
            // Agent / 外部写入：父级从空变成有内容，必须画进输入框
            if (!String(domText || '').trim() && value.trim() && editableRef.current) {
                lastValueRef.current = value;
                renderContentToDOM(value);
                return;
            }
            // 对话发送会在仍聚焦时把 value 清成空串。生图输入框仍要挡住父级误清空。
            if (nodeType === 'studio-chat' && !value.trim() && String(domText || '').trim()) {
                lastValueRef.current = '';
                pendingParentSyncRef.current = false;
                renderContentToDOM('');
                return;
            }
            // 本地已超前（打字 220ms 防抖 / 大段粘贴延后 setNodes）：勿用旧 value 盖掉 DOM
            if (genNodePromptTextsEquivalent(domText, lastValueRef.current)) {
                return;
            }
            const countMagicItems = (t: string) => (t.match(/\{\{magic_item:/g) || []).length;
            const magicItemInserted = countMagicItems(value) > countMagicItems(domText);
            const isExternalFullReplace =
                !genNodePromptTextsEquivalent(value, domText) &&
                !genNodePromptTextsEquivalent(value, lastValueRef.current) &&
                !domText.startsWith(value) &&
                !value.startsWith(domText);
            const isExternalWrite =
                !pendingParentSyncRef.current &&
                !genNodePromptTextsEquivalent(value, domText) &&
                genNodePromptTextsEquivalent(domText, lastValueRef.current);
            if ((isExternalFullReplace || isExternalWrite || magicItemInserted) && editableRef.current) {
                lastValueRef.current = value;
                renderContentToDOM(value);
                if (pendingCursorAfterRef.current !== null) {
                    setCursorToOffsetInEditable(editableRef.current, pendingCursorAfterRef.current);
                    pendingCursorAfterRef.current = null;
                } else if (magicItemInserted) {
                    const text = extractGenNodePromptFromContentEditable(editableRef.current);
                    setCursorToOffsetInEditable(editableRef.current, text.length);
                }
            }
            return;
        }

        if (updateTimeoutRef.current) {
            return;
        }

        // 防抖/粘贴尚未落库：失焦或 isGenerating 回写不得用旧 value 清空长提示词
        if (
            pendingParentSyncRef.current ||
            pasteParentSyncRafRef.current != null
        ) {
            const liveDom = editableRef.current
                ? extractGenNodePromptFromContentEditable(editableRef.current)
                : lastValueRef.current;
            if (
                !genNodePromptTextsEquivalent(value, liveDom) &&
                genNodePromptTextsEquivalent(liveDom, lastValueRef.current)
            ) {
                return;
            }
        }

        if (value === lastValueRef.current) {
            pendingParentSyncRef.current = false;
            return;
        }

        const domText = editableRef.current
            ? extractGenNodePromptFromContentEditable(editableRef.current)
            : lastValueRef.current;

        if (genNodePromptTextsEquivalent(value, domText)) {
            lastValueRef.current = value;
            pendingParentSyncRef.current = false;
            return;
        }

        // 本地已超前于父级（常见于失焦瞬间 value 仍为空、DOM 已有大段粘贴）
        if (
            genNodePromptTextsEquivalent(domText, lastValueRef.current) &&
            !genNodePromptTextsEquivalent(value, domText)
        ) {
            if (
                pendingParentSyncRef.current ||
                pasteParentSyncRafRef.current != null ||
                updateTimeoutRef.current
            ) {
                return;
            }
            // 非 pending：允许词库应用 / 外部整段替换。
            // 父级误把 prompt 写成空串时，不得把 DOM 里已生成的长提示词盖掉；
            // 用户主动删空已走 isClearToEmpty → onChange('')。
            if (nodeType !== 'studio-chat' && !value.trim() && String(lastValueRef.current || '').trim()) {
                return;
            }
            const isExternalFullReplace =
                !genNodePromptTextsEquivalent(value, lastValueRef.current) &&
                (!domText.startsWith(value) && !value.startsWith(domText));
            if (!isExternalFullReplace) {
                return;
            }
        }

        lastValueRef.current = value;
        pendingParentSyncRef.current = false;
        if (editableRef.current) {
            renderContentToDOM(value);
            if (pendingCursorAfterRef.current !== null) {
                setCursorToOffsetInEditable(editableRef.current, pendingCursorAfterRef.current);
                pendingCursorAfterRef.current = null;
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value, nodeId, isFocused]);

    useEffect(() => {
        if (!editableRef.current || !value) return;
        if (isFocused || isComposingRef.current) return;
        if (pendingParentSyncRef.current) return;
        const liveDom = extractGenNodePromptFromContentEditable(editableRef.current);
        // 本地已删/改标签但父级 value 尚未追上时，禁止用旧 value 把 pill 写回去
        if (
            genNodePromptTextsEquivalent(liveDom, lastValueRef.current) &&
            !genNodePromptTextsEquivalent(value, liveDom)
        ) {
            return;
        }
        if (genNodePromptTextsEquivalent(value, liveDom)) {
            upgradePromptRefPillsFromDom();
            return;
        }
        renderContentToDOM(value);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusEditThumbCache, promptReferenceItems, isFocused]);

    useEffect(() => {
        lastValueRef.current = value;
        setLiveEditorText(value);
        if (editableRef.current) {
            renderContentToDOM(value);
            pendingCursorAfterRef.current = null;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nodeId]);

    useEffect(() => {
        if (isComposingRef.current) return;
        if (genNodePromptTextsEquivalent(liveEditorText, value)) {
            pendingParentSyncRef.current = false;
            return;
        }
        // live 已跟 DOM/lastValue 对齐且超前于 value（粘贴延后落库）时勿回拉
        if (genNodePromptTextsEquivalent(liveEditorText, lastValueRef.current)) return;
        if (pendingParentSyncRef.current || pasteParentSyncRafRef.current != null) return;
        setLiveEditorText(value);
    }, [value, liveEditorText]);

    // 紧凑悬浮面板收起时立即落库（面板 hidden 不卸载组件，仅靠 blur 可能漏掉「清空」）
    const prevCompactFloatingPanelRef = useRef(compactFloatingPromptPanel);
    useEffect(() => {
        if (prevCompactFloatingPanelRef.current && !compactFloatingPromptPanel) {
            flushPendingPromptToParent();
        }
        prevCompactFloatingPanelRef.current = compactFloatingPromptPanel;
    }, [compactFloatingPromptPanel, flushPendingPromptToParent]);

    const lastCompactAutoFocusSeqRef = useRef(compactAutoFocusSeq);
    useEffect(() => {
        if (!compactFloatingPromptPanel || compactAutoFocusSeq <= 0) return;
        if (compactAutoFocusSeq === lastCompactAutoFocusSeqRef.current) return;
        lastCompactAutoFocusSeqRef.current = compactAutoFocusSeq;

        setIsPromptEditing(true);

        let secondRaf = 0;
        const firstRaf = window.requestAnimationFrame(() => {
            secondRaf = window.requestAnimationFrame(() => {
                const editable = editableRef.current;
                if (!editable) return;
                editable.focus({ preventScroll: true });
                normalizeGenNodePromptEditableDom(editable);
                const text = extractGenNodePromptFromContentEditable(editable);
                setCursorToOffsetInEditable(editable, text.length);
                saveGenPromptCursorPos(editable);
            });
        });

        return () => {
            window.cancelAnimationFrame(firstRaf);
            if (secondRaf) window.cancelAnimationFrame(secondRaf);
        };
    }, [compactAutoFocusSeq, compactFloatingPromptPanel]);

    // 清理定时器并保存当前输入值（参考 TextNode 的实现）
    useEffect(() => {
        return () => {
            if (pasteParentSyncRafRef.current != null) {
                window.cancelAnimationFrame(pasteParentSyncRafRef.current);
                pasteParentSyncRafRef.current = null;
            }
            flushPendingPromptToParent();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nodeId]);
    
    // 保存光标位置（与 extractGenNodePromptFromContentEditable 同一套纯文本坐标）
    const saveCursorPosition = () => {
        if (!editableRef.current) return;
        try {
            saveGenPromptCursorPos(editableRef.current);
        } catch (e) {
            console.error('Failed to save cursor position:', e);
        }
    };

    const measureAssetAtDropdownPosition = useCallback((): { left: number; top: number } | null => {
        const editable = editableRef.current;
        if (!editable) return null;
        measureAtAnchorSuppressedRef.current = true;
        try {
            const caretRect = getAtMentionAnchorClientRect(editable);
            const inputRect = editable.getBoundingClientRect();
            const isEditImageComposer = Boolean(editable.closest('[data-edit-image-bottom-panel]'));
            const workspaceBoundary = isEditImageComposer
                ? document
                      .querySelector<HTMLElement>('[data-edit-image-bottom-panel]')
                      ?.getBoundingClientRect()
                : null;
            return computeAtMentionDropdownPosition(
                caretRect,
                inputRect,
                assetDropdownRef.current?.offsetWidth || AT_MENTION_DROPDOWN_WIDTH,
                AT_MENTION_DROPDOWN_MAX_HEIGHT,
                assetDropdownRef.current?.offsetHeight,
                {
                    preferAbove: isEditImageComposer || atMentionPreferAbove,
                    boundaryRect: workspaceBoundary,
                },
            );
        } finally {
            measureAtAnchorSuppressedRef.current = false;
        }
    }, [atMentionPreferAbove]);

    const updateAssetAtDropdownPosition = useCallback(() => {
        const pos = measureAssetAtDropdownPosition();
        if (!pos) return;
        setAssetDropdownPos((prev) => {
            if (Math.abs(prev.left - pos.left) < 0.5 && Math.abs(prev.top - pos.top) < 0.5) return prev;
            return pos;
        });
    }, [measureAssetAtDropdownPosition]);

    const openAssetAtDropdownNearCaret = useCallback(() => {
        const pos = measureAssetAtDropdownPosition();
        if (!pos) return;
        showAssetAtDropdownRef.current = true;
        flushSync(() => {
            setAssetDropdownPos(pos);
            setAssetCategoryView(null);
            setAtMentionSearchQuery('');
            setAssetAtActiveIndex(0);
            setAssetDropdownAnchored(true);
            setShowAssetAtDropdown(true);
        });
    }, [measureAssetAtDropdownPosition]);
    
    // 处理输入（参考 TextNode，减少防抖时间，更及时保存）
    const handleInput = () => {
        if (!editableRef.current) return;
        if (programmaticPromptDomWriteRef.current > 0) return;
        if (measureAtAnchorSuppressedRef.current) return;
        
        // IME 组字期间不 extract/onChange，避免 value 回写用旧文案重写 DOM 导致跳字
        if (isComposingRef.current) {
            return;
        }

        // 用户改动后，markdown 富文本根改为按 DOM 反序列化
        markPromptMarkdownDomDirty(editableRef.current);

        const pendingPillUpgrade =
            editableRef.current.getAttribute(GEN_PROMPT_PENDING_REF_PILL_UPGRADE) === '1';
        if (pendingPillUpgrade) {
            editableRef.current.removeAttribute(GEN_PROMPT_PENDING_REF_PILL_UPGRADE);
        }

        let cursorPos = getCursorOffsetInGenPromptEditable(editableRef.current);
        if (pendingPillUpgrade) {
            const savedCursor = parseInt(editableRef.current.dataset.cursorPos || '', 10);
            if (!Number.isNaN(savedCursor)) {
                cursorPos = savedCursor;
            }
        }
        const newText = extractGenNodePromptFromContentEditable(editableRef.current);

        // 聚焦打字期间禁止改写 DOM；仅缩略图插入 @ 时显式升级 pill
        if (
            pendingPillUpgrade &&
            promptRefTagsNeedPillRender(editableRef.current, newText)
        ) {
            renderContentToDOM(newText);
            setCursorToOffsetInEditable(editableRef.current, cursorPos);
        }
        
        // 【关键修复】保存当前光标位置，确保后续 DOM 更新时能够恢复
        saveCursorPosition();
        
        const materials = seedanceMaterials || [];
        // 视频节点 @ 与绘画一致走「我的资产库」，不再用 Seedance 的 @1/@2 输入联想
        if (
            materials.length > 0 &&
            cursorPos > 0 &&
            newText[cursorPos - 1] === '@' &&
            nodeType !== 'gen-video'
        ) {
            setShowAtDropdown(true);
            setAtCursor(cursorPos);
            setAtActiveIndex(0);
        } else if (!showAtDropdown) {
            // 只有当前本来没打开时才强制关闭，避免和按键逻辑冲突
            setShowAtDropdown(false);
        }
        // AI 绘画 / 视频 @ 素材库：光标紧挨 @ 即打开（含句中插入，勿把光标后正文算进 token）
        if (supportsAssetAtMention) {
            const activeMention = atMentionVariant === 'studio' && showAssetAtDropdownRef.current
                ? findActiveAtMentionRange(newText, cursorPos) : null;
            if (isBareAtMentionTrigger(newText, cursorPos)) {
                if (atMentionVariant === 'studio') setAtMentionSearchQuery('');
                if (!showAssetAtDropdownRef.current) {
                    openAssetAtDropdownNearCaret();
                }
            } else if (activeMention) {
                setAtMentionSearchQuery(newText.slice(activeMention.start + 1, activeMention.end));
                updateAssetAtDropdownPosition();
            } else if (showAssetAtDropdownRef.current) {
                closeAssetAtDropdown();
            }
        }
        
        // lastValueRef 实时跟踪 DOM 真实内容，防止 useEffect 误判为外部变化
        lastValueRef.current = newText;
        pendingCursorAfterRef.current = cursorPos;
        setLiveEditorText(newText);

        // 缩略图 @ 插入等外部 execCommand：首字写入时立即落库并隐藏 placeholder，避免与占位符叠字
        const isFirstContentWrite = !value.trim() && !!newText.trim();
        if (isFirstContentWrite) {
            setIsPromptEditing(true);
            if (updateTimeoutRef.current) {
                clearTimeout(updateTimeoutRef.current);
                updateTimeoutRef.current = null;
            }
            if (!genNodePromptTextsEquivalent(newText, value)) {
                onChangeRef.current(newText);
            }
            return;
        }

        // 整段删空：须立即写 node.prompt=''；若只更新 lastValueRef，blur 会误判「未变化」而跳过 onChange
        const isClearToEmpty = Boolean(value.trim()) && !newText.trim();
        if (isClearToEmpty) {
            if (updateTimeoutRef.current) {
                clearTimeout(updateTimeoutRef.current);
                updateTimeoutRef.current = null;
            }
            onChangeRef.current('');
            return;
        }
        
        // 每次写 node.prompt 都会让 App 整树重渲染一次，打字时只在停顿后落库。
        // 失焦、Enter/Cmd+Enter 提交、面板收起、卸载都会立即 flush，生成不会读到旧稿。
        if (updateTimeoutRef.current) {
            clearTimeout(updateTimeoutRef.current);
        }
        pendingParentSyncRef.current = true;
        updateTimeoutRef.current = setTimeout(() => {
            updateTimeoutRef.current = null;
            if (!genNodePromptTextsEquivalent(newText, valueRef.current)) {
                onChangeRef.current(newText);
            } else {
                pendingParentSyncRef.current = false;
            }
        }, PROMPT_PARENT_SYNC_IDLE_MS);
    };

    const handleInputEvent = (e: React.FormEvent<HTMLDivElement>) => {
        if ((e.nativeEvent as InputEvent).isComposing) return;
        handleInput();
    };
    
    // 处理粘贴：先瞬时写 DOM（避免 execCommand 大段卡顿），父级 setNodes 延到下一帧绘制后
    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
        if (disabled || !effectivePromptEditing) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        e.preventDefault();
        const editable = editableRef.current;
        if (!editable || isComposingRef.current) return;

        const pastedText = e.clipboardData.getData('text/plain');
        const pastedUrl = pastedText.trim();
        if (onPasteReferenceUrl && /^https?:\/\/\S+$/i.test(pastedUrl)) {
            e.stopPropagation();
            void Promise.resolve(onPasteReferenceUrl(pastedUrl));
            return;
        }
        const cleanedText = pastedText
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .replace(/[ \t]+/g, ' ')
            .trim();

        if (updateTimeoutRef.current) {
            clearTimeout(updateTimeoutRef.current);
            updateTimeoutRef.current = null;
        }
        if (pasteParentSyncRafRef.current != null) {
            window.cancelAnimationFrame(pasteParentSyncRafRef.current);
            pasteParentSyncRafRef.current = null;
        }

        // 以当前 DOM 纯文本为基准 splice，避免 lastValue 与选区坐标系漂移
        const baseText = extractGenNodePromptFromContentEditable(editable);
        const selection = readGenPromptSelectionOffsets(editable);
        const needsRich = genPromptPasteNeedsRichRebuild(cleanedText) ||
            splitPromptConnectorTags(cleanedText, connectorAtMentionItems).some(part => part.item);

        programmaticPromptDomWriteRef.current += 1;
        let nextText = baseText;
        let nextCursor = baseText.length;
        try {
            markPromptMarkdownDomDirty(editable);
            if (needsRich) {
                const start = selection.start < 0 ? baseText.length : selection.start;
                const end = selection.end < 0 ? baseText.length : selection.end;
                nextText = baseText.slice(0, start) + cleanedText + baseText.slice(end);
                nextCursor = start + cleanedText.length;
                lastValueRef.current = nextText;
                renderContentToDOM(nextText);
                setCursorToOffsetInEditable(editable, nextCursor);
            } else {
                const inserted = insertPlainTextAtGenPromptSelection(
                    editable,
                    cleanedText,
                    selection,
                    baseText,
                );
                nextText = inserted.nextText;
                nextCursor = inserted.cursor;
                lastValueRef.current = nextText;
                // 大段整段重写后补一次光标；选区插入路径已在 helper 内落点
                if (cleanedText.length >= 120 || Math.max(0, (selection.end < 0 ? 0 : selection.end) - (selection.start < 0 ? 0 : selection.start)) >= 120) {
                    setCursorToOffsetInEditable(editable, nextCursor);
                }
            }
            pendingCursorAfterRef.current = nextCursor;
            editable.dataset.cursorPos = String(nextCursor);
        } finally {
            programmaticPromptDomWriteRef.current = Math.max(
                0,
                programmaticPromptDomWriteRef.current - 1,
            );
        }

        // placeholder / 编辑态：空→有内容时当帧更新，避免叠字
        if (!value.trim() && nextText.trim()) {
            setIsPromptEditing(true);
        }
        setLiveEditorText(nextText);

        // 生成按钮已从 DOM 取最新文案；此处延后 setNodes，先让浏览器画出粘贴结果
        const syncedText = nextText;
        pendingParentSyncRef.current = true;
        pasteParentSyncRafRef.current = window.requestAnimationFrame(() => {
            pasteParentSyncRafRef.current = window.requestAnimationFrame(() => {
                pasteParentSyncRafRef.current = null;
                startTransition(() => {
                    if (!genNodePromptTextsEquivalent(syncedText, valueRef.current)) {
                        onChangeRef.current(syncedText);
                    } else {
                        pendingParentSyncRef.current = false;
                    }
                });
            });
        });
    };
    
    // 【新增】处理IME composition开始
    const handleCompositionStart = () => {
        isComposingRef.current = true;
        if (editableRef.current) {
            saveGenPromptCursorPos(editableRef.current);
            pendingCursorAfterRef.current = getCursorOffsetInGenPromptEditable(editableRef.current);
        }
    };
    
    const upgradePromptRefPillsFromDom = useCallback(() => {
        if (!editableRef.current || isComposingRef.current) return;
        const text = extractGenNodePromptFromContentEditable(editableRef.current);
        const savedSelection = readGenPromptSelectionOffsets(editableRef.current);
        if (promptRefTagsNeedPillRender(editableRef.current, text)) {
            renderContentToDOM(text);
            setGenPromptSelectionInEditable(
                editableRef.current,
                savedSelection.start,
                savedSelection.end,
            );
            return;
        }
        if (promptRefPillsNeedContentRefresh(editableRef.current, promptReferenceItems)) {
            programmaticPromptDomWriteRef.current += 1;
            try {
                refreshPromptReferencePillsInDom(editableRef.current, promptReferenceItems, isDark);
                normalizePromptChipEditableDom(editableRef.current, { restoreCursor: false });
            } finally {
                programmaticPromptDomWriteRef.current = Math.max(
                    0,
                    programmaticPromptDomWriteRef.current - 1,
                );
            }
            setGenPromptSelectionInEditable(
                editableRef.current,
                savedSelection.start,
                savedSelection.end,
            );
        }
    }, [renderContentToDOM, promptReferenceItems, isDark]);

    // 缩略图条：按已保存偏移插入文案并渲染 pill（不走 execCommand，避免落到末尾）
    useEffect(() => {
        const editable = editableRef.current;
        if (!editable) return;

        const onApplyText = (event: Event) => {
            const detail = (event as CustomEvent<GenPromptApplyTextDetail>).detail;
            if (typeof detail?.text !== 'string') return;

            if (updateTimeoutRef.current) {
                clearTimeout(updateTimeoutRef.current);
                updateTimeoutRef.current = null;
            }
            if (pasteParentSyncRafRef.current != null) {
                window.cancelAnimationFrame(pasteParentSyncRafRef.current);
                pasteParentSyncRafRef.current = null;
            }
            pendingParentSyncRef.current = false;

            programmaticPromptDomWriteRef.current += 1;
            try {
                if (detail.pillUpgrade) {
                    editable.setAttribute(GEN_PROMPT_PENDING_REF_PILL_UPGRADE, '1');
                }
                lastValueRef.current = detail.text;
                setLiveEditorText(detail.text);
                setIsPromptEditing(true);
                renderContentToDOM(detail.text);
                editable.removeAttribute(GEN_PROMPT_PENDING_REF_PILL_UPGRADE);
                editable.dataset.cursorPos = String(detail.cursor);
                pendingCursorAfterRef.current = detail.cursor;
                setCursorToOffsetInEditable(editable, detail.cursor);
            } finally {
                programmaticPromptDomWriteRef.current = Math.max(
                    0,
                    programmaticPromptDomWriteRef.current - 1,
                );
            }
        };

        editable.addEventListener(GEN_PROMPT_APPLY_TEXT_EVENT, onApplyText);
        const onFlush = () => {
            flushPendingPromptToParent();
        };
        editable.addEventListener(GEN_PROMPT_FLUSH_EVENT, onFlush);
        return () => {
            editable.removeEventListener(GEN_PROMPT_APPLY_TEXT_EVENT, onApplyText);
            editable.removeEventListener(GEN_PROMPT_FLUSH_EVENT, onFlush);
        };
    }, [renderContentToDOM, flushPendingPromptToParent]);

    // 参考条拖拽排序 / 缩略图解析后：聚焦期间也刷新 @ pill 展示
    useEffect(() => {
        if (!editableRef.current || isComposingRef.current) return;
        if (promptMouseDragRef.current) return;
        // 拖动起手会重渲染本节点。这时重写提示词 DOM 会把预览和浮层一起挤一下。
        if (editableRef.current.closest('.node-wrapper')?.classList.contains('node-dragging-self')) return;
        upgradePromptRefPillsFromDom();
    }, [promptReferenceItems, focusEditThumbCache, upgradePromptRefPillsFromDom]);

    useEffect(() => {
        const endDrag = () => {
            if (!promptMouseDragRef.current) return;
            promptMouseDragRef.current = false;
        };
        window.addEventListener('mouseup', endDrag, true);
        window.addEventListener('blur', endDrag);
        return () => {
            window.removeEventListener('mouseup', endDrag, true);
            window.removeEventListener('blur', endDrag);
        };
    }, []);

    const handleRemoveRefPill = useCallback(
        (pill: HTMLElement) => {
            if (!pill.isConnected) return;
            const rawToken = pill.getAttribute('data-ref-raw') || '';
            const editable = editableRef.current;
            const currentText = editable
                ? extractGenNodePromptFromContentEditable(editable)
                : valueRef.current;
            const offset = editable ? getPlainTextOffsetBeforeElement(editable, pill) : null;
            const nextText = removePromptReferenceTokenAtOffset(
                currentText,
                offset ?? -1,
                rawToken,
                promptReferenceItemsRef.current,
            );
            if (nextText === currentText) return;
            lastValueRef.current = nextText;
            pendingParentSyncRef.current = true;
            setLiveEditorText(nextText);
            onChangeRef.current(nextText);
            if (editable) {
                programmaticPromptDomWriteRef.current += 1;
                try {
                    renderContentToDOM(nextText);
                    if (offset != null && offset >= 0) {
                        const cursor = Math.min(offset, nextText.length);
                        setCursorToOffsetInEditable(editable, cursor);
                        editable.dataset.cursorPos = String(cursor);
                    }
                } finally {
                    programmaticPromptDomWriteRef.current = Math.max(
                        0,
                        programmaticPromptDomWriteRef.current - 1,
                    );
                }
            }
        },
        [renderContentToDOM],
    );

    const closeRefPillSwitchMenu = useCallback(() => {
        showRefPillSwitchMenuRef.current = false;
        activeRefPillElRef.current = null;
        setRefPillSwitchMenu(null);
        if (editableRef.current) {
            editableRef.current.style.caretColor = '';
        }
    }, []);

    const restoreCursorAtActiveRefPill = useCallback(() => {
        const editable = editableRef.current;
        const pill = activeRefPillElRef.current;
        if (!editable) return;
        editable.focus({ preventScroll: true });
        editable.style.caretColor = '';
        if (pill && document.contains(pill)) {
            placeCursorBeforePromptChip(editable, pill);
            saveCursorPosition();
        }
    }, [saveCursorPosition]);

    const openRefPillSwitchMenu = useCallback(
        (pill: HTMLElement) => {
            if (!pill.isConnected) return;
            const items = promptReferenceItemsRef.current;
            if (items.length === 0) return;
            const position1Based =
                parseInt(pill.getAttribute('data-ref-position') || '', 10) ||
                parsePromptReferenceTokenPosition(pill.getAttribute('data-ref-raw') || '', items) ||
                0;
            if (!Number.isFinite(position1Based) || position1Based <= 0) return;
            if (activeRefPillElRef.current === pill && showRefPillSwitchMenuRef.current) {
                closeRefPillSwitchMenu();
                return;
            }
            const anchorRect = pill.getBoundingClientRect();
            suppressRefPillSwitchBlurCloseRef.current = true;
            setIsPromptEditing(true);
            activeRefPillElRef.current = pill;
            showRefPillSwitchMenuRef.current = true;
            openedRefPillMenuThisGestureRef.current = true;
            setRefPillSwitchMenu({
                anchorRect,
                currentPosition1Based: position1Based,
            });
            requestAnimationFrame(() => {
                if (!document.contains(pill)) return;
                restoreCursorAtActiveRefPill();
            });
        },
        [closeRefPillSwitchMenu, restoreCursorAtActiveRefPill],
    );

    useEffect(() => {
        const editable = editableRef.current;
        if (!editable) return;

        const onPointerDownRemove = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const target = event.target;
            if (!(target instanceof Element)) return;
            const closeBtn = target.closest('[data-ref-pill-close]');
            if (closeBtn && editable.contains(closeBtn)) {
                const pill = closeBtn.closest('[data-prompt-ref]') as HTMLElement | null;
                if (!pill || !editable.contains(pill)) return;
                event.preventDefault();
                event.stopPropagation();
                pendingPromptClickViewportRef.current = null;
                promptRefPillPointerRef.current = null;
                openedRefPillMenuThisGestureRef.current = false;
                handleRemoveRefPill(pill);
                return;
            }
            const pill = target.closest('[data-prompt-ref]') as HTMLElement | null;
            if (!pill || !editable.contains(pill)) return;
            openedRefPillMenuThisGestureRef.current = false;
            promptRefPillPointerRef.current = {
                x: event.clientX,
                y: event.clientY,
                pill,
            };
        };

        const onPointerUpOpen = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const pillPointer = promptRefPillPointerRef.current;
            if (!pillPointer || !pillPointer.pill.isConnected || !editable.contains(pillPointer.pill)) {
                return;
            }
            const moved = Math.hypot(event.clientX - pillPointer.x, event.clientY - pillPointer.y) > 4;
            if (moved) return;
            if (promptReferenceItemsRef.current.length === 0) return;
            // Alt 复制后 click 常被画布拖拽 preventDefault 吃掉，改在 pointerup 打开列表
            event.stopPropagation();
            promptRefPillPointerRef.current = null;
            openRefPillSwitchMenu(pillPointer.pill);
        };

        editable.addEventListener('pointerdown', onPointerDownRemove, true);
        editable.addEventListener('pointerup', onPointerUpOpen, true);

        return () => {
            editable.removeEventListener('pointerdown', onPointerDownRemove, true);
            editable.removeEventListener('pointerup', onPointerUpOpen, true);
        };
    }, [handleRemoveRefPill, openRefPillSwitchMenu]);

    const handleSelectRefPillSlot = useCallback(
        (position1Based: number) => {
            const pill = activeRefPillElRef.current;
            const editable = editableRef.current;
            if (!pill || !editable) return;
            const newToken = referenceStripSlotTag(position1Based);
            const currentToken = pill.getAttribute('data-ref-raw') || '';
            const currentPos = parsePromptReferenceTokenPosition(currentToken, promptReferenceItemsRef.current);
            if (currentPos === position1Based) {
                closeRefPillSwitchMenu();
                return;
            }
            const result = replacePromptReferenceTokenAtPill(editable, pill, newToken);
            if (!result) {
                closeRefPillSwitchMenu();
                return;
            }
            closeRefPillSwitchMenu();
            lastValueRef.current = result.text;
            pendingParentSyncRef.current = true;
            setLiveEditorText(result.text);
            if (!genNodePromptTextsEquivalent(result.text, valueRef.current)) {
                onChangeRef.current(result.text);
            }
            const cursorAfterSelect = result.cursor;
            programmaticPromptDomWriteRef.current += 1;
            try {
                editable.setAttribute(GEN_PROMPT_PENDING_REF_PILL_UPGRADE, '1');
                renderContentToDOM(result.text);
                editable.removeAttribute(GEN_PROMPT_PENDING_REF_PILL_UPGRADE);
                setCursorToOffsetInEditable(editable, cursorAfterSelect);
                editable.dataset.cursorPos = String(cursorAfterSelect);
            } finally {
                programmaticPromptDomWriteRef.current = Math.max(
                    0,
                    programmaticPromptDomWriteRef.current - 1,
                );
            }
            requestAnimationFrame(() => {
                editable.focus({ preventScroll: true });
                editable.style.caretColor = '';
                setCursorToOffsetInEditable(editable, cursorAfterSelect);
                editable.dataset.cursorPos = String(cursorAfterSelect);
            });
        },
        [closeRefPillSwitchMenu, renderContentToDOM],
    );

    useEffect(() => {
        if (!refPillSwitchMenu) return;
        const onReposition = () => {
            const pill = activeRefPillElRef.current;
            if (!pill || !document.contains(pill)) {
                closeRefPillSwitchMenu();
                return;
            }
            setRefPillSwitchMenu((prev) =>
                prev
                    ? {
                          ...prev,
                          anchorRect: pill.getBoundingClientRect(),
                      }
                    : null,
            );
        };
        window.addEventListener('scroll', onReposition, true);
        window.addEventListener('resize', onReposition);
        return () => {
            window.removeEventListener('scroll', onReposition, true);
            window.removeEventListener('resize', onReposition);
        };
    }, [refPillSwitchMenu, closeRefPillSwitchMenu]);

    useEffect(() => {
        if (!refPillSwitchMenu) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (!target) return;
            if (activeRefPillElRef.current?.contains(target)) return;
            if (isGenPromptRefFloatingTarget(target)) return;
            const pill = activeRefPillElRef.current;
            const editable = editableRef.current;
            closeRefPillSwitchMenu();
            if (pill && editable && document.contains(pill)) {
                requestAnimationFrame(() => {
                    editable.focus({ preventScroll: true });
                    editable.style.caretColor = '';
                    placeCursorBeforePromptChip(editable, pill);
                    saveCursorPosition();
                });
            }
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => document.removeEventListener('pointerdown', onPointerDown, true);
    }, [refPillSwitchMenu, closeRefPillSwitchMenu, saveCursorPosition]);

    useEffect(() => {
        if (!protocolPromptTip) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-smart-edit-protocol], [data-smart-edit-protocol-tip]')) return;
            setProtocolPromptTip(null);
        };
        window.addEventListener('pointerdown', onPointerDown, true);
        return () => window.removeEventListener('pointerdown', onPointerDown, true);
    }, [protocolPromptTip]);

    // 【新增】处理IME composition结束
    const handleCompositionEnd = () => {
        isComposingRef.current = false;
        if (!editableRef.current) return;
        // 组字结束仅同步文案，不改写 DOM，避免中文 IME 跳字
        window.requestAnimationFrame(() => {
            if (!editableRef.current || isComposingRef.current) return;
            handleInput();
        });
    };
    
    // 处理键盘事件
    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (disabled) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
            if (!effectivePromptEditing) {
                flushSync(() => setIsPromptEditing(true));
            }
            // 浏览器默认全选后，下一帧落盘选区，避免后续 DOM 归一化只恢复光标
            requestAnimationFrame(() => {
                if (!editableRef.current) return;
                saveGenPromptCursorPos(editableRef.current);
            });
            return;
        }
        if (!effectivePromptEditing) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if (
            !isComposingRef.current &&
            (e.key === 'Backspace' || e.key === 'Delete') &&
            editableRef.current
        ) {
            const chip = findChipToRemoveOnDeleteKey(editableRef.current, e.key);
            if (chip) {
                e.preventDefault();
                e.stopPropagation();
                if (chip.hasAttribute('data-prompt-ref')) {
                    handleRemoveRefPill(chip);
                } else {
                    chip.remove();
                    normalizePromptChipEditableDom(editableRef.current, { restoreCursor: false });
                    handleInput();
                }
                return;
            }
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            if (onCmdEnterSubmit) {
                e.preventDefault();
                // 提交前把停顿防抖里尚未落库的文案写回 node.prompt
                flushPendingPromptToParent();
                onCmdEnterSubmit();
                return;
            }
        }
        if (supportsAssetAtMention && e.key === '@') {
            // 不拦截 @ 字符输入；弹层在 handleInput 中 @ 写入 DOM 后再打开并定位
            return;
        }
        if (showAssetAtDropdown && e.key === 'Escape') {
            e.preventDefault();
            closeAssetAtDropdown();
            return;
        }
        if (showAssetAtDropdown && atMentionNavItems.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setAssetAtActiveIndex((prev) => (prev + 1) % atMentionNavItems.length);
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setAssetAtActiveIndex(
                    (prev) => (prev - 1 + atMentionNavItems.length) % atMentionNavItems.length,
                );
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                const item = atMentionNavItems[assetAtActiveIndex];
                if (item) activateAtMentionNavItem(item);
                return;
            }
        }
        // gen-video 已在上方 supportsAssetAtMention 分支处理 @，此处不再弹出 Seedance @1/@2 列表
        if (
            !showAtDropdown &&
            e.key === '@' &&
            seedanceMaterials &&
            seedanceMaterials.length > 0 &&
            nodeId.startsWith('gen-video') &&
            !supportsAssetAtMention
        ) {
            const cursorPos = parseInt(editableRef.current?.dataset.cursorPos || '0', 10);
            setShowAtDropdown(true);
            // 光标位置 +1 即为 @ 插入后的索引
            setAtCursor(cursorPos + 1);
            setAtActiveIndex(0);
            return;
        }

        if (showAtDropdown) {
            if (e.key === 'Escape') {
                setShowAtDropdown(false);
                return;
            }
            if (seedanceMaterials && seedanceMaterials.length > 0) {
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setAtActiveIndex((prev) => (prev + 1) % seedanceMaterials.length);
                    return;
                }
                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setAtActiveIndex((prev) => (prev - 1 + seedanceMaterials.length) % seedanceMaterials.length);
                    return;
                }
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const i = atActiveIndex < seedanceMaterials.length ? atActiveIndex : 0;
                    applyAtMentionSelectionToPrompt(referenceStripSlotTag(i + 1), { pillUpgrade: true });
                    setShowAtDropdown(false);
                    return;
                }
            }
        }
        if (
            onEnterSubmit &&
            e.key === 'Enter' &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing
        ) {
            e.preventDefault();
            e.stopPropagation();
            flushPendingPromptToParent();
            onEnterSubmit();
            return;
        }
    };
    
    // 只有空格/换行时也视为“空”，否则会隐藏 placeholder 导致区域看起来完全空白
    const hasContent = liveEditorText.trim().length > 0;
    hasContentRef.current = hasContent;
    const allowPromptTextSelection = hasContent || effectivePromptEditing;
    
    // 检测内容是否溢出，需要滚动（展开双箭头：内容超过 120px 壳时显示）
    const [isOverflowing, setIsOverflowing] = useState(false);
    /** 展开态 max-height（px）：随视口与画布平移/缩放重算，避免提示词区超出屏幕 */
    const [expandedViewportMaxPx, setExpandedViewportMaxPx] = useState(PROMPT_EXPANDED_ABSOLUTE_MAX_PX);
    /**
     * 画布缩放时会反复重测 available height；展开动画期间不要改 height，
     * 否则会打断 clip-path 合成动画。
     */
    const isCanvasViewInteracting = useIsCanvasViewInteracting();
    const promptShellRef = useRef<HTMLDivElement>(null);
    const shellAnimatingRef = useRef(false);
    const pendingPersistExpandedRef = useRef<boolean | null>(null);
    const expandAnimGenRef = useRef(0);
    const expandAnimsRef = useRef<Animation[]>([]);
    const promptExpandMode = usePromptExpandMode();
    const composerPopupToggleRef = useRef(onComposerPopupToggle);
    useLayoutEffect(() => { composerPopupToggleRef.current = onComposerPopupToggle; }, [onComposerPopupToggle]);
    const [selfPopup, setSelfPopup] = useState(false);
    const [localExpanded, setLocalExpanded] = useState(!!promptExpanded);
    const localExpandedRef = useRef(localExpanded);
    localExpandedRef.current = localExpanded;
    const shellExpanded = localExpanded || selfPopup;
    useEffect(() => {
        if (pendingPersistExpandedRef.current !== null) return;
        setLocalExpanded(!!promptExpanded);
    }, [promptExpanded]);

    // The exported expand button is stored by the parent. Inline parent callbacks must not
    // recreate it on every render and feed another element back into parent state.
    const promptExpandedChangeRef = useRef(onPromptExpandedChangeProp);
    useLayoutEffect(() => { promptExpandedChangeRef.current = onPromptExpandedChangeProp; }, [onPromptExpandedChangeProp]);
    const canChangePromptExpanded = Boolean(onPromptExpandedChangeProp);
    const onPromptExpandedChange = useMemo(() => canChangePromptExpanded
        ? (expanded: boolean) => promptExpandedChangeRef.current?.(expanded)
        : undefined, [canChangePromptExpanded]);

    const persistExpandedToParent = useCallback(
        (nextExpanded: boolean) => {
            pendingPersistExpandedRef.current = null;
            if (!onPromptExpandedChange) return;
            if (!!promptExpanded === nextExpanded) return;
            startTransition(() => {
                onPromptExpandedChange(nextExpanded);
            });
        },
        [onPromptExpandedChange, promptExpanded],
    );

    const floatingExpandedHeightPx = Math.min(
        GEN_FLOATING_PROMPT_EXPANDED_PX,
        expandedViewportMaxPx,
    );
    const collapsedShellPx = compactFloatingPromptPanel
        ? GEN_FLOATING_PROMPT_COLLAPSED_PX
        : PROMPT_EXPANDED_MIN_PX;
    const expandedShellPx = compactFloatingPromptPanel
        ? floatingExpandedHeightPx
        : expandedViewportMaxPx;

    const applyCommittedShellSize = useCallback(
        (expanded: boolean) => {
            const el = promptShellRef.current;
            if (!el) return;
            const px = expanded && promptScrollContainerRef.current
                ? Math.min(expandedShellPx, computeGenPromptExpandedMaxHeightPx(promptScrollContainerRef.current))
                : collapsedShellPx;
            el.style.transition = 'none';
            el.style.clipPath = '';
            el.style.transform = '';
            el.style.height = `${px}px`;
            el.style.overflow = 'hidden';
            if (compactFloatingPromptPanel) {
                el.style.maxHeight = '';
            } else {
                el.style.maxHeight = `${px}px`;
            }
        },
        [collapsedShellPx, compactFloatingPromptPanel, expandedShellPx],
    );

    useLayoutEffect(() => {
        if (shellAnimatingRef.current) return;
        applyCommittedShellSize(shellExpanded);
    }, [applyCommittedShellSize, shellExpanded]);

    useLayoutEffect(() => {
        if (!editableRef.current) return;
        // 弹出把输入框换到另一棵树，挂载时的写入不会再跑
        renderContentToDOM(value);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selfPopup]);

    useEffect(() => {
        return () => {
            expandAnimGenRef.current += 1;
            cancelPromptShellAnimations(expandAnimsRef.current);
            expandAnimsRef.current = [];
        };
    }, []);

    const measureExpandedViewportMaxHeight = useCallback(() => {
        const el = promptScrollContainerRef.current;
        if (!el) return;
        setExpandedViewportMaxPx(computeGenPromptExpandedMaxHeightPx(el));
    }, []);

    useLayoutEffect(() => {
        if (!localExpanded) return;
        // 缩放/平移中不重测高度：避免每帧改 height 造成弹跳；松手后再对齐视口
        if (isCanvasViewInteracting || shellAnimatingRef.current) return;
        measureExpandedViewportMaxHeight();
        const onResize = () => measureExpandedViewportMaxHeight();
        window.addEventListener('resize', onResize);
        const raf = window.requestAnimationFrame(() => measureExpandedViewportMaxHeight());
        return () => {
            window.removeEventListener('resize', onResize);
            window.cancelAnimationFrame(raf);
        };
    }, [localExpanded, promptOverflowRemeasureKey, measureExpandedViewportMaxHeight, isCanvasViewInteracting]);

    useEffect(() => {
        const outer = promptScrollContainerRef.current;
        const editable = editableRef.current;
        if (!outer || !editable) return;

        const checkOverflow = () => {
            if (shellAnimatingRef.current) return;
            const h = outer.clientHeight;
            // 未参与布局（display:none / 尚未展开）时不误判
            if (!Number.isFinite(h) || h <= 1) {
                setIsOverflowing(false);
                return;
            }
            const overflowPx = Math.max(outer.scrollHeight, editable.scrollHeight) - h;
            // 加入滞回：换行临界点的 1~2px 测量抖动不应反复挂载/卸载展开按钮，
            // 否则参考条高度和浮层边界会跟着来回重测，表现为输入时偶发闪烁。
            setIsOverflowing((prev) => (prev ? overflowPx > 1 : overflowPx > 6));
        };

        // RO 的首次通知也必须遵守首屏让步，否则它会绕过 timer，在打开后的下一帧强制测布局。
        const firstDelay = compactFloatingPromptPanel ? 160 : 0;
        let ready = !compactFloatingPromptPanel;
        let measureRaf: number | null = null;
        const scheduleMeasure = () => {
            if (!ready || measureRaf !== null || shellAnimatingRef.current) return;
            measureRaf = window.requestAnimationFrame(() => {
                measureRaf = null;
                checkOverflow();
            });
        };
        const t1 = window.setTimeout(() => { ready = true; scheduleMeasure(); }, firstDelay);
        scheduleMeasure();
        const t2 = window.setTimeout(scheduleMeasure, firstDelay + 80);

        const observer =
            typeof ResizeObserver !== 'undefined'
                ? new ResizeObserver(scheduleMeasure)
                : null;
        if (observer) {
            observer.observe(editable);
            observer.observe(outer);
        }

        const handleInput = scheduleMeasure;
        editable.addEventListener('input', handleInput);

        return () => {
            window.clearTimeout(t1);
            if (measureRaf !== null) window.cancelAnimationFrame(measureRaf);
            window.clearTimeout(t2);
            if (observer) observer.disconnect();
            editable.removeEventListener('input', handleInput);
        };
    }, [localExpanded, compactFloatingPromptPanel, promptOverflowRemeasureKey]);

    // 提示词区域滚轮：本地滚动并阻止冒泡到画布（与 TextNode textarea 一致）
    useEffect(() => {
        const el = promptScrollContainerRef.current;
        if (!el) return;

        const handleWheel = (e: WheelEvent) => {
            e.stopPropagation();
            e.preventDefault();
            el.scrollTop += e.deltaY;
        };

        el.addEventListener('wheel', handleWheel, { passive: false, capture: true });
        return () => {
            el.removeEventListener('wheel', handleWheel, { capture: true });
        };
    }, []);

    /** 聚焦/双击提示词时 WebView 可能误滚 document，导致画布底部留白、导航小窗上移 */
    const lockPromptEditorPageScroll = useCallback(() => {
        if (typeof window === 'undefined') return;
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
    }, []);

    useEffect(() => {
        const editable = editableRef.current;
        if (!editable) return;
        const onSelectStart = (e: Event) => {
            if (hasContentRef.current || effectivePromptEditingRef.current) return;
            e.preventDefault();
        };
        editable.addEventListener('selectstart', onSelectStart);
        return () => editable.removeEventListener('selectstart', onSelectStart);
    }, []);

    const handleCopy = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
        const range = selection.getRangeAt(0);
        if (!editableRef.current?.contains(range.commonAncestorContainer)) return;
        const fragment = range.cloneContents();
        const temp = document.createElement('div');
        temp.appendChild(fragment);
        const text = extractGenNodePromptFromContentEditable(temp);
        if (!text) return;
        e.clipboardData.setData('text/plain', text);
        e.preventDefault();
    }, []);

    useEffect(() => {
        if (!showAssetAtDropdown) return;
        const handlePointerDownOutside = (ev: PointerEvent) => {
            const target = ev.target;
            if (!target || !(target instanceof Element)) return;
            if (isGenPromptRefFloatingTarget(target)) return;
            if (assetDropdownRef.current?.contains(target)) return;
            if (promptScrollContainerRef.current?.contains(target)) return;
            closeAssetAtDropdown();
        };
        window.addEventListener('pointerdown', handlePointerDownOutside, true);
        return () => window.removeEventListener('pointerdown', handlePointerDownOutside, true);
    }, [showAssetAtDropdown, closeAssetAtDropdown]);

    useLayoutEffect(() => {
        if (!showAssetAtDropdown || !atMentionPreferAbove) return;
        updateAssetAtDropdownPosition();
        const menu = assetDropdownRef.current;
        if (!menu || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(updateAssetAtDropdownPosition);
        observer.observe(menu);
        if (editableRef.current) observer.observe(editableRef.current);
        return () => observer.disconnect();
    }, [showAssetAtDropdown, atMentionPreferAbove, updateAssetAtDropdownPosition]);

    // 弹窗打开时仅在滚动/缩放时重定位（避免每帧 rAF 占用 GPU/JS）
    useEffect(() => {
        if (!showAssetAtDropdown) return;
        const schedule = () => {
            if (repositionThrottleRef.current) return;
            repositionThrottleRef.current = setTimeout(() => {
                repositionThrottleRef.current = null;
                updateAssetAtDropdownPosition();
            }, 150);
        };
        window.addEventListener('resize', schedule, { passive: true });
        window.addEventListener('scroll', schedule, { passive: true, capture: true });
        return () => {
            window.removeEventListener('resize', schedule);
            window.removeEventListener('scroll', schedule, true);
            if (repositionThrottleRef.current) {
                clearTimeout(repositionThrottleRef.current);
                repositionThrottleRef.current = null;
            }
        };
    }, [showAssetAtDropdown, updateAssetAtDropdownPosition]);

    useEffect(() => {
        if (!showAssetAtDropdownRef.current) return;
        updateAssetAtDropdownPosition();
    }, [promptOverflowRemeasureKey, updateAssetAtDropdownPosition]);
    
    // 提示词外壳：顶栏放放大钮，下方滚动区独立雾化（高度由 wrapperStyle 控制）
    const promptShellWrapperCollapsedClass = PROMPT_WRAPPER_COLLAPSED_CLASS;
    const promptShellWrapperExpandedClass = compactFloatingPromptPanel
        ? 'relative flex w-full min-w-0 shrink-0 flex-col'
        : PROMPT_WRAPPER_EXPANDED_CLASS;
    const promptShellInnerClass = PROMPT_INNER_SCROLL_CLASS;

    const finishPromptShellExpand = useCallback(
        (nextExpanded: boolean, animGen: number) => {
            if (expandAnimGenRef.current !== animGen) return;
            const inner = promptScrollContainerRef.current;
            if (inner) inner.style.overflow = '';
            shellAnimatingRef.current = false;
            localExpandedRef.current = nextExpanded;
            applyCommittedShellSize(nextExpanded);
            setLocalExpanded(nextExpanded);
            persistExpandedToParent(nextExpanded);
            if (nextExpanded) measureExpandedViewportMaxHeight();
        },
        [applyCommittedShellSize, measureExpandedViewportMaxHeight, persistExpandedToParent],
    );

    const handleToggleExpand = useCallback(() => {
        if (promptExpandMode === 'popup') {
            const togglePopup = composerPopupToggleRef.current;
            if (togglePopup) {
                togglePopup();
                return;
            }
            setSelfPopup((open) => !open);
            return;
        }
        if (!onPromptExpandedChange) return;
        if (shellAnimatingRef.current) return;
        const nextExpanded = !localExpandedRef.current;
        const viewportMaxPx = nextExpanded && promptScrollContainerRef.current
            ? computeGenPromptExpandedMaxHeightPx(promptScrollContainerRef.current)
            : expandedViewportMaxPx;
        if (nextExpanded) setExpandedViewportMaxPx(viewportMaxPx);
        pendingPersistExpandedRef.current = nextExpanded;
        if (isCanvasViewInteracting) {
            finishPromptShellExpand(nextExpanded, ++expandAnimGenRef.current);
            return;
        }
        const shell = promptShellRef.current;
        if (!shell || typeof shell.animate !== 'function') {
            finishPromptShellExpand(nextExpanded, ++expandAnimGenRef.current);
            return;
        }
        const fromPx = localExpandedRef.current ? expandedShellPx : collapsedShellPx;
        const toPx = nextExpanded
            ? Math.min(compactFloatingPromptPanel ? GEN_FLOATING_PROMPT_EXPANDED_PX : viewportMaxPx, viewportMaxPx)
            : collapsedShellPx;
        const delta = Math.abs(toPx - fromPx);
        if (delta < 1) {
            finishPromptShellExpand(nextExpanded, ++expandAnimGenRef.current);
            return;
        }
        const animGen = ++expandAnimGenRef.current;
        shellAnimatingRef.current = true;
        cancelPromptShellAnimations(expandAnimsRef.current);
        expandAnimsRef.current = [];
        const inner = promptScrollContainerRef.current;
        if (inner) inner.style.overflow = 'hidden';
        shell.style.transition = 'none';
        shell.style.clipPath = '';
        shell.style.overflow = 'hidden';
        shell.style.height = `${fromPx}px`;
        if (!compactFloatingPromptPanel) {
            shell.style.maxHeight = `${Math.max(fromPx, toPx)}px`;
        }
        const { animations, finished } = playPromptShellHeight(shell, fromPx, toPx);
        expandAnimsRef.current = animations;
        void finished.then(() => {
            finishPromptShellExpand(nextExpanded, animGen);
        });
    }, [
        collapsedShellPx,
        compactFloatingPromptPanel,
        expandedShellPx,
        expandedViewportMaxPx,
        finishPromptShellExpand,
        isCanvasViewInteracting,
        onPromptExpandedChange,
        promptExpandMode,
    ]);

    const showExpandControl = promptExpandMode === 'popup'
        || ((alwaysShowExpandControl || isOverflowing || localExpanded) && !!onPromptExpandedChange);

    // 稳定引用：expandButton 若每渲染新建，会被下方 effect 当作依赖变化 → onExpandControlChange(父级 setState)
    // → 父级重渲染 → 本组件重渲染 → 新 expandButton → 再 setState，形成无限渲染循环。
    const expandButton = useMemo(
        () =>
            showExpandControl ? (
                <PromptExpandButton expanded={shellExpanded} isDark={isDark} onToggle={handleToggleExpand} />
            ) : null,
        [showExpandControl, shellExpanded, isDark, handleToggleExpand],
    );

    useEffect(() => {
        if (!onExpandControlChange) return;
        if (!expandControlOnReferenceStrip) {
            onExpandControlChange(null);
            return;
        }
        if (shellAnimatingRef.current) return;
        onExpandControlChange(expandButton);
    }, [expandControlOnReferenceStrip, expandButton, onExpandControlChange, shellExpanded]);

    const showInlineExpandButton = !expandControlOnReferenceStrip && expandButton;

    return (
        <PromptComposerPopup open={selfPopup} isDark={isDark} onClose={() => setSelfPopup(false)}>
        <div
            ref={promptShellRef}
            data-prompt-shell="true"
            className={
                shellExpanded ? promptShellWrapperExpandedClass : promptShellWrapperCollapsedClass
            }
            style={{
                overflow: 'hidden',
                contain: 'layout style paint',
            }}
        >
            {connectorAtMentionItems.length > 0 && <div ref={connectorIconsRef} hidden aria-hidden="true">
                {connectorAtMentionItems.map(item => <span key={item.id} data-connector-icon={item.id}>{item.icon}</span>)}
            </div>}
            {showInlineExpandButton ? (
                <div className="flex h-7 shrink-0 items-center justify-end pr-0.5">{expandButton}</div>
            ) : null}
            <div
                ref={promptScrollContainerRef}
                data-scrollable="true"
                className={promptShellInnerClass}
                style={{ overscrollBehavior: 'contain' }}
            >
            <div
                ref={(el) => {
                    (editableRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
                    if (typeof externalEditorRef === 'function') {
                        externalEditorRef(el);
                    } else if (externalEditorRef) {
                        (externalEditorRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
                    }
                }}
                data-node-type="gen-node"
                data-node-id={nodeId}
                data-has-overflow={isOverflowing ? 'true' : 'false'}
                data-prompt-editor-area="true"
                role={editorLabel ? "textbox" : undefined}
                aria-label={editorLabel}
                aria-multiline={editorLabel ? true : undefined}
                contentEditable={!disabled}
                onInput={handleInputEvent}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onCopy={handleCopy}
                onKeyUp={saveCursorPosition}
                onMouseUp={saveCursorPosition}
                onMouseDownCapture={(e) => {
                    if (disabled) {
                        e.preventDefault();
                        e.stopPropagation();
                        return;
                    }
                    // 生成图/视频节点：提示词区单击即编辑；阻止冒泡到画布，避免触发节点拖拽
                    const target = e.target as HTMLElement;
                    const closeBtn = target.closest('[data-ref-pill-close]') as HTMLElement | null;
                    if (closeBtn) {
                        e.preventDefault();
                        e.stopPropagation();
                        pendingPromptClickViewportRef.current = null;
                        promptRefPillPointerRef.current = null;
                        const pill = closeBtn.closest('[data-prompt-ref]') as HTMLElement | null;
                        if (pill && editableRef.current?.contains(pill)) {
                            handleRemoveRefPill(pill);
                        }
                        return;
                    }
                    if (target.closest('button')) return;
                    if (e.button !== 0) return;

                    e.stopPropagation();
                    lockPromptEditorPageScroll();
                    effectivePromptEditingRef.current = true;
                    promptMouseDragRef.current = true;
                    // 进编辑样式立即写 DOM，不依赖本次 setState 重渲染
                    if (editableRef.current) {
                        (editableRef.current.style as CSSStyleDeclaration & { webkitUserModify?: string }).webkitUserModify =
                            'read-write-plaintext-only';
                        editableRef.current.style.caretColor = '';
                    }

                    const chip = target.closest('[data-prompt-ref], [data-magic-item], [data-smart-edit-protocol]') as HTMLElement | null;
                    if (chip?.hasAttribute('data-smart-edit-protocol') && editableRef.current?.contains(chip)) {
                        e.preventDefault();
                        const rect = chip.getBoundingClientRect();
                        const raw = chip.getAttribute('data-smart-edit-raw') || '';
                        setProtocolPromptTip({
                            raw,
                            left: rect.left,
                            bottom: window.innerHeight - rect.top + 8,
                        });
                        pendingPromptClickViewportRef.current = null;
                        promptRefPillPointerRef.current = null;
                        return;
                    }
                    if (chip?.hasAttribute('data-prompt-ref') && editableRef.current?.contains(chip)) {
                        // 不 preventDefault：允许从 pill 上开始/反向拖选；单击逻辑放到 onClick 且仅在未拖选时触发
                        pendingPromptClickViewportRef.current = null;
                        promptRefPillPointerRef.current = {
                            x: e.clientX,
                            y: e.clientY,
                            pill: chip,
                        };
                        // 勿 flushSync：同步重渲染会吃掉本次 mousedown 选区起点
                        if (!effectivePromptEditing) {
                            setIsPromptEditing(true);
                        }
                        return;
                    }
                    if (chip && editableRef.current?.contains(chip)) {
                        pendingPromptClickViewportRef.current = null;
                        promptRefPillPointerRef.current = null;
                        if (!effectivePromptEditing) {
                            setIsPromptEditing(true);
                        }
                        return;
                    }

                    promptRefPillPointerRef.current = null;
                    // 正文点击：记录视口坐标；进编辑态后由 focus/click 按坐标落光标
                    pendingPromptClickViewportRef.current = { clientX: e.clientX, clientY: e.clientY };
                    if (!effectivePromptEditing) {
                        setIsPromptEditing(true);
                    }
                }}
                onClick={(e) => {
                    const clickX = e.clientX;
                    const clickY = e.clientY;
                    saveCursorPosition();
                    // 须在浏览器根据点击落好光标后再清理幽灵空格，避免 mousedown 阶段恢复旧偏移导致跳光标
                    window.requestAnimationFrame(() => {
                        if (!editableRef.current || !effectivePromptEditingRef.current) return;
                        if (showRefPillSwitchMenuRef.current) {
                            restoreCursorAtActiveRefPill();
                            pendingPromptClickViewportRef.current = null;
                            promptRefPillPointerRef.current = null;
                            return;
                        }
                        const editable = editableRef.current;
                        const sel = window.getSelection();
                        const hasRange =
                            !!sel &&
                            !sel.isCollapsed &&
                            sel.rangeCount > 0 &&
                            !!sel.getRangeAt(0).commonAncestorContainer &&
                            editable.contains(sel.getRangeAt(0).commonAncestorContainer);

                        // 已有拖选（含反向选区）：绝不能打开 pill 菜单或折叠光标
                        if (hasRange) {
                            saveGenPromptCursorPos(editable);
                            pendingPromptClickViewportRef.current = null;
                            promptRefPillPointerRef.current = null;
                            return;
                        }

                        const pillPointer = promptRefPillPointerRef.current;
                        promptRefPillPointerRef.current = null;
                        if (pillPointer && pillPointer.pill.isConnected && editable.contains(pillPointer.pill)) {
                            const moved =
                                Math.hypot(clickX - pillPointer.x, clickY - pillPointer.y) > 4;
                            if (!moved) {
                                if (openedRefPillMenuThisGestureRef.current) {
                                    openedRefPillMenuThisGestureRef.current = false;
                                    return;
                                }
                                if (promptReferenceItemsRef.current.length > 0) {
                                    openRefPillSwitchMenu(pillPointer.pill);
                                    return;
                                }
                                placeCursorBeforePromptChip(editable, pillPointer.pill);
                                saveCursorPosition();
                                return;
                            }
                        }

                        // 先清幽灵空格再读光标：清理会删掉光标前的空格，先读的偏移会往后错一格
                        stripSpuriousChipSpacesOnly(editable);

                        // 优先保留浏览器已落下的光标；长多段+Pill 时坐标探测易误判到文末
                        const liveBefore = readGenPromptSelectionOffsets(editable);
                        const textLen = extractGenNodePromptFromContentEditable(editable).length;
                        const hadLiveCaret =
                            liveBefore.start >= 0 &&
                            liveBefore.start === liveBefore.end &&
                            (liveBefore.start < textLen || !pendingPromptClickViewportRef.current);

                        if (hadLiveCaret && liveBefore.start < textLen) {
                            setGenPromptSelectionInEditable(editable, liveBefore.start, liveBefore.end);
                            saveGenPromptCursorPos(editable);
                            pendingPromptClickViewportRef.current = null;
                            return;
                        }

                        const pending = pendingPromptClickViewportRef.current;
                        if (pending) {
                            if (
                                tryPlaceCaretInGenPromptEditableFromPoint(
                                    editable,
                                    pending.clientX,
                                    pending.clientY,
                                )
                            ) {
                                saveGenPromptCursorPos(editable);
                            }
                            pendingPromptClickViewportRef.current = null;
                        } else if (hadLiveCaret) {
                            setGenPromptSelectionInEditable(editable, liveBefore.start, liveBefore.end);
                            saveGenPromptCursorPos(editable);
                        }
                    });
                }}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    (e.nativeEvent as MouseEvent & { __handledByContent?: boolean }).__handledByContent = true;
                    lockPromptEditorPageScroll();
                    pendingPromptClickViewportRef.current = { clientX: e.clientX, clientY: e.clientY };
                    if (!effectivePromptEditing) {
                        flushSync(() => setIsPromptEditing(true));
                    }
                }}
                onCompositionStart={handleCompositionStart}
                onCompositionEnd={handleCompositionEnd}
                onFocus={(event) => {
                    if (detectWebLinks && event.target instanceof HTMLAnchorElement) return;
                    setIsFocused(true);
                    lockPromptEditorPageScroll();
                    if (editableRef.current) {
                        try {
                            document.execCommand('defaultParagraphSeparator', false, 'br');
                        } catch {
                            /* WebView2 / 部分环境可能不支持 */
                        }
                        const editable = editableRef.current;
                        const liveBefore = readGenPromptSelectionOffsets(editable);
                        const textLen = extractGenNodePromptFromContentEditable(editable).length;
                        normalizeGenNodePromptEditableDom(editable);
                        const pending = pendingPromptClickViewportRef.current;
                        if (pending) {
                            const placed = tryPlaceCaretInGenPromptEditableFromPoint(
                                editable,
                                pending.clientX,
                                pending.clientY,
                            );
                            if (
                                !placed &&
                                liveBefore.start >= 0 &&
                                liveBefore.start === liveBefore.end &&
                                liveBefore.start < textLen
                            ) {
                                setGenPromptSelectionInEditable(
                                    editable,
                                    liveBefore.start,
                                    liveBefore.end,
                                );
                            }
                            saveGenPromptCursorPos(editable);
                        } else if (
                            liveBefore.start >= 0 &&
                            liveBefore.end >= 0
                        ) {
                            setGenPromptSelectionInEditable(
                                editable,
                                liveBefore.start,
                                liveBefore.end,
                            );
                            saveGenPromptCursorPos(editable);
                        }
                    }
                }}
                onBlur={(e) => {
                    saveCursorPosition();
                    // 必须先 flush 再 setIsFocused(false)：否则失焦当帧用旧空 value 盖掉大段未落库 DOM，
                    // 紧接着点生成会读到空提示词并弹出「请输入提示词…」
                    flushPendingPromptToParent();
                    setIsFocused(false);
                    if (suppressRefPillSwitchBlurCloseRef.current) {
                        suppressRefPillSwitchBlurCloseRef.current = false;
                        requestAnimationFrame(() => {
                            restoreCursorAtActiveRefPill();
                        });
                        return;
                    }
                    if (suppressAssetDropdownBlurCloseRef.current) {
                        suppressAssetDropdownBlurCloseRef.current = false;
                        requestAnimationFrame(() => {
                            editableRef.current?.focus({ preventScroll: true });
                        });
                        return;
                    }
                    const related = e.relatedTarget;
                    if (related instanceof Element && isGenPromptRefFloatingTarget(related)) {
                        return;
                    }
                    pendingPromptClickViewportRef.current = null;
                    window.setTimeout(() => {
                        if (isGenPromptRefFloatingTarget(document.activeElement)) return;
                        if (showRefPillSwitchMenuRef.current) return;
                        if (showAssetAtDropdownRef.current) return;
                        if (!auxiliaryPromptEditMode) {
                            setIsPromptEditing(false);
                        }
                        setShowAtDropdown(false);
                        closeAssetAtDropdown();
                        closeRefPillSwitchMenu();
                        saveCursorPosition();
                        flushPendingPromptToParent();
                        if (editableRef.current) {
                            upgradePromptRefPillsFromDom();
                        }
                    }, 0);
                }}
                className={`relative w-full min-h-full resize-none outline-none p-2 bg-transparent overflow-x-hidden overflow-y-hidden ${
                    compactFloatingPromptPanel ? 'text-sm leading-6' : 'text-lg leading-relaxed'
                } ${
                    isDark ? 'text-zinc-200' : 'text-zinc-800'
                } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
                style={{ 
                    overflowWrap: 'break-word',
                    wordWrap: 'break-word',
                    wordBreak: 'normal',
                    whiteSpace: 'pre-wrap',
                    lineHeight: compactFloatingPromptPanel ? '24px' : 1.5,
                    fontFamily: 'inherit',
                    letterSpacing: 'normal',
                    cursor: allowPromptTextSelection ? 'text' : 'grab',
                    userSelect: allowPromptTextSelection ? 'text' : 'none',
                    WebkitUserSelect: allowPromptTextSelection ? 'text' : 'none',
                    caretColor: !effectivePromptEditing ? 'transparent' : undefined,
                    // 有内容时一直开：勿绑定 isPromptEditing，否则进编辑当帧改样式会打断拖选/反向选区
                    WebkitUserModify: allowPromptTextSelection ? 'read-write-plaintext-only' : undefined,
                } as React.CSSProperties}
                suppressContentEditableWarning
            />
            
            {/* Placeholder - lineHeight 与 contenteditable 一致，避免聚焦/选中时文字偏移 */}
            {/* 仅在“真正进入编辑态”时隐藏 placeholder；否则可能出现聚焦但未设置 isPromptEditing 导致空白 */}
            {((!hasContent && !effectivePromptEditing) || (voiceListening && !hasContent)) && (
                <div 
                    className={`absolute inset-0 p-2 pointer-events-none z-[1] ${
                        compactFloatingPromptPanel ? 'text-sm leading-6' : 'text-lg'
                    } ${
                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                    } ${voiceListening ? 'voice-input-breathing' : ''}`}
                    style={{
                        lineHeight: compactFloatingPromptPanel ? '24px' : 1.5,
                        height: '100%',
                    }}
                >
                    {voiceListening
                        ? (voiceSession.status === 'recording' ? tUi("正在听…") : tUi("正在识别你的想法…"))
                        : placeholder}
                </div>
            )}
            {voiceListening && hasContent ? (
                <div
                    className={`voice-input-breathing pointer-events-none absolute right-2 top-1 z-[2] text-[11px] ${
                        isDark ? 'text-zinc-400' : 'text-zinc-500'
                    }`}
                >
                    {voiceSession.status === 'recording' ? tUi("正在听…") : tUi("正在识别你的想法…")}
                </div>
            ) : null}
            {showAssetAtDropdown && assetDropdownAnchored && supportsAssetAtMention && createPortal(
                <GenPromptAtMentionDropdown
                    isDark={isDark}
                    position={assetDropdownPos}
                    searchQuery={atMentionSearchQuery}
                    onSearchQueryChange={setAtMentionSearchQuery}
                    connectedNodes={promptReferenceItems}
                    connectors={connectorAtMentionItems}
                    onSelectConnector={(item) => activateAtMentionNavItem({ kind: 'connector', item })}
                    referenceSectionLabel={referenceSectionLabel}
                    variant={atMentionVariant}
                    onSelectConnectedSlot={handleInsertReferenceSlot}
                    folderCategories={atMentionFolderCategories}
                    assetItems={assetAtMentionItems || []}
                    categoryView={assetCategoryView}
                    onCategoryViewChange={setAssetCategoryView}
                    onSelectAsset={handleSelectAssetFromDropdown}
                    activeNavIndex={assetAtActiveIndex}
                    dropdownRef={assetDropdownRef}
                    onPointerDownCapture={(e) => {
                        e.stopPropagation();
                        suppressAssetDropdownBlurCloseRef.current = true;
                    }}
                    onMouseDown={(e) => {
                        e.stopPropagation();
                    }}
                />,
                document.body
            )}
            {/* Seedance @ 引用弹出：输入 @ 后显示素材列表，点击插入 @1、@2 */}
            {showAtDropdown && seedanceMaterials && seedanceMaterials.length > 0 && (
                <div
                    className={`absolute left-0 right-0 bottom-full mb-1 rounded-lg border shadow-xl overflow-hidden z-[100] max-h-48 overflow-y-auto ${
                        isDark ? 'bg-zinc-800 border-zinc-600' : 'bg-white border-zinc-200'
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                >
                    {seedanceMaterials.map((m, i) => {
                        const refLabel = referenceStripTypeLabel(m.type, i + 1,
                            seedanceMaterials.map((item, index) => ({ mediaType: item.type, position1Based: index + 1 })));
                        const refTag = referenceStripSlotTag(i + 1);
                        return (
                            <button
                                key={m.id}
                                type="button"
                                className={`w-full flex items-center gap-2 px-3 py-2 text-left text-sm ${
                                    i === atActiveIndex
                                        ? isDark
                                            ? 'bg-zinc-700 text-zinc-50'
                                            : 'bg-zinc-100 text-zinc-900'
                                        : isDark
                                            ? 'hover:bg-zinc-700 text-zinc-200'
                                            : 'hover:bg-zinc-100 text-zinc-800'
                                }`}
                                onClick={() => {
                                    applyAtMentionSelectionToPrompt(refTag, { pillUpgrade: true, replaceAdjacentRef: true });
                                    setShowAtDropdown(false);
                                }}
                            >
                                {m.type === 'image' && m.url && (
                                    <img src={m.url} alt="" className="w-10 h-10 rounded object-cover shrink-0" />
                                )}
                                {m.type === 'video' && (
                                    <div className={`w-10 h-10 rounded shrink-0 flex items-center justify-center ${isDark ? 'bg-zinc-700' : 'bg-zinc-200'}`}>
                                        <Video size={18} className={isDark ? 'text-zinc-400' : 'text-zinc-500'} />
                                    </div>
                                )}
                                {m.type === 'audio' && (
                                    <div className={`w-10 h-10 rounded shrink-0 flex items-center justify-center ${isDark ? 'bg-zinc-700' : 'bg-zinc-200'}`}>
                                        <Music size={18} className={isDark ? 'text-green-400' : 'text-green-600'} />
                                    </div>
                                )}
                                <span className="truncate">{refLabel}</span>
                            </button>
                        );
                    })}
                </div>
            )}
            </div>
            {showCharacterCount && hasContent && characterCount > 0 && (
                <output
                    data-prompt-character-count
                    aria-label={`${tUi('字符数')} ${characterCount}`}
                    aria-live="off"
                    className="flex h-5 shrink-0 select-none items-center justify-end gap-1 pr-2 text-[11px] leading-5 text-zinc-500"
                >
                    <span className="tabular-nums" style={{ color: isDark ? '#f59000' : '#b85c00' }}>{characterCount}</span>
                    <span>{tUi('字符')}</span>
                </output>
            )}
            {refPillSwitchMenu && promptReferenceItems.length > 0
                ? createPortal(
                      <PromptRefPillSwitchPopover
                          isDark={isDark}
                          anchorRect={refPillSwitchMenu.anchorRect}
                          items={promptReferenceItems}
                          currentPosition1Based={refPillSwitchMenu.currentPosition1Based}
                          onSelectSlot={handleSelectRefPillSlot}
                          popoverRef={refPillSwitchPopoverRef}
                          onPointerDownCapture={() => {
                              suppressRefPillSwitchBlurCloseRef.current = true;
                          }}
                          onPointerDown={(e) => {
                              e.stopPropagation();
                          }}
                          onMouseDown={(e) => {
                              e.stopPropagation();
                          }}
                      />,
                      document.body,
                  )
                : null}
            {protocolPromptTip
                ? createPortal(
                      <button
                          type="button"
                          data-smart-edit-protocol-tip
                          className="fixed z-[10140] max-w-[320px] rounded-xl bg-[#202022] px-3 py-2 text-left text-[12px] text-white shadow-[0_8px_28px_rgba(0,0,0,.35)]"
                          style={{ left: protocolPromptTip.left, bottom: protocolPromptTip.bottom }}
                          onClick={() => setProtocolPromptTip(null)}
                      >
                          <div className="mb-1 text-[10px] text-white/45">{tUi("提示词")}</div>
                          <div className="break-all font-mono leading-5">{protocolPromptTip.raw}</div>
                      </button>,
                      document.body,
                  )
                : null}
            <PromptReferenceHoverPreview
                editorRef={editableRef}
                references={promptReferenceItems}
                suspended={isCanvasViewInteracting || !!refPillSwitchMenu}
            />
        </div>
        </PromptComposerPopup>
    );
};
