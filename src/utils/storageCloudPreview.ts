import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { getMediaHostingProvider, loadMediaHostingOssConfig, normalizeQiniuRegion } from './mediaHostingOss';
import { isStorageScanCurrent, type StorageEntry, type StorageScan } from './storageManagement';
import { GenerationResultIoGate } from './generationResultIoGate';

export function storageMediaKind(path: string): 'image' | 'video' | 'audio' | null {
    if (/\.(png|jpe?g|webp|gif|bmp|avif|tiff?|ico)$/i.test(path)) return 'image';
    if (/\.(mp4|webm|mov|m4v|mkv)$/i.test(path)) return 'video';
    if (/\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(path)) return 'audio';
    return null;
}

const stem = (path: string) => path.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/^(thumb_|preview_)/, '').replace(/(-list|_thumbnail|_preview)(?:_\d+)?$/, '');
export function storagePreviewIndex(entries: StorageEntry[]): Map<string, StorageEntry | null> {
    const result = new Map<string, StorageEntry | null>();
    for (const entry of entries) if (storageMediaKind(entry.path) === 'image' && /(^|\/)(thumbnails|previews)\//i.test(entry.path)) {
        const key = stem(entry.path);
        result.set(key, result.has(key) ? null : entry);
    }
    return result;
}
export function storagePreviewEntry(entry: StorageEntry, index: Map<string, StorageEntry | null>): StorageEntry | null {
    return index.get(stem(entry.path)) || (storageMediaKind(entry.path) === 'image' ? entry : null);
}

// 小封面并行读取；大图与视频截帧单独限流，避免慢任务堵住图片首屏。
const smallPreviews = new GenerationResultIoGate({ maxConcurrent: 6, minStartGapMs: 0 });
const heavyPreviews = new GenerationResultIoGate({ maxConcurrent: 2, minStartGapMs: 0 });
const previews = new Map<string, { url: string; expires: number }>();
type PreviewJob = { promise: Promise<string>; controller: AbortController; users: number; started: boolean };
const pending = new Map<string, PreviewJob>();
// 同时限制条数及 UTF-16 长度，缓存最多约 32 MB；不写磁盘或持久化密钥。
const MAX_CACHE_UNITS = 16 * 1024 * 1024;
let cacheUnits = 0;
let cacheEpoch = 0;
function forget(key: string) {
    const previous = previews.get(key);
    if (previous) cacheUnits -= key.length + previous.url.length;
    previews.delete(key);
}
function remember(key: string, url: string) {
    forget(key);
    previews.set(key, { url, expires: Date.now() + 10 * 60 * 1000 });
    cacheUnits += key.length + url.length;
    while (previews.size > 256 || cacheUnits > MAX_CACHE_UNITS) forget(previews.keys().next().value!);
}
export function clearStorageMediaPreviews() {
    cacheEpoch++; previews.clear(); cacheUnits = 0;
    pending.forEach(job => job.controller.abort()); pending.clear();
}

function requestCloudFile(entry: StorageEntry, options: { poster?: boolean; original?: boolean }) {
    const cfg = loadMediaHostingOssConfig();
    return invoke<string>('storage_cloud_preview', { key: entry.path, domain: cfg.qiniuDomain || '', ...options, args: {
        provider: getMediaHostingProvider(cfg), endpoint: getMediaHostingProvider(cfg) === 'qiniu' ? normalizeQiniuRegion(cfg.endpoint) : cfg.endpoint,
        bucket: cfg.bucket.trim(), accessKeyId: cfg.accessKeyId.trim(), accessKeySecret: cfg.accessKeySecret.trim(), prefix: '', marker: '',
    } });
}

/** 原文件使用独立地址，不能把列表的小图当作原图预览或下载。 */
export async function loadStorageMediaSource(scan: StorageScan, entry: StorageEntry): Promise<string> {
    if (!await isStorageScanCurrent(scan)) throw new Error('存储配置已变化，请重新扫描。');
    if (scan.area === 'local') return convertFileSrc(`${scan.root.replace(/[/\\]+$/, '')}/${entry.path}`);
    return requestCloudFile(entry, { original: true });
}

export function loadStorageMediaPreview(scan: StorageScan, entry: StorageEntry, poster = false, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const key = JSON.stringify([scan.area, scan.root, scan.scope, entry.path, entry.etag, entry.modified, entry.size, poster]);
    const cached = previews.get(key);
    if (cached && cached.expires > Date.now()) {
        previews.delete(key); previews.set(key, cached);
        return Promise.resolve(cached.url);
    }
    if (cached) forget(key);
    let job = pending.get(key);
    if (!job) {
        const created: PreviewJob = { promise: Promise.resolve(''), controller: new AbortController(), users: 0, started: false };
        const epoch = cacheEpoch;
        const kind = storageMediaKind(entry.path);
        const gate = (poster && kind === 'video') || (kind === 'image' && entry.size > 1024 * 1024) ? heavyPreviews : smallPreviews;
        created.promise = gate.run(async () => {
            created.started = true;
            if (!await isStorageScanCurrent(scan)) throw new Error('存储配置已变化，请重新扫描。');
            created.controller.signal.throwIfAborted();
            if (scan.area === 'local') {
                if (!poster && kind !== 'image') return convertFileSrc(`${scan.root.replace(/[/\\]+$/, '')}/${entry.path}`);
                return invoke<string>('storage_local_preview', { path: scan.root, file: { path: entry.path, size: entry.size, modified: entry.modified } });
            }
            return requestCloudFile(entry, { poster });
        }, created.controller.signal).then(url => {
            if (epoch === cacheEpoch) remember(key, url);
            return url;
        }).finally(() => { if (pending.get(key) === created) pending.delete(key); });
        job = created; pending.set(key, job);
    }
    const shared = job;
    shared.users++;
    return new Promise<string>((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
            if (settled) return false;
            settled = true; shared.users--; signal?.removeEventListener('abort', abort);
            return true;
        };
        const abort = () => {
            if (!cleanup()) return;
            reject(signal?.reason);
            if (!shared.users && !shared.started) {
                if (pending.get(key) === shared) pending.delete(key);
                shared.controller.abort();
            }
        };
        signal?.addEventListener('abort', abort, { once: true });
        shared.promise.then(url => { if (cleanup()) resolve(url); }, failure => { if (cleanup()) reject(failure); });
    });
}
