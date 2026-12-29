import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CanvasActionMenu, CanvasActionMenuItem } from './CanvasActionMenu';
import { 
    MessageSquare, 
    CopyPlus, 
    Maximize2, 
    LayoutGrid, 
    Grid3X3,
    Square,
    ChevronRight,
    ImageIcon,
    Minimize2
} from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { openPhotoCraftHistory } from '../../features/photocraft/session';
import { splitGridImage, split2x2Image, createThumbnailForAi } from '../../utils/helpers';
import { getHistoryItemNodeNameBase } from '../../utils/historyNodeNaming';

/** 从历史记录项获取裁切后节点的命名前缀 */
function getBaseNameFromHistoryItem(item: HistoryItem | null | undefined, nodes: CanvasNode[]): string {
    if (!item) return '图片';
    return getHistoryItemNodeNameBase(item, nodes);
}
import { contentStore } from '../../utils/contentStore';
import { addItemsToEagle, checkEagleAvailable } from '../../services/eagleService';
import {
    createInputImageNodesFromCropSplits,
    pickHistoryOssOriginalUrl,
} from '../../utils/globalOssMaterial';
import { canvasPointerEventToWorld } from '../../utils/canvasRenderScale';

// 安全导入 Scissors 图标，如果不存在则使用 Square 作为备用
// 使用动态导入避免运行时错误
import * as LucideIcons from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const Scissors = (LucideIcons as any).Scissors || Square;

interface HistoryContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    worldX: number;
    worldY: number;
    item: HistoryItem | null;
}

interface HistoryContextMenuProps {
    onRememberResult?: (item: HistoryItem) => void;
    historyContextMenu: HistoryContextMenuState;
    setHistoryContextMenu: React.Dispatch<React.SetStateAction<HistoryContextMenuState>>;
    isDark: boolean;
    nodes: CanvasNode[];
    view: { x: number; y: number; zoom: number };
    activeShot: { nodeId: string | null; shotId: string | null };
    canvasRef: React.RefObject<HTMLDivElement>;
    setChatFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setIsChatOpen: React.Dispatch<React.SetStateAction<boolean>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    updateShot: (nodeId: string, shotId: string, updates: Record<string, unknown>) => void;
    generateId: () => string;
    splitImageToShots?: (nodeId: string, imageUrl: string, gridLayout: { rows: number; cols: number }) => Promise<unknown>;
    isTauri?: boolean;
    toastSuccess?: (msg: string) => void;
    toastError?: (msg: string) => void;
    onSaveToMaterialLibrary?: (request: {
        url: string;
        originalUrl?: string;
        thumbnailUrl?: string;
        name: string;
        type?: 'image' | 'video' | 'audio' | 'file';
        assetId?: string;
    }) => void;
}

