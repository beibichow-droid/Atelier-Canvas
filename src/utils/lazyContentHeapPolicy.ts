/**
 * lazy 展示层堆策略：禁止把巨型 data URL 放进 JS 字符串缓存 / Hook state。
 *
 * 4MB JPEG 转成 data URL ≈ 5.5M 字符 × 2 字节 ≈ 11MB V8 字符串；
 * 40 个节点就会把 lazy 缓存顶到 200MB+，催 GC 卡顿。
 * 展示改走短 blob: URL（二进制在 Blob 里），字符串堆只留 ~100 字节。
 */

import { dataUrlToBlobUrlSync } from './blobSerialization';

/** 允许进 lazy Map / Hook state 的内联 data URL 最大字符数（约 96KB，预览图够用） */
export const LAZY_INLINE_MEDIA_MAX_CHARS = 96 * 1024;

const internedBlobByKey = new Map<string, string>();
const internedKeyOrder: string[] = [];
const MAX_INTERNED = 64;

function shortMediaKey(value: string): string {
    const len = value.length;
    if (len <= 256) return value;
    let hash = 0x811c9dc5;
    const step = Math.max(1, Math.ceil(len / 2048));
    for (let i = 0; i < len; i += step) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return `du:${len}:${(hash >>> 0).toString(16)}:${value.slice(0, 24)}:${value.slice(-16)}`;
}

function rememberInternedBlob(key: string, blobUrl: string): void {
    if (internedBlobByKey.has(key)) {
        internedBlobByKey.set(key, blobUrl);
        const idx = internedKeyOrder.indexOf(key);
        if (idx >= 0) internedKeyOrder.splice(idx, 1);
        internedKeyOrder.push(key);
        return;
    }
    internedBlobByKey.set(key, blobUrl);
    internedKeyOrder.push(key);
    while (internedKeyOrder.length > MAX_INTERNED) {
        const oldest = internedKeyOrder.shift();
        if (!oldest) break;
        internedBlobByKey.delete(oldest);
        // 不在这里 revoke：lazy 缓存 / <img> 可能仍握着该 blob URL
    }
}

/** 巨型 / 非图片 data URL：不得进入 lazy 字符串缓存 */
export function isOversizedLazyInlineString(value: string | undefined | null): boolean {
    const v = String(value || '');
    if (!v.startsWith('data:')) return false;
    if (v.startsWith('data:application/json')) return true;
    if (v.startsWith('data:video/') || v.startsWith('data:audio/')) return true;
    if (v.startsWith('data:text/')) return true;
    return v.length > LAZY_INLINE_MEDIA_MAX_CHARS;
}

/** 同步路径：巨型 data URL 直接丢弃，避免 atob 堵住主线程；留给异步 intern */
export function rejectOversizedLazyInline(value: string | undefined): string | undefined {
    if (!value) return value;
    if (isOversizedLazyInlineString(value)) return undefined;
    return value;
}

/**
 * 把巨型 data URL 转成 blob: URL。失败则返回 undefined（宁可不显示，也不把 5MB+ 字符串钉在堆上）。
 */
export async function internLazyDisplayUrl(value: string): Promise<string | undefined> {
    if (!value) return value;
    if (!isOversizedLazyInlineString(value)) return value;
    if (!value.startsWith('data:')) return undefined;

    const key = shortMediaKey(value);
    const cached = internedBlobByKey.get(key);
    if (cached) return cached;

    try {
        const res = await fetch(value);
        const blob = await res.blob();
        if (!blob || blob.size <= 0) return undefined;
        const blobUrl = URL.createObjectURL(blob);
        rememberInternedBlob(key, blobUrl);
        return blobUrl;
    } catch {
        try {
            const blobUrl = dataUrlToBlobUrlSync(value);
            if (blobUrl.startsWith('blob:')) {
                rememberInternedBlob(key, blobUrl);
                return blobUrl;
            }
        } catch {
            /* ignore */
        }
        return undefined;
    }
}

export function clearInternedLazyDisplayUrls(): void {
    internedBlobByKey.clear();
    internedKeyOrder.length = 0;
}

export function getInternedLazyDisplayAudit(): { entries: number } {
    return { entries: internedBlobByKey.size };
}
