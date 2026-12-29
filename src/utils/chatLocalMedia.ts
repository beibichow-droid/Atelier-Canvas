/**
 * Chat 本地媒体：路径优先（assetId + convertFileSrc），发送时再物化。
 * 对齐生产历史 / 画布：会话只存引用、列表挂稳态小预览、面板闸门限并发、请求时再 hydrate。
 */

import type { ChatFile, ChatMessage } from '../types';
import { assetStore } from './assetStore';
import { isOssBareOriginalImageUrl, isOssListCoverObjectUrl, isOssPublicHttpUrl } from './globalOssMaterial';
import { isSafeMediaElementSrc, makeLocalAssetLightboxUrl } from './compactGenVersions';
import { resolveCompactUiThumbnailUrl } from './ossThumbLodUrl';
import type { ChatAgentImageAssetHint } from './codexImageBridge';
import {
    acceptHistoryListDisplayUrl,
    isEphemeralHistoryListDisplayUrl,
} from './historyListLoadPolicy';
/** 回读窗口内最多再向 API 注入的历史图片数（不含本轮新附件） */
export const CHAT_HISTORY_MEDIA_LIMIT = 2;
/** Chat 输入区、消息附件和悬浮小预览统一使用的最长边 */
export const CHAT_MEDIA_THUMB_MAX_DIM = 256;

/** 与生产历史列表一致：同时最多 2 路缩略图 / preview 补建 */
const CHAT_MEDIA_IO_MAX_CONCURRENT = 2;

const MIN_CHAT_IMAGE_SIZE = 100 * 1024;
const MAX_CHAT_IMAGE_SIZE = 300 * 1024;

/** Chat 面板媒体 I/O 持有：关闭侧栏后停止缩略图 resolve */
let chatMediaIoHolders = 0;
let chatMediaIoEpoch = 0;
let chatMediaIoActive = 0;
const chatMediaIoWaitQueue: Array<() => void> = [];

export function isChatMediaIoActive(): boolean {
    return chatMediaIoHolders > 0;
}

export function getChatMediaIoEpoch(): number {
    return chatMediaIoEpoch;
}

function releaseChatMediaIoSlot(): void {
    chatMediaIoActive = Math.max(0, chatMediaIoActive - 1);
    const next = chatMediaIoWaitQueue.shift();
    if (next) next();
}

function acquireChatMediaIoSlot(): Promise<void> {
    if (chatMediaIoActive < CHAT_MEDIA_IO_MAX_CONCURRENT) {
        chatMediaIoActive += 1;
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        chatMediaIoWaitQueue.push(() => {
            chatMediaIoActive += 1;
            resolve();
        });
    });
}

export function acquireChatMediaIo(): () => void {
    chatMediaIoHolders += 1;
    let released = false;
    return () => {
        if (released) return;
        released = true;
        chatMediaIoHolders = Math.max(0, chatMediaIoHolders - 1);
        if (chatMediaIoHolders === 0) {
            chatMediaIoEpoch += 1;
            const pending = chatMediaIoWaitQueue.splice(0);
            for (const resume of pending) resume();
        }
    };
}

export class ChatMediaIoCancelledError extends Error {
    constructor() {
        super('chat-media-io-cancelled');
        this.name = 'ChatMediaIoCancelledError';
    }
}

export function isChatMediaIoCancelledError(e: unknown): boolean {
    return (
        e instanceof ChatMediaIoCancelledError ||
        (e instanceof Error && e.name === 'ChatMediaIoCancelledError')
    );
}

/** 面板打开时限并发执行媒体 I/O；关面板后排队任务放弃 */
export async function withChatMediaIoGate<T>(work: () => Promise<T>): Promise<T> {
    if (!isChatMediaIoActive()) {
        throw new ChatMediaIoCancelledError();
    }
    const epochAtStart = chatMediaIoEpoch;
    await acquireChatMediaIoSlot();
    try {
        if (!isChatMediaIoActive() || epochAtStart !== chatMediaIoEpoch) {
            throw new ChatMediaIoCancelledError();
        }
        return await work();
    } finally {
        releaseChatMediaIoSlot();
    }
}

/**
 * Chat 列表/输入区缩略图：对齐画布 ensureLocalPreviewDisplayUrl。
 * 只返回稳态路径（thumbnails/preview_ / asset.localhost），拒绝 blob:/大 data:。
 */
export async function resolveChatMediaListDisplayUrl(
    assetId: string,
    options?: { allowVideoPlayableFallback?: boolean },
): Promise<string | undefined> {
    const id = String(assetId || '').trim();
    if (!id) return undefined;
    if (!isChatMediaIoActive()) return undefined;

    try {
        return await withChatMediaIoGate(async () => {
            const { ensureLocalPreviewDisplayUrl, readLocalPreviewThumbnailAsUrl } = await import(
                './historyLocalAssetResolve'
            );
            const preview =
                (await ensureLocalPreviewDisplayUrl(id, {
                    maxDim: CHAT_MEDIA_THUMB_MAX_DIM,
                    allowVideoOriginal: Boolean(options?.allowVideoPlayableFallback),
                })) ||
                (await readLocalPreviewThumbnailAsUrl(id)) ||
                '';
            const acceptedPreview = acceptHistoryListDisplayUrl(preview);
            if (acceptedPreview) return acceptedPreview;

            // 聊天附件本身已压到约 100–300KB：无 preview 时允许 convertFileSrc 原件（仍拒绝 blob）
            try {
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                await localCacheManager.ensureRestored();
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                    const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
                    const accepted = acceptHistoryListDisplayUrl(convertSrc || undefined);
                    if (accepted) return accepted;
                }
            } catch {
                /* ignore */
            }
            return undefined;
        });
    } catch (e) {
        if (isChatMediaIoCancelledError(e)) return undefined;
        console.warn('[Chat] 列表预览 resolve 失败:', id, e);
        return undefined;
    }
}

