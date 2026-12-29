/**
 * 展示级图片解码 — 大图（尤其 4K base64 dataURL）不再直接在节点 <img> 里全尺寸解析+解码。
 *
 * 复用缩略图 Worker（OffscreenCanvas + createImageBitmap，主线程零解码），
 * 把展示用预览压到 maxSize 上限（默认 1600px）后再交给 <img> 显示：
 *  - dataURL 的 base64 解析、4K 全尺寸解码都在 Worker 内完成；
 *  - 节点预览只承载 ≤1600px 的小图，浏览器解码/光栅成本大幅下降；
 *  - 原图 URL 仍保留（data-oss-thumb-base / lightbox 等使用），不影响全尺寸查看。
 */
import { useEffect, useState } from 'react';
import ThumbnailWorker from '../workers/thumbnailWorker.ts?worker&inline';

const DEFAULT_MAX_SIZE = 1600;
const DEFAULT_QUALITY = 0.82;
/** 并发解码上限：避免任务完成瞬间多个 4K 图同时挤占 Worker 与内存 */
const CONCURRENCY = 2;
/** 内存 LRU 上限：展示级解码结果缓存条数 */
const CACHE_MAX = 96;
/** 内存 LRU 上限（UTF-16 单元数）：原图 key 与预览 value 一起计量，避免小预览钉住巨型原图。 */
const CACHE_MAX_LENGTH_UNITS = 64 * 1024 * 1024;
let cacheLengthUnits = 0;
let cacheEpoch = 0;
/** 超过此字符长度的 dataURL 视为「重图」（约 110KB+ 二进制），走 Worker 解码 */
export const HEAVY_DATA_URL_LENGTH = 150_000;

type Pending = { resolve: (value: string) => void; reject: (error: Error) => void };

const pendingById = new Map<string, Pending>();
const inFlight = new Map<string, Promise<string>>();
const cache = new Map<string, string>();
const queue: Array<{ run: () => void; reject: (error: Error) => void }> = [];
let activeCount = 0;
let seq = 0;
let worker: Worker | null = null;

function getWorker(): Worker {
    if (!worker) {
        worker = new ThumbnailWorker();
        worker.onmessage = (e: MessageEvent) => {
            const msg = e.data as { type?: string; id?: string; thumbnailData?: string; error?: string };
            if (msg?.type !== 'result' || !msg.id) return;
            const pending = pendingById.get(msg.id);
            if (!pending) return;
            pendingById.delete(msg.id);
            activeCount -= 1;
            pumpQueue();
            if (msg.error) pending.reject(new Error(msg.error));
            else pending.resolve(msg.thumbnailData ?? '');
        };
        worker.onerror = () => {
            const all = [...pendingById.values(), ...queue.splice(0)];
            worker?.terminate();
            worker = null;
            pendingById.clear();
            activeCount = 0;
            for (const pending of all) pending.reject(new Error('display image decode worker error'));
        };
    }
    return worker;
}

function pumpQueue(): void {
    while (activeCount < CONCURRENCY && queue.length > 0) {
        queue.shift()?.run();
    }
}

function cacheGet(key: string): string | undefined {
    const value = cache.get(key);
    if (value === undefined) return undefined;
    // LRU touch
    cache.delete(key);
    cache.set(key, value);
    return value;
}

function cacheSet(key: string, value: string): void {
    const lengthUnits = key.length + value.length;
    if (!value || lengthUnits > CACHE_MAX_LENGTH_UNITS) return;
    const prev = cache.get(key);
    if (prev === value) return;
    if (prev !== undefined) cacheLengthUnits -= key.length + prev.length;
    cache.set(key, value);
    cacheLengthUnits += lengthUnits;
    // 条数与总字节双重上限：先按插入序淘汰最旧，防止解码结果长期钉住大 base64 字符串
    while ((cache.size > CACHE_MAX || cacheLengthUnits > CACHE_MAX_LENGTH_UNITS) && cache.size > 0) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        const removed = cache.get(oldest);
        if (removed !== undefined) cacheLengthUnits -= oldest.length + removed.length;
        cache.delete(oldest);
    }
}

