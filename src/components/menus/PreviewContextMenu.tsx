import type { ImageProcessRequest } from '../../features/imageProcess/imageProcess';
import type { GenerationDocumentSession } from '../../app/generation/generationDocumentSession';
import { startExpandImageTask, type ExpandImageTask } from '../../app/generation/expandImage/expandImagePublication';
import { captureRefreshCanvasWrites } from '../../app/generation/generationDocumentCanvasWrites';
import type { ExpandSubmissionContext } from '../../app/generation/expandImage/expandImageSubmission';
import React, { useState, useRef, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { CanvasActionMenu, CanvasActionMenuItem } from './CanvasActionMenu';
import { 
    MessageSquare, 
    CopyPlus,
    ArrowUpRight,
    Square,
    Grid3X3,
    ChevronRight,
    LayoutGrid,
    Minimize2,
    Image as ImageIcon,
    ImageMinus,
    BookOpenCheck,
} from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { splitGridImage, split2x2Image, splitImageByRegions, registerDisplayUrlAssetId, getFullBlobForDisplayUrl, type CropRect } from '../../utils/helpers';
import { contentStore } from '../../utils/contentStore';
import { createNode } from '../../utils/nodeFactory';
import { FreeSplitModal } from '../modals/FreeSplitModal';
import { addItemsToEagle, checkEagleAvailable } from '../../services/eagleService';
import {
    extractFrameFromVideo,
    persistExtractedFrameForInputImage,
    stabilizeBlobUrlForVideoExtraction,
} from '../../utils/videoFrameExtract';
import { patchInputImageAssetSettings } from '../../utils/editImageHistoryLocalCache';

/** 从源节点获取裁切后节点的命名前缀 */
function getBaseNameForSplit(sourceNode?: CanvasNode | null): string {
    let base = sourceNode?.nodeName?.trim();
    if (!base || base === '未命名节点') {
        const prompt = sourceNode?.prompt && typeof sourceNode.prompt === 'string' ? sourceNode.prompt : '';
        base = prompt.replace(/\.[^/.]+$/, '').trim();
    }
    return base || '图片';
}

/** AI 绘画/视频等节点：多图 assetId 可能在顶层或 settings（与 GenImageVideoNodeInline / useGeneration 写入位置一致） */
function getSourceMjAssetIds(source: CanvasNode | undefined | null): string[] | undefined {
    if (!source) return undefined;
    const top = (source as unknown as { _previewMjAssetIds?: (string | undefined)[] })._previewMjAssetIds;
    if (Array.isArray(top) && top.some((x) => typeof x === 'string' && x.length > 0)) {
        return top.map((x) => (typeof x === 'string' ? x : '')).filter(Boolean);
    }
    const st = (source.settings || {}) as Record<string, unknown>;
    const fullMj = st._mjAssetIds;
    if (Array.isArray(fullMj) && fullMj.some((x) => typeof x === 'string' && String(x).length > 0)) {
        return fullMj.map((x) => String(x ?? '')).filter(Boolean);
    }
    const generated = (st.generatedImages as Array<{ assetId?: string }> | undefined) || [];
    const fromGen = generated.map((g) => (typeof g?.assetId === 'string' ? g.assetId : '')).filter(Boolean);
    if (fromGen.length) return fromGen;
    const previewMj = st._mjPreviewAssetIds;
    if (Array.isArray(previewMj) && previewMj.length) {
        return previewMj.map((x) => String(x ?? '')).filter(Boolean);
    }
    return undefined;
}

function getSourceContentAssetId(source: CanvasNode | undefined | null): string | undefined {
    if (!source) return undefined;
    const top = (source as unknown as { _contentAssetId?: string })._contentAssetId;
    if (typeof top === 'string' && top.length > 0) return top;
    const st = (source.settings || {}) as Record<string, unknown>;
    const sid = st._contentAssetId;
    return typeof sid === 'string' && sid.length > 0 ? sid : undefined;
}
import { ExpandModal } from '../modals/ExpandModal';
import type { ApiConfig } from '../../config/api.types';
import { xianyiRemoveBackgroundHttp } from '../../utils/xianyiRmbg';
import {
    buildMosaicInputImageOssSettings,
    createInputImageNodesFromCropSplits,
    getGenNodeOssDisplayUrl,
    getGenNodeOssOriginalUrl,
    isGlobalOssUploadEnabled,
    isOssPublicHttpUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    pickInputImageOssOriginalUrl,
    resolveInputImageNodeContentForCrop,
} from '../../utils/globalOssMaterial';
import { genNodeDisplayUrlMatchesOss, resolveAssetIdForGenNodeDisplay, resolveGenNodeOriginalUrlForCropExpand } from '../../utils/genNodeOutputUrl';
import { cloneImageUrlToOwnedBlobUrl } from '../../utils/image';
import { isCanvasLocalCacheMode, isLocalCanvasDisplayUrl } from '../../utils/canvasStorageMode';
import { buildGenNodeInputImageDrop, buildGenNodeVideoDrop, canvasNodeTypeForMediaDrop, defaultCanvasNodeSizeForMediaDrop, resolveUrlForInputImageCanvas } from '../../utils/inputImageCanvasDrop';

// 安全导入 Scissors 图标，如果不存在则使用 Square 作为备用
// 使用动态导入避免运行时错误
import * as LucideIcons from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import type { CanvasTransferContent } from '../../app/projectPersistence/canvasTransfer';

const Scissors = (LucideIcons as any).Scissors || Square;

interface PreviewContextMenuItem {
    url: string;
    type: string;
    sourceNode?: CanvasNode;
    selectedUrls?: string[];
    selectedIndices?: number[]; // 多选时的索引，用于从本地取原图
    prompt?: string; // 上游生成节点的提示词，发送到 Eagle 时保存到 annotation
    /** 仅视频：右键时记录的播放进度（秒），用于提取当前帧 */
    videoCurrentTime?: number;
    /** 来源节点 / 历史项 id，发送到对话时作 pending token */
    id?: string;
    /** 本地缓存 assetId，发送到对话时优先引用，勿先 decode 原图 */
    _assetId?: string;
}

interface PreviewContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    item: PreviewContextMenuItem | null;
}

interface PreviewContextMenuProps {
    documentSession?: GenerationDocumentSession;
    previewContextMenu: PreviewContextMenuState;
    setPreviewContextMenu: React.Dispatch<React.SetStateAction<PreviewContextMenuState>>;
    /** 裁切/拆分时在源节点上显示进度条 */
    setCroppingNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    isDark: boolean;
    nodes: CanvasNode[];
    view: { x: number; y: number; zoom: number };
    canvasPortalEl?: HTMLElement | null;
    selectedNodeIds: Set<string>;
    setChatFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setIsChatOpen: React.Dispatch<React.SetStateAction<boolean>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<import('../../types').Connection[]>>;
    generateId: () => string;
    splitImageToShots?: (nodeId: string, imageUrl: string, gridLayout: { rows: number; cols: number }) => Promise<unknown>;
    runExpandImage?: (originalImageUrl: string, targetRatio: string, prompt: string, config: ApiConfig, scale?: number, scaleW?: number, scaleH?: number, resolution?: string) => Promise<string[] | null>;
    imageConfigs?: ApiConfig[];
    history?: HistoryItem[];
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setLightboxItem?: (item: { url: string; type: string; prompt?: string } | HistoryItem | null) => void;
    setLightboxOpen?: (open: boolean) => void;
    toastError?: (message: string) => void;
    toastSuccess?: (message: string) => void;
    onSaveToMaterialLibrary?: (request: { url: string; name: string; type?: 'image' | 'video' | 'audio' | 'file'; assetId?: string }) => void;
    onProcessImage?: (request: ImageProcessRequest) => void;
    onSendToOtherCanvas?: (content: CanvasTransferContent) => void;
    onRememberResult?: (item: PreviewContextMenuItem) => void;
}

