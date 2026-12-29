// 节点操作逻辑 Hook
// 提取节点相关的操作函数，包括下载、双击等

import { useCallback, useRef } from 'react';
import type { CanvasNode, Connection, HistoryItem, ManifestAsset } from '../types';
import type { LightboxItem } from '../components/UI/Lightbox';
import { contentStore } from '../utils/contentStore';
import { convertAudioBlobToMp3 } from '../utils/audioToMp3';
import * as pathApi from '@tauri-apps/api/path';
import * as fsPlugin from '@tauri-apps/plugin-fs';
import { localCacheManager } from '../hooks/useCacheDirectory';
import { getGenImageVideoAllDownloadUrls } from '../utils/genNodeOutputUrl';
import { findHistoryItemForGenNode, getGenNodeOssOriginalUrl, isOssPublicHttpUrl, normalizeOssPublicHttpUrl, pickHistoryOssUrlForGenNode, pickPreviewOssRemoteUrl, resolveGlobalOssThumbnailToOriginalUrl } from '../utils/globalOssMaterial';
import { isGlobalOssUploadEnabled } from '../utils/mediaHostingOss';
import {
    buildCompactGenNodeLightboxPayload,
    isCompactGenerationWidgetNode,
    pickCompactOssOriginalUrl,
    resolveCompactGenMainDisplayOriginalUrl,
    wasCompactLightboxJustHandled,
} from '../utils/compactGenVersions';
import { getCanvasGenNodeThumbSyncUrl } from '../utils/canvasNodeThumbUrl';
import { buildInputImageLightboxPayload } from '../utils/inputImageLightbox';
import {
    isOssOriginalUrlWithPreviewWebpBlob,
    isPlausibleVideoDownloadBlob,
    isPlausibleVideoDownloadSize,
    shouldPreferNetworkImageDownload,
    shouldPreferNetworkVideoDownload,
} from '../utils/downloadMediaValidation';
import { sanitizeDownloadFileName, generateNodeDownloadFileName } from '../utils/downloadFileName';
import {
    canSaveUserDownloadOffThread,
    isLocalCacheThumbnailPathOrUrl,
    parseLocalAssetIdFromUrl,
    tryCopyLocalAssetToUserDownloadFolder,
    trySaveHttpUrlToUserDownloadFolder,
} from '../utils/lightboxDownload';
import { isCanvasLocalCacheMode, isTauriAssetProtocolUrl } from '../utils/canvasStorageMode';
import { exportTilePatternBlob } from '../utils/tileNodeExport';
import { publishDownloadCanvasProgress, waitForDownloadCanvasGestureIdle } from '../app/download/downloadGestureYield';

// 检测是否在Tauri环境中（动态检测）
function checkIsTauri(): boolean {
    // Tauri v2 检测方法
    if (typeof window !== 'undefined') {
        // 检查 window.__TAURI_INTERNALS__
        if ('__TAURI_INTERNALS__' in window) {
            return true;
        }
        // 检查 window.__TAURI__
        if ('__TAURI__' in window) {
            return true;
        }
        // 检查是否可以导入 @tauri-apps/api
        try {
            // 如果在Tauri环境中，这个模块应该存在
            return true; // 我们稍后会在实际调用时验证
        } catch {
            return false;
        }
    }
    return false;
}

// 通过Tauri后端下载文件（绕过CORS限制）
async function downloadViaTauri(url: string): Promise<Blob> {
    try {
        console.log('[Download] Attempting to use Tauri backend...');
        
        // 动态导入Tauri API (Tauri v2)
        const { invoke } = await import('@tauri-apps/api/core');
        console.log('[Download] Tauri API imported successfully');
        console.log('[Download] Calling Tauri command: download_file_bypass_cors');
        console.log('[Download] URL:', url);
        
        // 调用Tauri后端命令下载文件
        // 二进制 IPC：Rust 返回原始字节（ArrayBuffer）；兼容旧版 number[] 返回
        const raw = await invoke<unknown>('download_file_bypass_cors', { url });
        const uint8Array =
            raw instanceof ArrayBuffer ? new Uint8Array(raw) :
            raw instanceof Uint8Array ? raw :
            Array.isArray(raw) ? Uint8Array.from(raw as number[]) :
            (() => { throw new Error('Invalid download response'); })();
        console.log('[Download] Received bytes from Tauri:', uint8Array.length);
        
        const blob = new Blob([uint8Array as unknown as BlobPart]);
        
        console.log(`[Download] ✅ Tauri download successful, size: ${(blob.size / 1024 / 1024).toFixed(2)}MB`);
        return blob;
    } catch (error) {
        console.error('[Download] Tauri download failed:', error);
        throw error;
    }
}

function isUserAbsolutePath(dir: string): boolean {
    const s = dir.trim();
    if (!s) return false;
    if (s.startsWith('/')) return true;
    if (/^[A-Za-z]:[/\\]/.test(s)) return true;
    if (s.startsWith('\\\\')) return true;
    return false;
}

/** 避免 URL 提取出的文件名带盘符路径 */
async function writeBlobToDownloadDirectory(blob: Blob, fileName: string): Promise<string> {
    const fs = fsPlugin;
    const path = pathApi;

    const customDir = localStorage.getItem('qiaodoumayi_download_directory')?.trim();
    let targetDir: string;

    if (customDir && isUserAbsolutePath(customDir)) {
        targetDir = customDir;
        console.log('[SaveFile] Using custom absolute directory:', targetDir);
    } else if (customDir) {
        const docDir = await path.documentDir();
        targetDir = await path.join(docDir, customDir);
        console.log('[SaveFile] Using custom relative directory:', targetDir);
    } else {
        const docDir = await path.documentDir();
        targetDir = await path.join(docDir, 'Qiaodoumayi_Media');
        console.log('[SaveFile] Using default directory:', targetDir);
    }

    const dirExists = await fs.exists(targetDir);
    if (!dirExists) {
        console.log('[SaveFile] Creating directory:', targetDir);
        await fs.mkdir(targetDir, { recursive: true });
    }

    const filePath = await path.join(targetDir, fileName);
    console.log('[SaveFile] Target file path:', filePath);

    const arrayBuffer = await blob.arrayBuffer();
    const uint8Array = new Uint8Array(arrayBuffer);
    await fs.writeFile(filePath, uint8Array);
    console.log('[SaveFile] ✅ File saved successfully via Tauri:', filePath);

    return targetDir;
}

// 保存文件到本地（支持 Tauri / Electron 原生壳与浏览器）
async function saveFile(blob: Blob, fileName: string): Promise<string> {
    const safeFileName = sanitizeDownloadFileName(fileName);
    try {
        console.log('[SaveFile] Attempting to use Tauri file system API');
        return await writeBlobToDownloadDirectory(blob, safeFileName);
    } catch (tauriError) {
        const extMatch = safeFileName.match(/(\.[^.]+)$/);
        const ext = extMatch?.[1] ?? '';
        const fallbackName = sanitizeDownloadFileName(`download_${Date.now()}${ext}`, 40);
        try {
            console.warn('[SaveFile] Retrying with short filename after error:', tauriError);
            return await writeBlobToDownloadDirectory(blob, fallbackName);
        } catch (retryError) {
            console.error('[SaveFile] Tauri failed, using browser download. Error:', retryError);
        }

        const downloadUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = safeFileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(downloadUrl);

        console.log('[SaveFile] ✅ Browser download triggered');
        return '';
    }
}

// 通过image元素下载图片（绕过CORS限制）
async function downloadViaImageElement(url: string): Promise<Blob> {
    await waitForDownloadCanvasGestureIdle();
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        
        const timeout = setTimeout(() => {
            reject(new Error('Image loading timeout'));
        }, 30000); // 30秒超时
        
        img.onload = () => {
            clearTimeout(timeout);
            void waitForDownloadCanvasGestureIdle().then(() => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = img.width;
                    canvas.height = img.height;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) throw new Error('Failed to get canvas context');

                    ctx.drawImage(img, 0, 0);

                    canvas.toBlob((blob) => {
                        if (blob) {
                            resolve(blob);
                        } else {
                            reject(new Error('Failed to create blob from canvas'));
                        }
                    }, 'image/png');
                } catch (error) {
                    reject(error);
                }
            }, reject);
        };
        
        img.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('Failed to load image'));
        };
        
        img.src = url;
    });
}

/** 由 MIME 推断图片下载扩展名（与缓存目录 manifest 中 image/jpeg → jpg 一致） */
function mimeTypeToImageExtension(mime: string): string | null {
    const m = mime.split(';')[0].trim().toLowerCase();
    if (!m.startsWith('image/')) return null;
    const sub = m.slice('image/'.length).split('+')[0];
    if (sub === 'jpeg' || sub === 'jpg' || sub === 'pjpeg') return 'jpg';
    if (sub === 'svg+xml' || sub === 'svg') return 'svg';
    if (/^[a-z0-9]+$/.test(sub)) return sub;
    return null;
}

function extensionFromFilePathSegment(name: string): string | null {
    const m = /\.([a-zA-Z0-9]+)$/.exec(name.split('?')[0] || '');
    if (!m) return null;
    let ext = m[1].toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    const allowed = new Set(['jpg', 'png', 'webp', 'gif', 'bmp', 'svg', 'avif', 'heic', 'heif']);
    return allowed.has(ext) ? ext : null;
}

function fileNameWithImageUrlExtension(name: string, url: string): string {
    const ext = extensionFromImageUrl(url);
    if (!ext) return name;
    return `${name.replace(/\.[^.]+$/, '')}.${ext}`;
}