/**
 * Chat 附件落盘后的预览：优先生成 256px 稳态小图，避免 44/48px 槽位解码 ≤1920 原件。
 * 小图补建失败时才回退 convertFileSrc，保持原有可显示兜底。
 */
export async function resolveChatAttachmentPreviewAfterSave(
    assetId: string,
    options?: { allowVideoPlayableFallback?: boolean },
): Promise<string> {
    const id = String(assetId || '').trim();
    if (!id) return '';

    const held = isChatMediaIoActive();
    const release = held ? undefined : acquireChatMediaIo();
    try {
        const compactPreview = await resolveChatMediaListDisplayUrl(id, {
                allowVideoPlayableFallback: Boolean(options?.allowVideoPlayableFallback),
            });
        if (compactPreview) return compactPreview;

        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();
            if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
                const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
                const accepted = acceptChatListDisplayUrl(convertSrc || undefined);
                if (accepted) return accepted;
            }
        } catch {
            /* ignore */
        }
        return '';
    } finally {
        release?.();
    }
}

/**
 * 本地缓存缩略图偶发 500：清掉失效的 convertFileSrc 缓存并重解析。
 * 同一路径被 WebView 记成失败时，返回带 local_preview_retry 的新地址。
 */
export async function recoverChatLocalThumbAfterError(
    assetId: string | undefined,
    failedUrl: string | undefined,
    options?: { allowVideoOriginal?: boolean },
): Promise<string | undefined> {
    const id = String(assetId || '').trim();
    const failed = String(failedUrl || '').trim();
    if (!id || !failed || failed.includes('local_preview_retry=')) return undefined;
    const { recoverLocalPreviewDisplayUrlAfterError } = await import('./historyLocalAssetResolve');
    const next = await recoverLocalPreviewDisplayUrlAfterError(id, failed, {
        maxDim: CHAT_MEDIA_THUMB_MAX_DIM,
        allowVideoOriginal: Boolean(options?.allowVideoOriginal),
    });
    return next || undefined;
}

/** 已有 preview 字符串是否可挂到 Chat 列表（拒 ephemeral） */
export function acceptChatListDisplayUrl(url: string | undefined | null): string | undefined {
    const value = String(url || '').trim();
    if (!value || isEphemeralHistoryListDisplayUrl(value)) return undefined;
    return acceptHistoryListDisplayUrl(value) || (/^https?:\/\//i.test(value) && isOssPublicHttpUrl(value) ? value : undefined);
}

export const isInlineChatDataUrl = (url?: string): boolean => String(url || '').startsWith('data:');

export const dataUrlToBlob = async (dataUrl: string): Promise<Blob> => {
    const resp = await fetch(dataUrl);
    return resp.blob();
};

export const makeChatMediaAssetId = (file: Pick<ChatFile, 'name'>, index: number): string => {
    // 去掉扩展名，避免落盘时变成 1150_png.jpg（点被替换成下划线后再加 .jpg）
    const rawBase = String(file.name || 'media').replace(/\.[a-z0-9]{1,8}$/i, '');
    const safeName = rawBase.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 48) || 'media';
    return `local_chat_${Date.now()}_${index}_${safeName}`;
};

/** 画布压缩为 JPEG Blob（不经 dataURL 热路径；优先 createImageBitmap 解码时缩放） */
export async function compressImageFileForChat(file: File | Blob): Promise<Blob> {
    const maxDimension = 1920;
    let bitmap: ImageBitmap | null = null;
    let objectUrl: string | null = null;

    try {
        let canvas: HTMLCanvasElement | null = null;

        if (typeof createImageBitmap === 'function') {
            try {
                // 解码时直接限宽，避免 4K 完整位图进堆（与 resizeBlobForDisplay 同策略）
                bitmap = await createImageBitmap(file, {
                    resizeWidth: maxDimension,
                    resizeQuality: 'high',
                });
                if (bitmap.width > 0 && bitmap.height > 0) {
                    canvas = document.createElement('canvas');
                    canvas.width = bitmap.width;
                    canvas.height = bitmap.height;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) throw new Error('Canvas context 获取失败');
                    ctx.drawImage(bitmap, 0, 0);
                }
            } catch {
                try {
                    bitmap?.close();
                } catch {
                    /* ignore */
                }
                bitmap = null;
                canvas = null;
            }
        }

        if (!canvas) {
            objectUrl = URL.createObjectURL(file);
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('图片加载失败'));
                el.src = objectUrl!;
            });
            let width = img.naturalWidth || img.width;
            let height = img.naturalHeight || img.height;
            if (width > maxDimension || height > maxDimension) {
                const ratio = Math.min(maxDimension / width, maxDimension / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }
            canvas = document.createElement('canvas');
            canvas.width = Math.max(1, width);
            canvas.height = Math.max(1, height);
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas context 获取失败');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }

        const encode = (quality: number) =>
            new Promise<Blob>((resolve, reject) => {
                canvas!.toBlob(
                    (blob) => {
                        if (blob) resolve(blob);
                        else reject(new Error('图片压缩失败'));
                    },
                    'image/jpeg',
                    quality,
                );
            });

        let quality = 0.9;
        let blob = await encode(quality);
        let size = blob.size;
        if (size <= MAX_CHAT_IMAGE_SIZE && size >= MIN_CHAT_IMAGE_SIZE) return blob;

        const target = (MIN_CHAT_IMAGE_SIZE + MAX_CHAT_IMAGE_SIZE) / 2;
        for (let i = 0; i < 6; i += 1) {
            if (size > MAX_CHAT_IMAGE_SIZE && quality > 0.5) quality -= 0.1;
            else if (size < MIN_CHAT_IMAGE_SIZE && quality < 0.95) quality += 0.05;
            else break;
            blob = await encode(quality);
            size = blob.size;
            if (Math.abs(size - target) < 40 * 1024) break;
        }
        return blob;
    } finally {
        try {
            bitmap?.close();
        } catch {
            /* ignore */
        }
        if (objectUrl) {
            try {
                URL.revokeObjectURL(objectUrl);
            } catch {
                /* ignore */
            }
        }
    }
}

