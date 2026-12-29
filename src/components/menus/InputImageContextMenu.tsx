import type { ImageProcessRequest } from '../../features/imageProcess/imageProcess';
import React, { useRef, useEffect } from 'react';
import { CanvasActionMenu, CanvasActionMenuItem } from './CanvasActionMenu';
import {
    MessageSquare,
    Image as ImageIcon,
    Minimize2,
    ArrowUpRight,
} from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import { openPhotoCraftNode } from '../../features/photocraft/session';
import { resolveInputImageNodeContentForCrop } from '../../utils/globalOssMaterial';
import { isCanvasInputVideo } from '../../utils/chatCanvasMedia';
import { contentStore } from '../../utils/contentStore';
import { assetStore } from '../../utils/assetStore';
import { addItemsToEagle, checkEagleAvailable } from '../../services/eagleService';
import type { MaterialSaveRequest } from '../../utils/collectMaterialSaveRequestsFromNodes';
import type { CanvasTransferContent } from '../../app/projectPersistence/canvasTransfer';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface InputImageContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    nodeId: string | null;
}

interface InputImageContextMenuProps {
    view?: { x: number; y: number; zoom: number };
    canvasPortalEl?: HTMLElement | null;
    inputImageContextMenu: InputImageContextMenuState;
    setInputImageContextMenu: React.Dispatch<React.SetStateAction<InputImageContextMenuState>>;
    /** 裁切/拆分时在源节点上显示进度条 */
    setCroppingNodeId?: React.Dispatch<React.SetStateAction<string | null>>;
    isDark: boolean;
    nodes: CanvasNode[];
    selectedNodeIds: Set<string>;
    setChatFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setIsChatOpen: React.Dispatch<React.SetStateAction<boolean>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setConnections?: React.Dispatch<React.SetStateAction<import('../../types').Connection[]>>;
    generateId: () => string;
    splitImageToShots?: (nodeId: string, imageUrl: string, gridLayout: { rows: number; cols: number }) => Promise<unknown>;
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setLightboxItem?: (item: { url: string; type: string; prompt?: string } | HistoryItem | null) => void;
    setLightboxOpen?: (open: boolean) => void;
    toastError?: (message: string) => void;
    toastSuccess?: (message: string) => void;
    onSaveToMaterialLibrary?: (request: MaterialSaveRequest) => void;
    onProcessImage?: (request: ImageProcessRequest) => void;
    onSendToOtherCanvas?: (content: CanvasTransferContent) => void;
}

