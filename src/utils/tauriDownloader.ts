/**
 * Tauri 原生下载器
 * 使用 Tauri 后端命令绕过 CORS 限制
 */

import { invoke } from '@tauri-apps/api/core';
import { bytesToBlob } from './tauriBinaryIpc';
import {
    isHistoryOssNotFoundError,
    isHistoryOssPublicUrlKnownMissing,
    markHistoryOssPublicUrlMissing,
} from './historyOssBackup';
import { isVolcengineTosObjectUrl } from './ossFetchProxy';
import { isPosHostedHttpUrl } from './posS3';

/** 同一 URL 并发只下载一次，避免历史列表/缓存队列重复触发终端刷屏 */
const inflightByUrl = new Map<string, Promise<Blob>>();
/** 会话内已成功下载的 URL → Blob，避免虚拟列表 remount 后重复走 Tauri 后端 */
const completedBlobByUrl = new Map<string, Blob>();
/** 会话下载缓存过大时会把参考图/缩略图钉在堆上；本地缓存模式更狠 */
const MAX_COMPLETED_BLOB_CACHE = 8;
const MAX_COMPLETED_BLOB_BYTES = 16 * 1024 * 1024;

function normalizeDownloadUrlKey(url: string): string {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    try {
        const u = new URL(trimmed);
        // 【M1】必须包含 search：x-oss-process / imageView2 等处理参数会改变字节内容，
        // 旧实现只取 origin+pathname 导致不同处理档位（l_128/l_256/原图）互顶缓存。
        // fragment 不参与请求，可忽略。
        return `${u.origin}${u.pathname}${u.search}`;
    } catch {
        return trimmed;
    }
}

function rememberCompletedBlob(url: string, blob: Blob): Blob {
    const key = normalizeDownloadUrlKey(url);
    if (!key || !blob?.size) return blob;
    completedBlobByUrl.delete(key);
    completedBlobByUrl.set(key, blob);

    let totalBytes = 0;
    for (const cached of completedBlobByUrl.values()) totalBytes += cached.size;
    while (
        completedBlobByUrl.size > MAX_COMPLETED_BLOB_CACHE ||
        totalBytes > MAX_COMPLETED_BLOB_BYTES
    ) {
        const first = completedBlobByUrl.keys().next().value;
        if (!first) break;
        const removed = completedBlobByUrl.get(first);
        completedBlobByUrl.delete(first);
        totalBytes = Math.max(0, totalBytes - (removed?.size || 0));
    }
    return blob;
}

export function peekSessionDownloadedBlob(url: string): Blob | null {
    const key = normalizeDownloadUrlKey(url);
    if (!key) return null;
    const hit = completedBlobByUrl.get(key);
    return hit?.size ? hit : null;
}

/** 内存压力/项目切换时释放下载层持有的 Blob 副本。 */
export function clearTauriDownloadSessionCache(): { entries: number; bytes: number } {
    let bytes = 0;
    for (const blob of completedBlobByUrl.values()) bytes += blob.size;
    const entries = completedBlobByUrl.size;
    completedBlobByUrl.clear();
    return { entries, bytes };
}

/** 内存审计：会话下载 Blob 缓存体积 */
export function getTauriDownloadCacheAudit(): { entries: number; bytes: number } {
    let bytes = 0;
    for (const blob of completedBlobByUrl.values()) bytes += blob.size;
    return { entries: completedBlobByUrl.size, bytes };
}

/**
 * 检测是否在 Tauri 环境中（含打包后仅注入 __TAURI_INTERNALS__ 的情况）
 */
function isTauriEnvironment(): boolean {
    if (typeof window === 'undefined') return false;
    return !!(window as unknown as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }).__TAURI__ ||
           !!(window as unknown as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
}

/**
 * 使用 Tauri 后端下载文件（绕过 CORS）
 * @param url - 要下载的 URL
 * @returns Promise<Blob> - 下载的文件 Blob
 */
async function downloadViaTauri(url: string): Promise<Blob> {
    try {
        const raw = await invoke<unknown>('download_file_bypass_cors', { url });
        const uint8Array = coerceDownloadBytes(raw);
        if (!uint8Array.length) throw new Error('Empty download');
        return bytesToBlob(uint8Array);
    } catch (error) {
        throw error;
    }
}

function coerceDownloadBytes(raw: unknown): Uint8Array {
    if (raw instanceof Uint8Array) return raw;
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (raw && typeof raw === 'object') {
        const maybe = raw as { type?: string; data?: number[] };
        if (maybe.type === 'Buffer' && Array.isArray(maybe.data)) {
            return Uint8Array.from(maybe.data);
        }
    }
    if (Array.isArray(raw)) return Uint8Array.from(raw as number[]);
    throw new Error('Invalid download response');
}

/**
 * Vite 开发环境：同源 /api/image-proxy 绕过 OSS 等无 CORS 头的直链（vite.config imageProxyPlugin）
 */
