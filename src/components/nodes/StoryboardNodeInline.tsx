import { RoundedSelect } from '../UI/RoundedSelect';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import React, { memo, useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { LayoutGrid, Grid3X3, Plus, Play, Trash2, Loader2, X, FolderOpen, Video, Image as ImageIcon, ImagePlus, FileText, List, Code, Copy, Check, Table, Send, Upload, Download, Link, Camera, Type, Settings2, Maximize2, Minimize2 } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { MaterialLibraryFolder } from '../../config/materialLibrary';
import type { ApiConfig } from './types';
import { formatGenerationFailureAlert } from '../../utils/apiGenerationErrorMessage';
import { createNode } from '../../utils/nodeFactory';
import { Modal } from '../UI';
import { KlingSubjectSelector } from '../UI/KlingSubjectSelector';
import { KlingVideoUploadPanel } from '../UI/KlingVideoUploadPanel';
import { KlingImageUploadPanel } from '../UI/KlingImageUploadPanel';
import { AudioSegmentSelector } from '../UI/AudioSegmentSelector';
import { useStoryboardExport } from '../../hooks/useStoryboardExport';
import { 
    isVeoModel,
    isVeoVideoUiModel,
    isGrokVideoUiModel,
    isHailuoModel, 
    supportsStartEndFrames,
    METASO_HAPPYWAN_MODEL,
    getDurationsForModel,
    getResolutionsForModel,
    getRatiosForModel,
    getDefaultDurationForModel,
    isKlingO1Model,
    isKlingOmniVideoModel,
    isKlingV3OmniModel,
    isKlingV25TurboModel,
    isWan26Model,
    isWan30VideoFamily,
    showsKlingSubjectUiModel,
} from '../../config/api.constants';
import { VideoModelDropdown, type VideoModelDropdownActive } from '../UI/VideoModelDropdown';
import { NodeParamDropdown } from '../UI/NodeParamDropdown';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { apiConfigManager } from '../../config/api.manager';
import { shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { applyPlatformGroupMemoryToSettings } from '../../utils/modelSettingsMemory';
import {
    collectMaterialAtMentionEntries,
    getMaterialAtMentionCategoryNames,
} from '../../utils/materialAtMention';
import { getGenImageVideoOutputUrlAndAssetId } from '../../utils/genNodeOutputUrl';
import { isVideoUrl } from '../../utils/image';
import {
    PromptTextareaWithAssetAtMention,
    type AssetAtMentionItem,
} from '../UI/PromptTextareaWithAssetAtMention';
import {
    appendShotPairedImageArrays,
    filterShotPairedImageArrays,
    getShotImageThumbUrls,
    getShotImageUrls,
    getShotRefImageGridCols,
    getShotReferenceDisplayUrl,
    getStoryboardShotMaxRefImages,
    reorderShotPairedImageArrays,
} from '../../utils/storyboardShotMedia';
import {
    getGenNodeOssDisplayUrl,
    getInputImageDisplayUrl,
    isGlobalOssUploadEnabled,
} from '../../utils/globalOssMaterial';
import {
    ShotReferenceThumb,
    resolveShotReferenceLightboxUrl,
} from '../UI/ShotReferenceThumb';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface StoryboardNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    apiConfigs: ApiConfig[];
    getConnectedVideoAnalyzeNode: (nodeId: string) => CanvasNode | null;
    importShotsFromAnalysis: (nodeId: string) => void;
    updateShot: (nodeId: string, shotId: string, updates: Record<string, unknown>) => void;
    generateSingleShot: (nodeId: string, shot: Record<string, unknown>) => void;
    deleteShot: (nodeId: string, shotId: string) => void;
    addEmptyShot: (nodeId: string, insertAfterIndex?: number) => void;
    setLightboxItem?: (item: { url: string; type: string; prompt?: string } | null) => void;
    setLightboxOpen?: (open: boolean) => void;
    // 新增可选props - 用于节点连接检测和互通功能
    nodes?: CanvasNode[];
    connections?: Connection[];
    getConnectedInputImages?: (nodeId: string) => string[];
    globalApiKey?: string;
    dataVersion?: number; // 用于强制刷新连接数据
    generateFromScript?: (nodeId: string, scriptText: string, gridLayout?: { rows: number; cols: number } | null, modelId?: string) => Promise<unknown>;  // 从剧本生成分镜
    splitImageToShots?: (nodeId: string, imageUrl: string, gridLayout: { rows: number; cols: number }) => Promise<unknown>;  // 从图片拆解成镜头
    generateSequenceFromShot?: (nodeId: string, shot: Record<string, unknown>, sequenceCount?: number, modelId?: string) => Promise<unknown>;  // 从单镜头生成分镜序列
    updateNode?: (nodeId: string, updates: Partial<CanvasNode>) => void;  // 用于批量更新节点
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;  // 用于创建新节点
    setConnections?: React.Dispatch<React.SetStateAction<Connection[]>>;  // 用于创建连接
    generateId?: () => string;  // 用于生成ID
    characterLibrary?: Array<{ id: string; name: string; imageUrl?: string }>;  // Sora 角色库，与 AI 视频节点同步
    klingSubjectLibrary?: Array<{ id: string; name: string; type: string; description: string; mainImage: string; auxiliaryImages: string[] }>;  // 可灵主体库
    setKlingSubjectsOpen?: React.Dispatch<React.SetStateAction<boolean>>;  // 打开可灵主体库侧边栏
    /** 与工具栏下载一致：进度、Toast、保存到指定目录 */
    onDownloadStoryboardVideos?: (items: { url: string; name: string }[]) => Promise<void>;
    isDownloading?: boolean;
    downloadProgress?: { current: number; total: number };
    /** 从画布选取图片输入 / AI 绘画节点填入镜头参考图（与精简生图点选共用画布光标） */
    storyboardCanvasPickTarget?: {
        boardNodeId: string;
        shotId: string;
        pickKind: 'ref' | 'startFrame' | 'endFrame';
    } | null;
    onStartStoryboardCanvasPick?: (
        boardNodeId: string,
        shotId: string,
        pickKind?: 'ref' | 'startFrame' | 'endFrame'
    ) => void;
    /** 与 AI 视频节点一致：@ 弹出「我的资产库」 */
    materialLibraryTree?: MaterialLibraryFolder | null;
    getMaterialLibraryPreviewUrl?: (
        asset: import('../../config/materialLibrary').MaterialLibraryAsset
    ) => Promise<string | null>;
}

/**
 * 分镜表级单活跃视频互斥总线：
 * 按 nodeId 维护当前唯一激活的 shotId；切换播放镜头时只通知同节点内的视频卡片，
 * 既保证单个分镜表最多只占 1 个硬件视频解码槽，又完全不触发父级 StoryboardNodeInline 重渲染。
 */
const activeStoryboardVideoByNode = new Map<string, string>();
const storyboardVideoListenersByNode = new Map<string, Set<() => void>>();

function setActiveStoryboardVideoShot(nodeId: string, shotId: string | null): void {
    const prev = activeStoryboardVideoByNode.get(nodeId) ?? null;
    if (prev === shotId) return;
    if (shotId) activeStoryboardVideoByNode.set(nodeId, shotId);
    else activeStoryboardVideoByNode.delete(nodeId);
    const set = storyboardVideoListenersByNode.get(nodeId);
    if (!set) return;
    set.forEach((cb) => {
        try { cb(); } catch { /* ignore */ }
    });
}

function useIsStoryboardVideoShotActive(nodeId: string, shotId: string): boolean {
    const [active, setActive] = useState(
        () => activeStoryboardVideoByNode.get(nodeId) === shotId,
    );
    useEffect(() => {
        const sync = () => setActive(activeStoryboardVideoByNode.get(nodeId) === shotId);
        sync();
        let set = storyboardVideoListenersByNode.get(nodeId);
        if (!set) {
            set = new Set();
            storyboardVideoListenersByNode.set(nodeId, set);
        }
        set.add(sync);
        return () => {
            const cur = storyboardVideoListenersByNode.get(nodeId);
            if (!cur) return;
            cur.delete(sync);
            if (cur.size === 0) storyboardVideoListenersByNode.delete(nodeId);
        };
    }, [nodeId, shotId]);
    return active;
}

/**
 * 分镜卡片按需视频播放器：
 * 避免单个分镜表 30~80 个镜头同时挂载 <video preload="metadata"> 打爆 Chromium 硬件视频解码槽与显存。
 * 未激活时仅渲染封面缩略图 + 播放按钮（0 个常驻视频解码器）；点击后激活真实 <video>，
 * 同一分镜表仅保留当前激活镜头解码器，切换或卸载时主动释放视频缓冲。
 */
const StoryboardLazyShotVideo = memo(function StoryboardLazyShotVideo({
    nodeId,
    shotId,
    videoUrl,
    posterUrl,
    isDark,
    onDoubleClick,
}: {
    nodeId: string;
    shotId: string;
    videoUrl: string;
    posterUrl?: string;
    isDark: boolean;
    onDoubleClick: (e: React.MouseEvent) => void;
}) {
    const active = useIsStoryboardVideoShotActive(nodeId, shotId);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    useEffect(() => {
        if (!active) return;
        return () => {
            const el = videoRef.current;
            if (!el) return;
            try {
                el.pause();
                el.removeAttribute('src');
                el.load();
            } catch {
                /* ignore */
            }
        };
    }, [active]);

    if (active) {
        return (
            <div className="w-full h-full relative" onDoubleClick={onDoubleClick}>
                <video
                    ref={videoRef}
                    src={videoUrl}
                    poster={posterUrl || undefined}
                    className="w-full h-full object-cover rounded"
                    controls
                    autoPlay
                    controlsList="nofullscreen"
                    disablePictureInPicture
                    onPlay={(e) => {
                        const video = e.currentTarget;
                        video.setAttribute('data-user-controlled', 'true');
                        video.setAttribute('data-user-playing', 'true');
                    }}
                    onPause={(e) => {
                        const video = e.currentTarget;
                        video.setAttribute('data-user-controlled', 'true');
                        video.setAttribute('data-user-playing', 'false');
                    }}
                    preload="metadata"
                    onMouseDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        return false;
                    }}
                />
            </div>
        );
    }

    return (
        <div
            className={`w-full h-full relative cursor-pointer select-none overflow-hidden rounded ${
                isDark ? 'bg-zinc-950' : 'bg-zinc-900'
            }`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
                e.stopPropagation();
                setActiveStoryboardVideoShot(nodeId, shotId);
            }}
            onDoubleClick={onDoubleClick}
        >
            {posterUrl ? (
                <img
                    src={posterUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
                />
            ) : (
                <div className="w-full h-full flex items-center justify-center text-zinc-500">
                    <Video size={22} />
                </div>
            )}
            <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/35 transition-colors">
                <span className="w-9 h-9 rounded-full bg-black/65 text-white flex items-center justify-center shadow-md backdrop-blur-sm">
                    <Play size={16} className="ml-0.5 fill-current" />
                </span>
            </div>
        </div>
    );
});

