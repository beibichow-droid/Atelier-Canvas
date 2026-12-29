import { sendPreviewToChat } from './preview/sendPreviewToChat';
import { sendPreviewImagesToStoryboard } from './preview/sendPreviewImagesToStoryboard';
import { sendPreviewToCanvas } from './preview/sendPreviewToCanvas';
import { queryPreviewUpstreamNodes } from './preview/queryPreviewUpstreamNodes';
import React from 'react';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { createPreviewActionScope, type PreviewAction } from './preview/previewActionScope';
import { buildPreviewPuzzleOutputNode } from './preview/upsertPreviewPuzzleOutput';
import { PuzzleStage } from './preview/puzzle/PuzzleStage';
import { PuzzleToolbar } from './preview/puzzle/PuzzleToolbar';
import { PreviewNodeTopToolbar } from './preview/puzzle/PreviewNodeTopToolbar';
import { stitchPuzzleUrls } from './preview/puzzle/renderPuzzleMerge';
import {
    previewPuzzlePersistPatch,
    puzzleMergeSourceUrls,
    puzzleLayoutKey,
    PUZZLE_NODE_DEFAULT_SIZE,
    readPreviewPuzzleSettings,
    syncPuzzlePieces,
    type PreviewPuzzleSettings,
    type PuzzleImageSize,
} from '../../utils/previewPuzzleLogic';
import { applyImperativeCanvasNodeFrame } from '../../utils/canvasNodeMediaFitLive';
import { settleCanvasNodeSizeLive } from '../../utils/canvasNodeSizeLive';
import { Eye, Check, Loader2, Play, AlertCircle } from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { SmartImage, GenerationNodeOverlay } from '../UI';
import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import { useLazyContent, useLazyContents } from '../../hooks/useLazyContent';
import { contentStore } from '../../utils/contentStore';
import { getVideoDisplayUrl, getOriginalDimensionsForDisplayUrl, getAssetIdForDisplayBlobUrl } from '../../utils/helpers';
import { collectReferenceUrlsFromSourceNode } from '../../utils/resolveNodeReferenceUrl';
import { readPreviewWindowAssetOriginalUrl, readLocalCacheManifestAssetAsUrl, isLocalCacheOriginalBlobUrl } from '../../utils/historyLocalAssetResolve';
import { GridStitchModal } from '../modals/GridStitchModal';
import { getCanvasZoomBandOpacity } from '../../utils/canvasZoomBandOpacity';
import { getCanvasPanning, subscribeCanvasPanning } from '../../utils/canvasDragState';
import {
    isCanvasJsSuspended,
    shouldPauseCanvasDecorativeRaf,
    subscribeCanvasJsSuspend,
} from '../../utils/canvasJsSuspend';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { markCompactLightboxHandled, buildPreviewNodeRegenerateClearPatch, previewNodeHasStoredDisplayContent } from '../../utils/compactGenVersions';
import { pickInputImageOssOriginalUrl, isOssPublicHttpUrl, OSS_REMOTE_URL_SETTING_KEY, getPreviewStitchedFullUrl, getPreviewStitchedContentAssetId } from '../../utils/globalOssMaterial';
import { collectGenNodePreviewDisplayUrls, resolveGenNodeSlotOriginalUrlAsync } from '../../utils/genNodeOutputUrl';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { parsePreviewSizeLabel } from './genImageVideo/utils/compactPreviewUtils';
import { isLikelyOssThumbnailPixelSize } from '../../utils/globalOssMaterial';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** Vidu 等 S3 直链常带 Content-Disposition: attachment，浏览器会触发下载而非内联播放；用 fetch→blob→objectURL 可在画布内播放 */
function isViduStyleVideoUrl(url: string | null): boolean {
    if (!url || typeof url !== 'string') return false;
    const u = url.toLowerCase();
    return (u.includes('prod-ss-vidu') || (u.includes('s3') && u.includes('amazonaws'))) && (u.includes('.mp4') || u.includes('/video'));
}

type GenMediaImageEntry = { fullUrl?: string; thumbUrl?: string; url?: string; assetId?: string };

/** 与紧凑节点一致：取最长的一份多图 URL 列表，避免拼接导致索引错位 */
function pickGenNodeMultiThumbList(n: CanvasNode): string[] {
    const settings = (n.settings || {}) as Record<string, unknown>;
    const nodeMjImages = Array.isArray(n.previewMjImages) ? (n.previewMjImages as string[]) : [];
    const settingsMjImages = Array.isArray(settings.mjImages) ? (settings.mjImages as string[]) : [];
    const settingsPreviewMj = Array.isArray(settings.previewMjImages)
        ? (settings.previewMjImages as string[])
        : [];
    const settingsBatch = Array.isArray(settings.batchImages) ? (settings.batchImages as string[]) : [];
    const fromGenerated = Array.isArray(settings.generatedImages)
        ? (settings.generatedImages as GenMediaImageEntry[])
              .map((item) => item.thumbUrl || item.fullUrl || item.url || '')
              .filter((u): u is string => typeof u === 'string' && u.length > 0)
        : [];
    const candidates = [nodeMjImages, settingsPreviewMj, settingsMjImages, settingsBatch, fromGenerated];
    let best: string[] = [];
    for (const list of candidates) {
        if (list.length > best.length) best = list;
    }
    return best;
}

function resolveReferencedPreviewIndexFromNode(
    node: CanvasNode,
    previewMjImages: string[],
    allPreviewImages: string[],
): number {
    const st = (node.settings || {}) as Record<string, unknown>;
    const storedIdx = st.selectedPreviewImageIndex;
    if (typeof storedIdx === 'number' && storedIdx >= 0) {
        const max = Math.max(previewMjImages.length, allPreviewImages.length, 1) - 1;
        return Math.min(storedIdx, max);
    }
    const sel = typeof node.selectedPreviewImage === 'string' ? node.selectedPreviewImage.trim() : '';
    if (!sel) return 0;
    let i = previewMjImages.findIndex((u) => u === sel);
    if (i < 0) i = allPreviewImages.findIndex((u) => u === sel);
    return i >= 0 ? i : 0;
}

/** 预览多图灯箱：`_mj_` 为缩略图 assetId，需映射到原图 assetId */
function resolvePreviewContentAssetId(
    previewAssetId: string | undefined,
    genNode: CanvasNode | undefined,
    localIdx: number,
): string | undefined {
    const id = String(previewAssetId || '').trim();
    if (!id) return undefined;
    if (!/_mj_\d+$/.test(id)) return id;
    const genSettings = (genNode?.settings || {}) as Record<string, unknown>;
    const mjIds = (genSettings._mjAssetIds as string[] | undefined) || [];
    const fromGen = String(mjIds[localIdx] || '').trim();
    if (fromGen && !fromGen.includes('_mj_')) return fromGen;
    const genImages = (genSettings.generatedImages as GenMediaImageEntry[] | undefined) || [];
    const genItem = genImages[localIdx];
    const fromItem = String(genItem?.assetId || '').trim();
    if (fromItem && !fromItem.includes('_mj_') && !fromItem.includes('_batch_')) return fromItem;
    return id.replace(/_mj_\d+$/, '');
}

/** 预览多图灯箱：从展示 blob 反查原图 assetId（本地缓存模式） */
function collectPreviewLightboxAssetIdAtIndex(
    index: number,
    displayUrl: string,
    previewMjAssetIds: string[],
    nodeContentAssetId?: string,
): string | undefined {
    const fromBlob =
        displayUrl.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(displayUrl) || undefined : undefined;
    if (fromBlob) return fromBlob;
    const stored = previewMjAssetIds[index]?.trim();
    if (stored && !stored.includes('_batch_')) return stored;
    const fromNode = String(nodeContentAssetId || '').trim();
    if (index === 0 && fromNode && !fromNode.includes('_batch_')) return fromNode;
    return undefined;
}

interface PreviewContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    item: { url: string; type: string; sourceNode?: CanvasNode; selectedUrls?: string[]; selectedIndices?: number[]; prompt?: string } | null;
}

interface PreviewNodeInlineProps {
    documentSession?: GenerationDocumentSession;
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setPreviewContextMenu: React.Dispatch<React.SetStateAction<PreviewContextMenuState>>;
    setLightboxItem: React.Dispatch<React.SetStateAction<HistoryItem | any | null>>;
    setLightboxOpen: React.Dispatch<React.SetStateAction<boolean>>;
    setChatFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setIsChatOpen: React.Dispatch<React.SetStateAction<boolean>>;
    generateId: () => string;
    viewZoom?: number;
    onDownload?: (url: string, name: string, type: 'image' | 'video' | 'audio') => Promise<void>;
    isDownloading?: boolean;
    downloadProgress?: { current: number; total: number };
    // 【性能优化】渲染质量等级
    renderQuality?: 'low' | 'medium' | 'high';
    // 【新增】用于发送到分镜节点
    nodes?: CanvasNode[];
    connections?: Array<{ id: string; from: string; to: string }>;
    splitImageToShots?: (nodeId: string, imageUrl: string, gridLayout: { rows: number; cols: number }, current?: () => boolean) => Promise<unknown>;
    setConnections?: React.Dispatch<React.SetStateAction<Array<{ id: string; from: string; to: string }>>>;
    // 【新增】画布全屏模式
    setIsCanvasFullscreen?: React.Dispatch<React.SetStateAction<boolean>>;
    // 【新增】从上游绘画/视频节点发起生成，结果仅显示在本预览窗口（上游节点复用）
    onGenerateFromUpstream?: (upstreamNode: CanvasNode) => void;
    /** 【简洁模式】当前是否处于简洁模式；为 true 时单击图片显示上游提示词面板 */
    isCompactMode?: boolean;
    /** 【简洁模式】单击图片时的回调 */
    onCompactModeImageClick?: (nodeId: string) => void;
    /** 全局 UI 紧凑形态（区别于单节点紧凑） */
    isCompactUiMode?: boolean;
    /** 与绘画节点共用「生成动画」开关；关闭时用简约遮罩 */
    enableGenerationNodeAnimation?: boolean;
}