export const InputImageContextMenu: React.FC<InputImageContextMenuProps> = ({
    view,
    canvasPortalEl,
    inputImageContextMenu,
    setInputImageContextMenu,
    setCroppingNodeId,
    isDark,
    nodes,
    selectedNodeIds,
    setChatFiles,
    setIsChatOpen,
    setNodes,
    setConnections,
    generateId,
    splitImageToShots,
    setHistory,
    setLightboxItem,
    setLightboxOpen,
    toastError,
    toastSuccess,
    onSaveToMaterialLibrary,
    onSendToOtherCanvas,
    onProcessImage,
}) => {
    useUiLanguage();
    const menuRootRef = useRef<HTMLDivElement | null>(null);
    const closeMenuTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const closeMenu = () => {
        setInputImageContextMenu({ visible: false, x: 0, y: 0, nodeId: null });
        if (closeMenuTimeoutRef.current) {
            clearTimeout(closeMenuTimeoutRef.current);
            closeMenuTimeoutRef.current = null;
        }
    };

    const handleMouseLeave = () => {
        if (closeMenuTimeoutRef.current) {
            clearTimeout(closeMenuTimeoutRef.current);
            closeMenuTimeoutRef.current = null;
        }
        closeMenuTimeoutRef.current = setTimeout(() => {
            closeMenu();
        }, 120);
    };

    const handleMouseEnter = () => {
        if (closeMenuTimeoutRef.current) {
            clearTimeout(closeMenuTimeoutRef.current);
            closeMenuTimeoutRef.current = null;
        }
    };

    const isInsideAnyMenu = (target: EventTarget | null): boolean => {
        if (!(target instanceof Node)) return false;
        return menuRootRef.current?.contains(target) ?? false;
    };

    useEffect(() => {
        if (!inputImageContextMenu.visible) return;

        const scheduleClose = () => {
            if (closeMenuTimeoutRef.current) {
                clearTimeout(closeMenuTimeoutRef.current);
                closeMenuTimeoutRef.current = null;
            }
            closeMenuTimeoutRef.current = setTimeout(() => {
                closeMenu();
            }, 100);
        };

        const handleGlobalPointerMove = (e: PointerEvent) => {
            if (isInsideAnyMenu(e.target)) {
                if (closeMenuTimeoutRef.current) {
                    clearTimeout(closeMenuTimeoutRef.current);
                    closeMenuTimeoutRef.current = null;
                }
                return;
            }
            scheduleClose();
        };

        const handleGlobalPointerDown = (e: PointerEvent) => {
            if (!isInsideAnyMenu(e.target)) {
                closeMenu();
            }
        };

        window.addEventListener('pointermove', handleGlobalPointerMove, true);
        window.addEventListener('pointerdown', handleGlobalPointerDown, true);

        return () => {
            window.removeEventListener('pointermove', handleGlobalPointerMove, true);
            window.removeEventListener('pointerdown', handleGlobalPointerDown, true);
            if (closeMenuTimeoutRef.current) {
                clearTimeout(closeMenuTimeoutRef.current);
            }
        };
    }, [inputImageContextMenu.visible]);

    // 发送到当前对话：本地缓存优先 assetId 引用；先开对话 + 乐观缩略图，避免等压缩才出现
    const handleSendToChat = async () => {
        const nodeId = inputImageContextMenu.nodeId;
        const node = nodes.find(n => n.id === nodeId);
        if (node?.content) {
            const pendingToken = `input_${nodeId}_${Date.now()}`;

            let content: string = node.content;

            // 【修复打包后图片裂开】桌面拖入画布的节点在打包环境下 content 为 content_ref，需先解析
            if (contentStore.isContentRef(content)) {
                try {
                    await contentStore.init();
                    const contentId = contentStore.extractId(content);
                    const resolved = await contentStore.get(contentId);
                    if (resolved) content = resolved;
                } catch (e) {
                    console.error('[InputImageContextMenu] content_ref 解析失败:', e);
                }
            }

            try {
                const {
                    collectInputImageOssOriginalCandidates,
                    getInputImageOssRemoteUrl,
                    getInputImagePrimaryAssetId,
                    getInputImageDisplayUrl,
                    isGlobalOssUrlOnlyNode,
                    isOssPublicHttpUrl,
                } = await import('../../utils/globalOssMaterial');
                const { buildChatComposerMediaFromUrl, acceptChatListDisplayUrl } = await import(
                    '../../utils/chatLocalMedia'
                );
                const ossRemote =
                    collectInputImageOssOriginalCandidates(node)[0] ||
                    getInputImageOssRemoteUrl(node) ||
                    '';
                const displayUrl = getInputImageDisplayUrl(node);
                const ossUrlSend =
                    Boolean(ossRemote) ||
                    isGlobalOssUrlOnlyNode(node) ||
                    isOssPublicHttpUrl(displayUrl);
                const assetId = ossUrlSend ? '' : getInputImagePrimaryAssetId(node) || '';
                const sourceUrl = ossRemote || displayUrl || content;
                const isVideo = isCanvasInputVideo(node.settings?.mediaType, ossRemote || content);
                const isImage = !isVideo;
                const mimeType = isVideo ? 'video/mp4' : 'image/png';
                const displayName = `InputImage-${Date.now()}.${isVideo ? 'mp4' : 'png'}`;
                const seededPreview = acceptChatListDisplayUrl(displayUrl) || undefined;

                // 先开对话并关菜单，与生产历史一致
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
                    sourceUrl,
                    assetId: assetId || undefined,
                    seededPreview,
                    name: displayName,
                    isImage,
                    isVideo,
                    mimeType,
                    index: Date.now() % 100000,
                    ossRemoteUrl: ossRemote || undefined,
                });
                if (!attachment) {
                    console.error('[InputImageContextMenu] 发送到对话失败：媒体落盘失败');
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
                console.error('[InputImageContextMenu] 发送到对话失败:', error);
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

    const blobToDataUrl = async (blob: Blob, fallbackMime?: string): Promise<string> => {
        const mime = blob.type || fallbackMime || 'image/png';
        return new Promise<string>((resolve, reject) => {
            try {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = () => reject(new Error('读取 Blob 为 data URL 失败'));
                reader.readAsDataURL(blob);
            } catch {
                reject(new Error(`无法读取 Blob: ${mime}`));
            }
        });
    };

    const urlToDataUrl = async (url: string): Promise<string> => {
        if (url.startsWith('data:')) return url;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`无法加载: ${res.status}`);
        const blob = await res.blob();
        return blobToDataUrl(blob, blob.type);
    };

    // 发送素材到 Eagle（图片/视频均支持）
    const handleSendToEagle = async () => {
        const nodeId = inputImageContextMenu.nodeId;
        const node = nodes.find((n) => n.id === nodeId);
        if (!node || node.type !== 'input-image' || typeof node.content !== 'string') {
            closeMenu();
            return;
        }

        try {
            const ok = await checkEagleAvailable();
            if (!ok) {
                toastError?.('请先启动 Eagle 应用');
                return;
            }

            // 1) 解析 content_ref（打包环境常见）
            let contentUrl = node.content;
            if (contentStore.isContentRef(contentUrl)) {
                await contentStore.init();
                const contentId = contentStore.extractId(contentUrl);
                const resolved = await contentStore.get(contentId);
                if (resolved) contentUrl = resolved;
            }

            // 2) 优先用 settings._assetId 从缓存拿 blob（避免 blob/file/asset.localhost 无法被 Eagle 访问）
            const assetId = (node.settings as any)?._assetId as string | undefined;
            if (assetId) {
                const blob = await assetStore.getAssetBlob(assetId);
                if (blob) {
                    contentUrl = await blobToDataUrl(blob);
                }
            }
            // 3) 仍是本地地址时物化为 data:（含 convertFileSrc 的 asset.localhost）
            if (!contentUrl.startsWith('data:')) {
                const { isTauriAssetProtocolUrl } = await import('../../utils/canvasStorageMode');
                const isRemoteHttp =
                    /^https?:\/\//i.test(contentUrl) && !isTauriAssetProtocolUrl(contentUrl);
                if (!isRemoteHttp) {
                    contentUrl = await urlToDataUrl(contentUrl);
                }
            }

            const isVideo = isVideoMaterial;
            const dataMime = contentUrl.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase() || '';
            let ext = isVideo ? 'mp4' : 'jpg';
            if (dataMime === 'image/jpeg' || dataMime === 'image/jpg') ext = 'jpg';
            else if (dataMime === 'image/png') ext = 'png';
            else if (dataMime === 'image/webp') ext = 'webp';
            else if (dataMime === 'image/gif') ext = 'gif';
            else if (dataMime.startsWith('video/')) ext = dataMime.includes('webm') ? 'webm' : 'mp4';
            const safeNameBase = (node.nodeName || 'Media').trim().replace(/[\\/:*?"<>|]+/g, '_') || 'Media';
            const name = `${safeNameBase}-${Date.now()}.${ext}`;

            const annotation = (node.prompt || '').trim() || undefined;

            await addItemsToEagle([{ url: contentUrl, name, annotation }]);
            closeMenu();
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            toastError?.(msg);
            console.warn('[InputImageContextMenu] send to Eagle failed:', e);
            closeMenu();
        }
    };

    const handleSendToCanvasAsThumbnail = () => {
        const node = nodes.find(n => n.id === inputImageContextMenu.nodeId);
        if (node?.type === 'input-image' && typeof node.content === 'string') {
            onProcessImage?.({
                name: node.nodeName?.trim() || '图片',
                loadSource: async () => (await resolveInputImageNodeContentForCrop(node)) || String(node.content),
                position: { x: node.x + node.width + 24, y: node.y },
            });
        }
        closeMenu();
    };

    const nodeForMenu = inputImageContextMenu.nodeId ? nodes.find((n) => n.id === inputImageContextMenu.nodeId) : undefined;
    const mediaType = (nodeForMenu?.settings as any)?.mediaType as 'image' | 'video' | 'audio' | undefined;
    const isVideoMaterial = isCanvasInputVideo(mediaType, nodeForMenu?.content || '');

    const handleSaveToMaterialLibrary = async () => {
        const nodeId = inputImageContextMenu.nodeId;
        const node = nodes.find((n) => n.id === nodeId);
        if (!node || node.type !== 'input-image' || typeof node.content !== 'string') {
            closeMenu();
            return;
        }
        const st = (node.settings || {}) as Record<string, unknown>;
        const media = (st.mediaType as 'image' | 'video' | 'audio' | undefined) || (isVideoMaterial ? 'video' : 'image');
        const ext = media === 'video' ? 'mp4' : media === 'audio' ? 'mp3' : 'png';
        let originalUrl: string | undefined;
        let thumbnailUrl: string | undefined;
        try {
            const { OSS_REMOTE_URL_SETTING_KEY, OSS_THUMBNAIL_URL_SETTING_KEY, isOssPublicHttpUrl } = await import('../../utils/globalOssMaterial');
            const remote = String(st[OSS_REMOTE_URL_SETTING_KEY] || st._ossRemoteUrl || '').trim();
            if (remote && isOssPublicHttpUrl(remote)) originalUrl = remote;
            const thumb = String(st[OSS_THUMBNAIL_URL_SETTING_KEY] || st._ossThumbnailUrl || '').trim();
            if (thumb && isOssPublicHttpUrl(thumb)) thumbnailUrl = thumb;
        } catch {
            /* ignore */
        }
        onSaveToMaterialLibrary?.({
            url: node.content,
            originalUrl,
            thumbnailUrl,
            name: `${(node.nodeName || 'node').replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`,
            type: media,
            assetId: typeof st._assetId === 'string' ? st._assetId : undefined,
        });
        closeMenu();
    };

    return (
        <>
            {inputImageContextMenu.visible && (
        <CanvasActionMenu
            ref={menuRootRef}
            x={inputImageContextMenu.x}
            y={inputImageContextMenu.y}
            isDark={isDark}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
        >
            <CanvasActionMenuItem icon={MessageSquare} label={tUi('发送到当前对话')} description={tUi('添加到当前对话作为参考')} onClick={handleSendToChat} />
            {!isVideoMaterial && nodeForMenu && <CanvasActionMenuItem icon={ImageIcon} label={tUi('在 PS 中编辑')} description={tUi('打开原图进行图层编辑')} onClick={() => { openPhotoCraftNode(nodeForMenu); closeMenu(); }} />}
            {onSendToOtherCanvas && <CanvasActionMenuItem icon={ArrowUpRight} label={tUi('发送到其他画布')} description={tUi('选择项目和目标画布')} onClick={() => {
                if (nodeForMenu) onSendToOtherCanvas({ kind: 'nodes', nodes: [nodeForMenu] });
                closeMenu();
            }} />}
            <CanvasActionMenuItem icon={ImageIcon} label={tUi('发送到Eagle端')} description={tUi('收藏到 Eagle 素材管理器')} onClick={handleSendToEagle} />
            <CanvasActionMenuItem icon={ImageIcon} label={tUi('保存到素材库')} description={tUi('保存素材，方便后续使用')} onClick={handleSaveToMaterialLibrary} />
            {!isVideoMaterial && (
                <CanvasActionMenuItem icon={Minimize2} label={tUi('缩图')} description={tUi('调整尺寸、压缩质量与文件大小')} onClick={handleSendToCanvasAsThumbnail} />
            )}
        </CanvasActionMenu>
            )}
        </>
    );
};

export default InputImageContextMenu;