export const HistoryContextMenu: React.FC<HistoryContextMenuProps> = ({
    onRememberResult,
    historyContextMenu,
    setHistoryContextMenu,
    isDark,
    nodes,
    view,
    activeShot,
    canvasRef,
    setChatFiles,
    setIsChatOpen,
    setNodes,
    updateShot,
    generateId,
    splitImageToShots,
    isTauri = false,
    toastSuccess,
    toastError,
    onSaveToMaterialLibrary,
}) => {
    useUiLanguage();
    const [showCropSubmenu, setShowCropSubmenu] = useState(false);
    const closeMenuTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const submenuCloseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const closeMenu = () => {
        setHistoryContextMenu({ visible: false, x: 0, y: 0, worldX: 0, worldY: 0, item: null });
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
        // 延迟关闭菜单，给用户时间移动到子菜单
        closeMenuTimeoutRef.current = setTimeout(() => {
            closeMenu();
        }, 80);
    };

    const handleSubmenuMouseLeave = () => {
        // 延迟关闭子菜单
        submenuCloseTimeoutRef.current = setTimeout(() => {
            setShowCropSubmenu(false);
        }, 200); // 200ms延迟
    };

    const handleMouseEnter = () => {
        // 鼠标进入时取消关闭
        if (closeMenuTimeoutRef.current) {
            clearTimeout(closeMenuTimeoutRef.current);
            closeMenuTimeoutRef.current = null;
        }
    };

    const handleSubmenuMouseEnter = () => {
        // 鼠标进入子菜单时取消关闭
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
            // 组件卸载时清理定时器
            if (closeMenuTimeoutRef.current) {
                clearTimeout(closeMenuTimeoutRef.current);
            }
            if (submenuCloseTimeoutRef.current) {
                clearTimeout(submenuCloseTimeoutRef.current);
            }
        };
    }, []);

    if (!historyContextMenu.visible) return null;

    const submenuButtonClass = `w-full text-left px-3 py-1.5 text-xs flex items-center gap-1.5 transition-colors ${
        isDark ? 'text-zinc-300 hover:bg-zinc-800' : 'text-zinc-700 hover:bg-zinc-100'
    }`;
    const chevronClass = 'text-zinc-500';

    // 发送到当前对话（本地缓存可无 url，靠 _assetId / id 读盘；落盘 + 稳态 preview）
    const handleSendToChat = async () => {
        const item = historyContextMenu.item;
        if (!item) return;

        const assetId =
            String((item as { _assetId?: string })._assetId || item.id || '').trim() || undefined;
        const rawUrl = String(item.url || '').trim();
        if (!rawUrl && !assetId) {
            console.warn('[HistoryContextMenu] 发送到对话失败：无 url 且无 assetId');
            closeMenu();
            return;
        }

        const isImage = item.type === 'image';
        const isVideo = item.type === 'video';
        const fileExt = isImage ? 'png' : (isVideo ? 'mp4' : 'file');
        const mimeType = isImage ? 'image/png' : (isVideo ? 'video/mp4' : 'application/octet-stream');
        const displayName = `Generated-${item.id}.${fileExt}`;
        const pendingToken = `hist_${item.id}_${Date.now()}`;

        // 列表已有稳态缩略图时作 Composer 即时封面（本地缓存 convertFileSrc / thumbnails）
        const seededPreview =
            String(
                (item as { thumbnailUrl?: string }).thumbnailUrl ||
                    (item as { _ossThumbnailUrl?: string })._ossThumbnailUrl ||
                    '',
            ).trim() || undefined;
        const ossRemote = pickHistoryOssOriginalUrl(item) || undefined;

        // 先开对话并关菜单，避免本地读盘期间「点了没反应」
        setIsChatOpen(true);
        closeMenu();

        // 乐观写入：立刻显示列表缩略图，后台再压缩落盘
        if (seededPreview && (isImage || isVideo) && !seededPreview.startsWith('blob:')) {
            setChatFiles((prev) => [
                ...prev,
                {
                    name: displayName,
                    displayName,
                    type: mimeType,
                    preview: seededPreview,
                    isImage,
                    isVideo,
                    ...(ossRemote ? { _ossRemoteUrl: ossRemote } : {}),
                    _pendingToken: pendingToken,
                    fromHistory: true,
                } as unknown as File,
            ]);
        }

        let content: string = rawUrl;
        let sourceBlob: Blob | undefined;

        // 【修复打包后图片裂开】content_ref 需先解析
        if (content && contentStore.isContentRef(content)) {
            try {
                await contentStore.init();
                const contentId = contentStore.extractId(content);
                const resolved = await contentStore.get(contentId);
                if (resolved) content = resolved;
            } catch (e) {
                console.error('[HistoryContextMenu] content_ref 解析失败:', e);
            }
        }

        // 本地缓存已有 assetId：跳过 blob 拉全图，直接走引用挂载（省 JS 堆）
        let skipBlobHydrate = false;
        if (assetId) {
            try {
                const { isCanvasLocalCacheMode } = await import('../../utils/canvasStorageMode');
                skipBlobHydrate = isCanvasLocalCacheMode();
            } catch {
                skipBlobHydrate = false;
            }
        }

        // blob 失效时从 assetStore 直接取 Blob，避免 createObjectURL 泄漏
        if (!skipBlobHydrate && content.startsWith('blob:')) {
            try {
                sourceBlob = await (await fetch(content)).blob();
            } catch {
                if (assetId) {
                    try {
                        const { assetStore } = await import('../../utils/assetStore');
                        sourceBlob = (await assetStore.getAssetBlob(assetId)) || undefined;
                    } catch (e) {
                        console.warn('[HistoryContextMenu] assetStore 恢复失败:', e);
                    }
                }
            }
        }

        try {
            const { buildChatComposerMediaFromUrl } = await import('../../utils/chatLocalMedia');
            // 本地缓存：有 assetId 时优先引用挂载（跳过原图解码/压缩/再落盘）；失败再压原图
            const attachment = await buildChatComposerMediaFromUrl({
                sourceUrl: skipBlobHydrate ? undefined : content || undefined,
                sourceBlob,
                assetId,
                preferOriginal: true,
                seededPreview,
                ossRemoteUrl: ossRemote,
                name: displayName,
                isImage,
                isVideo,
                mimeType,
                index: Date.now() % 100000,
            });
            if (!attachment) {
                console.error('[HistoryContextMenu] 发送到对话失败：媒体落盘失败');
                setChatFiles((prev) =>
                    prev.filter((f) => (f as { _pendingToken?: string })._pendingToken !== pendingToken),
                );
                return;
            }
            setChatFiles((prev) => {
                const idx = prev.findIndex(
                    (f) => (f as { _pendingToken?: string })._pendingToken === pendingToken,
                );
                const nextFile = { ...attachment, fromHistory: true } as unknown as File;
                if (idx >= 0) {
                    const next = [...prev];
                    next[idx] = nextFile;
                    return next;
                }
                return [...prev, nextFile];
            });
        } catch (error) {
            console.error('[HistoryContextMenu] 发送到对话失败:', error);
            setChatFiles((prev) =>
                prev.filter((f) => (f as { _pendingToken?: string })._pendingToken !== pendingToken),
            );
        }
    };

    // 发送到画布（缩图）：等比缩小后新建小图节点，适合 4K 大图给 AI 反推
    const handleSendToCanvasAsThumbnail = async () => {
        const item = historyContextMenu.item;
        if (!item || item.type !== 'image') {
            closeMenu();
            return;
        }
        let content = item.url || '';
        if (item.mjImages && item.mjImages.length > 0) {
            const idx = item.selectedMjImageIndex ?? 0;
            content = item.mjImages[idx] || item.mjImages[0] || item.url || '';
        }
        const { isGlobalOssUploadEnabled, isOssPublicHttpUrl, ossImagesPathFromUrl } = await import(
            '../../utils/globalOssMaterial'
        );
        const ossRemote = (item._ossRemoteUrl || item.originalUrl || '').trim();
        if (
            isGlobalOssUploadEnabled() &&
            ossRemote &&
            isOssPublicHttpUrl(ossRemote)
        ) {
            content = ossImagesPathFromUrl(ossRemote);
        }
        if (!content) {
            closeMenu();
            return;
        }
        try {
            const { url: thumbUrl, width: w, height: h } = await createThumbnailForAi(content);
            const { resolveUniqueHistoryItemNodeName } = await import('../../utils/historyNodeNaming');
            const world = canvasPointerEventToWorld(
                window.innerWidth / 2,
                window.innerHeight / 2,
                view,
                canvasRef.current,
            );
            const worldX = world?.x ?? 100;
            const worldY = world?.y ?? 100;
            const aspectRatio = w / h;
            const maxEdge = 260;
            const minEdge = 80;
            let nodeWidth = aspectRatio >= 1 ? Math.min(maxEdge, w) : Math.min(maxEdge * aspectRatio, w);
            let nodeHeight = aspectRatio >= 1 ? Math.min(maxEdge / aspectRatio, h) : Math.min(maxEdge, h);
            if (nodeWidth < minEdge || nodeHeight < minEdge) {
                const scale = Math.max(minEdge / nodeWidth, minEdge / nodeHeight);
                nodeWidth = Math.round(nodeWidth * scale);
                nodeHeight = Math.round(nodeHeight * scale);
            }
            setNodes((prev) => {
                const nodeName = resolveUniqueHistoryItemNodeName(item, prev, nodes);
                const newNode: CanvasNode = {
                    id: generateId(),
                    type: 'input-image',
                    x: worldX + 50,
                    y: worldY + 50,
                    width: nodeWidth,
                    height: nodeHeight,
                    content: thumbUrl,
                    prompt: item.prompt || '',
                    nodeName,
                    settings: { hasCustomSize: true, imageSize: `${w}×${h}`, dimensions: { w, h } },
                };
                return [...prev, newNode];
            });
        } catch (e) {
            console.error('[HistoryContextMenu] 创建缩图失败:', e);
            toastError?.(e instanceof Error ? e.message : '创建缩图失败');
        }
        closeMenu();
    };

    /** 从 assetStore 解析历史条目的可播放 URL（优先 _assetId，避免 blob 过期导致预览无视频） */
    /** 【Vidu 修复】Vidu S3 视频需加入 viduAssetId，否则发送到预览/双击打开会取到旧缓存 */
    const resolveHistoryItemUrl = async (item: HistoryItem): Promise<string> => {
        const ossOriginal = pickHistoryOssOriginalUrl(item);
        if (ossOriginal) return ossOriginal;
        const fallback = item.url || item.audioUrl || '';
        if (item.type === 'audio' && (item as any)._audioAssetId) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                const url = await assetStore.getAssetUrl((item as any)._audioAssetId);
                if (url) return url;
            } catch {}
        }
        const isViduVideo = item.type === 'video' && item.url && (item.url.includes('prod-ss-vidu') || item.url.includes('prod-sa-vidu') || (item.url.includes('amazonaws') && item.url.includes('vidu')));
        const viduAssetId = isViduVideo && item.url
            ? `${item.id}_vidu_${(item.url.split('/').pop() || item.url).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || Date.now()}`
            : null;
        const mainCandidates = [(item as any)._assetId, viduAssetId].filter(Boolean) as string[];
        if (!isViduVideo) mainCandidates.push(item.id);
        for (const cid of mainCandidates) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                const url = await assetStore.getAssetUrl(cid);
                if (url) return url;
            } catch {}
        }
        if (!isViduVideo) {
            const fallbackId = item.id;
            if (fallbackId) {
                try {
                    const { assetStore } = await import('../../utils/assetStore');
                    const url = await assetStore.getAssetUrl(fallbackId);
                    if (url) return url;
                } catch {}
            }
        }
        const mjIds = (item as any)._mjAssetIds as string[] | undefined;
        if (item.mjImages && mjIds?.length && item.mjImages.length > 0) {
            const selectedIndex = item.selectedMjImageIndex ?? 0;
            const aid = mjIds[selectedIndex] ?? mjIds[0];
            if (aid) {
                try {
                    const { assetStore } = await import('../../utils/assetStore');
                    const url = await assetStore.getAssetUrl(aid);
                    if (url) return url;
                } catch {}
            }
        }
        if (item.mjImages && item.mjImages.length > 1) {
            const selectedIndex = item.selectedMjImageIndex ?? 0;
            return item.mjImages[selectedIndex] || item.mjImages[0] || fallback;
        }
        return fallback;
    };

    // 发送到预览窗口（优先从本地缓存/assetStore 解析 URL，修复「无视频」）
    const handleSendToPreview = async () => {
        const item = historyContextMenu.item;
        if (!item?.url && !item?.audioUrl && !item?.mjImages?.length) return;
        const contentUrl = await resolveHistoryItemUrl(item);
        if (!contentUrl) return;
        setNodes(prev => {
            const previews = prev.filter(n => n.type === 'preview');
            if (!previews.length) return prev;
            const targetId = previews[previews.length - 1].id;
            return prev.map(n =>
                n.id === targetId
                    ? { ...n, content: contentUrl, previewType: item.type === 'video' ? 'video' : item.type === 'audio' ? 'video' : 'image' }
                    : n
            );
        });
        closeMenu();
    };

    /** 将 Blob 转为 base64 data URL（Eagle addFromURLs 可直接导入） */
    const blobToDataUrl = async (blob: Blob): Promise<string> => {
        return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    };

    /** 按 data URL / 远程 URL 真实格式取后缀，避免硬编码 .png 导致 Eagle 再补 .jpg → .png.jpg */
    const extFromUrlOrType = (url: string, fallback: string): string => {
        const dataMime = url.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase();
        if (dataMime) {
            if (dataMime === 'image/jpeg' || dataMime === 'image/jpg') return 'jpg';
            if (dataMime === 'image/png') return 'png';
            if (dataMime === 'image/webp') return 'webp';
            if (dataMime === 'image/gif') return 'gif';
            if (dataMime === 'image/bmp') return 'bmp';
            if (dataMime.startsWith('video/')) {
                if (dataMime.includes('webm')) return 'webm';
                if (dataMime.includes('quicktime')) return 'mov';
                return 'mp4';
            }
            const sub = dataMime.split('/')[1];
            if (sub) return sub.replace(/[^a-z0-9]+/gi, '') || fallback;
        }
        const path = url.split('?')[0] || '';
        const m = path.match(/\.([a-z0-9]{2,5})$/i);
        if (m) {
            const e = m[1].toLowerCase();
            if (e === 'jpeg') return 'jpg';
            return e;
        }
        return fallback;
    };

    /** 将 URL 转为 base64 data URL（用于 blob / 本地资源，Eagle 支持 data: 导入） */
    const urlToDataUrl = async (url: string): Promise<string> => {
        if (url.startsWith('data:')) return url;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`无法加载: ${res.status}`);
        const blob = await res.blob();
        return blobToDataUrl(blob);
    };

    /**
     * Eagle 只能拉公网 http(s) 或 data:；本地缓存的 blob / asset.localhost 必须物化。
     * 优先用 assetId 读盘 Blob，避免 convertFileSrc 地址被 Eagle 侧下载失败。
     */
    const materializeUrlForEagle = async (
        url: string,
        preferredAssetId?: string,
    ): Promise<string> => {
        if (url.startsWith('data:')) return url;
        const aid = String(preferredAssetId || '').trim();
        if (aid) {
            try {
                const { assetStore } = await import('../../utils/assetStore');
                const blob = await assetStore.getAssetBlob(aid);
                if (blob) return await blobToDataUrl(blob);
            } catch {
                /* fall through */
            }
        }
        const { isTauriAssetProtocolUrl } = await import('../../utils/canvasStorageMode');
        const needsMaterialize =
            url.startsWith('blob:') ||
            isTauriAssetProtocolUrl(url) ||
            (url.startsWith('/') && !url.startsWith('http')) ||
            !/^https?:\/\//i.test(url);
        if (needsMaterialize) return urlToDataUrl(url);
        return url;
    };

    /** 发送到 Eagle 端：图片/视频均支持，提示词保存到 annotation */
    const handleSendToEagle = async () => {
        const item = historyContextMenu.item;
        if (!item) return;
        // 本地缓存常无持久 url，靠 _assetId / id 读盘（与「发送到当前对话」一致）
        const assetId =
            String((item as { _assetId?: string })._assetId || item.id || '').trim() || undefined;
        if (!item.url && !item.mjImages?.length && !assetId) {
            toastError?.('无法解析素材地址');
            closeMenu();
            return;
        }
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
            const urlsToSend: { url: string; assetId?: string }[] = [];
            if (item.mjImages && item.mjImages.length > 0) {
                const mjIds = (item as { _mjAssetIds?: string[] })._mjAssetIds;
                const selectedIndex = item.selectedMjImageIndex ?? 0;
                if (mjIds?.length) {
                    const { assetStore } = await import('../../utils/assetStore');
                    for (let i = 0; i < item.mjImages.length; i++) {
                        try {
                            const aid = mjIds[i] ?? mjIds[0];
                            // 直接拿 Blob→data，跳过 convertFileSrc（Eagle 无法访问 asset.localhost）
                            const blob = await assetStore.getAssetBlob(aid);
                            if (blob) {
                                urlsToSend.push({ url: await blobToDataUrl(blob), assetId: aid });
                                continue;
                            }
                            const url = await assetStore.getAssetUrl(aid);
                            if (url) urlsToSend.push({ url, assetId: aid });
                        } catch {}
                    }
                }
                if (!urlsToSend.length) {
                    const idx = Math.min(selectedIndex, item.mjImages.length - 1);
                    const fallbackUrl = item.mjImages[idx] || item.mjImages[0];
                    if (fallbackUrl) urlsToSend.push({ url: fallbackUrl });
                }
            } else {
                // 优先 assetStore Blob，保证本地缓存无 url 时也能发送
                if (assetId) {
                    try {
                        const { assetStore } = await import('../../utils/assetStore');
                        const blob = await assetStore.getAssetBlob(assetId);
                        if (blob) urlsToSend.push({ url: await blobToDataUrl(blob), assetId });
                    } catch {}
                }
                if (!urlsToSend.length) {
                    const mainUrl = await resolveHistoryItemUrl(item);
                    if (mainUrl) urlsToSend.push({ url: mainUrl, assetId });
                }
            }
            if (!urlsToSend.length) {
                toastError('无法解析素材地址（请确认本地缓存有效）');
                closeMenu();
                return;
            }
            const prompt = (item.prompt || (item as { positivePrompt?: string }).positivePrompt || '').trim() || undefined;
            const items = await Promise.all(
                urlsToSend.map(async (entry, i) => {
                    const finalUrl = await materializeUrlForEagle(entry.url, entry.assetId);
                    const fallbackExt = item.type === 'video' ? 'mp4' : 'jpg';
                    const ext = extFromUrlOrType(finalUrl, fallbackExt);
                    const name = `Generated-${item.id}${urlsToSend.length > 1 ? `-${i + 1}` : ''}.${ext}`;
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

    // 发送到当前分镜
    const handleSendToShot = () => {
        const item = historyContextMenu.item;
        if (!item?.url) return;
        if (activeShot.nodeId && activeShot.shotId) {
            updateShot(activeShot.nodeId, activeShot.shotId, { image_url: item.url });
        } else {
            alert(tUi("请先点击分镜表中的某一行使其处于选中状态"));
        }
        closeMenu();
    };

    // 九宫格裁切
    const handleGridCrop = async () => {
        const item = historyContextMenu.item;
        if (item?.url) {
            try {
                const urlToCrop = await resolveHistoryItemUrl(item);
                if (!urlToCrop) { closeMenu(); return; }
                const croppedImages = await splitGridImage(urlToCrop, 3, 3);
                if (croppedImages.length !== 9) {
                    alert(tUi("切割失败：未能生成9张图片"));
                    return;
                }
                const startX = historyContextMenu.worldX + 340;
                const startY = historyContextMenu.worldY;
                const cols = 3;
                const gap = 24;
                const firstImg = croppedImages[0];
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
                const baseName = getBaseNameFromHistoryItem(item, nodes);
                const newNodes = await createInputImageNodesFromCropSplits(
                    croppedImages,
                    {
                        originX: startX,
                        originY: startY,
                        cols,
                        nodeWidth,
                        nodeHeight,
                        spacingW: nodeWidth + gap,
                        spacingH: nodeHeight + gap,
                        baseName,
                    },
                    generateId
                );
                setNodes((prev) => [...prev, ...newNodes]);
            } catch (e) {
                alert(tUi("切割失败: {0}", (e as Error).message));
            }
        }
        closeMenu();
    };

    // 2x2四图裁切
    const handle2x2Crop = async () => {
        const item = historyContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        try {
            const urlToCrop = await resolveHistoryItemUrl(item);
            if (!urlToCrop) { closeMenu(); return; }
            const croppedImages = await split2x2Image(urlToCrop);
            if (croppedImages.length !== 4) { alert(tUi("切割失败：未能生成4张图片")); return; }
            const startX = historyContextMenu.worldX + 340;
            const startY = historyContextMenu.worldY;
            const newNodes = await createSplitNodes(croppedImages, 2, startX, startY, getBaseNameFromHistoryItem(item, nodes));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) {
            alert(tUi("切割失败: {0}", (e as Error).message));
        }
        closeMenu();
    };

    // 智能拆分镜头通用布局（避免节点重叠），裁切图存入 contentStore 用 content_ref 以便画布缩略图显示；baseName 为原节点/历史项名称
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
        const item = historyContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        try {
            const urlToCrop = await resolveHistoryItemUrl(item);
            if (!urlToCrop) { closeMenu(); return; }
            const croppedImages = await splitGridImage(urlToCrop, 2, 2);
            if (croppedImages.length !== 4) { console.error('[HistoryContextMenu] 切割失败'); return; }
            const startX = historyContextMenu.worldX + 340;
            const startY = historyContextMenu.worldY;
            const newNodes = await createSplitNodes(croppedImages, 2, startX, startY, getBaseNameFromHistoryItem(item, nodes));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[HistoryContextMenu] 切割失败:', e); }
        closeMenu();
    };

    // 智能拆分镜头 - 3x3（发送到画布）
    const handleSplitToShots3x3 = async () => {
        const item = historyContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        try {
            const urlToCrop = await resolveHistoryItemUrl(item);
            if (!urlToCrop) { closeMenu(); return; }
            const croppedImages = await splitGridImage(urlToCrop, 3, 3);
            if (croppedImages.length !== 9) { console.error('[HistoryContextMenu] 切割失败'); return; }
            const startX = historyContextMenu.worldX + 340;
            const startY = historyContextMenu.worldY;
            const newNodes = await createSplitNodes(croppedImages, 3, startX, startY, getBaseNameFromHistoryItem(item, nodes));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[HistoryContextMenu] 切割失败:', e); }
        closeMenu();
    };

    // 智能拆分镜头 - 4x4（发送到画布）
    const handleSplitToShots4x4 = async () => {
        const item = historyContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        try {
            const urlToCrop = await resolveHistoryItemUrl(item);
            if (!urlToCrop) { closeMenu(); return; }
            const croppedImages = await splitGridImage(urlToCrop, 4, 4);
            if (croppedImages.length !== 16) { console.error('[HistoryContextMenu] 切割失败'); return; }
            const startX = historyContextMenu.worldX + 340;
            const startY = historyContextMenu.worldY;
            const newNodes = await createSplitNodes(croppedImages, 4, startX, startY, getBaseNameFromHistoryItem(item, nodes));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[HistoryContextMenu] 切割失败:', e); }
        closeMenu();
    };

    // 智能拆分镜头 - 5x5（发送到画布）
    const handleSplitToShots5x5 = async () => {
        const item = historyContextMenu.item;
        if (!item?.url) { closeMenu(); return; }
        try {
            const urlToCrop = await resolveHistoryItemUrl(item);
            if (!urlToCrop) { closeMenu(); return; }
            const croppedImages = await splitGridImage(urlToCrop, 5, 5);
            if (croppedImages.length !== 25) { console.error('[HistoryContextMenu] 切割失败'); return; }
            const startX = historyContextMenu.worldX + 340;
            const startY = historyContextMenu.worldY;
            const newNodes = await createSplitNodes(croppedImages, 5, startX, startY, getBaseNameFromHistoryItem(item, nodes));
            setNodes(prev => [...prev, ...newNodes]);
        } catch (e) { console.error('[HistoryContextMenu] 切割失败:', e); }
        closeMenu();
    };

    const handleSaveToMaterialLibrary = async () => {
        const item = historyContextMenu.item;
        if (!item) return;
        const url = await resolveHistoryItemUrl(item);
        if (!url) return;
        const ext = item.type === 'video' ? 'mp4' : item.type === 'audio' ? 'mp3' : 'png';
        const aid = (item as unknown as { _assetId?: string })._assetId;
        const ossOriginal = pickHistoryOssOriginalUrl(item);
        const ossThumb =
            (item._ossThumbnailUrl && String(item._ossThumbnailUrl)) ||
            (item.thumbnailUrl && String(item.thumbnailUrl)) ||
            undefined;
        onSaveToMaterialLibrary?.({
            url,
            originalUrl: ossOriginal || undefined,
            thumbnailUrl: ossThumb,
            name: `history-${item.id}.${ext}`,
            type: (item.type as 'image' | 'video' | 'audio' | 'file') || 'file',
            assetId: aid,
        });
        closeMenu();
    };

    const menu = (
        <CanvasActionMenu
            className="history-ctx-menu"
            x={historyContextMenu.x}
            y={historyContextMenu.y}
            isDark={isDark}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
        >
            <CanvasActionMenuItem icon={MessageSquare} label={tUi('发送到当前对话')} description={tUi('添加到当前对话作为参考')} onClick={handleSendToChat} />
            {historyContextMenu.item?.type === 'image' && historyContextMenu.item.status === 'completed' && <CanvasActionMenuItem icon={LucideIcons.PanelsTopLeft} label={tUi('在 PS 中编辑')} description={tUi('打开原图或继续编辑图层工程')} onClick={() => { openPhotoCraftHistory(historyContextMenu.item!); closeMenu(); }} />}
            <CanvasActionMenuItem icon={ImageIcon} label={tUi('发送到Eagle端')} description={tUi('收藏到 Eagle 素材管理器')} onClick={handleSendToEagle} />
            <CanvasActionMenuItem icon={CopyPlus} label={tUi('保存到素材库')} description={tUi('保存素材，方便后续使用')} onClick={handleSaveToMaterialLibrary} />
            {onRememberResult && historyContextMenu.item?.status === 'completed' && ((historyContextMenu.item.mjImages?.length ?? 0) <= 1 || historyContextMenu.item.selectedMjImageIndex !== undefined) && <CanvasActionMenuItem icon={LucideIcons.BookOpenCheck} label={tUi('沉淀为创作经验')} description={tUi('记住认可的做法或需要避免的问题')} onClick={() => {
                onRememberResult(historyContextMenu.item!); closeMenu();
            }} />}
        </CanvasActionMenu>
    );

    if (typeof document === 'undefined') return menu;
    return createPortal(menu, document.body);
};

export default HistoryContextMenu;
