import { sanitizeDownloadFileName } from './downloadFileName';
import { isTauriEnvironment } from './tauriProxy';
import { downloadWithFallback } from './tauriDownloader';
import { isTauriAssetProtocolUrl } from './canvasStorageMode';

const MIME_EXT: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/wav': '.wav',
};

export function getDownloadFolderHint(): string {
    const customDir =
        typeof window !== 'undefined'
            ? localStorage.getItem('qiaodoumayi_download_directory')?.trim()
            : '';
    if (customDir) return `已保存到「${customDir}」`;

    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
    if (userAgent.includes('win')) return '已保存到「文档\\Qiaodoumayi_Media」';
    if (userAgent.includes('mac')) return '已保存到「文稿/Qiaodoumayi_Media」';
    if (userAgent.includes('linux')) return '已保存到「Documents/Qiaodoumayi_Media」';
    return '已保存到浏览器默认下载文件夹';
}

function ensureDownloadExtension(
    filename: string,
    blob: Blob | null,
    type: 'image' | 'video' | 'audio',
): string {
    const safe = sanitizeDownloadFileName(filename);
    if (/\.[a-zA-Z0-9]{2,5}$/.test(safe)) return safe;
    const fromMime = blob ? MIME_EXT[(blob.type || '').toLowerCase()] : undefined;
    if (fromMime) return `${safe}${fromMime}`;
    const defaults = { image: '.png', video: '.mp4', audio: '.mp3' };
    return `${safe}${defaults[type]}`;
}

