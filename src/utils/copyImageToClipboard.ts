/**
 * copyImageToClipboard
 * - 目标：将图片（url/data/blob/content_ref resolved url）复制到系统剪贴板
 * - 如果 ClipboardItem 不可用或写入失败：退化为下载图片到本地
 */

import { contentStore } from './contentStore';
import { getAssetIdForDisplayBlobUrl } from './helpers';
import { assetStore } from './assetStore';
import { localCacheManager } from '../hooks/useCacheDirectory';

export function guessImageExtensionFromMime(mimeType: string | undefined): string {
    const m = (mimeType || '').toLowerCase();
    if (m.includes('png')) return 'png';
    if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
    if (m.includes('webp')) return 'webp';
    if (m.includes('gif')) return 'gif';
    if (m.includes('bmp')) return 'bmp';
    return 'png';
}

export function downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    try {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
    } finally {
        // 给浏览器一点时间触发下载
        setTimeout(() => {
            try { URL.revokeObjectURL(url); } catch { /* ignore */ }
        }, 1500);
    }
}

async function getImageBlobFromUrl(url: string): Promise<{ blob: Blob; mimeType: string }> {
    // 1) 优先 fetch：简单快
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
        const blob = await res.blob();
        if (!blob) throw new Error('empty blob');
        return { blob, mimeType: blob.type || 'image/png' };
    } catch {
        // 2) fetch 失败时使用 canvas 二次绘制兜底
        //    注意：若图片跨域导致 canvas 被污染，toBlob 可能失败；但大多数本地/tauri 场景仍能工作。
        const img = new Image();
        if (!url.startsWith('data:') && !url.startsWith('blob:')) {
            img.crossOrigin = 'anonymous';
        }
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('图片加载失败'));
            img.src = url;
        });

        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (!width || !height) throw new Error('图片尺寸异常');

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas 2d context 获取失败');
        ctx.drawImage(img, 0, 0, width, height);

        const blob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((b) => {
                if (!b) return reject(new Error('canvas toBlob 失败'));
                resolve(b);
            }, 'image/png');
        });
        return { blob, mimeType: blob.type || 'image/png' };
    }
}

export async function copyImageBlobToClipboard(blob: Blob, mimeType?: string): Promise<void> {
    if (typeof navigator === 'undefined') throw new Error('navigator 不可用');
    if (!navigator.clipboard) throw new Error('navigator.clipboard 不可用');

    const m = mimeType || blob.type || 'image/png';
    if (!('ClipboardItem' in window)) {
        throw new Error('ClipboardItem 不支持');
    }

    const tryWrite = async (dataBlob: Blob, targetMime: string) => {
        const clipboardItem = new ClipboardItem({ [targetMime]: dataBlob });
        await navigator.clipboard.write([clipboardItem]);
    };

    try {
        await tryWrite(blob, m);
    } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        // 有些环境只支持 image/png，不支持 image/jpeg/webp 等
        if (/not supported|不支持|Type .* not supported/i.test(reason) || (m || '').toLowerCase().includes('jpeg')) {
            const pngBlob = await convertBlobToPng(blob);
            await tryWrite(pngBlob, 'image/png');
            return;
        }
        throw e;
    }
}

/** 从显示用 URL 解析可用于本地缓存读取的 assetId（blob 映射 / content_ref） */
export function extractAssetIdFromUrl(url: string): string | null {
    if (!url || typeof url !== 'string') return null;
    const t = url.trim();
    if (!t) return null;
    if (t.startsWith('content_ref:')) {
        try {
            return contentStore.extractId(t) || null;
        } catch {
            return null;
        }
    }
    if (t.startsWith('blob:')) {
        return getAssetIdForDisplayBlobUrl(t);
    }
    return null;
}

/** 仅从 assetStore / 本地 manifest 读取图片二进制（不发起外网请求） */
export async function getImageBlobFromLocalCache(assetId: string): Promise<{ blob: Blob; mimeType: string } | null> {
    if (!assetId) return null;
    try {
        const blob = await assetStore.getAssetBlob(assetId);
        if (blob) return { blob, mimeType: blob.type || 'image/png' };
    } catch {
        /* ignore */
    }
    try {
        if (localCacheManager.isAvailable()) {
            const r = await localCacheManager.readAsset(assetId);
            if (r?.blob) return { blob: r.blob, mimeType: r.mimeType || 'image/png' };
        }
    } catch {
        /* ignore */
    }
    return null;
}

/** 已知 assetId 时复制（灯箱 Ctrl+C / MJ 多图等优先走此路径） */
export async function copyImageByAssetIdToClipboard(assetId: string): Promise<void> {
    const got = await getImageBlobFromLocalCache(assetId);
    if (!got) {
        throw new Error('复制图片仅支持本地缓存：资源未在本地找到');
    }
    await copyImageBlobToClipboard(got.blob, got.mimeType);
}

export async function copyImageUrlToClipboardWithFallback(url: string, fileName: string): Promise<{
    copied: boolean;
    downloaded: boolean;
}> {
    try {
        const { blob, mimeType } = await getImageBlobFromUrl(url);
        await copyImageBlobToClipboard(blob, mimeType);
        return { copied: true, downloaded: false };
    } catch (e) {
        // 按你的需求：不再下载兜底；只做复制
        const reason = e instanceof Error ? e.message : String(e);
        throw new Error(`复制图片失败：${reason}（可能需要安全上下文/ClipboardItem 支持/剪贴板权限）`);
    }
}

async function convertBlobToPng(blob: Blob): Promise<Blob> {
    const objectUrl = URL.createObjectURL(blob);
    try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error('图片转换为 PNG 失败：加载失败'));
            img.src = objectUrl;
        });

        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) throw new Error('图片转换为 PNG 失败：宽高异常');

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('图片转换为 PNG 失败：canvas context 获取失败');
        ctx.drawImage(img, 0, 0, w, h);

        const outBlob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((b) => {
                if (!b) return reject(new Error('canvas.toBlob 返回 null'));
                resolve(b);
            }, 'image/png');
        });
        return outBlob;
    } finally {
        try {
            URL.revokeObjectURL(objectUrl);
        } catch {
            // ignore
        }
    }
}