export const PreviewContextMenu: React.FC<PreviewContextMenuProps> = ({
    documentSession,
    previewContextMenu,
    setPreviewContextMenu,
    setCroppingNodeId,
    isDark,
    nodes,
    view,
    canvasPortalEl,
    selectedNodeIds,
    setChatFiles,
    setIsChatOpen,
    setNodes,
    setConnections,
    generateId,
    splitImageToShots,
    runExpandImage,
    imageConfigs = [],
    history = [],
    setHistory,
    setLightboxItem,
    setLightboxOpen,
    toastError,
    toastSuccess,
    onSaveToMaterialLibrary,
    onSendToOtherCanvas,
    onProcessImage,
    onRememberResult,
}) => {
    useUiLanguage();
    const getNodeDomElement = (nodeId: string): HTMLElement | null => {
        const all = document.querySelectorAll<HTMLElement>('.node-wrapper[data-node-id]');
        for (const el of Array.from(all)) {
            if (el.dataset.nodeId === nodeId) return el;
        }
        return null;
    };
    const hideExpandSourceDom = (nodeId: string) => {
        const el = getNodeDomElement(nodeId);
        if (!el) return;
        el.style.opacity = '0';
        el.style.visibility = 'hidden';
        el.style.pointerEvents = 'none';
    };
    const restoreExpandSourceNode = (sourceNode?: CanvasNode) => {
        const lease = documentSession?.lease();
        if (!sourceNode || (lease && !lease.isCurrent())) return;
        const el = getNodeDomElement(sourceNode.id);
        if (el) {
            el.style.removeProperty('opacity');
            el.style.removeProperty('visibility');
            el.style.removeProperty('pointer-events');
        }
        setNodes((prev) =>
            lease && !lease.isCurrent() ? prev : prev.map((n) =>
                n.id === sourceNode.id
                    ? { ...n, settings: { ...(n.settings || {}), _expandSourceHidden: undefined } }
                    : n
            )
        );
    };
    const [showCropSubmenu, setShowCropSubmenu] = useState(false);
    const [freeSplitModal, setFreeSplitModal] = useState<{ imageUrl: string; sourceNode?: CanvasNode } | null>(null);
    const [expandModal, setExpandModal] = useState<{ imageUrl: string; sourceNode?: CanvasNode } | null>(null);
    const pendingExpandRef = useRef<ExpandImageTask | null>(null);
    const menuRootRef = useRef<HTMLDivElement | null>(null);
    const closeMenuTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const submenuCloseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    /** 将 URL 转为 base64 data URL（用于 blob/本地资源，Eagle 支持 data: 导入） */
    const urlToDataUrl = async (url: string): Promise<string> => {
        if (url.startsWith('data:')) return url;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`无法加载: ${res.status}`);
        const blob = await res.blob();
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    };

    /** 从历史记录中根据 assetId/URL 匹配该图对应的提示词 */
    const findPromptFromHistory = (): string | undefined => {
        const item = previewContextMenu.item;
        if (!item) return undefined;
        const source = item.sourceNode;
        const mjAssetIds = getSourceMjAssetIds(source);
        const contentAssetId = getSourceContentAssetId(source);
        const indices = item.selectedIndices ?? [];
        const selectedUrls = item.selectedUrls || [item.url];
        // 优先用 assetId 匹配历史记录
        const aidToMatch = mjAssetIds?.length ? mjAssetIds[indices[0] ?? 0] : contentAssetId;
        if (aidToMatch) {
            const h = history.find((h) => {
                const hid = (h as any)._assetId;
                const mjIds = (h as any)._mjAssetIds as string[] | undefined;
                if (hid === aidToMatch) return true;
                if (mjIds?.includes(aidToMatch)) return true;
                return false;
            });
            if (h) {
                const p = (h.prompt || (h as { positivePrompt?: string }).positivePrompt || '').trim();
                return p || undefined;
            }
        }
        // 备用：按 URL 匹配（考虑 history 可能为 blob/缩放 URL）
        const urlToMatch = selectedUrls[0];
        if (urlToMatch) {
            const h = history.find((h) => {
                if (h.url === urlToMatch) return true;
                if (h.mjImages?.some((u) => u === urlToMatch)) return true;
                return false;
            });
            if (h) {
                const p = (h.prompt || (h as { positivePrompt?: string }).positivePrompt || '').trim();
                return p || undefined;
            }
        }
        return undefined;
    };

    /** 发送到 Eagle 端：图片/视频均支持，提示词从历史记录匹配后保存到 annotation */
    const handleSendToEagle = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) return;
        if (!toastSuccess || !toastError) {
            toastError?.('未配置 Toast');
            return;
        }
        try {
            const ok = await checkEagleAvailable();
            if (!ok) {
                toastError('请先启动 Eagle 应用');
                closeMenu();
                return;
            }
            const promptFromHistory = findPromptFromHistory();
            const source = item.sourceNode;
            const sourceSettings = (source?.settings || {}) as Record<string, unknown>;
            const stitchedFull = sourceSettings._stitchedFullUrl as string | undefined;
            const stitchedPreview = sourceSettings._stitchedPreviewUrl as string | undefined;

            // 若当前是宫格拼接后的缩略图，则发送到 Eagle 时使用原始大图
            let selectedUrls = item.selectedUrls || [item.url];
            if (stitchedFull && stitchedPreview && selectedUrls.length === 1 && selectedUrls[0] === stitchedPreview) {
                selectedUrls = [stitchedFull];
            } else if (source && item.type !== 'video') {
                selectedUrls = selectedUrls.map((u, i) => {
                    const oss = getGenNodeOssOriginalUrl(
                        source,
                        item.selectedIndices?.[i] ?? i
                    );
                    return oss || u;
                });
            }

            const mjAssetIds = getSourceMjAssetIds(source);
            const contentAssetId = getSourceContentAssetId(source);
            const indices = item.selectedIndices ?? [];
            const urlsToSend: string[] = [];
            for (let i = 0; i < selectedUrls.length; i++) {
                const url = selectedUrls[i];
                const aid = mjAssetIds?.length ? mjAssetIds[indices[i] ?? i] : contentAssetId;
                let resolved = url;
                if (aid && !url?.includes('video') && !url?.includes('audio')) {
                    try {
                        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                        if (localCacheManager.isAvailable() && localCacheManager.hasAsset(aid)) {
                            const result = await localCacheManager.readAsset(aid);
                            if (result?.blob) {
                                resolved = URL.createObjectURL(result.blob);
                            }
                        }
                        if (resolved === url) {
                            const { assetStore } = await import('../../utils/assetStore');
                            const blob = await assetStore.getAssetBlob(aid);
                            if (blob) resolved = URL.createObjectURL(blob);
                        }
                    } catch {}
                }
                if (resolved === url && !url.startsWith('data:')) {
                    try {
                        const res = await fetch(url);
                        if (res.ok) {
                            const blob = await res.blob();
                            resolved = URL.createObjectURL(blob);
                        }
                    } catch {}
                }
                urlsToSend.push(resolved);
            }
            if (!urlsToSend.length) {
                toastError('无法解析素材地址');
                closeMenu();
                return;
            }
            const prompt = (promptFromHistory || item.prompt || '').trim() || undefined;
            const fallbackExt = item.type === 'video' ? 'mp4' : item.type === 'audio' ? 'mp3' : 'jpg';
            const { isTauriAssetProtocolUrl } = await import('../../utils/canvasStorageMode');
            const items = await Promise.all(
                urlsToSend.map(async (u, i) => {
                    let finalUrl = u;
                    // Eagle 拉不到 blob / asset.localhost，需物化为 data:
                    if (
                        u.startsWith('blob:') ||
                        isTauriAssetProtocolUrl(u) ||
                        (u.startsWith('/') && !u.startsWith('http')) ||
                        !/^https?:\/\//i.test(u)
                    ) {
                        finalUrl = await urlToDataUrl(u);
                    }
                    const dataMime = finalUrl.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase() || '';
                    let ext = fallbackExt;
                    if (dataMime === 'image/jpeg' || dataMime === 'image/jpg') ext = 'jpg';
                    else if (dataMime === 'image/png') ext = 'png';
                    else if (dataMime === 'image/webp') ext = 'webp';
                    else if (dataMime === 'image/gif') ext = 'gif';
                    else if (dataMime.startsWith('video/')) ext = dataMime.includes('webm') ? 'webm' : 'mp4';
                    const name = `Preview-${Date.now()}${urlsToSend.length > 1 ? `-${i + 1}` : ''}.${ext}`;
                    return { url: finalUrl, name, annotation: prompt };
                })
            );
            await addItemsToEagle(items);
            toastSuccess(`已发送 ${items.length} 个素材到 Eagle`);
        } catch (e) {
            toastError(e instanceof Error ? e.message : '发送到 Eagle 失败');
        }
        closeMenu();
    };

    const resolveUrlForVideoExtraction = async (rawUrl: string): Promise<string> => {
        let url = rawUrl;
        if (contentStore.isContentRef(url)) {
            try {
                await contentStore.init();
                const contentId = contentStore.extractId(url);
                const resolved = await contentStore.get(contentId);
                if (resolved) url = resolved;
            } catch (e) {
                console.warn('[PreviewContextMenu] content_ref 解析失败（视频提取帧将尝试用原始URL）:', e);
            }
        }
        return url;
    };

    const handleExtractVideoFirstLastFrames = async () => {
        const item = previewContextMenu.item;
        const source = item?.sourceNode;
        if (!item?.url || item.type !== 'video' || !source) {
            closeMenu();
            return;
        }
        closeMenu();
        let revokeStable: (() => void) | null = null;
        try {
            const resolvedUrl = await resolveUrlForVideoExtraction(item.url);
            const { url: extractionUrl, revoke } = await stabilizeBlobUrlForVideoExtraction(resolvedUrl);
            revokeStable = revoke;

            const v = document.createElement('video');
            v.muted = true;
            v.playsInline = true;
            v.crossOrigin = extractionUrl.startsWith('http') ? 'anonymous' : null;
            await new Promise<void>((resolve, reject) => {
                v.onloadedmetadata = () => resolve();
                v.onerror = () => reject(v.error);
                v.src = extractionUrl;
            });
            const duration = v.duration || 0;
            v.remove();

            const lastTime = Math.max(0, duration - 0.05);
            const [firstFrameDataUrl, lastFrameDataUrl] = await Promise.all([
                extractFrameFromVideo(extractionUrl, 0, { preserveOriginal: true, quality: 0.95 }),
                extractFrameFromVideo(extractionUrl, lastTime, { preserveOriginal: true, quality: 0.95 }),
            ]);
            const [firstPersisted, lastPersisted] = await Promise.all([
                persistExtractedFrameForInputImage(firstFrameDataUrl, 'first', { sourceNodeId: source.id }),
                persistExtractedFrameForInputImage(lastFrameDataUrl, 'last', { sourceNodeId: source.id }),
            ]);

            const nodeW = source.width ?? 300;
            const nodeH = source.height ?? 200;
            const gap = 24;
            const firstId = generateId();
            const lastId = generateId();
            const firstNode = createNode(firstId, 'input-image', source.x + nodeW + gap, source.y, '首帧', firstPersisted.settings, nodes || []);
            const lastNode = createNode(lastId, 'input-image', source.x + nodeW + gap * 2 + nodeW, source.y, '尾帧', lastPersisted.settings, nodes || []);

            setNodes((prev) => [
                ...prev,
                { ...firstNode, content: firstPersisted.content, width: nodeW, height: nodeH },
                { ...lastNode, content: lastPersisted.content, width: nodeW, height: nodeH },
            ]);
        } catch (e) {
            console.error('[PreviewContextMenu] 提取视频首尾帧失败:', e);
            toastError?.('提取视频首尾帧失败');
        } finally {
            revokeStable?.();
        }
    };

    const handleExtractVideoCurrentFrame = async () => {
        const item = previewContextMenu.item;
        const source = item?.sourceNode;
        if (!item?.url || item.type !== 'video' || !source) {
            closeMenu();
            return;
        }
        closeMenu();
        let revokeStable: (() => void) | null = null;
        try {
            const resolvedUrl = await resolveUrlForVideoExtraction(item.url);
            const { url: extractionUrl, revoke } = await stabilizeBlobUrlForVideoExtraction(resolvedUrl);
            revokeStable = revoke;
            const t = Number.isFinite(item.videoCurrentTime) ? (item.videoCurrentTime as number) : 0;
            const frameDataUrl = await extractFrameFromVideo(extractionUrl, t, { preserveOriginal: true, quality: 0.95 });
            const persisted = await persistExtractedFrameForInputImage(frameDataUrl, 'current', {
                sourceNodeId: source.id,
            });

            const nodeW = source.width ?? 300;
            const nodeH = source.height ?? 200;
            const gap = 24;
            const frameId = generateId();
            const frameNode = createNode(frameId, 'input-image', source.x + nodeW + gap, source.y, '当前帧', persisted.settings, nodes || []);
            setNodes((prev) => [...prev, { ...frameNode, content: persisted.content, width: nodeW, height: nodeH }]);
        } catch (e) {
            console.error('[PreviewContextMenu] 提取视频当前帧失败:', e);
            toastError?.('提取视频当前帧失败');
        } finally {
            revokeStable?.();
        }
    };

    const handleOpenFreeSplit = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) return;
        // OSS URL 模式优先秒开原图直链，避免先闪生产历史缩略图
        let openUrl = item.url;
        try {
            const source = item.sourceNode;
            if (source?.type === 'input-image') {
                const live = nodes?.find((n) => n.id === source.id) ?? source;
                const oss = pickInputImageOssOriginalUrl(live);
                if (oss) openUrl = oss;
            } else if (source && (source.type === 'gen-image' || source.type === 'gen-video')) {
                const oss = getGenNodeOssOriginalUrl(source);
                if (oss) openUrl = oss;
            }
        } catch {
            /* 仍用 item.url 秒开 */
        }
        setFreeSplitModal({ imageUrl: openUrl, sourceNode: item.sourceNode });
        closeMenu();
        void (async () => {
            try {
                const imageUrl = (await resolveMenuOriginalUrl(item)) || openUrl;
                setFreeSplitModal((prev) =>
                    prev && prev.sourceNode?.id === item.sourceNode?.id
                        ? { ...prev, imageUrl }
                        : prev,
                );
            } catch {
                /* 弹窗内仍会再解析 */
            }
        })();
    };

    const handleFreeSplitConfirm = async (regions: CropRect[]) => {
        if (!freeSplitModal?.imageUrl || regions.length === 0) return;
        const nodeId = freeSplitModal.sourceNode?.id;
        if (nodeId && setCroppingNodeId) {
            flushSync(() => setCroppingNodeId(nodeId));
        }
        try {
            let splitUrl = freeSplitModal.imageUrl;
            const liveSource =
                (nodes || []).find((n) => n.id === freeSplitModal.sourceNode?.id) ??
                freeSplitModal.sourceNode;
            if (liveSource?.type === 'input-image') {
                const resolved = await resolveInputImageNodeContentForCrop(liveSource);
                if (resolved) splitUrl = resolved;
            } else if (liveSource?.type === 'gen-image' || liveSource?.type === 'gen-video') {
                const st = (liveSource.settings || {}) as Record<string, unknown>;
                const idx = Math.max(0, Number(st.selectedMjImageIndex ?? 0));
                const resolved = await resolveGenNodeOriginalUrlForCropExpand(
                    liveSource,
                    splitUrl,
                    idx,
                );
                if (resolved) splitUrl = resolved;
            }
            const croppedImages = await splitImageByRegions(splitUrl, regions);
            const source = freeSplitModal.sourceNode;
            const originX = source ? source.x + source.width + 20 : view.x + 100;
            const originY = source ? source.y : view.y + 100;
            const count = croppedImages.length;
            const cols = Math.ceil(Math.sqrt(count));
            const nodeSize = count <= 4 ? 260 : count <= 9 ? 240 : count <= 16 ? 200 : 160;
            const spacing = count <= 4 ? 20 : count <= 9 ? 60 : count <= 16 ? 50 : 40;
            const baseName = getBaseNameForSplit(source);
            const newNodes = await createInputImageNodesFromCropSplits(
                croppedImages,
                {
                    originX,
                    originY,
                    cols,
                    nodeWidth: nodeSize,
                    nodeHeight: nodeSize,
                    spacingW: nodeSize + spacing,
                    spacingH: nodeSize + spacing,
                    baseName,
                },
                generateId,
            );
            setNodes((prev) => [...prev, ...newNodes]);
            setFreeSplitModal(null);
        } catch (e) {
            console.error('[PreviewContextMenu] 自由裁切失败:', e);
            setFreeSplitModal(null);
        } finally {
            setCroppingNodeId?.(null);
        }
    };

    const resolveMenuOriginalUrl = async (item: PreviewContextMenuItem): Promise<string> => {
        const source = item.sourceNode;
        const rawIdx =
            item.selectedIndices?.[0] ??
            Number((source?.settings as Record<string, unknown> | undefined)?.selectedMjImageIndex ?? 0);
        const imageIdx = Number.isFinite(rawIdx) ? Math.max(0, rawIdx) : 0;

        if (source && item.type !== 'video' && item.type !== 'audio') {
            if (!isCanvasLocalCacheMode()) {
                const ossOriginal = getGenNodeOssOriginalUrl(source, imageIdx);
                if (ossOriginal && genNodeDisplayUrlMatchesOss(item.url, source, imageIdx)) {
                    return ossOriginal;
                }
            }
            if (source.type === 'input-image') {
                const liveSource = nodes?.find((n) => n.id === source.id) ?? source;
                const cropUrl = await resolveInputImageNodeContentForCrop(liveSource);
                if (cropUrl) return cropUrl;
            }
        }

        return resolveExpandOriginalUrl(item);
    };

    const resolveExpandOriginalUrl = async (item: PreviewContextMenuItem): Promise<string> => {
        const source = item.sourceNode;
        if (!source || item.type === 'video' || item.type === 'audio') return item.url;

        const sourceSettings = (source.settings || {}) as Record<string, unknown>;
        const rawSelectedIndex = item.selectedIndices?.[0] ?? Number(sourceSettings.selectedMjImageIndex ?? 0);
        const selectedIndex = Number.isFinite(rawSelectedIndex) ? Math.max(0, rawSelectedIndex) : 0;
        const displayUrl = item.url;

        if (source.type === 'gen-image' || source.type === 'gen-video') {
            try {
                const fromGen = await resolveGenNodeOriginalUrlForCropExpand(
                    source,
                    displayUrl,
                    selectedIndex,
                );
                if (fromGen) return fromGen;
            } catch {
                /* fallback below */
            }
        }

        const mjAssetIds = getSourceMjAssetIds(source);
        const contentAssetId = getSourceContentAssetId(source);
        const blobMappedId = displayUrl.startsWith('blob:')
            ? (await import('../../utils/helpers')).getAssetIdForDisplayBlobUrl(displayUrl)
            : null;
        const assetId =
            blobMappedId ||
            resolveAssetIdForGenNodeDisplay(source, displayUrl, selectedIndex) ||
            (mjAssetIds?.length
                ? mjAssetIds[Math.min(selectedIndex, mjAssetIds.length - 1)]
                : undefined) ||
            (displayUrl === String(source.content || '').trim() ? contentAssetId : undefined);

        const compactRelPath =
            typeof sourceSettings._compactOriginalRelPath === 'string'
                ? sourceSettings._compactOriginalRelPath.trim()
                : '';

        if (displayUrl) {
            try {
                const fullBlob = await getFullBlobForDisplayUrl(
                    displayUrl,
                    assetId || null,
                    compactRelPath || null,
                );
                if (fullBlob) {
                    const blobUrl = URL.createObjectURL(fullBlob);
                    if (assetId) registerDisplayUrlAssetId(blobUrl, assetId);
                    return blobUrl;
                }
            } catch {
                /* fallback below */
            }
        }

        if (assetId) {
            try {
                const { readLocalOriginalAssetAsUrl } = await import('../../utils/historyLocalAssetResolve');
                const remoteHint =
                    typeof sourceSettings._localOriginalUrlHint === 'string'
                        ? sourceSettings._localOriginalUrlHint.trim()
                        : undefined;
                const fromLocal = await readLocalOriginalAssetAsUrl(assetId, remoteHint);
                if (fromLocal && (!isCanvasLocalCacheMode() || isLocalCanvasDisplayUrl(fromLocal))) {
                    if (fromLocal.startsWith('blob:')) registerDisplayUrlAssetId(fromLocal, assetId);
                    return fromLocal;
                }
            } catch (e) {
                console.warn('[PreviewContextMenu] 扩图读取本地缓存原图失败，尝试其他来源:', e);
            }

            try {
                const { assetStore } = await import('../../utils/assetStore');
                const fallbackUrl = await assetStore.getAssetUrl(assetId);
                if (fallbackUrl && (!isCanvasLocalCacheMode() || isLocalCanvasDisplayUrl(fallbackUrl))) {
                    if (fallbackUrl.startsWith('blob:')) registerDisplayUrlAssetId(fallbackUrl, assetId);
                    return fallbackUrl;
                }
            } catch {
                // ignore, fallback below
            }
        }

        if (contentStore.isContentRef(item.url)) {
            try {
                await contentStore.init();
                const resolved = await contentStore.get(contentStore.extractId(item.url));
                if (resolved) return resolved;
            } catch {
                // ignore, fallback below
            }
        }

        if (isCanvasLocalCacheMode()) {
            if (source.type === 'input-image') {
                const liveSource = nodes?.find((n) => n.id === source.id) ?? source;
                const cropUrl = await resolveInputImageNodeContentForCrop(liveSource);
                if (cropUrl) return cropUrl;
            }
            if (isLocalCanvasDisplayUrl(item.url)) return item.url;
            return '';
        }

        return item.url;
    };

    const preloadImageUrl = (url: string): Promise<void> => {
        if (!url || url.startsWith('data:')) return Promise.resolve();
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = url;
            if (img.complete) resolve();
        });
    };

    const handleOpenExpand = async () => {
        const lease = documentSession?.lease();
        const valid = () => !lease || lease.isCurrent();
        if (!valid()) return;
        const item = previewContextMenu.item;
        if (item?.url && runExpandImage) {
            closeMenu();

            let expandImageUrl = await resolveMenuOriginalUrl(item);
            if (!valid()) return;
            const originalUrl = expandImageUrl;
            if (expandImageUrl.startsWith('blob:') || expandImageUrl.startsWith('data:')) {
                try {
                    expandImageUrl = await cloneImageUrlToOwnedBlobUrl(expandImageUrl);
                } catch {
                    return;
                }
            }
            await preloadImageUrl(expandImageUrl);
            if (!valid()) {
                if (expandImageUrl !== originalUrl && expandImageUrl.startsWith("blob:")) URL.revokeObjectURL(expandImageUrl);
                return;
            }

            if (item.sourceNode?.id) {
                hideExpandSourceDom(item.sourceNode.id);
                setNodes((prev) =>
                    valid() ? prev.map((n) =>
                        n.id === item.sourceNode!.id
                            ? { ...n, settings: { ...(n.settings || {}), _expandSourceHidden: true } }
                            : n
                    ) : prev
                );
            }
            setExpandModal({ imageUrl: expandImageUrl, sourceNode: item.sourceNode });
        }
    };

    /** 智能抠图（鲜艺）：预览右键走本地 HTTP 接口（localhost:30092/rmbg） */
    const handleRemoveBackgroundXianyi = async () => {
        const writes = captureRefreshCanvasWrites(setNodes, documentSession);
        if (!writes.isCurrent()) return;
        const item = previewContextMenu.item;
        const source = item?.sourceNode;
        if (!item?.url || !source || item.type === 'video') {
            closeMenu();
            return;
        }

        closeMenu();
        if (setCroppingNodeId && source.id) {
            flushSync(() => setCroppingNodeId(source.id));
        }

        try {
            let imageUrl = await resolveMenuOriginalUrl(item);
            if (contentStore.isContentRef(imageUrl)) {
                await contentStore.init();
                const contentId = contentStore.extractId(imageUrl);
                const resolved = await contentStore.get(contentId);
                if (!resolved) throw new Error('无法解析图片内容');
                imageUrl = resolved;
            }

            const inputBlob = await fetch(imageUrl).then((r) => r.blob());
            const outBlob = await xianyiRemoveBackgroundHttp(inputBlob, { crop: false });

            const assetId = `cutout_xianyi_${source.id}_${Date.now()}`;
            const { assetStore } = await import('../../utils/assetStore');
            await assetStore.init();
            await assetStore.saveBlobAsset(assetId, outBlob, 'file://xianyi-rmbg-local');
            const cutoutUrl = await assetStore.getAssetUrl(assetId);
            if (!cutoutUrl) throw new Error('保存抠图到资源缓存失败');

            const baseName = getBaseNameForSplit(source);
            const originX = source.x + source.width + 24;
            const originY = source.y;
            const newNode: CanvasNode = {
                id: generateId(),
                type: 'input-image',
                nodeName: `${baseName}_抠图(鲜艺)`,
                x: originX,
                y: originY,
                width: source.width,
                height: source.height,
                content: cutoutUrl,
                prompt: '',
                settings: patchInputImageAssetSettings({}, assetId, cutoutUrl),
            };
            if (!writes.isCurrent()) return;
            writes.setNodes((prev) => [...prev, newNode]);
        } catch (e) {
            console.error('[PreviewContextMenu] 智能抠图（鲜艺）失败:', e);
            const msg = e instanceof Error ? e.message : String(e);
            const isConnRefused = /localhost:30092|ECONNREFUSED|Failed to fetch|网络|连接/i.test(msg);
            toastError?.(
                isConnRefused
                    ? '无法连接鲜艺本地接口（http://localhost:30092/rmbg）。请先打开鲜艺 AI 抠图桌面端后重试。'
                    : msg || '智能抠图（鲜艺）失败'
            );
        } finally {
            setCroppingNodeId?.(null);
        }
    };

    const handleExpandStartGenerate = (modelId?: string, modelName?: string, context?: ExpandSubmissionContext) => {
        if (!expandModal) return null;
        const source = expandModal.sourceNode;
        const task = startExpandImageTask({ documentSession, ...context, sourceNode: source,
            existingNodes: nodes, modelId, modelName, generateId, setNodes, setConnections, setHistory,
            onSettled: (finished, error) => {
                if (pendingExpandRef.current !== finished) return;
                pendingExpandRef.current = null;
                if (error) toastError?.(error.message || '扩图失败');
            },
        });
        if (!task) {
            toastError?.('本节点已有扩图任务，或当前项目尚未就绪');
            return null;
        }
        pendingExpandRef.current = task;
        restoreExpandSourceNode(source);
        setExpandModal(null);
        return task;
    };

    const closeMenu = () => {
        setPreviewContextMenu({ visible: false, x: 0, y: 0, item: null });
        setShowCropSubmenu(false);
        if (closeMenuTimeoutRef.current) {
            clearTimeout(closeMenuTimeoutRef.current);
            closeMenuTimeoutRef.current = null;
        }
        if (submenuCloseTimeoutRef.current) {
            clearTimeout(submenuCloseTimeoutRef.current);
            submenuCloseTimeoutRef.current = null;
        }
    };

    const handleMouseLeave = () => {
        closeMenu();
    };

    const handleSubmenuMouseLeave = () => {
        submenuCloseTimeoutRef.current = setTimeout(() => {
            setShowCropSubmenu(false);
        }, 200);
    };

    const handleMouseEnter = () => {
        if (closeMenuTimeoutRef.current) {
            clearTimeout(closeMenuTimeoutRef.current);
            closeMenuTimeoutRef.current = null;
        }
    };

    const handleSubmenuMouseEnter = () => {
        if (submenuCloseTimeoutRef.current) {
            clearTimeout(submenuCloseTimeoutRef.current);
            submenuCloseTimeoutRef.current = null;
        }
        if (closeMenuTimeoutRef.current) {
            clearTimeout(closeMenuTimeoutRef.current);
            closeMenuTimeoutRef.current = null;
        }
    };

    useEffect(() => {
        return () => {
            if (closeMenuTimeoutRef.current) {
                clearTimeout(closeMenuTimeoutRef.current);
            }
            if (submenuCloseTimeoutRef.current) {
                clearTimeout(submenuCloseTimeoutRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!previewContextMenu.visible) return;
        const closeIfPointerOutside = (e: PointerEvent) => {
            const root = menuRootRef.current;
            if (!root) return;
            const rect = root.getBoundingClientRect();
            const inside =
                e.clientX >= rect.left &&
                e.clientX <= rect.right &&
                e.clientY >= rect.top &&
                e.clientY <= rect.bottom;
            if (inside) return;
            setPreviewContextMenu({ visible: false, x: 0, y: 0, item: null });
            setShowCropSubmenu(false);
        };
        window.addEventListener('pointermove', closeIfPointerOutside, true);
        return () => window.removeEventListener('pointermove', closeIfPointerOutside, true);
    }, [previewContextMenu.visible, setPreviewContextMenu]);

    // 发送到当前对话：本地缓存优先 assetId 引用；勿先 resolve 原图（堆内存尖峰主因）
    const handleSendToChat = async () => {
        const item = previewContextMenu.item;
        if (item?.url) {
            const isImage = item.type !== 'video';
            const isVideo = item.type === 'video';
            const fileExt = isImage ? 'png' : 'mp4';
            const mimeType = isImage ? 'image/png' : 'video/mp4';
            const displayName = `Preview-${Date.now()}.${fileExt}`;
            const pendingToken = `preview_${item.id || item.sourceNode?.id || 'x'}_${Date.now()}`;

            // Composer 只需展示图 + assetId；原图延后到真正发送 API
            let content: string = String(item.url || '').trim();

            // 【修复打包后图片裂开】桌面拖入画布后预览的节点 url 可能为 content_ref，需先解析
            if (contentStore.isContentRef(content)) {
                try {
                    await contentStore.init();
                    const contentId = contentStore.extractId(content);
                    const resolved = await contentStore.get(contentId);
                    if (resolved) content = resolved;
                } catch (e) {
                    console.error('[PreviewContextMenu] content_ref 解析失败:', e);
                }
            }

            try {
                const { buildChatComposerMediaFromUrl, acceptChatListDisplayUrl } = await import(
                    '../../utils/chatLocalMedia'
                );
                const assetId =
                    String(
                        item._assetId ||
                            item.sourceNode?._contentAssetId ||
                            item.id ||
                            item.sourceNode?.id ||
                            '',
                    ).trim() || undefined;
                const seededPreview =
                    acceptChatListDisplayUrl(
                        String(
                            (item as { thumbnailUrl?: string }).thumbnailUrl ||
                                (item as { _ossThumbnailUrl?: string })._ossThumbnailUrl ||
                                content ||
                                '',
                        ).trim(),
                    ) || undefined;

                setIsChatOpen(true);
                closeMenu();

                if (seededPreview && (isImage || isVideo)) {
                    setChatFiles((prev) => [
                        ...prev,
                        {
                            name: displayName,
                            displayName,
                            type: mimeType,
                            preview: seededPreview,
                            isImage,
                            isVideo,
                            _pendingToken: pendingToken,
                        } as unknown as File,
                    ]);
                }

                const attachment = await buildChatComposerMediaFromUrl({
                    sourceUrl: content,
                    assetId,
                    seededPreview,
                    name: displayName,
                    isImage,
                    isVideo,
                    mimeType,
                    index: Date.now() % 100000,
                });
                if (!attachment) {
                    console.error('[PreviewContextMenu] 发送到对话失败：媒体落盘失败');
                    setChatFiles((prev) =>
                        prev.filter(
                            (f) => (f as { _pendingToken?: string })._pendingToken !== pendingToken,
                        ),
                    );
                    return;
                }
                setChatFiles((prev) => {
                    const idx = prev.findIndex(
                        (f) => (f as { _pendingToken?: string })._pendingToken === pendingToken,
                    );
                    const nextFile = attachment as unknown as File;
                    if (idx >= 0) {
                        const next = [...prev];
                        next[idx] = nextFile;
                        return next;
                    }
                    return [...prev, nextFile];
                });
            } catch (error) {
                console.error('[PreviewContextMenu] 发送到对话失败:', error);
                setChatFiles((prev) =>
                    prev.filter(
                        (f) => (f as { _pendingToken?: string })._pendingToken !== pendingToken,
                    ),
                );
            }
            return;
        }
        closeMenu();
    };

    const handleSendToCanvasAsThumbnail = () => {
        const item = previewContextMenu.item;
        if (item?.url && item.type !== 'video' && item.type !== 'audio') {
            const source = item.sourceNode;
            onProcessImage?.({
                name: source?.nodeName?.trim() || '图片',
                loadSource: async () => (await resolveMenuOriginalUrl(item)) || item.url,
                position: source ? { x: source.x + source.width + 20, y: source.y }
                    : { x: (window.innerWidth / 2 - view.x) / view.zoom, y: (window.innerHeight / 2 - view.y) / view.zoom },
            });
        }
        closeMenu();
    };

    // 发送到画布 - 支持多选网格排列
    const handleSendToCanvas = async () => {
        const item = previewContextMenu.item;
        const source = item?.sourceNode;
        const sourceSettings = (source?.settings || {}) as Record<string, unknown>;
        const stitchedFull = sourceSettings._stitchedFullUrl as string | undefined;
        const stitchedPreview = sourceSettings._stitchedPreviewUrl as string | undefined;
        const isStoryboardMosaic = !!sourceSettings._isStoryboardMosaic && typeof stitchedFull === 'string';

        // 【宫格拼接后的预览】单独逻辑：始终只发送一张完整拼接大图到画布
        if (isStoryboardMosaic && stitchedFull && source) {
            const originX = source ? source.x + source.width + 20 : view.x + 100;
            const originY = source ? source.y : view.y + 100;

            if (sourceSettings._ossUrlOnlyMode && isOssPublicHttpUrl(stitchedFull)) {
                const ossOriginal = String(sourceSettings[OSS_REMOTE_URL_SETTING_KEY] || stitchedFull).trim();
                const ossDisplay = String(
                    sourceSettings[OSS_THUMBNAIL_URL_SETTING_KEY] || stitchedPreview || stitchedFull,
                ).trim();
                const newNode: CanvasNode = {
                    id: generateId(),
                    type: 'input-image',
                    x: originX,
                    y: originY,
                    width: 320,
                    height: 280,
                    content: ossDisplay,
                    prompt: '',
                    settings: buildMosaicInputImageOssSettings(ossOriginal, ossDisplay),
                };
                setNodes((prev) => [...prev, newNode]);
                closeMenu();
                return;
            }

            let contentForNode = stitchedFull;
            try {
                const contentId = contentStore.extractId(stitchedFull);
                const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(contentId)) {
                    const cached = await localCacheManager.readAsset(contentId);
                    if (cached?.blob) {
                        const blobUrl = URL.createObjectURL(cached.blob);
                        try {
                            contentForNode = await contentStore.storeImageUrlAsRef(blobUrl);
                        } finally {
                            try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
                        }
                    }
                }
            } catch (e) {
                console.warn('[PreviewContextMenu] 从缓存目录读取拼接原图失败，使用 content_ref:', e);
            }

            const newNode: CanvasNode = {
                id: generateId(),
                type: 'input-image',
                x: originX,
                y: originY,
                width: 320,
                height: 280,
                content: contentForNode,
                prompt: '',
                settings: {
                    mediaType: 'image',
                    _mosaicRefFull: stitchedFull,
                    _mosaicRefPreview: stitchedPreview,
                },
            };

            setNodes(prev => [...prev, newNode]);
            closeMenu();
            return;
        }

        if (!item?.url) {
            closeMenu();
            return;
        }

        // 普通预览/多图预览：走原有多选网格逻辑
        let selectedUrls = item.selectedUrls || [item.url];
        const count = selectedUrls.length;
        
        // 确定网格布局（多选时网格排布）
        let cols = 1;
        let rows = 1;
        if (count === 4) {
            cols = 2;
            rows = 2;
        } else if (count === 9) {
            cols = 3;
            rows = 3;
        } else if (count > 1) {
            // 其他数量，尽量接近正方形
            cols = Math.ceil(Math.sqrt(count));
            rows = Math.ceil(count / cols);
        }
        
        const originX = source ? source.x + source.width + 20 : view.x + 100;
        const originY = source ? source.y : view.y + 100;
        const nodeWidth = 320;   // 节点宽度
        const nodeHeight = 280;  // 节点高度（增加以避免重叠）
        const horizontalGap = 100; // 水平间距
        const verticalGap = 100;   // 垂直间距
        
        // 【本地优先】有 assetId 时从本地缓存取原图发送，不访问 IDB/网络
        const mjAssetIds = getSourceMjAssetIds(source);
        const contentAssetId = getSourceContentAssetId(source);
        const indices = item.selectedIndices ?? (selectedUrls.length === 1 && contentAssetId ? [0] : []);
        
        const newNodes: CanvasNode[] = [];
        for (let i = 0; i < selectedUrls.length; i++) {
            const url = selectedUrls[i];
            let nodeContentUrl = url;
            let mediaType: 'image' | 'video' | 'audio' = 'image';
            const tileIdx = indices[i] ?? i;

            if (item.type === 'video' && source?.type === 'gen-video') {
                const drop = await buildGenNodeVideoDrop(source, url, tileIdx);
                if (drop) {
                    const { width, height } = defaultCanvasNodeSizeForMediaDrop(drop.mediaType);
                    const st = { ...drop.settings } as Record<string, unknown>;
                    const localId = String(st._localCacheAssetId || st._assetId || '').trim();
                    newNodes.push({
                        id: generateId(),
                        type: 'input-image',
                        x: originX + (i % cols) * (nodeWidth + horizontalGap),
                        y: originY + Math.floor(i / cols) * (nodeHeight + verticalGap),
                        width,
                        height,
                        content: drop.content,
                        prompt: '',
                        nodeName: drop.nodeName,
                        settings: st,
                        ...(drop.videoPosterUrl ? { videoPosterUrl: drop.videoPosterUrl } : {}),
                        ...(localId ? { _contentAssetId: localId } : {}),
                    });
                    continue;
                }
            }

            if (
                source &&
                (source.type === 'gen-image' || source.type === 'gen-video') &&
                item.type !== 'video' &&
                item.type !== 'audio'
            ) {
                const drop = await buildGenNodeInputImageDrop(source, url, tileIdx);
                if (drop) {
                    newNodes.push({
                        id: generateId(),
                        type: 'input-image' as const,
                        x: originX + (i % cols) * (nodeWidth + horizontalGap),
                        y: originY + Math.floor(i / cols) * (nodeHeight + verticalGap),
                        width: nodeWidth,
                        height: nodeHeight,
                        content: drop.content,
                        prompt: '',
                        nodeName: drop.nodeName,
                        settings: drop.settings,
                    });
                    continue;
                }
            }

            if (
                source?.type === 'preview' &&
                item.type !== 'video' &&
                item.type !== 'audio'
            ) {
                const previewIds = (source as unknown as { _previewMjAssetIds?: (string | undefined)[] })._previewMjAssetIds || [];
                const previewAid =
                    previewIds[tileIdx] ||
                    ((source as unknown as { _contentAssetId?: string })._contentAssetId || undefined);
                const drop = await resolveUrlForInputImageCanvas(url, {
                    assetId: previewAid,
                    nodeName: source.nodeName || undefined,
                });
                if (drop) {
                    newNodes.push({
                        id: generateId(),
                        type: 'input-image' as const,
                        x: originX + (i % cols) * (nodeWidth + horizontalGap),
                        y: originY + Math.floor(i / cols) * (nodeHeight + verticalGap),
                        width: nodeWidth,
                        height: nodeHeight,
                        content: drop.content,
                        prompt: '',
                        nodeName: drop.nodeName,
                        settings: drop.settings,
                        ...(previewAid ? { _contentAssetId: previewAid } : {}),
                    });
                    continue;
                }
            }

            const ossOriginal =
                source && item.type !== 'video' && item.type !== 'audio'
                    ? getGenNodeOssOriginalUrl(source, tileIdx)
                    : null;
            if (
                ossOriginal &&
                source &&
                isGlobalOssUploadEnabled() &&
                genNodeDisplayUrlMatchesOss(url, source, tileIdx)
            ) {
                const ossDisplay = getGenNodeOssDisplayUrl(source, tileIdx) || url;
                newNodes.push({
                    id: generateId(),
                    type: 'input-image' as const,
                    x: originX + (i % cols) * (nodeWidth + horizontalGap),
                    y: originY + Math.floor(i / cols) * (nodeHeight + verticalGap),
                    width: nodeWidth,
                    height: nodeHeight,
                    content: ossDisplay,
                    prompt: '',
                    settings: {
                        mediaType: 'image',
                        [OSS_REMOTE_URL_SETTING_KEY]: ossOriginal,
                        [OSS_THUMBNAIL_URL_SETTING_KEY]: ossDisplay,
                        [OSS_URL_ONLY_MODE_KEY]: true,
                        disableThumbnailCreationOnImport: true,
                    },
                });
                continue;
            }

            const aid = source
                ? resolveAssetIdForGenNodeDisplay(source, url, tileIdx) ||
                  (mjAssetIds?.length ? mjAssetIds[tileIdx] : undefined) ||
                  (url === String(source.content || '').trim() ? contentAssetId : undefined)
                : undefined;
            try {
                if (aid && !url?.includes('video') && !url?.includes('audio')) {
                    const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                    if (localCacheManager.isAvailable() && localCacheManager.hasAsset(aid)) {
                        const result = await localCacheManager.readAsset(aid);
                        if (result) {
                            nodeContentUrl = URL.createObjectURL(result.blob);
                            mediaType = result.mimeType.startsWith('video/') ? 'video' : result.mimeType.startsWith('audio/') ? 'audio' : 'image';
                        }
                    }
                    if (nodeContentUrl === url) {
                        const { assetStore } = await import('../../utils/assetStore');
                        const blob = await assetStore.getAssetBlob(aid);
                        if (blob) {
                            nodeContentUrl = URL.createObjectURL(blob);
                            if (blob.type.startsWith('video/')) mediaType = 'video';
                            else if (blob.type.startsWith('audio/')) mediaType = 'audio';
                        }
                    }
                }
                if (nodeContentUrl === url) {
                    const response = await fetch(url);
                    if (response.ok) {
                        const blob = await response.blob();
                        nodeContentUrl = URL.createObjectURL(blob);
                        if (blob.type.startsWith('video/')) mediaType = 'video';
                        else if (blob.type.startsWith('audio/')) mediaType = 'audio';
                    }
                }
                if (nodeContentUrl === url && contentStore.isContentRef(url)) {
                    try {
                        await contentStore.init();
                        const rid = contentStore.extractId(url);
                        const resolved = await contentStore.get(rid);
                        if (resolved) nodeContentUrl = resolved;
                    } catch {
                        /* ignore */
                    }
                }
            } catch (err) {
                console.warn('[PreviewContextMenu] 获取原图失败:', err);
            }
            
            // 如果 blob.type 检测失败，使用源节点的 previewType
            if (mediaType === 'image' && source && 'previewType' in source) {
                const previewType = (source as any).previewType;
                if (previewType === 'video') {
                    mediaType = 'video';
                } else if (previewType === 'audio') {
                    mediaType = 'audio';
                }
            }
            
            console.log('[PreviewContextMenu] Creating node with mediaType:', mediaType);

            const { width, height } = defaultCanvasNodeSizeForMediaDrop(mediaType);
            const nodeType = canvasNodeTypeForMediaDrop();
            
            newNodes.push({
                id: generateId(),
                type: nodeType,
                x: originX + (i % cols) * (nodeWidth + horizontalGap),
                y: originY + Math.floor(i / cols) * (nodeHeight + verticalGap),
                width,
                height,
                content: nodeContentUrl,
                prompt: '',
                settings: {
                    mediaType: mediaType,
                    _blobUrl: nodeContentUrl,
                },
            });
        }
        
        setNodes(prev => [...prev, ...newNodes]);
        closeMenu();
    };

    // 九宫格裁切
    const handleGridCrop = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) {
            closeMenu();
            return;
        }
        const nodeId = item.sourceNode?.id;
        if (setCroppingNodeId && nodeId) {
            flushSync(() => setCroppingNodeId(nodeId));
        }
        
        // 检查是否有框选的节点（恰好9个input-image节点）
        const hasSelectedNodes = selectedNodeIds.size === 9 && 
            Array.from(selectedNodeIds).every(id => {
                const n = nodes.find(nd => nd.id === id);
                return n && n.type === 'input-image';
            });
        
        try {
            const imageUrl = (await resolveMenuOriginalUrl(item)) || item.url;
            const croppedImages = await splitGridImage(imageUrl, 3, 3);
            if (croppedImages.length !== 9) {
                alert(tUi("切割失败：未能生成9张图片"));
                return;
            }
            const preparedImages = croppedImages;

            if (hasSelectedNodes) {
                // 替换模式：更新已选中的9个节点
                const selectedIdsArray = Array.from(selectedNodeIds);
                const { uploadBlobUrlToGlobalMaterialImage, buildUrlOnlyNodePatch } = await import(
                    '../../utils/globalOssMaterial'
                );
                const contentRefs: string[] = [];
                for (let i = 0; i < preparedImages.length; i++) {
                    const img = preparedImages[i];
                    let content = '';
                    if (isGlobalOssUploadEnabled()) {
                        const up = await uploadBlobUrlToGlobalMaterialImage(img.url, `grid_${i + 1}.png`);
                        if (up) {
                            content = buildUrlOnlyNodePatch(up).content || up.displayUrl;
                        }
                    }
                    if (!content) {
                        content = await contentStore.storeImageUrlAsRef(img.url);
                    }
                    contentRefs.push(content);
                }
                setNodes((prev) =>
                    prev.map((n) => {
                        const index = selectedIdsArray.indexOf(n.id);
                        if (index !== -1 && index < contentRefs.length) {
                            const img = preparedImages[index];
                            const patch =
                                isGlobalOssUploadEnabled() &&
                                contentRefs[index].startsWith('https')
                                    ? {
                                          [OSS_URL_ONLY_MODE_KEY]: true,
                                          [OSS_THUMBNAIL_URL_SETTING_KEY]: contentRefs[index],
                                          [OSS_REMOTE_URL_SETTING_KEY]: contentRefs[index],
                                          disableThumbnailCreationOnImport: true,
                                      }
                                    : {};
                            return {
                                ...n,
                                content: contentRefs[index],
                                settings: { ...(n.settings || {}), ...patch },
                                dimensions: { w: img.width, h: img.height },
                            };
                        }
                        return n;
                    })
                );
            } else {
                // 创建新节点模式：按拆分图尺寸计算节点宽高，避免 InputImageNode 自动缩放后重叠
                const source = item.sourceNode;
                const originX = source ? source.x + source.width + 24 : view.x + 100;
                const originY = source ? source.y : view.y + 100;
                const cols = 3;
                const gap = 24;
                const firstImg = preparedImages[0];
                const aspectRatio = firstImg.width / firstImg.height;
                const maxEdge = 260;
                const minEdge = 120;
                let nodeWidth = aspectRatio >= 1 ? Math.min(maxEdge, firstImg.width) : Math.min(maxEdge * aspectRatio, firstImg.width);
                let nodeHeight = aspectRatio >= 1 ? Math.min(maxEdge / aspectRatio, firstImg.height) : Math.min(maxEdge, firstImg.height);
                if (nodeWidth < minEdge || nodeHeight < minEdge) {
                    const scale = Math.max(minEdge / nodeWidth, minEdge / nodeHeight);
                    nodeWidth = Math.round(nodeWidth * scale);
                    nodeHeight = Math.round(nodeHeight * scale);
                }
                const spacingW = nodeWidth + gap;
                const spacingH = nodeHeight + gap;

                const baseName = getBaseNameForSplit(source);
                const newNodes = await createInputImageNodesFromCropSplits(preparedImages, {
                    originX,
                    originY,
                    cols,
                    nodeWidth,
                    nodeHeight,
                    spacingW,
                    spacingH,
                    baseName,
                }, generateId);
                setNodes((prev) => [...prev, ...newNodes]);
            }
        } catch (e) {
            alert(tUi("切割失败: {0}", (e instanceof Error ? e.message : '未知错误')));
        } finally {
            setCroppingNodeId?.(null);
        }
        closeMenu();
    };

    // 2x2四图裁切
    const handle2x2Crop = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        if (setCroppingNodeId && item.sourceNode?.id) {
            flushSync(() => setCroppingNodeId(item.sourceNode!.id));
        }
        try {
            const imageUrl = (await resolveMenuOriginalUrl(item)) || item.url;
            const croppedImages = await split2x2Image(imageUrl);
            if (croppedImages.length !== 4) { alert(tUi("切割失败：未能生成4张图片")); return; }
            const source = item.sourceNode;
            const originX = source ? source.x + source.width + 24 : view.x + 100;
            const originY = source ? source.y : view.y + 100;
            const newNodes = await createSplitNodes(croppedImages, 2, originX, originY, getBaseNameForSplit(source));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) {
            alert(tUi("切割失败: {0}", (e instanceof Error ? e.message : '未知错误')));
        } finally {
            setCroppingNodeId?.(null);
        }
        closeMenu();
    };

    // 智能拆分镜头通用布局（避免节点重叠），裁切图存入 contentStore 用 content_ref 以便画布缩略图显示；baseName 为原节点名称
    const createSplitNodes = async (
        croppedImages: { url: string; width: number; height: number }[],
        cols: number,
        originX: number,
        originY: number,
        baseName?: string
    ): Promise<CanvasNode[]> => {
        const maxEdgeMap: Record<number, number> = { 2: 280, 3: 260, 4: 180, 5: 140 };
        const gap = 20;
        const firstImg = croppedImages[0];
        const aspectRatio = firstImg.width / firstImg.height;
        const maxEdge = maxEdgeMap[cols] ?? 180;
        const minEdge = 80;
        let nodeWidth =
            aspectRatio >= 1
                ? Math.min(maxEdge, firstImg.width)
                : Math.min(maxEdge * aspectRatio, firstImg.width);
        let nodeHeight =
            aspectRatio >= 1
                ? Math.min(maxEdge / aspectRatio, firstImg.height)
                : Math.min(maxEdge, firstImg.height);
        if (nodeWidth < minEdge || nodeHeight < minEdge) {
            const scale = Math.max(minEdge / nodeWidth, minEdge / nodeHeight);
            nodeWidth = Math.round(nodeWidth * scale);
            nodeHeight = Math.round(nodeHeight * scale);
        }
        return createInputImageNodesFromCropSplits(
            croppedImages,
            {
                originX,
                originY,
                cols,
                nodeWidth,
                nodeHeight,
                spacingW: nodeWidth + gap,
                spacingH: nodeHeight + gap,
                baseName,
            },
            generateId
        );
    };

    // 智能拆分镜头 - 2x2（发送到画布）
    const handleSplitToShots2x2 = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        if (setCroppingNodeId && item.sourceNode?.id) {
            flushSync(() => setCroppingNodeId(item.sourceNode!.id));
        }
        try {
            const imageUrl = (await resolveMenuOriginalUrl(item)) || item.url;
            const croppedImages = await splitGridImage(imageUrl, 2, 2);
            if (croppedImages.length !== 4) { console.error('[PreviewContextMenu] 切割失败'); return; }
            const source = item.sourceNode;
            const originX = source ? source.x + source.width + 24 : view.x + 100;
            const originY = source ? source.y : view.y + 100;
            const newNodes = await createSplitNodes(croppedImages, 2, originX, originY, getBaseNameForSplit(source));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[PreviewContextMenu] 切割失败:', e); }
        finally { setCroppingNodeId?.(null); }
        closeMenu();
    };

    // 智能拆分镜头 - 3x3（发送到画布）
    const handleSplitToShots3x3 = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        if (setCroppingNodeId && item.sourceNode?.id) {
            flushSync(() => setCroppingNodeId(item.sourceNode!.id));
        }
        try {
            const imageUrl = (await resolveMenuOriginalUrl(item)) || item.url;
            const croppedImages = await splitGridImage(imageUrl, 3, 3);
            if (croppedImages.length !== 9) { console.error('[PreviewContextMenu] 切割失败'); return; }
            const source = item.sourceNode;
            const originX = source ? source.x + source.width + 24 : view.x + 100;
            const originY = source ? source.y : view.y + 100;
            const newNodes = await createSplitNodes(croppedImages, 3, originX, originY, getBaseNameForSplit(source));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[PreviewContextMenu] 切割失败:', e); }
        finally { setCroppingNodeId?.(null); }
        closeMenu();
    };

    // 智能拆分镜头 - 4x4（发送到画布）
    const handleSplitToShots4x4 = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        if (setCroppingNodeId && item.sourceNode?.id) {
            flushSync(() => setCroppingNodeId(item.sourceNode!.id));
        }
        try {
            const imageUrl = (await resolveMenuOriginalUrl(item)) || item.url;
            const croppedImages = await splitGridImage(imageUrl, 4, 4);
            if (croppedImages.length !== 16) { console.error('[PreviewContextMenu] 切割失败'); return; }
            const source = item.sourceNode;
            const originX = source ? source.x + source.width + 24 : view.x + 100;
            const originY = source ? source.y : view.y + 100;
            const newNodes = await createSplitNodes(croppedImages, 4, originX, originY, getBaseNameForSplit(source));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[PreviewContextMenu] 切割失败:', e); }
        finally { setCroppingNodeId?.(null); }
        closeMenu();
    };

    // 智能拆分镜头 - 5x5（发送到画布）
    const handleSplitToShots5x5 = async () => {
        const item = previewContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        if (setCroppingNodeId && item.sourceNode?.id) {
            flushSync(() => setCroppingNodeId(item.sourceNode!.id));
        }
        try {
            const imageUrl = (await resolveMenuOriginalUrl(item)) || item.url;
            const croppedImages = await splitGridImage(imageUrl, 5, 5);
            if (croppedImages.length !== 25) { console.error('[PreviewContextMenu] 切割失败'); return; }
            const source = item.sourceNode;
            const originX = source ? source.x + source.width + 24 : view.x + 100;
            const originY = source ? source.y : view.y + 100;
            const newNodes = await createSplitNodes(croppedImages, 5, originX, originY, getBaseNameForSplit(source));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[PreviewContextMenu] 切割失败:', e); }
        finally { setCroppingNodeId?.(null); }
        closeMenu();
    };

    const handleSaveToMaterialLibrary = async () => {
        const item = previewContextMenu.item;
        if (!item) return;
        const media = item.type === 'video' ? 'video' : item.type === 'audio' ? 'audio' : 'image';
        const ext = media === 'video' ? 'mp4' : media === 'audio' ? 'mp3' : 'png';
        const url =
            media === 'image' ? (await resolveMenuOriginalUrl(item)) || item.url : item.url;
        onSaveToMaterialLibrary?.({
            url,
            name: `preview-${Date.now()}.${ext}`,
            type: media,
            assetId: getSourceContentAssetId(item.sourceNode),
        });
        closeMenu();
    };

    const submenuButtonClass = `w-full text-left px-3 py-1.5 text-xs flex items-center gap-1.5 transition-colors ${
        isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'
    }`;
    const submenuChevronClass = 'text-zinc-500';

    return (
        <>
            {previewContextMenu.visible && (
        <CanvasActionMenu
            ref={menuRootRef}
            x={previewContextMenu.x}
            y={previewContextMenu.y}
            isDark={isDark}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
        >
            <CanvasActionMenuItem icon={MessageSquare} label={tUi('发送到当前对话')} description={tUi('添加到当前对话作为参考')} onClick={handleSendToChat} />
            {onSendToOtherCanvas && <CanvasActionMenuItem icon={ArrowUpRight} label={tUi('发送到其他画布')} description={tUi('选择项目和目标画布')} onClick={() => {
                const item = previewContextMenu.item;
                if (item) onSendToOtherCanvas({ kind: 'preview', ...item, assetId: item._assetId });
                closeMenu();
            }} />}
            <CanvasActionMenuItem icon={ImageIcon} label={tUi('保存到素材库')} description={tUi('保存素材，方便后续使用')} onClick={handleSaveToMaterialLibrary} />
            {onRememberResult && previewContextMenu.item?.sourceNode && (previewContextMenu.item.selectedUrls?.length ?? 1) <= 1 && <CanvasActionMenuItem icon={BookOpenCheck} label={tUi('沉淀为创作经验')} description={tUi('记住认可的做法或需要避免的问题')} onClick={() => {
                onRememberResult(previewContextMenu.item!); closeMenu();
            }} />}
            <CanvasActionMenuItem
                icon={CopyPlus}
                label={previewContextMenu.item?.selectedUrls && previewContextMenu.item.selectedUrls.length > 1
                    ? tUi("发送到画布 ({0}张)", previewContextMenu.item.selectedUrls.length) 
                    : tUi("发送到画布")}
                description={tUi('在画布中创建素材节点')}
                onClick={handleSendToCanvas}
            />
            {previewContextMenu.item?.type !== 'video' && (
                <CanvasActionMenuItem icon={Minimize2} label={tUi('缩图')} description={tUi('调整尺寸、压缩质量与文件大小')} onClick={handleSendToCanvasAsThumbnail} />
            )}
            <CanvasActionMenuItem icon={ImageIcon} label={tUi('发送到Eagle端')} description={tUi('收藏到 Eagle 素材管理器')} onClick={handleSendToEagle} />
            {previewContextMenu.item?.type === 'video' && (
                <>
                    <div className="sketch-menu-divider" />
                    <CanvasActionMenuItem icon={Square} label={tUi('提取首尾帧')} description={tUi('将视频首帧和尾帧添加到画布')} onClick={handleExtractVideoFirstLastFrames} />
                    <CanvasActionMenuItem icon={Square} label={tUi('提取当前帧')} description={tUi('将当前播放画面添加到画布')} onClick={handleExtractVideoCurrentFrame} />
                </>
            )}
            {/* 智能扩图 / 智能抠图 / 拆切功能：右键不再展示，入口改走节点工具栏 */}
        </CanvasActionMenu>
            )}
            {freeSplitModal && (
                <FreeSplitModal
                    isOpen={true}
                    onClose={() => setFreeSplitModal(null)}
                    imageUrl={freeSplitModal.imageUrl}
                    isDark={isDark}
                    nodes={nodes}
                    sourceNode={freeSplitModal.sourceNode}
                    onConfirm={handleFreeSplitConfirm}
                />
            )}
            {expandModal && runExpandImage && (
                <ExpandModal
                    documentSession={documentSession}
                    isOpen={true}
                    onClose={() => {
                        restoreExpandSourceNode(expandModal.sourceNode);
                        setExpandModal(null);
                    }}
                    imageUrl={expandModal.imageUrl}
                    isDark={isDark}
                    sourceNode={expandModal.sourceNode}
                    nodes={nodes}
                    view={view}
                    canvasPortalEl={canvasPortalEl}
                    runExpandImage={runExpandImage}
                    imageConfigs={imageConfigs}
                    onStartGenerate={handleExpandStartGenerate}
                    onError={error => toastError?.(error.message || "扩图失败")}
                />
            )}
        </>
    );
};

export default PreviewContextMenu;
