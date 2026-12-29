import React, { memo, useEffect, useState } from 'react';
import { Bot, Camera, Edit3, Eye, EyeOff, Text, Lightbulb, Move, MousePointerClick, Music, ScanFace, Smile, X } from 'lucide-react';
import { uniqueCanvasNodesById } from '../../../utils/genNodeUpstreamText';
import { isJimengCliModel } from '../../../utils/jimengCliUrl';
import { isMuseVideoModel, MUSE_VIDEO_MAX_IMAGES } from '../../../utils/museVideo';
import {
    getGrokImageMaxReferenceImages,
    isGrokImageModel,
    isGrokVideoUiModel,
    isSeedAudioModel,
    isSeedAudio15FalModel,
    isMaiImage25ProFalModel,
    isMiniMaxH3ImageFalModel,
    isKlingV4ImageFalModel,
    isKlingV4LongImageFalModel,
    isFibo2GenerateFalModel,
    isViduQ3MixFalModel,
    isViduQ3VideoFalModel,
    isViduQ4FalModel,
} from '../../../config/api.constants';
import { isKling45Model } from '../../../utils/kling45Fal';
import { isGenVideoFramesMode } from '../../../utils/genVideoFramesConnection';
import { getKlingV4LongImageFalMaxReferenceImages } from '../../../utils/klingV4LongImageFal';
import type { CanvasNode, MultiAngleConfig } from '../../../types';
import { ConnectedReferenceStripMediaThumb } from '../ConnectedReferenceStripMediaThumb';
import {
    GEN_PROMPT_APPLY_TEXT_EVENT,
    buildGenPromptTextWithInsert,
    getGenNodePromptEditorElement,
    type GenPromptApplyTextDetail,
} from '../../../utils/genNodePromptContentEditable';
import {
    restoreGenPromptInsertCursor,
    saveGenPromptCursorPos,
} from '../../../utils/promptEditableCursor';
import {
    resolveReferenceStripSyncDisplayUrl,
    buildReferenceStripSlotKey,
} from '../../../utils/connectedReferenceStripUtils';
import { referenceStripSlotTag, referenceStripTypeLabel } from '../../../utils/referenceStripAtTag';
import { getNodeTypeName } from '../../../utils/nodeFactory';
import { generateLightingPrompt, type LightingSettings } from '../../UI/LightControlPanel';
import { buildPortraitTexturePrompt } from '../../../utils/portraitTexture';
import { buildMoodAdjustPrompt } from '../../../utils/moodAdjust';
import { getMultiAnglePromptPreview } from '../../../hooks/usePromptAugmentation';
import type { SeedanceMaterialItem } from './types/genImageVideoNodeTypes';
import { CanvasReferencePickerButton } from './CanvasReferencePickerButton';
import {
    pickReferenceStripHoverPreviewSrc,
    ReferenceStripHoverPreview,
    type ReferenceStripHoverPreviewData,
} from '../ReferenceStripHoverPreview';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


/** 上游 3D 角度摘要（供缩略槽 title / 眼睛预览） */
function formatAngleSummary(raw: unknown): string {
    const config = raw as MultiAngleConfig | undefined;
    if (!config?.isActive) return '';
    try {
        const preview = getMultiAnglePromptPreview(config);
        return [preview.zhSummary, preview.enFullLayers].filter(Boolean).join('\n');
    } catch {
        return '3D角度已启动';
    }
}

/** 上游文字编辑数据摘要（供缩略槽 title / 眼睛预览） */
function formatTextEditSummary(raw: unknown): string {
    if (raw == null || raw === '') return '';
    try {
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const mods = (data as { modifications?: Array<{ originalText?: string; newText?: string }> })
            ?.modifications;
        if (!Array.isArray(mods) || mods.length === 0) return '文字编辑';
        return mods
            .map((mod, i) => `${i + 1}. 将"${mod.originalText ?? ''}"修改为"${mod.newText ?? ''}"`)
            .join('\n');
    } catch {
        return '文字编辑';
    }
}

/** 上游移动对象数据摘要（供缩略槽 title / 眼睛预览） */
function formatMoveObjectSummary(raw: unknown): string {
    if (raw == null || raw === '') return '';
    try {
        const mo = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!mo || typeof mo !== 'object') return '移动对象';
        const subj = (mo as { subject?: { label?: string } }).subject;
        const label = typeof subj?.label === 'string' ? subj.label.trim() : '';
        const sr = (mo as { source?: { rect?: Record<string, unknown> } }).source?.rect;
        const tr = (mo as { target?: { rect?: Record<string, unknown> } }).target?.rect;
        const lines = [
            label ? `主体：${label}` : '移动对象',
            sr
                ? `源区域(px)：x=${sr.x}, y=${sr.y}, w=${sr.w}, h=${sr.h}`
                : '',
            tr
                ? `目标区域(px)：x=${tr.x}, y=${tr.y}, w=${tr.w}, h=${tr.h}`
                : '',
        ].filter(Boolean);
        return lines.join('\n') || '移动对象';
    } catch {
        return '移动对象';
    }
}

/** 与画布节点顶栏一致：尽量多显示，超出由调用方 CSS truncate */
function formatUpstreamLabelName(name: string, maxChars = 32): string {
    const raw = String(name || '').trim();
    if (!raw) return '未命名节点';
    const chars = Array.from(raw);
    if (chars.length <= maxChars) return raw;
    return `${chars.slice(0, maxChars).join('')}...`;
}

const STRIP_ICON_BTN_IDLE_DARK =
    'border-white/10 bg-white/[0.08] text-zinc-400 hover:bg-white/[0.12] hover:text-zinc-300';
const STRIP_ICON_BTN_IDLE_LIGHT =
    'border-zinc-200 bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-600';

export type ActiveReferenceStripRow = {
    imgSrc: string;
    refAssetId?: string;
    referenceThumbSrc: string;
    isResolvingLocalRef: boolean;
    mediaType: 'image' | 'video' | 'audio';
    sourceNode?: CanvasNode;
    seedanceMaterial?: SeedanceMaterialItem;
};

export type GenMarkerBadgeProps = {
    hasMarkers: boolean;
    markerDescriptions: string[];
    isDark: boolean;
};