export const PreviewNodeInline: React.FC<PreviewNodeInlineProps> = ({
    node,
    documentSession,
    isDark,
    updateNode,
    setNodes,
    setPreviewContextMenu,
    setLightboxItem,
    setLightboxOpen,
    setChatFiles,
    setIsChatOpen,
    generateId,
    viewZoom = 1,
    onDownload,
    isDownloading = false,
    downloadProgress,
    renderQuality = 'high', // 默认高质量
    nodes = [node],
    connections = [],
    splitImageToShots,
    setConnections,
    setIsCanvasFullscreen,
    onGenerateFromUpstream,
    isCompactMode = false,
    onCompactModeImageClick,
    isCompactUiMode = false,
    enableGenerationNodeAnimation = true,
}) => {
    useUiLanguage();
    const actionPorts = React.useRef({ node, nodes, document: documentSession, setNodes });
    const actionScope = React.useMemo(() => createPreviewActionScope(() => actionPorts.current), []);
    React.useLayoutEffect(() => {
        actionPorts.current = { node, nodes, document: documentSession, setNodes };
        actionScope.observe(nodes);
    });
    React.useEffect(() => { actionScope.activate(); return () => actionScope.dispose(); }, [actionScope]);
    const [gridStitchAction, setGridStitchAction] = React.useState<PreviewAction | null>(null);
    // 多选状态
    const [selectedIndices, setSelectedIndices] = React.useState<number[]>([]);
    const [lastClickedIndex, setLastClickedIndex] = React.useState<number | null>(null);
    // 从上游生成中：点击「使用上游节点生成」后为 true，有内容到达或超时后恢复
    const [isGeneratingFromUpstream, setIsGeneratingFromUpstream] = React.useState(false);
    // 图片回传后进度条淡化消失（不闪白）
    const [progressFadeOut, setProgressFadeOut] = React.useState(false);
    const wasGeneratingRef = React.useRef(false);
    // 匀速递进进度 0→100：用 ref 直接改宽度，避免每帧 setState 与画布拖拽/缩放抢主线程
    const smoothProgressFillRef = React.useRef<HTMLDivElement | null>(null);
    const setSmoothProgressDOM = React.useCallback((p: number) => {
        const el = smoothProgressFillRef.current;
        if (el) el.style.width = `${Math.min(100, Math.max(0, p))}%`;
    }, []);
    // 错误提示已确认关闭（仅本预览内）；再次生成时重置
    const [errorDismissed, setErrorDismissed] = React.useState(false);
    // 事件兜底：点生成时由生成节点派发，本预览收到后立即显示进度，避免 state 未同步导致不显示
    const [showProgressByEvent, setShowProgressByEvent] = React.useState(false);
    /** 再次生成时立即隐藏旧图（含 useLazyContent preferConstantDisplay 缓存） */
    const suppressPreviewMediaRef = React.useRef(false);
    const [, bumpPreviewMediaClearEpoch] = React.useState(0);
    const beginPreviewClearForRegenerate = React.useCallback(() => {
        suppressPreviewMediaRef.current = true;
        bumpPreviewMediaClearEpoch((n) => n + 1);
    }, []);
    // Vidu S3 等直链带 attachment 导致画布内不播放，用 blob URL 内联播放
    const [videoBlobUrl, setVideoBlobUrl] = React.useState<string | null>(null);
    // 【预览裂开修复】blob URL 失效时从 assetStore 重新获取
    const handleBlobUrlRecovery = React.useCallback(async (invalidUrl: string, assetIdHint?: string | null) => {
        if (!invalidUrl?.startsWith('blob:')) return null;
        try {
            const { recoverDeadBlobUrl } = await import('../../utils/helpers');
            return await recoverDeadBlobUrl(invalidUrl, [assetIdHint]);
        } catch {
            return null;
        }
    }, []);
    const [videoBlobLoading, setVideoBlobLoading] = React.useState(false);
    const [videoBlobError, setVideoBlobError] = React.useState(false);

    // 宫格拼接弹窗
    const [showGridStitchModal, setShowGridStitchModal] = React.useState(false);
    const [puzzleDraft, setPuzzleDraft] = React.useState<PreviewPuzzleSettings | null>(null);
    const puzzleDraftRef = React.useRef<PreviewPuzzleSettings | null>(null);
    puzzleDraftRef.current = puzzleDraft;
    const [puzzleMerging, setPuzzleMerging] = React.useState(false);
    const puzzlePersistTimerRef = React.useRef(0);
    const nodeSettingsRef = React.useRef(node.settings);
    nodeSettingsRef.current = node.settings;
    const puzzleFitRef = React.useRef<{
        width: number;
        height: number;
        imageCount: number;
        first: PuzzleImageSize | null;
    }>({ width: node.width, height: node.height, imageCount: 1, first: null });
    const puzzleWindowLockRef = React.useRef(false);
    const puzzleChromeOpenRef = React.useRef(false);
    const sizeFitGenRef = React.useRef(0);
    const isPuzzleWindowLocked = React.useCallback(() => {
        if (puzzleWindowLockRef.current || puzzleChromeOpenRef.current) return true;
        const puzzle =
            puzzleDraftRef.current ||
            readPreviewPuzzleSettings((nodeSettingsRef.current || {}) as Record<string, unknown>);
        return Boolean(puzzle.gridAspectRatio && puzzle.gridAspectRatio !== 'auto');
    }, []);
    const applyPuzzleWindowSize = React.useCallback(
        (size: { width: number; height: number }, extra?: Partial<CanvasNode>) => {
            applyImperativeCanvasNodeFrame(node.id, size.width, size.height);
            updateNode(node.id, { width: size.width, height: size.height, ...extra });
            settleCanvasNodeSizeLive([node.id]);
        },
        [node.id, updateNode],
    );
    const persistPuzzleDraft = React.useCallback((next: PreviewPuzzleSettings) => {
        const prev = readPreviewPuzzleSettings((nodeSettingsRef.current || {}) as Record<string, unknown>);
        const layoutChanged = puzzleLayoutKey(prev) !== puzzleLayoutKey(next);
        const normalized = layoutChanged
            ? {
                  ...next,
                  pieces: (next.pieces || []).map((piece) =>
                      piece.zoom === 1 && piece.offsetX === 0.5 && piece.offsetY === 0.5
                          ? { ...piece, fit: 'contain' as const }
                          : piece,
                  ),
              }
            : next;
        puzzleDraftRef.current = normalized;
        setPuzzleDraft(normalized);
        window.clearTimeout(puzzlePersistTimerRef.current);
        puzzlePersistTimerRef.current = window.setTimeout(() => {
            updateNode(node.id, {
                settings: {
                    ...(nodeSettingsRef.current || {}),
                    ...previewPuzzlePersistPatch(normalized),
                    ...(puzzleChromeOpenRef.current ? { previewPuzzleChromeOpen: true } : {}),
                },
            });
        }, 300);
    }, [node.id, updateNode]);
    React.useEffect(() => () => window.clearTimeout(puzzlePersistTimerRef.current), []);
    React.useEffect(() => {
        if (showGridStitchModal) return;
        setPuzzleDraft(null);
    }, [showGridStitchModal]);
    const [gridStitchImages, setGridStitchImages] = React.useState<string[]>([]);
    const [gridStitchAssetIds, setGridStitchAssetIds] = React.useState<(string | undefined)[]>([]);
    const gridStitchProgressRef = React.useRef(0);
    const gridStitchFinalizingRef = React.useRef(false);
    // 底部操作栏：仅点击预览窗口后淡入显示（与图片输入节点侧边 UI 逻辑一致）
    const [isPreviewFocused, setIsPreviewFocused] = React.useState(false);
    const [puzzleChromeOpen, setPuzzleChromeOpen] = React.useState(() =>
        Boolean((node.settings as Record<string, unknown> | undefined)?.previewPuzzleChromeOpen),
    );
    puzzleChromeOpenRef.current = puzzleChromeOpen;
    const persistPuzzleChromeOpen = React.useCallback((open: boolean) => {
        setPuzzleChromeOpen(open);
        puzzleChromeOpenRef.current = open;
        const nextSettings = { ...(nodeSettingsRef.current || {}) } as Record<string, unknown>;
        if (open) nextSettings.previewPuzzleChromeOpen = true;
        else delete nextSettings.previewPuzzleChromeOpen;
        updateNode(node.id, { settings: nextSettings });
    }, [node.id, updateNode]);
    const previewNodeRef = React.useRef<HTMLDivElement>(null);
    /** 分镜图表宫格：自定义双击检测，避免点击引用时 setState 打断原生 dblclick */
    const storyboardClickStateRef = React.useRef<{ t: number; idx: number } | null>(null);

    const nodeSettingsEarly = (node.settings || {}) as Record<string, unknown>;
    const stitchedFullRefEarly =
        typeof nodeSettingsEarly._stitchedFullUrl === 'string'
            ? nodeSettingsEarly._stitchedFullUrl.trim()
            : '';
    const stitchedPreviewRefEarly =
        typeof nodeSettingsEarly._stitchedPreviewUrl === 'string'
            ? nodeSettingsEarly._stitchedPreviewUrl.trim()
            : '';
    const isMosaicPreview = Boolean(nodeSettingsEarly._isStoryboardMosaic && stitchedFullRefEarly);
    const previewContentRef =
        isMosaicPreview
            ? stitchedPreviewRefEarly || stitchedFullRefEarly
            : typeof node.content === 'string'
              ? node.content
              : '';

    // 预览窗口缩略图：nodeType=preview 优先加载，移出视窗再回来时优先用缓存常态显示，不重复加载
    const contentAssetId =
        (node as { _contentAssetId?: string })._contentAssetId ||
        ((node.settings as Record<string, unknown>)?._contentAssetId as string | undefined);
    const contentThumbnailAssetId = (node.settings as Record<string, unknown>)?._thumbnailAssetId as string | undefined;
    const isPreviewVideoNode = node.previewType === 'video';
    const { content: loadedContent, isLoading: isContentLoading } = useLazyContent(previewContentRef, {
        usePreview: !isPreviewVideoNode && !isMosaicPreview,
        useOriginal: isMosaicPreview,
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
        allowSessionBlob: isPreviewVideoNode,
        allowDirectOssUrl: isMosaicPreview,
        blobRecoveryAssetIds: contentThumbnailAssetId
            ? [contentThumbnailAssetId, contentAssetId].filter((id): id is string => Boolean(id))
            : contentAssetId
              ? [contentAssetId]
              : undefined,
    });
    
    const { content: loadedSelectedImage } = useLazyContent(node.selectedPreviewImage as string | undefined, {
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
    });
    
    const { content: loadedSelectedVideo } = useLazyContent(node.selectedPreviewVideo as string | undefined, {
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
    });
    
    const previewMjImages = (node.previewMjImages as string[]) || [];
    const previewMjRecoveryIds = React.useMemo(
        () =>
            (((node as { _previewMjAssetIds?: (string | undefined)[] })._previewMjAssetIds) || []).map(
                (id) => (id ? [id] : undefined),
            ),
        [node],
    );
    const lazyMjImages = useLazyContents(previewMjImages, {
        usePreview: true,
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
        blobRecoveryAssetIdsPerIndex: previewMjRecoveryIds,
    });
    const loadedMjImages = lazyMjImages.map(r => r.content).filter(Boolean) as string[];
    const isMjImagesLoading = lazyMjImages.some(r => r.isLoading);
    
    const previewMjVideos = (node.previewMjVideos as string[]) || [];
    const lazyMjVideos = useLazyContents(previewMjVideos, {
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
    });
    const loadedMjVideos = lazyMjVideos.map(r => r.content).filter(Boolean) as string[];
    const isMjVideosLoading = lazyMjVideos.some(r => r.isLoading);

    // 【图片输入节点连预览】连接顺序收集各 input-image 的 content，>=2 张时在预览中多图网格显示，方便用户手动拼接
    // 【智能扩图】扩图预览节点需要显示扩图结果（node.content），不能被 input-image 连线内容覆盖
    // 【RH 应用图像分层】从连接的 rh-app/rh-comfy 节点获取生成结果，用于预览窗口显示
    const nodeSettings = (node.settings || {}) as Record<string, unknown>;
    const localCacheModeEnabled = isCanvasLocalCacheMode();
    const isLikelyVideoUrl = React.useCallback((url: string): boolean => {
        const value = String(url || '').trim();
        if (!value) return false;
        if (value.startsWith('data:video') || value.includes('force_video_display=true')) return true;
        const clean = value.split('?')[0].toLowerCase();
        return /\.(mp4|webm|mov|m3u8)$/.test(clean);
    }, []);
    /** 工具结果预览（扩图/擦除/去背景等）：禁止透传上游原图，避免生成中/平移时挂载上游图 */
    const isToolResultPending = Boolean(
        (node as unknown as { _expandPending?: boolean })._expandPending &&
            typeof (node as unknown as { _expandTaskStartTime?: unknown })._expandTaskStartTime ===
                'number',
    );
    const isExpandPreview =
        isToolResultPending ||
        typeof nodeSettings.expandModelId === 'string' ||
        typeof nodeSettings.expandModelName === 'string' ||
        typeof nodeSettings.eraserModelId === 'string' ||
        typeof nodeSettings.eraserModelName === 'string' ||
        typeof nodeSettings.rembgModelName === 'string' ||
        nodeSettings.blockUpstreamPassthrough === true;
    const previewUpstreamNodes = React.useMemo(
        () => queryPreviewUpstreamNodes(nodes, connections, node.id),
        [connections, node.id, nodes],
    );
    const connectedInputImageNodes = React.useMemo(() => {
        return previewUpstreamNodes
            .filter((n): n is CanvasNode => {
                if (!n || n.type !== 'input-image') return false;
                const c = n.content;
                return typeof c === 'string' && c.length > 0;
            });
    }, [previewUpstreamNodes]);
    const connectedInputImageContents = React.useMemo(
        () => connectedInputImageNodes.map((n) => n.content as string),
        [connectedInputImageNodes],
    );
    /** 连线上游 input-image：OSS 模式 content 为 thumbnails/，预览须用 images/ 原图 */
    const connectedInputImageLazyRefs = React.useMemo(
        () =>
            connectedInputImageNodes.map((n) => {
                if (!localCacheModeEnabled) {
                    const ossOriginal = pickInputImageOssOriginalUrl(n);
                    if (ossOriginal) return ossOriginal;
                }
                return typeof n.content === 'string' ? n.content : '';
            }),
        [connectedInputImageNodes, localCacheModeEnabled],
    );
    const connectedInputImageAssetIds = React.useMemo(
        () =>
            connectedInputImageNodes.map((n) => {
                const st = (n.settings || {}) as Record<string, unknown>;
                return (
                    (typeof st._localCacheAssetId === 'string' && st._localCacheAssetId.trim()) ||
                    (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
                    (typeof st._assetId === 'string' && st._assetId.trim()) ||
                    undefined
                );
            }),
        [connectedInputImageNodes],
    );
    const connectedInputImageOssRemoteUrls = React.useMemo(
        () =>
            connectedInputImageNodes.map((n) => {
                const st = (n.settings || {}) as Record<string, unknown>;
                return String(st._ossRemoteUrl || '').trim();
            }),
        [connectedInputImageNodes],
    );
    const connectedGenImageNodes = React.useMemo(() => {
        const genNodes = previewUpstreamNodes
            .filter((n): n is CanvasNode => n != null && n.type === 'gen-image');
        const targetGenBySettings = nodes.find(
            (n) =>
                n.type === 'gen-image' &&
                ((n.settings as Record<string, unknown>)?.selectedPreviewId === node.id ||
                    (n.settings as Record<string, unknown>)?._autoCreatedPreviewId === node.id)
        );
        if (targetGenBySettings && !genNodes.some((g) => g.id === targetGenBySettings.id)) {
            genNodes.push(targetGenBySettings);
        }
        return genNodes;
    }, [previewUpstreamNodes, node.id, nodes]);
    const connectedGenImageImages = React.useMemo(() => {
        const urls: string[] = [];
        for (const n of connectedGenImageNodes) {
            urls.push(...collectGenNodePreviewDisplayUrls(n));
        }
        return urls;
    }, [connectedGenImageNodes]);
    const connectedGenImageSegments = React.useMemo(() => {
        const segments: Array<{ node: CanvasNode; offset: number; count: number }> = [];
        let offset = 0;
        for (const n of connectedGenImageNodes) {
            const urls = collectGenNodePreviewDisplayUrls(n);
            const count = urls.length > 0 ? urls.length : 0;
            if (count > 0) {
                segments.push({ node: n, offset, count });
                offset += count;
            }
        }
        return segments;
    }, [connectedGenImageNodes]);
    const connectedGenImageBlobRecoveryIds = React.useMemo(
        () =>
            connectedGenImageImages.map((_, idx) => {
                const seg = connectedGenImageSegments.find(
                    (s) => idx >= s.offset && idx < s.offset + s.count,
                );
                if (!seg) return undefined;
                const localIdx = idx - seg.offset;
                const genNode = seg.node;
                const st = (genNode.settings || {}) as Record<string, unknown>;
                const ids: string[] = [];
                const pushId = (id: unknown) => {
                    const v = String(id || '').trim();
                    if (v && !ids.includes(v)) ids.push(v);
                };
                pushId((genNode as { _contentAssetId?: string })._contentAssetId);
                pushId(st._contentAssetId);
                pushId(st._assetId);
                const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
                pushId(genImages[localIdx]?.assetId);
                const mjPreview = st._mjPreviewAssetIds as string[] | undefined;
                const mjAssetIds = st._mjAssetIds as string[] | undefined;
                pushId(mjPreview?.[localIdx]);
                pushId(mjAssetIds?.[localIdx]);
                return ids.length > 0 ? ids : undefined;
            }),
        [connectedGenImageImages, connectedGenImageSegments],
    );
    const connectedRhAppImages = React.useMemo(() => {
        const rhNodes = previewUpstreamNodes
            .filter((n): n is CanvasNode => n != null && (n.type === 'rh-app' || n.type === 'rh-comfy'));
        const urls: string[] = [];
        for (const n of rhNodes) {
            const mjImages = n.previewMjImages as string[] | undefined;
            if (mjImages?.length) {
                urls.push(...mjImages);
            } else if (typeof n.content === 'string' && n.content.length > 0) {
                urls.push(n.content);
            } else {
                const gen = (n.settings?.generatedImages as Array<{ fullUrl?: string; thumbUrl?: string }> | undefined);
                if (gen?.length) urls.push(...gen.map(g => g.thumbUrl || g.fullUrl).filter(Boolean) as string[]);
            }
        }
        return urls;
    }, [previewUpstreamNodes]);
    const connectedUpscaleMedia = React.useMemo(() => {
        const sourceNodes = previewUpstreamNodes
            .filter((n): n is CanvasNode => n != null && (n.type === 'topaz-upscale' || n.type === 'jimeng-super-resolution' || n.type === 'image-wash' || n.type === 'image-upscale' || n.type === 'fal-rembg' || n.type === 'virtual-try-on'));
        const images: string[] = [];
        const videos: string[] = [];
        for (const sourceNode of sourceNodes) {
            const refs = collectReferenceUrlsFromSourceNode(sourceNode);
            const sourceIsVideo = String(sourceNode.previewType || sourceNode.settings?.previewType || '').toLowerCase() === 'video';
            for (const ref of refs) {
                if (!ref) continue;
                if (sourceIsVideo || isLikelyVideoUrl(ref)) videos.push(ref);
                else images.push(ref);
            }
        }
        return { images, videos };
    }, [previewUpstreamNodes, isLikelyVideoUrl]);

    const lazyInputImages = useLazyContents(
        isExpandPreview ? [] : connectedInputImageLazyRefs,
        {
            usePreview: false,
            useOriginal: true,
            nodeType: 'preview',
            shouldLoadContent: !isExpandPreview,
            preferConstantDisplay: true,
        },
    );
    const loadedInputImages = lazyInputImages.map(r => r.content).filter(Boolean) as string[];
    const isInputImagesLoading = lazyInputImages.some(r => r.isLoading);
    const connectedInputImageOnlyPassthrough =
        !isExpandPreview &&
        connectedInputImageNodes.length > 0 &&
        connectedGenImageImages.length === 0 &&
        previewMjImages.length === 0 &&
        !(nodeSettings._isStoryboardMosaic && nodeSettings._stitchedFullUrl) &&
        loadedMjImages.length === 0 &&
        loadedMjVideos.length === 0 &&
        node.previewType !== 'video';
    /** gen-image 连线透传：sync 可能写入 preview.content，但多图/单图应走上游聚合，不走本节点缓存 */
    const connectedGenImageOnlyPassthrough =
        !isExpandPreview &&
        connectedGenImageNodes.length > 0 &&
        connectedInputImageNodes.length === 0 &&
        previewMjImages.length === 0 &&
        !(nodeSettings._isStoryboardMosaic && nodeSettings._stitchedFullUrl) &&
        loadedMjImages.length === 0 &&
        loadedMjVideos.length === 0 &&
        node.previewType !== 'video';
    const previewHasOwnGenerationContent =
        !connectedInputImageOnlyPassthrough &&
        !connectedGenImageOnlyPassthrough &&
        (Boolean(loadedContent) ||
        loadedMjImages.length > 0 ||
        loadedMjVideos.length > 0 ||
        Boolean(loadedSelectedImage) ||
        Boolean(loadedSelectedVideo) ||
        Boolean(node.content) ||
        previewMjImages.length > 0 ||
        (node.previewMjVideos as string[] | undefined)?.some((u) => typeof u === 'string' && u.trim()) ||
        node.previewType === 'video');
    const useInputImageGrid =
        !isExpandPreview && !previewHasOwnGenerationContent && connectedInputImageContents.length >= 2;
    const useInputImageSingle =
        !isExpandPreview && !previewHasOwnGenerationContent && connectedInputImageContents.length === 1;
    const lazyGenImageImages = useLazyContents(
        isExpandPreview ? [] : connectedGenImageImages,
        {
            usePreview: true,
            nodeType: 'preview',
            shouldLoadContent: !isExpandPreview,
            preferConstantDisplay: true,
            allowDirectOssUrl: true,
            blobRecoveryAssetIdsPerIndex: isExpandPreview
                ? undefined
                : connectedGenImageBlobRecoveryIds,
        },
    );
    const loadedGenImageImages = lazyGenImageImages.map(r => r.content).filter(Boolean) as string[];
    const useGenImageGrid =
        !isExpandPreview && !previewHasOwnGenerationContent && connectedGenImageImages.length >= 2;
    const useGenImageSingle =
        !isExpandPreview && !previewHasOwnGenerationContent && connectedGenImageImages.length === 1;

    const lazyRhAppImages = useLazyContents(connectedRhAppImages, {
        usePreview: true,
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
    });
    const loadedRhAppImages = lazyRhAppImages.map(r => r.content).filter(Boolean) as string[];
    const useRhAppImages = connectedRhAppImages.length > 0;
    const lazyUpscaleImages = useLazyContents(connectedUpscaleMedia.images, {
        usePreview: true,
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
    });
    const loadedUpscaleImages = lazyUpscaleImages.map(r => r.content).filter(Boolean) as string[];
    const useUpscaleImages = connectedUpscaleMedia.images.length > 0;
    const lazyUpscaleVideos = useLazyContents(connectedUpscaleMedia.videos, {
        nodeType: 'preview',
        shouldLoadContent: true,
        preferConstantDisplay: true,
    });
    const loadedUpscaleVideos = lazyUpscaleVideos.map(r => r.content).filter(Boolean) as string[];
    const useUpscaleVideos = connectedUpscaleMedia.videos.length > 0;

    // 【宫格/竖版拼接后】已拼接状态优先：显示拼接缩略图（单图），发送画布用原图；否则会仍按 input-image 多图显示“选择状态”
    const isStoryboardMosaic = !!(nodeSettings._isStoryboardMosaic && nodeSettings._stitchedFullUrl);

    // 获取预览内容：优先 已拼接(宫格/竖版) -> input-image 多图/单图 -> gen-image 多图/单图 -> upscale/super-res -> previewMjImages -> rh-app 图像分层 -> node.content
    const hasContent = loadedContent || loadedMjImages.length > 0 || loadedMjVideos.length > 0
        || (isStoryboardMosaic && !!loadedContent)
        || (isPreviewVideoNode && typeof node.content === 'string' && node.content.trim().length > 0)
        || (useInputImageGrid && (loadedInputImages.length > 0 || connectedInputImageContents.length >= 2))
        || (useInputImageSingle && (loadedInputImages.length > 0 || connectedInputImageContents.length === 1))
        || (useGenImageGrid && (loadedGenImageImages.length > 0 || connectedGenImageImages.length >= 2))
        || (useGenImageSingle && (loadedGenImageImages.length > 0 || connectedGenImageImages.length === 1))
        || (useUpscaleImages && (loadedUpscaleImages.length > 0 || connectedUpscaleMedia.images.length > 0))
        || (useUpscaleVideos && (loadedUpscaleVideos.length > 0 || connectedUpscaleMedia.videos.length > 0))
        || (useRhAppImages && (loadedRhAppImages.length > 0 || connectedRhAppImages.length > 0));
    const ownPreviewVideoContent =
        isPreviewVideoNode && loadedContent
            ? [loadedContent]
            : isPreviewVideoNode && typeof node.content === 'string' && node.content.trim()
              ? [node.content.trim()]
              : [];
    const allPreviewImages = isStoryboardMosaic && loadedContent
        ? [loadedContent]
        : (useInputImageGrid && connectedInputImageContents.length >= 2)
            ? (loadedInputImages.length >= 2 ? loadedInputImages : connectedInputImageContents)
            : (useInputImageSingle && loadedInputImages.length > 0)
                ? loadedInputImages
                : (useGenImageGrid && connectedGenImageImages.length >= 2)
                    ? (loadedGenImageImages.length >= 2 ? loadedGenImageImages : connectedGenImageImages)
                    : (useGenImageSingle && loadedGenImageImages.length > 0)
                        ? loadedGenImageImages
                        : (useUpscaleImages && loadedUpscaleImages.length > 0)
                            ? loadedUpscaleImages
                            : (previewMjImages.length > 1
                                ? (loadedMjImages.length > 1 ? loadedMjImages : previewMjImages)
                                : (loadedMjImages.length > 0 ? loadedMjImages
                                : (useRhAppImages && loadedRhAppImages.length > 0 ? loadedRhAppImages
                                    : (!isPreviewVideoNode && loadedContent ? [loadedContent] : []))));
    const allPreviewVideos = loadedMjVideos.length > 0
        ? loadedMjVideos
        : ownPreviewVideoContent.length > 0
          ? ownPreviewVideoContent
          : (loadedUpscaleVideos.length > 0 ? loadedUpscaleVideos : []);
    const isCompactDisplayMode = isCompactMode || isCompactUiMode;
    // 紧凑显示：MJ 四宫格整图不再 CSS 切成 4 格，按单张展示；手动裁切走节点工具栏「宫格切分」现有逻辑
    const useCompactSplitTiles = false;
    const compactSplitTiles = useCompactSplitTiles
        ? [
            { src: allPreviewImages[0], objectPosition: '0% 0%' },
            { src: allPreviewImages[0], objectPosition: '100% 0%' },
            { src: allPreviewImages[0], objectPosition: '0% 100%' },
            { src: allPreviewImages[0], objectPosition: '100% 100%' },
        ]
        : [];
    const visualPreviewImages = useCompactSplitTiles ? compactSplitTiles.map(t => t.src) : allPreviewImages;
    const shouldRenderMultiImage = allPreviewImages.length > 1 || useCompactSplitTiles;
    // 使用加载后的选中图片/视频，或者第一个
    const primaryPreviewUrl = loadedSelectedVideo || loadedSelectedImage || allPreviewVideos[0] || allPreviewImages[0] || null;
    const isMultiImage = allPreviewImages.length > 1;
    const isMultiVideo = allPreviewVideos.length > 1; // MJ Video 4宫格

    const [referencedPreviewIndex, setReferencedPreviewIndex] = React.useState(0);
    React.useEffect(() => {
        setReferencedPreviewIndex(
            resolveReferencedPreviewIndexFromNode(node, previewMjImages, allPreviewImages),
        );
    }, [node.id, node.selectedPreviewImage, node.settings, previewMjImages, allPreviewImages]);

    const resolveDownloadUrl = React.useCallback(
        async (displayUrl: string, mediaType: 'image' | 'video' | 'audio', imageIndex?: number) => {
            const stitchedFull = getPreviewStitchedFullUrl(node);
            if (stitchedFull && mediaType === 'image') {
                const { resolvePreviewDownloadUrlAsync } = await import('../../utils/globalOssMaterial');
                return resolvePreviewDownloadUrlAsync(stitchedFull, {
                    previewNode: node,
                    upstreamNodes: previewUpstreamNodes,
                    mediaType,
                });
            }
            const { resolveNodeDownloadUrl, resolvePreviewDownloadUrlAsync } = await import(
                '../../utils/globalOssMaterial'
            );
            const ossUrl = resolveNodeDownloadUrl(node, displayUrl, {
                upstreamNodes: previewUpstreamNodes,
                mediaType,
                imageIndex,
            });
            if (ossUrl.startsWith('blob:') || ossUrl.startsWith('content_ref:')) {
                return resolvePreviewDownloadUrlAsync(ossUrl, {
                    previewNode: node,
                    upstreamNodes: previewUpstreamNodes,
                    mediaType,
                    imageIndex,
                });
            }
            return ossUrl;
        },
        [node, previewUpstreamNodes]
    );

    // 上游连接的本预览节点 + 是否“重复链接”（同一上游被多个预览复用）
    // 【RH 应用】包含 rh-app、rh-comfy，使图像分层等任务运行时预览显示生成中状态
    const { upstreamGenNodes, isUpstreamReused } = React.useMemo(() => {
        const incoming = connections.filter(c => c.to === node.id && (!(c as { inputType?: string }).inputType || (c as { inputType?: string }).inputType === 'default'));
        const fromIds = incoming.map(c => c.from);
        const genNodes = nodes.filter(n => fromIds.includes(n.id) && (
            n.type === 'gen-image' || n.type === 'gen-video' || n.type === 'motion-control' || n.type === 'video-relight' || n.type === 'storyboard-chart-node' ||
            n.type === 'rh-app' || n.type === 'rh-comfy'
        ));
        const previewNodeIds = new Set(nodes.filter(n => n.type === 'preview').map(n => n.id));
        // 若任一上游生成节点连到了 ≥2 个预览节点，则视为“重复链接/复用”
        const reused = genNodes.some(gen =>
            connections.filter(c => c.from === gen.id && previewNodeIds.has(c.to)).length >= 2
        );
        return { upstreamGenNodes: genNodes, isUpstreamReused: reused };
    }, [connections, node.id, nodes]);

    // 只把“目标为本预览”的上游生成节点视为有效上游（避免多个预览同时显示进度/光效）
    const targetedUpstreamGenNodes = React.useMemo(() => {
        const isTargetForThisPreview = (gen: CanvasNode): boolean => {
            const s = (gen.settings || {}) as Record<string, unknown>;
            const selectedId = s.selectedPreviewId as string | undefined;
            const autoId = s._autoCreatedPreviewId as string | undefined;
            if (selectedId) return selectedId === node.id;
            if (autoId) return autoId === node.id;
            // 无显式目标：按“最后一条连到 preview 的线”视为目标
            const outgoingPreviewIds = connections
                .filter(c => c.from === gen.id)
                .map(c => nodes.find(n => n.id === c.to && n.type === 'preview')?.id)
                .filter((id): id is string => typeof id === 'string');
            if (outgoingPreviewIds.length > 0) return outgoingPreviewIds[outgoingPreviewIds.length - 1] === node.id;
            // 没有任何线时：不作为上游（避免误触发）
            return false;
        };
        return upstreamGenNodes.filter(isTargetForThisPreview);
    }, [upstreamGenNodes, connections, nodes, node.id]);

    // 【修复】无连线时也显示进度：本预览可能是 gen 的“目标”（通过 _autoCreatedPreviewId/selectedPreviewId 指定）
    const targetGenNode = React.useMemo(() => {
        return nodes.find(n => (n.type === 'gen-image' || n.type === 'gen-video' || n.type === 'motion-control' || n.type === 'video-relight') && (
            (n.settings as Record<string, unknown>)?.selectedPreviewId === node.id ||
            (n.settings as Record<string, unknown>)?._autoCreatedPreviewId === node.id
        )) as CanvasNode | undefined;
    }, [nodes, node.id]);

    // 上游生成状态：凡「连线进入本预览」的上游 gen 都应参与（不再仅用 targetedUpstreamGenNodes），
    // 否则多预览共连、或 selectedPreviewId 与连线顺序不一致时，会出现计时/全局状态已生成但本窗口无渐变动画。
    const upstreamGenNodesForStatus = React.useMemo(() => {
        const byId = new Map<string, CanvasNode>();
        for (const n of upstreamGenNodes) {
            byId.set(n.id, n);
        }
        if (targetGenNode) {
            byId.set(targetGenNode.id, targetGenNode);
        }
        return [...byId.values()];
    }, [upstreamGenNodes, targetGenNode]);

    // 上游生成状态：连接的上游 或 “目标为本预览”的生成节点 正在生成/失败时均展示
    const upstreamStatus = React.useMemo(() => {
        type UpstreamStatus = { generating: boolean; progress?: number; error?: string };
        const allGenNodes = upstreamGenNodesForStatus;
        let generating: CanvasNode | null = null;
        let errorNode: CanvasNode | null = null;
        for (const n of allGenNodes) {
            const gen = !!(n as CanvasNode).isGenerating || !!(n.settings as Record<string, unknown>)?.isGenerating;
            const err = (n as CanvasNode).errorMsg || (n.settings as Record<string, unknown>)?.error as string | undefined;
            if (gen) generating = n;
            if (err && !errorNode) errorNode = n;
        }
        if (generating) {
            const prog = (generating.settings as Record<string, unknown>)?.progress as number | undefined;
            return { generating: true, progress: typeof prog === 'number' ? prog : undefined };
        }
        if (errorNode) {
            const err = (errorNode as CanvasNode).errorMsg || (errorNode.settings as Record<string, unknown>)?.error as string | undefined;
            return { generating: false, error: err || '生成失败' };
        }
        return { generating: false };
    }, [upstreamGenNodesForStatus]);

    // 上游生成结束后再清除「使用上游生成」，避免有旧图时 hasContent 一直为 true 而提前清态
    React.useEffect(() => {
        if (!isGeneratingFromUpstream) return;
        if (upstreamStatus.generating || showProgressByEvent) return;
        setIsGeneratingFromUpstream(false);
    }, [isGeneratingFromUpstream, upstreamStatus.generating, showProgressByEvent]);
    React.useEffect(() => {
        if (!isGeneratingFromUpstream) return;
        const t = window.setTimeout(() => setIsGeneratingFromUpstream(false), 5 * 60 * 1000);
        return () => clearTimeout(t);
    }, [isGeneratingFromUpstream]);
    // 【优化】当生成失败（如上游负载饱和）时，由 useGeneration 派发 previewGenerateFailed，此处监听并清除「正在生成」
    React.useEffect(() => {
        const handler = (e: Event) => {
            const detail = (e as CustomEvent).detail as { previewNodeId?: string };
            if (detail?.previewNodeId === node.id) {
                setIsGeneratingFromUpstream(false);
                setShowProgressByEvent(false);
            }
        };
        window.addEventListener('previewGenerateFailed', handler);
        return () => window.removeEventListener('previewGenerateFailed', handler);
    }, [node.id]);

    // 事件兜底：生成节点点击生成时派发 previewGenerationStarted，目标预览立即显示进度条
    React.useEffect(() => {
        const onStarted = (e: Event) => {
            const detail = (e as CustomEvent).detail as { targetPreviewId?: string };
            if (detail?.targetPreviewId !== node.id) return;
            if (previewNodeHasStoredDisplayContent(node)) {
                beginPreviewClearForRegenerate();
                updateNode(node.id, {
                    ...buildPreviewNodeRegenerateClearPatch(node),
                    errorMsg: undefined,
                });
            } else {
                beginPreviewClearForRegenerate();
            }
            setShowProgressByEvent(true);
        };
        const onEnded = (e: Event) => {
            const detail = (e as CustomEvent).detail as { targetPreviewId?: string };
            if (detail?.targetPreviewId !== node.id) return;
            setShowProgressByEvent(false);
            suppressPreviewMediaRef.current = false;
        };
        window.addEventListener('previewGenerationStarted', onStarted);
        window.addEventListener('previewGenerationEnded', onEnded);
        return () => {
            window.removeEventListener('previewGenerationStarted', onStarted);
            window.removeEventListener('previewGenerationEnded', onEnded);
        };
    }, [node, node.id, updateNode, beginPreviewClearForRegenerate]);

    // 生成中标记；图片回传后触发进度条淡出（不闪白）；事件兜底也算“生成中”
    const isGeneratingAny = upstreamStatus.generating || isGeneratingFromUpstream || showProgressByEvent;
    const previewMediaDisplaySuppressed =
        suppressPreviewMediaRef.current &&
        (isGeneratingAny || isGeneratingFromUpstream || showProgressByEvent);
    const displayHasContent = previewMediaDisplaySuppressed ? false : Boolean(hasContent);
    React.useEffect(() => {
        if (isGeneratingAny || showProgressByEvent || isGeneratingFromUpstream) return;
        if (previewNodeHasStoredDisplayContent(node)) {
            suppressPreviewMediaRef.current = false;
        }
    }, [isGeneratingAny, showProgressByEvent, isGeneratingFromUpstream, node]);
    React.useEffect(() => {
        if (isGeneratingAny) wasGeneratingRef.current = true;
    }, [isGeneratingAny]);
    React.useEffect(() => {
        if (showProgressByEvent) wasGeneratingRef.current = true;
    }, [showProgressByEvent]);
    React.useEffect(() => {
        if (isGeneratingAny) setErrorDismissed(false);
    }, [isGeneratingAny]);
    React.useEffect(() => {
        if (isGeneratingAny) setProgressFadeOut(false);
    }, [isGeneratingAny]);
    React.useEffect(() => {
        if (isGeneratingAny || !wasGeneratingRef.current) return;
        if (!hasContent) return;
        wasGeneratingRef.current = false;
        setShowProgressByEvent(false);
        setProgressFadeOut(true);
    }, [hasContent, isGeneratingAny]);
    const handleProgressFadeEnd = React.useCallback((e: React.TransitionEvent) => {
        if (e.propertyName !== 'opacity') return;
        setProgressFadeOut(false);
        setSmoothProgressDOM(0);
    }, [setSmoothProgressDOM]);

    // 匀速递进 0→100，约 75s 走满，不跟后端百分比绑定；生成结束后保持当前值直到淡出
    React.useEffect(() => {
        if (!isGeneratingAny) {
            if (!progressFadeOut) setSmoothProgressDOM(0);
            return;
        }
        const start = Date.now();
        const durationMs = 75 * 1000;
        let rafId = 0;
        const shouldPause = () => getCanvasPanning() || shouldPauseCanvasDecorativeRaf();
        const tick = () => {
            if (shouldPause()) return;
            const elapsed = Date.now() - start;
            const p = Math.min((elapsed / durationMs) * 100, 100);
            setSmoothProgressDOM(p);
            if (p < 100) rafId = requestAnimationFrame(tick);
        };
        const schedule = () => {
            cancelAnimationFrame(rafId);
            if (!shouldPause()) rafId = requestAnimationFrame(tick);
        };
        const unsubPan = subscribeCanvasPanning((panning) => {
            if (!panning && !isCanvasJsSuspended()) schedule();
            else cancelAnimationFrame(rafId);
        });
        const unsubSus = subscribeCanvasJsSuspend((lvl) => {
            if (lvl === 'none' && !getCanvasPanning()) schedule();
            else cancelAnimationFrame(rafId);
        });
        schedule();
        return () => {
            unsubPan();
            unsubSus();
            cancelAnimationFrame(rafId);
        };
    }, [isGeneratingAny, progressFadeOut, setSmoothProgressDOM]);
    // 【移植旧版本】优先检查previewType，然后检查URL特征
    // 【修复】有 previewMjImages、已拼接(宫格/竖版)、input-image 连入、或 rh-app 图像分层时一定是图片，不按 URL 误判为视频
    const hasExplicitImageContent = previewMjImages.length > 0 || isStoryboardMosaic || (useInputImageGrid && loadedInputImages.length >= 2) || (useInputImageSingle && loadedInputImages.length > 0) || (useGenImageGrid && (loadedGenImageImages.length >= 2 || connectedGenImageImages.length >= 2)) || (useGenImageSingle && (loadedGenImageImages.length > 0 || connectedGenImageImages.length === 1)) || (useRhAppImages && loadedRhAppImages.length > 0);
    const isVideo = !hasExplicitImageContent && (
                node.previewType === 'video' || 
                isMultiVideo ||  // MJ Video 多视频也是视频
                (primaryPreviewUrl && (
                    primaryPreviewUrl.startsWith('data:video') ||
                    /\.(mp4|webm|mov)(\?|$)/i.test(primaryPreviewUrl.split('?')[0]) ||
                    primaryPreviewUrl.includes('force_video_display=true')
                ))
            );
    const isAudio = node.previewType === 'audio' ||
                    (primaryPreviewUrl && (
                        primaryPreviewUrl.startsWith('data:audio') ||
                        /\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/i.test(primaryPreviewUrl.split('?')[0])
                    ));
    // 仅当存在有效视频 URL 时才显示视频播放器（导入「工作流+图片」后无视频资源时不显示黑框）
    // 【修复】生成视频/从历史发送到预览：previewType 为 video 且有任何 URL 时也视为有视频，避免误显示「无视频」
    // 【修复】不要用 includes('video')/includes('/video') 判断，否则 /v1/videos/proxy?url=... 的图片代理 URL 会被误判为视频
    const hasActualVideoUrl = primaryPreviewUrl && !hasExplicitImageContent && (
        node.previewType === 'video' ||
        primaryPreviewUrl.startsWith('data:video') ||
        primaryPreviewUrl.startsWith('blob:') ||
        /\.(mp4|webm|mov)(\?|$)/i.test(primaryPreviewUrl.split('?')[0]) ||
        primaryPreviewUrl.includes('force_video_display=true') ||
        ((primaryPreviewUrl.startsWith('http://') || primaryPreviewUrl.startsWith('https://')) && (
            primaryPreviewUrl.includes('vlabvod.com') ||
            primaryPreviewUrl.includes('dreamnia.jimeng.com') ||
            primaryPreviewUrl.includes('.mp4')
        ))
    );
    const isLoading = isContentLoading || isMjImagesLoading || isMjVideosLoading;

    // 生成耗时（来自 history 的 generationTime），用于在预览节点标题旁展示
    const generationTime = (node.settings?.generationTime as string | undefined) || undefined;

    // 智能扩图生成中：对齐绘画节点星空占位；完成后淡出
    const isExpandPending = !!(node as unknown as Record<string, unknown>)._expandPending && typeof (node as unknown as Record<string, unknown>)._expandTaskStartTime === 'number';
    const [expandProgressFadeOut, setExpandProgressFadeOut] = React.useState(false);
    const prevExpandPendingRef = React.useRef(false);
    React.useEffect(() => {
        if (!isExpandPending) {
            if (prevExpandPendingRef.current) {
                setExpandProgressFadeOut(true);
            }
            prevExpandPendingRef.current = false;
            return;
        }
        prevExpandPendingRef.current = true;
        setExpandProgressFadeOut(false);
    }, [isExpandPending]);
    const handleExpandProgressFadeEnd = React.useCallback((e: React.TransitionEvent) => {
        if (e.propertyName !== 'opacity') return;
        setExpandProgressFadeOut(false);
    }, []);
    React.useEffect(() => {
        const active = isExpandPending || isGeneratingAny;
        setNodeGeneratingVisual(node.id, active);
        return () => setNodeGeneratingVisual(node.id, false);
    }, [isExpandPending, isGeneratingAny, node.id]);

    // Vidu/S3 视频：attachment 直链会被浏览器触发下载而非内联播放，用 fetch→blob→objectURL 内联播放
    const videoBlobUrlRef = React.useRef<string | null>(null);
    React.useEffect(() => {
        const raw = primaryPreviewUrl;
        if (!raw || !isVideo || !isViduStyleVideoUrl(raw)) {
            if (videoBlobUrlRef.current) {
                URL.revokeObjectURL(videoBlobUrlRef.current);
                videoBlobUrlRef.current = null;
            }
            setVideoBlobUrl(null);
            setVideoBlobLoading(false);
            setVideoBlobError(false);
            return;
        }

        let cancelled = false;
        setVideoBlobLoading(true);
        setVideoBlobError(false);

        const resolveBlobUrl = async (): Promise<string | null> => {
            // 优先走浏览器 fetch（attachment 也能拿到完整 Blob）；跨域失败时在 Tauri 下回退 Rust 二进制下载
            try {
                const resp = await fetch(raw, { mode: 'cors' });
                if (resp.ok) {
                    const blob = await resp.blob();
                    if (blob && blob.size > 0) return URL.createObjectURL(blob);
                }
            } catch {
                /* fall through */
            }
            if (typeof window !== 'undefined' && ('__TAURI__' in window || '__TAURI_INTERNALS__' in window)) {
                try {
                    const { fetchRemoteImageAsBlob } = await import('../../utils/tauriBinaryIpc');
                    const blob = await fetchRemoteImageAsBlob(raw);
                    if (blob && blob.size > 0) return URL.createObjectURL(blob);
                } catch {
                    /* fall through */
                }
            }
            return null;
        };

        void (async () => {
            const objectUrl = await resolveBlobUrl();
            if (cancelled) {
                if (objectUrl) URL.revokeObjectURL(objectUrl);
                return;
            }
            // 回退：直接使用原始 URL（部分源虽带 attachment 仍可被 <video> 内联播放）
            setVideoBlobUrl(objectUrl ?? raw);
            videoBlobUrlRef.current = objectUrl;
            setVideoBlobLoading(false);
            if (!objectUrl) setVideoBlobError(true);
        })();

        return () => {
            cancelled = true;
            // 换源/卸载时释放上一份 objectURL，并清掉旧播放地址，避免新源加载期间残留旧视频
            if (videoBlobUrlRef.current) {
                URL.revokeObjectURL(videoBlobUrlRef.current);
                videoBlobUrlRef.current = null;
            }
            setVideoBlobUrl(null);
            setVideoBlobLoading(false);
            setVideoBlobError(false);
        };
    }, [primaryPreviewUrl, isVideo]);

    // 从上游生成节点获取提示词（用于发送到 Eagle 时保存到 annotation）
    const upstreamPrompt = React.useMemo(() => {
        const conn = connections.find(c => c.to === node.id);
        if (!conn) return undefined;
        const upstreamNode = nodes.find(n => n.id === conn.from);
        if (!upstreamNode) return undefined;
        const p = (upstreamNode.prompt || (upstreamNode.settings as any)?.prompt || '').trim();
        return p || undefined;
    }, [connections, nodes, node.id]);

    // 右键菜单 - 支持多选 / 单选引用
    const handleContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        
        // 如果有多选，传递多选的图片
        if (selectedIndices.length > 0) {
            const sorted = [...selectedIndices].sort((a, b) => a - b);
            const selectedUrls = sorted.map(idx => allPreviewImages[idx]).filter(Boolean);
            setPreviewContextMenu({ 
                visible: true, 
                x: e.clientX, 
                y: e.clientY, 
                item: { 
                    url: selectedUrls[0], 
                    type: isVideo ? 'video' : isAudio ? 'audio' : 'image', 
                    sourceNode: node,
                    selectedUrls,
                    selectedIndices: sorted,
                    prompt: upstreamPrompt
                } 
            });
        } else if (primaryPreviewUrl) {
            // 无多选时：如果是多图预览，优先使用「引用」选中的那一张，而不是默认第一张
            let urlForMenu = primaryPreviewUrl;
            let selectedUrls: string[] | undefined;
            let selectedIndices: number[] | undefined;

            if (isMultiImage && allPreviewImages.length > 0) {
                const selectedImage = (node.selectedPreviewImage as string) || allPreviewImages[0];
                const idx = Math.max(0, allPreviewImages.indexOf(selectedImage));
                urlForMenu = allPreviewImages[idx] || allPreviewImages[0];
                selectedUrls = [urlForMenu];
                selectedIndices = [idx];
            }

            const currentTime = isVideo ? (videoRef.current?.currentTime ?? 0) : undefined;
            setPreviewContextMenu({ 
                visible: true, 
                x: e.clientX, 
                y: e.clientY, 
                item: { 
                    url: urlForMenu, 
                    type: isVideo ? 'video' : isAudio ? 'audio' : 'image', 
                    sourceNode: node,
                    prompt: upstreamPrompt,
                    ...(isVideo ? { videoCurrentTime: currentTime } : {}),
                    ...(selectedUrls ? { selectedUrls, selectedIndices } : {})
                } 
            });
        }
    };

    // 多图连入预览：按源 input-image 节点解析原图 URL（灯箱用，非 preview 缩略图）
    const resolveConnectedInputOriginalImages = React.useCallback(async (): Promise<string[]> => {
        const { readMaterialAssetAsBlobUrl } = await import('../../config/materialLibrary');
        const { materialAssetExistsOnDisk } = await import('../../utils/materialLibraryDisplayPreview');
        const { readLocalOriginalAssetAsUrl } = await import('../../utils/historyLocalAssetResolve');
        const { getFullBlobUrlForDisplayUrl } = await import('../../utils/helpers');

        const results: string[] = [];
        for (let i = 0; i < connectedInputImageNodes.length; i++) {
            const srcNode = connectedInputImageNodes[i];
            const displayUrl = loadedInputImages[i] || connectedInputImageLazyRefs[i] || connectedInputImageContents[i] || '';
            const st = (srcNode.settings || {}) as Record<string, unknown>;
            let url = '';

            if (!localCacheModeEnabled) {
                const ossOriginal = pickInputImageOssOriginalUrl(srcNode);
                if (ossOriginal) {
                    results.push(ossOriginal);
                    continue;
                }
            }

            const matPath = String(st._materialLibraryPath || '').trim();
            if (matPath) {
                try {
                    if (await materialAssetExistsOnDisk(matPath)) {
                        url = await readMaterialAssetAsBlobUrl({
                            id: matPath,
                            path: matPath,
                            name: matPath.replace(/^.*[/\\]/, '') || 'image.png',
                            kind: 'image',
                        });
                    }
                } catch {
                    /* ignore */
                }
            }

            const assetId =
                (typeof st._localCacheAssetId === 'string' && st._localCacheAssetId.trim()) ||
                (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
                (typeof st._assetId === 'string' && st._assetId.trim()) ||
                '';

            if (!url && assetId) {
                try {
                    const hint =
                        typeof st._localOriginalUrlHint === 'string'
                            ? st._localOriginalUrlHint.trim()
                            : undefined;
                    const fromDisk = await readLocalOriginalAssetAsUrl(assetId, hint);
                    if (fromDisk) url = fromDisk;
                } catch {
                    /* ignore */
                }
            }

            if (!url && displayUrl.startsWith('blob:') && assetId) {
                try {
                    const mapped = await getFullBlobUrlForDisplayUrl(displayUrl, assetId, null);
                    if (mapped) url = mapped;
                } catch {
                    /* ignore */
                }
            }

            if (!url && typeof srcNode.content === 'string' && srcNode.content.startsWith('blob:')) {
                try {
                    const mapped = await getFullBlobUrlForDisplayUrl(
                        srcNode.content,
                        assetId || null,
                        null,
                    );
                    if (mapped) url = mapped;
                } catch {
                    /* ignore */
                }
            }

            if (!url && typeof srcNode.content === 'string' && contentStore.isContentRef(srcNode.content)) {
                try {
                    const original = await contentStore.get(contentStore.extractId(srcNode.content));
                    if (original) url = original;
                } catch {
                    /* ignore */
                }
            }

            const blobOrig = String(st._blobUrl || '').trim();
            if (!url && blobOrig) url = blobOrig;

            if (!url && typeof srcNode.content === 'string') url = srcNode.content;

            if (!url) url = displayUrl;

            results.push(url);
        }
        return results;
    }, [
        connectedInputImageNodes,
        loadedInputImages,
        connectedInputImageLazyRefs,
        connectedInputImageContents,
        localCacheModeEnabled,
    ]);

    /** 预览多图灯箱：按索引解析原图（节点内仍显示缩略图）；onlyIndex 仅解析单槽，本地双击更快 */
    const resolvePreviewMultiImageOriginalUrls = React.useCallback(async (onlyIndex?: number): Promise<string[]> => {
        const slotCount = Math.max(previewMjImages.length, allPreviewImages.length);
        if (slotCount === 0) return [];

        const { getFullBlobUrlForDisplayUrl } = await import('../../utils/helpers');
        const {
            normalizeOssPublicHttpUrl,
            isOssPublicHttpUrl,
            ossImagesPathFromUrl,
            resolveGlobalOssThumbnailToOriginalUrl,
            resolvePreviewDownloadUrlAsync,
            PREVIEW_MJ_OSS_REMOTE_URLS_KEY,
        } = await import('../../utils/globalOssMaterial');

        const st = (node.settings || {}) as Record<string, unknown>;
        const mjRemotes = (st[PREVIEW_MJ_OSS_REMOTE_URLS_KEY] as string[] | undefined) || [];
        const mjAssetIds = ((node as { _previewMjAssetIds?: string[] })._previewMjAssetIds) || [];

        const findGenSegment = (index: number) =>
            connectedGenImageSegments.find(
                (seg) => index >= seg.offset && index < seg.offset + seg.count,
            );

        const indices =
            typeof onlyIndex === 'number' && onlyIndex >= 0 && onlyIndex < slotCount
                ? [onlyIndex]
                : Array.from({ length: slotCount }, (_, i) => i);

        const results: string[] = [];
        for (const i of indices) {
            /** 节点写入的 blob（含 displayUrlToAssetId 映射）优先于懒加载后的展示 URL */
            const storedUrl = String(previewMjImages[i] || '').trim();
            const lazyUrl = String(allPreviewImages[i] || '').trim();
            const displayUrl = storedUrl || lazyUrl;
            const remoteRaw = String(mjRemotes[i] || '').trim();

            if (!localCacheModeEnabled && remoteRaw && isOssPublicHttpUrl(remoteRaw)) {
                const norm = normalizeOssPublicHttpUrl(remoteRaw) || remoteRaw;
                results.push(ossImagesPathFromUrl(norm) || norm);
                continue;
            }

            // 只升级「这一格自己的」展示 URL。节点标量 _ossRemoteUrl / 上游主图
            // 对每一格都一样，拼图会合成六张相同的图。
            if (!localCacheModeEnabled && displayUrl && isOssPublicHttpUrl(displayUrl)) {
                const mapped = resolveGlobalOssThumbnailToOriginalUrl(displayUrl);
                if (mapped) {
                    results.push(mapped);
                    continue;
                }
            }

            const seg = findGenSegment(i);
            if (seg) {
                const localIdx = i - seg.offset;
                const genNode = seg.node;
                const genSettings = (genNode.settings || {}) as Record<string, unknown>;
                const activeVersionIdx =
                    typeof genSettings.activeGenerationVersionIndex === 'number'
                        ? Math.max(0, genSettings.activeGenerationVersionIndex)
                        : localIdx;
                const resolvedLocalIdx = seg.count === 1 ? activeVersionIdx : localIdx;
                const fromGen = await resolveGenNodeSlotOriginalUrlAsync(
                    genNode,
                    resolvedLocalIdx,
                    displayUrl,
                );
                if (fromGen) {
                    results.push(fromGen);
                    continue;
                }
            }

            const previewAssetIdRaw = collectPreviewLightboxAssetIdAtIndex(
                i,
                storedUrl || displayUrl,
                mjAssetIds,
                contentAssetId,
            );
            const segForAsset = findGenSegment(i);
            const previewAssetId = resolvePreviewContentAssetId(
                previewAssetIdRaw,
                segForAsset?.node,
                segForAsset ? i - segForAsset.offset : i,
            );
            const fromPreviewStore = await readPreviewWindowAssetOriginalUrl(
                previewAssetId,
                storedUrl || displayUrl,
            );
            if (fromPreviewStore) {
                results.push(fromPreviewStore);
                continue;
            }

            if (displayUrl.startsWith('blob:')) {
                const full = await getFullBlobUrlForDisplayUrl(
                    displayUrl,
                    previewAssetId || getAssetIdForDisplayBlobUrl(storedUrl || displayUrl),
                    null,
                );
                if (full) {
                    results.push(full);
                    continue;
                }
                const asyncResolved =
                    (await resolvePreviewDownloadUrlAsync(displayUrl, {
                        previewNode: node,
                        upstreamNodes: previewUpstreamNodes,
                        mediaType: 'image',
                    })) || '';
                if (asyncResolved && asyncResolved !== displayUrl) {
                    results.push(asyncResolved);
                    continue;
                }
            }

            results.push(displayUrl);
        }
        if (typeof onlyIndex === 'number' && onlyIndex >= 0) {
            return results.length > 0 ? results : [''];
        }
        return results;
    }, [
        allPreviewImages,
        previewMjImages,
        node,
        previewUpstreamNodes,
        connectedGenImageSegments,
        localCacheModeEnabled,
    ]);

    // 双击打开灯箱（多图时加载原图再打开；单图优先本地缓存原图，避免显示 1024px 预览导致糊）
    const handleDoubleClick = React.useCallback(async (e: React.MouseEvent, specificUrl?: string, specificIndex?: number) => {
        e.preventDefault();
        e.stopPropagation();
        if (!setLightboxItem || !setLightboxOpen) return;

        let targetUrl = specificUrl || primaryPreviewUrl;
        let mjImagesForLightbox: string[] | undefined = isMultiImage ? allPreviewImages : undefined;
        const isClickingVideo = isMultiVideo && allPreviewVideos.includes(targetUrl || '');
        const previewMediaType = (isClickingVideo || isVideo ? 'video' : isAudio ? 'audio' : 'image') as 'image' | 'video' | 'audio';

        const mosaicSettings = (node.settings || {}) as Record<string, unknown>;
        if (previewMediaType === 'image' && isStoryboardMosaic) {
            const stitchedFull = String(mosaicSettings._stitchedFullUrl || '').trim();
            if (stitchedFull) {
                const stitchedAssetId =
                    getPreviewStitchedContentAssetId(node) ||
                    (contentStore.isContentRef(stitchedFull)
                        ? contentStore.extractId(stitchedFull)
                        : undefined);
                let fullUrl = stitchedFull;

                if (isCanvasLocalCacheMode() && stitchedAssetId) {
                    try {
                        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                        const syncHit = localCacheManager.getCachedAssetUrlSync(stitchedAssetId);
                        if (syncHit) {
                            fullUrl = syncHit;
                        } else {
                            const fromManifest = await readLocalCacheManifestAssetAsUrl(stitchedAssetId);
                            if (fromManifest) fullUrl = fromManifest;
                        }
                    } catch {
                        /* 继续回退 */
                    }
                }

                if (fullUrl === stitchedFull) {
                    try {
                        if (contentStore.isContentRef(stitchedFull)) {
                            await contentStore.init();
                            const loaded = await contentStore.get(contentStore.extractId(stitchedFull));
                            if (loaded) fullUrl = loaded;
                        }
                        if (fullUrl === stitchedFull || fullUrl.startsWith('blob:')) {
                            const fromStore = await readPreviewWindowAssetOriginalUrl(stitchedAssetId, fullUrl);
                            if (fromStore) fullUrl = fromStore;
                        }
                    } catch (err) {
                        console.warn('[PreviewNodeInline] mosaic lightbox original resolve failed:', err);
                    }
                }

                setLightboxItem({
                    id: `preview-mosaic-${node.id}`,
                    type: 'image',
                    url: fullUrl,
                    originalUrl: fullUrl,
                    prompt: node.prompt || '',
                    preferDisplayUrls:
                        isCanvasLocalCacheMode() &&
                        (fullUrl.startsWith('blob:') || fullUrl.startsWith('data:')),
                    _assetId: mosaicSettings._ossUrlOnlyMode
                        ? undefined
                        : stitchedAssetId,
                    ...(mosaicSettings._ossUrlOnlyMode
                        ? {
                              _globalOssUrlOnly: true,
                              _ossRemoteUrl: String(mosaicSettings._ossRemoteUrl || fullUrl).trim(),
                          }
                        : {}),
                });
                setLightboxOpen(true);
                return;
            }
        }

        const imageIndex = specificIndex ?? 0;
        // 当有明确的 imageIndex 且没有 specificUrl 时，用对应索引的图片 URL，而非永远用第 0 张
        if (!specificUrl && imageIndex > 0 && allPreviewImages[imageIndex]) {
            targetUrl = allPreviewImages[imageIndex];
        }
        let resolvedConnectedInputOriginals = false;
        let resolvedConnectedInputOssOriginals = false;
        let resolvedFromOriginalList = false;
        const localCacheMode = isCanvasLocalCacheMode();

        // 全局 OSS 展示模式才允许以远程 images/ 原图覆盖本地槽位。
        if (
            !localCacheMode &&
            previewMediaType === 'image' &&
            (useInputImageGrid || useInputImageSingle) &&
            connectedInputImageOssRemoteUrls.some(Boolean)
        ) {
            const {
                ossImagesPathFromUrl,
                normalizeOssPublicHttpUrl,
                isOssPublicHttpUrl,
            } = await import('../../utils/globalOssMaterial');
            const ossList = connectedInputImageOssRemoteUrls.map((remote) => {
                const r = String(remote || '').trim();
                if (!r || !isOssPublicHttpUrl(r)) return '';
                return ossImagesPathFromUrl(normalizeOssPublicHttpUrl(r) || r);
            });
            if (ossList.some(Boolean)) {
                targetUrl = ossList[imageIndex] || ossList.find(Boolean) || targetUrl;
                if (useInputImageGrid && ossList.filter(Boolean).length >= 2) {
                    mjImagesForLightbox = ossList
                        .map((url, i) => url || allPreviewImages[i] || '')
                        .filter(Boolean);
                    resolvedConnectedInputOriginals = true;
                    resolvedConnectedInputOssOriginals = true;
                } else if (useInputImageSingle) {
                    resolvedConnectedInputOriginals = true;
                    resolvedConnectedInputOssOriginals = true;
                }
            }
        }

        // 多图 input-image：按连入顺序解析本地原图
        if (
            !resolvedConnectedInputOriginals &&
            previewMediaType === 'image' &&
            useInputImageGrid &&
            connectedInputImageNodes.length >= 2
        ) {
            try {
                const fullList = (await resolveConnectedInputOriginalImages()).filter(Boolean);
                if (fullList.length >= 2) {
                    targetUrl = fullList[imageIndex] ?? fullList[0];
                    mjImagesForLightbox = fullList;
                    resolvedConnectedInputOriginals = true;
                }
            } catch (err) {
                console.warn('[PreviewNodeInline] resolveConnectedInputOriginalImages failed:', err);
            }
        }
        
        // 【关键】图片灯箱必须用原图 URL，节点内显示通常是 720/1024 预览，双击应尽量用原图
        if (previewMediaType === 'image' && !resolvedConnectedInputOriginals) {
            if (isMultiImage && !localCacheMode) {
                try {
                    const fullList = (await resolvePreviewMultiImageOriginalUrls()).filter(Boolean);
                    if (fullList.length > 0) {
                        const idx = Math.max(0, specificIndex ?? imageIndex);
                        targetUrl = fullList[Math.min(idx, fullList.length - 1)] ?? fullList[0];
                        mjImagesForLightbox = fullList.length >= 2 ? fullList : undefined;
                        resolvedFromOriginalList = fullList.some(
                            (url, i) =>
                                Boolean(url) &&
                                url !== String(previewMjImages[i] || allPreviewImages[i] || '').trim(),
                        );
                    }
                } catch (err) {
                    console.warn('[PreviewNodeInline] resolvePreviewMultiImageOriginalUrls failed:', err);
                }
            } else if (targetUrl) {
                try {
                    const idx = Math.max(0, specificIndex ?? imageIndex);
                    const slotList = isMultiImage
                        ? await resolvePreviewMultiImageOriginalUrls(idx)
                        : await resolvePreviewMultiImageOriginalUrls(0);
                    const resolved =
                        slotList[0] ||
                        (isMultiImage ? slotList[idx] : slotList[0]);
                    if (resolved && resolved !== targetUrl) {
                        targetUrl = resolved;
                    }
                } catch {
                    const { resolvePreviewDownloadUrlAsync } = await import('../../utils/globalOssMaterial');
                    const { getFullBlobUrlForDisplayUrl } = await import('../../utils/helpers');
                    const aid =
                        ((node as { _contentAssetId?: string })._contentAssetId as string | undefined) ||
                        getAssetIdForDisplayBlobUrl(targetUrl) ||
                        null;
                    if (targetUrl.startsWith('blob:')) {
                        const full =
                            (aid ? await getFullBlobUrlForDisplayUrl(targetUrl, aid, null) : null) ||
                            (await resolvePreviewDownloadUrlAsync(targetUrl, {
                                previewNode: node,
                                upstreamNodes: previewUpstreamNodes,
                                mediaType: 'image',
                            }));
                        if (full && full !== targetUrl) targetUrl = full;
                    }
                }
            }
        }
        
        // 多图但上面未解析出原图时，仍用 contentStore 解析 content_ref（降级）
        if (isMultiImage && previewMjImages.length > 0 && !mjImagesForLightbox) {
            try {
                const fullUrls = await Promise.all(
                    previewMjImages.map((ref) =>
                        contentStore.isContentRef(ref)
                            ? contentStore.get(contentStore.extractId(ref))
                            : Promise.resolve(ref)
                    )
                );
                const fullList = fullUrls.filter(Boolean) as string[];
                if (fullList.length > 0) {
                    targetUrl = fullList[specificIndex ?? 0] ?? fullList[0];
                    mjImagesForLightbox = fullList;
                }
            } catch (err) {
                console.warn('[PreviewNodeInline] Failed to load images for lightbox:', err);
            }
        }
        
        if (!targetUrl) return;

        if (contentStore.isContentRef(targetUrl)) {
            try {
                await contentStore.init();
                const fromRef = await contentStore.get(contentStore.extractId(targetUrl));
                if (fromRef) targetUrl = fromRef;
            } catch {
                /* 降级走 assetStore */
            }
        }
        if (
            previewMediaType === 'image' &&
            contentAssetId &&
            (targetUrl.startsWith('blob:') || contentStore.isContentRef(String(node.content || '')))
        ) {
            const fromStore = await readPreviewWindowAssetOriginalUrl(contentAssetId, targetUrl);
            if (fromStore) targetUrl = fromStore;
        }

        const nodeSettings = (node.settings || {}) as Record<string, unknown>;
        // 导入的节点可能保留历史 OSS 字段；全局 OSS 关闭时这些字段不能参与本地预览。
        const ossUrlOnly = !localCacheMode && Boolean(nodeSettings._ossUrlOnlyMode);
        let lightboxUrl = targetUrl;
        let lightboxMjImages = mjImagesForLightbox;
        let ossRemoteForLightbox: string | undefined = resolvedConnectedInputOssOriginals
            ? lightboxUrl
            : undefined;
        const useOssLightbox = ossUrlOnly || resolvedConnectedInputOssOriginals;

        if (previewMediaType === 'image' && !localCacheMode && !resolvedConnectedInputOssOriginals) {
            const {
                pickPreviewOssRemoteUrl,
                normalizeOssPublicHttpUrl,
                OSS_REMOTE_URL_SETTING_KEY,
                PREVIEW_MJ_OSS_REMOTE_URLS_KEY,
                isOssPublicHttpUrl,
                ossImagesPathFromUrl,
            } = await import('../../utils/globalOssMaterial');
            const mjRemotes = nodeSettings[PREVIEW_MJ_OSS_REMOTE_URLS_KEY] as string[] | undefined;
            if (isMultiImage && mjRemotes && mjRemotes.length > 0) {
                const ossByIndex = allPreviewImages.map((thumb, idx) => {
                    const remote = String(mjRemotes[idx] || '').trim();
                    if (remote && isOssPublicHttpUrl(remote)) {
                        const norm = normalizeOssPublicHttpUrl(remote) || remote;
                        return ossImagesPathFromUrl(norm) || norm;
                    }
                    return pickPreviewOssRemoteUrl(node, idx, thumb) || '';
                });
                if (ossByIndex.some(Boolean)) {
                    lightboxMjImages = (lightboxMjImages || allPreviewImages).map((thumb, idx) => {
                        const fromResolved = lightboxMjImages?.[idx];
                        if (fromResolved && fromResolved !== thumb && !fromResolved.startsWith('blob:')) {
                            return fromResolved;
                        }
                        return ossByIndex[idx] || fromResolved || thumb;
                    });
                    lightboxUrl =
                        lightboxMjImages[imageIndex] ||
                        ossByIndex[imageIndex] ||
                        pickPreviewOssRemoteUrl(node, imageIndex, targetUrl) ||
                        targetUrl;
                    ossRemoteForLightbox = lightboxUrl;
                }
            } else if (ossUrlOnly) {
                if (isMultiImage && mjRemotes && mjRemotes.length > 0) {
                    lightboxMjImages = allPreviewImages.map((thumb, idx) => {
                        const remote = String(mjRemotes[idx] || '').trim();
                        if (remote) return normalizeOssPublicHttpUrl(remote) || remote;
                        return pickPreviewOssRemoteUrl(node, idx, thumb) || thumb;
                    });
                    lightboxUrl =
                        lightboxMjImages[imageIndex] ||
                        pickPreviewOssRemoteUrl(node, imageIndex, targetUrl) ||
                        targetUrl;
                } else {
                    const remote =
                        pickPreviewOssRemoteUrl(node, imageIndex, targetUrl) ||
                        String(nodeSettings[OSS_REMOTE_URL_SETTING_KEY] || '').trim();
                    if (remote) {
                        lightboxUrl = normalizeOssPublicHttpUrl(remote) || remote;
                        ossRemoteForLightbox = lightboxUrl;
                    }
                }
                ossRemoteForLightbox =
                    ossRemoteForLightbox ||
                    pickPreviewOssRemoteUrl(node, imageIndex, targetUrl) ||
                    undefined;
            }
        }
        
        const previewMjAssetIdsForNode =
            ((node as { _previewMjAssetIds?: string[] })._previewMjAssetIds) || [];
        const thumbSourcesForAsset =
            allPreviewImages.length > 0 ? allPreviewImages : previewMjImages;
        const lightboxAssetIds = thumbSourcesForAsset.map((thumb, idx) => {
            const seg = connectedGenImageSegments.find(
                (s) => idx >= s.offset && idx < s.offset + s.count,
            );
            if (seg) {
                const localIdx = idx - seg.offset;
                const st = (seg.node.settings || {}) as Record<string, unknown>;
                const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
                const mjIds = (st._mjAssetIds as string[] | undefined) || [];
                const mjPreview = (st._mjPreviewAssetIds as string[] | undefined) || [];
                const genDisplay =
                    pickGenNodeMultiThumbList(seg.node)[localIdx] ||
                    String(thumb || '').trim();
                const genAssetCandidates = [
                    mjIds[localIdx],
                    genImages[localIdx]?.assetId,
                    localIdx === 0 ? st._contentAssetId : undefined,
                    localIdx === 0 ? (seg.node as { _contentAssetId?: string })._contentAssetId : undefined,
                    localIdx === 0 ? st._assetId : undefined,
                    mjPreview[localIdx],
                    genDisplay.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(genDisplay) : undefined,
                ];
                for (const candidate of genAssetCandidates) {
                    const resolved = resolvePreviewContentAssetId(
                        typeof candidate === 'string' ? candidate : undefined,
                        seg.node,
                        localIdx,
                    );
                    if (resolved) return resolved;
                }
            }
            const raw = collectPreviewLightboxAssetIdAtIndex(
                idx,
                previewMjImages[idx] || thumb,
                previewMjAssetIdsForNode,
                contentAssetId,
            );
            return resolvePreviewContentAssetId(raw, seg?.node, seg ? idx - seg.offset : idx);
        });
        const lightboxAssetIdAtIndex = lightboxAssetIds[imageIndex];
        const storedThumbAtIndex =
            previewMjImages[imageIndex] || allPreviewImages[imageIndex] || '';

        if (previewMediaType === 'image' && storedThumbAtIndex) {
            const resolveLightboxSlotUrl = async (url: string, idx: number): Promise<string> => {
                const stored = previewMjImages[idx] || allPreviewImages[idx] || '';
                const assetIdForSlot = lightboxAssetIds[idx];

                if (localCacheMode && assetIdForSlot) {
                    try {
                        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                        const syncHit = localCacheManager.getCachedAssetUrlSync(assetIdForSlot);
                        if (syncHit) return syncHit;
                        const fromManifest = await readLocalCacheManifestAssetAsUrl(assetIdForSlot);
                        if (fromManifest) return fromManifest;
                    } catch {
                        /* 继续回退 */
                    }
                }

                const forced = await readPreviewWindowAssetOriginalUrl(
                    assetIdForSlot,
                    stored || url,
                );
                if (forced) return forced;

                const seg = connectedGenImageSegments.find(
                    (s) => idx >= s.offset && idx < s.offset + s.count,
                );
                if (seg) {
                    const localIdx = idx - seg.offset;
                    const fromGen = await resolveGenNodeSlotOriginalUrlAsync(
                        seg.node,
                        localIdx,
                        stored || url,
                    );
                    if (fromGen && (!localCacheMode || !/^https?:\/\//i.test(fromGen))) return fromGen;
                }

                // 本地缓存模式下 assetId 未能恢复时宁可保持空位，也不能回退到导入文件残留的 OSS URL。
                if (localCacheMode) {
                    for (const candidate of [url, stored]) {
                        if (!candidate) continue;
                        if (candidate.startsWith('data:')) return candidate;
                        if (candidate.startsWith('blob:')) {
                            try {
                                const res = await fetch(candidate);
                                if (res.ok && (await res.blob()).size > 0) return candidate;
                            } catch {
                                /* dead blob */
                            }
                        }
                    }
                    return '';
                }

                if (url && url !== stored) {
                    if (url.startsWith('data:')) return url;
                    if (url.startsWith('blob:')) {
                        try {
                            const res = await fetch(url);
                            if (res.ok && (await res.blob()).size > 0) return url;
                        } catch {
                            /* dead blob */
                        }
                    }
                    if (/^https?:\/\//i.test(url)) {
                        const {
                            isOssPublicHttpUrl,
                            resolveGlobalOssThumbnailToOriginalUrl,
                            normalizeOssPublicHttpUrl,
                        } = await import('../../utils/globalOssMaterial');
                        if (isOssPublicHttpUrl(url)) {
                            return (
                                resolveGlobalOssThumbnailToOriginalUrl(url) ||
                                normalizeOssPublicHttpUrl(url) ||
                                url
                            );
                        }
                        return url;
                    }
                }

                if (stored.startsWith('blob:')) {
                    try {
                        const res = await fetch(stored);
                        if (res.ok && (await res.blob()).size > 0) return stored;
                    } catch {
                        /* dead blob */
                    }
                }

                const {
                    isOssPublicHttpUrl,
                    resolveGlobalOssThumbnailToOriginalUrl,
                    normalizeOssPublicHttpUrl,
                } = await import('../../utils/globalOssMaterial');
                for (const candidate of [stored, url]) {
                    if (candidate && isOssPublicHttpUrl(candidate)) {
                        const original =
                            resolveGlobalOssThumbnailToOriginalUrl(candidate) ||
                            normalizeOssPublicHttpUrl(candidate) ||
                            candidate;
                        if (original) return original;
                    }
                }

                return url || stored;
            };

            lightboxUrl = await resolveLightboxSlotUrl(lightboxUrl, imageIndex);
            if (!localCacheMode && lightboxMjImages && lightboxMjImages.length > 0) {
                lightboxMjImages = await Promise.all(
                    lightboxMjImages.map((u, idx) => resolveLightboxSlotUrl(u, idx)),
                );
            }
        }

        // 本地缓存：已解析出原图时只传原图 URL，不传 mjImages 缩略图，避免灯箱先显缩略图再闪成原图
        if (localCacheMode && previewMediaType === 'image' && lightboxUrl) {
            const thumbAtSlot =
                previewMjImages[imageIndex] || allPreviewImages[imageIndex] || storedThumbAtIndex || '';
            if (lightboxAssetIdAtIndex) {
                try {
                    const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                    const syncHit = localCacheManager.getCachedAssetUrlSync(lightboxAssetIdAtIndex);
                    if (syncHit) lightboxUrl = syncHit;
                } catch {
                    /* ignore */
                }
            }
            const resolvedToOriginal =
                lightboxUrl !== thumbAtSlot &&
                (lightboxUrl.startsWith('data:') ||
                    isLocalCacheOriginalBlobUrl(lightboxUrl, lightboxAssetIdAtIndex) ||
                    (lightboxUrl.startsWith('blob:') && lightboxUrl !== thumbAtSlot));
            if (resolvedToOriginal) {
                lightboxMjImages = undefined;
                resolvedFromOriginalList = true;
            }
        }

        let originalUrlForLightbox: string | undefined;
        if (!localCacheMode && lightboxAssetIdAtIndex) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                await assetStore.init();
                const record = await assetStore.getAssetRecord(lightboxAssetIdAtIndex);
                const remote = String(record?.remoteUrl || '').trim();
                if (remote.startsWith('http://') || remote.startsWith('https://')) {
                    originalUrlForLightbox = remote;
                }
            } catch {
                /* ignore */
            }
        }

        if (
            !localCacheMode &&
            previewMediaType === 'image' &&
            originalUrlForLightbox &&
            /^https?:\/\//i.test(originalUrlForLightbox) &&
            lightboxUrl.startsWith('blob:')
        ) {
            lightboxUrl = originalUrlForLightbox;
        }
        if (!localCacheMode && previewMediaType === 'image' && lightboxMjImages && lightboxMjImages.length > 0) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                await assetStore.init();
                lightboxMjImages = await Promise.all(
                    lightboxMjImages.map(async (u, idx) => {
                        const aid = lightboxAssetIds[idx];
                        if (!aid) return u;
                        const record = await assetStore.getAssetRecord(aid);
                        const remote = String(record?.remoteUrl || '').trim();
                        if (remote.startsWith('http://') || remote.startsWith('https://')) {
                            return remote;
                        }
                        return u;
                    }),
                );
            } catch {
                /* ignore */
            }
        }

        const lightboxUrlIsResolvedOriginal =
            Boolean(lightboxUrl) &&
            (resolvedFromOriginalList ||
                (lightboxUrl !== storedThumbAtIndex && lightboxUrl !== allPreviewImages[imageIndex]));

        const preferDisplayUrls =
            previewMediaType === 'image' &&
            Boolean(lightboxUrl) &&
            (localCacheMode
                ? resolvedFromOriginalList ||
                  lightboxUrlIsResolvedOriginal ||
                  lightboxUrl.startsWith('blob:') ||
                  lightboxUrl.startsWith('data:')
                : resolvedFromOriginalList ||
                  lightboxUrlIsResolvedOriginal ||
                  lightboxUrl.startsWith('blob:') ||
                  lightboxUrl.startsWith('data:') ||
                  /^https?:\/\//i.test(lightboxUrl) ||
                  Boolean(originalUrlForLightbox));

        const lightboxData = {
            id: node.id,
            url: lightboxUrl,
            type: previewMediaType as 'video' | 'image' | 'audio',
            prompt: node.prompt || '',
            title: undefined,
            width: undefined,
            height: undefined,
            modelName: (node.settings?.model as string) || 'Unknown',
            mjImages: lightboxMjImages,
            mjVideos: isMultiVideo ? allPreviewVideos : undefined,
            selectedMjImageIndex: imageIndex,
            initialViewMode: 'single' as const,
            ...(originalUrlForLightbox || (localCacheMode && resolvedFromOriginalList && lightboxUrl)
                ? { originalUrl: originalUrlForLightbox || lightboxUrl }
                : {}),
            ...(localCacheMode && lightboxAssetIdAtIndex ? { _assetId: lightboxAssetIdAtIndex } : {}),
            ...(preferDisplayUrls ? { preferDisplayUrls: true } : {}),
            ...(!preferDisplayUrls && !lightboxUrlIsResolvedOriginal && lightboxAssetIdAtIndex
                ? { _assetId: lightboxAssetIdAtIndex }
                : {}),
            _mjAssetIds:
                resolvedFromOriginalList || resolvedConnectedInputOssOriginals
                    ? undefined
                    : useInputImageGrid && connectedInputImageAssetIds.some(Boolean)
                      ? connectedInputImageAssetIds
                      : lightboxAssetIds.some(Boolean)
                        ? lightboxAssetIds
                        : undefined,
            ...(useOssLightbox
                ? {
                      _globalOssUrlOnly: true,
                      _ossRemoteUrl: ossRemoteForLightbox || lightboxUrl,
                  }
                : {}),
        };
        
        setLightboxItem(lightboxData);
        setLightboxOpen(true);
        
        if ((e.ctrlKey || e.metaKey) && setIsCanvasFullscreen) {
            setIsCanvasFullscreen(true);
        }
    }, [
        primaryPreviewUrl,
        contentAssetId,
        isVideo,
        isAudio,
        isMultiImage,
        isMultiVideo,
        allPreviewImages,
        allPreviewVideos,
        previewMjImages,
        node,
        setLightboxItem,
        setLightboxOpen,
        setIsCanvasFullscreen,
        useInputImageGrid,
        connectedInputImageNodes.length,
        connectedInputImageOssRemoteUrls,
        connectedInputImageAssetIds,
        resolveConnectedInputOriginalImages,
        resolvePreviewMultiImageOriginalUrls,
        previewUpstreamNodes,
        connectedGenImageSegments,
        isStoryboardMosaic,
    ]);

    // 宫格拼接：仅多图时可用；打开前解析 OSS / 本地缓存原图，避免用缩略图拼接
    const buildGridStitchAssetIds = React.useCallback((): (string | undefined)[] => {
        const slotCount = Math.max(previewMjImages.length, allPreviewImages.length);
        const mjAssetIds = ((node as { _previewMjAssetIds?: string[] })._previewMjAssetIds) || [];
        return Array.from({ length: slotCount }, (_, i) => {
            const seg = connectedGenImageSegments.find(
                (s) => i >= s.offset && i < s.offset + s.count,
            );
            if (seg) {
                const localIdx = i - seg.offset;
                const st = (seg.node.settings || {}) as Record<string, unknown>;
                const genImages = (st.generatedImages as GenMediaImageEntry[] | undefined) || [];
                const mjIds = st._mjAssetIds as string[] | undefined;
                const mjPreview = st._mjPreviewAssetIds as string[] | undefined;
                const genDisplay =
                    pickGenNodeMultiThumbList(seg.node)[localIdx] ||
                    String(allPreviewImages[i] || '').trim();
                return (
                    resolvePreviewContentAssetId(
                        mjIds?.[localIdx] ||
                            genImages[localIdx]?.assetId ||
                            mjPreview?.[localIdx] ||
                            (genDisplay.startsWith('blob:')
                                ? getAssetIdForDisplayBlobUrl(genDisplay) || undefined
                                : undefined),
                        seg.node,
                        localIdx,
                    ) ||
                    mjAssetIds[i] ||
                    undefined
                );
            }
            return collectPreviewLightboxAssetIdAtIndex(
                i,
                previewMjImages[i] || allPreviewImages[i] || '',
                mjAssetIds,
                contentAssetId,
            );
        });
    }, [
        allPreviewImages,
        previewMjImages,
        connectedGenImageSegments,
        contentAssetId,
        node,
    ]);

    const handleOpenGridStitch = async () => {
        if (!isMultiImage || allPreviewImages.length === 0) return;
        const action = actionScope.begin('stitch');
        if (!action.valid()) return;
        // 拼图弹窗直接展示原图；本地缓存只读本地资产，OSS 模式才解析远程原图。
        let originals: string[] = [];
        try {
            originals =
                useInputImageGrid && connectedInputImageNodes.length >= 2
                    ? await resolveConnectedInputOriginalImages()
                    : await resolvePreviewMultiImageOriginalUrls();
        } catch {
            originals = [];
        }
        if (!action.valid()) return;
        setGridStitchAction(action);
        setGridStitchImages(puzzleMergeSourceUrls(allPreviewImages, originals));
        setGridStitchAssetIds(buildGridStitchAssetIds());
        setShowGridStitchModal(true);
    };

    const resolveGridStitchSlotOriginal = React.useCallback(
        async (index: number, displayUrl: string): Promise<string | null> => {
            // 打开弹窗时已解析为原图的槽位直接复用，避免拖拽换位后按新索引误取其他图片。
            if (displayUrl && displayUrl !== allPreviewImages[index]) {
                return displayUrl;
            }
            const seg = connectedGenImageSegments.find(
                (s) => index >= s.offset && index < s.offset + s.count,
            );
            if (seg) {
                const localIdx = index - seg.offset;
                const genSettings = (seg.node.settings || {}) as Record<string, unknown>;
                const activeVersionIdx =
                    typeof genSettings.activeGenerationVersionIndex === 'number'
                        ? Math.max(0, genSettings.activeGenerationVersionIndex)
                        : localIdx;
                const resolvedLocalIdx = seg.count === 1 ? activeVersionIdx : localIdx;
                const thumb =
                    String(allPreviewImages[index] || displayUrl || '').trim() ||
                    collectGenNodePreviewDisplayUrls(seg.node)[resolvedLocalIdx] ||
                    displayUrl;
                return resolveGenNodeSlotOriginalUrlAsync(seg.node, resolvedLocalIdx, thumb);
            }
            try {
                const fullList = await resolvePreviewMultiImageOriginalUrls();
                return fullList[index] || null;
            } catch {
                return null;
            }
        },
        [allPreviewImages, connectedGenImageSegments, resolvePreviewMultiImageOriginalUrls],
    );

    const patchGridStitchProgress = React.useCallback(
        (progress: number | undefined) => {
            if (progress == null || !Number.isFinite(progress)) {
                gridStitchAction?.patch({ settings: { _gridStitchProgress: undefined } });
                return;
            }
            gridStitchAction?.patch({
                settings: {
                    _gridStitchProgress: Math.max(0, Math.min(100, Math.round(progress))),
                },
            });
        },
        [gridStitchAction],
    );

    const handleGridStitchStart = React.useCallback(() => {
        if (!gridStitchAction?.valid()) return;
        gridStitchFinalizingRef.current = false;
        gridStitchProgressRef.current = 0;
        setPuzzleMerging(true);
        patchGridStitchProgress(2);
    }, [patchGridStitchProgress, gridStitchAction]);

    const handleGridStitchProgress = React.useCallback(
        (progress: number) => {
            if (!gridStitchAction?.valid() || gridStitchFinalizingRef.current) return;
            const rounded = Math.max(0, Math.min(100, Math.round(progress)));
            if (rounded < 100 && rounded - gridStitchProgressRef.current < 2) return;
            gridStitchProgressRef.current = rounded;
            patchGridStitchProgress(rounded);
        },
        [patchGridStitchProgress, gridStitchAction],
    );

    const clearGridStitchProgress = React.useCallback(() => {
        setPuzzleMerging(false);
        if (!gridStitchAction?.valid()) return;
        gridStitchFinalizingRef.current = false;
        gridStitchProgressRef.current = 0;
        patchGridStitchProgress(undefined);
    }, [patchGridStitchProgress, gridStitchAction]);

    const commitPuzzleOutput = async (
        action: PreviewAction,
        result: { fullDataUrl: string; previewDataUrl: string; width?: number; height?: number },
    ) => {
        if (!result?.fullDataUrl) {
            if (action.valid()) action.patch({ settings: { _gridStitchProgress: undefined } });
            return;
        }
        gridStitchFinalizingRef.current = true;
        try {
            const { resolveUrlForInputImageCanvas } = await import('../../utils/inputImageCanvasDrop');
            const resolved = await resolveUrlForInputImageCanvas(result.fullDataUrl, {
                nodeName: '拼图 合并图',
            });
            let displayUrl = '';
            try {
                const blob = await (await fetch(result.fullDataUrl)).blob();
                if (blob.size > 0) displayUrl = URL.createObjectURL(blob);
            } catch {
                displayUrl = '';
            }
            const content = displayUrl || resolved?.content || result.fullDataUrl;
            if (!content) {
                if (action.valid()) action.patch({ settings: { _gridStitchProgress: undefined } });
                return;
            }
            const latest = actionPorts.current.nodes.find((item) => item.id === node.id) || node;
            const assetId = String(
                (resolved?.settings || {})._contentAssetId || (resolved?.settings || {})._assetId || '',
            ).trim();
            const output = buildPreviewPuzzleOutputNode({
                preview: latest,
                generateId,
                content,
                settings: {
                    ...(resolved?.settings || {}),
                    mediaType: 'image',
                    _canvasDisplayPreviewUrl: content,
                    _blobUrl: displayUrl || undefined,
                    _mosaicRefFull: result.fullDataUrl,
                },
                outputWidth: result.width,
                outputHeight: result.height,
                assetId: assetId || undefined,
            });
            if (!output) {
                if (action.valid()) action.patch({ settings: { _gridStitchProgress: undefined } });
                return;
            }
            if (action.valid()) {
                action.append(output);
                action.patch({ settings: { _gridStitchProgress: undefined } });
            } else {
                setNodes((prev) => (prev.some((item) => item.id === output.id) ? prev : [...prev, output]));
            }
        } catch (err) {
            console.warn('[PreviewNodeInline] puzzle merge failed:', err);
            if (action.valid()) action.patch({ settings: { _gridStitchProgress: undefined } });
        }
    };

    const handleGridStitched = async (result: {
        fullDataUrl: string;
        previewDataUrl: string;
        width?: number;
        height?: number;
    }) => {
        const action = gridStitchAction;
        if (!action?.valid()) return;
        try {
            await commitPuzzleOutput(action, result);
        } finally {
            setPuzzleMerging(false);
            action.finish();
        }
    };

    const handlePuzzleMergeToNewNode = async () => {
        if (!isMultiImage || allPreviewImages.length < 2 || puzzleMerging) return;
        const action = actionScope.begin('stitch');
        if (!action.valid()) return;
        setGridStitchAction(action);
        setPuzzleMerging(true);
        gridStitchFinalizingRef.current = false;
        gridStitchProgressRef.current = 0;
        action.patch({ settings: { _gridStitchProgress: 2 } });
        try {
            let originals: string[] = [];
            try {
                originals =
                    useInputImageGrid && connectedInputImageNodes.length >= 2
                        ? await resolveConnectedInputOriginalImages()
                        : await resolvePreviewMultiImageOriginalUrls();
            } catch {
                originals = [];
            }
            if (!action.valid()) return;
            const urls = puzzleMergeSourceUrls(allPreviewImages, originals);
            const puzzle = puzzleDraft || readPreviewPuzzleSettings((node.settings || {}) as Record<string, unknown>);
            const result = await stitchPuzzleUrls(
                urls,
                { ...puzzle, pieces: syncPuzzlePieces(puzzle.pieces, urls) },
                (progress) => {
                    if (!action.valid() || gridStitchFinalizingRef.current) return;
                    const rounded = Math.max(0, Math.min(100, Math.round(progress)));
                    gridStitchProgressRef.current = rounded;
                    action.patch({ settings: { _gridStitchProgress: rounded } });
                },
            );
            if (!action.valid()) return;
            await commitPuzzleOutput(action, result);
        } catch (err) {
            console.warn('[PreviewNodeInline] puzzle merge failed:', err);
            if (action.valid()) action.patch({ settings: { _gridStitchProgress: undefined } });
        } finally {
            setPuzzleMerging(false);
            action.finish();
        }
    };

    // 发送到画布（与 AI 绘画节点一致：多图时发送当前引用的那张，而非始终第一张）
    const handleSendToCanvas = async () => {
        const action = actionScope.begin();
        if (!action.valid()) return;
        try {
        const upstreamGen = connections
            .filter((c) => c.to === node.id)
            .map((c) => nodes.find((n) => n.id === c.from))
            .find((n) => n?.type === 'gen-image' || n?.type === 'gen-video');

        await sendPreviewToCanvas({ node, isMultiImage, referencedPreviewIndex, previewMjImages,
            allPreviewImages, primaryPreviewUrl, upstreamGen, generateId }, action);
        } finally { action.finish(); }
    };

    // 【新增】发送到分镜节点 - 自动拆分图片为多个镜头（类似图二的2x2布局，4张图）
    const handleSendToStoryboard = async () => {
        if (!primaryPreviewUrl || !splitImageToShots) {
            // 如果没有splitImageToShots函数，降级为创建新的input-image节点
            handleSendToCanvas();
            return;
        }

        const action = actionScope.begin();
        if (!action.valid()) return;
        // 查找分镜节点（优先查找已连接的，如果没有则创建新的）
        const connectedStoryboardNodes = connections
            .filter(c => c.from === node.id)
            .map(c => nodes.find(n => n.id === c.to && n.type === 'storyboard-node'))
            .filter(Boolean) as CanvasNode[];

        const targetStoryboardNode = connectedStoryboardNodes[0];
        const runSplit = async (targetId: string) => {
            try {
                await sendPreviewImagesToStoryboard({ targetId, primaryUrl: primaryPreviewUrl,
                    images: allPreviewImages, isMultiImage }, {
                    current: action.valid, confirm: message => window.confirm(tUi(message)), split: splitImageToShots,
                });
            } catch (error) {
                if (action.valid()) console.warn(`[PreviewNode] 发送到分镜节点失败: ${error instanceof Error ? error.message : '未知错误'}`);
            } finally { action.finish(); }
        };
        // 如果没有连接的分镜节点，创建一个新的
        if (!targetStoryboardNode) {
            const worldX = node.x + node.width + 100;
            const worldY = node.y;
            const newStoryboardNode: CanvasNode = {
                id: generateId(),
                type: 'storyboard-node',
                x: worldX,
                y: worldY,
                width: 400,
                height: 600,
                content: '',
                prompt: '',
                settings: {
                    shots: []
                },
            };
            // 节点确认提交后才连接，失效的追加不能留下悬空连线。
            action.append(newStoryboardNode, () => {
                if (setConnections) {
                    const newConnection = {
                        id: generateId(),
                        from: node.id,
                        to: newStoryboardNode.id
                    };
                    setConnections(prev => {
                        if (!action.valid() || !actionPorts.current.nodes.some(item => item.id === newStoryboardNode.id)) return prev;
                        // 检查是否已存在相同连接
                        const exists = prev.some(c => c.from === newConnection.from && c.to === newConnection.to);
                        if (exists) return prev;
                        return [...prev, newConnection];
                    });
                }
                // 回执确认节点存在后才启动拆图，不以固定延时猜测 React 提交。
                void runSplit(newStoryboardNode.id);
            });
            return;
        }

        await runSplit(targetStoryboardNode.id);
    };

    // 发送到对话：本地缓存优先 assetId 引用；先开对话 + 乐观缩略图
    const handleSendToChat = async () => {
        if (!primaryPreviewUrl) return;
        const action = actionScope.begin();
        if (!action.valid()) return;
        const st = node.settings || {};
        const assetId = String(st._localCacheAssetId || st._contentAssetId || st._assetId || node._contentAssetId || '').trim() || undefined;
        try {
            await sendPreviewToChat({ primaryPreviewUrl, assetId, isAudio: Boolean(isAudio), isVideo: Boolean(isVideo), generateId },
                { valid: action.valid, setChatFiles, setIsChatOpen });
        } finally { action.finish(); }
    };
    // Ctrl+点击下载
    const handleCtrlClick = async (e: React.MouseEvent) => {
        if (!onDownload) return;
        const downloadSource =
            isStoryboardMosaic && getPreviewStitchedFullUrl(node)
                ? getPreviewStitchedFullUrl(node)!
                : primaryPreviewUrl;
        if (!downloadSource) return;
        if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            e.stopPropagation();
            const ext = isVideo ? 'mp4' : isAudio ? 'mp3' : 'png';
            const fileName = `Preview-${Date.now()}.${ext}`;
            const mediaType = isVideo ? 'video' : isAudio ? 'audio' : 'image';
            const downloadUrl = await resolveDownloadUrl(downloadSource, mediaType);
            await onDownload(downloadUrl, fileName, mediaType);
        }
    };

    // 图片/视频尺寸状态 - 用于自适应包裹
    const [imageDimensions, setImageDimensionsState] = React.useState<{ width: number; height: number } | null>(null);
    // 尺寸不变不触发渲染：图片命中缓存时 onload 几乎同步，新对象会和下方尺寸 effect 形成每帧一次的渲染循环
    const setImageDimensions = React.useCallback((next: { width: number; height: number } | null) => {
        setImageDimensionsState((prev) =>
            prev === next || (prev && next && prev.width === next.width && prev.height === next.height)
                ? prev
                : next,
        );
    }, []);
    const visualPreviewImagesKey = visualPreviewImages.join('\n');
    puzzleFitRef.current = {
        width: node.width,
        height: node.height,
        imageCount: allPreviewImages.length,
        first: imageDimensions
            ? { naturalWidth: imageDimensions.width, naturalHeight: imageDimensions.height }
            : null,
    };
    const imageRef = React.useRef<HTMLImageElement | null>(null);
    const videoRef = React.useRef<HTMLVideoElement | null>(null);
    
    // 监听图片/视频加载，获取实际尺寸用于自适应节点高度
    React.useEffect(() => {
        const fitGen = ++sizeFitGenRef.current;
        const skipPuzzleResize = () => fitGen !== sizeFitGenRef.current || isPuzzleWindowLocked();
        // 单图模式
        if (!isMultiImage && !isMultiVideo && !useInputImageGrid && !useGenImageGrid && previewMjImages.length <= 1 && primaryPreviewUrl && !isVideo && !isAudio) {
            const img = new Image();
            img.onload = () => {
                if (fitGen !== sizeFitGenRef.current) return;
                const st = (node.settings || {}) as Record<string, unknown>;
                const fromStored =
                    parsePreviewSizeLabel(st.previewActualSize) ||
                    parsePreviewSizeLabel(st.imageSize);
                const originalDims = primaryPreviewUrl.startsWith('blob:')
                    ? getOriginalDimensionsForDisplayUrl(primaryPreviewUrl)
                    : null;
                const natural = { width: img.naturalWidth, height: img.naturalHeight };
                // 本地缓存缩略图 natural 常为封面尺寸；优先用落盘时写入的原图分辨率
                const dimensions =
                    fromStored
                        ? { width: fromStored.w, height: fromStored.h }
                        : originalDims && originalDims.width > 0 && originalDims.height > 0
                          ? { width: originalDims.width, height: originalDims.height }
                          : natural;
                setImageDimensions(dimensions);
                const sizeStr = `${dimensions.width}×${dimensions.height}`;
                const naturalIsThumb = isLikelyOssThumbnailPixelSize(natural.width, natural.height);
                // 已有原图分辨率 / 当前加载的是缩略图时，禁止用 natural 回写污染标题栏
                if (!fromStored && !naturalIsThumb && st.previewSize !== sizeStr) {
                    updateNode(node.id, {
                        settings: {
                            ...node.settings,
                            previewSize: sizeStr,
                            previewActualSize: sizeStr,
                        },
                    });
                }
                const aspectRatio = dimensions.height / dimensions.width;
                const isPortrait = dimensions.height > dimensions.width;
                const MAX_VERTICAL_PREVIEW_HEIGHT = 520;
                const baseWidth = node.width >= 360 ? node.width : 400;
                let newWidth: number;
                let newHeight: number;
                if (isPortrait) {
                    newHeight = Math.min(MAX_VERTICAL_PREVIEW_HEIGHT, Math.round(baseWidth * aspectRatio));
                    newWidth = Math.round(newHeight / aspectRatio);
                } else {
                    newWidth = baseWidth;
                    newHeight = Math.round(baseWidth * aspectRatio);
                }
                if (skipPuzzleResize()) return;
                if (Math.abs(newHeight - node.height) > 10 || Math.abs(newWidth - node.width) > 10) {
                    applyPuzzleWindowSize({ width: newWidth, height: newHeight });
                }
            };
            img.onerror = () => {
                if (fitGen !== sizeFitGenRef.current) return;
                setImageDimensions(null);
            };
            img.src = primaryPreviewUrl;
        }
        // 单视频模式 - 尺寸检测在 onLoadedMetadata 事件中处理，这里只清除状态
        else if (!isMultiVideo && isVideo && hasActualVideoUrl) {
            // 视频尺寸检测在 video 元素的 onLoadedMetadata 事件中处理
            // 这里不需要处理，避免重复
        }
        // 多图模式 - 根据第一张图片的比例和布局调整节点高度
        else if (shouldRenderMultiImage && visualPreviewImages.length > 0 && !showGridStitchModal) {
            const firstImage = visualPreviewImages[0];
            const img = new Image();
            img.onload = () => {
                if (fitGen !== sizeFitGenRef.current) return;
                const st = (node.settings || {}) as Record<string, unknown>;
                const fromStored =
                    parsePreviewSizeLabel(st.previewActualSize) ||
                    parsePreviewSizeLabel(st.imageSize);
                const originalDims = firstImage.startsWith('blob:')
                    ? getOriginalDimensionsForDisplayUrl(firstImage)
                    : null;
                const natural = { width: img.naturalWidth, height: img.naturalHeight };
                const dimensions =
                    fromStored
                        ? { width: fromStored.w, height: fromStored.h }
                        : originalDims && originalDims.width > 0 && originalDims.height > 0
                          ? { width: originalDims.width, height: originalDims.height }
                          : natural;
                setImageDimensions(dimensions);
                const sizeStr = `${dimensions.width}×${dimensions.height}`;
                const naturalIsThumb = isLikelyOssThumbnailPixelSize(natural.width, natural.height);
                if (!fromStored && !naturalIsThumb && st.previewSize !== sizeStr) {
                    updateNode(node.id, {
                        settings: {
                            ...node.settings,
                            previewSize: sizeStr,
                            previewActualSize: sizeStr,
                        },
                    });
                }
                if (isCompactDisplayMode && !skipPuzzleResize()) {
                    const imageCount = visualPreviewImages.length;
                    const gridCols = Math.max(1, imageCount);
                    const baseWidth = Number.isFinite(node.width) && node.width > 0 ? node.width : 400;
                    const aspectRatio =
                        dimensions.width > 0 && dimensions.height > 0
                            ? dimensions.height / dimensions.width
                            : 1;
                    let newWidth = baseWidth;
                    let newHeight = Math.round((baseWidth / gridCols) * aspectRatio);
                    if (!Number.isFinite(newWidth) || newWidth <= 0) newWidth = baseWidth;
                    if (!Number.isFinite(newHeight) || newHeight <= 0) newHeight = Math.round(baseWidth * aspectRatio);
                    if (Math.abs(newHeight - node.height) > 10 || Math.abs(newWidth - node.width) > 10) {
                        applyPuzzleWindowSize({ width: newWidth, height: newHeight });
                    }
                }
            };
            img.onerror = () => {
                if (fitGen !== sizeFitGenRef.current) return;
                setImageDimensions(null);
            };
            img.src = firstImage;
        } else {
            setImageDimensions(null);
            // 仅在没有主内容时清除比例显示，避免与视频 onLoadedMetadata 冲突
            if (!primaryPreviewUrl && (node.settings as Record<string, unknown>)?.previewSize) {
                const { previewSize: _, ...rest } = node.settings as Record<string, unknown> & { previewSize?: string };
                updateNode(node.id, { settings: rest });
            }
        }
    // 不将整个 node.settings 放入依赖，只跟拼图布局键，避免 previewSize 回写死循环
    }, [primaryPreviewUrl, isVideo, isAudio, shouldRenderMultiImage, isMultiVideo, visualPreviewImagesKey, isCompactDisplayMode, node.width, node.height, node.id, updateNode, applyPuzzleWindowSize, showGridStitchModal, isPuzzleWindowLocked]);

    // 点击预览窗口后显示底部 UI；点击节点外或其他预览节点时隐藏（与图片输入节点侧边 UI 一致）
    React.useEffect(() => {
        const handleGlobalMouseDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest?.('.node-dropdown-menu')) return;
            if (previewNodeRef.current && target && !previewNodeRef.current.contains(target)) {
                if (isPreviewFocused) {
                    setIsPreviewFocused(false);
                }
            }
        };
        const handleOtherPreviewFocused = (e: Event) => {
            const detail = (e as CustomEvent).detail as { nodeId?: string };
            if (detail?.nodeId !== node.id && isPreviewFocused) {
                setIsPreviewFocused(false);
            }
        };
        document.addEventListener('mousedown', handleGlobalMouseDown);
        window.addEventListener('previewNodeFocused', handleOtherPreviewFocused);
        return () => {
            document.removeEventListener('mousedown', handleGlobalMouseDown);
            window.removeEventListener('previewNodeFocused', handleOtherPreviewFocused);
        };
    }, [isPreviewFocused, node.id]);

    const previewZoomMediaOpacity = React.useMemo(() => getCanvasZoomBandOpacity(viewZoom), [viewZoom]);
    return (
        <div
            ref={previewNodeRef}
            className={`flex flex-col pointer-events-auto group w-full h-full min-w-0 ${isPreviewFocused || puzzleChromeOpen ? 'overflow-visible' : 'overflow-hidden'}`}
            onMouseDown={() => {
                setIsPreviewFocused(true);
                window.dispatchEvent(new CustomEvent('previewNodeFocused', { detail: { nodeId: node.id } }));
            }}
        >
            {renderQuality === 'low' && !node.isGenerating && !isExpandPending && !puzzleChromeOpen ? (
            <div className="flex flex-col p-0 gap-0 w-full h-full flex-1 min-h-0 overflow-hidden min-w-0 pointer-events-none">
                <div
                    className={`relative rounded-2xl overflow-hidden w-full flex-1 min-h-0 border ${getViewportMediaShellClass(isDark)}`}
                    aria-hidden
                />
            </div>
            ) : (
            <>
            {/* 预览区域 - 容器填充节点空间，图片自适应包裹；overflow-hidden 避免 21:9 等宽图时出现横向滚动条 */}
            <div className="flex flex-col p-0 gap-0 w-full h-full flex-1 min-h-0 overflow-hidden min-w-0">
                <div 
                    data-aux-gen-preview
                    className={`relative rounded-2xl overflow-hidden flex items-center justify-center w-full flex-1 min-h-0 ${
                        // 单图、单视频和多图时都无背景无边框，多视频和音频时保留背景
                        ((!isVideo && !isAudio && !isMultiVideo && imageDimensions) || 
                         (isVideo && !isMultiVideo && !isAudio && imageDimensions)) 
                            ? 'bg-transparent border-0' 
                            : (isDark ? 'bg-[#1f1f1f] border border-zinc-700/40' : 'bg-white border border-zinc-200/60')
                    }`}
                    style={{
                        // 容器填充整个可用空间
                        width: '100%',
                        height: '100%'
                    }}
                    onMouseDown={() => {
                        setIsPreviewFocused(true);
                        window.dispatchEvent(new CustomEvent('previewNodeFocused', { detail: { nodeId: node.id } }));
                    }}
                    onContextMenu={handleContextMenu}
                    onDoubleClick={(e) => {
                        // 只在非多图模式下处理外层双击
                        if (!shouldRenderMultiImage) {
                            // 同步阻止冒泡 + 标记，防止画布层弹出上下文菜单
                            e.stopPropagation();
                            e.preventDefault();
                            markCompactLightboxHandled('preview-node-outer');
                            // 传入当前选中图片索引，避免多次生成后永远显示第 0 张
                            handleDoubleClick(e, undefined, referencedPreviewIndex > 0 ? referencedPreviewIndex : undefined);
                        }
                    }}
                    onClick={(e) => {
                        if (isCompactDisplayMode && !e.ctrlKey && !e.metaKey) {
                            onCompactModeImageClick?.(node.id);
                            e.stopPropagation();
                            return;
                        }
                        handleCtrlClick(e);
                    }}
                >
                    {/* 智能扩图生成中：对齐绘画节点星空占位 */}
                    {(isExpandPending || expandProgressFadeOut) && (
                        <div
                            data-aux-gen-progress-layer
                            className={`absolute inset-0 z-[60] overflow-hidden pointer-events-none transition-opacity duration-400 ease-out ${
                                expandProgressFadeOut ? 'opacity-0' : 'opacity-100'
                            }`}
                            onTransitionEnd={expandProgressFadeOut ? handleExpandProgressFadeEnd : undefined}
                            aria-hidden
                        >
                            <GenerationNodeOverlay
                                seed={`${node.id}-expand`}
                                className={displayHasContent ? 'qiaodoumayi-generation-overlay--poster' : ''}
                                isDark={isDark}
                                label={tUi("正在扩图...")}
                                hasUnderlyingContent={displayHasContent}
                            />
                        </div>
                    )}
                    {/* 加载中状态 - 只在没有占位内容时显示，避免黑屏 */}
                    {!isExpandPending && isLoading && !displayHasContent && (
                        <div className={`absolute inset-0 flex items-center justify-center z-10 ${isDark ? 'bg-[#1f1f1f]/80' : 'bg-white/80'}`}>
                            <Loader2 className={`w-6 h-6 animate-spin ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`} />
                        </div>
                    )}

                    {/* 上游生成失败：图二样式 - 提示红头 + 文案 + 确认，铺在预览窗口上 */}
                    {(upstreamGenNodes.length > 0 || targetGenNode) && upstreamStatus.error && !errorDismissed && (
                        <div
                            className="absolute inset-0 z-30 flex items-center justify-center p-4 rounded-2xl bg-black/50"
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div
                                className={`w-full max-w-sm rounded-lg border overflow-hidden shadow-xl ${
                                    isDark ? 'bg-[#1f1f1f] border-zinc-600' : 'bg-zinc-100 border-zinc-300'
                                }`}
                            >
                                <div className="bg-red-500 border-b border-red-600 px-3 py-2 text-center">
                                    <span className="text-white text-sm font-medium">{tUi("提示")}</span>
                                </div>
                                <div className={`px-4 py-4 text-sm leading-relaxed ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                    {upstreamStatus.error || tUi("生成失败")}
                                </div>
                                <div className="px-4 pb-4 flex justify-center">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setErrorDismissed(true);
                                        }}
                                        className={`px-6 py-2 rounded-md text-sm font-medium transition-colors ${
                                            isDark
                                                ? 'text-white hover:bg-white/10'
                                                : 'text-zinc-700 hover:bg-zinc-200'
                                        }`}
                                    >
                                        {tUi("确认")}</button>
                                </div>
                            </div>
                        </div>
                    )}
                    
                    <div
                        className="relative z-[2] min-h-0 w-full flex-1 self-stretch transition-opacity duration-200 ease-out"
                        style={{ opacity: 1 }}
                    >
                    {displayHasContent ? (
                        isAudio ? (
                            // RH Comfy 等回传的音频：画布上显示音频播放器
                            <div className="w-full h-full flex items-center justify-center p-4 bg-zinc-800/50">
                                <audio
                                    src={primaryPreviewUrl ?? ''}
                                    controls
                                    className="w-full max-w-md"
                                    preload="metadata"
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => e.stopPropagation()}
                                />
                            </div>
                        ) : isMultiVideo ? (
                            // 【MJ Video】多视频网格显示（支持 4 个视频）
                            <>
                                <div className={`w-full h-full grid gap-0.5 p-0.5 ${
                                    allPreviewVideos.length === 1 ? 'grid-cols-1 grid-rows-1' :
                                    allPreviewVideos.length === 4 ? 'grid-cols-2 grid-rows-2' :
                                    allPreviewVideos.length === 9 ? 'grid-cols-3 grid-rows-3' :
                                    'grid-cols-2' // fallback
                                }`}>
                                {allPreviewVideos.map((videoUrl, idx) => {
                                    const isReferenced = (node.selectedPreviewVideo as string) === videoUrl || (!(node.selectedPreviewVideo as string) && idx === 0);
                                    const isMultiSelected = selectedIndices.includes(idx);
                                    return (
                                        <div
                                            key={idx}
                                            className={`mj-grid-quadrant relative w-full h-full overflow-hidden bg-black flex items-center justify-center group cursor-pointer transition-all ${
                                                isMultiSelected 
                                                    ? 'ring-4 ring-green-500 ring-inset scale-[0.98]' 
                                                    : isReferenced 
                                                        ? 'ring-2 ring-blue-500 ring-inset' 
                                                        : 'hover:ring-1 hover:ring-white/30 hover:ring-inset'
                                            }`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                
                                                const isShift = e.shiftKey;
                                                const isCtrlOrCmd = e.ctrlKey || e.metaKey;
                                                
                                                // Shift+点击：范围多选
                                                if (isShift && !isCtrlOrCmd) {
                                                    e.preventDefault();
                                                    const start = lastClickedIndex !== null ? lastClickedIndex : 0;
                                                    const end = idx;
                                                    const min = Math.min(start, end);
                                                    const max = Math.max(start, end);
                                                    const range = Array.from({ length: max - min + 1 }, (_, i) => min + i);
                                                    
                                                    setSelectedIndices(prev => {
                                                        const newSet = new Set([...prev, ...range]);
                                                        return Array.from(newSet);
                                                    });
                                                    setLastClickedIndex(idx);
                                                    return;
                                                }
                                                
                                                // Ctrl/Cmd+Shift+点击：切换多选
                                                if (isCtrlOrCmd && isShift) {
                                                    e.preventDefault();
                                                    setSelectedIndices(prev => {
                                                        return prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx];
                                                    });
                                                    setLastClickedIndex(idx);
                                                    return;
                                                }
                                                
                                                // 普通点击：简洁模式下显示上游信息，否则设置引用视频并清除多选
                                                if (isCompactMode && !isShift && !isCtrlOrCmd) {
                                                    onCompactModeImageClick?.(node.id);
                                                    return;
                                                }
                                                updateNode(node.id, { selectedPreviewVideo: videoUrl });
                                                setSelectedIndices([]);
                                                setLastClickedIndex(idx);
                                            }}
                                            onDoubleClick={(e) => {
                                                // 双击打开灯箱查看大图，传递具体的视频URL和索引
                                                handleDoubleClick(e, videoUrl, idx);
                                            }}
                                        >
                                            {/* 引用标记 */}
                                            {isReferenced && !isMultiSelected && (
                                                <div className="absolute top-1 left-1 z-30 bg-blue-500 text-white text-[9px] px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5">
                                                    <Check size={10} />
                                                    {tUi("引用")}</div>
                                            )}
                                            {/* 多选标记 */}
                                            {isMultiSelected && (
                                                <div className="absolute top-1 left-1 z-30 bg-green-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold shadow-sm">
                                                    ✓
                                                </div>
                                            )}
                                            {/* 序号标记 */}
                                            <div className={`absolute top-1 right-1 z-30 text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                                isMultiSelected
                                                    ? 'bg-green-500/80 text-white'
                                                    : isReferenced 
                                                        ? 'bg-blue-500/80 text-white' 
                                                        : isDark ? 'bg-black/60 text-white/70' : 'bg-white/60 text-zinc-700'
                                            }`}>
                                                {idx + 1}
                                            </div>
                                            {/* 视频播放器（即梦 CDN 走代理避免 403） - 与图片一致：允许 mousedown 冒泡以支持节点拖拽；与底部 UI 一致：点击后才显示播放控制条 */}
                                            <video
                                                src={getVideoDisplayUrl(videoUrl) || videoUrl}
                                                className="w-full h-full object-contain cursor-grab"
                                                controls={isPreviewFocused}
                                                draggable={false}
                                                preload="metadata"
                                                muted
                                                onMouseDown={(e) => {
                                                    // 仅 Ctrl/Cmd+点击下载时阻止冒泡，普通点击允许拖拽节点
                                                    if ((e.ctrlKey || e.metaKey) && onDownload) e.stopPropagation();
                                                }}
                                            />
                                        </div>
                                    );
                                })}
                                </div>
                                {/* 多选状态提示 */}
                                {selectedIndices.length > 0 && (
                                    <div className={`absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full text-[10px] font-medium shadow-lg ${
                                        isDark ? 'bg-green-500/90 text-white' : 'bg-green-500 text-white'
                                    }`}>
                                        {tUi("已选中 ")}{selectedIndices.length}{tUi(" 个视频 • Shift+点击范围选择")}</div>
                                )}
                            </>
                        ) : isVideo && hasActualVideoUrl ? (
                            // 【Vidu/S3】有有效视频 URL 时显示播放器；无视频（如仅工作流+图片导入）不显示黑框
                            <>
                                {isViduStyleVideoUrl(primaryPreviewUrl) && videoBlobLoading && (
                                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 z-10">
                                        <Loader2 className="w-6 h-6 animate-spin text-white" />
                                        <span className="ml-2 text-white text-xs">{tUi("加载视频…")}</span>
                                    </div>
                                )}
                                <video
                                    ref={videoRef}
                                    src={videoBlobUrl ?? (getVideoDisplayUrl(primaryPreviewUrl) || primaryPreviewUrl) ?? ''}
                                    className="w-full h-full object-contain cursor-grab"
                                    controls={isPreviewFocused}
                                    draggable={false}
                                    preload="metadata"
                                    onLoadedMetadata={(e) => {
                                        const video = e.currentTarget;
                                        if (video.videoWidth > 0 && video.videoHeight > 0) {
                                            const dimensions = { width: video.videoWidth, height: video.videoHeight };
                                            setImageDimensions(dimensions);
                                            const sizeStr = `${video.videoWidth}×${video.videoHeight}`;
                                            if ((node.settings as Record<string, unknown>)?.previewSize !== sizeStr) {
                                                updateNode(node.id, { settings: { ...node.settings, previewSize: sizeStr } });
                                            }
                                            
                                            const aspectRatio = video.videoHeight / video.videoWidth;
                                            const isPortrait = video.videoHeight > video.videoWidth;
                                            // 竖版视频：限制最大高度，等比例缩小宽高，避免占用过大画布空间
                                            const MAX_VERTICAL_PREVIEW_HEIGHT = 420;
                                            let newWidth: number;
                                            let newHeight: number;
                                            if (isPortrait && aspectRatio > 1) {
                                                newHeight = Math.min(MAX_VERTICAL_PREVIEW_HEIGHT, Math.round(node.width * aspectRatio));
                                                newWidth = Math.round(newHeight / aspectRatio);
                                            } else {
                                                newWidth = node.width;
                                                newHeight = Math.round(node.width * aspectRatio);
                                            }
                                            const heightDiff = Math.abs(newHeight - node.height);
                                            const widthDiff = Math.abs(newWidth - node.width);
                                            if (heightDiff > 10 || widthDiff > 10) {
                                                updateNode(node.id, { width: newWidth, height: newHeight });
                                            }
                                        }
                                    }}
                                onMouseDown={(e) => {
                                    // 仅 Ctrl/Cmd+点击下载时阻止冒泡并处理，普通点击允许 mousedown 冒泡以支持节点拖拽
                                    if ((e.ctrlKey || e.metaKey) && primaryPreviewUrl && onDownload) {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        const fileName = `Preview-${Date.now()}.mp4`;
                                        void resolveDownloadUrl(primaryPreviewUrl, 'video').then((downloadUrl) =>
                                            onDownload(downloadUrl, fileName, 'video')
                                        );
                                    }
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    if (isCompactMode && !e.ctrlKey && !e.metaKey) {
                                        onCompactModeImageClick?.(node.id);
                                        return;
                                    }
                                    // 支持 Ctrl+点击下载
                                    if ((e.ctrlKey || e.metaKey) && primaryPreviewUrl && onDownload) {
                                        e.preventDefault();
                                        const fileName = `Preview-${Date.now()}.mp4`;
                                        void resolveDownloadUrl(primaryPreviewUrl, 'video').then((downloadUrl) =>
                                            onDownload(downloadUrl, fileName, 'video')
                                        );
                                    }
                                }}
                                onDoubleClick={handleDoubleClick}
                                onPlay={(e) => {
                                    // 用户手动播放时，标记为播放状态
                                    const video = e.currentTarget;
                                    video.setAttribute('data-user-controlled', 'true');
                                    video.setAttribute('data-user-playing', 'true');
                                }}
                                onPause={(e) => {
                                    // 用户手动暂停时，标记为暂停状态
                                    const video = e.currentTarget;
                                    video.setAttribute('data-user-controlled', 'true');
                                    video.setAttribute('data-user-playing', 'false');
                                }}
                                onError={async (e) => {
                                    // 【B12】blob: 失效后视频会永久黑屏；尝试从 assetStore/本地缓存重建，失败则回退原始 URL
                                    const video = e.currentTarget;
                                    const failedSrc = video.currentSrc || videoBlobUrl || '';
                                    if (!failedSrc.startsWith('blob:') || !primaryPreviewUrl) return;
                                    const assetIdHint =
                                        (node.settings as Record<string, unknown>)?._contentAssetId as string | undefined;
                                    try {
                                        const recovered = await handleBlobUrlRecovery(failedSrc, assetIdHint);
                                        if (recovered && recovered !== failedSrc) {
                                            setVideoBlobUrl(recovered);
                                            return;
                                        }
                                    } catch {
                                        /* fall through */
                                    }
                                    // 无法重建 blob：回退到原始 URL（非 blob），至少尝试内联播放
                                    setVideoBlobUrl(null);
                                    if (videoBlobUrlRef.current) {
                                        URL.revokeObjectURL(videoBlobUrlRef.current);
                                        videoBlobUrlRef.current = null;
                                    }
                                }}
                                />
                            </>
                        ) : isVideo && !hasActualVideoUrl ? (
                            // 节点类型为视频但无视频资源（如仅工作流+图片导入）：不显示视频播放器，显示占位
                            <div className="w-full h-full flex items-center justify-center bg-zinc-800/80 text-zinc-500 text-xs">
                                {tUi("无视频")}</div>
                        ) : useInputImageGrid && connectedInputImageContents.length >= 2 && loadedInputImages.length < 2 ? (
                            // 图片输入节点多图加载中
                            <div className={`w-full h-full flex flex-col items-center justify-center gap-2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                <Loader2 size={24} className="animate-spin" />
                                <span className="text-xs">{tUi("加载中… (")}{loadedInputImages.length}/{connectedInputImageContents.length})</span>
                            </div>
                        ) : shouldRenderMultiImage ? (
                            // 多张图片网格显示（支持 1/4/9 张、分镜图表宫格、及图片输入节点连入 >=2 张按数量自动排列）
                            (() => {
                                const count = visualPreviewImages.length;
                                const settingsRows = (node.settings as Record<string, unknown>)?.previewGridRows as number | undefined;
                                const settingsCols = (node.settings as Record<string, unknown>)?.previewGridCols as number | undefined;
                                const useStoryboardGrid = settingsCols != null && settingsRows != null && settingsCols > 0 && settingsRows > 0;
                                const useCompactHorizontalStrip = isCompactDisplayMode;
                                // 图片输入节点多图：按张数自动排列（2->2x1, 4->2x2, 6->3x2, 9->3x3 等）
                                const gridCols = useCompactHorizontalStrip
                                    ? count
                                    : useInputImageGrid
                                        ? Math.ceil(Math.sqrt(count)) || 1
                                        : (useStoryboardGrid ? settingsCols : (count === 1 ? 1 : count === 4 ? 2 : count === 9 ? 3 : 2));
                                const gridRows = useCompactHorizontalStrip
                                    ? 1
                                    : useInputImageGrid
                                        ? Math.ceil(count / gridCols) || 1
                                        : (useStoryboardGrid ? settingsRows : (count === 1 ? 1 : count === 4 ? 2 : count === 9 ? 3 : Math.ceil(count / 2)));
                                if (!useCompactHorizontalStrip && !useCompactSplitTiles && puzzleChromeOpen) {
                                    const livePuzzle = puzzleDraft || readPreviewPuzzleSettings(
                                        (node.settings || {}) as Record<string, unknown>,
                                    );
                                    const puzzleReady = {
                                        ...livePuzzle,
                                        pieces: syncPuzzlePieces(livePuzzle.pieces, visualPreviewImages),
                                    };
                                    return (
                                        <>
                                            <PuzzleStage
                                                images={visualPreviewImages}
                                                puzzle={puzzleReady}
                                                isDark={isDark}
                                                firstSize={
                                                    imageDimensions
                                                        ? {
                                                              naturalWidth: imageDimensions.width,
                                                              naturalHeight: imageDimensions.height,
                                                          }
                                                        : undefined
                                                }
                                                fill="contain"
                                                interact={{ reorder: true, wheel: true, pan: true, dividers: true, toggleFit: false }}
                                                onChange={persistPuzzleDraft}
                                                overlay={(idx) => {
                                                    const isReferenced = referencedPreviewIndex === idx;
                                                    const isMultiSelected = selectedIndices.includes(idx);
                                                    return (
                                                        <>
                                                            {isReferenced && !isMultiSelected && (
                                                                <div className="absolute top-1 left-1 z-30 bg-blue-500 text-white text-[9px] px-1.5 py-0.5 rounded font-medium">
                                                                    {tUi("引用")}</div>
                                                            )}
                                                            {isMultiSelected && (
                                                                <div className="absolute top-1 left-1 z-30 bg-green-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">
                                                                    ✓
                                                                </div>
                                                            )}
                                                            <div className={`absolute top-1 right-1 z-30 text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                                                isDark ? 'bg-black/60 text-white/70' : 'bg-white/60 text-zinc-700'
                                                            }`}>
                                                                {idx + 1}
                                                            </div>
                                                        </>
                                                    );
                                                }}
                                                onCellDoubleClick={(idx) => {
                                                    markCompactLightboxHandled('preview-node-grid');
                                                    void handleDoubleClick(
                                                        { preventDefault() {}, stopPropagation() {} } as React.MouseEvent,
                                                        undefined,
                                                        idx,
                                                    );
                                                }}
                                                onCellPointerDown={(idx, event) => {
                                                    if (event.button !== 0) return;
                                                    setIsPreviewFocused(true);
                                                    window.dispatchEvent(new CustomEvent('previewNodeFocused', { detail: { nodeId: node.id } }));
                                                    setReferencedPreviewIndex(idx);
                                                    const stableSelectedUrl =
                                                        previewMjImages[idx] || allPreviewImages[idx] || visualPreviewImages[idx];
                                                    updateNode(node.id, {
                                                        selectedPreviewImage: stableSelectedUrl,
                                                        settings: {
                                                            ...(node.settings as Record<string, unknown>),
                                                            selectedPreviewImageIndex: idx,
                                                        },
                                                    });
                                                }}
                                            />
                                            {selectedIndices.length > 0 && (
                                                <div className={`absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full text-[10px] font-medium shadow-lg ${
                                                    isDark ? 'bg-green-500/90 text-white' : 'bg-green-500 text-white'
                                                }`}>
                                                    {tUi("已选中 ")}{selectedIndices.length}{tUi(" 张 • Shift+点击范围选择")}</div>
                                            )}
                                        </>
                                    );
                                }
                                return (
                                <>
                                <div
                                    className={useCompactHorizontalStrip ? "w-full h-full flex gap-1 p-1 overflow-x-auto overflow-y-hidden" : "w-full h-full grid gap-0 p-0"}
                                    style={{
                                        ...(useCompactHorizontalStrip
                                            ? undefined
                                            : {
                                                gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
                                                gridTemplateRows: `repeat(${gridRows}, 1fr)`,
                                            }),
                                    }}
                                >
                                {visualPreviewImages.map((imgUrl, idx) => {
                                    const isReferenced = useCompactSplitTiles
                                        ? idx === 0
                                        : referencedPreviewIndex === idx;
                                    const isMultiSelected = selectedIndices.includes(idx);
                                    const selectCellByModifiers = (mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
                                        const isShift = mods.shiftKey;
                                        const isCtrlOrCmd = mods.ctrlKey || mods.metaKey;
                                        
                                        // Shift+点击：范围多选
                                        if (isShift && !isCtrlOrCmd) {
                                            const start = lastClickedIndex !== null ? lastClickedIndex : 0;
                                            const end = idx;
                                            const min = Math.min(start, end);
                                            const max = Math.max(start, end);
                                            const range = Array.from({ length: max - min + 1 }, (_, i) => min + i);
                                            
                                            setSelectedIndices(prev => {
                                                const newSet = new Set([...prev, ...range]);
                                                return Array.from(newSet);
                                            });
                                            setLastClickedIndex(idx);
                                            return;
                                        }
                                        
                                        // Ctrl/Cmd+Shift+点击：切换多选
                                        if (isCtrlOrCmd && isShift) {
                                            setSelectedIndices(prev => {
                                                return prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx];
                                            });
                                            setLastClickedIndex(idx);
                                            return;
                                        }
                                        
                                        // 普通点击：简洁模式下显示上游信息，否则设置引用图片并清除多选
                                        if (isCompactDisplayMode && !isShift && !isCtrlOrCmd) {
                                            onCompactModeImageClick?.(node.id);
                                            return;
                                        }
                                        setReferencedPreviewIndex(idx);
                                        const stableSelectedUrl =
                                            previewMjImages[idx] || allPreviewImages[idx] || imgUrl;
                                        updateNode(node.id, {
                                            selectedPreviewImage: stableSelectedUrl,
                                            settings: {
                                                ...(node.settings as Record<string, unknown>),
                                                selectedPreviewImageIndex: idx,
                                            },
                                        });
                                        setSelectedIndices([]);
                                        setLastClickedIndex(idx);
                                    };
                                    const handleSelectCell = (e: React.MouseEvent) => {
                                        e.stopPropagation();
                                    };
                                    const handlePreviewCellMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
                                        // 目标：点击时稳定「引用某张图」；拖动超过阈值时仍可拖拽整个预览节点
                                        if (e.button !== 0) return;
                                        
                                        setIsPreviewFocused(true);
                                        window.dispatchEvent(new CustomEvent('previewNodeFocused', { detail: { nodeId: node.id } }));
                                        
                                        const startX = e.clientX;
                                        const startY = e.clientY;
                                        const mods = { shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey };
                                        const dragStartThresholdPx = 6;
                                        
                                        const wrapperEl = (e.currentTarget as HTMLElement).closest('[data-node-id]') as HTMLElement | null;
                                        if (!wrapperEl) return;
                                        
                                        // 阻止节点外壳在 mousedown 立刻进入拖拽态（否则 click 常被吞）
                                        e.stopPropagation();
                                        
                                        let startedDrag = false;
                                        const cleanup = () => {
                                            window.removeEventListener('mousemove', handleMove, true);
                                            window.removeEventListener('mouseup', handleUp, true);
                                        };
                                        const handleMove = (ev: MouseEvent) => {
                                            if (startedDrag) return;
                                            if (Math.hypot(ev.clientX - startX, ev.clientY - startY) <= dragStartThresholdPx) return;
                                            startedDrag = true;
                                            cleanup();
                                            // 超过阈值：把拖拽起点「交给」节点外壳（用合成 mousedown 触发原有拖拽逻辑）
                                            wrapperEl.dispatchEvent(
                                                new MouseEvent('mousedown', {
                                                    bubbles: true,
                                                    cancelable: true,
                                                    clientX: startX,
                                                    clientY: startY,
                                                    button: 0,
                                                })
                                            );
                                        };
                                        const handleUp = (ev: MouseEvent) => {
                                            cleanup();
                                            if (startedDrag) return;
                                            // 未达到阈值：视为点击；同一格短时间二次点击 -> 视为双击打开灯箱
                                            const now = Date.now();
                                            const prev = storyboardClickStateRef.current;
                                            storyboardClickStateRef.current = { t: now, idx };
                                            const isDoubleClick = !!prev && prev.idx === idx && (now - prev.t) <= 320;
                                            if (isDoubleClick) {
                                                storyboardClickStateRef.current = null;
                                                const fakeEvent = {
                                                    preventDefault: () => {},
                                                    stopPropagation: () => {},
                                                    ctrlKey: mods.ctrlKey,
                                                    metaKey: mods.metaKey,
                                                    clientX: ev.clientX,
                                                    clientY: ev.clientY,
                                                } as unknown as React.MouseEvent;
                                                const openIdx = useCompactSplitTiles ? 0 : idx;
                                                const stableUrl = useCompactSplitTiles
                                                    ? (allPreviewImages[0] || imgUrl)
                                                    : (previewMjImages[idx] || allPreviewImages[idx] || imgUrl);
                                                void handleDoubleClick(fakeEvent, stableUrl, openIdx);
                                                return;
                                            }
                                            selectCellByModifiers(mods);
                                        };
                                        window.addEventListener('mousemove', handleMove, true);
                                        window.addEventListener('mouseup', handleUp, true);
                                    };
                                    return (
                                        <div
                                            key={idx}
                                            className={`mj-grid-quadrant relative overflow-hidden bg-black flex items-center justify-center group cursor-pointer transition-all ${
                                                useCompactHorizontalStrip ? 'h-full min-w-[120px] max-w-[180px] flex-1' : 'w-full h-full'
                                            } ${
                                                isMultiSelected 
                                                    ? 'ring-4 ring-green-500 ring-inset scale-[0.98]' 
                                                    : isReferenced 
                                                        ? 'ring-2 ring-blue-500 ring-inset' 
                                                        : 'hover:ring-1 hover:ring-white/30 hover:ring-inset'
                                            }`}
                                            onMouseDown={handlePreviewCellMouseDown}
                                            onClick={handleSelectCell}
                                            onDoubleClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                markCompactLightboxHandled('preview-node-grid');
                                                void handleDoubleClick(e, undefined, idx);
                                            }}
                                        >
                                            {/* 引用标记 */}
                                            {isReferenced && !isMultiSelected && (
                                                <div className="absolute top-1 left-1 z-30 bg-blue-500 text-white text-[9px] px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5">
                                                    <Check size={10} />
                                                    {tUi("引用")}</div>
                                            )}
                                            {/* 多选标记 */}
                                            {isMultiSelected && (
                                                <div className="absolute top-1 left-1 z-30 bg-green-500 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold shadow-sm">
                                                    ✓
                                                </div>
                                            )}
                                            {/* 序号标记 */}
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                data-preview-cell-index-badge
                                                className={`absolute top-1 right-1 z-30 text-[10px] px-1.5 py-0.5 rounded font-medium transition-colors select-none ${
                                                    isMultiSelected
                                                        ? 'bg-green-500/80 text-white'
                                                        : isReferenced 
                                                            ? 'bg-blue-500/80 text-white' 
                                                            : isDark ? 'bg-black/60 text-white/70' : 'bg-white/60 text-zinc-700'
                                                } ${useStoryboardGrid ? (isDark ? 'hover:bg-black/75' : 'hover:bg-white/80') : ''}`}
                                                onMouseDown={(e) => {
                                                    // 角标同样遵循「点击引用 / 拖动节点」分流
                                                    handlePreviewCellMouseDown(e as unknown as React.MouseEvent<HTMLDivElement>);
                                                }}
                                                onClick={handleSelectCell}
                                                onKeyDown={(e) => {
                                                    if (e.key !== 'Enter' && e.key !== ' ') return;
                                                    e.preventDefault();
                                                    selectCellByModifiers({ shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey });
                                                }}
                                            >
                                                {idx + 1}
                                            </div>
                                            {useCompactSplitTiles ? (
                                                <img
                                                    src={imgUrl}
                                                    alt={tUi("预览切片 {0}", idx + 1)}
                                                    className="w-[200%] h-[200%] max-w-none select-none pointer-events-none"
                                                    draggable={false}
                                                    style={{ objectFit: 'cover', objectPosition: compactSplitTiles[idx]?.objectPosition || '0% 0%' }}
                                                />
                                            ) : (
                                                <SmartImage 
                                                    src={imgUrl} 
                                                    displayWidth={node.width / gridCols}
                                                    displayHeight={node.height / gridRows}
                                                    zoom={viewZoom}
                                                    isDark={isDark}
                                                    alt={tUi("预览图 {0}", idx + 1)}
                                                    objectFit="cover"
                                                    quality="high"
                                                    onBlobUrlRecovery={(url) => handleBlobUrlRecovery(url, (node as any)._previewMjAssetIds?.[idx])}
                                                />
                                            )}
                                        </div>
                                    );
                                })}
                                </div>
                                {/* 多选状态提示 */}
                                {selectedIndices.length > 0 && (
                                    <div className={`absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full text-[10px] font-medium shadow-lg ${
                                        isDark ? 'bg-green-500/90 text-white' : 'bg-green-500 text-white'
                                    }`}>
                                        {tUi("已选中 ")}{selectedIndices.length}{tUi(" 张 • Shift+点击范围选择")}</div>
                                )}
                            </>
                                );
                            })()
                        ) : useInputImageSingle && loadedInputImages.length === 0 ? (
                            // 单张图片输入节点加载中
                            <div className={`w-full h-full flex flex-col items-center justify-center gap-2 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                <Loader2 size={20} className="animate-spin" />
                                <span className="text-xs">{tUi("加载中…")}</span>
                            </div>
                        ) : (
                            // 单张图片 - 极简模式，图片填充整个节点，无黑边
                            <div 
                                className="w-full h-full cursor-pointer"
                                onDoubleClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    markCompactLightboxHandled('preview-node-compact');
                                    handleDoubleClick(e, undefined, referencedPreviewIndex > 0 ? referencedPreviewIndex : undefined);
                                }}
                            >
                                <SmartImage 
                                    src={primaryPreviewUrl || ''} 
                                    displayWidth={node.width}
                                    displayHeight={node.height}
                                    zoom={viewZoom}
                                    isDark={isDark}
                                    alt={tUi("预览")}
                                    objectFit="cover"
                                    quality="high"
                                    onBlobUrlRecovery={(url) => handleBlobUrlRecovery(url, (node as any)._contentAssetId)}
                                />
                            </div>
                        )
                    ) : (
                        <div
                            className={`absolute inset-0 z-[3] flex flex-col items-center justify-center text-center text-[11px] px-4 gap-3 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
                        >
                            {/* 上游生成中 / 失败：简约进度与错误展示 */}
                            {(upstreamGenNodes.length > 0 || targetGenNode) && (upstreamStatus.generating || upstreamStatus.error) && (
                                <div
                                    className={`inline-flex flex-row items-center gap-2 rounded-full border px-4 py-1.5 ${
                                        upstreamStatus.error
                                            ? isDark ? 'bg-red-950/20 border-red-500/30' : 'bg-red-50/80 border-red-200'
                                            : isDark ? 'bg-white/5 border-white/10' : 'bg-black/5 border-zinc-200'
                                    }`}
                                >
                                    {upstreamStatus.generating ? (
                                        <>
                                            <Loader2 size={14} className={`shrink-0 animate-spin ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`} />
                                            <span className={`whitespace-nowrap ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>{tUi("生成中")}</span>
                                        </>
                                    ) : (
                                        <>
                                            <AlertCircle size={14} className="shrink-0 text-red-500" />
                                            <span className={`truncate max-w-[200px] whitespace-nowrap ${isDark ? 'text-red-400' : 'text-red-600'}`} title={upstreamStatus.error}>
                                                {upstreamStatus.error || tUi("生成失败")}
                                            </span>
                                        </>
                                    )}
                                </div>
                            )}
                            {!(upstreamStatus.generating || upstreamStatus.error) && (
                                <>
                                    <Eye size={24} className="opacity-50" />
                                    <span>{tUi("连接 AI 绘图 / AI 视频 / 可灵动作迁移 节点")}</span>
                                    <span>{tUi("或从历史记录发送到此处进行预览")}</span>
                                </>
                            )}
                            {/* 仅当上游生成节点被多个预览复用时显示「使用上游节点生成」；若已在显示上游进度（生成中 xx%），则不再显示下方的「正在生成」 */}
                            {!upstreamStatus.generating && isUpstreamReused && (upstreamGenNodes.length >= 1) && onGenerateFromUpstream && (
                                isGeneratingFromUpstream ? (
                                    <span className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-[11px] font-medium ${isDark ? 'border-white/20 text-zinc-400' : 'border-zinc-200 text-zinc-500'}`}>
                                        <Loader2 size={12} className="animate-spin" />
                                        {tUi("正在生成")}</span>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (previewNodeHasStoredDisplayContent(node)) {
                                                beginPreviewClearForRegenerate();
                                                updateNode(node.id, {
                                                    ...buildPreviewNodeRegenerateClearPatch(node),
                                                    errorMsg: undefined,
                                                });
                                            } else {
                                                beginPreviewClearForRegenerate();
                                            }
                                            onGenerateFromUpstream(upstreamGenNodes[0]);
                                            setIsGeneratingFromUpstream(true);
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-[11px] font-medium transition-colors ${
                                            isDark
                                                ? 'border-white/30 text-white hover:bg-white/10'
                                                : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100'
                                        }`}
                                        title={tUi("使用上游「{0}」的提示词与素材生成，结果仅显示在本预览窗口", upstreamGenNodes[0].nodeName || (upstreamGenNodes[0].type === 'storyboard-chart-node' ? '分镜图表' : upstreamGenNodes[0].type === 'gen-video' ? '生成视频' : upstreamGenNodes[0].type === 'motion-control' ? '动作迁移（Kling）' : upstreamGenNodes[0].type === 'video-relight' ? '光照重置' : '生成图片'))}
                                    >
                                        <Play size={12} fill="currentColor" />
                                        {tUi("使用上游节点生成")}</button>
                                )
                            )}
                        </div>
                    )}
                    </div>

                    {/* 上游生成中：对齐绘画节点星空占位；图片回传后淡化消失 */}
                    {!isExpandPending && !expandProgressFadeOut &&
                        (upstreamGenNodes.length > 0 || targetGenNode || showProgressByEvent) &&
                        (isGeneratingAny || progressFadeOut) && (
                        <div
                            data-aux-gen-progress-layer
                            className={`absolute inset-0 z-[60] overflow-hidden pointer-events-none transition-opacity duration-400 ease-out ${
                                progressFadeOut ? 'opacity-0' : 'opacity-100'
                            }`}
                            onTransitionEnd={progressFadeOut ? handleProgressFadeEnd : undefined}
                            aria-hidden
                        >
                            <GenerationNodeOverlay
                                seed={node.id}
                                progressFillRef={smoothProgressFillRef}
                                className={displayHasContent ? 'qiaodoumayi-generation-overlay--poster' : ''}
                                isDark={isDark}
                                hasUnderlyingContent={displayHasContent}
                            />
                        </div>
                    )}
                </div>
                
                {displayHasContent && (
                    <PreviewNodeTopToolbar
                        isDark={isDark}
                        visible={isPreviewFocused || puzzleChromeOpen}
                        opacity={previewZoomMediaOpacity}
                        puzzleOpen={puzzleChromeOpen}
                        canPuzzle={isMultiImage && !isCompactDisplayMode}
                        showStoryboard={Boolean(splitImageToShots)}
                        onTogglePuzzle={() => {
                            const nextOpen = !puzzleChromeOpenRef.current;
                            persistPuzzleChromeOpen(nextOpen);
                            if (nextOpen) {
                                puzzleWindowLockRef.current = true;
                                applyPuzzleWindowSize(PUZZLE_NODE_DEFAULT_SIZE);
                                const current =
                                    puzzleDraftRef.current ||
                                    readPreviewPuzzleSettings(
                                        (nodeSettingsRef.current || {}) as Record<string, unknown>,
                                    );
                                if (
                                    current.layoutMode === 'grid' &&
                                    (!current.gridAspectRatio || current.gridAspectRatio === 'auto')
                                ) {
                                    persistPuzzleDraft({ ...current, layoutMode: 'horizontal' });
                                }
                                window.setTimeout(() => {
                                    puzzleWindowLockRef.current = false;
                                }, 800);
                            }
                        }}
                        onSendToCanvas={handleSendToCanvas}
                        onSendToChat={handleSendToChat}
                        onSendToStoryboard={handleSendToStoryboard}
                    />
                )}
                {displayHasContent && puzzleChromeOpen && isMultiImage && !isCompactDisplayMode && (
                    <div
                        className="absolute z-[60] nodrag nopan nowheel min-w-0"
                        style={{
                            top: '100%',
                            left: '50%',
                            width: 'max(100%, 400px)',
                            marginTop: '8px',
                            transform: 'translateX(-50%)',
                            pointerEvents: 'auto',
                            opacity: previewZoomMediaOpacity,
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        onWheel={(e) => e.stopPropagation()}
                    >
                        <div
                            className={`w-full px-2.5 py-2 rounded-2xl border ${
                                isDark ? 'border-white/10 bg-[#1f1f1f]' : 'border-zinc-200 bg-white'
                            }`}
                        >
                            <PuzzleToolbar
                                scopeId={`${node.id}-puzzle`}
                                isDark={isDark}
                                puzzle={
                                    puzzleDraft ||
                                    readPreviewPuzzleSettings((node.settings || {}) as Record<string, unknown>)
                                }
                                imageCount={allPreviewImages.length}
                                onChange={persistPuzzleDraft}
                                compact
                                menuPlacement="below"
                                showMerge
                                merging={puzzleMerging}
                                onMerge={() => void handlePuzzleMergeToNewNode()}
                            />
                        </div>
                    </div>
                )}
            </div>
            </>
            )}
            {/* 拼图弹窗：拖拽换位后合并输出到新节点，预览节点保持多图 */}
            {showGridStitchModal && isMultiImage && gridStitchImages.length > 0 && (
                <GridStitchModal
                    isOpen={showGridStitchModal}
                    isDark={isDark}
                    images={gridStitchImages}
                    assetIds={gridStitchAssetIds}
                    resolveSlotOriginal={resolveGridStitchSlotOriginal}
                    rows={(node.settings as any)?.previewGridRows || 3}
                    cols={(node.settings as any)?.previewGridCols || 3}
                    nodeSettings={(node.settings || {}) as Record<string, unknown>}
                    onSettingsChange={(settings: PreviewPuzzleSettings) => {
                        updateNode(node.id, {
                            settings: {
                                ...node.settings,
                                ...previewPuzzlePersistPatch(settings),
                            },
                        });
                    }}
                    onClose={() => setShowGridStitchModal(false)}
                    onStitchStart={handleGridStitchStart}
                    onProgress={handleGridStitchProgress}
                    onStitchFailed={clearGridStitchProgress}
                    onStitched={handleGridStitched}
                />
            )}
        </div>
    );
};

export default PreviewNodeInline;