const StoryboardNodeInlineComponent: React.FC<StoryboardNodeInlineProps> = ({
    node,
    isDark,
    apiConfigs,
    getConnectedVideoAnalyzeNode,
    importShotsFromAnalysis,
    updateShot,
    generateSingleShot,
    deleteShot,
    addEmptyShot,
    setLightboxItem,
    setLightboxOpen,
    // 新增可选props，默认值处理
    nodes = [],
    connections = [],
    getConnectedInputImages,
    globalApiKey = '',
    dataVersion,
    generateFromScript,
    splitImageToShots,
    generateSequenceFromShot,
    updateNode,
    setNodes,
    setConnections,
    generateId,
    characterLibrary = [],
    klingSubjectLibrary = [],
    setKlingSubjectsOpen,
    onDownloadStoryboardVideos,
    isDownloading = false,
    downloadProgress = { current: 0, total: 0 },
    storyboardCanvasPickTarget = null,
    onStartStoryboardCanvasPick,
    materialLibraryTree = null,
    getMaterialLibraryPreviewUrl,
}) => {
    useUiLanguage();
    const shots = (node.settings?.shots as Array<Record<string, unknown>>) || [];

    const videoModelOptions = useMemo(() => {
        return apiConfigs.filter((c) => c.type === 'Video');
    }, [apiConfigs]);

    const assetAtMentionCategories = useMemo(
        () => getMaterialAtMentionCategoryNames(materialLibraryTree ?? null),
        [materialLibraryTree]
    );
    const materialAtMentionBase = useMemo(
        () =>
            collectMaterialAtMentionEntries(materialLibraryTree ?? null, {
                kinds: ['image', 'video'],
            }),
        [materialLibraryTree]
    );
    const [materialAtMentionThumbByPath, setMaterialAtMentionThumbByPath] = useState<Record<string, string>>({});
    useEffect(() => {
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
                        const url = await getMaterialLibraryPreviewUrl(entry.materialAsset);
                        if (url) next[entry.id] = url;
                    } catch {
                        /* ignore */
                    }
                })
            );
            if (!cancelled) setMaterialAtMentionThumbByPath(next);
        })();
        return () => {
            cancelled = true;
        };
    }, [getMaterialLibraryPreviewUrl, materialAtMentionBase]);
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
        [materialAtMentionBase, materialAtMentionThumbByPath]
    );
    const canvasAtMentionItems = useMemo<AssetAtMentionItem[]>(() => {
        const items: AssetAtMentionItem[] = [];
        for (const n of nodes) {
            if (n.type === 'input-image') {
                const fromContent = typeof n.content === 'string' ? n.content.trim() : '';
                const fromSettings = (n.settings as Record<string, unknown> | undefined)?.imageUrl;
                const imageUrl =
                    fromContent || (typeof fromSettings === 'string' ? fromSettings.trim() : '');
                if (!imageUrl) continue;
                items.push({
                    id: `canvas-${n.id}`,
                    name: n.nodeName || '画布图片',
                    category: '从画布上选择',
                    thumbnailUrl: imageUrl,
                    fromCanvas: true,
                    sourceCanvasNodeId: n.id,
                    canvasSourceNodeType: 'input-image',
                    canvasMediaKind: 'image',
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
    }, [nodes]);
    const mergedAtMentionItems = useMemo<AssetAtMentionItem[]>(
        () => [...canvasAtMentionItems, ...assetAtMentionItems],
        [canvasAtMentionItems, assetAtMentionItems]
    );

    const appendShotReferenceUrl = useCallback(
        (shotId: string, url: string, displayUrl?: string) => {
            const shot = shots.find((s) => s.id === shotId);
            if (!shot || !url.trim()) return;
            let current: string[] = [];
            let currentThumbs: string[] = getShotImageThumbUrls(shot);
            if (shot.image_urls && Array.isArray(shot.image_urls) && shot.image_urls.length > 0) {
                current = shot.image_urls as string[];
            } else if (shot.image_url && typeof shot.image_url === 'string') {
                current = [shot.image_url];
            }
            const maxRefs = getStoryboardShotMaxRefImages((shot.model as string) || undefined);
            if (current.includes(url) || current.length >= maxRefs) return;
            const paired = appendShotPairedImageArrays(
                current,
                currentThumbs,
                url,
                displayUrl,
                maxRefs
            );
            updateShot(node.id, shotId, paired);
        },
        [shots, node.id, updateShot]
    );

    const handleSelectAssetAtMentionForShot = useCallback(
        async (shotId: string, item: AssetAtMentionItem) => {
            if (item.fromCanvas && item.sourceCanvasNodeId) {
                const sourceNode = nodes.find((n) => n.id === item.sourceCanvasNodeId);
                let url = item.thumbnailUrl || '';
                let displayUrl: string | undefined;
                if (sourceNode) {
                    if (sourceNode.type === 'input-image') {
                        const { resolveInputImageUrlForDownstream } = await import(
                            '../../utils/globalOssMaterial'
                        );
                        url = resolveInputImageUrlForDownstream(sourceNode) || url;
                        if (isGlobalOssUploadEnabled()) {
                            displayUrl = getInputImageDisplayUrl(sourceNode) || undefined;
                        } else {
                            const fromContent =
                                typeof sourceNode.content === 'string' ? sourceNode.content.trim() : '';
                            displayUrl =
                                fromContent ||
                                (typeof (sourceNode.settings as Record<string, unknown> | undefined)
                                    ?.imageUrl === 'string'
                                    ? String(
                                          (sourceNode.settings as Record<string, unknown>).imageUrl
                                      ).trim()
                                    : '') ||
                                url;
                        }
                    } else if (sourceNode.type === 'gen-image' || sourceNode.type === 'gen-video') {
                        url = getGenImageVideoOutputUrlAndAssetId(sourceNode)?.url || url;
                        if (isGlobalOssUploadEnabled()) {
                            displayUrl = getGenNodeOssDisplayUrl(sourceNode) || undefined;
                        }
                    }
                }
                if (url) appendShotReferenceUrl(shotId, url, displayUrl);
                return;
            }
            const materialAsset = item.materialAsset;
            if (!materialAsset) return;
            const { resolveMaterialLibraryAssetForCanvas } = await import(
                '../../utils/materialLibraryCanvasResolve'
            );
            const resolved = await resolveMaterialLibraryAssetForCanvas(materialAsset);
            let finalUrl = resolved?.content || item.thumbnailUrl || '';
            if (!finalUrl && getMaterialLibraryPreviewUrl) {
                finalUrl = (await getMaterialLibraryPreviewUrl(materialAsset)) || '';
            }
            if (finalUrl) appendShotReferenceUrl(shotId, finalUrl);
        },
        [nodes, getMaterialLibraryPreviewUrl, appendShotReferenceUrl]
    );
    
    // 【新增】用于引用根元素，处理拖拽事件
    const containerRef = useRef<HTMLDivElement>(null);
    
    // 视图模式状态（列表/宫格/表格）
    const [viewMode, setViewMode] = useState<'list' | 'grid' | 'table'>('list');
    /** 镜头/批量设置等视频模型下拉（与视觉反推 ChatModelDropdown 同一套 Portal 样式） */
    const [activeDropdown, setActiveDropdown] = useState<VideoModelDropdownActive>(null);
    
    // 导入/导出功能
    const { exportStoryboardFile, importStoryboardFile } = useStoryboardExport();
    
    
    // 批量删除相关状态
    const [selectedShots, setSelectedShots] = useState<Set<string>>(new Set());
    const [showBatchDeleteModal, setShowBatchDeleteModal] = useState(false);
    const [deleteRange, setDeleteRange] = useState({ from: '', to: '' });
    // 批量下载视频状态
    const [isBatchDownloading, setIsBatchDownloading] = useState(false);
    // 批量添加提示词前缀
    const [showBatchPrefixModal, setShowBatchPrefixModal] = useState(false);
    const [batchPrefixInput, setBatchPrefixInput] = useState('');
    // 批量调整模型/比例/时长/分辨率
    const [showBatchSettingsModal, setShowBatchSettingsModal] = useState(false);
    const [batchModel, setBatchModel] = useState<string>('');
    const [batchRatio, setBatchRatio] = useState<string>('');
    const [batchDuration, setBatchDuration] = useState<string>('');
    const [batchResolution, setBatchResolution] = useState<string>('');
    
    
    // 图片拼接状态
    const [isStitching, setIsStitching] = useState(false);
    
    // 生成状态（用于显示加载提示）
    const [isGenerating, setIsGenerating] = useState(false);
    
    // 同步提示词节点Modal状态
    const [showSyncModal, setShowSyncModal] = useState(false);
    
    // 生成分镜序列Modal状态
    const [showGenerateSequenceModal, setShowGenerateSequenceModal] = useState(false);
    const [selectedShotForSequence, setSelectedShotForSequence] = useState<Record<string, unknown> | null>(null);
    const [selectedChatModelForSequence, setSelectedChatModelForSequence] = useState<string>('');
    const [sequenceCount, setSequenceCount] = useState<number>(4);
    const [isGeneratingSequence, setIsGeneratingSequence] = useState(false);
    
    // Wan 2.6 / Kling O1 弹窗状态（按镜头区分）
    const [klingSubjectShotId, setKlingSubjectShotId] = useState<string | null>(null);
    const [klingVideoShotId, setKlingVideoShotId] = useState<string | null>(null);
    const [klingImageShotId, setKlingImageShotId] = useState<string | null>(null);
    const [wan26AudioShotId, setWan26AudioShotId] = useState<string | null>(null);
    const [showWan26AudioSegmentSelector, setShowWan26AudioSegmentSelector] = useState(false);
    const [pendingWan26AudioFile, setPendingWan26AudioFile] = useState<File | null>(null);
    
    // 模型选择状态（用于从文本生成）- 默认使用第一个Chat模型
    const defaultChatModel = useMemo(() => {
        const chatModels = apiConfigs.filter(c => c.type === 'Chat');
        return chatModels.length > 0 ? (chatModels[0].modelName || chatModels[0].id) : 'gemini-3-pro-preview';
    }, [apiConfigs]);
    const [selectedChatModel, setSelectedChatModel] = useState<string>(() => {
        const chatModels = apiConfigs.filter(c => c.type === 'Chat');
        return chatModels.length > 0 ? (chatModels[0].modelName || chatModels[0].id) : 'gemini-3-pro-preview';
    });
    
    // 宫格布局状态
    const [gridLayout, setGridLayout] = useState<'original' | '3x3' | '4x4' | '5x5' | 'custom'>('original');
    const [customShotCount, setCustomShotCount] = useState<number>(10); // 自定义布局直接输入镜头数量
    
    // JSON Code显示状态
    const [showJsonCode, setShowJsonCode] = useState(false);
    const [jsonData, setJsonData] = useState<string | null>(null);
    
    // 【关键修复】从节点设置中读取JSON数据，确保连接后JSON数据仍然显示
    useEffect(() => {
        const savedJsonData = node.settings?.jsonData as string | undefined;
        if (savedJsonData) {
            setJsonData(savedJsonData);
        }
    }, [node.settings?.jsonData]);

    // 批量设置时，根据选择的模型计算可选的比例/时长/分辨率，与单个镜头逻辑保持一致
    const batchDurationOptions = useMemo(
        () => (batchModel && batchResolution ? getDurationsForModel(batchModel, batchResolution) : ['5s', '10s', '15s', '30s', '60s']),
        [batchModel, batchResolution]
    );
    const batchResolutionOptions = useMemo(
        () => (batchModel ? getResolutionsForModel(batchModel) : ['720P', '1080P', '4K']),
        [batchModel]
    );
    const batchRatioOptions = useMemo(() => {
        if (!batchModel) return ['16:9', '9:16', '1:1', '4:3', '3:4'];
        if (
            isGrokVideoUiModel(batchModel) ||
            isVeoVideoUiModel(batchModel) ||
            isWan30VideoFamily(batchModel) || batchModel === METASO_HAPPYWAN_MODEL.id
        ) {
            return getRatiosForModel(batchModel);
        }
        return ['16:9', '9:16', '1:1', '4:3', '3:4'];
    }, [batchModel]);

    // 执行批量设置模型/比例/时长/分辨率
    const handleApplyBatchSettings = useCallback(() => {
        if (!updateNode || !batchModel || !batchRatio || !batchDuration || !batchResolution || shots.length === 0) {
            setShowBatchSettingsModal(false);
            return;
        }
        const wanToggles = isWan30VideoFamily(batchModel)
            ? {
                  wanAudio: true,
                  promptExtend: false,
                  wanWatermark: false,
              }
            : {};
        const updatedShots = shots.map((shot) => ({
            ...shot,
            model: batchModel,
            ratio: batchRatio,
            duration: batchDuration,
            resolution: batchResolution,
            ...wanToggles,
        }));
        updateNode(node.id, {
            settings: {
                ...node.settings,
                shots: updatedShots,
            },
        });
        setShowBatchSettingsModal(false);
    }, [batchModel, batchRatio, batchDuration, batchResolution, shots, node, updateNode]);

    // ============================================
    // 连接节点检测逻辑 - 用于智能提示栏和互通功能
    // ============================================
    
    // 检测连接的文本节点（包括 text-node, custom-agent, novel-input）
    const connectedTextNode = useMemo(() => {
        // 添加保护性检查，确保 connections 和 nodes 存在
        if (!connections || !nodes || connections.length === 0) return null;
        
        const conn = connections.find(c => {
            if (c.to !== node.id) return false;
            const sourceNode = nodes.find(n => n.id === c.from);
            return sourceNode && (
                sourceNode.type === 'text-node' || 
                sourceNode.type === 'custom-agent' ||
                sourceNode.type === 'novel-input'
            );
        });
        return conn ? nodes.find(n => n.id === conn.from) || null : null;
    }, [connections, nodes, node.id, dataVersion]);

    // 检测连接的图片节点（包括 input-image, preview）
    const connectedImageNode = useMemo(() => {
        // 添加保护性检查，确保 connections 和 nodes 存在
        if (!connections || !nodes || connections.length === 0) return null;
        
        const conn = connections.find(c => {
            if (c.to !== node.id) return false;
            const sourceNode = nodes.find(n => n.id === c.from);
            return sourceNode && (
                sourceNode.type === 'input-image' || 
                sourceNode.type === 'preview'
            );
        });
        return conn ? nodes.find(n => n.id === conn.from) || null : null;
    }, [connections, nodes, node.id, dataVersion]);

    // 检测连接的视频分析节点（使用现有方法）
    const connectedVideoAnalyzeNode = useMemo(() => {
        return getConnectedVideoAnalyzeNode ? getConnectedVideoAnalyzeNode(node.id) : null;
    }, [getConnectedVideoAnalyzeNode, node.id, dataVersion]);

    // ============================================
    // 处理函数 - 用于智能提示栏
    // ============================================
    
    // 从文本生成分镜
    const handleGenerateFromText = useCallback(async () => {
        if (!connectedTextNode || !generateFromScript) {
            return;
        }

        // 从 nodes 数组中获取最新节点（确保获取最新内容）
        const nodeIdMap = new Map(nodes.map(n => [n.id, n]));
        const latestNode = nodeIdMap.get(connectedTextNode.id) || connectedTextNode;

        // 根据节点类型使用不同的内容提取策略（遵循现有系统逻辑）
        let scriptText = '';
        if (latestNode.type === 'custom-agent') {
            // Agent节点：从settings.outputContent读取
            scriptText = ((latestNode.settings?.outputContent as string) || '').trim();
        } else {
            // 文字节点：按优先级读取多个字段（settings.text → prompt → content）
            const textValue = (latestNode.settings?.text as string) || '';
            const promptValue = latestNode.prompt || '';
            const contentValue = latestNode.content || '';
            scriptText = (textValue || promptValue || contentValue).trim();
        }

        if (!scriptText) {
            alert(tUi("连接的文本节点没有内容"));
            return;
        }

        setIsGenerating(true);
        // 根据布局选择器计算布局参数
        let layoutParam: { rows: number; cols: number } | null = null;
        if (gridLayout !== 'original') {
            if (gridLayout === 'custom') {
                // 自定义布局：根据镜头数量计算最接近的网格布局
                const totalShots = customShotCount;
                const cols = Math.ceil(Math.sqrt(totalShots));
                const rows = Math.ceil(totalShots / cols);
                layoutParam = { rows, cols };
            } else {
                const [rows, cols] = gridLayout.split('x').map(Number);
                layoutParam = { rows, cols };
            }
        }

        setIsGenerating(true);
        try {
            const result = await generateFromScript(node.id, scriptText, layoutParam, selectedChatModel);
            // 生成成功后，保存JSON数据用于显示（result已经包含前缀）
            if (result && typeof result === 'object') {
                setJsonData(JSON.stringify(result, null, 2));
                setShowJsonCode(false); // 默认折叠，用户点击后展开
            }
        } catch (error) {
            console.error('[Storyboard] 从文本生成失败:', error);
            setJsonData(null); // 生成失败时清除JSON数据
            // 显示错误提示
            const errorMsg = error instanceof Error ? error.message : '生成失败，请检查网络连接或稍后重试';
            alert(tUi("从文本生成分镜失败: {0}", errorMsg));
        } finally {
            setIsGenerating(false);
        }
    }, [connectedTextNode, generateFromScript, node.id, nodes, gridLayout, customShotCount, selectedChatModel]);

    // 从图片拆解
    const handleSplitFromImage = useCallback(async () => {
        if (!connectedImageNode || !splitImageToShots) {
            return;
        }

        // 从 nodes 数组中获取最新节点（确保获取最新内容）
        const nodeIdMap = new Map(nodes.map(n => [n.id, n]));
        const latestNode = nodeIdMap.get(connectedImageNode.id) || connectedImageNode;

        // 根据节点类型获取图片（预览节点特殊处理）
        let imageUrl = '';
        if (latestNode.type === 'preview') {
            // 预览节点：优先使用selectedPreviewImage，其次是previewMjImages的第一张，最后是content
            imageUrl = (latestNode.selectedPreviewImage as string) || 
                      ((latestNode.previewMjImages as string[])?.[0]) || 
                      (latestNode.content as string) || '';
        } else {
            // 其他图片节点：使用content
            imageUrl = (latestNode.content as string) || '';
        }

        if (!imageUrl) {
            alert(tUi("连接的图片节点没有图片"));
            return;
        }

        // 根据布局选择器计算布局参数
        let layoutParam: { rows: number; cols: number };
        if (gridLayout === 'custom') {
            // 自定义布局：根据镜头数量计算最接近的网格布局
            const totalShots = customShotCount;
            const cols = Math.ceil(Math.sqrt(totalShots));
            const rows = Math.ceil(totalShots / cols);
            layoutParam = { rows, cols };
        } else if (gridLayout === 'original') {
            layoutParam = { rows: 3, cols: 3 }; // 默认3x3
        } else {
            const [rows, cols] = gridLayout.split('x').map(Number);
            layoutParam = { rows, cols };
        }

        setIsGenerating(true);
        try {
            await splitImageToShots(node.id, imageUrl, layoutParam);
        } catch (error) {
            console.error('[Storyboard] 图片拆解失败:', error);
        } finally {
            setIsGenerating(false);
        }
    }, [connectedImageNode, splitImageToShots, node.id, nodes, gridLayout, customShotCount]);

    // 导入视频分析结果（使用现有方法）
    const handleImportFromAnalysis = useCallback(() => {
        importShotsFromAnalysis(node.id);
    }, [importShotsFromAnalysis, node.id]);


    // 批量删除功能
    const handleBatchDelete = useCallback((range?: { from: string; to: string }) => {
        if (range) {
            // 范围删除
            const from = parseInt(range.from);
            const to = parseInt(range.to);
            if (isNaN(from) || isNaN(to) || from < 1 || to < from || to > shots.length) {
                alert(tUi("请输入有效的镜号范围"));
                return;
            }
            
            const shotsToDelete = shots.filter(shot => {
                const index = shot.scene_index as number;
                return index >= from && index <= to;
            });
            
            if (shotsToDelete.length === 0) {
                alert(tUi("没有找到要删除的镜头"));
                return;
            }
            
            if (window.confirm(tUi("确定要删除镜号 {0} 到 {1} 的 {2} 个镜头吗？", from, to, shotsToDelete.length))) {
                shotsToDelete.forEach(shot => deleteShot(node.id, shot.id as string));
                setDeleteRange({ from: '', to: '' });
            }
        } else {
            // 选中删除
            if (selectedShots.size === 0) {
                alert(tUi("请先选择要删除的镜头"));
                return;
            }
            
            if (window.confirm(tUi("确定要删除选中的 {0} 个镜头吗？", selectedShots.size))) {
                selectedShots.forEach(shotId => deleteShot(node.id, shotId));
                setSelectedShots(new Set());
            }
        }
        setShowBatchDeleteModal(false);
    }, [shots, selectedShots, deleteShot, node.id]);

    // 批量下载视频：优先走全局下载（与工具栏一致：提示、进度、指定目录），否则本地触发下载
    const handleBatchDownloadVideos = useCallback(async (selectedIds?: Set<string>) => {
        const list = selectedIds
            ? shots.filter(s => selectedIds.has(s.id as string) && (s.video_url as string))
            : shots.filter(s => (s.video_url as string));
        if (list.length === 0) {
            alert(selectedIds ? tUi("选中的镜头中没有已生成的视频") : tUi("当前分镜表没有已生成的视频"));
            return;
        }
        const items = list.map((shot, i) => {
            const sceneIndex = (shot.scene_index as number) ?? i + 1;
            const safeName = String((shot.description as string) || shot.prompt || '')
                .replace(/[/\\?*:"<>|]/g, '_')
                .slice(0, 40) || `镜头${sceneIndex}`;
            return {
                url: shot.video_url as string,
                name: `分镜_${sceneIndex}_${safeName}.mp4`
            };
        });

        if (onDownloadStoryboardVideos) {
            await onDownloadStoryboardVideos(items);
            return;
        }

        setIsBatchDownloading(true);
        const getBlob = async (url: string): Promise<Blob> => {
            if (url.startsWith('blob:') || url.startsWith('data:')) {
                const res = await fetch(url);
                return res.blob();
            }
            if (typeof window !== 'undefined' && '__TAURI__' in window) {
                try {
                    const { downloadWithFallback } = await import('../../utils/tauriDownloader');
                    return await downloadWithFallback(url, 120000);
                } catch {
                    const res = await fetch(url);
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    return res.blob();
                }
            }
            const res = await fetch(url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.blob();
        };
        const triggerDownload = (blob: Blob, filename: string) => {
            const u = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = u;
            a.download = filename;
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(u);
        };
        for (let i = 0; i < list.length; i++) {
            const shot = list[i];
            const url = shot.video_url as string;
            const filename = items[i].name;
            try {
                const blob = await getBlob(url);
                const mime = blob.type || 'video/mp4';
                const finalBlob = blob.type ? blob : new Blob([await blob.arrayBuffer()], { type: mime });
                triggerDownload(finalBlob, filename);
            } catch (e) {
                console.error('[Storyboard] 下载视频失败:', url, e);
            }
            if (i < list.length - 1) {
                await new Promise(r => setTimeout(r, 400));
            }
        }
        setIsBatchDownloading(false);
    }, [shots, onDownloadStoryboardVideos]);

    // 下载中状态：走全局下载时用 props，否则用本地状态
    const effectiveDownloading = onDownloadStoryboardVideos ? isDownloading : isBatchDownloading;

    // 批量在画面描述/提示词前添加前缀
    const handleApplyBatchPrefix = useCallback(() => {
        const prefix = batchPrefixInput.trim();
        if (!prefix) return;
        shots.forEach(shot => {
            const currentPrompt = (shot.prompt as string) || '';
            const currentDescZh = (shot.description_zh as string) || '';
            const currentDesc = (shot.description as string) || '';
            const currentDescEn = (shot.description_en as string) || '';
            updateShot(node.id, shot.id as string, {
                prompt: prefix + currentPrompt,
                description_zh: prefix + currentDescZh,
                description: prefix + currentDesc,
                ...(currentDescEn ? { description_en: prefix + currentDescEn } : {})
            });
        });
        setBatchPrefixInput('');
        setShowBatchPrefixModal(false);
    }, [batchPrefixInput, shots, updateShot, node.id]);

    // 获取图片数组（支持向后兼容）
    const getImageUrls = useCallback((shot: Record<string, unknown>): string[] => getShotImageUrls(shot), []);

    // 一键生成：对当前分镜表内所有可生成的镜头依次调用生成（有提示词或图片且未在生成中）
    const handleOneClickGenerate = useCallback(() => {
        const canGenerate = (s: Record<string, unknown>) =>
            (s.status as string) !== 'generating' &&
            ((s.prompt as string)?.trim() || getImageUrls(s).length > 0);
        const list = shots.filter(canGenerate);
        if (list.length === 0) {
            alert(tUi("当前没有可生成的镜头（请确保镜头有画面描述/提示词或至少一张参考图，且未在生成中）"));
            return;
        }
        list.forEach((shot, i) => {
            setTimeout(() => {
                generateSingleShot(node.id, shot);
            }, i * 400);
        });
    }, [shots, getImageUrls, generateSingleShot, node.id]);

    // 发送单镜头到画布：创建 gen-video（命名：分镜节点名_镜头01），不创建连接线；多图上限与 AI 视频节点一致
    const handleSendShotToGenVideo = useCallback((shot: Record<string, unknown>, idx: number) => {
        if (!setNodes || !generateId) return;
        const baseName = (node.nodeName as string) || '分镜节点';
        const suffix = `_镜头${String(idx + 1).padStart(2, '0')}`;
        const prompt = (shot.prompt as string) || (shot.description as string) || '';
        const model = (shot.model as string) || 'sora-2';
        const ratio = (shot.ratio as string) || (shot.aspect_ratio as string) || '16:9';
        const duration = (shot.duration as string) || '15s';
        const resolution = (shot.resolution as string) || '1080P';
        const genVideoNodeName = `${baseName}${suffix}`;
        const genVideoId = generateId();
        const enableFrames = !!(shot.enableFrames as boolean);
        const extraShotSettings: Record<string, unknown> = {};
        if (shot.wanAudio !== undefined) extraShotSettings.wanAudio = shot.wanAudio;
        if (shot.promptExtend !== undefined) extraShotSettings.promptExtend = shot.promptExtend;
        if (shot.wanWatermark !== undefined) extraShotSettings.wanWatermark = shot.wanWatermark;
        const defaultSettings: Record<string, unknown> = { model, ratio, duration, resolution, ...extraShotSettings };
        if (enableFrames && supportsStartEndFrames(model)) {
            defaultSettings.veoFramesMode = true;
        }
        const gap = 80;
        const inputImageWidth = 260;

        // 收集所有图片输入：显式首尾帧优先，否则用 image_urls 推断（enableFrames 或 2 张图时识别为首尾帧）
        const metasoHappyWan = model === METASO_HAPPYWAN_MODEL.id;
        const useExplicitFrames = !metasoHappyWan || enableFrames;
        const explicitStart = useExplicitFrames ? (shot.startFrame as string) || '' : '';
        const explicitEnd = useExplicitFrames ? (shot.endFrame as string) || '' : '';
        const imageUrls = metasoHappyWan && (explicitStart || explicitEnd) ? [] : getImageUrls(shot);
        const hasStartEnd = supportsStartEndFrames(model);
        const useFramesFromUrls = hasStartEnd && (enableFrames || (!metasoHappyWan && imageUrls.length >= 2));

        type ImageInput = { url: string; inputType: 'default' | 'veo_start' | 'veo_end'; label: string };
        const inputs: ImageInput[] = [];
        if (explicitStart) inputs.push({ url: explicitStart, inputType: 'veo_start', label: '首帧' });
        if (explicitEnd) inputs.push({ url: explicitEnd, inputType: 'veo_end', label: '尾帧' });
        if (imageUrls.length > 0) {
            if (explicitStart || explicitEnd) {
                if (imageUrls[0]) inputs.unshift({ url: imageUrls[0], inputType: 'default', label: '主图' });
            } else if (useFramesFromUrls && imageUrls.length >= 2) {
                if (imageUrls.length === 2) {
                    inputs.push({ url: imageUrls[0], inputType: 'veo_start', label: '首帧' });
                    inputs.push({ url: imageUrls[1], inputType: 'veo_end', label: '尾帧' });
                } else {
                    inputs.push({ url: imageUrls[0], inputType: 'default', label: '主图' });
                    inputs.push({ url: imageUrls[1], inputType: 'veo_start', label: '首帧' });
                    inputs.push({ url: imageUrls[2], inputType: 'veo_end', label: '尾帧' });
                }
            } else {
                imageUrls
                    .slice(0, getStoryboardShotMaxRefImages(model))
                    .forEach((url, i) =>
                        inputs.push({ url, inputType: 'default', label: i === 0 ? '图' : `图${i + 1}` })
                    );
            }
        }

        const baseX = node.x + (node.width ?? 600) + gap;
        const totalImgWidth = inputs.length * inputImageWidth + (inputs.length - 1) * gap;
        const genVideoX = baseX + (inputs.length > 0 ? totalImgWidth + gap : 0);

        const ids: { id: string; inputType: ImageInput['inputType'] }[] = inputs.map(inp => ({
            id: generateId(),
            inputType: inp.inputType,
        }));

        setNodes(prev => {
            const genNode = createNode(genVideoId, 'gen-video', genVideoX, node.y, genVideoNodeName, defaultSettings, prev);
            const toAdd: CanvasNode[] = [{ ...genNode, prompt }];
            inputs.forEach((inp, i) => {
                const imgNode = createNode(ids[i].id, 'input-image', baseX + i * (inputImageWidth + gap), node.y, `${baseName}${suffix}_${inp.label}`, undefined, prev);
                toAdd.push({ ...imgNode, content: inp.url });
            });
            return [...prev, ...toAdd];
        });
        if (inputs.length > 0 && setConnections) {
            const conns = inputs.map((_, i) => ({ id: generateId(), from: ids[i].id, to: genVideoId, inputType: ids[i].inputType === 'default' ? undefined : ids[i].inputType }));
            setConnections(prev => [...prev, ...conns]);
        }
    }, [node.x, node.y, node.width, node.nodeName, setNodes, setConnections, generateId, getImageUrls]);

    // 打开生成分镜序列Modal
    const handleOpenGenerateSequenceModal = useCallback((shot: Record<string, unknown>) => {
        const imageUrls = getImageUrls(shot);
        if (imageUrls.length === 0) {
            return;
        }
        
        const shotPrompt = (shot.prompt as string) || (shot.description as string) || '';
        if (!shotPrompt.trim()) {
            alert(tUi("镜头没有提示词，无法生成分镜序列"));
            return;
        }
        
        // 设置选中的镜头和默认模型
        setSelectedShotForSequence(shot);
        const chatModels = apiConfigs.filter(c => c.type === 'Chat');
        if (chatModels.length > 0) {
            setSelectedChatModelForSequence(chatModels[0].modelName || chatModels[0].id);
        }
        setSequenceCount(4);
        setShowGenerateSequenceModal(true);
    }, [apiConfigs, setLightboxItem, setLightboxOpen]);
    
    // 确认生成分镜序列
    const handleConfirmGenerateSequence = useCallback(async () => {
        if (!selectedShotForSequence || !setNodes || !generateId) {
            return;
        }
        
        const shotPrompt = (selectedShotForSequence.prompt as string) || (selectedShotForSequence.description as string) || '';
        if (!shotPrompt.trim()) {
            alert(tUi("镜头没有提示词，无法生成分镜序列"));
            return;
        }
        
        // 获取Chat模型配置
        const chatModels = apiConfigs.filter(c => c.type === 'Chat');
        if (chatModels.length === 0) {
            alert(tUi("请先配置 Chat API"));
            return;
        }
        
        const modelConfig = chatModels.find(c => 
            (c.modelName || c.id) === selectedChatModelForSequence
        ) || chatModels[0];
        
        const apiKey = resolveModelConfigApiKey(modelConfig, globalApiKey);
        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }
        
        const baseUrl = (modelConfig.url || 'https://linyunai.net').replace(/\/+$/, '');
        
        setIsGeneratingSequence(true);
        setShowGenerateSequenceModal(false);
        
        // 保存shotId，避免闭包问题
        const shotId = selectedShotForSequence.id as string;
        
        // 更新当前镜头状态为生成中
        if (shotId) {
            updateShot(node.id, shotId, { 
                status: 'generating',
                generatingProgress: 10 
            });
        }
        
        // 模拟进度更新
        let currentProgress = 10;
        const progressInterval = setInterval(() => {
            if (shotId) {
                currentProgress += 10;
                if (currentProgress < 90) {
                    updateShot(node.id, shotId, { 
                        generatingProgress: currentProgress 
                    });
                }
            }
        }, 500);
        
        try {
            // 使用Chat大模型推导AI绘画节点的提示词
            const systemPrompt = `你是一个专业的AI绘画提示词生成专家。基于用户提供的分镜提示词，生成${sequenceCount}个连贯的、适合AI绘画的提示词。

要求：
1. 每个提示词应该基于原始分镜提示词进行扩展和变化
2. ${sequenceCount}个提示词应该保持视觉连贯性和故事性
3. 可以是同一场景的不同角度、不同景别，或者时间上的延续
4. 每个提示词要简洁、清晰、突出视觉重点
5. 使用英文，符合AI绘画模型的提示词格式

请以JSON格式返回，格式如下：
{
  "prompts": [
    "第一个AI绘画提示词",
    "第二个AI绘画提示词",
    ...
  ]
}`;

            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model: modelConfig.modelName || 'gemini-3-pro-preview',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: `原始分镜提示词：\n${shotPrompt}\n\n请基于此提示词生成${sequenceCount}个连贯的AI绘画提示词。` }
                    ],
                    max_tokens: 2000,
                    temperature: 0.7,
                    stream: false
                })
            });

            if (!response.ok) {
                throw new Error(`API请求失败: ${response.status}`);
            }

            const result = await response.json();
            const content = result.choices?.[0]?.message?.content || 
                           result.data?.choices?.[0]?.message?.content ||
                           result.content || '';

            // 提取JSON
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('未找到JSON格式的数据');
            }

            const jsonData = JSON.parse(jsonMatch[0]);
            const prompts = jsonData.prompts || [];

            if (prompts.length !== sequenceCount) {
                throw new Error(`期望${sequenceCount}个提示词，但得到${prompts.length}个`);
            }

            // 创建AI绘画节点，从上到下排列
            const nodeWidth = 360;
            const nodeHeight = 340;
            const gap = 20;
            const startX = node.x + node.width + 100;
            const startY = node.y;

            const newNodes: CanvasNode[] = [];
            prompts.forEach((prompt: string, index: number) => {
                const newNode = createNode(
                    generateId(),
                    'gen-image',
                    startX,
                    startY + index * (nodeHeight + gap),
                    undefined, // 使用自动编号
                    {
                        model: 'qwen-image-edit', // 默认模型
                        ratio: '16:9',
                        resolution: '1K',
                        batchCount: 1
                    },
                    [...nodes, ...newNodes] // 传递现有节点 + 已创建的新节点，用于自动编号
                );
                newNode.prompt = prompt;
                newNodes.push(newNode);
            });

            // 批量添加节点
            setNodes(prev => [...prev, ...newNodes]);
            
            // 清理进度更新定时器
            clearInterval(progressInterval);
            
            // 更新当前镜头状态为完成
            if (shotId) {
                updateShot(node.id, shotId, { 
                    status: 'draft',
                    generatingProgress: 100 
                });
                // 延迟清除进度条
                setTimeout(() => {
                    updateShot(node.id, shotId, { 
                        generatingProgress: 0 
                    });
                }, 1000);
            }
            
            alert(tUi("成功创建 {0} 个AI绘画节点", newNodes.length));
        } catch (error) {
            console.error('[Storyboard] 生成AI绘画节点失败:', error);
            const errorMsg = error instanceof Error ? error.message : '生成失败';
            
            // 清理进度更新定时器
            clearInterval(progressInterval);
            
            // 更新当前镜头状态为失败
            if (shotId) {
                updateShot(node.id, shotId, { 
                    status: 'draft',
                    generatingProgress: 0 
                });
            }
            
            alert(tUi(formatGenerationFailureAlert(errorMsg)));
        } finally {
            setIsGeneratingSequence(false);
            setSelectedShotForSequence(null);
        }
    }, [selectedShotForSequence, selectedChatModelForSequence, sequenceCount, node, apiConfigs, globalApiKey, setNodes, generateId, updateShot]);
    
    // 宫格视图点击镜头：如果有图，打开生成分镜序列Modal
    const handleGridShotClick = useCallback((shot: Record<string, unknown>) => {
        handleOpenGenerateSequenceModal(shot);
    }, [handleOpenGenerateSequenceModal]);
    
    // 旧版handleGridShotClick（已废弃，保留以防万一）
    const handleGridShotClickOld = useCallback(async (shot: Record<string, unknown>) => {
        // 只有有图才触发
        const imageUrls = getImageUrls(shot);
        if (imageUrls.length === 0) {
            return;
        }
        
        if (!setNodes || !generateId) {
            alert(tUi("创建节点功能不可用"));
            return;
        }
        
        const shotPrompt = (shot.prompt as string) || (shot.description as string) || '';
        if (!shotPrompt.trim()) {
            alert(tUi("镜头没有提示词，无法生成AI绘画节点"));
            return;
        }
        
        // 获取Chat模型配置
        const chatModels = apiConfigs.filter(c => c.type === 'Chat');
        if (chatModels.length === 0) {
            alert(tUi("请先配置 Chat API"));
            return;
        }
        
        const modelConfig = chatModels[0];
        const apiKey = resolveModelConfigApiKey(modelConfig, globalApiKey);
        if (!apiKey) {
            alert(tUi("请先配置 API Key"));
            return;
        }
        
        const baseUrl = (modelConfig.url || 'https://linyunai.net').replace(/\/+$/, '');
        
        try {
            // 使用Chat大模型推导4个AI绘画节点的提示词
            const systemPrompt = `你是一个专业的AI绘画提示词生成专家。基于用户提供的分镜提示词，生成4个连贯的、适合AI绘画的提示词。

要求：
1. 每个提示词应该基于原始分镜提示词进行扩展和变化
2. 4个提示词应该保持视觉连贯性和故事性
3. 可以是同一场景的不同角度、不同景别，或者时间上的延续
4. 每个提示词要简洁、清晰、突出视觉重点
5. 使用英文，符合AI绘画模型的提示词格式

请以JSON格式返回，格式如下：
{
  "prompts": [
    "第一个AI绘画提示词",
    "第二个AI绘画提示词",
    "第三个AI绘画提示词",
    "第四个AI绘画提示词"
  ]
}`;

            const response = await fetch(`${baseUrl}/v1/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model: modelConfig.modelName || 'gemini-3-pro-preview',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: `原始分镜提示词：\n${shotPrompt}\n\n请基于此提示词生成4个连贯的AI绘画提示词。` }
                    ],
                    max_tokens: 2000,
                    temperature: 0.7,
                    stream: false
                })
            });

            if (!response.ok) {
                throw new Error(`API请求失败: ${response.status}`);
            }

            const result = await response.json();
            const content = result.choices?.[0]?.message?.content || 
                           result.data?.choices?.[0]?.message?.content ||
                           result.content || '';

            // 提取JSON
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (!jsonMatch) {
                throw new Error('未找到JSON格式的数据');
            }

            const jsonData = JSON.parse(jsonMatch[0]);
            const prompts = jsonData.prompts || [];

            if (prompts.length !== 4) {
                throw new Error(`期望4个提示词，但得到${prompts.length}个`);
            }

            // 创建4个AI绘画节点，从上到下排列
            const nodeWidth = 360;
            const nodeHeight = 340;
            const gap = 20;
            const startX = node.x + node.width + 100;
            const startY = node.y;

            const newNodes: CanvasNode[] = [];
            prompts.forEach((prompt: string, index: number) => {
                const newNode = createNode(
                    generateId(),
                    'gen-image',
                    startX,
                    startY + index * (nodeHeight + gap),
                    undefined, // 使用自动编号
                    {
                        model: 'qwen-image-edit', // 默认模型
                        ratio: '16:9',
                        resolution: '1K',
                        batchCount: 1
                    },
                    [...nodes, ...newNodes] // 传递现有节点 + 已创建的新节点，用于自动编号
                );
                newNode.prompt = prompt;
                newNodes.push(newNode);
            });

            // 批量添加节点
            setNodes(prev => [...prev, ...newNodes]);
            
            alert(tUi("成功创建 {0} 个AI绘画节点", newNodes.length));
        } catch (error) {
            console.error('[Storyboard] 生成AI绘画节点失败:', error);
            const errorMsg = error instanceof Error ? error.message : '生成失败';
            alert(tUi(formatGenerationFailureAlert(errorMsg)));
        }
    }, [node, apiConfigs, globalApiKey, setNodes, generateId, setLightboxItem, setLightboxOpen]);

    // 同步提示词节点：从其他分镜节点同步所有镜头信息
    const handleSyncFromStoryboardNode = useCallback(() => {
        // 获取所有分镜节点（排除当前节点）
        const otherStoryboardNodes = nodes.filter(n => 
            n.type === 'storyboard-node' && n.id !== node.id
        );
        
        if (otherStoryboardNodes.length === 0) {
            alert(tUi("画布中没有其他分镜节点"));
            return;
        }
        
        // 打开Modal
        setShowSyncModal(true);
    }, [nodes, node]);
    
    // 执行同步操作
    const handleConfirmSync = useCallback((selectedNodeId: string) => {
        if (!updateNode || !generateId) {
            alert(tUi("更新功能不可用"));
            return;
        }
        
        const selectedNode = nodes.find(n => n.id === selectedNodeId);
        if (!selectedNode || selectedNode.type !== 'storyboard-node') {
            alert(tUi("选中的节点无效"));
            return;
        }
        
        const selectedShots = (selectedNode.settings?.shots as Array<Record<string, unknown>>) || [];
        
        if (selectedShots.length === 0) {
            alert(tUi("选中的分镜节点没有镜头"));
            setShowSyncModal(false);
            return;
        }
        
        // 同步所有镜头信息到当前节点 - 在原镜头上填充，而不是追加
        const currentShots = (node.settings?.shots as Array<Record<string, unknown>>) || [];
        
        if (currentShots.length === 0) {
            // 如果当前没有镜头，则添加所有同步的镜头
            const syncedShots = selectedShots.map((shot, idx) => ({
                ...shot,
                id: generateId(),
                scene_index: idx + 1
            }));
            
            updateNode(node.id, {
                settings: {
                    ...node.settings,
                    shots: syncedShots
                }
            });
            
            setShowSyncModal(false);
            alert(tUi("成功同步 {0} 个镜头到当前分镜表", selectedShots.length));
            return;
        }
        
        // 在原镜头上填充：更新现有镜头，保持原有ID和scene_index
        const updatedShots = currentShots.map((currentShot, idx) => {
            if (idx < selectedShots.length) {
                // 如果同步的镜头数量足够，更新当前镜头
                const syncedShot = selectedShots[idx];
                // 获取图片数组（支持向后兼容）
                const getImageUrls = (shot: Record<string, unknown>): string[] => {
                    if (shot.image_urls && Array.isArray(shot.image_urls) && shot.image_urls.length > 0) {
                        return shot.image_urls as string[];
                    }
                    if (shot.image_url && typeof shot.image_url === 'string') {
                        return [shot.image_url];
                    }
                    return [];
                };
                
                const syncedUrls = getImageUrls(syncedShot);
                const currentUrls = getImageUrls(currentShot);
                const finalUrls = syncedUrls.length > 0 ? syncedUrls : currentUrls;

                return {
                    ...currentShot, // 保留原有ID、scene_index等
                    // 更新提示词、描述、图片等关键信息
                    prompt: syncedShot.prompt || syncedShot.description || currentShot.prompt || '',
                    description: syncedShot.description || syncedShot.prompt || currentShot.description || '',
                    description_zh: syncedShot.description_zh || syncedShot.description || currentShot.description_zh || '',
                    description_en: syncedShot.description_en || syncedShot.prompt || currentShot.description_en || '',
                    image_url: finalUrls[0] || '', // 向后兼容
                    image_urls: finalUrls, // 多图支持
                    camera: syncedShot.camera || currentShot.camera || '',
                    tags: syncedShot.tags || currentShot.tags || [],
                    // 保留其他原有设置
                    model: syncedShot.model || currentShot.model || 'sora-2',
                    ratio: syncedShot.ratio || currentShot.ratio || '16:9',
                    duration: syncedShot.duration || currentShot.duration || '15s',
                    resolution: syncedShot.resolution || currentShot.resolution || '1080P'
                };
            } else {
                // 如果同步的镜头数量不足，保留原镜头不变
                return currentShot;
            }
        });
        
        // 如果同步的镜头数量超过当前镜头数量，添加剩余的镜头
        if (selectedShots.length > currentShots.length) {
            const additionalShots = selectedShots.slice(currentShots.length).map((shot, idx) => ({
                ...shot,
                id: generateId(),
                scene_index: currentShots.length + idx + 1
            }));
            updatedShots.push(...additionalShots);
        }
        
        // 批量更新节点设置
        updateNode(node.id, {
            settings: {
                ...node.settings,
                shots: updatedShots
            }
        });
        
        setShowSyncModal(false);
        const updatedCount = Math.min(currentShots.length, selectedShots.length);
        const addedCount = Math.max(0, selectedShots.length - currentShots.length);
        if (addedCount > 0) {
            alert(tUi("成功同步 {0} 个现有镜头，并添加 {1} 个新镜头", updatedCount, addedCount));
        } else {
            alert(tUi("成功同步 {0} 个现有镜头", updatedCount));
        }
    }, [nodes, node, updateNode, generateId]);

    // 【新增】使用原生DOM事件处理拖拽，在捕获阶段拦截
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const handleDrop = (e: DragEvent) => {
            const jsonData = e.dataTransfer?.getData('application/json');
            if (!jsonData) return;
            
            try {
                const dragData = JSON.parse(jsonData);
                if (dragData.type === 'history-item' && dragData.item) {
                    const historyItem = dragData.item;
                    
                    // 只处理图片类型
                    if (historyItem.type === 'image' && historyItem.url) {
                        e.preventDefault();
                        e.stopPropagation();
                        
                        console.log('[StoryboardNode] 从历史记录拖拽图片到分镜表（原生事件）:', historyItem);
                        
                        // 【新增】检测拖拽目标是否是某个镜头
                        const target = e.target as HTMLElement;
                        
                        // 向上查找，看是否在某个镜头元素内
                        let shotElement = target.closest('[data-shot-id]') as HTMLElement;
                        
                        if (shotElement) {
                            // 拖拽到已有镜头上，添加图片到该镜头
                            const shotId = shotElement.getAttribute('data-shot-id');
                            console.log('[StoryboardNode] 拖拽到镜头上，shotId:', shotId);
                            
                            if (shotId && updateShot) {
                                const targetShot = shots.find(s => s.id === shotId);
                                if (targetShot) {
                                    const currentUrls = (targetShot.image_urls as string[]) || 
                                                       (targetShot.image_url ? [targetShot.image_url as string] : []);
                                    const newUrls = [...currentUrls, historyItem.url];
                                    const finalUrls = newUrls.slice(
                                        0,
                                        getStoryboardShotMaxRefImages((targetShot.model as string) || undefined)
                                    );
                                    
                                    updateShot(node.id, shotId, {
                                        image_urls: finalUrls,
                                        image_url: finalUrls[0] || ''
                                    });
                                    
                                    console.log('[StoryboardNode] 已添加图片到镜头:', shotId);
                                }
                            }
                        } else {
                            // 拖拽到空白区域，创建新镜头
                            console.log('[StoryboardNode] 拖拽到空白区域，创建新镜头');
                            
                            const newShot = {
                                id: generateId?.() || `shot-${Date.now()}`,
                                scene_index: shots.length + 1,
                                shot_type: 'Medium Shot',
                                camera_movement: 'Static',
                                description: historyItem.prompt || '从历史记录添加',
                                image_url: historyItem.url,
                                image_urls: [historyItem.url],
                                video_url: '',
                                status: 'idle'
                            };
                            
                            const updatedShots = [...shots, newShot];
                            
                            if (updateNode) {
                                updateNode(node.id, {
                                    settings: {
                                        ...node.settings,
                                        shots: updatedShots
                                    }
                                });
                            }
                        }
                    }
                }
            } catch (error) {
                console.error('[StoryboardNode] 原生事件处理失败:', error);
            }
        };

        const handleDragOver = (e: DragEvent) => {
            // 检查是否是历史记录拖拽
            const types = e.dataTransfer?.types || [];
            if (types.includes('application/json')) {
                e.preventDefault(); // 允许拖放
                e.stopPropagation(); // 阻止事件冒泡到画布
            }
        };

        // 使用捕获阶段，优先于画布的事件处理
        container.addEventListener('drop', handleDrop, true);
        container.addEventListener('dragover', handleDragOver, true);

        return () => {
            container.removeEventListener('drop', handleDrop, true);
            container.removeEventListener('dragover', handleDragOver, true);
        };
    }, [shots, node, updateNode, updateShot, generateId]);

    // 【修复】只要设置了klingSubjectShotId就显示面板，即使没有主体库也显示提示信息
    const showKlingPanelArea = !!(klingSubjectShotId || klingVideoShotId || klingImageShotId);

    const hairlineClass = isDark ? 'border-white/[0.07]' : 'border-zinc-200/80';
    const segTrackClass = isDark ? 'bg-white/[0.05]' : 'bg-zinc-100';
    const segActiveClass = isDark ? 'bg-white/[0.14] text-zinc-100' : 'bg-white text-zinc-900 shadow-sm';
    const segIdleClass = isDark ? 'text-zinc-400 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800';
    const ghostActionClass = isDark
        ? 'text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100'
        : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800';
    const subtleCtaClass = isDark
        ? 'bg-white/[0.1] hover:bg-white/[0.16] text-zinc-100'
        : 'bg-zinc-900 hover:bg-black text-white';

    return (
        <div
            data-storyboard-ui
            className="flex h-full w-full rounded-2xl overflow-hidden pointer-events-auto transition-colors storyboard-container"
        >
            {/* 分镜表主内容区 */}
            <div
                ref={containerRef}
                className="flex flex-col h-full min-w-0 flex-1 overflow-hidden"
            >
            {/* Header 顶栏：极简标题 + 轻量快捷操作 + 统一视图分段切换 */}
            <div className={`px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0 ${hairlineClass}`}>
                <div className="flex items-center gap-2 min-w-0">
                    <span className={`text-[12px] font-medium whitespace-nowrap ${
                        isDark ? 'text-zinc-300' : 'text-zinc-700'
                    }`}>
                        {tUi("分镜表")}
                    </span>
                    {shots.length > 0 && (
                        <span className={`text-[11px] tabular-nums whitespace-nowrap ${
                            isDark ? 'text-zinc-500' : 'text-zinc-400'
                        }`}>
                            {shots.length} {tUi("镜")}
                        </span>
                    )}
                    {/* 导入/导出按钮 - 已隐藏 */}
                    {/* {shots.length > 0 && (
                        <div className="flex gap-1">
                            <button
                                onClick={async () => {
                                    try {
                                        const success = await exportStoryboardFile(node);
                                        if (success) {
                                            alert('导出成功！文件包含所有图片数据。');
                                        }
                                    } catch (error) {
                                        console.error('[Export] 导出失败:', error);
                                        alert(`导出失败: ${error instanceof Error ? error.message : '未知错误'}`);
                                    }
                                }}
                                className={`px-2 py-1 rounded text-xs transition-colors flex items-center gap-1 ${
                                    isDark 
                                        ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-300' 
                                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                title="导出文件（包含图片）"
                            >
                                <Download size={12} />
                                导出
                            </button>
                            <label
                                className={`px-2 py-1 rounded text-xs transition-colors flex items-center gap-1 cursor-pointer ${
                                    isDark 
                                        ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-300' 
                                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                                title="导入文件（支持Base64图片）"
                            >
                                <Upload size={12} />
                                导入
                                <input
                                    type="file"
                                    accept=".json"
                                    className="hidden"
                                    onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        if (!file) return;
                                        
                                        try {
                                            const importedShots = await importStoryboardFile(file);
                                            
                                            // 更新节点设置，添加导入的镜头
                                            const currentShots = (node.settings?.shots as Array<Record<string, unknown>>) || [];
                                            const updatedShots = [...currentShots, ...importedShots];
                                            
                                            // 重新计算scene_index
                                            updatedShots.forEach((shot, idx) => {
                                                shot.scene_index = idx + 1;
                                            });
                                            
                                            if (updateNode) {
                                                updateNode(node.id, {
                                                    settings: {
                                                        ...node.settings,
                                                        shots: updatedShots
                                                    }
                                                });
                                            }
                                            
                                            alert(`成功导入 ${importedShots.length} 个镜头！`);
                                            
                                            // 重置文件输入
                                            e.target.value = '';
                                        } catch (error) {
                                            console.error('[Import] 导入失败:', error);
                                            alert(`导入失败: ${error instanceof Error ? error.message : '未知错误'}`);
                                            e.target.value = '';
                                        }
                                    }}
                                />
                            </label>
                        </div>
                    )} */}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    {shots.length > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                setShowBatchSettingsModal(false);
                                setActiveDropdown(null);
                                setShowBatchPrefixModal((v) => !v);
                            }}
                            className={`px-2 py-1 rounded-md text-[11px] transition-colors flex items-center gap-1 whitespace-nowrap ${
                                showBatchPrefixModal
                                    ? isDark ? 'bg-white/[0.12] text-zinc-100' : 'bg-zinc-200/80 text-zinc-900'
                                    : ghostActionClass
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi("在所有镜头的画面描述/提示词前批量添加相同前缀")}
                        >
                            <Type size={12} className="opacity-80" />
                            <span>{tUi("前缀")}</span>
                        </button>
                    )}
                    {shots.length > 0 && (
                        <button
                            type="button"
                            onClick={() => {
                                setShowBatchPrefixModal(false);
                                if (showBatchSettingsModal) {
                                    setShowBatchSettingsModal(false);
                                    setActiveDropdown(null);
                                    return;
                                }
                                // 以第一个镜头为默认值预填
                                const first = shots[0] || {};
                                const defaultModel = (first.model as string) || 'sora-2';
                                const defaultRatio = (first.ratio as string) || '16:9';
                                const defaultDuration = (first.duration as string) || '15s';
                                const defaultResolution = (first.resolution as string) || '1080P';
                                setBatchModel(defaultModel);
                                // 初始化比例/分辨率/时长时，同步可选项，保证和视频节点一致
                                const initialRatios =
                                    defaultModel &&
                                    (isGrokVideoUiModel(defaultModel) || isVeoVideoUiModel(defaultModel))
                                        ? getRatiosForModel(defaultModel)
                                        : ['16:9', '9:16', '1:1', '4:3', '3:4'];
                                const initialResolutions = defaultModel ? getResolutionsForModel(defaultModel) : ['720P', '1080P', '4K'];
                                const initialDurations = getDurationsForModel(defaultModel, defaultResolution);
                                setBatchRatio(initialRatios.includes(defaultRatio) ? defaultRatio : initialRatios[0]);
                                const safeResolution = initialResolutions.includes(defaultResolution) ? defaultResolution : initialResolutions[0];
                                setBatchResolution(safeResolution);
                                setBatchDuration(initialDurations.includes(defaultDuration) ? defaultDuration : initialDurations[0]);
                                setShowBatchSettingsModal(true);
                            }}
                            className={`px-2 py-1 rounded-md text-[11px] transition-colors flex items-center gap-1 whitespace-nowrap ${
                                showBatchSettingsModal
                                    ? isDark ? 'bg-white/[0.12] text-zinc-100' : 'bg-zinc-200/80 text-zinc-900'
                                    : ghostActionClass
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi("一键批量调整本分镜表中所有镜头的模型 / 比例 / 时长")}
                        >
                            <Settings2 size={12} className="opacity-80" />
                            <span>{tUi("设置")}</span>
                        </button>
                    )}
                    {shots.some(s => s.video_url as string) && (
                        <button
                            type="button"
                            onClick={() => handleBatchDownloadVideos()}
                            disabled={effectiveDownloading}
                            className={`px-2 py-1 rounded-md text-[11px] transition-colors flex items-center gap-1 whitespace-nowrap ${
                                effectiveDownloading
                                    ? (isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-zinc-400 cursor-not-allowed')
                                    : ghostActionClass
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={onDownloadStoryboardVideos ? tUi("批量下载选中的图片/视频（保存到指定目录）") : tUi("下载本分镜表所有已生成视频")}
                        >
                            {effectiveDownloading ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} className="opacity-80" />}
                            <span>{effectiveDownloading ? (downloadProgress?.total ? `${downloadProgress.current}/${downloadProgress.total}` : tUi("下载中...")) : tUi("下载")}</span>
                        </button>
                    )}
                    {shots.some(s => (s.status as string) !== 'generating' && ((s.prompt as string)?.trim() || getImageUrls(s).length > 0)) && (
                        <button
                            type="button"
                            onClick={handleOneClickGenerate}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap ${
                                isDark ? 'bg-zinc-100 hover:bg-white text-zinc-900' : 'bg-zinc-900 hover:bg-black text-white'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi("一键启动所有可生成镜头（有提示词或参考图且未在生成中的镜头）")}
                        >
                            <Play size={10} fill="currentColor" />
                            <span>{tUi("一键生成")}</span>
                        </button>
                    )}
                    <div className={`flex items-center p-0.5 rounded-lg ml-0.5 ${segTrackClass}`}>
                        <button
                            type="button"
                            onClick={() => setViewMode('list')}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap ${
                                viewMode === 'list' ? segActiveClass : segIdleClass
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <List size={11} />
                            <span>{tUi("列表")}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('grid')}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap ${
                                viewMode === 'grid' ? segActiveClass : segIdleClass
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <LayoutGrid size={11} />
                            <span>{tUi("宫格")}</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('table')}
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap ${
                                viewMode === 'table' ? segActiveClass : segIdleClass
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <Table size={11} />
                            <span>{tUi("表格")}</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* 内联批量添加前缀面板（替代全屏弹窗，保留在当前节点内） */}
            {showBatchPrefixModal && (
                <div
                    data-storyboard-batch-panel
                    className={`px-3 py-2 border-b shrink-0 space-y-1.5 ${hairlineClass} ${isDark ? 'bg-white/[0.025]' : 'bg-zinc-50/80'}`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                {tUi("批量添加前缀")}
                            </span>
                            <span className={`text-[10px] truncate ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("加到所有镜头画面描述/提示词前")}
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setShowBatchPrefixModal(false);
                                setBatchPrefixInput('');
                            }}
                            className={`p-1 rounded-md transition-colors ${ghostActionClass}`}
                            title={tUi("关闭")}
                        >
                            <X size={12} />
                        </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <input
                            type="text"
                            autoFocus
                            value={batchPrefixInput}
                            onChange={(e) => setBatchPrefixInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && batchPrefixInput.trim()) {
                                    e.preventDefault();
                                    handleApplyBatchPrefix();
                                } else if (e.key === 'Escape') {
                                    setShowBatchPrefixModal(false);
                                    setBatchPrefixInput('');
                                }
                            }}
                            placeholder={tUi("例如：国风风格，")}
                            className={`flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border text-[12px] outline-none bg-transparent transition-colors ${
                                isDark
                                    ? 'border-white/[0.1] text-zinc-100 placeholder:text-zinc-500/80 focus:border-white/25'
                                    : 'bg-white border-zinc-200 text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                        <button
                            type="button"
                            onClick={() => {
                                setShowBatchPrefixModal(false);
                                setBatchPrefixInput('');
                            }}
                            className={`shrink-0 px-2 py-1 rounded-md text-[11px] transition-colors ${ghostActionClass}`}
                        >
                            {tUi("取消")}
                        </button>
                        <button
                            type="button"
                            onClick={handleApplyBatchPrefix}
                            disabled={!batchPrefixInput.trim()}
                            className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                                !batchPrefixInput.trim()
                                    ? (isDark ? 'bg-white/[0.06] text-zinc-600 cursor-not-allowed' : 'bg-zinc-200 text-zinc-400 cursor-not-allowed')
                                    : isDark ? 'bg-zinc-100 hover:bg-white text-zinc-900' : 'bg-zinc-900 hover:bg-black text-white'
                            }`}
                            title={tUi("确定（共 {0} 个镜头）", shots.length)}
                        >
                            {tUi("应用")} · {shots.length}
                        </button>
                    </div>
                </div>
            )}

            {/* 内联批量设置面板（替代全屏弹窗，保留在当前节点内） */}
            {showBatchSettingsModal && (
                <div
                    data-storyboard-batch-panel
                    className={`px-3 py-2 border-b shrink-0 space-y-1.5 ${hairlineClass} ${isDark ? 'bg-white/[0.025]' : 'bg-zinc-50/80'}`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                {tUi("批量设置")}
                            </span>
                            <span className={`text-[10px] truncate ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("统一所有镜头模型、比例与时长")}
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setShowBatchSettingsModal(false);
                                setActiveDropdown(null);
                            }}
                            className={`p-1 rounded-md transition-colors ${ghostActionClass}`}
                            title={tUi("关闭")}
                        >
                            <X size={12} />
                        </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                    <div className="qiaodoumayi-aux-gen-toolbar flex flex-wrap items-center gap-1 min-w-0">
                        <VideoModelDropdown
                            scopeId={`${node.id}-batch-settings`}
                            dropdownType="storyboard-batch-video-model"
                            value={batchModel}
                            models={videoModelOptions}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            menuPlacement="below"
                            className="shrink-0"
                            onSelect={(newModel) => {
                                setBatchModel(newModel);
                                if (isWan30VideoFamily(newModel)) {
                                    setBatchRatio('16:9');
                                    setBatchResolution('1080P');
                                    setBatchDuration('5s');
                                } else {
                                    const newResolutions = getResolutionsForModel(newModel);
                                    const safeResolution = newResolutions.includes(batchResolution) ? batchResolution : newResolutions[0];
                                    setBatchResolution(safeResolution);
                                    const newDurations = getDurationsForModel(newModel, safeResolution);
                                    setBatchDuration(newDurations.includes(batchDuration) ? batchDuration : newDurations[0]);
                                    const newRatios = getRatiosForModel(newModel);
                                    setBatchRatio(newRatios.includes(batchRatio) ? batchRatio : newRatios[0]);
                                }
                            }}
                        />
                        <NodeParamDropdown
                            scopeId={`${node.id}-batch-settings`}
                            dropdownType="storyboard-batch-ratio"
                            value={batchRatioOptions.includes(batchRatio) ? batchRatio : batchRatioOptions[0] || batchRatio}
                            options={batchRatioOptions.map((r) => ({ value: r, label: r }))}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={setBatchRatio}
                            minMenuWidth={72}
                            menuPlacement="below"
                            className="shrink-0"
                        />
                        <NodeParamDropdown
                            scopeId={`${node.id}-batch-settings`}
                            dropdownType="storyboard-batch-duration"
                            value={
                                batchDurationOptions.includes(batchDuration)
                                    ? batchDuration
                                    : batchDurationOptions[0] || batchDuration
                            }
                            options={batchDurationOptions.map((d) => ({
                                value: d,
                                label: d.replace('s', '秒'),
                            }))}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={setBatchDuration}
                            minMenuWidth={72}
                            menuPlacement="below"
                            className="shrink-0"
                        />
                        {batchResolutionOptions.length > 0 && (
                            <NodeParamDropdown
                                scopeId={`${node.id}-batch-settings`}
                                dropdownType="storyboard-batch-resolution"
                                value={
                                    batchResolutionOptions.includes(batchResolution)
                                        ? batchResolution
                                        : batchResolutionOptions[0] || batchResolution
                                }
                                options={batchResolutionOptions.map((r) => ({ value: r, label: r }))}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={(newRes) => {
                                    setBatchResolution(newRes);
                                    if (batchModel) {
                                        const newDurations = getDurationsForModel(batchModel, newRes);
                                        setBatchDuration(
                                            newDurations.includes(batchDuration) ? batchDuration : newDurations[0]
                                        );
                                    }
                                }}
                                minMenuWidth={72}
                                menuPlacement="below"
                                className="shrink-0"
                            />
                        )}
                    </div>
                        <div className="ml-auto flex items-center gap-1 shrink-0">
                            <button
                                type="button"
                                onClick={() => {
                                    setShowBatchSettingsModal(false);
                                    setActiveDropdown(null);
                                }}
                                className={`px-2 py-1 rounded-md text-[11px] transition-colors ${ghostActionClass}`}
                            >
                                {tUi("取消")}
                            </button>
                            <button
                                type="button"
                                onClick={handleApplyBatchSettings}
                                disabled={!batchModel || !batchRatio || !batchDuration || (batchResolutionOptions.length > 0 && !batchResolution)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                                    !batchModel || !batchRatio || !batchDuration
                                        ? (isDark ? 'bg-white/[0.06] text-zinc-600 cursor-not-allowed' : 'bg-zinc-200 text-zinc-400 cursor-not-allowed')
                                        : isDark ? 'bg-zinc-100 hover:bg-white text-zinc-900' : 'bg-zinc-900 hover:bg-black text-white'
                                }`}
                                title={tUi("确定（共 {0} 个镜头）", shots.length)}
                            >
                                {tUi("应用")} · {shots.length}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 智能连接栏：仅在检测到连接时以紧凑单行展示 */}
            {(connectedTextNode || connectedImageNode || connectedVideoAnalyzeNode) && (
                <div className={`border-b shrink-0 divide-y ${hairlineClass} ${isDark ? 'divide-white/[0.06] bg-white/[0.015]' : 'divide-zinc-200/70 bg-zinc-50/70'}`}>
                    {connectedTextNode && (
                        <div className="flex items-center gap-2 px-3 py-1.5">
                            <div className={`flex items-center gap-1.5 shrink-0 text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                <FileText size={12} className="opacity-80" />
                                <span>{tUi("已连接文本")}</span>
                            </div>
                            <RoundedSelect
                                isDark={isDark}
                                value={selectedChatModel}
                                onValueChange={(selectedValue) => setSelectedChatModel(selectedValue)}
                                className={`storyboard-select shrink-0 max-w-[180px] px-2 py-0.5 rounded-md text-[11px] border-0 outline-none ${
                                    isDark ? 'bg-white/[0.06] text-zinc-200' : 'bg-zinc-200/60 text-zinc-800'
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {apiConfigs.filter(c => c.type === 'Chat').map(c => (
                                    <option key={c.id} value={c.modelName || c.id}>
                                        {c.provider || c.id}
                                    </option>
                                ))}
                            </RoundedSelect>
                            <button
                                type="button"
                                onClick={handleGenerateFromText}
                                disabled={isGenerating}
                                className={`ml-auto shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed ${subtleCtaClass}`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {isGenerating && <Loader2 size={11} className="animate-spin" />}
                                {isGenerating ? tUi("生成中...") : tUi("从文本生成")}
                            </button>
                        </div>
                    )}

                    {connectedImageNode && (
                        <div className="flex items-center gap-1.5 px-3 py-1.5">
                            <div className={`flex items-center gap-1.5 mr-auto text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                <ImageIcon size={12} className="opacity-80" />
                                <span>{tUi("已连接图片")}</span>
                            </div>
                            <button
                                type="button"
                                onClick={handleSyncFromStoryboardNode}
                                className={`px-2 py-1 rounded-md text-[11px] transition-colors flex items-center gap-1 ${ghostActionClass}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                title={tUi("同步提示词节点")}
                            >
                                <Copy size={11} className="opacity-80" />
                                {tUi("同步提示词")}
                            </button>
                            <button
                                type="button"
                                onClick={handleSplitFromImage}
                                disabled={isGenerating}
                                className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed ${subtleCtaClass}`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {isGenerating && <Loader2 size={11} className="animate-spin" />}
                                {isGenerating ? tUi("拆解中...") : tUi("拆解为分镜")}
                            </button>
                        </div>
                    )}

                    {connectedVideoAnalyzeNode && (
                        <div className="flex items-center gap-2 px-3 py-1.5">
                            <div className={`flex items-center gap-1.5 mr-auto text-[11px] ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                                <Video size={12} className="opacity-80" />
                                <span>{tUi("已连接视频分析")}</span>
                            </div>
                            <button
                                type="button"
                                onClick={handleImportFromAnalysis}
                                className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${subtleCtaClass}`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {tUi("导入分析结果")}
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* 宫格布局选择器：紧凑单行分段控件 */}
            {(connectedTextNode || connectedImageNode) && (
                <div className={`flex items-center gap-2 px-3 py-1.5 border-b shrink-0 ${hairlineClass}`}>
                    <span className={`text-[11px] shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi("布局")}
                    </span>
                    <div className={`flex items-center p-0.5 rounded-lg flex-1 min-w-0 ${segTrackClass}`}>
                        {(['original', '3x3', '4x4', '5x5', 'custom'] as const).map((layout) => (
                            <button
                                key={layout}
                                type="button"
                                onClick={() => setGridLayout(layout)}
                                className={`flex-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                                    gridLayout === layout ? segActiveClass : segIdleClass
                                }`}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                {layout === 'original' ? tUi("原") : layout === 'custom' ? tUi("自定义") : layout.toUpperCase()}
                            </button>
                        ))}
                    </div>
                    {gridLayout === 'custom' && (
                        <input
                            data-storyboard-custom-count
                            type="number"
                            min="1"
                            max="100"
                            value={customShotCount}
                            onChange={(e) => setCustomShotCount(parseInt(e.target.value) || 10)}
                            title={tUi("# 镜头总数")}
                            className={`w-14 px-1.5 py-0.5 rounded-md text-[12px] border text-center tabular-nums outline-none shrink-0 ${
                                isDark
                                    ? 'bg-white/[0.04] border-white/[0.1] text-zinc-200 focus:border-white/25'
                                    : 'bg-white border-zinc-200 text-zinc-800 focus:border-zinc-400'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                    )}
                </div>
            )}

            {/* JSON Code按钮 - 仅在生成完成后有JSON数据时显示 */}
            {jsonData && (() => {
                // 复制按钮组件
                const CopyButton: React.FC<{ text: string; isDark: boolean }> = ({ text, isDark }) => {
                    useUiLanguage();
                    const [copied, setCopied] = useState(false);

                    const handleCopy = async () => {
                        try {
                            await navigator.clipboard.writeText(text);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                        } catch (err) {
                            console.error('复制失败:', err);
                        }
                    };

                    return (
                        <button
                            type="button"
                            onClick={handleCopy}
                            className={`p-1 rounded-md transition-colors ${ghostActionClass}`}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={copied ? tUi("已复制") : tUi("复制JSON")}
                        >
                            {copied ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                    );
                };

                return (
                <div className={`px-3 py-1.5 border-b shrink-0 ${hairlineClass}`}>
                    <button
                        type="button"
                        onClick={() => setShowJsonCode(!showJsonCode)}
                        className={`flex items-center justify-between w-full px-2 py-1 rounded-md text-[11px] transition-colors ${ghostActionClass}`}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <span className="flex items-center gap-1.5 font-medium">
                            <Code size={12} className="opacity-80" />
                            JSON Code
                        </span>
                        {showJsonCode ? <X size={12} className="opacity-70" /> : <LayoutGrid size={12} className="opacity-70" />}
                    </button>

                    {showJsonCode && (
                        <div className={`mt-1.5 rounded-lg border overflow-hidden ${
                            isDark ? 'bg-black/20 border-white/[0.08]' : 'bg-zinc-50 border-zinc-200'
                        }`}>
                            <div className={`flex items-center justify-between px-2.5 py-1.5 border-b ${hairlineClass}`}>
                                <span className={`text-[11px] font-medium ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                    {tUi("JSON数据")}
                                </span>
                                <CopyButton text={jsonData} isDark={isDark} />
                            </div>
                            <pre className={`p-2.5 text-[11.5px] font-mono leading-relaxed overflow-auto max-h-56 minimal-scrollbar ${
                                isDark ? 'text-zinc-300' : 'text-zinc-800'
                            }`}>
                                <code>{jsonData}</code>
                            </pre>
                        </div>
                    )}
                </div>
                );
            })()}

            {/* 视图内容区域 */}
            {viewMode === 'list' ? (
                // 列表视图（极简卡片）
                <div
                    className={`flex-1 overflow-y-auto minimal-scrollbar p-3 min-h-0 ${shots.length > 0 ? 'space-y-2.5' : 'flex flex-col'}`}
                    onWheel={(e) => e.stopPropagation()}
                >
                    {shots.length > 0 ? (
                        <>
                            {shots.map((shot, idx) => (
                                <div key={shot.id as string} className="group/item">
                                    <ShotItem
                                        shot={shot}
                                        idx={idx}
                                        nodeId={node.id}
                                        node={node}
                                        isDark={isDark}
                                        apiConfigs={apiConfigs}
                                        updateShot={updateShot}
                                        updateNode={updateNode}
                                        generateSingleShot={generateSingleShot}
                                        deleteShot={deleteShot}
                                        nodes={nodes}
                                        characterLibrary={characterLibrary}
                                        klingSubjectLibrary={klingSubjectLibrary}
                                        setKlingSubjectsOpen={setKlingSubjectsOpen}
                                        onOpenKlingSubject={() => setKlingSubjectShotId(shot.id as string)}
                                        onOpenKlingVideo={() => setKlingVideoShotId(shot.id as string)}
                                        onOpenKlingImage={() => setKlingImageShotId(shot.id as string)}
                                        wan26AudioShotId={wan26AudioShotId}
                                        onWan26AudioFileSelected={(file: File) => {
                                            setPendingWan26AudioFile(file);
                                            setWan26AudioShotId(shot.id as string);
                                            setShowWan26AudioSegmentSelector(true);
                                        }}
                                        showWan26AudioSegmentSelector={showWan26AudioSegmentSelector && wan26AudioShotId === (shot.id as string)}
                                        pendingWan26AudioFile={wan26AudioShotId === (shot.id as string) ? pendingWan26AudioFile : null}
                                        onWan26AudioSegmentConfirm={(audioFile: File, segment: { startTime: number; endTime: number }) => {
                                            if (wan26AudioShotId) {
                                                updateShot(node.id, wan26AudioShotId, { wan26AudioConfig: 'upload', wan26AudioFile: audioFile, wan26AudioSegment: segment });
                                            }
                                            setShowWan26AudioSegmentSelector(false);
                                            setPendingWan26AudioFile(null);
                                            setWan26AudioShotId(null);
                                        }}
                                        onCloseWan26AudioSegment={() => {
                                            setShowWan26AudioSegmentSelector(false);
                                            setPendingWan26AudioFile(null);
                                            setWan26AudioShotId(null);
                                        }}
                                        generateSequenceFromShot={generateSequenceFromShot}
                                        handleOpenGenerateSequenceModal={handleOpenGenerateSequenceModal}
                                        onSendShotToGenVideo={handleSendShotToGenVideo}
                                        setLightboxItem={setLightboxItem}
                                        setLightboxOpen={setLightboxOpen}
                                        activeStoryboardCanvasPickKind={
                                            !!storyboardCanvasPickTarget &&
                                            storyboardCanvasPickTarget.boardNodeId === node.id &&
                                            storyboardCanvasPickTarget.shotId === (shot.id as string)
                                                ? storyboardCanvasPickTarget.pickKind
                                                : null
                                        }
                                        onStartStoryboardCanvasPick={onStartStoryboardCanvasPick}
                                        activeDropdown={activeDropdown}
                                        setActiveDropdown={setActiveDropdown}
                                        videoModelOptions={videoModelOptions}
                                        assetAtMentionItems={mergedAtMentionItems}
                                        assetAtMentionCategories={assetAtMentionCategories}
                                        onSelectAssetAtMention={(item) =>
                                            void handleSelectAssetAtMentionForShot(shot.id as string, item)
                                        }
                                    />
                                    {/* 插入空白镜头按钮 - hover 时轻盈出现 */}
                                    <div
                                        className="relative -mt-1"
                                        onMouseDown={(e) => e.stopPropagation()}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => addEmptyShot(node.id, idx)}
                                            className={`w-full py-1 rounded-lg border border-dashed text-[11px] flex items-center justify-center gap-1 transition-all opacity-0 group-hover/item:opacity-100 ${
                                                isDark
                                                    ? 'bg-transparent border-white/[0.14] text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                                                    : 'border-zinc-300 text-zinc-400 hover:border-zinc-400 hover:text-zinc-700 hover:bg-zinc-50'
                                            }`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            title={tUi("在此处插入空白镜头")}
                                        >
                                            <Plus size={11} />
                                            <span>{tUi("插入空白镜头")}</span>
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </>
                    ) : (
                        <div className="flex-1 flex flex-col items-center justify-center gap-1.5 select-none">
                            <Grid3X3 size={24} className={isDark ? 'text-zinc-600' : 'text-zinc-300'} />
                            <span className={`text-[12px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                {tUi("暂无分镜，请添加或同步分析结果")}
                            </span>
                        </div>
                    )}
                </div>
            ) : viewMode === 'grid' ? (
                // 宫格视图（新增）- 类似图二的卡片展示效果
                <GridView
                    shots={shots}
                    isDark={isDark}
                    onShotClick={handleGridShotClick}
                    node={node}
                    apiConfigs={apiConfigs}
                    globalApiKey={globalApiKey}
                    setNodes={setNodes}
                    generateId={generateId}
                />
            ) : (
                // 表格视图（新增）- 专业的表格界面
                <div className="flex-1 min-h-0 flex flex-col">
                    <TableView
                        shots={shots}
                        isDark={isDark}
                        updateShot={updateShot}
                        deleteShot={deleteShot}
                        nodeId={node.id}
                        selectedShots={selectedShots}
                        setSelectedShots={setSelectedShots}
                        onBatchDelete={() => setShowBatchDeleteModal(true)}
                        onBatchDownload={() => handleBatchDownloadVideos(selectedShots)}
                        isBatchDownloading={effectiveDownloading}
                    />
                </div>
            )}

            {/* Footer：极简底栏（左侧统计，右侧轻量主按钮） */}
            <div className={`flex items-center justify-between px-3 py-2 border-t shrink-0 ${hairlineClass}`}>
                <span className={`text-[11px] tabular-nums select-none ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                    {shots.length} {tUi("镜")}
                </span>
                <button
                    type="button"
                    onClick={() => addEmptyShot(node.id)}
                    title={
                        shots.length > 0
                            ? tUi("新建镜头并继承上一镜头的模型、比例、时长、分辨率等开关（不含文案与参考图）")
                            : tUi("新建空白镜头")
                    }
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
                        isDark
                            ? 'bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100'
                            : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-800'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <Plus size={13} />
                    <span>{tUi("添加空白镜头")}</span>
                </button>
            </div>
            
            {/* 同步提示词节点Modal */}
            <Modal
                isOpen={showSyncModal}
                onClose={() => setShowSyncModal(false)}
                title={tUi("同步提示词节点")}
                theme={isDark ? 'dark' : 'light'}
            >
                <div className={`p-5 space-y-4 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    <p className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                        {tUi("请选择要同步的分镜节点：")}</p>
                    <div className="space-y-2 max-h-[400px] overflow-y-auto minimal-scrollbar">
                        {nodes
                            .filter(n => n.type === 'storyboard-node' && n.id !== node.id)
                            .map((n) => {
                                const getNodeLabel = (node: CanvasNode): string => {
                                    return node.nodeName || (node.settings?.projectTitle as string) || `分镜节点 ${node.id.slice(0, 8)}`;
                                };
                                const label = getNodeLabel(n);
                                const shotCount = ((n.settings?.shots as Array<Record<string, unknown>>) || []).length;
                                
                                return (
                                    <button
                                        key={n.id}
                                        onClick={() => handleConfirmSync(n.id)}
                                        className={`w-full p-3 rounded-lg border text-left transition-colors ${
                                            isDark
                                                ? 'border-zinc-700 bg-zinc-800/50 hover:bg-zinc-700 hover:border-zinc-600'
                                                : 'border-zinc-300 bg-zinc-50 hover:bg-zinc-100 hover:border-zinc-400'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className={`font-medium ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                                                {label}
                                            </span>
                                            <span className={`text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                                {shotCount}{tUi(" 个镜头")}</span>
                                        </div>
                                    </button>
                                );
                            })}
                    </div>
                </div>
            </Modal>

            {/* 批量添加提示词前缀 / 批量设置已改为节点内联面板 */}
            
            {/* 生成分镜序列Modal */}
            <Modal
                isOpen={showGenerateSequenceModal}
                onClose={() => {
                    setShowGenerateSequenceModal(false);
                    setSelectedShotForSequence(null);
                }}
                title={tUi("生成分镜序列")}
                theme={isDark ? 'dark' : 'light'}
            >
                <div className={`p-5 space-y-4 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    <div>
                        <label className={`block text-sm font-medium mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("Chat对话大模型")}</label>
                        <RoundedSelect isDark={isDark}
                            value={selectedChatModelForSequence}
                            onValueChange={(selectedValue) => setSelectedChatModelForSequence(selectedValue)}
                            className={`w-full px-3 py-2 rounded-lg border outline-none ${
                                isDark
                                    ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                                    : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                        >
                            {apiConfigs.filter(c => c.type === 'Chat').map(c => (
                                <option key={c.id} value={c.modelName || c.id}>
                                    {c.provider || c.id} - {c.modelName || c.id}
                                </option>
                            ))}
                        </RoundedSelect>
                    </div>
                    
                    <div>
                        <label className={`block text-sm font-medium mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("生成镜头数量")}</label>
                        <input
                            type="number"
                            min="1"
                            max="20"
                            value={sequenceCount}
                            onChange={(e) => setSequenceCount(parseInt(e.target.value) || 4)}
                            className={`w-full px-3 py-2 rounded-lg border outline-none ${
                                isDark
                                    ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                                    : 'bg-white border-zinc-300 text-zinc-800'
                            }`}
                        />
                    </div>
                    
                    <div className="flex gap-3 pt-2">
                        <button
                            onClick={handleConfirmGenerateSequence}
                            disabled={isGeneratingSequence || !selectedChatModelForSequence}
                            className={`flex-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                                isGeneratingSequence || !selectedChatModelForSequence
                                    ? 'bg-zinc-600 text-zinc-400 cursor-not-allowed'
                                    : isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200' : 'bg-zinc-900 hover:bg-black text-white'
                            }`}
                        >
                            {isGeneratingSequence ? (
                                <span className="flex items-center justify-center gap-2">
                                    <Loader2 size={16} className="animate-spin" />
                                    {tUi("生成中...")}</span>
                            ) : (
                                tUi("确定")
                            )}
                        </button>
                        <button
                            onClick={() => {
                                setShowGenerateSequenceModal(false);
                                setSelectedShotForSequence(null);
                            }}
                            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                                isDark
                                    ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                                    : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                            }`}
                        >
                            {tUi("取消")}</button>
                    </div>
                </div>
            </Modal>

            {/* 批量删除Modal */}
            <Modal
                isOpen={showBatchDeleteModal}
                onClose={() => {
                    setShowBatchDeleteModal(false);
                    setDeleteRange({ from: '', to: '' });
                }}
                title={tUi("批量删除")}
                theme={isDark ? 'dark' : 'light'}
            >
                <div className={`p-5 space-y-4 ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>
                    <div>
                        <label className={`block text-sm font-medium mb-2 ${isDark ? 'text-zinc-300' : 'text-zinc-700'}`}>
                            {tUi("删除范围")}</label>
                        <div className="flex items-center gap-2">
                            <input
                                type="number"
                                min="1"
                                max={shots.length}
                                value={deleteRange.from}
                                onChange={(e) => setDeleteRange({ ...deleteRange, from: e.target.value })}
                                placeholder={tUi("起始镜号")}
                                className={`flex-1 px-3 py-2 rounded-lg border outline-none ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                                        : 'bg-white border-zinc-300 text-zinc-800'
                                }`}
                            />
                            <span className={isDark ? 'text-zinc-400' : 'text-zinc-600'}>{tUi("到")}</span>
                            <input
                                type="number"
                                min="1"
                                max={shots.length}
                                value={deleteRange.to}
                                onChange={(e) => setDeleteRange({ ...deleteRange, to: e.target.value })}
                                placeholder={tUi("结束镜号")}
                                className={`flex-1 px-3 py-2 rounded-lg border outline-none ${
                                    isDark
                                        ? 'bg-zinc-800 border-zinc-700 text-zinc-200'
                                        : 'bg-white border-zinc-300 text-zinc-800'
                                }`}
                            />
                        </div>
                    </div>
                    <div className="flex gap-3 pt-2">
                        <button
                            onClick={() => handleBatchDelete(deleteRange.from && deleteRange.to ? deleteRange : undefined)}
                            disabled={!deleteRange.from || !deleteRange.to}
                            className={`flex-1 px-4 py-2 rounded-lg font-medium transition-colors ${
                                !deleteRange.from || !deleteRange.to
                                    ? 'bg-zinc-600 text-zinc-400 cursor-not-allowed'
                                    : 'bg-red-600 hover:bg-red-700 text-white'
                            }`}
                        >
                            {tUi("确认删除")}</button>
                        <button
                            onClick={() => {
                                setShowBatchDeleteModal(false);
                                setDeleteRange({ from: '', to: '' });
                            }}
                            className={`px-4 py-2 rounded-lg font-medium transition-colors ${
                                isDark
                                    ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
                                    : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                            }`}
                        >
                            {tUi("取消")}</button>
                    </div>
                </div>
            </Modal>
            
            {/* Wan 2.6 音频片段选择器 - 分镜表按镜头（保留在节点左侧内容区） */}
            {showWan26AudioSegmentSelector && pendingWan26AudioFile && wan26AudioShotId && (() => {
                const onConfirm = (startTime: number, endTime: number) => {
                    updateShot(node.id, wan26AudioShotId!, { wan26AudioConfig: 'upload', wan26AudioFile: pendingWan26AudioFile, wan26AudioSegment: { startTime, endTime } });
                    setShowWan26AudioSegmentSelector(false);
                    setPendingWan26AudioFile(null);
                    setWan26AudioShotId(null);
                };
                return (
                    <AudioSegmentSelector
                        audioFile={pendingWan26AudioFile}
                        isOpen={true}
                        onClose={() => { setShowWan26AudioSegmentSelector(false); setPendingWan26AudioFile(null); setWan26AudioShotId(null); }}
                        onConfirm={onConfirm}
                        isDark={!!isDark}
                        minDuration={3}
                        maxDuration={15}
                    />
                );
            })()}
            
            </div>
            
            {/* 分镜节点专用：主体/上传视频/上传图片弹窗在节点右侧栏显示（图二红框区域） */}
            {showKlingPanelArea && (
                <div 
                    className={`shrink-0 w-[480px] pl-4 flex flex-col border-l overflow-y-auto minimal-scrollbar ${
                        isDark ? 'border-white/30 bg-[#1f1f1f]/30' : 'border-zinc-200 bg-zinc-50'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {klingSubjectShotId && (() => {
                        const activeShot = shots.find(s => (s.id as string) === klingSubjectShotId);
                        if (!activeShot) return null;
                        // 如果有主体库，显示选择器；如果没有，显示提示信息
                        if (klingSubjectLibrary && klingSubjectLibrary.length > 0 && setKlingSubjectsOpen) {
                            return (
                                <KlingSubjectSelector
                                    isOpen={true}
                                    isDark={!!isDark}
                                    klingSubjectLibrary={klingSubjectLibrary}
                                    selectedSubjects={(activeShot.klingSubjects as string[]) || []}
                                    onClose={() => setKlingSubjectShotId(null)}
                                    onConfirm={(selectedIds) => {
                                        updateShot(node.id, klingSubjectShotId, { klingSubjects: selectedIds });
                                        setKlingSubjectShotId(null);
                                    }}
                                    onCreateSubject={() => {
                                        setKlingSubjectShotId(null);
                                        setKlingSubjectsOpen(true);
                                    }}
                                    attachMode="inline"
                                />
                            );
                        } else {
                            // 如果没有主体库，显示提示信息
                            return (
                                <div className={`p-4 rounded border ${
                                    isDark ? 'bg-transparent border-white/30' : 'bg-zinc-50 border-zinc-200'
                                }`}>
                                    <div className={`text-sm mb-2 ${isDark ? 'text-white' : 'text-zinc-700'}`}>
                                        {tUi("可灵主体选择")}</div>
                                    <div className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                        {tUi("当前没有可用的主体库，请先创建主体。")}</div>
                                    {setKlingSubjectsOpen && (
                                        <button
                                            onClick={() => {
                                                setKlingSubjectShotId(null);
                                                setKlingSubjectsOpen(true);
                                            }}
                                            className={`mt-3 px-3 py-1.5 rounded text-xs border transition-colors ${
                                                isDark
                                                    ? 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                                    : 'bg-zinc-900 hover:bg-black text-white border-zinc-900'
                                            }`}
                                        >
                                            {tUi("创建主体")}</button>
                                    )}
                                </div>
                            );
                        }
                    })()}
                    {klingVideoShotId && (() => {
                        const activeShot = shots.find(s => (s.id as string) === klingVideoShotId);
                        if (!activeShot) return null;
                        const modelConfig = apiConfigs.find(c => c.id === (activeShot.model as string));
                        const apiKey = modelConfig?.key || globalApiKey;
                        const baseUrl = (modelConfig?.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
                        return (
                            <KlingVideoUploadPanel
                                isOpen={true}
                                onClose={() => setKlingVideoShotId(null)}
                                onConfirm={(file, startTime, endTime, videoUrl, referType, keepOriginalSound) => {
                                    updateShot(node.id, klingVideoShotId, {
                                        klingVideoFile: file,
                                        klingVideoSegment: { startTime, endTime },
                                        klingVideoUrl: videoUrl,
                                        klingVideoReferType: referType || 'base',
                                        klingVideoKeepSound: keepOriginalSound || 'yes'
                                    });
                                    setKlingVideoShotId(null);
                                }}
                                isDark={!!isDark}
                                maxDuration={10}
                                currentVideoFile={(activeShot.klingVideoFile as File) || null}
                                apiKey={apiKey}
                                baseUrl={baseUrl}
                                useOssForUpload={isGlobalOssUploadEnabled()}
                                attachMode="inline"
                            />
                        );
                    })()}
                    {klingImageShotId && (() => {
                        const activeShot = shots.find(s => (s.id as string) === klingImageShotId);
                        if (!activeShot) return null;
                        const modelConfig = apiConfigs.find(c => c.id === (activeShot.model as string));
                        const apiKey = modelConfig?.key || globalApiKey || '';
                        const baseUrl = (modelConfig?.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
                        return (
                            <KlingImageUploadPanel
                                isOpen={true}
                                isDark={!!isDark}
                                currentImages={(activeShot.klingImages as Array<{ url: string; file: File }>) || []}
                                onClose={() => setKlingImageShotId(null)}
                                onConfirm={(images) => {
                                    updateShot(node.id, klingImageShotId, { klingImages: images });
                                    setKlingImageShotId(null);
                                }}
                                apiKey={apiKey}
                                baseUrl={baseUrl}
                                useOssForUpload={isGlobalOssUploadEnabled()}
                                attachMode="inline"
                            />
                        );
                    })()}
                </div>
            )}
        </div>
    );
};

// 单个镜头项组件
interface ShotItemProps {
    shot: Record<string, unknown>;
    idx: number;
    nodeId: string;
    node: CanvasNode;
    isDark: boolean;
    apiConfigs: ApiConfig[];
    updateShot: (nodeId: string, shotId: string, updates: Record<string, unknown>) => void;
    updateNode?: (nodeId: string, updates: Partial<CanvasNode>) => void;
    generateSingleShot: (nodeId: string, shot: Record<string, unknown>) => void;
    deleteShot: (nodeId: string, shotId: string) => void;
    nodes?: CanvasNode[];
    characterLibrary?: Array<{ id: string; name: string; imageUrl?: string }>;
    klingSubjectLibrary?: Array<{ id: string; name: string; type: string; description: string; mainImage: string; auxiliaryImages: string[] }>;
    setKlingSubjectsOpen?: React.Dispatch<React.SetStateAction<boolean>>;
    onOpenKlingSubject?: () => void;
    onOpenKlingVideo?: () => void;
    onOpenKlingImage?: () => void;
    wan26AudioShotId?: string | null;
    onWan26AudioFileSelected?: (file: File) => void;
    showWan26AudioSegmentSelector?: boolean;
    pendingWan26AudioFile?: File | null;
    onWan26AudioSegmentConfirm?: (audioFile: File, segment: { startTime: number; endTime: number }) => void;
    onCloseWan26AudioSegment?: () => void;
    generateSequenceFromShot?: (nodeId: string, shot: Record<string, unknown>, sequenceCount?: number, modelId?: string) => Promise<unknown>;
    handleOpenGenerateSequenceModal?: (shot: Record<string, unknown>) => void;
    onSendShotToGenVideo?: (shot: Record<string, unknown>, idx: number) => void;
    setLightboxItem?: (item: { url: string; type: string; prompt?: string } | null) => void;
    setLightboxOpen?: (open: boolean) => void;
    activeStoryboardCanvasPickKind?: 'ref' | 'startFrame' | 'endFrame' | null;
    onStartStoryboardCanvasPick?: (
        boardNodeId: string,
        shotId: string,
        pickKind?: 'ref' | 'startFrame' | 'endFrame'
    ) => void;
    activeDropdown?: VideoModelDropdownActive;
    setActiveDropdown?: React.Dispatch<React.SetStateAction<VideoModelDropdownActive>>;
    videoModelOptions?: ApiConfig[];
    assetAtMentionItems?: AssetAtMentionItem[];
    assetAtMentionCategories?: string[];
    onSelectAssetAtMention?: (item: AssetAtMentionItem) => void | Promise<void>;
}

const ShotItemComponent: React.FC<ShotItemProps> = ({
    shot,
    idx,
    nodeId,
    node,
    isDark,
    apiConfigs,
    updateShot,
    updateNode,
    generateSingleShot,
    deleteShot,
    nodes = [],
    characterLibrary = [],
    klingSubjectLibrary = [],
    setKlingSubjectsOpen,
    onOpenKlingSubject,
    onOpenKlingVideo,
    onOpenKlingImage,
    wan26AudioShotId,
    onWan26AudioFileSelected,
    showWan26AudioSegmentSelector,
    pendingWan26AudioFile,
    onWan26AudioSegmentConfirm,
    onCloseWan26AudioSegment,
    generateSequenceFromShot,
    handleOpenGenerateSequenceModal,
    onSendShotToGenVideo,
    setLightboxItem,
    setLightboxOpen,
    activeStoryboardCanvasPickKind = null,
    onStartStoryboardCanvasPick,
    activeDropdown = null,
    setActiveDropdown,
    videoModelOptions = [],
    assetAtMentionItems = [],
    assetAtMentionCategories = [],
    onSelectAssetAtMention,
}) => {
    useUiLanguage();
    const [isGeneratingSequence, setIsGeneratingSequence] = useState(false);
    const [showSyncPrompt, setShowSyncPrompt] = useState(false);
    const [promptEditorExpanded, setPromptEditorExpanded] = useState(false);
    const [draggedShotImageIndex, setDraggedShotImageIndex] = useState<number | null>(null);
    const shotToolbarRef = useRef<HTMLDivElement>(null);
    const wan26AudioFileInputRef = useRef<HTMLInputElement>(null);
    
    // 获取当前模型
    const currentModel = (shot.model as string) || 'sora-2';
    const currentModelConfig = videoModelOptions.find((m) => m.id === currentModel);
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    useOpenRouterSendPlatform();
    const showThirdPartyPlatformUi =
        !!currentModelConfig &&
        shouldShowGatewayKeyPicker(currentModelConfig, globalBaseUrl);
    const shotPlatformGroup = String(shot.platformGroup || '').trim();
    const isWanVideoToolbar = isWan30VideoFamily(currentModel) || currentModel === METASO_HAPPYWAN_MODEL.id;
    const shotScopeId = `${nodeId}-${shot.id as string}`;

    const resolutionOptions = useMemo(
        () => getResolutionsForModel(currentModel),
        [currentModel]
    );

    const currentResolution = useMemo(() => {
        const res = shot.resolution as string | undefined;
        if (currentModel === METASO_HAPPYWAN_MODEL.id) return resolutionOptions.find(option => option === res?.toLowerCase()) || '720p';
        if (res && resolutionOptions.includes(res)) return res;
        return resolutionOptions[0] || '1080P';
    }, [currentModel, shot.resolution, resolutionOptions]);

    const currentDuration = (shot.duration as string) || getDefaultDurationForModel(currentModel);
    
    // 使用 useMemo 缓存计算结果，避免每次渲染都重新计算
    // 根据模型获取可用的比例选项
    const ratioOptions = useMemo(() => {
        if (
            isGrokVideoUiModel(currentModel) ||
            isVeoVideoUiModel(currentModel) ||
            isWanVideoToolbar
        ) {
            return getRatiosForModel(currentModel);
        }
        return ['16:9', '9:16', '1:1', '4:3', '3:4'];
    }, [currentModel, isWanVideoToolbar]);
    
    // 根据模型获取可用的时长选项
    const durationOptions = useMemo(
        () => getDurationsForModel(currentModel, currentResolution),
        [currentModel, currentResolution]
    );

    const currentRatio = useMemo(() => {
        const r = (shot.ratio as string) || '';
        if (r && ratioOptions.includes(r)) return r;
        if (isWanVideoToolbar) {
            return ratioOptions.includes('Auto') ? 'Auto' : ratioOptions[0] || '16:9';
        }
        return ratioOptions[0] || '16:9';
    }, [shot.ratio, ratioOptions, isWanVideoToolbar]);
    
    // 缓存模型类型判断结果（与 AI 视频节点同步：Veo/Kling2.5/Wan2.6 等）
    const isGrok = useMemo(() => isGrokVideoUiModel(currentModel), [currentModel]);
    const isHailuo = useMemo(() => isHailuoModel(currentModel), [currentModel]);
    const isVeo = useMemo(() => isVeoModel(currentModel), [currentModel]);
    const isKlingO1 = useMemo(() => isKlingO1Model(currentModel), [currentModel]);
    const isKlingOmni = useMemo(() => isKlingOmniVideoModel(currentModel), [currentModel]);
    const isKlingV3Omni = useMemo(() => isKlingV3OmniModel(currentModel), [currentModel]);
    const isKlingV25 = useMemo(() => isKlingV25TurboModel(currentModel), [currentModel]);
    const isWan26 = useMemo(() => isWan26Model(currentModel), [currentModel]);
    const supportsFrames = useMemo(() => supportsStartEndFrames(currentModel), [currentModel]);
    const getImageUrls = useCallback((s: Record<string, unknown>): string[] => getShotImageUrls(s), []);
    const maxShotRefImages = useMemo(() => getStoryboardShotMaxRefImages(currentModel), [currentModel]);
    const shotReferenceImages = useMemo(() => getImageUrls(shot), [shot, getImageUrls]);

    const handleReorderShotImages = useCallback(
        (fromIdx: number, toIdx: number) => {
            const urls = getImageUrls(shot);
            if (
                fromIdx === toIdx ||
                fromIdx < 0 ||
                toIdx < 0 ||
                fromIdx >= urls.length ||
                toIdx >= urls.length
            ) {
                return;
            }
            const thumbs = getShotImageThumbUrls(shot);
            const paired = reorderShotPairedImageArrays(urls, thumbs, fromIdx, toIdx);
            updateShot(nodeId, shot.id as string, {
                ...paired,
                image_url: paired.image_urls[0] || '',
            });
            setDraggedShotImageIndex(null);
        },
        [shot, getImageUrls, updateShot, nodeId]
    );

    const showShotResolutionDropdown = useMemo(() => {
        if (isGrok) return true;
        if (isHailuo) return true;
        if (isVeo && resolutionOptions.length > 0) return true;
        if (isKlingV25 && resolutionOptions.length > 0) return true;
        if (isWan26 && resolutionOptions.length > 0) return true;
        if (isWanVideoToolbar && resolutionOptions.length > 0) return true;
        if (isKlingO1 && resolutionOptions.length > 0) return true;
        if (isKlingV3Omni && resolutionOptions.length > 0) return true;
        return false;
    }, [isGrok, isHailuo, isVeo, isKlingV25, isWan26, isWanVideoToolbar, isKlingO1, isKlingV3Omni, resolutionOptions.length]);

    const shotResolutionDropdownOptions = useMemo(() => {
        if (isGrok) return ['1080P', '720P'];
        return resolutionOptions;
    }, [isGrok, resolutionOptions]);

    // 处理多图上传
    const handleShotImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (!files || files.length === 0) return;

        const fileArray = Array.from(files);
        const readers: FileReader[] = [];
        let loadedCount = 0;
        const imageUrls: string[] = [];

        fileArray.forEach((file) => {
            if (file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    if (ev.target?.result) {
                        imageUrls.push(ev.target.result as string);
                        loadedCount++;
                        
                        // 所有文件加载完成后更新
                        if (loadedCount === fileArray.filter(f => f.type.startsWith('image/')).length) {
                            const currentUrls = getImageUrls(shot);
                            const newUrls = [...currentUrls, ...imageUrls];
                            // 限制最多3张图片
                            const finalUrls = newUrls.slice(0, maxShotRefImages);
                            updateShot(nodeId, shot.id as string, { 
                                image_urls: finalUrls,
                                image_url: finalUrls[0] || '' // 保持向后兼容
                            });
                        }
                    }
                };
                reader.readAsDataURL(file);
                readers.push(reader);
            }
        });
    };
    
    // 处理粘贴（支持多图）
    const handleShotPaste = (e: React.ClipboardEvent) => {
        const items = e.clipboardData.items;
        const imageBlobs: File[] = [];
        
        for (let i = 0; i < items.length; i++) {
            if (items[i].type.indexOf('image') !== -1) {
                e.preventDefault();
                e.stopPropagation();
                const blob = items[i].getAsFile();
                if (blob) {
                    imageBlobs.push(blob);
                }
            }
        }

        if (imageBlobs.length > 0) {
            const currentUrls = getImageUrls(shot);
            const readers: FileReader[] = [];
            let loadedCount = 0;
            const imageUrls: string[] = [];

            imageBlobs.forEach((blob) => {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    if (ev.target?.result) {
                        imageUrls.push(ev.target.result as string);
                        loadedCount++;
                        
                        if (loadedCount === imageBlobs.length) {
                            const newUrls = [...currentUrls, ...imageUrls];
                            const finalUrls = newUrls.slice(0, maxShotRefImages); // 限制最多3张
                            updateShot(nodeId, shot.id as string, { 
                                image_urls: finalUrls,
                                image_url: finalUrls[0] || ''
                            });
                        }
                    }
                };
                reader.readAsDataURL(blob);
                readers.push(reader);
            });
        }
    };
    
    // 【新增】处理单个图片拖拽（用于startFrame和endFrame，支持历史记录）
    const handleSingleImageDrop = (e: React.DragEvent, field: 'startFrame' | 'endFrame') => {
        e.preventDefault();
        e.stopPropagation();
        
        // 优先处理从历史记录拖拽的图片
        const jsonData = e.dataTransfer.getData('application/json');
        if (jsonData) {
            try {
                const dragData = JSON.parse(jsonData);
                if (dragData.type === 'history-item' && dragData.item) {
                    const historyItem = dragData.item;
                    
                    // 只处理图片类型
                    if (historyItem.type === 'image' && historyItem.url) {
                        console.log(`[StoryboardNode] 从历史记录拖拽图片到${field}:`, historyItem);
                        updateShot(nodeId, shot.id as string, { [field]: historyItem.url });
                        return;
                    }
                }
            } catch (error) {
                console.error(`[StoryboardNode] 解析历史记录拖拽数据失败(${field}):`, error);
            }
        }
        
        // 处理文件拖拽
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            const file = e.dataTransfer.files[0];
            if (file.type.startsWith('image/')) {
                const reader = new FileReader();
                reader.onload = (ev) => updateShot(nodeId, shot.id as string, { [field]: ev.target?.result as string });
                reader.readAsDataURL(file);
            }
        }
    };
    
    // 处理拖拽（支持多图和历史记录）
    const handleShotDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        
        // 【新增】处理从历史记录拖拽的图片
        const jsonData = e.dataTransfer.getData('application/json');
        if (jsonData) {
            try {
                const dragData = JSON.parse(jsonData);
                if (dragData.type === 'history-item' && dragData.item) {
                    const historyItem = dragData.item;
                    
                    // 只处理图片类型
                    if (historyItem.type === 'image' && historyItem.url) {
                        console.log('[StoryboardNode] 从历史记录拖拽图片到镜头:', historyItem);
                        
                        const currentUrls = getImageUrls(shot);
                        const newUrls = [...currentUrls, historyItem.url];
                        const finalUrls = newUrls.slice(0, maxShotRefImages);
                        
                        updateShot(nodeId, shot.id as string, { 
                            image_urls: finalUrls,
                            image_url: finalUrls[0] || ''
                        });
                        
                        return; // 处理完成，直接返回
                    }
                }
            } catch (error) {
                console.error('[StoryboardNode] 解析历史记录拖拽数据失败:', error);
            }
        }
        
        // 处理文件拖拽
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
            if (files.length === 0) return;

            const currentUrls = getImageUrls(shot);
            const readers: FileReader[] = [];
            let loadedCount = 0;
            const imageUrls: string[] = [];

            files.forEach((file) => {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    if (ev.target?.result) {
                        imageUrls.push(ev.target.result as string);
                        loadedCount++;
                        
                        if (loadedCount === files.length) {
                            const newUrls = [...currentUrls, ...imageUrls];
                            const finalUrls = newUrls.slice(0, maxShotRefImages); // 限制最多3张
                            updateShot(nodeId, shot.id as string, { 
                                image_urls: finalUrls,
                                image_url: finalUrls[0] || ''
                            });
                        }
                    }
                };
                reader.readAsDataURL(file);
                readers.push(reader);
            });
        }
    };

    return (
        <div
            data-shot-id={shot.id as string}
            tabIndex={0}
            onPaste={handleShotPaste}
            className={`flex gap-3 p-3 rounded-xl border transition-colors group/shot cursor-pointer outline-none ${
                promptEditorExpanded ? 'items-stretch min-h-[18rem]' : ''
            } ${
                isDark
                    ? 'bg-white/[0.025] border-white/[0.07] hover:border-white/[0.13] focus-within:border-white/[0.22]'
                    : 'bg-zinc-50/70 border-zinc-200/80 hover:border-zinc-300 focus-within:bg-white focus-within:border-zinc-400'
            }`}
            onClick={(e) => {
                e.currentTarget.focus();
            }}
        >
            {/* Index */}
            <div className={`text-[11px] font-medium tabular-nums w-5 shrink-0 flex items-start pt-1 select-none ${
                isDark ? 'text-zinc-500' : 'text-zinc-400'
            }`}>
                {String(idx + 1).padStart(2, '0')}
            </div>
            
            {/* Video/Image Preview */}
            <div 
                className={`min-w-[184px] w-52 shrink-0 transition-colors ${
                    supportsFrames && (shot.enableFrames as boolean)
                        ? 'space-y-2'
                        : ''
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                {supportsFrames && (shot.enableFrames as boolean) ? (
                    <>
                        {/* 首帧 */}
                        <div 
                            className={`w-full aspect-video rounded-lg border relative group overflow-hidden transition-colors ${
                                isDark ? 'bg-white/[0.03] border-white/[0.07]' : 'bg-zinc-100/80 border-zinc-200/80'
                            }`}
                            onDrop={(e) => handleSingleImageDrop(e, 'startFrame')}
                            onDragOver={(e) => e.preventDefault()}
                        >
                            {(shot.startFrame as string) ? (
                                <>
                                    <img src={shot.startFrame as string} loading="lazy" decoding="async" className="w-full h-full object-cover" alt={tUi("首帧")} />
                                    <button 
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            updateShot(nodeId, shot.id as string, { startFrame: '' });
                                        }}
                                        className={`absolute top-1 right-1 p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                                            isDark ? 'bg-black/60 hover:bg-red-600 text-white' : 'bg-white/80 hover:bg-red-500 text-zinc-600 hover:text-white'
                                        }`}
                                        title={tUi("清除首帧")}
                                    >
                                        <X size={10} />
                                    </button>
                                    <div className={`absolute bottom-0 left-0 right-0 px-1 py-0.5 text-[8px] text-center ${
                                        isDark ? 'bg-emerald-900/80 text-emerald-300' : 'bg-emerald-500/80 text-white'
                                    }`}>
                                        {tUi("首帧")}</div>
                                </>
                            ) : (
                                <div className={`w-full h-full flex flex-col items-center justify-center text-[10px] gap-1 ${
                                    isDark ? 'text-zinc-700' : 'text-zinc-400'
                                }`}>
                                    <ImageIcon size={14}/>
                                    <span>{tUi("首帧")}</span>
                                </div>
                            )}
                            
                            {/* Hover Overlay for Upload */}
                            {!(shot.startFrame as string) && (
                                <label 
                                    className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs transition-opacity cursor-pointer"
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <span className="flex flex-col items-center gap-1 pointer-events-none">
                                        <FolderOpen size={14}/>
                                        {tUi("选择首帧")}</span>
                                    <input 
                                        type="file" 
                                        className="hidden" 
                                        accept="image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,.svg" 
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) {
                                                const reader = new FileReader();
                                                reader.onload = (ev) => updateShot(nodeId, shot.id as string, { startFrame: ev.target?.result as string });
                                                reader.readAsDataURL(file);
                                            }
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                </label>
                            )}
                            {!(shot.startFrame as string) && onStartStoryboardCanvasPick && (
                                <div className="absolute bottom-1 right-1 z-20">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            onStartStoryboardCanvasPick(nodeId, shot.id as string, 'startFrame');
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        title={
                                            activeStoryboardCanvasPickKind === 'startFrame'
                                                ? tUi("请点击画布上的「图片输入」或「AI绘画」节点")
                                                : tUi("从画布上的图片输入、AI绘画节点选取首帧图")
                                        }
                                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-tight transition-colors ${
                                            activeStoryboardCanvasPickKind === 'startFrame'
                                                ? isDark
                                                    ? 'border border-amber-500/80 bg-amber-500/20 text-amber-200'
                                                    : 'border border-amber-500 bg-amber-50 text-amber-900'
                                                : isDark
                                                  ? 'bg-white/[0.09] text-zinc-200 hover:bg-white/[0.15]'
                                                  : 'border border-zinc-200/80 bg-white/90 text-zinc-700 hover:bg-white shadow-sm'
                                        }`}
                                        style={
                                            activeStoryboardCanvasPickKind === 'startFrame'
                                                ? { cursor: `url('/选择首尾帧时.ico') 4 4, crosshair` }
                                                : undefined
                                        }
                                    >
                                        {activeStoryboardCanvasPickKind === 'startFrame'
                                            ? tUi("点击画布节点…")
                                            : tUi("从画布上选择")}
                                    </button>
                                </div>
                            )}
                        </div>
                        
                        {/* 尾帧 */}
                        <div 
                            className={`w-full aspect-video rounded-lg border relative group overflow-hidden transition-colors ${
                                isDark ? 'bg-white/[0.03] border-white/[0.07]' : 'bg-zinc-100/80 border-zinc-200/80'
                            }`}
                            onDrop={(e) => handleSingleImageDrop(e, 'endFrame')}
                            onDragOver={(e) => e.preventDefault()}
                        >
                            {(shot.endFrame as string) ? (
                                <>
                                    <img src={shot.endFrame as string} loading="lazy" decoding="async" className="w-full h-full object-cover" alt={tUi("尾帧")} />
                                    <button 
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            updateShot(nodeId, shot.id as string, { endFrame: '' });
                                        }}
                                        className={`absolute top-1 right-1 p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                                            isDark ? 'bg-black/60 hover:bg-red-600 text-white' : 'bg-white/80 hover:bg-red-500 text-zinc-600 hover:text-white'
                                        }`}
                                        title={tUi("清除尾帧")}
                                    >
                                        <X size={10} />
                                    </button>
                                    <div className={`absolute bottom-0 left-0 right-0 px-1 py-0.5 text-[8px] text-center ${
                                        isDark ? 'bg-emerald-900/80 text-emerald-300' : 'bg-emerald-500/80 text-white'
                                    }`}>
                                        {tUi("尾帧")}</div>
                                </>
                            ) : (
                                <div className={`w-full h-full flex flex-col items-center justify-center text-[10px] gap-1 ${
                                    isDark ? 'text-zinc-700' : 'text-zinc-400'
                                }`}>
                                    <ImageIcon size={14}/>
                                    <span>{tUi("尾帧")}</span>
                                </div>
                            )}
                            
                            {/* Hover Overlay for Upload */}
                            {!(shot.endFrame as string) && (
                                <label 
                                    className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs transition-opacity cursor-pointer"
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    <span className="flex flex-col items-center gap-1 pointer-events-none">
                                        <FolderOpen size={14}/>
                                        {tUi("选择尾帧")}</span>
                                    <input 
                                        type="file" 
                                        className="hidden" 
                                        accept="image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,.svg" 
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) {
                                                const reader = new FileReader();
                                                reader.onload = (ev) => updateShot(nodeId, shot.id as string, { endFrame: ev.target?.result as string });
                                                reader.readAsDataURL(file);
                                            }
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                </label>
                            )}
                            {!(shot.endFrame as string) && onStartStoryboardCanvasPick && (
                                <div className="absolute bottom-1 right-1 z-20">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            onStartStoryboardCanvasPick(nodeId, shot.id as string, 'endFrame');
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        title={
                                            activeStoryboardCanvasPickKind === 'endFrame'
                                                ? tUi("请点击画布上的「图片输入」或「AI绘画」节点")
                                                : tUi("从画布上的图片输入、AI绘画节点选取尾帧图")
                                        }
                                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-tight transition-colors ${
                                            activeStoryboardCanvasPickKind === 'endFrame'
                                                ? isDark
                                                    ? 'border border-amber-500/80 bg-amber-500/20 text-amber-200'
                                                    : 'border border-amber-500 bg-amber-50 text-amber-900'
                                                : isDark
                                                  ? 'bg-white/[0.09] text-zinc-200 hover:bg-white/[0.15]'
                                                  : 'border border-zinc-200/80 bg-white/90 text-zinc-700 hover:bg-white shadow-sm'
                                        }`}
                                        style={
                                            activeStoryboardCanvasPickKind === 'endFrame'
                                                ? { cursor: `url('/选择首尾帧时.ico') 4 4, crosshair` }
                                                : undefined
                                        }
                                    >
                                        {activeStoryboardCanvasPickKind === 'endFrame'
                                            ? tUi("点击画布节点…")
                                            : tUi("从画布上选择")}
                                    </button>
                                </div>
                            )}
                        </div>
                    </>
                ) : (
                    /* 原有的单个图片/视频预览区域 */
                    <div 
                        className={`w-full rounded-lg border relative group ${
                            getImageUrls(shot).length > 0 && !(shot.video_url as string)
                                ? 'min-h-[11rem] max-h-[22rem] aspect-auto overflow-visible'
                                : 'aspect-video overflow-hidden'
                        } ${isDark ? 'bg-white/[0.03] border-white/[0.07]' : 'bg-zinc-100/80 border-zinc-200/80'}`}
                        onDrop={handleShotDrop}
                        onDragOver={(e) => e.preventDefault()}
                    >
                        {(shot.video_url as string) ? (
                            <>
                                <StoryboardLazyShotVideo
                                    nodeId={nodeId}
                                    shotId={shot.id as string}
                                    videoUrl={shot.video_url as string}
                                    posterUrl={
                                        (shot.startFrame as string) ||
                                        (shot.image_url as string) ||
                                        getImageUrls(shot)[0] ||
                                        undefined
                                    }
                                    isDark={isDark}
                                    onDoubleClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (setLightboxItem && setLightboxOpen) {
                                            setLightboxItem({
                                                url: shot.video_url as string,
                                                type: 'video',
                                                prompt: (shot.prompt as string) || (shot.description as string) || `镜头 ${idx + 1}`
                                            });
                                            setLightboxOpen(true);
                                        }
                                    }}
                                />
                                <button 
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        updateShot(nodeId, shot.id as string, { video_url: '', status: 'draft' });
                                    }}
                                    className={`absolute top-1 right-1 p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity ${
                                        isDark ? 'bg-black/60 hover:bg-red-600 text-white' : 'bg-white/80 hover:bg-red-500 text-zinc-600 hover:text-white'
                                    }`}
                                    title={tUi("清除视频")}
                                >
                                    <X size={10} />
                                </button>
                            </>
                        ) : (shot.status as string) === 'generating' ? (
                            <div
                                className={`w-full h-full min-h-[10rem] ${
                                    isDark ? 'bg-[#1f1f1f]' : 'bg-zinc-100'
                                }`}
                                aria-hidden
                            />
                        ) : (() => {
                            const imageUrls = getImageUrls(shot).slice(0, maxShotRefImages);
                            const gridCols = getShotRefImageGridCols(imageUrls.length);
                            if (imageUrls.length > 0) {
                                return (
                                    <div
                                        className="w-full h-full min-h-[10rem] grid gap-1.5 pt-2.5 pl-2.5 pr-1.5 pb-1.5 overflow-y-auto overflow-x-visible rh-scroll-minimal content-start auto-rows-min"
                                        style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
                                        onDragOver={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            e.dataTransfer.dropEffect = 'move';
                                        }}
                                    >
                                        {imageUrls.map((url, imgIdx) => (
                                            <div
                                                key={`${imgIdx}-${url.length}-${url.slice(0, 12)}`}
                                                data-shot-image-reorder-thumb
                                                draggable
                                                className={`relative aspect-square rounded border group/img cursor-grab active:cursor-grabbing touch-none select-none overflow-visible ${
                                                    draggedShotImageIndex === imgIdx ? 'opacity-60 scale-95' : ''
                                                } ${isDark ? 'border-zinc-700 bg-[#1f1f1f]' : 'border-zinc-300 bg-white'}`}
                                                onMouseDown={(e) => e.stopPropagation()}
                                                onDragStart={(e) => {
                                                    if ((e.target as HTMLElement).closest('button')) {
                                                        e.preventDefault();
                                                        return;
                                                    }
                                                    e.dataTransfer.setData('text/plain', String(imgIdx));
                                                    e.dataTransfer.effectAllowed = 'move';
                                                    e.stopPropagation();
                                                    setDraggedShotImageIndex(imgIdx);
                                                }}
                                                onDragEnd={(e) => {
                                                    e.stopPropagation();
                                                    setDraggedShotImageIndex(null);
                                                }}
                                                onDragEnter={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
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
                                                    if (!Number.isNaN(from) && from !== imgIdx) {
                                                        handleReorderShotImages(from, imgIdx);
                                                    }
                                                }}
                                            >
                                                <div className="absolute inset-0 overflow-hidden rounded-[inherit]">
                                                    <ShotReferenceThumb
                                                        storedUrl={url}
                                                        displayUrlOverride={getShotReferenceDisplayUrl(
                                                            shot,
                                                            imgIdx,
                                                            url
                                                        )}
                                                        className="h-full w-full object-cover pointer-events-none"
                                                        alt={tUi("镜头 {0} - 图{1}", idx + 1, imgIdx + 1)}
                                                        isDark={isDark}
                                                        onDoubleClick={(e) => {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            if (setLightboxItem && setLightboxOpen) {
                                                                setLightboxItem({
                                                                    url: resolveShotReferenceLightboxUrl(url),
                                                                    type: 'image',
                                                                    prompt:
                                                                        (shot.prompt as string) ||
                                                                        (shot.description as string) ||
                                                                        `镜头 ${idx + 1} - 图${imgIdx + 1}`,
                                                                });
                                                                setLightboxOpen(true);
                                                            }
                                                        }}
                                                    />
                                                </div>
                                                <span
                                                    className={`pointer-events-none absolute left-0 top-0 z-[5] flex h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-[8px] font-semibold leading-none shadow-sm ${
                                                        isDark
                                                            ? 'border-zinc-500/80 bg-[#1f1f1f] text-white'
                                                            : 'border-zinc-300 bg-zinc-100 text-zinc-800'
                                                    }`}
                                                >
                                                    {imgIdx + 1}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        const thumbs = getShotImageThumbUrls(shot);
                                                        const paired = filterShotPairedImageArrays(
                                                            imageUrls,
                                                            thumbs,
                                                            imgIdx
                                                        );
                                                        updateShot(nodeId, shot.id as string, {
                                                            ...paired,
                                                            image_url: paired.image_urls[0] || '',
                                                        });
                                                    }}
                                                    className={`absolute right-0 top-0 z-[6] flex h-3.5 w-3.5 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full opacity-0 group-hover/img:opacity-100 transition-opacity ${
                                                        isDark
                                                            ? 'bg-red-600/90 hover:bg-red-600 text-white'
                                                            : 'bg-red-500/90 hover:bg-red-500 text-white'
                                                    }`}
                                                    title={tUi("删除图片")}
                                                >
                                                    <X size={10} />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                );
                            }
                            return (
                                <div className={`w-full h-full flex flex-col items-center justify-center text-[10px] gap-1 ${
                                    isDark ? 'text-zinc-500' : 'text-zinc-400'
                                }`}>
                                    <ImageIcon size={15} className="opacity-80"/>
                                    <span>{tUi("点击粘贴/拖入")}</span>
                                    <span className="text-[9px] opacity-75">
                                        {tUi("支持1-")}{maxShotRefImages}{tUi("张参考图（与视频节点一致）")}</span>
                                </div>
                            );
                        })()}
                        
                        {/* Hover Overlay for Upload */}
                        {!(shot.video_url as string) && getImageUrls(shot).length === 0 && (shot.status as string) !== 'generating' && (
                            <label 
                                className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-xs transition-opacity cursor-pointer"
                                onClick={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                            >
                                <span className="flex flex-col items-center gap-1 pointer-events-none">
                                    <FolderOpen size={14}/>
                                    {tUi("选择图片")}</span>
                                <input 
                                    type="file" 
                                    className="hidden" 
                                    accept="image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,.svg" 
                                    multiple
                                    onChange={handleShotImageUpload}
                                    onClick={(e) => e.stopPropagation()}
                                />
                            </label>
                        )}
                        
                        {/* 右下角：从画布选择参考图 + 本地上传补充 */}
                        {!(shot.video_url as string) &&
                            (shot.status as string) !== 'generating' &&
                            getImageUrls(shot).length < maxShotRefImages &&
                            onStartStoryboardCanvasPick && (
                                <div className="absolute bottom-1 right-1 z-20 flex flex-wrap items-center justify-end gap-1 max-w-[min(100%,11rem)]">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            e.preventDefault();
                                            onStartStoryboardCanvasPick(nodeId, shot.id as string, 'ref');
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        title={
                                            activeStoryboardCanvasPickKind === 'ref'
                                                ? tUi("请点击画布上的「图片输入」或「AI绘画」节点")
                                                : tUi("从画布上的图片输入、AI绘画节点选取图片")
                                        }
                                        className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-tight transition-colors ${
                                            activeStoryboardCanvasPickKind === 'ref'
                                                ? isDark
                                                    ? 'border border-amber-500/80 bg-amber-500/20 text-amber-200'
                                                    : 'border border-amber-500 bg-amber-50 text-amber-900'
                                                : isDark
                                                  ? 'bg-white/[0.09] text-zinc-200 hover:bg-white/[0.15]'
                                                  : 'border border-zinc-200/80 bg-white/90 text-zinc-700 hover:bg-white shadow-sm'
                                        }`}
                                        style={
                                            activeStoryboardCanvasPickKind === 'ref'
                                                ? { cursor: `url('/选择首尾帧时.ico') 4 4, crosshair` }
                                                : undefined
                                        }
                                    >
                                        {activeStoryboardCanvasPickKind === 'ref' ? tUi("点击画布节点…") : tUi("从画布上选择")}
                                    </button>
                                    {getImageUrls(shot).length > 0 && (
                                        <label
                                            className={`shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer ${
                                                isDark
                                                    ? 'bg-black/60 hover:bg-blue-600 text-white'
                                                    : 'bg-white/80 hover:bg-blue-500 text-zinc-600 hover:text-white'
                                            }`}
                                            onClick={(e) => e.stopPropagation()}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            title={tUi("添加更多图片")}
                                        >
                                            <Plus size={12} />
                                            <input
                                                type="file"
                                                className="hidden"
                                                accept="image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,.svg"
                                                multiple
                                                onChange={handleShotImageUpload}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </label>
                                    )}
                                </div>
                            )}
                    </div>
                )}
            </div>

            {/* Content */}
            <div
                className={`flex-1 min-w-0 flex flex-col gap-2 relative ${
                    promptEditorExpanded ? 'min-h-[16rem]' : 'min-h-[8rem]'
                }`}
            >
                {/* Control Bar：轻量自动换行参数条，避免窄宽下遮挡与横向滚动条 */}
                <div
                    ref={shotToolbarRef}
                    className="qiaodoumayi-aux-gen-toolbar flex flex-wrap items-center gap-1 max-w-full overflow-visible pb-0.5 shrink-0 min-h-[26px]"
                    onWheel={(e) => e.stopPropagation()}
                >
                    <div className="qiaodoumayi-aux-gen-params flex min-w-0 flex-1 flex-wrap items-center gap-1">
                    {/* 模型选择（与视觉反推节点同一套 Portal 下拉样式） */}
                    {setActiveDropdown && (
                        <VideoModelDropdown
                            scopeId={shotScopeId}
                            dropdownType="storyboard-shot-video-model"
                            value={currentModel}
                            models={videoModelOptions}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            className="shrink-0"
                            onSelect={(newModel) => {
                                if (isWan30VideoFamily(newModel)) {
                                    const updates: Record<string, unknown> = {
                                        model: newModel,
                                        ratio: '16:9',
                                        resolution: '1080P',
                                        duration: '5s',
                                        wanAudio: true,
                                        promptExtend: false,
                                        wanWatermark: false,
                                    };
                                    applyPlatformGroupMemoryToSettings(newModel, updates);
                                    updateShot(nodeId, shot.id as string, updates);
                                    return;
                                }
                                const newResolutions = getResolutionsForModel(newModel);
                                const safeRes = newModel === METASO_HAPPYWAN_MODEL.id
                                    ? newResolutions.find(option => option === currentResolution.toLowerCase()) || '720p'
                                    : newResolutions.includes(currentResolution) ? currentResolution : newResolutions[0] || '1080P';
                                const newDurations = getDurationsForModel(newModel, safeRes);
                                const newRatios = getRatiosForModel(newModel);
                                const updates: Record<string, unknown> = {
                                    model: newModel,
                                    resolution: safeRes,
                                    duration: newDurations.includes(currentDuration) ? currentDuration : newModel === METASO_HAPPYWAN_MODEL.id ? '5s' : newDurations[0],
                                    ratio: newRatios.includes(currentRatio) ? currentRatio : newRatios[0],
                                };
                                applyPlatformGroupMemoryToSettings(newModel, updates);
                                updateShot(nodeId, shot.id as string, updates);
                            }}
                        />
                    )}
                    
                    {/* 比例 / 时长（与视频模型选择同一套 Portal 下拉，向下展开） */}
                    {setActiveDropdown && (
                        <>
                            {ratioOptions.length > 0 ? (
                                <NodeParamDropdown
                                    scopeId={shotScopeId}
                                    dropdownType="storyboard-shot-ratio"
                                    value={currentRatio}
                                    options={ratioOptions.map((r) => ({ value: r, label: r }))}
                                    isDark={isDark}
                                    activeDropdown={activeDropdown}
                                    setActiveDropdown={setActiveDropdown}
                                    onSelect={(ratio) => updateShot(nodeId, shot.id as string, { ratio })}
                                    minMenuWidth={72}
                                    className="shrink-0"
                                />
                            ) : null}
                            <NodeParamDropdown
                                scopeId={shotScopeId}
                                dropdownType="storyboard-shot-duration"
                                value={currentDuration}
                                options={durationOptions.map((d) => ({
                                    value: d,
                                    label: d.replace('s', '秒'),
                                }))}
                                isDark={isDark}
                                activeDropdown={activeDropdown}
                                setActiveDropdown={setActiveDropdown}
                                onSelect={(duration) => updateShot(nodeId, shot.id as string, { duration })}
                                minMenuWidth={72}
                                className="shrink-0"
                            />
                        </>
                    )}

                    {showThirdPartyPlatformUi ? (
                        <PlatformGroupPicker
                            nodeId={shotScopeId}
                            platformGroup={shotPlatformGroup}
                            modelName={currentModelConfig?.modelName || currentModel}
                            modelId={currentModel}
                            modelConfigId={currentModel}
                            uiResolution={currentResolution}
                            isDark={isDark}
                            onGroupChange={(group) => updateShot(nodeId, shot.id as string, { platformGroup: group })}
                            buttonVariant="bare"
                            menuPlacement="below"
                            className="!w-auto !max-w-none shrink-0"
                        />
                    ) : null}

                    {/* 分辨率（Grok / Hailuo / Veo / Kling / Wan 等：与模型选择同款 Portal 下拉，向下展开） */}
                    {setActiveDropdown && showShotResolutionDropdown && shotResolutionDropdownOptions.length > 0 && (
                        <NodeParamDropdown
                            scopeId={shotScopeId}
                            dropdownType="storyboard-shot-resolution"
                            value={
                                shotResolutionDropdownOptions.includes(currentResolution)
                                    ? currentResolution
                                    : shotResolutionDropdownOptions[0]
                            }
                            options={shotResolutionDropdownOptions.map((res) => ({ value: res, label: res }))}
                            isDark={isDark}
                            activeDropdown={activeDropdown}
                            setActiveDropdown={setActiveDropdown}
                            onSelect={(newRes) => {
                                const updates: Record<string, unknown> = { resolution: newRes };
                                if (isHailuo) {
                                    const newDurations = getDurationsForModel(currentModel, newRes);
                                    updates.duration = newDurations.includes(currentDuration)
                                        ? currentDuration
                                        : newDurations[0];
                                }
                                updateShot(nodeId, shot.id as string, updates);
                            }}
                            minMenuWidth={72}
                            className="shrink-0"
                        />
                    )}

                    {/* 可灵：主体选择（与 AI 视频节点同步） */}
                    {(isKlingOmni || showsKlingSubjectUiModel(currentModel)) && onOpenKlingSubject && (
                        <>
                            <button
                                type="button"
                                onClick={(e) => { 
                                    e.stopPropagation(); 
                                    onOpenKlingSubject(); 
                                }}
                                onMouseDown={(e) => e.stopPropagation()}
                                className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition-colors ${
                                    ((shot.klingSubjects as string[]) || []).length > 0
                                        ? isDark ? 'bg-transparent border-white/50 text-white' : 'bg-cyan-500/30 border-cyan-400 text-cyan-700'
                                        : isDark ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                                }`}
                                title={((shot.klingSubjects as string[]) || []).length > 0 ? tUi("已选择 {0} 个主体", ((shot.klingSubjects as string[]) || []).length) : tUi("选择可灵主体")}
                            >
                                <Camera size={12} />
                                <span>{((shot.klingSubjects as string[]) || []).length > 0 ? `${(shot.klingSubjects as string[]).length}` : tUi("主体")}</span>
                            </button>
                            {/* 显示已选择的主体名称 */}
                            {((shot.klingSubjects as string[]) || []).length > 0 && klingSubjectLibrary && (
                                <div className="flex items-center gap-1 flex-wrap">
                                    {(shot.klingSubjects as string[]).slice(0, 3).map((subjectId) => {
                                        const subject = klingSubjectLibrary.find(s => s.id === subjectId);
                                        if (!subject) return null;
                                        return (
                                            <span 
                                                key={subjectId}
                                                className={`px-1.5 py-0.5 text-[9px] rounded border ${
                                                    isDark 
                                                        ? 'bg-transparent border-white/30 text-white' 
                                                        : 'bg-cyan-50 text-cyan-700 border-cyan-200'
                                                }`}
                                                title={subject.name}
                                            >
                                                {subject.name}
                                            </span>
                                        );
                                    })}
                                    {((shot.klingSubjects as string[]) || []).length > 3 && (
                                        <span className={`text-[9px] ${isDark ? 'text-white/70' : 'text-zinc-500'}`}>
                                            +{((shot.klingSubjects as string[]) || []).length - 3}
                                        </span>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                    
                    {/* Kling Omni 视频上传按钮（与 AI 视频节点同步） */}
                    {isKlingOmni && onOpenKlingVideo && (
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onOpenKlingVideo(); }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition-colors ${
                                (shot.klingVideoFile as File) || (shot.klingVideoUrl as string)
                                    ? isDark ? 'bg-transparent border-white/50 text-white' : 'bg-emerald-500/30 border-emerald-400 text-emerald-700'
                                    : isDark ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                            }`}
                            title={(shot.klingVideoFile as File)?.name || (shot.klingVideoUrl as string) ? tUi("已上传视频") : tUi("上传视频")}
                        >
                            <Video size={12} />
                            <span>{(shot.klingVideoFile as File) || (shot.klingVideoUrl as string) ? tUi("视频✓") : tUi("视频")}</span>
                        </button>
                    )}
                    
                    {/* Kling Omni 图片上传按钮（与 AI 视频节点同步） */}
                    {isKlingOmni && onOpenKlingImage && (
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onOpenKlingImage(); }}
                            onMouseDown={(e) => e.stopPropagation()}
                            className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition-colors ${
                                ((shot.klingImages as Array<{ url: string; file: File }>) || []).length > 0
                                    ? isDark ? 'bg-transparent border-white/50 text-white' : 'bg-blue-500/30 border-blue-400 text-blue-700'
                                    : isDark ? 'bg-transparent border-white/30 hover:bg-white/5 text-white' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                            }`}
                            title={((shot.klingImages as Array<{ url: string; file: File }>) || []).length > 0 ? tUi("已上传 {0} 张图片", (shot.klingImages as Array<{ url: string; file: File }>).length) : tUi("上传图片")}
                        >
                            <ImagePlus size={12} />
                            <span>{((shot.klingImages as Array<{ url: string; file: File }>) || []).length > 0 ? tUi("图片({0})", (shot.klingImages as Array<{ url: string; file: File }>).length) : tUi("图片")}</span>
                        </button>
                    )}
                    
                    {/* Wan 2.6 音频配置（与 AI 视频节点同步） */}
                    {isWan26 && ((): React.ReactNode => {
                        const audioConfig = (shot.wan26AudioConfig as 'none' | 'auto' | 'upload') || 'none';
                        const audioFile = (shot.wan26AudioFile as File | null) || null;
                        const handleAudioFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
                            const file = e.target.files?.[0];
                            if (!file || !onWan26AudioFileSelected) return;
                            onWan26AudioFileSelected(file);
                            if (wan26AudioFileInputRef.current) wan26AudioFileInputRef.current.value = '';
                        };
                        return (
                            <>
                                <RoundedSelect isDark={isDark}
                                    value={audioConfig}
                                    onValueChange={(selectedValue) => {
                                        const v = selectedValue as 'none' | 'auto' | 'upload';
                                        updateShot(nodeId, shot.id as string, {
                                            wan26AudioConfig: v,
                                            ...(v !== 'upload' ? { wan26AudioFile: null, wan26AudioSegment: null } : {})
                                        });
                                        if (v === 'upload') setTimeout(() => wan26AudioFileInputRef.current?.click(), 100);
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    className={`text-xs px-2 py-1 rounded border outline-none transition-colors ${
                                        isDark
                                            ? audioConfig !== 'none' ? 'bg-transparent border-white/50 text-white' : 'bg-transparent border-white/30 text-white hover:bg-white/5'
                                            : audioConfig !== 'none' ? 'bg-purple-500/30 border-purple-400 text-purple-700' : 'bg-white border-zinc-300 text-zinc-800 hover:border-zinc-400'
                                    }`}
                                    title={audioConfig === 'none' ? tUi("无音频") : audioConfig === 'auto' ? tUi("自动配乐") : audioFile ? tUi("已上传音频") : tUi("上传音频")}
                                >
                                    <option value="none">{tUi("无音频")}</option>
                                    <option value="auto">{tUi("自动配乐")}</option>
                                    <option value="upload">{audioFile ? tUi("音频✓") : tUi("上传音频")}</option>
                                </RoundedSelect>
                                <input
                                    ref={wan26AudioFileInputRef}
                                    type="file"
                                    accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                                    onChange={handleAudioFileChange}
                                    className="hidden"
                                />
                            </>
                        );
                    })()}
                    
                    {/* Wan 2.6 多镜头叙事复选框（与 AI 视频节点同步） */}
                    {isWan26 && (
                        <label
                            className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border cursor-pointer transition-colors ${
                                isDark
                                    ? (shot.wan26MultiShot as boolean) ? 'bg-transparent border-white/50 text-white' : 'bg-transparent border-white/30 hover:bg-white/5 text-white'
                                    : (shot.wan26MultiShot as boolean) ? 'bg-purple-500/30 border-purple-400 text-purple-700' : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-600 border-zinc-300'
                            }`}
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi("多镜头叙事：生成包含多个镜头的视频")}
                        >
                            <input
                                type="checkbox"
                                checked={!!shot.wan26MultiShot}
                                onChange={(e) => updateShot(nodeId, shot.id as string, { wan26MultiShot: e.target.checked })}
                                className="w-3 h-3 cursor-pointer"
                                onClick={(e) => e.stopPropagation()}
                            />
                            <span>{tUi("多镜头")}</span>
                        </label>
                    )}
                    
                    {/* Sora 2 / Sora 2 Pro HD 开关（与 AI 视频节点同步） */}
                    {(currentModel === 'sora-2' || currentModel === 'sora-2-pro') && (
                        <label
                            className={`sketch-chat-web-chip shrink-0${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <input
                                type="checkbox"
                                checked={(shot.enableHD as boolean) || false}
                                onChange={(e) => updateShot(nodeId, shot.id as string, { enableHD: e.target.checked })}
                                onClick={(e) => e.stopPropagation()}
                                className="w-3 h-3 rounded"
                            />
                            <span className="whitespace-nowrap">HD</span>
                        </label>
                    )}
                    
                    {/* Veo/Hailuo/Kling/Vidu 首尾帧开关 - 与 API 常量 supportsStartEndFrames 同步 */}
                    {supportsFrames && (
                        <label
                            className={`sketch-chat-web-chip shrink-0${isDark ? ' sketch-chat-web-chip--dark' : ''}`}
                            title={tUi("Veo/Hailuo/Kling/Vidu 支持首尾帧")}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <input
                                type="checkbox"
                                checked={(shot.enableFrames as boolean) || false}
                                onChange={(e) => updateShot(nodeId, shot.id as string, { enableFrames: e.target.checked })}
                                onClick={(e) => e.stopPropagation()}
                                className="w-3 h-3 rounded"
                            />
                            <span className="whitespace-nowrap">{tUi("首尾帧")}</span>
                        </label>
                    )}

                    <button
                        type="button"
                        title={promptEditorExpanded ? tUi("收起提示词编辑") : tUi("展开提示词（占满当前镜头编辑区）")}
                        aria-label={promptEditorExpanded ? tUi("收起提示词") : tUi("展开提示词")}
                        onClick={(e) => {
                            e.stopPropagation();
                            setPromptEditorExpanded((v) => {
                                const next = !v;
                                if (next && setActiveDropdown) setActiveDropdown(null);
                                return next;
                            });
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className="ml-auto shrink-0 inline-flex items-center justify-center !px-1.5"
                    >
                        {promptEditorExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </button>
                    </div>
                </div>

                {/* 画面描述 / 提示词（展开：占满当前镜头内容区，仅编辑提示词） */}
                <div
                    className={`relative flex-1 flex flex-col gap-1 min-w-0 min-h-0 ${
                        promptEditorExpanded ? '' : 'min-h-[5.5rem]'
                    }`}
                >
                    {promptEditorExpanded ? (
                        <div
                            className={`flex flex-1 flex-col gap-1.5 min-h-[14rem] rounded-xl border px-3 py-2.5 box-border transition-colors ${
                                isDark ? 'bg-white/[0.03] border-white/[0.08] focus-within:border-white/[0.18]' : 'bg-white border-zinc-200/80 focus-within:border-zinc-400'
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <span className={`text-[10px] font-medium shrink-0 select-none ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                {tUi("提示词")}
                            </span>
                            <PromptTextareaWithAssetAtMention
                                data-node-type="storyboard-prompt"
                                data-node-id={nodeId}
                                data-shot-id={shot.id}
                                data-scrollable="true"
                                autoFocus
                                wrapperClassName="flex-1 flex flex-col min-h-0"
                                className={`flex-1 min-h-[12rem] w-full text-[12px] leading-[1.6] outline-none resize-none bg-transparent border-0 p-0 overflow-y-auto minimal-scrollbar ${
                                    isDark
                                        ? 'text-zinc-200 placeholder:text-zinc-500/80'
                                        : 'text-zinc-800 placeholder:text-zinc-400'
                                }`}
                                value={(shot.prompt as string) || ''}
                                placeholder={tUi("等待生成提示词… 输入 @ 打开我的资产库")}
                                onChange={(prompt) => updateShot(nodeId, shot.id as string, { prompt })}
                                isDark={isDark}
                                items={assetAtMentionItems}
                                categories={assetAtMentionCategories}
                                onSelectAsset={(item) => void onSelectAssetAtMention?.(item)}
                                enableAssetAtMention={!!onSelectAssetAtMention && assetAtMentionItems.length > 0}
                                referenceImages={shotReferenceImages}
                            />
                        </div>
                    ) : (
                        <>
                {/* Sora 角色库引用栏（与 AI 视频节点同步，仅当该镜头选 Sora 时显示） */}
                {currentModel.includes('sora') && characterLibrary.length > 0 && (
                    <div 
                        className="flex items-center gap-2 overflow-x-auto py-1 flex-1 rh-scroll-minimal border-b border-dashed mb-2"
                        style={{ borderColor: isDark ? 'rgba(63, 63, 70, 0.5)' : 'rgba(161, 161, 170, 0.5)' }}
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <span className={`text-[10px] shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>{tUi("角色库")}</span>
                        {(characterLibrary.slice(0, 8)).map((char) => {
                            const tag = `@${char.name}`;
                            const currentDesc = (shot.description as string) || '';
                            const isActive = currentDesc.includes(tag);
                            return (
                                <button
                                    key={char.id}
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const textarea = document.querySelector(`textarea[data-node-id="${nodeId}"][data-shot-id="${shot.id}"]`) as HTMLTextAreaElement;
                                        const currentValue = textarea ? textarea.value : currentDesc;
                                        const cursorPos = textarea?.selectionStart ?? currentValue.length;
                                        const newDesc = currentValue.slice(0, cursorPos) + ` ${tag} ` + currentValue.slice(cursorPos);
                                        updateShot(nodeId, shot.id as string, { description: newDesc });
                                        setTimeout(() => {
                                            if (textarea) {
                                                const newPos = cursorPos + tag.length + 2;
                                                textarea.setSelectionRange(newPos, newPos);
                                                textarea.focus();
                                            }
                                        }, 0);
                                    }}
                                    className={`relative shrink-0 transition-all ${isActive ? 'scale-110 opacity-100' : 'opacity-70 hover:opacity-100'}`}
                                    title={char.name}
                                    onMouseDown={(e) => e.stopPropagation()}
                                >
                                    {char.imageUrl ? (
                                        <img
                                            src={char.imageUrl}
                                            alt={char.name}
                                            className={`w-7 h-7 rounded-full object-cover border-2 ${isActive ? 'border-blue-500 ring-2 ring-blue-500' : 'border-transparent'}`}
                                        />
                                    ) : (
                                        <div className={`w-7 h-7 rounded-full border-2 flex items-center justify-center text-[10px] ${isDark ? 'bg-zinc-700 border-zinc-600' : 'bg-zinc-200 border-zinc-300'}`}>
                                            {(char.name || '?').slice(0, 1)}
                                        </div>
                                    )}
                                    <div className="absolute -bottom-0.5 -right-0.5 bg-black/50 rounded-full p-0.5">
                                        <Link size={8} className="text-green-400" />
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                )}
                
                <textarea
                    data-node-type="storyboard"
                    data-node-id={nodeId}
                    data-shot-id={shot.id}
                    data-scrollable="true"
                    className={`text-[13px] leading-[1.55] outline-none resize-none bg-transparent transition-all h-12 ${
                        isDark
                            ? 'text-zinc-200 placeholder:text-zinc-500/80'
                            : 'text-zinc-800 placeholder:text-zinc-400'
                    }`}
                    value={(shot.description as string) || ''}
                    placeholder={tUi("画面描述...")}
                    onChange={(e) => updateShot(nodeId, shot.id as string, { description: e.target.value })}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                />

                <div className={`px-2.5 py-2 rounded-lg border transition-colors ${
                    isDark ? 'bg-white/[0.03] border-white/[0.06] focus-within:border-white/[0.16]' : 'bg-white border-zinc-200/80 focus-within:border-zinc-300'
                }`}>
                    <PromptTextareaWithAssetAtMention
                        data-node-type="storyboard-prompt"
                        data-node-id={nodeId}
                        data-shot-id={shot.id}
                        data-scrollable="true"
                        className={`w-full text-[12px] leading-[1.6] outline-none resize-none bg-transparent h-16 ${
                            isDark ? 'text-zinc-300 placeholder:text-zinc-500/80' : 'text-zinc-700 placeholder:text-zinc-400'
                        }`}
                        value={(shot.prompt as string) || ''}
                        placeholder={tUi("等待生成提示词… 输入 @ 打开资产库")}
                        onChange={(prompt) => updateShot(nodeId, shot.id as string, { prompt })}
                        isDark={isDark}
                        items={assetAtMentionItems}
                        categories={assetAtMentionCategories}
                        onSelectAsset={(item) => void onSelectAssetAtMention?.(item)}
                        enableAssetAtMention={!!onSelectAssetAtMention && assetAtMentionItems.length > 0}
                        referenceImages={shotReferenceImages}
                    />
                </div>

                {/* 标签和时间范围 */}
                <div className="flex gap-1 flex-wrap items-center mt-0.5">
                    {((shot.tags as string[]) || []).map((tag, tagIdx) => (
                        <span key={tagIdx} className={`px-1.5 py-0.5 text-[10px] rounded-md ${
                            isDark
                                ? 'bg-white/[0.06] text-zinc-400'
                                : 'bg-zinc-200/60 text-zinc-600'
                        }`}>{tag}</span>
                    ))}
                    {(shot.camera as string) && (
                        <span className={`px-1.5 py-0.5 text-[10px] rounded-md flex items-center gap-1 ${
                            isDark
                                ? 'bg-white/[0.06] text-zinc-400'
                                : 'bg-zinc-200/60 text-zinc-600'
                        }`}>
                            <Video size={9} className="opacity-80" /> {shot.camera as string}
                        </span>
                    )}
                    {(shot.time_range as string) && (
                        <span className={`text-[10px] ml-auto font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                            isDark ? 'bg-white/[0.05] text-zinc-400' : 'bg-zinc-100 text-zinc-500'
                        }`}>{shot.time_range as string}</span>
                    )}
                </div>
                        </>
                    )}
                </div>
            </div>

            {/* Actions：极简无框图标操作栏 */}
            <div className={`flex flex-col gap-1 justify-center border-l pl-2 shrink-0 relative ${
                isDark ? 'border-white/[0.07]' : 'border-zinc-200/80'
            }`}>
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        generateSingleShot(nodeId, shot);
                    }}
                    className={`p-1.5 rounded-md transition-colors active:scale-95 ${
                        (shot.status as string) === 'generating'
                            ? isDark
                                ? 'cursor-not-allowed text-zinc-600'
                                : 'cursor-not-allowed text-zinc-300'
                            : isDark
                                ? 'text-zinc-300 hover:bg-white/[0.09] hover:text-white'
                                : 'text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-900'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                    title={tUi("生成视频")}
                    disabled={(shot.status as string) === 'generating'}
                >
                    {(shot.status as string) === 'generating' ? (
                        <Loader2 size={13} className="animate-spin" />
                    ) : (
                        <Play size={13} fill="currentColor" />
                    )}
                </button>
                {/* 发送到 AI 视频节点 */}
                {onSendShotToGenVideo && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onSendShotToGenVideo(shot, idx);
                        }}
                        className={`p-1.5 rounded-md transition-colors ${
                            isDark
                                ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                                : 'text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        title={tUi("发送到 AI 视频节点")}
                    >
                        <Send size={13} />
                    </button>
                )}
                {/* 生成分镜序列按钮 */}
                {handleOpenGenerateSequenceModal && (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            handleOpenGenerateSequenceModal(shot);
                        }}
                        disabled={isGeneratingSequence}
                        className={`p-1.5 rounded-md transition-colors ${
                            isGeneratingSequence
                                ? isDark
                                    ? 'cursor-not-allowed text-zinc-600'
                                    : 'cursor-not-allowed text-zinc-300'
                                : isDark
                                    ? 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
                                    : 'text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900'
                        }`}
                        onMouseDown={(e) => e.stopPropagation()}
                        title={tUi("生成分镜序列")}
                    >
                        {isGeneratingSequence ? (
                            <Loader2 size={13} className="animate-spin" />
                        ) : (
                            <LayoutGrid size={13} />
                        )}
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => deleteShot(nodeId, shot.id as string)}
                    className={`p-1.5 rounded-md transition-colors ${
                        isDark
                            ? 'text-zinc-500 hover:bg-white/[0.08] hover:text-red-400'
                            : 'text-zinc-400 hover:bg-red-50 hover:text-red-600'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                    title={tUi("删除镜头")}
                >
                    <Trash2 size={13} />
                </button>
            </div>
        </div>
    );
};

// ============================================
// 宫格视图组件
// ============================================
interface GridViewProps {
    shots: Array<Record<string, unknown>>;
    isDark: boolean;
    onShotClick: (shot: Record<string, unknown>) => void;
    node?: CanvasNode;
    apiConfigs?: ApiConfig[];
    globalApiKey?: string;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId?: () => string;
}

const GridView: React.FC<GridViewProps> = ({ shots, isDark, onShotClick, node, apiConfigs, globalApiKey, setNodes, generateId }) => {
    useUiLanguage();
    // 获取图片数组（支持向后兼容）
    const getImageUrls = useCallback((shot: Record<string, unknown>): string[] => getShotImageUrls(shot), []);

    // 根据数量决定网格布局（使用 useMemo 优化计算）
    const gridCols = useMemo(() => {
        if (shots.length <= 4) return 2;
        if (shots.length <= 9) return 3;
        if (shots.length <= 16) return 4;
        return 5; // 超过16个镜头使用5列
    }, [shots.length]);

    return (
        <div className="flex flex-col h-full">
            <div
                className={`flex-1 overflow-y-auto minimal-scrollbar p-3 min-h-0 ${shots.length > 0 ? '' : 'flex flex-col'}`}
                onWheel={(e) => e.stopPropagation()}
            >
            {shots.length > 0 ? (
                <div
                    className="grid gap-2"
                    style={{
                        gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
                    }}
                >
                    {shots.map((shot, idx) => (
                        <div
                            key={shot.id as string}
                            className={`aspect-video rounded-xl border overflow-hidden relative group cursor-pointer transition-colors ${
                                isDark
                                    ? 'border-white/[0.07] bg-white/[0.025] hover:border-white/[0.16]'
                                    : 'border-zinc-200/80 bg-zinc-50 hover:border-zinc-300'
                            }`}
                            onClick={() => onShotClick(shot)}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={shot.description ? tUi("镜头 {0}: {1}", idx + 1, shot.description as string) : tUi("镜头 {0}", idx + 1)}
                        >
                            {(() => {
                                const imageUrls = getImageUrls(shot);
                                if (imageUrls.length > 0) {
                                    return (
                                        <div className={`w-full h-full ${
                                            imageUrls.length === 1 ? '' : 
                                            imageUrls.length === 2 ? 'grid grid-cols-2 gap-0.5' : 
                                            'grid grid-cols-2 gap-0.5'
                                        }`}>
                                            {imageUrls
                                                .slice(
                                                    0,
                                                    getStoryboardShotMaxRefImages((shot.model as string) || undefined)
                                                )
                                                .map((url, imgIdx) => (
                                                <ShotReferenceThumb
                                                    key={imgIdx}
                                                    storedUrl={url}
                                                    displayUrlOverride={getShotReferenceDisplayUrl(
                                                        shot,
                                                        imgIdx,
                                                        url
                                                    )}
                                                    className={`object-cover rounded ${
                                                        imageUrls.length === 1 ? 'w-full h-full' : 
                                                        imageUrls.length === 2 ? 'w-full h-full' : 
                                                        imgIdx === 0 ? 'col-span-2 h-1/2' : 'w-full h-1/2'
                                                    }`}
                                                    alt={tUi("镜头 {0} - 图片 {1}", idx + 1, imgIdx + 1)}
                                                    isDark={isDark}
                                                />
                                            ))}
                                        </div>
                                    );
                                }
                                return (
                                    <div className={`w-full h-full flex flex-col items-center justify-center ${
                                        isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                                    }`}>
                                        <Grid3X3 size={20} className={`mb-1 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`} />
                                        <span className={`text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                            {tUi("镜头 ")}{idx + 1}
                                        </span>
                                    </div>
                                );
                            })()}
                            {/* 镜头编号标签 */}
                            <div className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-xs font-medium ${
                                isDark ? 'bg-black/60 text-white' : 'bg-white/80 text-zinc-700'
                            }`}>
                                {idx + 1}
                            </div>
                            {/* 生成状态指示 */}
                            {!!(shot.status === 'generating') && (
                                <div className={`absolute top-1 right-1 px-1.5 py-0.5 rounded ${
                                    isDark ? 'bg-zinc-800/90 text-zinc-100' : 'bg-zinc-900/85 text-white'
                                }`}>
                                    <Loader2 size={10} className="animate-spin" />
                                </div>
                            )}
                            {/* Hover时显示描述和参数（类似图二的卡片效果） */}
                            {!!(shot.description_zh || shot.description) && (
                                <div className={`absolute bottom-0 left-0 right-0 p-2 rounded-b bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity ${
                                    isDark ? 'text-white' : 'text-white'
                                }`}>
                                    <div className="text-xs font-medium line-clamp-2">
                                        {shot.description_zh as string || shot.description as string || ''}
                                    </div>
                                    {/* 镜头参数标签 */}
                                    {!!(shot.model || shot.ratio || shot.duration) && (
                                        <div className="flex flex-wrap gap-1 mt-1">
                                            {!!shot.model && (
                                                <span className="px-1.5 py-0.5 bg-white/15 rounded text-[10px]">
                                                    {(shot.model as string).toUpperCase()}
                                                </span>
                                            )}
                                            {!!shot.ratio && (
                                                <span className="px-1.5 py-0.5 bg-white/15 rounded text-[10px]">
                                                    {shot.ratio as string}
                                                </span>
                                            )}
                                            {!!shot.duration && (
                                                <span className="px-1.5 py-0.5 bg-white/15 rounded text-[10px]">
                                                    {shot.duration as string}
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-1.5 select-none">
                    <Grid3X3 size={24} className={isDark ? 'text-zinc-600' : 'text-zinc-300'} />
                    <span className={`text-[12px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                        {tUi("暂无分镜，请添加或同步分析结果")}
                    </span>
                </div>
            )}
            </div>
        </div>
    );
};