async function downloadViaDevImageProxy(url: string, timeout: number): Promise<Blob> {
    if (!import.meta.env.DEV || typeof window === 'undefined') {
        throw new Error('Dev image-proxy unavailable');
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    try {
        const proxyPath = `/api/image-proxy?url=${encodeURIComponent(url)}`;
        const response = await fetch(proxyPath, {
            credentials: 'same-origin',
            signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!response.ok) {
            if (response.status === 404) {
                markHistoryOssPublicUrlMissing(url);
            }
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        return await response.blob();
    } catch (error) {
        clearTimeout(timeoutId);
        throw error;
    }
}

/**
 * 下载文件（优先使用 Tauri，失败时降级到浏览器 fetch）
 * 【打包修复】不依赖 __TAURI__ 检测：先直接尝试 invoke，打包后即使未注入全局也能用后端下载
 * 【开发修复】Vite dev 下在浏览器 fetch 前走同源 /api/image-proxy，避免 OSS CORS 控制台报错
 * @param url - 要下载的 URL
 * @param timeout - 超时时间（毫秒），默认 60 秒
 * @returns Promise<Blob> - 下载的文件 Blob
 */
async function downloadWithFallbackInner(
    url: string,
    timeout: number,
    cacheResult: boolean,
): Promise<Blob> {
    if (isHistoryOssPublicUrlKnownMissing(url)) {
        throw new Error('HTTP 404: OSS object known missing');
    }

    // convertFileSrc 产生的 asset 协议 URL 不是公网 HTTP，禁止走 reqwest / 代理下载
    if (
        url.startsWith('asset:') ||
        /^https?:\/\/asset\.localhost\b/i.test(url) ||
        /^https?:\/\/asset\.tauri\.localhost\b/i.test(url)
    ) {
        throw new Error('asset protocol URL cannot be downloaded via HTTP; use local file read instead');
    }

    const cached = cacheResult ? peekSessionDownloadedBlob(url) : null;
    if (cached) return cached;

    const isHttpUrl = url.startsWith('http://') || url.startsWith('https://');

    // 对 http(s) URL 先尝试 Tauri 后端（打包后可能无 __TAURI__ 全局，直接 try 更可靠）
    if (isHttpUrl) {
        try {
            const blob = await downloadViaTauri(url);
            return cacheResult ? finalizeDownloadBlob(url, blob) : blob;
        } catch (e) {
            if (isHistoryOssNotFoundError(e)) {
                markHistoryOssPublicUrlMissing(url);
                throw e;
            }
            // 非 404 的 Tauri 失败，继续走 dev 代理 / fetch
        }
    }

    // 纯浏览器 dev：同源代理绕过 CORS（localhost:5173 → OSS 无 Access-Control-Allow-Origin）。
    // Tauri dev 不走这里：它与 exe 一样要求走后端下载，避免 dev 能下、打包后不能下。
    if (isHttpUrl && import.meta.env.DEV && !isTauriEnvironment()) {
        try {
            const blob = await downloadViaDevImageProxy(url, timeout);
            return cacheResult ? finalizeDownloadBlob(url, blob) : blob;
        } catch (e) {
            if (isHistoryOssNotFoundError(e)) {
                markHistoryOssPublicUrlMissing(url);
                throw e;
            }
            // 代理失败，继续走浏览器 fetch
        }
    }

    // POS 私有桶没有 CORS。桌面端下载失败后不要再让浏览器 fetch，否则控制台只剩跨域红字。
    if (isPosHostedHttpUrl(url)) {
        throw new Error('POS 图片需由桌面端读取');
    }

    // 纯浏览器 dev：OSS / 火山 TOS 公网直链浏览器 cors fetch 必失败且刷屏，不再降级尝试
    if (import.meta.env.DEV && !isTauriEnvironment() && (/aliyuncs\.com/i.test(url) || isVolcengineTosObjectUrl(url))) {
        throw new Error('CORS-opaque CDN direct fetch skipped in dev (image-proxy unavailable)');
    }

    // 使用浏览器 fetch
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
        const response = await fetch(url, {
            mode: 'cors',
            signal: controller.signal,
            credentials: 'omit',
            cache: 'default'
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
            if (response.status === 404) {
                markHistoryOssPublicUrlMissing(url);
            }
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const blob = await response.blob();
        return cacheResult ? rememberCompletedBlob(url, blob) : blob;
    } catch (error) {
        clearTimeout(timeoutId);
        throw error;
    }
}

function finalizeDownloadBlob(url: string, blob: Blob): Blob {
    return rememberCompletedBlob(url, blob);
}

export async function downloadWithFallback(
    url: string,
    timeout: number = 60000,
    options?: { cacheResult?: boolean },
): Promise<Blob> {
    const key = String(url || '').trim();
    if (!key) {
        throw new Error('Empty download URL');
    }

    const isHttpUrl = key.startsWith('http://') || key.startsWith('https://');
    const dedupeKey = isHttpUrl ? normalizeDownloadUrlKey(key) || key : key;

    // 视频整文件进会话 Blob 缓存会把 JS 堆顶上去；默认不缓存 mp4/webm
    const looksLikeVideo =
        /\.(mp4|webm|mov|m4v|mkv)(\?|#|$)/i.test(key) || /\/video\//i.test(key);
    const looksLikeStreamingAudio = /audiopipe\.suno\.ai/i.test(key);
    const cacheResult =
        options?.cacheResult !== false && !looksLikeVideo && !looksLikeStreamingAudio;
    const sessionHit = isHttpUrl && cacheResult ? peekSessionDownloadedBlob(key) : null;
    if (sessionHit) return sessionHit;

    if (!isHttpUrl) {
        return downloadWithFallbackInner(key, timeout, cacheResult);
    }

    const existing = inflightByUrl.get(dedupeKey);
    if (existing) return existing;

    const task = downloadWithFallbackInner(key, timeout, cacheResult);
    inflightByUrl.set(dedupeKey, task);
    try {
        return await task;
    } finally {
        if (inflightByUrl.get(dedupeKey) === task) {
            inflightByUrl.delete(dedupeKey);
        }
    }
}
