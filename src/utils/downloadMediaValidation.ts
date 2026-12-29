import { isTauriAssetProtocolUrl } from './canvasStorageMode';

/** 真 MP4 通常远大于封面缩略图（约 20KB）；过小或图片 MIME 视为无效 */
const MIN_VIDEO_DOWNLOAD_BYTES = 48 * 1024;

/** Rust 直写盘只回字节数，不把文件读回 JS。 */
export function isPlausibleVideoDownloadSize(bytes: number): boolean {
    return bytes >= MIN_VIDEO_DOWNLOAD_BYTES;
}

export async function isPlausibleVideoDownloadBlob(blob: Blob, mimeHint?: string): Promise<boolean> {
    if (!blob || !blob.size) return false;
    const mime = (mimeHint || blob.type || '').toLowerCase();
    if (mime.startsWith('image/')) return false;
    if (blob.size < MIN_VIDEO_DOWNLOAD_BYTES) return false;
    if (mime.startsWith('video/') && blob.size >= 256 * 1024) return true;

    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
        return true;
    }
    if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
        return true;
    }
    if (head[0] === 0x47) return true;
    return blob.size >= 512 * 1024 && mime.startsWith('video/');
}

export function shouldPreferNetworkVideoDownload(
    actualUrl: string,
    mediaType: 'image' | 'video' | 'audio'
): boolean {
    if (mediaType !== 'video') return false;
    const u = String(actualUrl || '').trim();
    if (!/^https?:\/\//i.test(u) || isTauriAssetProtocolUrl(u)) return false;
    return u.includes('/videos/') || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(u.split('?')[0] || '');
}

/** 全局 OSS 图片：本地缓存可能只有 thumbnails/ 对应的 256px WebP，有 images/ 公网链时优先走网络 */
export function shouldPreferNetworkImageDownload(
    actualUrl: string,
    mediaType: 'image' | 'video' | 'audio'
): boolean {
    if (mediaType !== 'image') return false;
    const u = String(actualUrl || '').trim();
    if (!/^https?:\/\//i.test(u) || isTauriAssetProtocolUrl(u)) return false;
    return u.includes('/images/') && !/\/thumbnails\//i.test(u);
}

/** OSS images/ 原图 URL 却拿到 WebP 预览（IndexedDB / 本地缓存误命中） */
export function isOssOriginalUrlWithPreviewWebpBlob(
    sourceUrl: string,
    blob: Blob,
    mimeHint?: string
): boolean {
    if (!shouldPreferNetworkImageDownload(sourceUrl, 'image')) return false;
    const mime = (mimeHint || blob.type || '').toLowerCase();
    if (mime !== 'image/webp') return false;
    const path = String(sourceUrl || '').split('?')[0] || '';
    return /\.(png|jpe?g|gif|bmp)(\?|$)/i.test(path);
}