export async function saveChatMediaBlobLocally(
    blob: Blob,
    file: Pick<ChatFile, 'name' | 'type' | 'isVideo'>,
    index: number,
): Promise<string | undefined> {
    if (!blob.size) return undefined;
    try {
        const assetId = makeChatMediaAssetId(file, index);
        const isVideo = Boolean(file.isVideo || file.type?.startsWith('video/'));
        const mime = isVideo
            ? (blob.type?.startsWith('video/') ? blob.type : file.type?.startsWith('video/') ? file.type : 'video/mp4')
            : (file.type?.startsWith('image/') ? file.type : blob.type || 'image/jpeg');
        // MIME 一致时直接落盘，避免 arrayBuffer 再拷一份进堆
        const normalized =
            !blob.type || blob.type === mime
                ? blob.type
                    ? blob
                    : new Blob([blob], { type: mime })
                : new Blob([blob], { type: mime });
        const saved = await assetStore.saveBlobAsset(
            assetId,
            normalized,
            `chat-local://${assetId}`,
            'local',
            { silent: true },
        );
        return saved ? assetId : undefined;
    } catch (err) {
        console.warn('[Chat] 本地缓存附件失败:', err);
        return undefined;
    }
}

/** 旧右键菜单用 mp4 保存了部分图片。重发时检查原件，不用封面判断视频类型。 */
export async function restoreCanvasChatImageForRetry(file: ChatFile, index: number): Promise<ChatFile> {
    if (!file.isVideo || !/^InputImage-\d+\.mp4$/i.test(file.name)) return file;
    const assetId = file._assetId || '';
    const original = (file._ossRemoteUrl || file.url || '').split(/[?#]/, 1)[0];
    const localDepth = /^video_frame_.+_depth_\d+$/.test(assetId);
    const remoteDepth = /[/-]video_frame_depth_\d+\.png$/i.test(original);
    let mime = 'image/png';
    let ext = 'png';
    let blob: Blob | null = null;
    if (!localDepth && !remoteDepth) {
        // 旧 Chat 缓存副本有时连 Blob.type 都是 video/mp4，只有原始字节能确认。
        if (original || !assetId.startsWith('local_chat_')) return file;
        blob = await assetStore.getAssetBlob(assetId);
        if (!blob) return file;
        const { sniffImageMimeFromUint8, mimeToImageFileExtension } = await import('./helpers');
        const detected = sniffImageMimeFromUint8(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
        if (!detected) return file;
        mime = detected;
        ext = mimeToImageFileExtension(mime);
    }
    const repaired = {
        ...file, type: mime, fileExt: ext, name: file.name.replace(/\.mp4$/i, `.${ext}`), isImage: true, isVideo: false,
    };
    if (!blob) return repaired;
    const saved = await saveChatMediaBlobLocally(blob.slice(0, blob.size, mime), repaired, index);
    return saved ? { ...repaired, _assetId: saved } : file;
}

/** Composer 临时 blob: 预览释放（发送清空 / 关面板 / 一键清理；含无标记残留） */
export function revokeChatComposerEphemeralPreview(file: {
    preview?: string;
    _ephemeralPreview?: boolean;
} | null | undefined): void {
    if (!file) return;
    const url = String(file.preview || '').trim();
    if (!url.startsWith('blob:')) return;
    try {
        URL.revokeObjectURL(url);
    } catch {
        /* ignore */
    }
}

export function revokeChatComposerEphemeralPreviews(
    files: Array<{ preview?: string; _ephemeralPreview?: boolean } | null | undefined> | null | undefined,
): void {
    if (!files?.length) return;
    for (const f of files) revokeChatComposerEphemeralPreview(f);
}

type ChatApiInlineImagePart = {
    type?: string;
    image_url?: { url?: string; detail?: string };
};

/**
 * 发送用副本。scrub 会把原消息里的 data: 图清空以释放堆，
 * 浅拷贝 message 仍共享 content / image_url，B64 图会在 JSON.stringify 之前被抹掉。
 */
export function snapshotChatApiMessagesForSend<T extends { content?: unknown }>(messages: T[]): T[] {
    return messages.map((message) => {
        if (!Array.isArray(message.content)) return { ...message };
        return {
            ...message,
            content: message.content.map((part) => {
                if (!part || typeof part !== 'object') return part;
                const row = part as ChatApiInlineImagePart;
                if (!row.image_url || typeof row.image_url !== 'object') return { ...row };
                return { ...row, image_url: { ...row.image_url } };
            }),
        };
    });
}

/** 请求发出后丢掉 apiMessages 内 data: 图，避免整段 SSE 期间双倍占堆 */
export function scrubChatApiMessageInlineImages(
    messages: Array<{ content?: string | Array<ChatApiInlineImagePart> | null }>,
): void {
    for (const m of messages) {
        if (!Array.isArray(m.content)) continue;
        for (const part of m.content) {
            const u = String(part?.image_url?.url || '');
            if (u.startsWith('data:') && part.image_url) {
                part.image_url.url = '';
            }
        }
    }
}

/** 旧会话：dataURL → 落盘；已有 _assetId 则直接返回 */
export const cacheChatMediaFileLocally = async (
    file: ChatFile,
    index: number,
): Promise<string | undefined> => {
    if (file._assetId) return file._assetId;
    const source = file.content || file.url || '';
    if (!source || !isInlineChatDataUrl(source)) return undefined;
    try {
        const blob = await dataUrlToBlob(source);
        return await saveChatMediaBlobLocally(blob, file, index);
    } catch (err) {
        console.warn('[Chat] 本地缓存附件失败:', err);
        return undefined;
    }
};

/**
 * 无 _assetId 的 blob: preview 附件：发送时补落盘。
 * composer 预览的 blob URL 在发送后会被 revoke，若不落盘，
 * 消息里的附件既没有稳态 URL 也没有 assetId，聊天消息区永远显示不出缩略图。
 */
export const cacheChatMediaBlobPreviewLocally = async (
    file: ChatFile,
    index: number,
): Promise<string | undefined> => {
    if (file._assetId) return file._assetId;
    const preview = String(file.preview || '').trim();
    if (!preview.startsWith('blob:')) return undefined;
    try {
        const resp = await fetch(preview);
        if (!resp.ok) return undefined;
        const blob = await resp.blob();
        if (!blob.size) return undefined;
        return await saveChatMediaBlobLocally(blob, file, index);
    } catch (err) {
        console.warn('[Chat] blob 附件落盘失败:', err);
        return undefined;
    }
};

const CHAT_COMPOSER_VIDEO_MAX_SIZE = 50 * 1024 * 1024;

/** 画布右键「发送到当前对话」等：写入 Composer 的媒体附件形态（对齐「+」上传） */
export type ChatComposerMediaAttachment = {
    name: string;
    displayName: string;
    type: string;
    _assetId: string;
    preview: string;
    isImage: boolean;
    isVideo: boolean;
    isAudio: boolean;
    fileExt: string;
    _ossRemoteUrl?: string;
};

function isLocalAssetHandleUrl(url: string): boolean {
    return String(url || '').trim().startsWith('local-asset://');
}

function extractLocalAssetIdFromHandle(url: string): string {
    return String(url || '')
        .trim()
        .replace(/^local-asset:\/\//i, '')
        .trim();
}

/**
 * 从本地缓存读 Blob。
 * - preferPreview（默认）：先 preview_*，避免 images/ 原图进堆（Composer 展示 / 轻量路径）
 * - preferOriginal：生产历史「发送到对话」等需可压缩原图时走原件
 */
async function readLocalAssetBlobPreferringPreview(
    assetId: string,
    options?: { preferOriginal?: boolean },
): Promise<Blob | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    const preferOriginal = Boolean(options?.preferOriginal);

    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable()) {
            if (preferOriginal) {
                const original = await localCacheManager.readAsset(id);
                if (original?.blob?.size) return original.blob;
            }
            if (localCacheManager.hasThumbnail(id, 'preview')) {
                const preview = await localCacheManager.readAsset(`preview_${id}`);
                if (preview?.blob?.size) return preview.blob;
            }
            if (!preferOriginal) {
                const original = await localCacheManager.readAsset(id);
                if (original?.blob?.size) return original.blob;
            }
        }
    } catch (err) {
        console.warn('[Chat] 本地缓存读盘失败:', id, err);
    }

    try {
        const blob = await assetStore.getAssetBlob(id);
        if (blob?.size) return blob;
    } catch (err) {
        console.warn('[Chat] assetStore 读取失败:', id, err);
    }
    return null;
}

/** 将 data:/blob:/http(s):/asset.localhost/local-asset 等源地址解析为 Blob（禁止对 asset 协议走 HTTP 下载） */
export async function fetchMediaUrlAsBlobForChat(sourceUrl: string): Promise<Blob> {
    const src = String(sourceUrl || '').trim();
    if (!src) throw new Error('empty media url');

    if (src.startsWith('data:') || src.startsWith('blob:')) {
        return (await fetch(src)).blob();
    }

    if (isLocalAssetHandleUrl(src)) {
        const id = extractLocalAssetIdFromHandle(src);
        const blob = await readLocalAssetBlobPreferringPreview(id);
        if (blob) return blob;
        throw new Error(`local-asset 读取失败: ${id}`);
    }

    // Tauri convertFileSrc：WebView 内 fetch 读盘，禁止 downloadWithFallback（会抛 asset protocol 错误并刷内存）
    const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
    if (isTauriAssetProtocolUrl(src)) {
        const res = await fetch(src, { cache: 'no-store' });
        if (!res.ok) throw new Error(`本地资源读取失败 HTTP ${res.status}`);
        const blob = await res.blob();
        if (!blob?.size) throw new Error('本地资源为空');
        return blob;
    }

    if (src.startsWith('http://') || src.startsWith('https://')) {
        const { downloadWithFallback } = await import('./tauriDownloader');
        return downloadWithFallback(src, 60000);
    }

    const res = await fetch(src, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
}

/**
 * 本地缓存快路径：已有 assetId 时直接挂引用，不读盘解码 / 不压缩 / 不写 local_chat_*。
 * Composer 用 seededPreview 或 preview_* / convertFileSrc；真正压缩延后到发送 resolveAgentImageUrlForApi。
 */
export async function tryBuildChatComposerMediaByLocalAssetRef(params: {
    assetId: string;
    seededPreview?: string;
    name: string;
    isImage?: boolean;
    isVideo?: boolean;
    isAudio?: boolean;
    mimeType?: string;
}): Promise<ChatComposerMediaAttachment | null> {
    const hintAssetId = String(params.assetId || '').trim();
    if (!hintAssetId) return null;

    try {
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        if (!isCanvasLocalCacheMode()) return null;
    } catch {
        return null;
    }

    const name = String(params.name || 'media').trim() || 'media';
    const isVideo = Boolean(params.isVideo);
    const isAudio = Boolean(params.isAudio);
    const isImage = params.isImage !== undefined ? Boolean(params.isImage) : !isVideo && !isAudio;
    const fileExt =
        name.split('.').pop()?.toLowerCase() ||
        (isVideo ? 'mp4' : isAudio ? 'mp3' : 'png');
    const mimeType =
        params.mimeType ||
        (isVideo ? 'video/mp4' : isAudio ? 'audio/mpeg' : isImage ? 'image/jpeg' : 'application/octet-stream');

    let assetExists = false;
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable()) {
            assetExists =
                localCacheManager.hasAsset(hintAssetId) ||
                localCacheManager.hasThumbnail(hintAssetId, 'preview') ||
                localCacheManager.hasThumbnail(hintAssetId, 'thumb');
        }
    } catch {
        /* ignore */
    }
    if (!assetExists) {
        try {
            const meta = await assetStore.getAssetRecord(hintAssetId);
            assetExists = Boolean(meta);
        } catch {
            /* ignore */
        }
    }
    if (!assetExists) return null;

    let preview = acceptChatListDisplayUrl(params.seededPreview) || '';
    if (!preview) {
        // 优先 preview_* 的 convertFileSrc，避免把 images/ 原图挂进 Composer
        try {
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();
            if (localCacheManager.isAvailable()) {
                if (localCacheManager.hasThumbnail(hintAssetId, 'preview')) {
                    const previewSrc = await localCacheManager.getConvertFileSrcForAsset(
                        `preview_${hintAssetId}`,
                    );
                    preview = acceptChatListDisplayUrl(previewSrc || undefined) || '';
                }
                if (!preview && localCacheManager.hasThumbnail(hintAssetId, 'thumb')) {
                    const thumbSrc = await localCacheManager.getConvertFileSrcForAsset(
                        `thumb_${hintAssetId}`,
                    );
                    preview = acceptChatListDisplayUrl(thumbSrc || undefined) || '';
                }
            }
        } catch {
            /* ignore */
        }
    }
    if (!preview) {
        preview = await resolveChatAttachmentPreviewAfterSave(hintAssetId, {
            allowVideoPlayableFallback: isVideo,
        });
    }
    if (!preview) return null;

    return {
        name,
        displayName: name,
        type: mimeType,
        _assetId: hintAssetId,
        preview,
        isImage,
        isVideo,
        isAudio,
        fileExt,
    };
}