/** 从 convertFileSrc / asset.localhost URL 还原本机绝对路径 */
export function absolutePathFromTauriAssetUrl(url: string): string | null {
    const raw = String(url || '').trim();
    if (!raw || !isTauriAssetProtocolUrl(raw)) return null;
    try {
        if (raw.startsWith('asset:')) {
            // asset://localhost/C:/... 或 asset://path/...
            const withoutScheme = raw.replace(/^asset:\/\//i, '');
            const slash = withoutScheme.indexOf('/');
            const pathPart = slash >= 0 ? withoutScheme.slice(slash) : withoutScheme;
            let path = decodeURIComponent(pathPart).replace(/\\/g, '/');
            if (path.startsWith('/') && /^\/[A-Za-z]:/.test(path)) path = path.slice(1);
            return path || null;
        }
        const u = new URL(raw);
        let path = decodeURIComponent(u.pathname || '').replace(/\\/g, '/');
        // Windows: /C:/Users/... → C:/Users/...（反斜杠编码先归一，否则盘符匹配失败、直拷落空）
        if (path.startsWith('/') && /^\/[A-Za-z]:/.test(path)) path = path.slice(1);
        if (!path) return null;
        return path;
    } catch {
        return null;
    }
}

async function resolveDownloadDirectory(): Promise<string> {
    const { join, documentDir } = await import('@tauri-apps/api/path');
    const { mkdir, exists } = await import('@tauri-apps/plugin-fs');
    const saved =
        typeof window !== 'undefined'
            ? localStorage.getItem('qiaodoumayi_download_directory')?.trim() || ''
            : '';
    const isAbsolute =
        !!saved &&
        (saved.startsWith('/') || /^[A-Za-z]:[/\\]/.test(saved) || saved.startsWith('\\\\'));
    let folderPath: string;
    if (isAbsolute) {
        folderPath = saved;
    } else {
        const docDir = await documentDir();
        folderPath = await join(docDir, saved || 'Qiaodoumayi_Media');
    }
    // A configured destination must not silently fall back to a different folder.
    if (!(await exists(folderPath))) await mkdir(folderPath, { recursive: true });
    return folderPath;
}

/** 原子占用文件名，连续点击或多个灯箱同时下载也不能覆盖已有文件。 */
async function saveToAvailableDownloadPath(
    filename: string,
    save: (path: string) => Promise<void>,
): Promise<{ path: string; filename: string; folder: string }> {
    const { join } = await import('@tauri-apps/api/path');
    const { writeFile, exists, remove } = await import('@tauri-apps/plugin-fs');
    const folder = await resolveDownloadDirectory();
    const safeName = sanitizeDownloadFileName(filename);
    const dot = safeName.lastIndexOf('.');
    const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
    const ext = dot > 0 ? safeName.slice(dot) : '';
    for (let index = 0; ; index++) {
        const name = index ? `${stem} (${index})${ext}` : safeName;
        const path = await join(folder, name);
        try {
            await writeFile(path, new Uint8Array(), { createNew: true });
        } catch (error) {
            if (await exists(path)) continue;
            throw error;
        }
        try {
            await save(path);
            return { path, filename: name, folder };
        } catch (error) {
            await remove(path).catch(() => {});
            throw error;
        }
    }
}

/** 本地缓存：磁盘直拷到下载目录，避免整段 mp4 进 JS 堆 */
async function copyLocalFileToDownloadFolder(
    absoluteSourcePath: string,
    filename: string,
    type: 'image' | 'video' | 'audio',
): Promise<{ path: string; filename: string; folder: string }> {
    const { copyFile, exists } = await import('@tauri-apps/plugin-fs');
    const src = String(absoluteSourcePath || '').trim();
    if (!src) throw new Error('本地文件路径为空');
    if (!(await exists(src))) throw new Error('本地文件不存在');
    const safeName = ensureDownloadExtension(filename, null, type);
    return saveToAvailableDownloadPath(safeName, dest => copyFile(src, dest));
}

/** 从 local-asset:// 句柄解析 assetId */
export function parseLocalAssetIdFromUrl(url: string | undefined | null): string | null {
    const raw = String(url || '').trim();
    if (!raw.startsWith('local-asset://')) return null;
    const idPart = raw.slice('local-asset://'.length).trim();
    if (!idPart) return null;
    try {
        return decodeURIComponent(idPart) || null;
    } catch {
        return idPart || null;
    }
}

/** 路径 / URL 是否指向本地缓存 thumbnails/ 派生图（画布展示用，不可当原图下载） */
export function isLocalCacheThumbnailPathOrUrl(pathOrUrl: string | undefined | null): boolean {
    const raw = String(pathOrUrl || '').trim();
    if (!raw) return false;
    const n = raw.replace(/\\/g, '/').toLowerCase();
    if (n.includes('/thumbnails/')) return true;
    if (/(?:^|\/)thumbnails\//.test(n)) return true;
    return false;
}

function isLikelyRelatedDownloadAsset(
    taskId: string,
    assetId: string,
    fileName: string | undefined,
): boolean {
    if (assetId === taskId || assetId.startsWith(`${taskId}_`)) return true;
    if (!fileName) return false;
    const norm = fileName.replace(/\\/g, '/').toLowerCase();
    const id = taskId.toLowerCase();
    const head = id.slice(0, Math.min(8, id.length));
    const tail = id.slice(Math.max(0, id.length - 6));
    return Boolean((head && norm.includes(head)) || (tail && norm.includes(tail)));
}

/**
 * 解析本地缓存「原图/原视频」绝对路径：优先 assetId → images|local|videos，
 * 禁止把 content 上的 preview convertFileSrc（thumbnails/）当成下载源。
 */
async function resolveLocalOriginalAbsolutePathForDownload(
    assetIdHint: string,
    mediaUrl: string,
): Promise<string | null> {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const { isThumbnailAssetId } = await import('./historyLocalAssetResolve');
    await localCacheManager.ensureRestored();
    if (!localCacheManager.isAvailable()) {
        const fromUrlOnly = absolutePathFromTauriAssetUrl(mediaUrl);
        return fromUrlOnly && !isLocalCacheThumbnailPathOrUrl(fromUrlOnly) ? fromUrlOnly : null;
    }

    let assetId = String(assetIdHint || '').trim() || parseLocalAssetIdFromUrl(mediaUrl) || '';
    // preview_<originalId> → 原图 id
    if (assetId && isThumbnailAssetId(assetId) && assetId.startsWith('preview_')) {
        const stripped = assetId.slice('preview_'.length).trim();
        if (stripped && localCacheManager.hasAsset(stripped)) {
            assetId = stripped;
        }
    }

    const pickPathIfOriginal = async (id: string): Promise<string | null> => {
        if (!id || !localCacheManager.hasAsset(id)) return null;
        if (isThumbnailAssetId(id)) return null;
        const meta = localCacheManager.getAssetManifestMeta(id);
        if (isLocalCacheThumbnailPathOrUrl(meta?.fileName)) return null;
        const abs = await localCacheManager.getAssetSourcePath(id);
        if (!abs || isLocalCacheThumbnailPathOrUrl(abs)) return null;
        return abs;
    };

    if (assetId) {
        const direct = await pickPathIfOriginal(assetId);
        if (direct) return direct;

        // manifest 主 id 误指缩略图时：同任务在 images/local/videos 下找体积最大者
        type Cand = { key: string; sizeHint: number };
        const candidates: Cand[] = [];
        for (const key of localCacheManager.getCachedAssetIds()) {
            if (isThumbnailAssetId(key)) continue;
            const meta = localCacheManager.getAssetManifestMeta(key);
            if (!isLikelyRelatedDownloadAsset(assetId, key, meta?.fileName)) continue;
            if (isLocalCacheThumbnailPathOrUrl(meta?.fileName)) continue;
            const norm = (meta?.fileName || '').replace(/\\/g, '/');
            if (
                norm &&
                !norm.startsWith('images/') &&
                !norm.startsWith('local/') &&
                !norm.startsWith('videos/') &&
                !norm.startsWith('audio/')
            ) {
                continue;
            }
            candidates.push({ key, sizeHint: Number(meta?.size || 0) });
        }
        candidates.sort((a, b) => b.sizeHint - a.sizeHint);
        for (const cand of candidates.slice(0, 6)) {
            const abs = await pickPathIfOriginal(cand.key);
            if (abs) return abs;
        }
    }

    // 展示 URL 仅在非 thumbnails/ 时可用（避免即梦超清 content=preview 直拷缩略图）
    const fromUrl = absolutePathFromTauriAssetUrl(mediaUrl);
    if (fromUrl && !isLocalCacheThumbnailPathOrUrl(fromUrl)) {
        return fromUrl;
    }
    return null;
}

/**
 * 本地缓存 / asset.localhost：优先磁盘直拷到用户下载目录。
 * 成功返回路径；无法直拷时返回 null（调用方再走 Blob / 网络）。
 * 供灯箱下载与画布节点批量下载共用，避免整段视频进 JS 堆。
 */
export async function tryCopyLocalAssetToUserDownloadFolder(opts: {
    url?: string;
    assetId?: string | null;
    filename: string;
    type: 'image' | 'video' | 'audio';
}): Promise<{ path: string; filename: string; folder: string } | null> {
    if (!isTauriEnvironment()) return null;

    const mediaUrl = String(opts.url || '').trim();
    const assetId = String(opts.assetId || '').trim() || parseLocalAssetIdFromUrl(mediaUrl) || '';

    let abs: string | null = null;
    try {
        abs = await resolveLocalOriginalAbsolutePathForDownload(assetId, mediaUrl);
    } catch {
        abs = null;
    }

    if (!abs) return null;

    try {
        return await copyLocalFileToDownloadFolder(abs, opts.filename, opts.type);
    } catch (copyErr) {
        console.warn('[Download] 本地直拷失败，将回退 Blob 通道:', copyErr);
        return null;
    }
}

/**
 * 公网 http(s) 可交给 Rust 下到用户目录。
 * asset.localhost 是 WebView 自定义协议，Rust 访问不到；非 mp3 音频还要在页面里转码。
 */
export function canSaveUserDownloadOffThread(
    url: string,
    type: 'image' | 'video' | 'audio',
): boolean {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u) || isTauriAssetProtocolUrl(u)) return false;
    if (type === 'audio') return /\.mp3(\?|$)/i.test((u.split('?')[0] || ''));
    return true;
}