function extensionFromImageUrl(url: string): string | null {
    try {
        if (url.startsWith('data:')) {
            const semi = url.indexOf(';');
            const mime = semi > 5 ? url.slice(5, semi) : '';
            return mimeTypeToImageExtension(mime);
        }
        const last = url.split('?')[0].split('/').pop() || '';
        return extensionFromFilePathSegment(last);
    } catch {
        return null;
    }
}

async function sniffImageExtensionFromBlob(blob: Blob): Promise<string | null> {
    if (blob.size < 12) return null;
    const buf = await blob.slice(0, 16).arrayBuffer();
    const u = new Uint8Array(buf);
    if (u[0] === 0xff && u[1] === 0xd8 && u[2] === 0xff) return 'jpg';
    if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47) return 'png';
    if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46) return 'gif';
    if (
        u[0] === 0x52 &&
        u[1] === 0x49 &&
        u[2] === 0x46 &&
        u[3] === 0x46 &&
        u[8] === 0x57 &&
        u[9] === 0x45 &&
        u[10] === 0x42 &&
        u[11] === 0x50
    ) {
        return 'webp';
    }
    return null;
}

/**
 * 批量下载图片时：本地缓存条目优先 manifest；全局 OSS images/ 原图优先 URL 扩展名与魔数（勿用预览 WebP manifest）
 */
async function resolveDownloadImageFileExtension(opts: {
    blob: Blob;
    assetIdHint?: string;
    cacheReadMime?: string;
    responseMime?: string;
    sourceUrl: string;
}): Promise<string | null> {
    const tryMime = (raw?: string | null) => {
        if (!raw) return null;
        return mimeTypeToImageExtension(raw);
    };

    if (shouldPreferNetworkImageDownload(opts.sourceUrl, 'image')) {
        const fromUrl = extensionFromImageUrl(opts.sourceUrl);
        if (fromUrl) return fromUrl;
        const fromSniff = await sniffImageExtensionFromBlob(opts.blob);
        if (fromSniff) return fromSniff;
        const fromResp = tryMime(opts.responseMime);
        if (fromResp) return fromResp;
        const fromBlob = tryMime(opts.blob.type);
        if (fromBlob) return fromBlob;
        return null;
    }

    const fromCacheMime = tryMime(opts.cacheReadMime);
    if (fromCacheMime) return fromCacheMime;

    let manifestMeta: Pick<ManifestAsset, 'fileName' | 'mimeType'> | null = null;
    if (opts.assetIdHint && localCacheManager.hasAsset(opts.assetIdHint)) {
        manifestMeta = localCacheManager.getAssetManifestMeta(opts.assetIdHint);
    }
    const fromManifestMime = tryMime(manifestMeta?.mimeType);
    if (fromManifestMime) return fromManifestMime;

    // 实际字节优先于扩展名 / Blob.type（Tauri 曾统一落盘为 .png 但内容为 JPEG）
    const fromSniff = await sniffImageExtensionFromBlob(opts.blob);
    if (fromSniff) return fromSniff;

    if (manifestMeta?.fileName) {
        const base = manifestMeta.fileName.split('/').pop() || manifestMeta.fileName;
        const fromManifestPath = extensionFromFilePathSegment(base);
        if (fromManifestPath) return fromManifestPath;
    }

    const fromBlob = tryMime(opts.blob.type);
    if (fromBlob) return fromBlob;
    const fromResp = tryMime(opts.responseMime);
    if (fromResp) return fromResp;

    if (opts.assetIdHint) {
        const { assetStore } = await import('../utils/assetStore');
        const rec = await assetStore.getAssetRecord(opts.assetIdHint);
        const fromRec = tryMime(rec?.mimeType);
        if (fromRec) return fromRec;
    }

    return extensionFromImageUrl(opts.sourceUrl);
}

const DOWNLOAD_ITEM_TIMEOUT_MS: Record<'image' | 'video' | 'audio', number> = {
    image: 60_000,
    // Native streaming retries can take 300 + 480 + 480 seconds; do not report failure while it still saves.
    video: 22 * 60_000,
    audio: 180_000,
};

function withTimeoutOrAbort<T>(
    promise: Promise<T>,
    ms: number,
    label: string,
    isAborted: () => boolean,
): Promise<T> {
    return new Promise((resolve, reject) => {
        let poll = 0;
        const timer = window.setTimeout(() => {
            window.clearInterval(poll);
            reject(new Error(`${label}超时（${Math.round(ms / 1000)}秒）`));
        }, ms);
        poll = window.setInterval(() => {
            if (!isAborted()) return;
            window.clearTimeout(timer);
            window.clearInterval(poll);
            reject(new Error('下载已取消'));
        }, 150);
        promise.then(
            (value) => {
                window.clearTimeout(timer);
                window.clearInterval(poll);
                resolve(value);
            },
            (err) => {
                window.clearTimeout(timer);
                window.clearInterval(poll);
                reject(err);
            },
        );
    });
}

interface UseNodeOperationsProps {
    nodes: CanvasNode[];
    connections: Connection[];
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    setIsDownloading: (value: boolean) => void;
    setDownloadProgress: (value: { current: number; total: number }) => void;
    setLightboxItem: (item: HistoryItem | LightboxItem | null) => void;
    setLightboxOpen: (value: boolean) => void;
    // 【新增】下载状态回调
    onDownloadStart?: (total: number) => void;
    onDownloadProgress?: (current: number, total: number, fileName: string) => void;
    onDownloadComplete?: (success: number, failed: number) => void;
    onDownloadError?: (message: string) => void;
    getCancellationToken?: () => { isCancelled?: boolean } | null | undefined;
    /** 创建取消令牌并标记 isDownloading，须在弹出 Toast 前调用 */
    startDownload?: (total?: number) => void;
}