/**
 * 画布/菜单 → Chat 输入区附件：压缩落盘 + 稳态 preview（与 appendChatAttachmentFiles 一致）。
 * 本地缓存且已有 assetId 时优先引用挂载（跳过解码/压缩/再落盘）。
 * 侧栏未开时临时 acquire 闸门，保证能写出 preview，避免只显示 InputImage-... 回形针条。
 */
export async function buildChatComposerMediaFromUrl(params: {
    sourceUrl?: string;
    sourceBlob?: Blob;
    /** 画布节点已有本地 assetId 时优先读盘（preview 优先），避免误走 asset.localhost HTTP 下载 */
    assetId?: string;
    /** 生产历史等：优先读原图再压到 Chat 体积，避免只发 256px preview */
    preferOriginal?: boolean;
    /** 已有稳态列表缩略图时可直接作 Composer preview，跳过 ensureLocalPreview */
    seededPreview?: string;
    /** false 时强制走压缩落盘（剪贴板 File / 无本地 asset 时） */
    allowLocalAssetRef?: boolean;
    name: string;
    isImage?: boolean;
    isVideo?: boolean;
    isAudio?: boolean;
    mimeType?: string;
    index?: number;
    ossRemoteUrl?: string;
}): Promise<ChatComposerMediaAttachment | null> {
    const name = String(params.name || 'media').trim() || 'media';
    const isVideo = Boolean(params.isVideo);
    const isAudio = Boolean(params.isAudio);
    const isImage = params.isImage !== undefined ? Boolean(params.isImage) : !isVideo && !isAudio;
    const fileExt =
        name.split('.').pop()?.toLowerCase() ||
        (isVideo ? 'mp4' : isAudio ? 'mp3' : 'png');
    const mimeType =
        params.mimeType ||
        (isVideo ? 'video/mp4' : isAudio ? 'audio/mpeg' : 'image/png');
    const index = Math.max(1, params.index ?? 1);
    const hintAssetId = String(params.assetId || '').trim();
    const preferOriginal = Boolean(params.preferOriginal);
    const allowLocalAssetRef = params.allowLocalAssetRef !== false;

    // 本地缓存：有 assetId 且无新 Blob 时直接引用，避免 JS 堆再解码一整张图
    if (allowLocalAssetRef && hintAssetId && !params.sourceBlob) {
        const byRef = await tryBuildChatComposerMediaByLocalAssetRef({
            assetId: hintAssetId,
            seededPreview: params.seededPreview,
            name,
            isImage,
            isVideo,
            isAudio,
            mimeType,
        });
        if (byRef) {
            const ossRemote = String(params.ossRemoteUrl || '').trim();
            return ossRemote ? { ...byRef, _ossRemoteUrl: ossRemote } : byRef;
        }
    }

    let blob: Blob | null = null;
    try {
        if (params.sourceBlob && params.sourceBlob.size > 0) {
            blob = params.sourceBlob;
        } else if (hintAssetId) {
            blob = await readLocalAssetBlobPreferringPreview(hintAssetId, { preferOriginal });
        }

        if (!blob) {
            const sourceUrl = String(params.sourceUrl || '').trim();
            if (sourceUrl) {
                blob = await fetchMediaUrlAsBlobForChat(sourceUrl);
            }
        }
    } catch (err) {
        console.warn('[Chat] 发送到对话：源媒体读取失败:', err);
        return null;
    }

    if (!blob?.size) {
        console.warn('[Chat] 发送到对话：源媒体为空');
        return null;
    }

    if (isVideo && blob.size > CHAT_COMPOSER_VIDEO_MAX_SIZE) {
        console.warn(
            `[Chat] 发送到对话：视频 ${(blob.size / 1024 / 1024).toFixed(1)}MB 超过 50MB 限制`,
        );
        return null;
    }

    let persistBlob = blob;
    let persistType = mimeType;
    if (isImage) {
        const alreadyChatSized =
            blob.size <= MAX_CHAT_IMAGE_SIZE &&
            blob.size >= Math.min(MIN_CHAT_IMAGE_SIZE, 32 * 1024) &&
            /^image\/(jpeg|jpg|webp|png)$/i.test(blob.type || '');
        if (alreadyChatSized) {
            persistBlob = blob;
            persistType = blob.type || 'image/jpeg';
        } else {
            try {
                persistBlob = await compressImageFileForChat(blob);
                persistType = 'image/jpeg';
            } catch (err) {
                console.warn('[Chat] 发送到对话：图片压缩失败，使用原图:', err);
            }
        }
    }

    const assetId = await saveChatMediaBlobLocally(
        persistBlob,
        { name, type: persistType, isVideo },
        index,
    );
    if (!assetId) return null;

    // 已有稳态封面（生产历史列表图）时直接复用，避免再跑 ensureLocalPreview
    let preview = acceptChatListDisplayUrl(params.seededPreview) || '';

    if (!preview) {
        preview = await resolveChatAttachmentPreviewAfterSave(assetId, {
            allowVideoPlayableFallback: isVideo,
        });
    }

    const displayName = name;
    const ossRemote = String(params.ossRemoteUrl || '').trim();
    return {
        name: displayName,
        displayName,
        type: isImage ? (persistType.startsWith('image/') ? persistType : 'image/jpeg') : persistType,
        _assetId: assetId,
        preview,
        isImage,
        isVideo,
        isAudio,
        fileExt: isImage ? (persistType.includes('png') ? 'png' : persistType.includes('webp') ? 'webp' : 'jpg') : fileExt,
        ...(ossRemote ? { _ossRemoteUrl: ossRemote } : {}),
    };
}