/**
 * 远程文件由 Rust 下载并写进用户目录，字节不进 WebView。
 * 非 Tauri 返回 null，调用方再走原来的 Blob 通道。
 */
export async function trySaveHttpUrlToUserDownloadFolder(
    url: string,
    filename: string,
): Promise<{ path: string; filename: string; folder: string; bytes: number } | null> {
    if (!isTauriEnvironment()) return null;
    const remote = String(url || '').trim();
    if (!/^https?:\/\//i.test(remote) || isTauriAssetProtocolUrl(remote)) return null;

    const safeName = sanitizeDownloadFileName(filename);
    const { invoke } = await import('@tauri-apps/api/core');
    try {
        let bytes = 0;
        const target = await saveToAvailableDownloadPath(safeName, async dest => {
            const result = await invoke<{
                succeeded: Array<{ url: string; path: string; bytes: number }>;
                failed: Array<{ url: string; error: string }>;
            }>('download_url_to_file_batch', {
                args: { items: [{ url: remote, path: dest }], concurrency: 1 },
            });
            const saved = result?.succeeded?.find((item) => item.path === dest || item.url === remote);
            if (!saved || saved.bytes <= 0) throw new Error(result?.failed?.[0]?.error || '下载失败');
            bytes = saved.bytes;
        });
        return { ...target, bytes };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/unknown command|command .+ not found|not allowed/i.test(message)) return null;
        throw error instanceof Error ? error : new Error(message);
    }
}