/**
 * 请求一次 Worker 解码（createImageBitmap + OffscreenCanvas 缩放 + 编码）。
 * 同一 URL 结果带 LRU 缓存；并发超限时排队。
 */
export function decodeDisplayImageUrl(
    imageData: string,
    maxSize: number = DEFAULT_MAX_SIZE,
    quality: number = DEFAULT_QUALITY,
): Promise<string> {
    const trimmed = String(imageData || '').trim();
    if (!trimmed) return Promise.reject(new Error('empty image source'));
    const key = `${maxSize}|${quality}|${trimmed}`;
    const cached = cacheGet(key);
    if (cached) return Promise.resolve(cached);
    const existing = inFlight.get(key);
    if (existing) return existing;
    const epoch = cacheEpoch;

    const pending = new Promise<string>((resolve, reject) => {
        const run = () => {
            activeCount += 1;
            const id = `disp-${++seq}`;
            pendingById.set(id, {
                resolve: (data) => {
                    // 清理不打断正在显示的消费者，但旧任务不能重新填满已释放的缓存。
                    if (epoch === cacheEpoch) cacheSet(key, data);
                    resolve(data);
                },
                reject,
            });
            try {
                getWorker().postMessage({
                    type: 'generate',
                    id,
                    imageData: trimmed,
                    maxSize,
                    quality,
                } as never);
            } catch (error) {
                pendingById.delete(id);
                activeCount -= 1;
                pumpQueue();
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        };
        if (activeCount >= CONCURRENCY) queue.push({ run, reject });
        else run();
    }).finally(() => { inFlight.delete(key); });
    inFlight.set(key, pending);
    return pending;
}

/** 清理展示级解码缓存（内存告急 / 批量删除节点 / 深度回收时调用） */
export function clearDisplayDecodeCache(): void {
    cacheEpoch += 1;
    cache.clear();
    cacheLengthUnits = 0;
    if (activeCount === 0) {
        worker?.terminate();
        worker = null;
    }
}

/** 同步读取缓存（供 hook 在 effect 里避免已缓存结果出现一帧占位闪动） */
export function peekDisplayDecodeCache(
    imageData: string,
    maxSize: number = DEFAULT_MAX_SIZE,
    quality: number = DEFAULT_QUALITY,
): string | null {
    const trimmed = String(imageData || '').trim();
    if (!trimmed) return null;
    return cacheGet(`${maxSize}|${quality}|${trimmed}`) ?? null;
}

/** 是否为「重 dataURL」：base64 超长（大图），应避免在节点 <img> 内主线程解析 */
export function isHeavyDataUrl(src: string | null | undefined): boolean {
    const trimmed = String(src || '').trim();
    return trimmed.startsWith('data:') && trimmed.length > HEAVY_DATA_URL_LENGTH;
}

/**
 * React hook：源为重 dataURL 时，先经 Worker 解码为 ≤maxSize 的展示图。
 * 返回 { data, failed }：解码中 data=null 且 failed=false；失败时 failed=true（调用方回退原图）。
 */
export function useDecodedDisplaySrc(
    src: string | null | undefined,
    maxSize: number = DEFAULT_MAX_SIZE,
): { data: string | null; failed: boolean } {
    const [state, setState] = useState<{ data: string | null; failed: boolean }>({
        data: null,
        failed: false,
    });
    useEffect(() => {
        const trimmed = String(src || '').trim();
        if (!trimmed) {
            setState({ data: null, failed: false });
            return;
        }
        let cancelled = false;
        // 已缓存：同步命中，避免一帧占位闪动
        const cached = peekDisplayDecodeCache(trimmed, maxSize);
        if (cached) {
            setState({ data: cached, failed: false });
            return;
        }
        setState({ data: null, failed: false });
        decodeDisplayImageUrl(trimmed, maxSize, DEFAULT_QUALITY).then(
            (data) => {
                if (!cancelled) setState({ data, failed: false });
            },
            () => {
                if (!cancelled) setState({ data: null, failed: true });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [src, maxSize]);
    return state;
}