export function useNodeOperations({
    nodes,
    connections,
    selectedNodeId,
    selectedNodeIds,
    setNodes,
    setIsDownloading,
    setDownloadProgress,
    setLightboxItem,
    setLightboxOpen,
    onDownloadStart,
    onDownloadProgress,
    onDownloadComplete,
    onDownloadError,
    getCancellationToken,
    startDownload,
}: UseNodeOperationsProps) {
    const downloadEpochRef = useRef(0);

    const abortDownload = useCallback(() => {
        downloadEpochRef.current += 1;
        setIsDownloading(false);
        setDownloadProgress({ current: 0, total: 0 });
    }, [setIsDownloading, setDownloadProgress]);

    const isDownloadAborted = useCallback(
        (epoch: number) =>
            epoch !== downloadEpochRef.current || Boolean(getCancellationToken?.()?.isCancelled),
        [getCancellationToken],
    );

    const finishDownloadUi = useCallback(() => {
        publishDownloadCanvasProgress(() => {
            setIsDownloading(false);
            setDownloadProgress({ current: 0, total: 0 });
        });
    }, [setIsDownloading, setDownloadProgress]);
    
    // 批量下载选中节点的图片/视频（可指定 nodeIds，供绘画节点顶栏与右上角「下载」共用）
    // 注意：按钮 onClick 可能把 MouseEvent 当首参传入，需与真正的 id 列表区分开
    const handleDownloadSelected = useCallback(async (nodeIds?: string[] | Set<string>) => {
        const overrideIds =
            nodeIds == null || typeof nodeIds !== 'object'
                ? null
                : nodeIds instanceof Set
                  ? nodeIds
                  : Array.isArray(nodeIds)
                    ? new Set(nodeIds.map((id) => String(id || '').trim()).filter(Boolean))
                    : null;
        // 用这一帧画面上的节点和选区。nodesRef 只在 Agent 模式下回写，框选后拿它会匹配不到当前节点，点击就像没触发。
        const targetIds = overrideIds
            ? new Set(overrideIds)
            : selectedNodeIds.size > 0
              ? new Set(selectedNodeIds)
              : selectedNodeId
                ? new Set([selectedNodeId])
                : new Set<string>();
        const nodesToDownload = nodes.filter((n) => targetIds.has(n.id));
        
        if (nodesToDownload.length === 0) {
            onDownloadError?.(
                overrideIds ? '当前节点没有可下载的图片、视频或音频' : '请先选中要下载的节点',
            );
            return;
        }

        const epoch = ++downloadEpochRef.current;
        // 立刻换掉上一轮的取消标记，否则框选后一点击就会被当成「已取消」直接返回。
        startDownload?.(nodesToDownload.length);
        setIsDownloading(true);

        const { resolveNodeDownloadUrl } = await import('../utils/globalOssMaterial');

        const getPreviewUpstreamNodes = (previewId: string): CanvasNode[] =>
            connections
                .filter((c) => c.to === previewId)
                .map((c) => nodes.find((n) => n.id === c.from))
                .filter((n): n is CanvasNode => n != null);

        // 提取所有可下载的URL（先收集，稍后异步生成文件名）
        const downloadItemsToProcess: Array<{ 
            url: string; 
            node: CanvasNode; 
            nodeIndex: number; 
            fileIndex?: number; 
            extension: string; 
            type: 'image' | 'video' | 'audio';
            /** 与多图索引对齐，供本地缓存原图解析（AI 绘画 batch / mj 多图） */
            assetIdHint?: string;
            /** 已栅格化的平铺图，禁止再走上游原图缓存 */
            readyBlob?: Blob;
        }> = [];

        const isAudioUrl = (url: string) => /\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/i.test((url || '').split('?')[0]) || (url || '').startsWith('data:audio');
        const tileExports: Array<{ node: CanvasNode; nodeIndex: number }> = [];
        const threeDExports: Array<{ node: CanvasNode; nodeIndex: number }> = [];
        
        nodesToDownload.forEach((node, nodeIndex) => {
            // 预览节点
            if (node.type === 'preview') {
                const upstream = getPreviewUpstreamNodes(node.id);
                const previewSettings = (node.settings || {}) as Record<string, unknown>;
                const stitchedFull =
                    previewSettings._isStoryboardMosaic &&
                    typeof previewSettings._stitchedFullUrl === 'string'
                        ? previewSettings._stitchedFullUrl.trim()
                        : '';
                const pushPreviewUrl = (rawUrl: string, fileIndex?: number) => {
                    if (!rawUrl) return;
                    const isAudio = node.previewType === 'audio' || isAudioUrl(rawUrl);
                    const isVideo =
                        node.previewType === 'video' || rawUrl.includes('.mp4') || rawUrl.includes('video');
                    const mediaType = isAudio ? 'audio' : isVideo ? 'video' : 'image';
                    const url = resolveNodeDownloadUrl(node, rawUrl, {
                        upstreamNodes: upstream,
                        mediaType,
                        imageIndex: fileIndex,
                    });
                    downloadItemsToProcess.push({
                        url,
                        node,
                        nodeIndex,
                        fileIndex,
                        extension: isAudio ? 'mp3' : isVideo ? 'mp4' : 'png',
                        type: mediaType,
                    });
                };

                // 拼图完成态：只下载拼接全图，忽略残留的 previewMjImages / 上游首图
                if (stitchedFull) {
                    pushPreviewUrl(stitchedFull);
                    return;
                }

                const previewMjImages = (node.previewMjImages as string[]) || [];
                if (previewMjImages.length > 0) {
                    previewMjImages.forEach((url, idx) => pushPreviewUrl(url, idx));
                } else if (node.selectedPreviewImage) {
                    pushPreviewUrl(node.selectedPreviewImage as string);
                } else if (node.content) {
                    pushPreviewUrl(node.content);
                } else {
                    for (const up of upstream) {
                        if (
                            (up.type === 'topaz-upscale' || up.type === 'jimeng-super-resolution' || up.type === 'image-wash' || up.type === 'image-upscale' || up.type === 'fal-rembg' || up.type === 'virtual-try-on') &&
                            typeof up.content === 'string' &&
                            up.content.trim()
                        ) {
                            pushPreviewUrl(up.content);
                            break;
                        }
                    }
                }
            }
            // 高清放大 / 即梦超分：画布 content 常为 preview 缩略图，下载须绑原图 assetId
            else if (
                (node.type === 'topaz-upscale' || node.type === 'jimeng-super-resolution' || node.type === 'image-wash' || node.type === 'image-upscale' || node.type === 'fal-rembg' || node.type === 'virtual-try-on') &&
                node.content
            ) {
                const isVideo =
                    node.previewType === 'video' ||
                    String(node.settings?.previewType || '').toLowerCase() === 'video' ||
                    node.content.includes('.mp4') ||
                    node.content.includes('video');
                const mediaType = isVideo ? 'video' : 'image';
                const st = (node.settings || {}) as Record<string, unknown>;
                const anyNode = node as CanvasNode & { _contentAssetId?: string };
                const localCacheId = String(
                    st._localCacheAssetId ||
                        st._contentAssetId ||
                        st._assetId ||
                        anyNode._contentAssetId ||
                        parseLocalAssetIdFromUrl(node.content) ||
                        '',
                ).trim();
                let url = resolveNodeDownloadUrl(node, node.content, { mediaType });
                // 本地缓存：content 多为 preview convertFileSrc，强制走原图 asset
                if (
                    localCacheId &&
                    isCanvasLocalCacheMode() &&
                    localCacheManager.isAvailable() &&
                    !/^https?:\/\//i.test(url)
                ) {
                    url = `local-asset://${encodeURIComponent(localCacheId)}`;
                } else if (
                    localCacheId &&
                    localCacheManager.isAvailable() &&
                    (url.startsWith('blob:') ||
                        url.startsWith('data:') ||
                        isLocalCacheThumbnailPathOrUrl(url) ||
                        isTauriAssetProtocolUrl(url))
                ) {
                    url = `local-asset://${encodeURIComponent(localCacheId)}`;
                }
                downloadItemsToProcess.push({
                    url,
                    node,
                    nodeIndex,
                    extension: isVideo ? 'mp4' : 'png',
                    type: mediaType,
                    assetIdHint: localCacheId || undefined,
                });
            }
            // 图片输入节点（含音频，如从历史发送的音频）
            else if (node.type === 'input-image' && node.content) {
                const mediaType = node.settings?.mediaType as string | undefined;
                const isAudio = mediaType === 'audio' || isAudioUrl(node.content);
                const isVideo = mediaType === 'video';
                const type = isAudio ? 'audio' : isVideo ? 'video' : 'image';
                const st = (node.settings || {}) as Record<string, unknown>;
                const committedEditPreview =
                    type === 'image' && typeof st.editImageCommittedPreview === 'string'
                        ? String(st.editImageCommittedPreview).trim()
                        : '';
                const committedEditOssRemote =
                    type === 'image' && typeof st.editImageCommittedOssRemote === 'string'
                        ? String(st.editImageCommittedOssRemote).trim()
                        : '';
                let url =
                    committedEditOssRemote ||
                    (committedEditPreview
                        ? committedEditPreview
                        : resolveNodeDownloadUrl(node, node.content, { mediaType: type }));
                const localCacheId = String(
                    st._localCacheAssetId ||
                        st._contentAssetId ||
                        st._assetId ||
                        parseLocalAssetIdFromUrl(url) ||
                        parseLocalAssetIdFromUrl(node.content) ||
                        '',
                ).trim();
                // 本地缓存：展示用 blob/preview/thumbnails 不可当原图，改走 local-asset 磁盘直拷
                if (
                    localCacheId &&
                    localCacheManager.isAvailable() &&
                    (url.startsWith('blob:') ||
                        url.startsWith('data:') ||
                        !String(url || '').trim() ||
                        isLocalCacheThumbnailPathOrUrl(url) ||
                        (isCanvasLocalCacheMode() &&
                            !/^https?:\/\//i.test(url) &&
                            isTauriAssetProtocolUrl(url)))
                ) {
                    url = `local-asset://${encodeURIComponent(localCacheId)}`;
                }

                downloadItemsToProcess.push({
                    url,
                    node,
                    nodeIndex,
                    extension: isAudio ? 'mp3' : isVideo ? 'mp4' : 'png',
                    type,
                    assetIdHint: localCacheId || undefined,
                });
            }
            // 视频输入节点
            else if (node.type === 'video-input' && node.content) {
                downloadItemsToProcess.push({
                    url: node.content,
                    node,
                    nodeIndex,
                    extension: 'mp4',
                    type: 'video',
                    assetIdHint: parseLocalAssetIdFromUrl(node.content) || undefined,
                });
            }
            // 旧版角色/场景视频节点（非内联 gen-video，仅单段 content）
            else if ((node.type === 'generate-character-video' || node.type === 'generate-scene-video') && node.content) {
                downloadItemsToProcess.push({
                    url: node.content,
                    node,
                    nodeIndex,
                    extension: 'mp4',
                    type: 'video',
                    assetIdHint: parseLocalAssetIdFromUrl(node.content) || undefined,
                });
            }
            // AI 绘画 / 内联视频节点：批量或宫格多图时下载全部 URL，而不是仅 node.content 一张
            else if (node.type === 'gen-image' || node.type === 'gen-video') {
                const historyItem = findHistoryItemForGenNode(node);
                const genItems = getGenImageVideoAllDownloadUrls(node);
                genItems.forEach((entry, idx) => {
                    const rawUrl = String(entry.url || '').trim();
                    // blob 展示链在框选降级后经常已失效；有本地 asset 时直接读盘。
                    const entryUrl =
                        entry.assetId && (!rawUrl || rawUrl.startsWith('blob:'))
                            ? `local-asset://${encodeURIComponent(entry.assetId)}`
                            : rawUrl;
                    if (!entryUrl) return;
                    const pathNoQuery = (rawUrl || entryUrl).split('?')[0] || '';
                    const isVideoUrl =
                        /\.(mp4|webm|mov|m4v)(\?|$)/i.test(pathNoQuery) ||
                        (node.type === 'gen-video' && !/\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(pathNoQuery));
                    downloadItemsToProcess.push({
                        url: entryUrl,
                        node,
                        nodeIndex,
                        fileIndex: genItems.length > 1 ? idx : undefined,
                        extension: isVideoUrl ? 'mp4' : 'png',
                        type: isVideoUrl ? 'video' : 'image',
                        assetIdHint:
                            entry.assetId || historyItem?.id || historyItem?._assetId,
                    });
                });
            }
            else if (
                node.type === 'gen-3d' ||
                (node.type === 'input-image' && String((node.settings as Record<string, unknown> | undefined)?.mediaType || '') === '3d')
            ) {
                threeDExports.push({ node, nodeIndex });
            }
            // RH Comfy 等有 content 且为音频的节点
            else if ((node.type === 'rh-comfy' || node.type === 'rh-app') && node.content && isAudioUrl(node.content)) {
                downloadItemsToProcess.push({ 
                    url: node.content, 
                    node,
                    nodeIndex,
                    extension: 'mp3',
                    type: 'audio'
                });
            }
            // 生成图片节点
            else if ((node.type === 'generate-scene-image' || node.type === 'generate-character-image') && node.settings?.imageUrls) {
                const imageUrls = node.settings.imageUrls as string[];
                imageUrls.forEach((url, idx) => {
                    if (url) {
                        downloadItemsToProcess.push({ 
                            url, 
                            node,
                            nodeIndex,
                            fileIndex: idx,
                            extension: 'png',
                            type: 'image'
                        });
                    }
                });
            }
            // 其他有 content 的节点（含全局 OSS：优先 _ossRemoteUrl）
            else if (node.type === 'image-tile') {
                tileExports.push({ node, nodeIndex });
            }
            else if (node.content) {
                const localId = parseLocalAssetIdFromUrl(node.content);
                const manifestMeta = localId ? localCacheManager.getAssetManifestMeta(localId) : null;
                const isAudio =
                    isAudioUrl(node.content) ||
                    Boolean(manifestMeta?.mimeType?.startsWith('audio/'));
                const isVideo =
                    node.content.includes('.mp4') ||
                    node.content.includes('video') ||
                    node.content.includes('.webm') ||
                    Boolean(manifestMeta?.mimeType?.startsWith('video/')) ||
                    Boolean(manifestMeta?.fileName && /(?:^|\/)videos\//i.test(manifestMeta.fileName));
                const type = isAudio ? 'audio' : isVideo ? 'video' : 'image';
                const url = resolveNodeDownloadUrl(node, node.content, { mediaType: type });
                downloadItemsToProcess.push({
                    url,
                    node,
                    nodeIndex,
                    extension: isAudio ? 'mp3' : isVideo ? 'mp4' : 'png',
                    type,
                    assetIdHint: localId || undefined,
                });
            }
        });

        let tileExportFailed = false;
        let threeDExportFailed = false;
        for (const job of threeDExports) {
            try {
                const { buildThreeDDownloadBlob } = await import('../features/threeD/downloadThreeDModel');
                const { isThreedMeta } = await import('../features/threeD/threeDModel');
                const meta = (job.node.settings as Record<string, unknown> | undefined)?.threedMeta;
                if (!isThreedMeta(meta)) {
                    threeDExportFailed = true;
                    continue;
                }
                const { toastLoading, updateToast, removeToast } = await import('../utils/toastStore');
                const { pickThreeDMeshDisplayUrl } = await import('../features/threeD/threeDDisplay');
                const ossMesh = pickThreeDMeshDisplayUrl(
                    meta,
                    job.node.settings as Record<string, unknown>,
                    meta.source_url,
                );
                const toastId = toastLoading('正在下载 3D 模型…', 0);
                try {
                    const packed = await buildThreeDDownloadBlob(
                        ossMesh && ossMesh !== meta.source_url
                            ? { ...meta, source_url: ossMesh, source_format: meta.source_format || 'glb' }
                            : meta,
                        job.node.nodeName || meta.display_name || '3D模型',
                        {
                            onProgress: ({ percent, label }) => {
                                updateToast(toastId, { message: label, progress: percent });
                            },
                        },
                    );
                    removeToast(toastId);
                    const ext = packed.fileName.toLowerCase().endsWith('.zip') ? 'zip' : 'glb';
                    downloadItemsToProcess.push({
                        url: '',
                        readyBlob: packed.blob,
                        node: job.node,
                        nodeIndex: job.nodeIndex,
                        extension: ext,
                        type: 'image',
                    });
                } catch (error) {
                    removeToast(toastId);
                    throw error;
                }
            } catch (error) {
                threeDExportFailed = true;
                console.error('[Download] 3D 模型打包失败', error);
            }
        }
        for (const job of tileExports) {
            try {
                const blob = await exportTilePatternBlob(job.node, nodes);
                downloadItemsToProcess.push({
                    url: '',
                    readyBlob: blob,
                    node: job.node,
                    nodeIndex: job.nodeIndex,
                    extension: 'png',
                    type: 'image',
                });
            } catch (error) {
                tileExportFailed = true;
                console.error('[Download] 平铺效果导出失败', error);
            }
        }

        if (downloadItemsToProcess.length === 0) {
            onDownloadError?.(
                tileExportFailed
                    ? '平铺效果导出失败'
                    : threeDExportFailed
                      ? '3D 模型打包失败'
                      : '选中的节点中没有可下载的图片、视频或音频',
            );
            finishDownloadUi();
            return;
        }
        if (isDownloadAborted(epoch)) {
            finishDownloadUi();
            return;
        }

        // 异步生成所有文件名
        const downloadItems: Array<{
            url: string;
            name: string;
            type: 'image' | 'video' | 'audio';
            assetIdHint?: string;
            compactLocalRelPathHint?: string;
            readyBlob?: Blob;
        }> = [];
        for (const item of downloadItemsToProcess) {
            const name = await generateNodeDownloadFileName(
                item.node,
                item.nodeIndex,
                item.fileIndex,
                item.extension,
                item.readyBlob ? undefined : item.url,
            );

            // 优先为预览多图场景绑定对应的 assetId（_previewMjAssetIds），确保从本地缓存读取原图
            let assetIdHint: string | undefined = item.readyBlob ? undefined : item.assetIdHint;
            const anyNode = item.node as any;
            const previewSettings = (item.node.settings || {}) as Record<string, unknown>;
            if (
                item.node.type === 'preview' &&
                previewSettings._isStoryboardMosaic &&
                typeof previewSettings._stitchedFullUrl === 'string'
            ) {
                assetIdHint =
                    (typeof previewSettings._contentAssetId === 'string' && previewSettings._contentAssetId.trim()) ||
                    (anyNode._contentAssetId as string | undefined) ||
                    assetIdHint;
            } else if (!assetIdHint && typeof item.fileIndex === 'number' && item.fileIndex >= 0) {
                const mjAssetIds = anyNode._previewMjAssetIds as string[] | undefined;
                if (mjAssetIds && mjAssetIds[item.fileIndex]) {
                    assetIdHint = mjAssetIds[item.fileIndex];
                }
            }
            // 兜底：单图或无 _previewMjAssetIds 时优先本地缓存 assetId，再 _assetId / content
            if (!assetIdHint && !item.readyBlob) {
                const st = (item.node.settings || {}) as Record<string, unknown>;
                const pickStr = (v: unknown) =>
                    typeof v === 'string' && v.trim() ? v.trim() : '';
                assetIdHint =
                    pickStr(st._localCacheAssetId) ||
                    pickStr(st._assetId) ||
                    pickStr(st._contentAssetId) ||
                    pickStr(anyNode._selectedImageAssetId) ||
                    pickStr(anyNode._contentAssetId) ||
                    parseLocalAssetIdFromUrl(item.url) ||
                    parseLocalAssetIdFromUrl(
                        typeof item.node.content === 'string' ? item.node.content : '',
                    ) ||
                    undefined;
            }
            const compactLocalRelPathHint =
                (item.node.settings as Record<string, unknown> | undefined)?._compactOriginalRelPath as
                    | string
                    | undefined;

            downloadItems.push({
                url: item.url,
                name,
                type: item.type,
                assetIdHint,
                compactLocalRelPathHint,
                readyBlob: item.readyBlob,
            });
        }

        if (isDownloadAborted(epoch)) {
            finishDownloadUi();
            return;
        }

        startDownload?.(downloadItems.length);
        setIsDownloading(true);
        publishDownloadCanvasProgress(() => setDownloadProgress({ current: 0, total: downloadItems.length }));
        onDownloadStart?.(downloadItems.length);

        let successCount = 0;
        let failCount = 0;
        let itemGeneration = 0;

        // 下载单个文件的函数
        const downloadFile = async (
            item: {
                url: string;
                name: string;
                type: 'image' | 'video' | 'audio';
                assetIdHint?: string;
                compactLocalRelPathHint?: string;
                readyBlob?: Blob;
            },
            index: number
        ) => {
            if (isDownloadAborted(epoch)) return '';
            const itemGen = itemGeneration;
            const isItemStale = () => itemGen !== itemGeneration || isDownloadAborted(epoch);
            try {
                let blob: Blob | null = item.readyBlob || null;
                let actualUrl = item.url;
                let imageMimeFromCacheRead: string | undefined;
                let imageMimeFromResponse: string | undefined;

                if (blob) {
                    const savedDir = await saveFile(blob, item.name);
                    if (isItemStale()) return '';
                    successCount++;
                    onDownloadProgress?.(index + 1, downloadItems.length, item.name);
                    return savedDir || '';
                }

                if (/^https?:\/\//i.test(actualUrl)) {
                    const { resolvePreviewDownloadUrl } = await import('../utils/globalOssMaterial');
                    actualUrl = resolvePreviewDownloadUrl(actualUrl, { mediaType: item.type });
                }

                // 【修复】处理 content_ref:xxx 格式 - 从 IndexedDB 获取实际内容
                if (contentStore.isContentRef(item.url)) {
                    const contentId = contentStore.extractId(item.url);
                    console.log(`[Download] 从 IndexedDB 获取内容: ${contentId}`);
                    const content = await contentStore.get(contentId);
                    if (content) {
                        actualUrl = content;
                        console.log(`[Download] ✅ 成功获取内容，长度: ${content.length}`);
                    } else {
                        console.error(`[Download] ❌ 内容未找到: ${contentId}`);
                        throw new Error(`内容未找到: ${contentId}`);
                    }
                }
                
                // 【优先】本地缓存：对齐灯箱下载 —— 磁盘直拷，禁止默认把整段视频 readAsset 进 JS 堆
                // 全局 OSS：本地可能只有 thumbnails/ 封面或 256px WebP，有 images/ / videos/ 公网链时优先走网络
                const localAssetId =
                    item.assetIdHint?.trim() || parseLocalAssetIdFromUrl(actualUrl) || undefined;
                const skipLocalCacheForOssRemote =
                    shouldPreferNetworkVideoDownload(actualUrl, item.type) ||
                    shouldPreferNetworkImageDownload(actualUrl, item.type) ||
                    // 仅公网 OSS thumbnails/ 才跳过本地；本地 convertFileSrc 的 thumbnails/ 须改走原图 asset
                    (item.type === 'image' &&
                        /\/thumbnails\//i.test(actualUrl) &&
                        isOssPublicHttpUrl(actualUrl) &&
                        !isTauriAssetProtocolUrl(actualUrl));
                const isPreviewWindowAssetHint = Boolean(
                    localAssetId &&
                        /^preview_[^_]+_(?:img\d+|selected|video\d+|selected_video|\d+)/i.test(
                            localAssetId,
                        ),
                );

                if (!skipLocalCacheForOssRemote && !isPreviewWindowAssetHint) {
                    const copied = await tryCopyLocalAssetToUserDownloadFolder({
                        url: actualUrl,
                        assetId: localAssetId,
                        filename: item.name,
                        type: item.type,
                    });
                    if (copied) {
                        if (isItemStale()) return '';
                        console.log(`[Download] ✅ 本地缓存磁盘直拷: ${copied.filename}`);
                        successCount++;
                        onDownloadProgress?.(index + 1, downloadItems.length, copied.filename);
                        return copied.folder;
                    }
                }

                // 公网原图/视频在 Rust 里下到磁盘，WebView 不接触文件字节，画布平移不会被挡住。
                if (!blob && canSaveUserDownloadOffThread(actualUrl, item.type)) {
                    const saveName =
                        item.type === 'image'
                            ? fileNameWithImageUrlExtension(item.name, actualUrl)
                            : item.name;
                    const saved = await trySaveHttpUrlToUserDownloadFolder(actualUrl, saveName);
                    if (saved) {
                        if (item.type === 'video' && !isPlausibleVideoDownloadSize(saved.bytes)) {
                            throw new Error(
                                `视频 "${saveName}" 数据无效（${(saved.bytes / 1024).toFixed(1)}KB），可能下载到了封面缩略图或错误页，请重试`,
                            );
                        }
                        if (isItemStale()) return '';
                        console.log(`[Download] ✅ 后台写盘: ${saveName}`);
                        successCount++;
                        onDownloadProgress?.(index + 1, downloadItems.length, saveName);
                        return saved.folder;
                    }
                }

                if (
                    !skipLocalCacheForOssRemote &&
                    !isPreviewWindowAssetHint &&
                    localAssetId &&
                    localCacheManager.isAvailable()
                ) {
                    try {
                        if (item.type === 'image') {
                            const { readLocalOriginalAssetBlob } = await import(
                                '../utils/historyLocalAssetResolve'
                            );
                            const originalBlob = await readLocalOriginalAssetBlob(
                                localAssetId,
                                /^https?:\/\//i.test(actualUrl) ? actualUrl : undefined,
                                { allowPreviewFallback: false },
                            );
                            if (originalBlob?.size) {
                                blob = originalBlob;
                                imageMimeFromCacheRead = originalBlob.type || undefined;
                                console.log(`[Download] 从本地缓存原图读取: ${item.name}`);
                            }
                        } else if (localCacheManager.hasAsset(localAssetId)) {
                            // 视频仅在直拷失败后显式允许进堆（导出/下载场景）
                            const result = await localCacheManager.readAsset(localAssetId, {
                                allowVideoBlob: item.type === 'video' || item.type === 'audio',
                            });
                            if (result) {
                                if (
                                    item.type === 'video' &&
                                    !(await isPlausibleVideoDownloadBlob(result.blob, result.mimeType))
                                ) {
                                    console.warn(
                                        `[Download] 本地缓存非有效视频(${(result.blob.size / 1024).toFixed(1)}KB)，改从网络下载: ${item.name}`
                                    );
                                } else {
                                    blob = result.blob;
                                    imageMimeFromCacheRead = result.mimeType;
                                    console.log(`[Download] 从本地缓存目录读取: ${item.name}`);
                                }
                            }
                        }
                    } catch (cacheError) {
                        console.warn('[Download] 读取本地缓存失败，退回其他通道:', cacheError);
                    }
                } else if (skipLocalCacheForOssRemote) {
                    console.log(`[Download] OSS 原链优先网络下载: ${item.name}`);
                }

                if (!blob && item.type === 'image' && item.assetIdHint) {
                    try {
                        const { readPreviewWindowAssetOriginalUrl } = await import(
                            '../utils/historyLocalAssetResolve'
                        );
                        const originalUrl = await readPreviewWindowAssetOriginalUrl(
                            item.assetIdHint,
                            actualUrl,
                        );
                        if (originalUrl) {
                            blob = await fetch(originalUrl).then((r) => r.blob());
                            console.log(`[Download] 从预览原图 asset 读取: ${item.name}`);
                        }
                    } catch {
                        /* 继续走 URL 回退 */
                    }
                }

                if (!blob && actualUrl.startsWith('data:')) {
                    // Base64 data URL
                    const response = await fetch(actualUrl);
                    blob = await response.blob();
                } else if (!blob && actualUrl.startsWith('blob:')) {
                    // Blob URL：若是缩略图则取回原图再下载（assetIdHint 用于打包后内存映射丢失时从 IndexedDB / 本地缓存取原图）
                    if (item.type === 'image') {
                        const { readPreviewWindowAssetOriginalUrl } = await import(
                            '../utils/historyLocalAssetResolve'
                        );
                        const { getFullBlobForDisplayUrl } = await import('../utils/helpers');
                        const originalUrl = item.assetIdHint
                            ? await readPreviewWindowAssetOriginalUrl(item.assetIdHint, actualUrl)
                            : null;
                        if (originalUrl) {
                            blob = await fetch(originalUrl).then((r) => r.blob());
                        }
                        if (!blob) {
                            const fullBlob = await getFullBlobForDisplayUrl(
                                actualUrl,
                                item.assetIdHint,
                                item.compactLocalRelPathHint,
                            );
                            blob = fullBlob ?? (await fetch(actualUrl).then((r) => r.blob()));
                        }
                    } else {
                        blob = await fetch(actualUrl).then((r) => r.blob());
                    }
                } else if (
                    !blob &&
                    /^https?:\/\//i.test(actualUrl) &&
                    !isTauriAssetProtocolUrl(actualUrl)
                ) {
                    // 【优化】优先从 IndexedDB 获取已下载的资源（全局 OSS images/ 原图须走网络，避免命中预览 WebP）
                    let cachedBlob: Blob | null = null;
                    if (!skipLocalCacheForOssRemote) {
                        const { assetStore } = await import('../utils/assetStore');
                        cachedBlob = await assetStore.getAssetBlob(actualUrl);

                        if (!cachedBlob) {
                            const possibleIds = [
                                actualUrl,
                                actualUrl.split('?')[0], // 去掉查询参数
                                actualUrl.replace(/^https?:\/\//, ''), // 去掉协议
                            ];
                            for (const id of possibleIds) {
                                cachedBlob = await assetStore.getAssetBlob(id);
                                if (cachedBlob) break;
                            }
                        }
                        // 【Vidu 修复】Vidu S3 视频：先按 _assetId 查找，再按 remoteUrl / pathname 查找
                        if (!cachedBlob && item.assetIdHint) {
                            cachedBlob = await assetStore.getAssetBlob(item.assetIdHint);
                        }
                        if (
                            !cachedBlob &&
                            (actualUrl.includes('prod-ss-vidu') ||
                                actualUrl.includes('prod-sa-vidu') ||
                                (actualUrl.includes('amazonaws') && actualUrl.includes('vidu')))
                        ) {
                            cachedBlob = await assetStore.getAssetBlobByRemoteUrl(actualUrl);
                        }
                    }

                    if (cachedBlob) {
                        if (
                            item.type === 'video' &&
                            !(await isPlausibleVideoDownloadBlob(cachedBlob))
                        ) {
                            console.warn(
                                `[Download] IndexedDB 缓存非有效视频(${(cachedBlob.size / 1024).toFixed(1)}KB)，改从网络下载: ${item.name}`
                            );
                        } else {
                            console.log(`[Download] 从缓存获取: ${item.name}`);
                            blob = cachedBlob;
                        }
                    }
                    if (!blob) {
                        // 缓存中没有，从网络下载
                        console.log(`[Download] 从网络下载: ${actualUrl}`);
                        
                        try {
                            // 方案1: 视频/音频优先使用 downloadWithFallback（120s 超时，Tauri  bypass CORS）
                            const isVideoOrAudio = item.type === 'video' || item.type === 'audio';
                            const isViduS3 = actualUrl.includes('prod-ss-vidu') || actualUrl.includes('prod-sa-vidu') || (actualUrl.includes('amazonaws') && actualUrl.includes('vidu'));
                            if (isVideoOrAudio || isViduS3) {
                                try {
                                    const { downloadWithFallback } = await import('../utils/tauriDownloader');
                                    blob = await downloadWithFallback(actualUrl, 120000);
                                    if (!blob.type && item.type === 'video') {
                                        blob = new Blob([await blob.arrayBuffer()], { type: 'video/mp4' });
                                    } else if (!blob.type && item.type === 'audio') {
                                        blob = new Blob([await blob.arrayBuffer()], { type: 'audio/mpeg' });
                                    }
                                    console.log(`[Download] ✅ Tauri后端下载成功: ${item.name}`);
                                } catch (tauriError) {
                                    console.warn(`[Download] Tauri video/audio download failed, trying fallback:`, tauriError);
                                    throw tauriError;
                                }
                            } else {
                                try {
                                    blob = await downloadViaTauri(actualUrl);
                                    console.log(`[Download] ✅ Tauri后端下载成功: ${item.name}`);
                                } catch (tauriError) {
                                    console.warn(`[Download] Tauri backend failed, falling back to fetch:`, tauriError);
                                    throw tauriError;
                                }
                            }
                        } catch (tauriError) {
                            // 方案2: 尝试直接fetch（支持CORS的服务器）
                            try {
                                const response = await fetch(actualUrl, {
                                    mode: 'cors',
                                    credentials: 'omit'
                                });
                                
                                if (!response.ok) {
                                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                                }

                                imageMimeFromResponse = response.headers.get('content-type') || undefined;
                                blob = await response.blob();
                                console.log(`[Download] ✅ CORS下载成功: ${item.name}, 大小: ${(blob.size / 1024 / 1024).toFixed(2)}MB`);
                            } catch (corsError) {
                                console.warn(`[Download] CORS fetch failed, trying no-cors mode:`, corsError);
                                
                                // 方案3: 如果CORS失败，尝试使用no-cors模式（会得到opaque response）
                                try {
                                    const response = await fetch(actualUrl, {
                                        mode: 'no-cors'
                                    });
                                    
                                    blob = await response.blob();
                                    
                                    // no-cors模式下blob.size可能为0，这是正常的
                                    if (blob.size === 0) {
                                        console.warn(`[Download] no-cors mode returned empty blob, trying alternative method`);
                                        throw new Error('no-cors returned empty blob');
                                    }
                                    
                                    console.log(`[Download] ✅ 使用no-cors模式下载成功: ${item.name}`);
                                } catch (noCorsError) {
                                    console.error(`[Download] no-cors fetch also failed:`, noCorsError);
                                    
                                    // 方案4: 对于图片，尝试使用canvas转换；对于视频/音频，提示用户手动下载
                                    if (item.type === 'video' || item.type === 'audio') {
                                        console.log(`[Download] ${item.type === 'audio' ? 'Audio' : 'Video'} CORS blocked, opening in new tab for manual download`);
                                        window.open(actualUrl, '_blank');
                                        throw new Error(`${item.type === 'audio' ? '音频' : '视频'} "${item.name}" 因服务器限制无法自动下载，已在新标签页打开，请手动保存`);
                                    } else {
                                        console.log(`[Download] Trying image element method for: ${actualUrl}`);
                                        try {
                                            blob = await downloadViaImageElement(actualUrl);
                                        } catch (imgError) {
                                            console.error(`[Download] Image element method failed:`, imgError);
                                            // 最后的备用方案：在新标签页打开
                                            window.open(actualUrl, '_blank');
                                            throw new Error(`图片 "${item.name}" 因服务器限制无法自动下载，已在新标签页打开，请手动保存`);
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else if (!blob && actualUrl.startsWith('local-asset://')) {
                    // 直拷 / readAsset 均未命中时，再尝试 convertFileSrc 读盘（非视频优先）
                    const assetId = localAssetId || parseLocalAssetIdFromUrl(actualUrl);
                    if (!assetId) {
                        throw new Error('本地资源 ID 无效');
                    }
                    try {
                        const src = await localCacheManager.readAssetAsUrl(assetId);
                        if (src) {
                            const res = await fetch(src, { cache: 'no-store' });
                            if (!res.ok) throw new Error(`HTTP ${res.status}`);
                            blob = await res.blob();
                            imageMimeFromResponse = res.headers.get('content-type') || undefined;
                            console.log(`[Download] ✅ local-asset convertFileSrc 读取: ${item.name}`);
                        }
                    } catch (localErr) {
                        console.error(`[Download] ❌ local-asset 下载失败: ${assetId}`, localErr);
                        throw new Error(`本地缓存资源不可用: ${assetId}`);
                    }
                    if (!blob) {
                        throw new Error(`本地缓存资源不可用: ${assetId}`);
                    }
                } else if (!blob && isTauriAssetProtocolUrl(actualUrl)) {
                    // 前面若被误判成公网原链，磁盘直拷会被跳过；这里仍按本机路径再拷一次
                    const copied = await tryCopyLocalAssetToUserDownloadFolder({
                        url: actualUrl,
                        assetId: localAssetId,
                        filename: item.name,
                        type: item.type,
                    });
                    if (copied) {
                        if (isItemStale()) return '';
                        console.log(`[Download] ✅ 本地缓存磁盘直拷: ${copied.filename}`);
                        successCount++;
                        onDownloadProgress?.(index + 1, downloadItems.length, copied.filename);
                        return copied.folder;
                    }
                    throw new Error('本地原文件不可用，请重试或检查资源缓存目录');
                } else if (!blob) {
                    // 【修复】对于其他格式的 URL（可能是无效的），跳过并报错
                    console.error(`[Download] ❌ 无效的 URL 格式: ${actualUrl.substring(0, 50)}...`);
                    throw new Error(`无效的 URL 格式`);
                }

                if (!blob) {
                    throw new Error('无法获取文件数据');
                }

                if (
                    item.type === 'image' &&
                    isOssOriginalUrlWithPreviewWebpBlob(
                        actualUrl,
                        blob,
                        imageMimeFromCacheRead || imageMimeFromResponse
                    )
                ) {
                    console.warn(`[Download] OSS images/ 原图误命中 WebP 预览，改从网络重下: ${item.name}`);
                    const correctedName = fileNameWithImageUrlExtension(item.name, actualUrl);
                    const corrected = await trySaveHttpUrlToUserDownloadFolder(actualUrl, correctedName);
                    if (corrected) {
                        if (isItemStale()) return '';
                        successCount++;
                        onDownloadProgress?.(index + 1, downloadItems.length, correctedName);
                        return corrected.folder;
                    }
                    imageMimeFromCacheRead = undefined;
                    try {
                        blob = await downloadViaTauri(actualUrl);
                        imageMimeFromResponse = blob.type || undefined;
                    } catch {
                        const response = await fetch(actualUrl, { mode: 'cors', credentials: 'omit' });
                        if (!response.ok) {
                            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                        }
                        imageMimeFromResponse = response.headers.get('content-type') || undefined;
                        blob = await response.blob();
                    }
                }

                if (item.type === 'video' && !(await isPlausibleVideoDownloadBlob(blob, imageMimeFromCacheRead))) {
                    throw new Error(
                        `视频 "${item.name}" 数据无效（${(blob.size / 1024).toFixed(1)}KB），可能下载到了封面缩略图或错误页，请重试`
                    );
                }

                // 音频统一转为 MP3 再保存到指定目录
                if (item.type === 'audio') {
                    const mp3Blob = await convertAudioBlobToMp3(blob);
                    if (mp3Blob) {
                        blob = mp3Blob;
                        // 确保文件名以 .mp3 结尾
                        const name = item.name.replace(/\.[^.]+$/, '') + '.mp3';
                        const savedDir = await saveFile(blob, name);
                        if (isItemStale()) return '';
                        successCount++;
                        onDownloadProgress?.(index + 1, downloadItems.length, name);
                        if (index === downloadItems.length - 1 && savedDir) return savedDir;
                        return;
                    }
                    // 转换失败则用原 blob 和原文件名保存
                }

                // 图片：按资源缓存 manifest / MIME / 魔数修正扩展名，避免一律保存为 .png
                let saveFileName = item.name;
                if (item.type === 'image') {
                    const trueExt = await resolveDownloadImageFileExtension({
                        blob,
                        assetIdHint: item.assetIdHint,
                        cacheReadMime: imageMimeFromCacheRead,
                        responseMime: imageMimeFromResponse,
                        sourceUrl: actualUrl,
                    });
                    if (trueExt) {
                        saveFileName = `${item.name.replace(/\.[^.]+$/, '')}.${trueExt}`;
                    }
                }

                // 保存文件并获取保存目录
                const savedDir = await saveFile(blob, saveFileName);

                if (isItemStale()) return '';
                successCount++;
                onDownloadProgress?.(index + 1, downloadItems.length, saveFileName);
                
                // 如果是最后一个文件且成功保存到Tauri，返回保存目录
                if (index === downloadItems.length - 1 && savedDir) {
                    return savedDir;
                }
            } catch (error) {
                if (isItemStale()) return '';
                console.error(`下载失败: ${item.name}`, error);
                failCount++;
                
                // 提供更详细的错误信息
                const errorMessage = error instanceof Error ? error.message : String(error);
                if (errorMessage.includes('CORS') || errorMessage.includes('服务器限制')) {
                    console.log(`[Download] CORS error for ${item.name}, user notified`);
                } else {
                    console.error(`[Download] Unexpected error for ${item.name}:`, errorMessage);
                }
                
                onDownloadProgress?.(index + 1, downloadItems.length, item.name);
            }
            return '';
        };

        // 依次下载所有文件
        let lastSavedDir = '';
        let unexpectedError: string | null = null;
        try {
            for (let i = 0; i < downloadItems.length; i++) {
                if (isDownloadAborted(epoch)) {
                    console.log('[Download] 下载已取消');
                    break;
                }

                const item = downloadItems[i];
                try {
                    const savedDir = await withTimeoutOrAbort(
                        downloadFile(item, i),
                        DOWNLOAD_ITEM_TIMEOUT_MS[item.type],
                        item.name,
                        () => isDownloadAborted(epoch),
                    );
                    if (savedDir) {
                        lastSavedDir = savedDir;
                    }
                } catch (itemErr) {
                    itemGeneration += 1;
                    if (isDownloadAborted(epoch)) break;
                    console.error(`下载失败: ${item.name}`, itemErr);
                    failCount++;
                    onDownloadProgress?.(i + 1, downloadItems.length, item.name);
                }
                if (i < downloadItems.length - 1 && !isDownloadAborted(epoch)) {
                    await new Promise((resolve) => setTimeout(resolve, 0));
                }
            }
        } catch (error) {
            unexpectedError = error instanceof Error ? error.message : String(error);
            console.error('[Download] 批量下载异常:', error);
        } finally {
            finishDownloadUi();
            if (isDownloadAborted(epoch)) {
                onDownloadComplete?.(successCount, failCount);
            } else if (unexpectedError) {
                onDownloadError?.(unexpectedError);
            } else {
                if (lastSavedDir) {
                    console.log('[Download] All files saved to:', lastSavedDir);
                }
                onDownloadComplete?.(successCount, failCount);
            }
        }
    }, [nodes, connections, selectedNodeId, selectedNodeIds, setIsDownloading, setDownloadProgress, onDownloadStart, onDownloadProgress, onDownloadComplete, onDownloadError, getCancellationToken, startDownload, isDownloadAborted, finishDownloadUi]);

    /** 批量下载 URL 列表（与工具栏下载同一套：进度、Toast、保存到指定目录），供分镜表等使用 */
    const handleDownloadUrlList = useCallback(async (items: { url: string; name: string }[]) => {
        if (items.length === 0) {
            onDownloadError?.('没有可下载的文件');
            return;
        }
        const epoch = ++downloadEpochRef.current;
        startDownload?.(items.length);
        setIsDownloading(true);
        publishDownloadCanvasProgress(() => setDownloadProgress({ current: 0, total: items.length }));
        onDownloadStart?.(items.length);

        let successCount = 0;
        let failCount = 0;
        let itemGeneration = 0;

        const getBlobForUrl = async (url: string): Promise<Blob> => {
            if (url.startsWith('data:')) {
                const res = await fetch(url);
                return res.blob();
            }
            if (url.startsWith('blob:')) {
                const res = await fetch(url);
                return res.blob();
            }
            if (url.startsWith('local-asset://')) {
                const assetId = parseLocalAssetIdFromUrl(url);
                if (!assetId) throw new Error('本地资源 ID 无效');
                const result = await localCacheManager.readAsset(assetId, { allowVideoBlob: true });
                if (result?.blob) return result.blob;
                const src = await localCacheManager.readAssetAsUrl(assetId);
                if (!src) throw new Error(`本地缓存资源不可用: ${assetId}`);
                const res = await fetch(src, { cache: 'no-store' });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                return res.blob();
            }
            if (url.startsWith('http://') || url.startsWith('https://')) {
                const { assetStore } = await import('../utils/assetStore');
                let cached = await assetStore.getAssetBlob(url);
                if (!cached) {
                    const possibleIds = [url, url.split('?')[0], url.replace(/^https?:\/\//, '')];
                    for (const id of possibleIds) {
                        cached = await assetStore.getAssetBlob(id);
                        if (cached) break;
                    }
                }
                if (cached) return cached;
                try {
                    return await downloadViaTauri(url);
                } catch {
                    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
                    if (!res.ok) throw new Error(`HTTP ${res.status}`);
                    return res.blob();
                }
            }
            throw new Error('无效的 URL 格式');
        };

        let unexpectedError: string | null = null;
        try {
            for (let i = 0; i < items.length; i++) {
                if (isDownloadAborted(epoch)) break;
                const item = items[i];
                const itemGen = ++itemGeneration;
                const mediaType: 'image' | 'video' | 'audio' =
                    /\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/i.test(item.name)
                        ? 'audio'
                        : /\.(mp4|webm|mov|m4v)(\?|$)/i.test(item.name)
                          ? 'video'
                          : 'image';
                try {
                    await withTimeoutOrAbort(
                        (async () => {
                            const copied = await tryCopyLocalAssetToUserDownloadFolder({
                                url: item.url,
                                filename: item.name,
                                type: mediaType,
                            });
                            if (itemGen !== itemGeneration || isDownloadAborted(epoch)) return;
                            if (copied) {
                                successCount++;
                                return;
                            }
                            if (canSaveUserDownloadOffThread(item.url, mediaType)) {
                                const saved = await trySaveHttpUrlToUserDownloadFolder(item.url, item.name);
                                if (itemGen !== itemGeneration || isDownloadAborted(epoch)) return;
                                if (saved) {
                                    if (mediaType === 'video' && !isPlausibleVideoDownloadSize(saved.bytes)) {
                                        throw new Error(
                                            `视频 "${item.name}" 数据无效（${(saved.bytes / 1024).toFixed(1)}KB）`,
                                        );
                                    }
                                    successCount++;
                                    return;
                                }
                            }
                            const blob = await getBlobForUrl(item.url);
                            if (itemGen !== itemGeneration || isDownloadAborted(epoch)) return;
                            const finalBlob =
                                !blob.type && /\.(mp4|webm)$/i.test(item.name)
                                    ? new Blob([await blob.arrayBuffer()], { type: 'video/mp4' })
                                    : blob;
                            await saveFile(finalBlob, item.name);
                            if (itemGen !== itemGeneration || isDownloadAborted(epoch)) return;
                            successCount++;
                        })(),
                        DOWNLOAD_ITEM_TIMEOUT_MS[mediaType],
                        item.name,
                        () => itemGen !== itemGeneration || isDownloadAborted(epoch),
                    );
                } catch (err) {
                    itemGeneration += 1;
                    if (isDownloadAborted(epoch)) break;
                    console.error('[Download] 分镜视频下载失败:', item.name, err);
                    failCount++;
                }
                if (!isDownloadAborted(epoch)) {
                    onDownloadProgress?.(i + 1, items.length, item.name);
                }
                if (i < items.length - 1 && !isDownloadAborted(epoch)) {
                    await new Promise((r) => setTimeout(r, 0));
                }
            }
        } catch (error) {
            unexpectedError = error instanceof Error ? error.message : String(error);
            console.error('[Download] 批量 URL 下载异常:', error);
        } finally {
            finishDownloadUi();
            if (isDownloadAborted(epoch)) {
                onDownloadComplete?.(successCount, failCount);
            } else if (unexpectedError) {
                onDownloadError?.(unexpectedError);
            } else {
                onDownloadComplete?.(successCount, failCount);
            }
        }
    }, [setIsDownloading, setDownloadProgress, onDownloadStart, onDownloadProgress, onDownloadComplete, onDownloadError, getCancellationToken, startDownload, isDownloadAborted, finishDownloadUi]);

    // 处理节点双击（灯箱显示原图：若当前是缩略 blob URL 则先解析为原图再打开）
    const handleNodeDoubleClick = useCallback(async (nodePosition: { id: string; type: string; content?: string; settings?: Record<string, unknown> }) => {
        if (nodePosition.type === 'gen-music' || nodePosition.type === 'gen-speech') {
            return;
        }

        const fullNodeEarly = nodes.find((n) => n.id === nodePosition.id);
        if (fullNodeEarly && isCompactGenerationWidgetNode(fullNodeEarly)) {
            if (wasCompactLightboxJustHandled()) {
                return;
            }
            const fullNode: CanvasNode = {
                ...fullNodeEarly,
                ...(nodePosition.content != null ? { content: nodePosition.content } : {}),
                settings: {
                    ...(fullNodeEarly.settings || {}),
                    ...(nodePosition.settings || {}),
                },
            };
            const nodeContentNow = String(fullNode.content || '').trim();
            const ossOriginalForDisplay = getGenNodeOssOriginalUrl(fullNode);
            const hasDisplay =
                !!nodeContentNow ||
                !!ossOriginalForDisplay ||
                !!(fullNode.settings as Record<string, unknown> | undefined)?._ossRemoteUrl;
            if (hasDisplay) {
                setLightboxOpen(false);
                setLightboxItem(null);
                const liveDisplay =
                    getCanvasGenNodeThumbSyncUrl(fullNode) ||
                    (nodeContentNow &&
                    !nodeContentNow.startsWith('local-asset://') &&
                    !nodeContentNow.startsWith('content_ref:')
                        ? nodeContentNow
                        : '') ||
                    ossOriginalForDisplay ||
                    '';
                const resolved = resolveCompactGenMainDisplayOriginalUrl(fullNode, liveDisplay);
                const paired =
                    (resolved.originalUrl && !/\/thumbnails\//i.test(resolved.originalUrl)
                        ? resolved.originalUrl
                        : '') ||
                    pickCompactOssOriginalUrl(
                        resolved.entry?.ossRemoteUrl,
                        resolved.entry?.originalUrl,
                        liveDisplay,
                    );
                const isVideoCompact =
                    fullNode.type === 'gen-video' ||
                    String(
                        (fullNode.settings as Record<string, unknown> | undefined)?.mediaType || '',
                    ) === 'video';
                if (!isVideoCompact && paired && !/\/thumbnails\//i.test(paired)) {
                    setLightboxItem({
                        id: `${fullNode.id}_lightbox`,
                        url: paired,
                        type: 'image',
                        originalUrl: paired,
                        prompt: (fullNode.prompt || '').trim(),
                        modelName: String(
                            (fullNode.settings as Record<string, unknown> | undefined)?.modelName ||
                                (fullNode.settings as Record<string, unknown> | undefined)?.modelId ||
                                '',
                        ),
                        time: '',
                        status: 'completed',
                        progress: 100,
                        _ossRemoteUrl: paired,
                        _globalOssUrlOnly: true,
                        ossUploaded: true,
                        preferDisplayUrls: true,
                    } as HistoryItem);
                    setLightboxOpen(true);
                    return;
                }
                const payload = await buildCompactGenNodeLightboxPayload(fullNode, {
                    displayFallbackUrl: liveDisplay || undefined,
                    isVideoNode: isVideoCompact,
                });
                if (!String(payload.url || '').trim() && !String(payload.originalUrl || '').trim()) {
                    return;
                }
                setLightboxItem(payload);
                setLightboxOpen(true);
                return;
            }
        }

        const fullNodeInputImage = nodes.find((n) => n.id === nodePosition.id);
        if (fullNodeInputImage?.type === 'input-image') {
            if (wasCompactLightboxJustHandled()) {
                return;
            }
            const inputMediaType = (fullNodeInputImage.settings as Record<string, unknown> | undefined)
                ?.mediaType;
            const isInputImageMedia =
                inputMediaType !== 'video' && inputMediaType !== 'audio';
            if (isInputImageMedia) {
                const mergedInputImageNode: CanvasNode = {
                    ...fullNodeInputImage,
                    ...(nodePosition.content != null ? { content: nodePosition.content } : {}),
                    settings: {
                        ...(fullNodeInputImage.settings || {}),
                        ...(nodePosition.settings || {}),
                    },
                };
                const displayHintUrl =
                    typeof nodePosition.content === 'string' && nodePosition.content.trim()
                        ? nodePosition.content.trim()
                        : undefined;
                const payload = await buildInputImageLightboxPayload(mergedInputImageNode, {
                    displayHintUrl,
                });
                if (payload) {
                    setLightboxItem(payload);
                    setLightboxOpen(true);
                    return;
                }
            }
        }

        const resolveUrlForLightbox = async (
            url: string,
            mediaType: 'image' | 'video' | 'audio',
            assetIdHint?: string | null,
            localRelPathHint?: string | null,
            fullNode?: CanvasNode | null,
        ): Promise<string> => {
            let trimmed = String(url || '').trim();
            if (!trimmed) return trimmed;

            if (contentStore.isContentRef(trimmed)) {
                try {
                    await contentStore.init();
                    const fromRef = await contentStore.get(contentStore.extractId(trimmed));
                    if (fromRef) trimmed = fromRef;
                } catch {
                    /* 继续 assetStore / OSS 回退 */
                }
            }

            if (mediaType === 'image' && fullNode?.type === 'preview') {
                const ossFromPreview = pickPreviewOssRemoteUrl(fullNode, 0, trimmed);
                if (ossFromPreview && isOssPublicHttpUrl(ossFromPreview)) {
                    return ossFromPreview;
                }
            }

            if (mediaType === 'image') {
                const { readPreviewWindowAssetOriginalUrl } = await import('../utils/historyLocalAssetResolve');
                const fromOriginal = await readPreviewWindowAssetOriginalUrl(
                    assetIdHint ?? undefined,
                    trimmed,
                );
                if (fromOriginal) return fromOriginal;
            }

            if (mediaType === 'image' && trimmed.startsWith('blob:')) {
                const { getFullBlobUrlForDisplayUrl } = await import('../utils/helpers');
                const fullUrl = await getFullBlobUrlForDisplayUrl(url, assetIdHint, localRelPathHint);
                if (fullUrl) return fullUrl;
            }
            return trimmed;
        };

        const openLightbox = (url: string, mediaType: 'image' | 'video' | 'audio', assetIdHint?: string | null) => {
            const trimmed = String(url || '').trim();
            const resolved =
                resolveGlobalOssThumbnailToOriginalUrl(trimmed) ||
                (isOssPublicHttpUrl(trimmed) ? normalizeOssPublicHttpUrl(trimmed) || trimmed : trimmed);
            const lightboxData: LightboxItem =
                isOssPublicHttpUrl(resolved)
                    ? {
                          id: `node_canvas_${nodePosition.id}_${Date.now()}`,
                          type: mediaType,
                          url: resolved,
                          originalUrl: resolved,
                          _ossRemoteUrl: resolved,
                          _globalOssUrlOnly: isGlobalOssUploadEnabled() || true,
                          ossUploaded: true,
                          status: 'completed',
                          progress: 100,
                          prompt: '',
                          modelName: '',
                          time: '',
                      }
                    : {
                          url: trimmed,
                          type: mediaType,
                          preferDisplayUrls:
                              /^https?:\/\//i.test(trimmed) ||
                              trimmed.startsWith('blob:') ||
                              trimmed.startsWith('data:'),
                          ...(assetIdHint && !trimmed.startsWith('http') ? { _assetId: assetIdHint } : {}),
                      };
            try {
                setLightboxItem(lightboxData as HistoryItem);
                setLightboxOpen(true);
            } catch (error) {
                console.error('[handleNodeDoubleClick] Error:', error);
            }
        };

        if (nodePosition.content) {
            const isVideoUrl = (url: string, node?: CanvasNode) => {
                if (node?.settings?.mediaType === 'video') return true;
                if (!url) return false;
                if (url.startsWith('data:video')) return true;
                if (url.includes('force_video_display=true')) return true;
                const ext = url.split('.').pop()?.split('?')[0].toLowerCase();
                return ['mp4', 'webm', 'ogg', 'mov'].includes(ext || '');
            };
            const isAudioUrl = (url: string, node?: CanvasNode) => {
                if (node?.settings?.mediaType === 'audio') return true;
                if (!url) return false;
                if (url.startsWith('data:audio')) return true;
                const ext = url.split('.').pop()?.split('?')[0].toLowerCase();
                return ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext || '');
            };
            const fullNode = nodes.find(n => n.id === nodePosition.id);
            const mediaType = (isVideoUrl(nodePosition.content, fullNode) ? 'video' : isAudioUrl(nodePosition.content, fullNode) ? 'audio' : 'image') as 'image' | 'video' | 'audio';
            const fs = fullNode?.settings as Record<string, unknown> | undefined;
            const historyOss = fullNode ? pickHistoryOssUrlForGenNode(fullNode) : null;
            const ossRemoteRaw =
                historyOss ||
                (fullNode?.type === 'gen-image' || fullNode?.type === 'gen-video'
                    ? getGenNodeOssOriginalUrl(fullNode)
                    : null) ||
                (fullNode?.type === 'preview'
                    ? pickPreviewOssRemoteUrl(fullNode, 0, nodePosition.content)
                    : null) ||
                (typeof fs?.previewOssRemoteUrl === 'string' &&
                /^https?:\/\//i.test(String(fs.previewOssRemoteUrl).trim())
                    ? String(fs.previewOssRemoteUrl).trim()
                    : null) ||
                (typeof fs?._ossRemoteUrl === 'string' && /^https?:\/\//i.test(fs._ossRemoteUrl.trim())
                    ? fs._ossRemoteUrl.trim()
                    : null);
            // 关键修复：发送到画布后节点 settings 里残留的 _ossRemoteUrl 可能指向 thumbnails/，
            // 灯箱直接打开会显示缩略图。先做 thumbnails/ → images/ 解析。
            const ossRemote = ossRemoteRaw
                ? (resolveGlobalOssThumbnailToOriginalUrl(ossRemoteRaw) || ossRemoteRaw)
                : null;
            if (ossRemote) {
                openLightbox(ossRemote, mediaType);
                return;
            }
            const assetIdHint =
                fs && Object.prototype.hasOwnProperty.call(fs, '_contentAssetId')
                    ? (typeof fs._contentAssetId === 'string' && fs._contentAssetId ? fs._contentAssetId : null)
                    : fullNode?._contentAssetId ?? null;
            const localRelPathHint = fs?.['_compactOriginalRelPath'] as string | undefined;
            const urlForLightbox = await resolveUrlForLightbox(
                nodePosition.content,
                mediaType,
                assetIdHint,
                localRelPathHint ?? null,
                fullNode ?? null,
            );
            openLightbox(urlForLightbox, mediaType, assetIdHint);
            return;
        }

        const node = nodes.find(n => n.id === nodePosition.id);
        if (node && node.content) {
            const isVideoUrl = (url: string, n?: CanvasNode) => {
                if (n?.settings?.mediaType === 'video') return true;
                if (!url) return false;
                if (url.startsWith('data:video')) return true;
                if (url.includes('force_video_display=true')) return true;
                const ext = url.split('.').pop()?.split('?')[0].toLowerCase();
                return ['mp4', 'webm', 'ogg', 'mov'].includes(ext || '');
            };
            const isAudioUrl = (url: string, n?: CanvasNode) => {
                if (n?.settings?.mediaType === 'audio') return true;
                if (!url) return false;
                if (url.startsWith('data:audio')) return true;
                const ext = url.split('.').pop()?.split('?')[0].toLowerCase();
                return ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext || '');
            };
            const mediaType = (isVideoUrl(node.content, node) ? 'video' : isAudioUrl(node.content, node) ? 'audio' : 'image') as 'image' | 'video' | 'audio';
            const ns = node.settings as Record<string, unknown> | undefined;
            const historyOss = pickHistoryOssUrlForGenNode(node);
            const ossRemoteRaw =
                historyOss ||
                (node.type === 'gen-image' || node.type === 'gen-video'
                    ? getGenNodeOssOriginalUrl(node)
                    : null) ||
                (node.type === 'preview' ? pickPreviewOssRemoteUrl(node, 0, node.content) : null) ||
                (typeof ns?.previewOssRemoteUrl === 'string' &&
                /^https?:\/\//i.test(String(ns.previewOssRemoteUrl).trim())
                    ? String(ns.previewOssRemoteUrl).trim()
                    : null) ||
                (typeof ns?._ossRemoteUrl === 'string' && /^https?:\/\//i.test(ns._ossRemoteUrl.trim())
                    ? ns._ossRemoteUrl.trim()
                    : null);
            const ossRemote = ossRemoteRaw
                ? (resolveGlobalOssThumbnailToOriginalUrl(ossRemoteRaw) || ossRemoteRaw)
                : null;
            if (ossRemote) {
                openLightbox(ossRemote, mediaType);
                return;
            }
            const assetIdHint =
                ns && Object.prototype.hasOwnProperty.call(ns, '_contentAssetId')
                    ? (typeof ns._contentAssetId === 'string' && ns._contentAssetId ? ns._contentAssetId : null)
                    : node._contentAssetId ?? null;
            const localRelPathHint = ns?.['_compactOriginalRelPath'] as string | undefined;
            const urlForLightbox = await resolveUrlForLightbox(
                node.content,
                mediaType,
                assetIdHint,
                localRelPathHint ?? null,
                node,
            );
            openLightbox(urlForLightbox, mediaType, assetIdHint);
        } else {
            console.warn('[handleNodeDoubleClick] Node not found or has no content:', nodePosition.id);
        }
    }, [nodes, setLightboxItem, setLightboxOpen]);

    return {
        handleDownloadSelected,
        handleDownloadUrlList,
        handleNodeDoubleClick,
        abortDownload,
    };
}
