/**
 * 画布上传会话的本地预览：≤512 边 JPEG，不把原图 File 钉进 <img>。
 * objectURL 三态：上传中用本地，远程 URL 解码后再释放。
 */
import { decodeDisplayImageUrl } from './displayImageDecode';
import {
    PREVIEW_CALLBACK_MAX_DIM,
    PREVIEW_CALLBACK_QUALITY,
    registerDisplayUrlAssetId,
    unregisterDisplayUrlMappings,
    resizeBlobForDisplay,
} from './helpers';

const LARGE_FILE_THRESHOLD = 3 * 1024 * 1024;
const instantPreviewUrls = new Set<string>();

function rememberInstantPreviewUrl(url: string): void {
    const u = String(url || '').trim();
    if (u.startsWith('blob:')) instantPreviewUrls.add(u);
}

/** 上传/拖入抽的本地预览或视频封面，轻壳不要当成 mp4 blob。 */
export function isInstantCanvasPreviewUrl(url: string | null | undefined): boolean {
    const u = String(url || '').trim();
    return u.startsWith('blob:') && instantPreviewUrls.has(u);
}

function isImageFile(file: File): boolean {
    return Boolean(
        file.type?.startsWith?.('image/') ||
            /\.(jpe?g|png|gif|webp|bmp)$/i.test(file.name || ''),
    );
}

async function decodeLargePreviewViaWorker(
    file: File,
    maxDim: number,
    quality: number,
): Promise<string | null> {
    const blobUrl = URL.createObjectURL(file);
    try {
        const dataUrl = await decodeDisplayImageUrl(blobUrl, maxDim, quality);
        const blob = await fetch(dataUrl).then((r) => r.blob());
        if (!blob || blob.size <= 0) return null;
        return URL.createObjectURL(blob);
    } catch (e) {
        console.warn('[instantCanvasPreview] worker preview decode failed:', e);
        return null;
    } finally {
        URL.revokeObjectURL(blobUrl);
    }
}

function isVideoFile(file: File): boolean {
    return Boolean(
        file.type?.startsWith?.('video/') ||
            /\.(mp4|webm|ogg|mov|m4v|mkv|avi|flv)$/i.test(file.name || ''),
    );
}

export type InstantVideoPosterPreview = {
    url: string;
    width: number;
    height: number;
};

/** 本地拖入同款：持有 File 时抽约 1s 帧作封面，不把整段视频绑进节点。 */
export async function createInstantVideoPosterPreview(
    file: File,
    assetId: string,
): Promise<InstantVideoPosterPreview | null> {
    if (!isVideoFile(file)) return null;
    const objectUrl = URL.createObjectURL(file);
    try {
        const { captureVideoPosterFrame } = await import('./image');
        const frame = await captureVideoPosterFrame(objectUrl);
        if (!frame?.dataUrl) return null;
        const blob = await (await fetch(frame.dataUrl)).blob();
        if (!blob?.size) return null;
        const url = URL.createObjectURL(blob);
        registerDisplayUrlAssetId(url, assetId);
        rememberInstantPreviewUrl(url);
        return {
            url,
            width: frame.width,
            height: frame.height,
        };
    } catch (e) {
        console.warn('[instantCanvasPreview] video poster capture failed:', e);
        return null;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

export async function createInstantCanvasPreviewUrl(
    file: File,
    assetId: string,
    maxDim: number = PREVIEW_CALLBACK_MAX_DIM,
): Promise<string | null> {
    if (!isImageFile(file)) return null;
    try {
        const { detectAnimatedImageBlob, looksLikeGifFile } = await import('./animatedImageDisplay');
        const keepOriginal = looksLikeGifFile(file) || await detectAnimatedImageBlob(file, file.name);
        if (keepOriginal) {
            const url = URL.createObjectURL(file);
            registerDisplayUrlAssetId(url, assetId);
            rememberInstantPreviewUrl(url);
            return url;
        }
        if (file.size > LARGE_FILE_THRESHOLD) {
            const workerUrl = await decodeLargePreviewViaWorker(
                file,
                maxDim,
                PREVIEW_CALLBACK_QUALITY,
            );
            if (workerUrl) {
                registerDisplayUrlAssetId(workerUrl, assetId);
                rememberInstantPreviewUrl(workerUrl);
                return workerUrl;
            }
        }
        const previewBlob = await resizeBlobForDisplay(
            file,
            maxDim,
            PREVIEW_CALLBACK_QUALITY,
        );
        if (!previewBlob || previewBlob.size <= 0) return null;
        const url = URL.createObjectURL(previewBlob);
        registerDisplayUrlAssetId(url, assetId);
        rememberInstantPreviewUrl(url);
        return url;
    } catch (e) {
        console.warn('[instantCanvasPreview] instant preview failed:', e);
        return null;
    }
}

export function releaseInstantCanvasPreviewUrl(url: string | null | undefined): void {
    const u = String(url || '').trim();
    if (!u.startsWith('blob:')) return;
    instantPreviewUrls.delete(u);
    unregisterDisplayUrlMappings(u);
    try {
        URL.revokeObjectURL(u);
    } catch {
        /* ignore */
    }
}

/** 远程展示 URL 已提交后再回收本地预览，避开当前帧仍在画 blob 的窗口。 */
export function scheduleReleaseInstantCanvasPreviewUrl(
    url: string | null | undefined,
    delayMs = 1600,
): void {
    const u = String(url || '').trim();
    if (!u.startsWith('blob:')) return;
    window.setTimeout(() => releaseInstantCanvasPreviewUrl(u), delayMs);
}