export function GenMarkerBadge({ hasMarkers, markerDescriptions, isDark }: GenMarkerBadgeProps) {
    useUiLanguage();
    if (!hasMarkers) return null;

    const markerCount = markerDescriptions.reduce((count, desc) => {
        return count + (desc.match(/\n/g) || []).length + 1;
    }, 0);

    return (
        <div
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium ${
                isDark
                    ? 'bg-zinc-800/40 text-zinc-300 border border-zinc-600/30'
                    : 'bg-white text-cyan-600 border border-cyan-300'
            }`}
        >
            <span>📍</span>
            <span>{tUi("文字标记 (")}{markerCount})</span>
        </div>
    );
}

export type GenConnectedImagesStripProps = {
    isDark: boolean;
    node: CanvasNode;
    currentModel: string;
    activeReferenceStripRows: ActiveReferenceStripRow[];
    genReferenceStripThumbs: Record<string, string>;
    genPromptExpandControl?: React.ReactNode;
    hasTextEditData: boolean;
    /** @deprecated 改用 upstreamMoveObjectNodes 缩略槽；保留字段以免破坏调用方 */
    hasMoveObjectData?: boolean;
    lightingNodeCount: number;
    lightingPromptSummary: string;
    markersFeedback: { hasMarkers: boolean; markerDescriptions: string[] };
    isSeedanceLikeMaterialsModel: boolean;
    seedanceMaterialsCount: number;
    seedanceMaterialInputRef: React.RefObject<HTMLInputElement | null>;
    seedanceReplaceIndexRef: React.MutableRefObject<number | null>;
    onReorderImages: (fromIdx: number, toIdx: number) => void;
    onRemoveImage: (imgSrc: string, e: React.MouseEvent, materialId?: string) => void;
    onUpdatePrompt: (prompt: string) => void;
    onOpenSeedanceMaterialLightbox: (material: SeedanceMaterialItem, idx: number) => void | Promise<void>;
    onSetSeedanceReplaceMenu: (menu: { x: number; y: number; index: number } | null) => void;
    /** 焦点编辑：进入/退出画布点选识别模式 */
    focusEditActive?: boolean;
    onToggleFocusEdit?: () => void;
    /** panel=提示词面板内；node-overlay=紧凑视频节点预览角标（不打开聚焦面板） */
    placement?: 'panel' | 'node-overlay';
    /** Seed Audio 等：无参考时也显示条，提示可连图片/音频 */
    forceShowStrip?: boolean;
    /** 上游文字 / Agent：进缩略条，样式对齐画布节点顶栏标签（图标+名称） */
    upstreamTextNodes?: CanvasNode[];
    upstreamAgentNodes?: CanvasNode[];
    /** 上游重打光（input-image.settings.lighting.isActive）：进缩略条，与文字同尺寸灯光图标槽 */
    upstreamLightingNodes?: CanvasNode[];
    /** 人像质感调节：点芯片显示眼睛，再点在提示词框预览完整提示词 */
    upstreamPortraitTextureNodes?: CanvasNode[];
    isPortraitTexturePanelOpen?: boolean;
    onTogglePortraitTexturePanel?: () => void;
    onRemovePortraitTexture?: (nodeId: string, e: React.MouseEvent) => void;
    showPortraitTexturePreview?: boolean;
    onTogglePortraitTexturePreview?: () => void;
    /** 情绪调节：点芯片显示眼睛，再点在提示词框预览完整提示词 */
    upstreamMoodAdjustNodes?: CanvasNode[];
    isMoodAdjustPanelOpen?: boolean;
    onToggleMoodAdjustPanel?: () => void;
    onRemoveMoodAdjust?: (nodeId: string, e: React.MouseEvent) => void;
    showMoodAdjustPreview?: boolean;
    onToggleMoodAdjustPreview?: () => void;
    /** 上游文字编辑（input-image.settings.textEditData）：进缩略条，Edit3 图标槽 */
    upstreamTextEditNodes?: CanvasNode[];
    /** 上游移动对象（settings.moveObjectData）：进缩略条，Move 图标槽 */
    upstreamMoveObjectNodes?: CanvasNode[];
    /** 上游 3D 角度（input-image.settings.multiAngle.isActive）：进缩略条，Camera 图标槽 */
    upstreamAngleNodes?: CanvasNode[];
    showUpstreamTextPreview?: boolean;
    onToggleUpstreamTextPreview?: () => void;
    showLightingPreview?: boolean;
    onToggleLightingPreview?: () => void;
    showTextEditPreview?: boolean;
    onToggleTextEditPreview?: () => void;
    showMoveObjectPreview?: boolean;
    onToggleMoveObjectPreview?: () => void;
    showAnglePreview?: boolean;
    onToggleAnglePreview?: () => void;
    onRemoveUpstreamNode?: (nodeId: string, e: React.MouseEvent) => void;
    /** 取消重打光（清 isActive，不断开图片连线） */
    onRemoveLighting?: (nodeId: string, e: React.MouseEvent) => void;
    /** 取消文字编辑（清 textEditData，不断开图片连线） */
    onRemoveTextEdit?: (nodeId: string, e: React.MouseEvent) => void;
    /** 取消移动对象（清 moveObjectData，不断开图片连线） */
    onRemoveMoveObject?: (nodeId: string, e: React.MouseEvent) => void;
    /** 取消 3D 角度（清 multiAngle.isActive，不断开图片连线） */
    onRemoveAngle?: (nodeId: string, e: React.MouseEvent) => void;
    /** 首尾帧槽：与缩略图同一行（首尾帧模式不再显示参考「+」） */
    startEndFramesSlot?: React.ReactNode;
    /** 首尾帧连线签名：保证连线变更时条 UI 即时刷新（不依赖 slot 元素引用） */
    startEndFramesSignature?: string;
    onAddFromCanvas?: () => void;
    canvasPickActive?: boolean;
    /** 文本节点等：额外上下文芯片（转 JSON 模板） */
    extraStripItems?: React.ReactNode;
};

function GenConnectedImagesStripComponent({
    isDark,
    node,
    currentModel,
    activeReferenceStripRows,
    genReferenceStripThumbs,
    genPromptExpandControl,
    hasTextEditData: _hasTextEditData,
    hasMoveObjectData: _hasMoveObjectData,
    lightingNodeCount: _lightingNodeCount,
    lightingPromptSummary: _lightingPromptSummary,
    markersFeedback,
    isSeedanceLikeMaterialsModel,
    seedanceMaterialsCount,
    seedanceMaterialInputRef,
    seedanceReplaceIndexRef,
    onReorderImages,
    onRemoveImage,
    onUpdatePrompt,
    onOpenSeedanceMaterialLightbox,
    onSetSeedanceReplaceMenu,
    focusEditActive = false,
    onToggleFocusEdit,
    placement = 'panel',
    forceShowStrip = false,
    upstreamTextNodes = [],
    upstreamAgentNodes = [],
    upstreamLightingNodes = [],
    upstreamPortraitTextureNodes = [],
    isPortraitTexturePanelOpen = false,
    onTogglePortraitTexturePanel,
    onRemovePortraitTexture,
    showPortraitTexturePreview = false,
    onTogglePortraitTexturePreview,
    upstreamMoodAdjustNodes = [],
    isMoodAdjustPanelOpen = false,
    onToggleMoodAdjustPanel,
    onRemoveMoodAdjust,
    showMoodAdjustPreview = false,
    onToggleMoodAdjustPreview,
    upstreamTextEditNodes = [],
    upstreamMoveObjectNodes = [],
    upstreamAngleNodes = [],
    showUpstreamTextPreview = false,
    onToggleUpstreamTextPreview,
    showLightingPreview = false,
    onToggleLightingPreview,
    showTextEditPreview = false,
    onToggleTextEditPreview,
    showMoveObjectPreview = false,
    onToggleMoveObjectPreview,
    showAnglePreview = false,
    onToggleAnglePreview,
    onRemoveUpstreamNode,
    onRemoveLighting,
    onRemoveTextEdit,
    onRemoveMoveObject,
    onRemoveAngle,
    startEndFramesSlot,
    startEndFramesSignature: _startEndFramesSignature,
    onAddFromCanvas,
    canvasPickActive = false,
    extraStripItems,
}: GenConnectedImagesStripProps) {
    useUiLanguage();
    const isNodeOverlay = placement === 'node-overlay';
    // 【P2】悬停/拖拽缩略图索引下沉到本组件内部：鼠标扫过参考条只重渲染本组件，不再触发 7000+ 行父组件整树重渲染
    const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(null);
    const [hoverPreview, setHoverPreview] = useState<ReferenceStripHoverPreviewData | null>(null);

    // 换位 drop 后偶发不触发槽位 onDragEnd，拖拽态会卡住；勿用 opacity（WebView2 易残留半透明发灰）
    useEffect(() => {
        if (draggedImageIndex == null) return;
        const clearDrag = () => setDraggedImageIndex(null);
        window.addEventListener('dragend', clearDrag, true);
        window.addEventListener('drop', clearDrag, true);
        return () => {
            window.removeEventListener('dragend', clearDrag, true);
            window.removeEventListener('drop', clearDrag, true);
        };
    }, [draggedImageIndex]);
    const [scrollRowEl, setScrollRowEl] = useState<HTMLDivElement | null>(null);
    const [scrollFade, setScrollFade] = useState({ left: false, right: false });
    useEffect(() => {
        const el = scrollRowEl;
        if (!el) return;
        const sync = () => {
            const max = el.scrollWidth - el.clientWidth;
            const left = el.scrollLeft > 1;
            const right = el.scrollLeft < max - 1;
            setScrollFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
        };
        // 原生捕获监听：先于画布拦截滚轮，阻止画布缩放
        const wheel = (event: WheelEvent) => {
            if (event.ctrlKey || event.metaKey) return;
            event.preventDefault();
            event.stopPropagation();
            if (el.scrollWidth <= el.clientWidth + 1) return;
            const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1;
            el.scrollLeft += delta * unit;
        };
        sync();
        el.addEventListener('wheel', wheel, { capture: true, passive: false });
        el.addEventListener('scroll', sync, { passive: true });
        const ro = new ResizeObserver(sync);
        ro.observe(el);
        Array.from(el.children).forEach((child) => ro.observe(child));
        return () => {
            el.removeEventListener('wheel', wheel, true);
            el.removeEventListener('scroll', sync);
            ro.disconnect();
        };
    });
    const [hoveredUpstreamId, setHoveredUpstreamId] = useState<string | null>(null);
    /** 点击方块后才露出眼睛；再点眼睛切换提示词预览 */
    const [armedUpstreamEyeId, setArmedUpstreamEyeId] = useState<string | null>(null);
    const upstreamLabelNodes = uniqueCanvasNodesById([
        ...upstreamTextNodes,
        ...upstreamAgentNodes,
    ]);
    const hasUpstreamLabels = upstreamLabelNodes.length > 0;
    const hasLightingLabels = upstreamLightingNodes.length > 0;
    const hasPortraitTextureLabels = upstreamPortraitTextureNodes.length > 0;
    const hasMoodAdjustLabels = upstreamMoodAdjustNodes.length > 0;
    const hasTextEditLabels = upstreamTextEditNodes.length > 0;
    const hasAngleLabels = upstreamAngleNodes.length > 0;
    const hasMarkerLabel = markersFeedback.hasMarkers;
    const markerCount = markersFeedback.markerDescriptions.reduce((count, desc) => {
        return count + (desc.match(/\n/g) || []).length + 1;
    }, 0);
    const markerTitle =
        markersFeedback.markerDescriptions.filter(Boolean).join('\n\n') ||
        `文字标记 (${markerCount})`;
    const isFramesMode = isGenVideoFramesMode(node);
    // gen-image：无参考图时也显示条（魔杖 +「+」），用于焦点编辑入口
    // gen-video：无参考图时仅显示「+」虚拟框，不启用焦点编辑魔杖
    // gen-speech：默认仅上游文字/Agent；Seed Audio 等可 forceShowStrip 以展示可连图片/音频
    // 上游文字/Agent/灯光/文字编辑/3D角度：同样进入缩略条
    const showStrip =
        isNodeOverlay ||
        forceShowStrip ||
        activeReferenceStripRows.length > 0 ||
        hasUpstreamLabels ||
        hasLightingLabels ||
        hasPortraitTextureLabels ||
        hasMoodAdjustLabels ||
        hasTextEditLabels ||
        hasAngleLabels ||
        hasMarkerLabel ||
        (node.type === 'gen-image' && !!onToggleFocusEdit) ||
        node.type === 'gen-video' ||
        node.type === 'text-node';
    if (!showStrip) return null;
    const showPlusSlot = !isFramesMode || Boolean(node.settings?.metasoMixedReferences);

    const markerLabelItem = hasMarkerLabel ? (
        <div
            key="upstream-marker-label"
            className="relative h-9 w-9 shrink-0"
            title={markerTitle}
        >
            <div
                className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border ${
                    isDark
                        ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)]'
                        : 'border-zinc-300 bg-zinc-50 text-zinc-700'
                }`}
                aria-label={tUi("文字标记 ({0})", markerCount)}
            >
                <Text size={16} strokeWidth={1.75} />
            </div>
        </div>
    ) : null;

    const plusSlot = (
        <CanvasReferencePickerButton
            isDark={isDark}
            active={canvasPickActive}
            title={tUi("从画布选择可连接的参考节点")}
            onClick={() => onAddFromCanvas?.()}
        />
    );

    const upstreamLabelItems = upstreamLabelNodes.map((srcNode, labelIdx) => {
        const fullName = srcNode.nodeName?.trim() || getNodeTypeName(srcNode.type);
        const shortName = formatUpstreamLabelName(fullName);
        const isAgent = srcNode.type === 'custom-agent';
        const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-zinc-700';
        const eyeVisible =
            !!onToggleUpstreamTextPreview && armedUpstreamEyeId === srcNode.id;
        return (
            <div
                key={`upstream-label-${srcNode.id}-${labelIdx}`}
                className="relative h-9 w-9 shrink-0"
                onMouseEnter={() => setHoveredUpstreamId(srcNode.id)}
                onMouseLeave={() => setHoveredUpstreamId((id) => (id === srcNode.id ? null : id))}
                title={shortName !== fullName ? fullName : isAgent ? tUi("上游 Agent 节点") : tUi("上游文字节点")}
            >
                {onRemoveUpstreamNode ? (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={(e) => onRemoveUpstreamNode(srcNode.id, e)}
                        className={`absolute right-0 top-0 z-[5] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                            hoveredUpstreamId === srcNode.id ? 'opacity-100' : 'opacity-0'
                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                        title={tUi("取消连接")}
                    >
                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                    </button>
                ) : null}
                {eyeVisible ? (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            showUpstreamTextPreview
                                ? isDark
                                    ? 'border-white/40 bg-white/15 text-white'
                                    : 'border-blue-300 bg-blue-100 text-blue-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                        }`}
                        title={showUpstreamTextPreview ? tUi("隐藏上游文字") : tUi("查看上游文字")}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleUpstreamTextPreview?.();
                            if (showUpstreamTextPreview) {
                                setArmedUpstreamEyeId(null);
                            }
                        }}
                    >
                        {showUpstreamTextPreview ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            isDark
                                ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                                : 'border-zinc-300 bg-zinc-50 text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100'
                        }`}
                        title={tUi("{0}（点击显示眼睛预览）", shortName)}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!onToggleUpstreamTextPreview) return;
                            setArmedUpstreamEyeId(srcNode.id);
                        }}
                    >
                        {isAgent ? (
                            <Bot size={16} strokeWidth={1.75} className={labelCls} />
                        ) : (
                            <Text size={16} strokeWidth={1.75} className={labelCls} />
                        )}
                    </button>
                )}
            </div>
        );
    });

    const lightingLabelItems = upstreamLightingNodes.map((srcNode, lightingIdx) => {
        const lighting = srcNode.settings?.lighting as LightingSettings | undefined;
        const lightingSummary = lighting ? generateLightingPrompt(lighting) : '';
        const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-zinc-700';
        const eyeVisible = !!onToggleLightingPreview && armedUpstreamEyeId === `lighting:${srcNode.id}`;
        const slotTitle = lightingSummary
            ? `灯光 ${lightingIdx + 1}：${lightingSummary}`
            : `灯光 ${lightingIdx + 1}`;
        return (
            <div
                key={`upstream-lighting-${srcNode.id}`}
                className="relative h-9 w-9 shrink-0"
                onMouseEnter={() => setHoveredUpstreamId(`lighting:${srcNode.id}`)}
                onMouseLeave={() =>
                    setHoveredUpstreamId((id) => (id === `lighting:${srcNode.id}` ? null : id))
                }
                title={tUi(slotTitle)}
            >
                {onRemoveLighting ? (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={(e) => onRemoveLighting(srcNode.id, e)}
                        className={`absolute right-0 top-0 z-[5] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                            hoveredUpstreamId === `lighting:${srcNode.id}` ? 'opacity-100' : 'opacity-0'
                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                        title={tUi("取消重打光")}
                    >
                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                    </button>
                ) : null}
                {eyeVisible ? (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            showLightingPreview
                                ? isDark
                                    ? 'border-zinc-500 bg-[#1f1f1f] text-zinc-200'
                                    : 'border-zinc-400 bg-zinc-100 text-zinc-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                        }`}
                        title={showLightingPreview ? tUi("隐藏灯光提示词") : tUi("查看灯光提示词")}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleLightingPreview?.();
                            if (showLightingPreview) {
                                setArmedUpstreamEyeId(null);
                            }
                        }}
                    >
                        {showLightingPreview ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            isDark
                                ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                                : 'border-zinc-300 bg-zinc-50 text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100'
                        }`}
                        title={tUi("{0}（点击显示眼睛预览）", slotTitle)}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!onToggleLightingPreview) return;
                            setArmedUpstreamEyeId(`lighting:${srcNode.id}`);
                        }}
                    >
                        <Lightbulb size={16} strokeWidth={1.75} className={labelCls} />
                    </button>
                )}
            </div>
        );
    });

    const portraitTextureLabelItems = upstreamPortraitTextureNodes.map((srcNode, portraitIdx) => {
        const summary = buildPortraitTexturePrompt(srcNode.settings?.portraitTexture);
        const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-zinc-700';
        const slotId = `portrait-texture:${srcNode.id}`;
        const eyeVisible = !!onTogglePortraitTexturePreview && armedUpstreamEyeId === slotId;
        const slotTitle = summary
            ? `人像质感 ${portraitIdx + 1}：${summary}`
            : `人像质感 ${portraitIdx + 1}`;
        return (
            <div
                key={`upstream-portrait-texture-${srcNode.id}`}
                className="relative h-9 w-9 shrink-0"
                onMouseEnter={() => setHoveredUpstreamId(slotId)}
                onMouseLeave={() =>
                    setHoveredUpstreamId((id) => (id === slotId ? null : id))
                }
                title={tUi(slotTitle)}
            >
                {onRemovePortraitTexture ? (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={(e) => onRemovePortraitTexture(srcNode.id, e)}
                        className={`absolute right-0 top-0 z-[5] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                            hoveredUpstreamId === slotId ? 'opacity-100' : 'opacity-0'
                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                        title={tUi("取消人像质感调节")}
                    >
                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                    </button>
                ) : null}
                {eyeVisible ? (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            showPortraitTexturePreview
                                ? isDark
                                    ? 'border-zinc-500 bg-[#1f1f1f] text-zinc-200'
                                    : 'border-zinc-400 bg-zinc-100 text-zinc-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                        }`}
                        title={showPortraitTexturePreview ? tUi("隐藏人像质感提示词") : tUi("查看人像质感提示词")}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onTogglePortraitTexturePreview?.();
                            if (showPortraitTexturePreview) {
                                setArmedUpstreamEyeId(null);
                            }
                        }}
                    >
                        {showPortraitTexturePreview ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            isPortraitTexturePanelOpen
                                ? isDark
                                    ? 'border-white/40 bg-white/15 text-white'
                                    : 'border-blue-300 bg-blue-100 text-blue-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100'
                        }`}
                        title={tUi("{0}（点击显示眼睛预览）", slotTitle)}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!onTogglePortraitTexturePreview) return;
                            setArmedUpstreamEyeId(slotId);
                        }}
                    >
                        <ScanFace size={16} strokeWidth={1.75} className={labelCls} />
                    </button>
                )}
            </div>
        );
    });

    const moodAdjustLabelItems = upstreamMoodAdjustNodes.map((srcNode, moodIdx) => {
        const summary = buildMoodAdjustPrompt(srcNode.settings?.moodAdjust);
        const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-zinc-700';
        const slotId = `mood-adjust:${srcNode.id}`;
        const eyeVisible = !!onToggleMoodAdjustPreview && armedUpstreamEyeId === slotId;
        const slotTitle = summary
            ? `情绪调节 ${moodIdx + 1}：${summary}`
            : `情绪调节 ${moodIdx + 1}`;
        return (
            <div
                key={`upstream-mood-adjust-${srcNode.id}`}
                className="relative h-9 w-9 shrink-0"
                onMouseEnter={() => setHoveredUpstreamId(slotId)}
                onMouseLeave={() =>
                    setHoveredUpstreamId((id) => (id === slotId ? null : id))
                }
                title={tUi(slotTitle)}
            >
                {onRemoveMoodAdjust ? (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={(e) => onRemoveMoodAdjust(srcNode.id, e)}
                        className={`absolute right-0 top-0 z-[5] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                            hoveredUpstreamId === slotId ? 'opacity-100' : 'opacity-0'
                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                        title={tUi("取消情绪调节")}
                    >
                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                    </button>
                ) : null}
                {eyeVisible ? (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            showMoodAdjustPreview
                                ? isDark
                                    ? 'border-zinc-500 bg-[#1f1f1f] text-zinc-200'
                                    : 'border-zinc-400 bg-zinc-100 text-zinc-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                        }`}
                        title={showMoodAdjustPreview ? tUi("隐藏情绪调节提示词") : tUi("查看情绪调节提示词")}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleMoodAdjustPreview?.();
                            if (showMoodAdjustPreview) {
                                setArmedUpstreamEyeId(null);
                            }
                        }}
                    >
                        {showMoodAdjustPreview ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            isMoodAdjustPanelOpen
                                ? isDark
                                    ? 'border-white/40 bg-white/15 text-white'
                                    : 'border-blue-300 bg-blue-100 text-blue-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-700 hover:border-zinc-400 hover:bg-zinc-100'
                        }`}
                        title={tUi("{0}（点击显示眼睛预览）", slotTitle)}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!onToggleMoodAdjustPreview) return;
                            setArmedUpstreamEyeId(slotId);
                        }}
                    >
                        <Smile size={16} strokeWidth={1.75} className={labelCls} />
                    </button>
                )}
            </div>
        );
    });

    const textEditLabelItems = upstreamTextEditNodes.map((srcNode, textEditIdx) => {
        const summary = formatTextEditSummary(srcNode.settings?.textEditData);
        const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-orange-700';
        const eyeVisible = !!onToggleTextEditPreview && armedUpstreamEyeId === `text-edit:${srcNode.id}`;
        const slotTitle = summary
            ? `文字编辑 ${textEditIdx + 1}：${summary}`
            : `文字编辑 ${textEditIdx + 1}`;
        return (
            <div
                key={`upstream-text-edit-${srcNode.id}`}
                className="relative h-9 w-9 shrink-0"
                onMouseEnter={() => setHoveredUpstreamId(`text-edit:${srcNode.id}`)}
                onMouseLeave={() =>
                    setHoveredUpstreamId((id) => (id === `text-edit:${srcNode.id}` ? null : id))
                }
                title={tUi(slotTitle)}
            >
                {onRemoveTextEdit ? (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={(e) => onRemoveTextEdit(srcNode.id, e)}
                        className={`absolute right-0 top-0 z-[5] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                            hoveredUpstreamId === `text-edit:${srcNode.id}` ? 'opacity-100' : 'opacity-0'
                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                        title={tUi("取消文字编辑")}
                    >
                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                    </button>
                ) : null}
                {eyeVisible ? (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            showTextEditPreview
                                ? isDark
                                    ? 'border-orange-400/50 bg-orange-950/40 text-orange-200'
                                    : 'border-orange-300 bg-orange-100 text-orange-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                        }`}
                        title={showTextEditPreview ? tUi("隐藏文字编辑") : tUi("查看文字编辑")}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleTextEditPreview?.();
                            if (showTextEditPreview) {
                                setArmedUpstreamEyeId(null);
                            }
                        }}
                    >
                        {showTextEditPreview ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            isDark
                                ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                                : 'border-orange-200 bg-orange-50 text-orange-700 hover:border-orange-300 hover:bg-orange-100'
                        }`}
                        title={tUi("{0}（点击显示眼睛预览）", slotTitle)}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!onToggleTextEditPreview) return;
                            setArmedUpstreamEyeId(`text-edit:${srcNode.id}`);
                        }}
                    >
                        <Edit3 size={16} strokeWidth={1.75} className={labelCls} />
                    </button>
                )}
            </div>
        );
    });

    const moveObjectLabelItems = upstreamMoveObjectNodes.map((srcNode, moveIdx) => {
        const summary = formatMoveObjectSummary(srcNode.settings?.moveObjectData);
        const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-violet-700';
        const eyeVisible =
            !!onToggleMoveObjectPreview && armedUpstreamEyeId === `move-object:${srcNode.id}`;
        const slotTitle = summary
            ? `移动对象 ${moveIdx + 1}：${summary}`
            : `移动对象 ${moveIdx + 1}`;
        return (
            <div
                key={`upstream-move-object-${srcNode.id}`}
                className="relative h-9 w-9 shrink-0"
                onMouseEnter={() => setHoveredUpstreamId(`move-object:${srcNode.id}`)}
                onMouseLeave={() =>
                    setHoveredUpstreamId((id) => (id === `move-object:${srcNode.id}` ? null : id))
                }
                title={tUi(slotTitle)}
            >
                {onRemoveMoveObject ? (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={(e) => onRemoveMoveObject(srcNode.id, e)}
                        className={`absolute right-0 top-0 z-[5] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                            hoveredUpstreamId === `move-object:${srcNode.id}`
                                ? 'opacity-100'
                                : 'opacity-0'
                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                        title={tUi("取消移动对象")}
                    >
                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                    </button>
                ) : null}
                {eyeVisible ? (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            showMoveObjectPreview
                                ? isDark
                                    ? 'border-violet-400/50 bg-violet-950/40 text-violet-200'
                                    : 'border-violet-300 bg-violet-100 text-violet-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                        }`}
                        title={showMoveObjectPreview ? tUi("隐藏移动对象") : tUi("查看移动对象")}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleMoveObjectPreview?.();
                            if (showMoveObjectPreview) {
                                setArmedUpstreamEyeId(null);
                            }
                        }}
                    >
                        {showMoveObjectPreview ? (
                            <EyeOff size={16} strokeWidth={1.75} />
                        ) : (
                            <Eye size={16} strokeWidth={1.75} />
                        )}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            isDark
                                ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                                : 'border-violet-200 bg-violet-50 text-violet-700 hover:border-violet-300 hover:bg-violet-100'
                        }`}
                        title={tUi("{0}（点击显示眼睛预览）", slotTitle)}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!onToggleMoveObjectPreview) return;
                            setArmedUpstreamEyeId(`move-object:${srcNode.id}`);
                        }}
                    >
                        <Move size={16} strokeWidth={1.75} className={labelCls} />
                    </button>
                )}
            </div>
        );
    });

    const angleLabelItems = upstreamAngleNodes.map((srcNode, angleIdx) => {
        const summary = formatAngleSummary(srcNode.settings?.multiAngle);
        const labelCls = isDark ? 'text-[rgba(245,245,245,0.75)]' : 'text-sky-700';
        const eyeVisible = !!onToggleAnglePreview && armedUpstreamEyeId === `angle:${srcNode.id}`;
        const slotTitle = summary
            ? `3D角度 ${angleIdx + 1}：${summary}`
            : `3D角度 ${angleIdx + 1}`;
        return (
            <div
                key={`upstream-angle-${srcNode.id}`}
                className="relative h-9 w-9 shrink-0"
                onMouseEnter={() => setHoveredUpstreamId(`angle:${srcNode.id}`)}
                onMouseLeave={() =>
                    setHoveredUpstreamId((id) => (id === `angle:${srcNode.id}` ? null : id))
                }
                title={tUi(slotTitle)}
            >
                {onRemoveAngle ? (
                    <button
                        type="button"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={(e) => onRemoveAngle(srcNode.id, e)}
                        className={`absolute right-0 top-0 z-[5] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity ${
                            hoveredUpstreamId === `angle:${srcNode.id}` ? 'opacity-100' : 'opacity-0'
                        } ${isDark ? 'bg-red-600 hover:bg-red-500' : 'bg-red-500 hover:bg-red-600'} text-white shadow-lg`}
                        title={tUi("取消3D角度")}
                    >
                        <svg width="6" height="6" viewBox="0 0 8 8" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M1 1L7 7M7 1L1 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                    </button>
                ) : null}
                {eyeVisible ? (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            showAnglePreview
                                ? isDark
                                    ? 'border-sky-400/50 bg-sky-950/40 text-sky-200'
                                    : 'border-sky-300 bg-sky-100 text-sky-800'
                                : isDark
                                  ? 'border-zinc-700 bg-[#1f1f1f]/40 text-zinc-300 hover:border-zinc-600 hover:text-white'
                                  : 'border-zinc-300 bg-zinc-50 text-zinc-600 hover:border-zinc-400 hover:text-zinc-800'
                        }`}
                        title={showAnglePreview ? tUi("隐藏3D角度提示词") : tUi("查看3D角度提示词")}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleAnglePreview?.();
                            if (showAnglePreview) {
                                setArmedUpstreamEyeId(null);
                            }
                        }}
                    >
                        {showAnglePreview ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                    </button>
                ) : (
                    <button
                        type="button"
                        className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded border transition-colors ${
                            isDark
                                ? 'border-zinc-700 bg-[#1f1f1f]/40 text-[rgba(245,245,245,0.75)] hover:border-zinc-600 hover:bg-zinc-800/60'
                                : 'border-sky-200 bg-sky-50 text-sky-700 hover:border-sky-300 hover:bg-sky-100'
                        }`}
                        title={tUi("{0}（点击显示眼睛预览）", slotTitle)}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (!onToggleAnglePreview) return;
                            setArmedUpstreamEyeId(`angle:${srcNode.id}`);
                        }}
                    >
                        <Camera size={16} strokeWidth={1.75} className={labelCls} />
                    </button>
                )}
            </div>
        );
    });

    const isSeedAudioStrip = isSeedAudioModel(currentModel) || isSeedAudio15FalModel(currentModel);
    const seedAudioTypeOrdinalBySrc = (() => {
        if (!isSeedAudioStrip) return null as Map<string, number> | null;
        const map = new Map<string, number>();
        let imageN = 0;
        let audioN = 0;
        for (const row of activeReferenceStripRows) {
            if (row.mediaType === 'audio') {
                audioN += 1;
                map.set(row.imgSrc, audioN);
            } else if (row.mediaType === 'image') {
                imageN += 1;
                map.set(row.imgSrc, imageN);
            }
        }
        return map;
    })();

    // Grok 绘画参考图：2.0 最多 5 张，其余最多 3 张；超出不展示
    // https://x.ai/news/grok-imagine-image-2
    const maxReferenceThumbs = isJimengCliModel(currentModel)
        ? activeReferenceStripRows.length
        : isMuseVideoModel(currentModel)
        ? MUSE_VIDEO_MAX_IMAGES
        : isMiniMaxH3ImageFalModel(currentModel)
        ? 16
        : isKlingV4ImageFalModel(currentModel)
        ? 10
        : isKlingV4LongImageFalModel(currentModel)
        ? getKlingV4LongImageFalMaxReferenceImages(node.settings?.klingLongImageSkill)
        : isMaiImage25ProFalModel(currentModel) || isFibo2GenerateFalModel(currentModel)
        ? 1
        : isViduQ3MixFalModel(currentModel)
        ? 4
        : isViduQ3VideoFalModel(currentModel) || isKling45Model(currentModel)
        ? 2
        : isViduQ4FalModel(currentModel)
        ? 15
        : isGrokImageModel(currentModel) || currentModel === 'grok-imagine-image-2.0-fal' || currentModel === 'grok-imagine-image-fal' || currentModel === 'grok-imagine-image-quality-fal'
        ? getGrokImageMaxReferenceImages(currentModel)
        : isGrokVideoUiModel(currentModel)
          ? String(node.settings?.grok15WorkflowMode || '') === 'edit' ||
            String(node.settings?.grok15WorkflowMode || '') === 'extend'
              ? 3
              : 7
          : 50;
    const referenceSlots = activeReferenceStripRows.map((row, index) => ({
        mediaType: row.mediaType, position1Based: index + 1,
    }));
    const thumbItems = activeReferenceStripRows
        .slice(0, maxReferenceThumbs)
        .map(
            (
                {
                    imgSrc,
                    refAssetId,
                    referenceThumbSrc,
                    isResolvingLocalRef,
                    mediaType,
                    sourceNode,
                    seedanceMaterial,
                },
                idx,
            ) => {
            const sourceMarkerCount = Array.isArray(sourceNode?.markers)
                ? sourceNode!.markers!.filter((m) => !m.isAnalyzing).length
                : 0;
            const seedAudioOrdinal = seedAudioTypeOrdinalBySrc?.get(imgSrc);
            const referenceLabel = referenceStripTypeLabel(mediaType, idx + 1, referenceSlots);
            // 角标按参考条顺序 1、2、3…；Seed Audio 的 @音频N 仍用类型内序号
            const badgeNumber = idx + 1;
            const badgePos = isNodeOverlay
                ? 'left-0.5 top-0.5'
                : 'left-0 top-0 -translate-x-1/2 -translate-y-1/2';
            const hoverTitle =
                sourceNode?.nodeName?.trim() ||
                seedanceMaterial?.name?.trim() ||
                referenceLabel;
            // key 必须按「槽位」区分：Alt 复制后同图 URL 可多条并存（见 connectedImages 注释），
            // 仅用 imgSrc / assetId 会撞 React key。优先源节点 id，再回退 idx 消歧。
            const stripSlotKey = buildReferenceStripSlotKey({
                idx,
                sourceNodeId: sourceNode?.id,
                assetId: refAssetId,
                materialId: seedanceMaterial?.id,
            });
            return (
                <div
                    key={stripSlotKey}
                    data-image-reorder-thumb
                    className={`relative shrink-0 cursor-grab active:cursor-grabbing touch-none select-none ${
                        draggedImageIndex === idx
                            ? isDark
                                ? 'scale-[0.97] ring-2 ring-white/40'
                                : 'scale-[0.97] ring-2 ring-zinc-400/70'
                            : ''
                    }`}
                    draggable
                    onMouseEnter={(e) => {
                        if (draggedImageIndex != null) return;
                        const fallback =
                            genReferenceStripThumbs[referenceThumbSrc] ||
                            referenceThumbSrc ||
                            (seedanceMaterial
                                ? referenceThumbSrc || imgSrc
                                : resolveReferenceStripSyncDisplayUrl(imgSrc, sourceNode) || imgSrc);
                        const src = pickReferenceStripHoverPreviewSrc(e.currentTarget, fallback);
                        if (mediaType !== 'audio' && !src) return;
                        setHoverPreview({
                            src,
                            rect: e.currentTarget.getBoundingClientRect(),
                            mediaType,
                            title: hoverTitle,
                        });
                    }}
                    onMouseLeave={() => {
                        setHoverPreview(null);
                    }}
                    onDragStart={(e) => {
                        if ((e.target as HTMLElement).closest('button')) {
                            e.preventDefault();
                            return;
                        }
                        e.dataTransfer.setData('text/plain', String(idx));
                        e.dataTransfer.effectAllowed = 'move';
                        e.stopPropagation();
                        setDraggedImageIndex(idx);
                        setHoverPreview(null);
                        // 浏览器截取幽灵图后再强制源槽不透明，避免拖完残留灰态
                        const el = e.currentTarget;
                        requestAnimationFrame(() => {
                            el.style.opacity = '1';
                        });
                    }}
                    onDragEnd={(e) => {
                        e.stopPropagation();
                        e.currentTarget.style.opacity = '';
                        setDraggedImageIndex(null);
                    }}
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
                        setDraggedImageIndex(null);
                        const from = Number(e.dataTransfer.getData('text/plain'));
                        if (!Number.isNaN(from) && from !== idx) onReorderImages(from, idx);
                    }}
                >
                    <div className="group/frame relative h-[38px] w-[38px] shrink-0">
                        <span
                            className={`pointer-events-none absolute z-[3] flex h-4 w-4 items-center justify-center rounded-full border text-[9px] font-semibold leading-none ${badgePos} ${
                                isDark
                                    ? 'border-white/25 bg-[#1f1f1f] text-white'
                                    : 'border-zinc-300 bg-zinc-100 text-zinc-800'
                            }`}
                            title={
                                sourceMarkerCount > 0
                                    ? tUi("文字标记 {0} 个", sourceMarkerCount)
                                    : isSeedAudioStrip
                                      ? mediaType === 'audio'
                                          ? tUi("音频{0}", seedAudioOrdinal ?? badgeNumber)
                                          : tUi("图片{0}", seedAudioOrdinal ?? badgeNumber)
                                      : referenceLabel
                            }
                        >
                            {badgeNumber}
                        </span>
                        <button
                            type="button"
                            onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                            }}
                            onClick={(e) => onRemoveImage(imgSrc, e, seedanceMaterial?.id)}
                            className="absolute -right-1 -top-1 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-black opacity-0 transition-opacity group-hover/frame:opacity-100"
                            title={tUi("取消引用")}
                        >
                            <X className="h-3 w-3 text-white" strokeWidth={2} aria-hidden />
                        </button>
                        <div
                            className={`relative size-[38px] cursor-pointer overflow-hidden rounded-[10px] border ${
                                isDark
                                    ? 'border-white/10 bg-[#1f1f1f]'
                                    : 'border-zinc-300 bg-zinc-100'
                            }`}
                            title={tUi('点击插入 {0} 标签', `@${referenceLabel}`)}
                            onMouseDown={(e) => {
                                e.stopPropagation();
                                const editable =
                                    getGenNodePromptEditorElement(node.id) ??
                                    document.querySelector<HTMLDivElement>(
                                        `[data-node-type="gen-node"][data-node-id="${node.id}"]`,
                                    );
                                if (editable) {
                                    saveGenPromptCursorPos(editable);
                                }
                            }}
                            onClick={(e) => {
                                e.stopPropagation();
                                const editable =
                                    getGenNodePromptEditorElement(node.id) ??
                                    document.querySelector<HTMLDivElement>(
                                        `[data-node-type="gen-node"][data-node-id="${node.id}"]`,
                                    );
                                if (!editable) return;
                                // Seed Audio：图片参考网页端不写 @图片N；仅音频参考插入 @音频N（按音频序号，非条上角标）
                                if (isSeedAudioStrip && mediaType !== 'audio') {
                                    return;
                                }
                                const audioAtIndex =
                                    isSeedAudioStrip && seedAudioOrdinal != null
                                        ? seedAudioOrdinal
                                        : badgeNumber;
                                // 插入 @N pill（展示节点名）；发送时再转官方 <IMAGE_N> / @imgN
                                const suffix = isSeedAudioStrip
                                    ? `@音频${audioAtIndex}`
                                    : referenceStripSlotTag(idx + 1);
                                const { text, cursor } = buildGenPromptTextWithInsert(editable, suffix);
                                const syncedText = text.replace(/\s+(@(?:图片|视频|音频)?\d+)/g, '$1');
                                editable.dataset.cursorPos = String(cursor);
                                editable.dispatchEvent(
                                    new CustomEvent<GenPromptApplyTextDetail>(GEN_PROMPT_APPLY_TEXT_EVENT, {
                                        detail: {
                                            text: syncedText,
                                            cursor,
                                            pillUpgrade: true,
                                        },
                                    }),
                                );
                                onUpdatePrompt(syncedText);
                                editable.focus({ preventScroll: true });
                                restoreGenPromptInsertCursor(editable);
                            }}
                            onDoubleClick={(e) => {
                                if (!seedanceMaterial) return;
                                e.preventDefault();
                                e.stopPropagation();
                                if (seedanceMaterial.type === 'image' || seedanceMaterial.type === 'video') {
                                    void onOpenSeedanceMaterialLightbox(seedanceMaterial, idx);
                                }
                            }}
                            onContextMenu={
                                seedanceMaterial && !seedanceMaterial.id.startsWith('seedance-conn-')
                                    ? (e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          onSetSeedanceReplaceMenu({
                                              x: e.clientX,
                                              y: e.clientY,
                                              index: idx,
                                          });
                                      }
                                    : undefined
                            }
                        >
                            {seedanceMaterial?.type === 'audio' ? (
                                <div
                                    className={`relative flex h-full w-full items-center justify-center ${
                                        isDark ? 'bg-[#1f1f1f]' : 'bg-zinc-100'
                                    }`}
                                    title={tUi("音频引用")}
                                >
                                    <Music size={14} className={isDark ? 'text-zinc-300' : 'text-zinc-600'} />
                                </div>
                            ) : (
                            <ConnectedReferenceStripMediaThumb
                                rawUrl={imgSrc}
                                displaySrc={
                                    genReferenceStripThumbs[referenceThumbSrc] ||
                                    referenceThumbSrc ||
                                    (seedanceMaterial
                                        ? referenceThumbSrc || imgSrc
                                        : resolveReferenceStripSyncDisplayUrl(imgSrc, sourceNode) || imgSrc)
                                }
                                mediaType={mediaType}
                                sourceNode={sourceNode}
                                className="h-full w-full object-cover"
                                alt={tUi("参考{0} {1}", mediaType === 'video' ? '视频' : mediaType === 'audio' ? '音频' : '图', idx + 1)}
                                isDark={isDark}
                                isLoading={isResolvingLocalRef}
                                useThumbnail
                                preferConstantDisplay
                                blobRecoveryAssetIds={refAssetId ? [refAssetId] : undefined}
                            />
                            )}
                        </div>
                    </div>
                </div>
            );
            },
        );

    const hoverPreviewPortal =
        <ReferenceStripHoverPreview preview={draggedImageIndex == null ? hoverPreview : null} />;

    if (isNodeOverlay) {
        return (
            <div
                className="pointer-events-none absolute inset-0 z-20"
                aria-hidden={false}
            >
                {hoverPreviewPortal}
                <div
                    className="pointer-events-auto absolute left-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1.5"
                    data-gen-ref-strip-overlay
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    {upstreamLabelItems}
                    {markerLabelItem}
                    {textEditLabelItems}
                    {moveObjectLabelItems}
                    {lightingLabelItems}
                    {portraitTextureLabelItems}
                    {moodAdjustLabelItems}
                    {angleLabelItems}
                    {extraStripItems}
                    {thumbItems}
                    {showPlusSlot ? plusSlot : null}
                    {startEndFramesSlot}
                </div>
            </div>
        );
    }

    return (
            <div data-gen-reference-strip="true" className="relative mb-0 min-w-0">
            {hoverPreviewPortal}
            {/* 横滑容器含 pt，角标/叉叉在 padding 内不被裁切；单行 nowrap 有图后高度不变 */}
            <div className="min-w-0">
                <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 pb-2 pr-1">
                    <div
                        ref={setScrollRowEl}
                        className="nowheel flex min-w-0 flex-nowrap items-center gap-2 overflow-x-auto overflow-y-hidden pl-2.5 pt-2.5 scrollbar-hide [&>*]:shrink-0"
                        style={
                            scrollFade.left || scrollFade.right
                                ? {
                                      WebkitMaskImage: `linear-gradient(to right, ${scrollFade.left ? 'transparent 0, #000 40px' : '#000 0'}, ${scrollFade.right ? '#000 calc(100% - 40px), transparent 100%' : '#000 100%'})`,
                                      maskImage: `linear-gradient(to right, ${scrollFade.left ? 'transparent 0, #000 40px' : '#000 0'}, ${scrollFade.right ? '#000 calc(100% - 40px), transparent 100%' : '#000 100%'})`,
                                  }
                                : undefined
                        }
                        onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            e.dataTransfer.dropEffect = 'move';
                        }}
                    >
                    {node.type === 'gen-image' && onToggleFocusEdit ? (
                        <>
                            <button
                                type="button"
                                title={tUi("焦点编辑")}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleFocusEdit();
                                }}
                                className={`relative flex size-[38px] shrink-0 items-center justify-center rounded-[10px] border transition-all ${
                                    focusEditActive
                                        ? isDark
                                            ? 'border-white/10 bg-white/[0.12] text-foreground shadow-inner'
                                            : 'border-cyan-500 bg-cyan-50 text-cyan-700 ring-1 ring-cyan-300'
                                        : isDark
                                          ? 'border-white/10 bg-white/[0.08] text-white/60 hover:bg-white/[0.12] hover:text-foreground'
                                          : STRIP_ICON_BTN_IDLE_LIGHT
                                }`}
                            >
                                <MousePointerClick size={16} strokeWidth={2} />
                            </button>
                            <span
                                className={`h-4 w-px shrink-0 self-center ${
                                    isDark ? 'bg-white/10' : 'bg-black/[0.16]'
                                }`}
                                aria-hidden
                            />
                        </>
                    ) : null}
                    {upstreamLabelItems}
                    {markerLabelItem}
                    {textEditLabelItems}
                    {moveObjectLabelItems}
                    {lightingLabelItems}
                    {portraitTextureLabelItems}
                    {moodAdjustLabelItems}
                    {angleLabelItems}
                    {extraStripItems}
                    {thumbItems}
                    {showPlusSlot ? plusSlot : null}
                    {thumbItems.length > 0 ? (
                        <span
                            className={`shrink-0 whitespace-nowrap text-[11px] ${
                                isDark ? 'text-white/45' : 'text-zinc-500'
                            }`}
                            aria-live="polite"
                        >
                            {tUi("参考图 ")}{thumbItems.length}{tUi(" 张")}</span>
                    ) : null}
                    {startEndFramesSlot}
                </div>
                {genPromptExpandControl ? (
                    <div className="shrink-0 self-center justify-self-end">{genPromptExpandControl}</div>
                ) : null}
                </div>
            </div>
        </div>
    );
}

/**
 * thumbsSignature：提示词每个字变更不重建参考条缩略图。
 * 不比较回调（父组件常内联）；仅比影响条 UI 的数据字段；忽略 node.prompt。
 */
function areGenConnectedImagesStripPropsEqual(
    prev: GenConnectedImagesStripProps,
    next: GenConnectedImagesStripProps,
): boolean {
    if (prev.isDark !== next.isDark) return false;
    if (prev.node.id !== next.node.id || prev.node.type !== next.node.type) return false;
    if (prev.currentModel !== next.currentModel) return false;
    if (prev.activeReferenceStripRows !== next.activeReferenceStripRows) return false;
    if (prev.genReferenceStripThumbs !== next.genReferenceStripThumbs) return false;
    if (prev.genPromptExpandControl !== next.genPromptExpandControl) return false;
    if (prev.hasTextEditData !== next.hasTextEditData) return false;
    if (prev.hasMoveObjectData !== next.hasMoveObjectData) return false;
    if (prev.lightingNodeCount !== next.lightingNodeCount) return false;
    if (prev.lightingPromptSummary !== next.lightingPromptSummary) return false;
    if (prev.markersFeedback !== next.markersFeedback) return false;
    if (prev.isSeedanceLikeMaterialsModel !== next.isSeedanceLikeMaterialsModel) return false;
    if (prev.seedanceMaterialsCount !== next.seedanceMaterialsCount) return false;
    if (prev.focusEditActive !== next.focusEditActive) return false;
    if (prev.placement !== next.placement) return false;
    if (prev.forceShowStrip !== next.forceShowStrip) return false;
    if (prev.upstreamTextNodes !== next.upstreamTextNodes) return false;
    if (prev.upstreamAgentNodes !== next.upstreamAgentNodes) return false;
    if (prev.upstreamLightingNodes !== next.upstreamLightingNodes) return false;
    if (prev.upstreamPortraitTextureNodes !== next.upstreamPortraitTextureNodes) return false;
    if (prev.isPortraitTexturePanelOpen !== next.isPortraitTexturePanelOpen) return false;
    if (prev.showPortraitTexturePreview !== next.showPortraitTexturePreview) return false;
    if (prev.upstreamMoodAdjustNodes !== next.upstreamMoodAdjustNodes) return false;
    if (prev.isMoodAdjustPanelOpen !== next.isMoodAdjustPanelOpen) return false;
    if (prev.showMoodAdjustPreview !== next.showMoodAdjustPreview) return false;
    if (prev.upstreamTextEditNodes !== next.upstreamTextEditNodes) return false;
    if (prev.upstreamMoveObjectNodes !== next.upstreamMoveObjectNodes) return false;
    if (prev.upstreamAngleNodes !== next.upstreamAngleNodes) return false;
    if (prev.showUpstreamTextPreview !== next.showUpstreamTextPreview) return false;
    if (prev.showLightingPreview !== next.showLightingPreview) return false;
    if (prev.showTextEditPreview !== next.showTextEditPreview) return false;
    if (prev.showMoveObjectPreview !== next.showMoveObjectPreview) return false;
    if (prev.showAnglePreview !== next.showAnglePreview) return false;
    if (prev.startEndFramesSlot !== next.startEndFramesSlot) return false;
    if ((prev.startEndFramesSignature || '') !== (next.startEndFramesSignature || '')) return false;
    if (prev.onAddFromCanvas !== next.onAddFromCanvas) return false;
    if (prev.canvasPickActive !== next.canvasPickActive) return false;
    if (prev.extraStripItems !== next.extraStripItems) return false;
    // 首尾帧模式切换 / 模型是否支持首尾帧变化时需刷新（槽位与参考「+」）
    if (isGenVideoFramesMode(prev.node) !== isGenVideoFramesMode(next.node)) return false;
    return true;
}

export const GenConnectedImagesStrip = memo(
    GenConnectedImagesStripComponent,
    areGenConnectedImagesStripPropsEqual,
);