export const resolveChatFileMediaSource = async (file: ChatFile): Promise<string> => {
    if (file._assetId) {
        try {
            const fromAsset = await assetStore.getAssetUrl(file._assetId);
            if (fromAsset) return fromAsset;
        } catch (err) {
            console.warn('[Chat] 本地附件恢复失败:', err);
        }
    }
    if (file.content || file.url) return file.content || file.url || '';
    return '';
};

/** 是否像「按 assetId 推演的 Generation History 公网链」（未上传必 404，不可当展示源） */
export function isDerivedHistoryOssUrlForChatAsset(
    url: string | undefined,
    assetId?: string,
): boolean {
    const u = String(url || '').trim();
    if (!u || !/^https?:\/\//i.test(u)) return false;
    if (!/Generation%20History|Generation History|\/images\//i.test(u)) return false;
    const id = String(assetId || '').trim();
    if (id && u.includes(id)) return true;
    if (/local_chat_/i.test(u)) return true;
    return false;
}

/** Chat 附件可信任的公网链：真实图床，排除推演假链、网关临时链与 blob */
export function pickTrustedChatPublicUrl(
    file: Pick<ChatFile, 'url' | 'preview' | '_assetId' | '_ossRemoteUrl'>,
): string | undefined {
    const candidates = [file._ossRemoteUrl, file.url, file.preview];
    let coverFallback: string | undefined;
    for (const raw of candidates) {
        const u = String(raw || '').trim();
        if (!u || !/^https?:\/\//i.test(u)) continue;
        if (u.includes('/v1/files/')) continue;
        if (u.includes('asset.localhost') || u.startsWith('blob:')) continue;
        if (isDerivedHistoryOssUrlForChatAsset(u, file._assetId)) continue;
        if (!isOssPublicHttpUrl(u)) continue;
        if (isOssBareOriginalImageUrl(u) || (/\/videos\//i.test(u) && !isOssListCoverObjectUrl(u))) {
            return u;
        }
        if (!coverFallback) coverFallback = u;
    }
    return coverFallback;
}

/** 聊天列表缩略图：优先 thumbnails/，避免列表直接吃 images/ 原图 */
export function pickTrustedChatDisplayUrl(
    file: Pick<ChatFile, 'url' | 'preview' | '_assetId' | '_ossRemoteUrl'>,
): string | undefined {
    const candidates = [file.preview, file.url, file._ossRemoteUrl];
    let originalFallback: string | undefined;
    for (const raw of candidates) {
        const u = String(raw || '').trim();
        if (!u || !/^https?:\/\//i.test(u)) continue;
        if (u.includes('/v1/files/')) continue;
        if (u.includes('asset.localhost') || u.startsWith('blob:')) continue;
        if (isDerivedHistoryOssUrlForChatAsset(u, file._assetId)) continue;
        if (!isOssPublicHttpUrl(u)) continue;
        if (/\/thumbnails\//i.test(u) || isOssListCoverObjectUrl(u)) return u;
        if (!originalFallback) originalFallback = u;
    }
    return originalFallback;
}

/** 会话持久化：有 assetId 时不把 ephemeral URL / dataURL 写进 JSON；全局 OSS 公网链必须保留 */
export const toChatFileStoredWithResolvedUrl = (
    file: ChatFile,
    resolvedUrl: string,
    assetId?: string,
): ChatFile => {
    const next: ChatFile = { ...file };
    if (assetId) next._assetId = assetId;
    const trustedOriginal =
        pickTrustedChatPublicUrl({
            url: resolvedUrl,
            preview: file.preview,
            _assetId: next._assetId,
            _ossRemoteUrl: file._ossRemoteUrl,
        }) || pickTrustedChatPublicUrl(file);
    const trustedDisplay =
        pickTrustedChatDisplayUrl({
            url: resolvedUrl,
            preview: file.preview,
            _assetId: next._assetId,
            _ossRemoteUrl: file._ossRemoteUrl,
        }) || pickTrustedChatDisplayUrl(file);

    if (next._assetId) {
        delete next.content;
        if (trustedOriginal || trustedDisplay) {
            next.url = trustedOriginal || trustedDisplay;
            next.preview = trustedDisplay || trustedOriginal;
            if (trustedOriginal && isOssBareOriginalImageUrl(trustedOriginal)) {
                next._ossRemoteUrl = trustedOriginal;
            } else if (trustedOriginal) {
                next._ossRemoteUrl = trustedOriginal;
            } else {
                delete next._ossRemoteUrl;
            }
        } else {
            delete (next as ChatFile & { preview?: string }).preview;
            delete next.url;
            delete next._ossRemoteUrl;
        }
        return next;
    }

    if (trustedOriginal || trustedDisplay) {
        next.url = trustedOriginal || trustedDisplay;
        next.preview = trustedDisplay || trustedOriginal || next.preview;
        if (trustedOriginal) next._ossRemoteUrl = trustedOriginal;
        delete next.content;
        return next;
    }

    if (resolvedUrl) {
        if (isInlineChatDataUrl(resolvedUrl)) {
            next.content = resolvedUrl;
        } else {
            next.url = resolvedUrl;
            delete next.content;
        }
    }
    return next;
};

/** 改图 / 回读上一张：关键词启发式（AGENT_EDIT_KEYWORDS） */
export function isChatEditImageIntent(text: string): boolean {
    const t = String(text || '').trim();
    if (!t) return false;
    return /修改|改成|换成|调整|优化|编辑|重绘|上一张|刚才|这张|那张|参考图|改图|再看|仔细看|分析一下|edit|modify|change|revise|previous|last (image|one)/i.test(
        t,
    );
}

/**
 * Agent 参考图：本轮用户附件优先；没有 _assetId 时也收有 URL 的图。
 * 禁止回读助手成片（Generated-xxx），否则会当成参考图、原图上不了画布。
 */
export const collectChatImageAssetsForAgent = (
    sessionMessages: ChatMessage[],
    storedFiles: ChatFile[],
    options?: { preferLatestHistory?: boolean },
): ChatAgentImageAssetHint[] => {
    const assets: ChatAgentImageAssetHint[] = [];
    const seen = new Set<string>();
    const push = (file: ChatFile, source: ChatAgentImageAssetHint['source'] = 'this_turn') => {
        const isImage = Boolean(file.isImage);
        const isVideo = Boolean(file.isVideo);
        if (!isImage && !isVideo) return;
        const displayUrl =
            pickTrustedChatDisplayUrl(file) ||
            file.preview ||
            undefined;
        const original =
            (file._ossRemoteUrl && isOssBareOriginalImageUrl(file._ossRemoteUrl)
                ? file._ossRemoteUrl
                : undefined) ||
            pickTrustedChatPublicUrl(file) ||
            file.url ||
            displayUrl ||
            '';
        const key = String(file._assetId || original || file.name || `chat-image-${assets.length + 1}`).trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        assets.push({
            assetId: String(file._assetId || key),
            url: original || undefined,
            displayUrl,
            name: file.name,
            kind: isVideo ? 'video' : 'image',
            source,
        });
    };

    const preferHistory = options?.preferLatestHistory !== false;
    for (const file of storedFiles) push(file, 'this_turn');
    if (assets.length > 0) {
        if (!preferHistory) return assets;
        for (const msg of sessionMessages) {
            if (msg.role !== 'user') continue;
            for (const file of msg.files || []) push(file, 'history');
        }
        return assets;
    }

    if (!preferHistory) return assets;

    for (let i = sessionMessages.length - 1; i >= 0; i -= 1) {
        const msg = sessionMessages[i];
        if (msg.role !== 'user') continue;
        const mediaFiles = (msg.files || []).filter((file) => file.isImage || file.isVideo);
        if (mediaFiles.length === 0) continue;
        for (const file of mediaFiles) push(file, 'history');
        if (assets.length > 0) return assets;
    }
    return assets;
};

/** 普通对话：无新附件时注入最近一张本地图的媒体源（发送时再 resolve） */
export function latestChatImageFileFromHistory(
    sessionMessages: ChatMessage[],
    excludeMessageId?: string,
): ChatFile | null {
    for (let i = sessionMessages.length - 1; i >= 0; i -= 1) {
        const msg = sessionMessages[i];
        if (excludeMessageId && msg.id === excludeMessageId) continue;
        const media = (msg.files || []).find(
            (f) => f.isImage && f._assetId,
        );
        if (media) return media;
    }
    return null;
}

/** Chat 历史附件 → 灯箱 payload（本地优先 local-asset://，避免 Generation History 假链 404） */
export function buildChatMediaLightboxItem(
    file: ChatFile,
    displaySrc: string,
): {
    id: string;
    type: 'image' | 'video';
    url: string;
    originalUrl?: string;
    thumbnailUrl?: string;
    title: string;
    prompt?: string;
    modelName: string;
    _assetId?: string;
    _ossRemoteUrl?: string;
    ossUploaded?: boolean;
    _globalOssUrlOnly?: boolean;
    preferDisplayUrls?: boolean;
} {
    const isVideo = Boolean(file.isVideo || file.type?.startsWith('video/'));
    const name = file.name || (isVideo ? 'Chat视频' : 'Chat图片');
    const assetId = file._assetId?.trim() || undefined;
    const trustedPublic = pickTrustedChatPublicUrl(file);
    // 展示源已是 OSS 公网 URL（全局 OSS 模式附件上传后）时，灯箱直接走公网链
    const ossDisplay = displaySrc && isOssPublicHttpUrl(displaySrc) ? displaySrc : undefined;
    const filePreview = String(file.preview || '').trim();
    const ossFromPreview = filePreview && isOssPublicHttpUrl(filePreview) ? filePreview : undefined;
    const ossOriginal =
        (trustedPublic && isOssBareOriginalImageUrl(trustedPublic) ? trustedPublic : undefined) ||
        (file._ossRemoteUrl && isOssBareOriginalImageUrl(file._ossRemoteUrl) ? file._ossRemoteUrl : undefined);
    const ossUrl = ossOriginal || trustedPublic || ossDisplay || ossFromPreview;
    const thumbnailUrl = !isVideo && isSafeMediaElementSrc(displaySrc) ? resolveCompactUiThumbnailUrl(displaySrc) : undefined;

    // 全局 OSS：灯箱必须走公网链，禁止 local-asset / blob 顶上（右键复制地址才是 OSS）
    if (ossUrl) {
        return {
            id: assetId || `chat-media-${Date.now()}`,
            type: isVideo ? 'video' : 'image',
            url: ossUrl,
            originalUrl: ossUrl,
            thumbnailUrl,
            title: name,
            prompt: name,
            modelName: 'Chat附件',
            _assetId: undefined,
            _ossRemoteUrl: ossOriginal || (isOssBareOriginalImageUrl(ossUrl) ? ossUrl : undefined),
            ossUploaded: true,
            _globalOssUrlOnly: true,
            preferDisplayUrls: true,
        };
    }

    // 本地缓存模式：有 assetId 时走 local-asset 协议读盘
    if (assetId) {
        return {
            id: assetId,
            type: isVideo ? 'video' : 'image',
            url: makeLocalAssetLightboxUrl(assetId),
            originalUrl: undefined,
            thumbnailUrl,
            title: name,
            prompt: name,
            modelName: 'Chat附件',
            _assetId: assetId,
            ossUploaded: false,
        };
    }

    const fallback =
        displaySrc && !isDerivedHistoryOssUrlForChatAsset(displaySrc)
            ? displaySrc
            : trustedPublic || displaySrc || '';
    return {
        id: `chat-media-${Date.now()}`,
        type: isVideo ? 'video' : 'image',
        url: fallback,
        originalUrl: trustedPublic || fallback || undefined,
        thumbnailUrl,
        title: name,
        prompt: name,
        modelName: 'Chat附件',
        _ossRemoteUrl: trustedPublic,
        ossUploaded: Boolean(trustedPublic),
    };
}

/**
 * 回读窗口内历史消息：文本为主；最近若干条带图用户消息可多模态注入（预算 CHAT_HISTORY_MEDIA_LIMIT）。
 * 不包含 currentUserMessageId（本轮由调用方单独 push）。
 */
export async function buildPriorHistoryApiMessages(params: {
    messages: ChatMessage[];
    historyLimit: number;
    excludeMessageId?: string;
    composeUserText: (content: string, quotedFrom?: ChatMessage['quotedFrom']) => string;
    resolveImageUrl: (file: ChatFile) => Promise<string | null>;
    mediaBudget?: number;
    /** 主页对话回读视频。画布 Chat 不传，历史仍只注图片。 */
    includeVideo?: boolean;
    /** 小米官渠历史视频用 video_url，其它渠道与画布 Chat 一样放进 image_url。 */
    videoPart?: 'image_url' | 'video_url';
}): Promise<Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string }; video_url?: { url: string } }> }>> {
    const mediaBudget = params.mediaBudget ?? CHAT_HISTORY_MEDIA_LIMIT;
    const prior = params.messages.filter(
        (m) =>
            m.id !== params.excludeMessageId &&
            (m.role === 'user' || m.role === 'assistant'),
    );
    const windowed = prior.slice(-Math.max(0, params.historyLimit));

    // 从窗口末尾往前选取可注入的历史图片槽（全局预算）
    const hydrateSlots = new Set<string>();
    const slotKey = (messageId: string, fileIndex: number) => `${messageId}#${fileIndex}`;
    for (let i = windowed.length - 1; i >= 0 && hydrateSlots.size < mediaBudget; i -= 1) {
        const m = windowed[i];
        if (m.role !== 'user') continue;
        const files = m.files || [];
        for (let fi = files.length - 1; fi >= 0 && hydrateSlots.size < mediaBudget; fi -= 1) {
            const f = files[fi];
            const video = Boolean(params.includeVideo && f.isVideo);
            if ((!f.isImage && !video) || !(f._assetId || f.content || f.url || f.preview || f._ossRemoteUrl)) continue;
            hydrateSlots.add(slotKey(m.id, fi));
        }
    }

    const out: Array<{
        role: string;
        content: string | Array<{ type: string; text?: string; image_url?: { url: string }; video_url?: { url: string } }>;
    }> = [];

    for (const m of windowed) {
        const text =
            m.role === 'user'
                ? params.composeUserText(m.content, m.quotedFrom)
                : m.content;

        const files = m.files || [];
        const hasHydrate = files.some((_, fi) => hydrateSlots.has(slotKey(m.id, fi)));
        if (m.role === 'user' && hasHydrate) {
            const parts: Array<{ type: string; text?: string; image_url?: { url: string }; video_url?: { url: string } }> = [];
            if (text) parts.push({ type: 'text', text });
            for (let fi = 0; fi < files.length; fi += 1) {
                if (!hydrateSlots.has(slotKey(m.id, fi))) continue;
                try {
                    const url = await params.resolveImageUrl(files[fi]);
                    if (!url) continue;
                    if (files[fi].isVideo && params.videoPart === 'video_url') {
                        parts.push({ type: 'video_url', video_url: { url } });
                    } else {
                        parts.push({ type: 'image_url', image_url: { url } });
                    }
                } catch (err) {
                    console.warn('[Chat] 历史图片 hydrate 失败:', err);
                }
            }
            out.push({ role: 'user', content: parts.length > 0 ? parts : text });
        } else {
            out.push({ role: m.role, content: text });
        }
    }

    return out;
}