// 使用 React.memo 优化性能，避免不必要的重渲染
const ShotItem = React.memo(ShotItemComponent, (prevProps, nextProps) => {
    // 只有这些关键 props 变化时才重新渲染
    return (
        prevProps.shot === nextProps.shot &&
        prevProps.isDark === nextProps.isDark &&
        prevProps.idx === nextProps.idx &&
        prevProps.apiConfigs === nextProps.apiConfigs &&
        prevProps.onSendShotToGenVideo === nextProps.onSendShotToGenVideo &&
        prevProps.handleOpenGenerateSequenceModal === nextProps.handleOpenGenerateSequenceModal &&
        prevProps.activeStoryboardCanvasPickKind === nextProps.activeStoryboardCanvasPickKind &&
        prevProps.onStartStoryboardCanvasPick === nextProps.onStartStoryboardCanvasPick &&
        prevProps.activeDropdown === nextProps.activeDropdown &&
        prevProps.videoModelOptions === nextProps.videoModelOptions &&
        prevProps.assetAtMentionItems === nextProps.assetAtMentionItems &&
        prevProps.onSelectAssetAtMention === nextProps.onSelectAssetAtMention
    );
});

// ============================================
// 表格视图组件
// ============================================
interface TableViewProps {
    shots: Array<Record<string, unknown>>;
    isDark: boolean;
    updateShot: (nodeId: string, shotId: string, updates: Record<string, unknown>) => void;
    deleteShot: (nodeId: string, shotId: string) => void;
    nodeId: string;
    selectedShots: Set<string>;
    setSelectedShots: React.Dispatch<React.SetStateAction<Set<string>>>;
    onBatchDelete: () => void;
    onBatchDownload: () => void;
    isBatchDownloading: boolean;
}

