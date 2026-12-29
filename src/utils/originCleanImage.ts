import { isTauriAssetProtocolUrl } from './canvasStorageMode';

export function isNonOriginCleanImageError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error || '');
    return /Non-origin-clean ImageBitmap|postMessage.*ImageBitmap|origin-clean|tainted canvas|SecurityError/i.test(
        message,
    );
}

export function describeLocalInferenceFailure(error: unknown, fallback: string): string {
    const message = error instanceof Error ? error.message.trim() : String(error || '').trim();
    if (!message || /failed to fetch|load failed|networkerror/i.test(message)) return fallback;
    if (isNonOriginCleanImageError(error)) return '源画面无法交给本地模型处理，请重试';
    return message;
}

export function isRemoteHttpUrl(url: string | undefined | null): boolean {
    const raw = String(url || '').trim();
    return /^https?:\/\//i.test(raw) && !isTauriAssetProtocolUrl(raw);
}

export async function loadOriginCleanVideoObjectUrl(
    url: string,
): Promise<{ url: string; revoke: (() => void) | null }> {
    const raw = String(url || '').trim();
    if (!raw) throw new Error('无法解析视频地址');
    if (!isRemoteHttpUrl(raw)) return { url: raw, revoke: null };
    const { downloadWithFallback } = await import('./tauriDownloader');
    const blob = await downloadWithFallback(raw, 180000);
    if (!blob.size) throw new Error('视频为空');
    const objectUrl = URL.createObjectURL(blob);
    return { url: objectUrl, revoke: () => URL.revokeObjectURL(objectUrl) };
}

export async function loadOriginCleanImageBlob(url: string): Promise<Blob> {
    const raw = String(url || '').trim();
    if (!raw) throw new Error('无法读取源图片');
    if (isRemoteHttpUrl(raw)) {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(raw, 60000);
        if (!blob.size) throw new Error('源图片为空');
        return blob;
    }
    const res = await fetch(raw);
    if (!res.ok) throw new Error(`无法读取源图片（HTTP ${res.status}）`);
    const blob = await res.blob();
    if (!blob.size) throw new Error('源图片为空');
    return blob;
}

export function copyImageBitmapPixels(bitmap: ImageBitmap): ImageData {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建画布');
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