async function fetchLightboxBlob(url: string, type: 'image' | 'video' | 'audio'): Promise<Blob> {
    if (url.startsWith('blob:') || url.startsWith('data:')) {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('读取本地资源失败');
        return res.blob();
    }
    // asset.localhost：WebView 可读盘；禁止走 downloadWithFallback（会抛 asset protocol 错误）
    if (isTauriAssetProtocolUrl(url)) {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`本地资源读取失败 HTTP ${res.status}`);
        return res.blob();
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
        const timeout = type === 'video' || type === 'audio' ? 120000 : 60000;
        return downloadWithFallback(url, timeout);
    }
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
}

export type LightboxDownloadResult =
    | { ok: true; path?: string; hint: string; filename: string }
    | { ok: false; error: string };

/** Generated files already have bytes; save without restoring or resolving the asset cache. */
export async function downloadBlobToUserFolder(blob: Blob, filename: string, type: 'image' | 'video' | 'audio'): Promise<LightboxDownloadResult> {
    try {
        if (!blob.size) throw new Error('文件为空');
        const safeName = ensureDownloadExtension(filename, blob, type);
        if (isTauriEnvironment()) {
            const { writeFile } = await import('@tauri-apps/plugin-fs');
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const saved = await saveToAvailableDownloadPath(safeName, path => writeFile(path, bytes));
            return { ok: true, path: saved.path, hint: `已保存到「${saved.folder}」`, filename: saved.filename };
        }
        triggerBrowserDownload(blob, safeName);
        return { ok: true, hint: '已交给浏览器下载', filename: safeName };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) || '下载失败' };
    }
}

export async function downloadLightboxToUserFolder(
    url: string,
    filename: string,
    type: 'image' | 'video' | 'audio',
    opts?: { assetId?: string | null },
): Promise<LightboxDownloadResult> {
    try {
        const mediaUrl = String(url || '').trim();
        if (!mediaUrl) throw new Error('没有可下载的地址');

        if (isTauriEnvironment()) {
            // 1) 本地缓存：优先磁盘直拷原图（不经 HTTP / 不整段进堆；跳过 thumbnails/）
            const copied = await tryCopyLocalAssetToUserDownloadFolder({
                url: mediaUrl,
                assetId: opts?.assetId,
                filename,
                type,
            });
            if (copied) {
                return {
                    ok: true,
                    path: copied.path,
                    hint: `已保存到「${copied.folder}」`,
                    filename: copied.filename,
                };
            }
        }

        if (type === 'video' && canSaveUserDownloadOffThread(mediaUrl, type)) {
            const saved = await trySaveHttpUrlToUserDownloadFolder(
                mediaUrl, ensureDownloadExtension(filename, null, type),
            );
            if (saved) {
                return { ok: true, path: saved.path, hint: `已保存到「${saved.folder}」`, filename: saved.filename };
            }
        }

        // 2) 直拷未命中：按 assetId 读原图 Blob（禁止把 preview WebP 当下载结果）
        let blob: Blob | null = null;
        const assetId = String(opts?.assetId || '').trim() || parseLocalAssetIdFromUrl(mediaUrl) || '';
        if (assetId && type === 'image') {
            try {
                const { readLocalOriginalAssetBlob } = await import('./historyLocalAssetResolve');
                blob = await readLocalOriginalAssetBlob(assetId, undefined, {
                    allowPreviewFallback: false,
                });
            } catch {
                blob = null;
            }
        }
        if (!blob) {
            // 展示 URL 若是 thumbnails/，不要再 fetch 缩略图冒充成功
            if (isLocalCacheThumbnailPathOrUrl(mediaUrl)) {
                throw new Error('本地原图不可用，请重试或检查资源缓存目录');
            }
            blob = await fetchLightboxBlob(mediaUrl, type);
        }
        return downloadBlobToUserFolder(blob, filename, type);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: message || '下载失败' };
    }
}