const TableView: React.FC<TableViewProps> = ({
    shots,
    isDark,
    updateShot,
    deleteShot,
    nodeId,
    selectedShots,
    setSelectedShots,
    onBatchDelete,
    onBatchDownload,
    isBatchDownloading
}) => {
    useUiLanguage();
    // 获取图片数组（支持向后兼容）
    const getImageUrls = useCallback((shot: Record<string, unknown>): string[] => getShotImageUrls(shot), []);

    // 全选/取消全选
    const handleSelectAll = useCallback((checked: boolean) => {
        if (checked) {
            setSelectedShots(new Set(shots.map(s => s.id as string)));
        } else {
            setSelectedShots(new Set());
        }
    }, [shots, setSelectedShots]);

    // 单个选择切换
    const handleToggleSelect = useCallback((shotId: string) => {
        setSelectedShots(prev => {
            const newSet = new Set(prev);
            if (newSet.has(shotId)) {
                newSet.delete(shotId);
            } else {
                newSet.add(shotId);
            }
            return newSet;
        });
    }, [setSelectedShots]);

    return (
        <div data-storyboard-table className="flex flex-col h-full">
            {/* 表格工具栏 */}
            {shots.length > 0 && (
                <div className={`px-3 py-1.5 border-b flex items-center justify-between shrink-0 ${
                    isDark ? 'border-white/[0.07] bg-white/[0.015]' : 'border-zinc-200/80 bg-zinc-50/70'
                }`}>
                    <div className="flex items-center gap-2">
                        <input
                            type="checkbox"
                            checked={selectedShots.size === shots.length && shots.length > 0}
                            onChange={(e) => handleSelectAll(e.target.checked)}
                            className="cursor-pointer"
                            onMouseDown={(e) => e.stopPropagation()}
                        />
                        <span className={`text-[11px] tabular-nums ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                            {tUi("已选择 ")}{selectedShots.size}{tUi(" 个镜头")}
                        </span>
                    </div>
                    <div className="flex gap-1">
                        <button
                            type="button"
                            onClick={onBatchDownload}
                            disabled={selectedShots.size === 0 || isBatchDownloading}
                            className={`px-2 py-1 rounded-md text-[11px] transition-colors flex items-center gap-1 ${
                                selectedShots.size === 0 || isBatchDownloading
                                    ? (isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-zinc-400 cursor-not-allowed')
                                    : (isDark ? 'text-zinc-300 hover:bg-white/[0.08]' : 'text-zinc-700 hover:bg-zinc-200/70')
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                            title={tUi("下载选中镜头中已生成的视频")}
                        >
                            {isBatchDownloading ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
                            {isBatchDownloading ? tUi("下载中...") : tUi("批量下载")}
                        </button>
                        <button
                            type="button"
                            onClick={onBatchDelete}
                            disabled={selectedShots.size === 0}
                            className={`px-2 py-1 rounded-md text-[11px] transition-colors flex items-center gap-1 ${
                                selectedShots.size === 0
                                    ? (isDark ? 'text-zinc-600 cursor-not-allowed' : 'text-zinc-400 cursor-not-allowed')
                                    : (isDark ? 'text-red-400 hover:bg-red-500/15' : 'text-red-600 hover:bg-red-50')
                            }`}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            <Trash2 size={11} />
                            {tUi("批量删除")}
                        </button>
                    </div>
                </div>
            )}

            {/* 表格内容 */}
            <div className={`flex-1 overflow-y-auto overflow-x-auto minimal-scrollbar min-h-0 ${shots.length > 0 ? '' : 'flex flex-col'}`} style={{ height: 0 }}>
                {shots.length > 0 ? (
                    <table className={`w-full border-collapse text-[12px] ${
                        isDark ? 'text-zinc-300' : 'text-zinc-700'
                    }`}>
                        <thead className={`sticky top-0 z-10 text-[11px] font-medium ${
                            isDark ? 'bg-[#252527] text-zinc-400' : 'bg-zinc-50 text-zinc-500'
                        }`}>
                            <tr>
                                <th className={`px-2.5 py-2 border-b text-left w-10 whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>
                                    <input
                                        type="checkbox"
                                        checked={selectedShots.size === shots.length && shots.length > 0}
                                        onChange={(e) => handleSelectAll(e.target.checked)}
                                        className="cursor-pointer"
                                        onMouseDown={(e) => e.stopPropagation()}
                                    />
                                </th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[44px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("镜号")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[92px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("画面")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[200px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("中英画面描述")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[140px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("对白/旁白")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[68px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("角色")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[60px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("景别")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[60px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("角度")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[60px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("运镜")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[56px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("时长")}</th>
                                <th className={`px-2.5 py-2 border-b text-left min-w-[52px] whitespace-nowrap ${isDark ? 'border-white/[0.08]' : 'border-zinc-200'}`}>{tUi("操作")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {shots.map((shot) => (
                                <tr
                                    key={shot.id as string}
                                    className={`transition-colors ${
                                        isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-zinc-50/70'
                                    }`}
                                >
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <input
                                            type="checkbox"
                                            checked={selectedShots.has(shot.id as string)}
                                            onChange={() => handleToggleSelect(shot.id as string)}
                                            className="cursor-pointer"
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </td>
                                    <td className={`px-2.5 py-2 border-b tabular-nums ${isDark ? 'border-white/[0.06] text-zinc-500' : 'border-zinc-200/80 text-zinc-400'}`}>
                                        {String(shot.scene_index ?? '')}
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        {(() => {
                                            const imageUrls = getImageUrls(shot);
                                            if (imageUrls.length > 0) {
                                                return (
                                                    <div className={`flex gap-0.5 ${
                                                        imageUrls.length === 1 ? 'w-16' :
                                                        imageUrls.length === 2 ? 'w-28' :
                                                        'w-28'
                                                    }`}>
                                                        {imageUrls
                                                            .slice(
                                                                0,
                                                                getStoryboardShotMaxRefImages(
                                                                    (shot.model as string) || undefined
                                                                )
                                                            )
                                                            .map((url, imgIdx) => (
                                                            <ShotReferenceThumb
                                                                key={imgIdx}
                                                                storedUrl={url}
                                                                displayUrlOverride={getShotReferenceDisplayUrl(
                                                                    shot,
                                                                    imgIdx,
                                                                    url
                                                                )}
                                                                alt={tUi("图片 {0}", imgIdx + 1)}
                                                                className={`object-cover rounded-md ${
                                                                    imageUrls.length === 1 ? 'w-16 h-10' :
                                                                    imageUrls.length === 2 ? 'w-14 h-10 flex-1' :
                                                                    'w-9 h-10 flex-1'
                                                                }`}
                                                                isDark={isDark}
                                                            />
                                                        ))}
                                                    </div>
                                                );
                                            }
                                            return (
                                                <div className={`w-16 h-10 rounded-md flex items-center justify-center text-[10px] ${
                                                    isDark ? 'bg-white/[0.04] text-zinc-600' : 'bg-zinc-100 text-zinc-400'
                                                }`}>
                                                    {tUi("无图")}
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <div className="space-y-1">
                                            <input
                                                type="text"
                                                value={(shot.description_zh as string) || (shot.description as string) || ''}
                                                onChange={(e) => updateShot(nodeId, shot.id as string, { description_zh: e.target.value })}
                                                className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                    isDark
                                                        ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-200 placeholder:text-zinc-600'
                                                        : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-800 placeholder:text-zinc-400'
                                                }`}
                                                placeholder={tUi("中文描述")}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            />
                                            <input
                                                type="text"
                                                value={(shot.description_en as string) || ''}
                                                onChange={(e) => updateShot(nodeId, shot.id as string, { description_en: e.target.value })}
                                                className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                    isDark
                                                        ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-300 placeholder:text-zinc-600'
                                                        : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-600 placeholder:text-zinc-400'
                                                }`}
                                                placeholder="English Description"
                                                onMouseDown={(e) => e.stopPropagation()}
                                            />
                                        </div>
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <input
                                            type="text"
                                            value={(shot.dialogue as string) || ''}
                                            onChange={(e) => updateShot(nodeId, shot.id as string, { dialogue: e.target.value })}
                                            className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                isDark
                                                    ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-200 placeholder:text-zinc-600'
                                                    : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-800 placeholder:text-zinc-400'
                                            }`}
                                            placeholder={tUi("对白/旁白")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <input
                                            type="text"
                                            value={(shot.character as string) || ''}
                                            onChange={(e) => updateShot(nodeId, shot.id as string, { character: e.target.value })}
                                            className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                isDark
                                                    ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-200 placeholder:text-zinc-600'
                                                    : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-800 placeholder:text-zinc-400'
                                            }`}
                                            placeholder={tUi("角色")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <input
                                            type="text"
                                            value={(shot.shot_size as string) || ''}
                                            onChange={(e) => updateShot(nodeId, shot.id as string, { shot_size: e.target.value })}
                                            className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                isDark
                                                    ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-200 placeholder:text-zinc-600'
                                                    : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-800 placeholder:text-zinc-400'
                                            }`}
                                            placeholder={tUi("景别")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <input
                                            type="text"
                                            value={(shot.camera_angle as string) || ''}
                                            onChange={(e) => updateShot(nodeId, shot.id as string, { camera_angle: e.target.value })}
                                            className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                isDark
                                                    ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-200 placeholder:text-zinc-600'
                                                    : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-800 placeholder:text-zinc-400'
                                            }`}
                                            placeholder={tUi("角度")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <input
                                            type="text"
                                            value={(shot.camera as string) || ''}
                                            onChange={(e) => updateShot(nodeId, shot.id as string, { camera: e.target.value })}
                                            className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                isDark
                                                    ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-200 placeholder:text-zinc-600'
                                                    : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-800 placeholder:text-zinc-400'
                                            }`}
                                            placeholder={tUi("运镜")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <input
                                            type="text"
                                            value={(shot.duration as string) || ''}
                                            onChange={(e) => updateShot(nodeId, shot.id as string, { duration: e.target.value })}
                                            className={`w-full px-1.5 py-1 text-[12px] border border-transparent rounded-md outline-none bg-transparent transition-colors ${
                                                isDark
                                                    ? 'hover:bg-white/[0.04] focus:bg-white/[0.06] focus:border-white/20 text-zinc-200 placeholder:text-zinc-600'
                                                    : 'hover:bg-zinc-100 focus:bg-white focus:border-zinc-300 text-zinc-800 placeholder:text-zinc-400'
                                            }`}
                                            placeholder={tUi("时长")}
                                            onMouseDown={(e) => e.stopPropagation()}
                                        />
                                    </td>
                                    <td className={`px-2.5 py-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-zinc-200/80'}`}>
                                        <button
                                            type="button"
                                            onClick={() => deleteShot(nodeId, shot.id as string)}
                                            className={`p-1.5 rounded-md transition-colors ${
                                                isDark
                                                    ? 'text-zinc-500 hover:bg-white/[0.08] hover:text-red-400'
                                                    : 'text-zinc-400 hover:bg-red-50 hover:text-red-600'
                                            }`}
                                            onMouseDown={(e) => e.stopPropagation()}
                                            title={tUi("删除")}
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : (
                    <div className="flex-1 flex flex-col items-center justify-center gap-1.5 select-none">
                        <Table size={24} className={isDark ? 'text-zinc-600' : 'text-zinc-300'} />
                        <span className={`text-[12px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                            {tUi("暂无分镜，请添加或同步分析结果")}
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
};

export const StoryboardNodeInline = memo(StoryboardNodeInlineComponent);
export default StoryboardNodeInline;
