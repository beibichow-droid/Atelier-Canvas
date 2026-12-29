import { isRemoteHttpUrl } from './canvasStorageMode';
import { isTauriEnvironment } from './tauriProxy';

const pending = new Map<string, Promise<string>>();

/** Drawing needs a same-origin source even when the remote video can play without CORS. */
export function resolveVideoFrameSource(url: string): Promise<string> {
    if (!isRemoteHttpUrl(url) || !isTauriEnvironment()) return Promise.resolve(url);
    const existing = pending.get(url);
    if (existing) return existing;
    const request = (async () => {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        const { invoke } = await import('@tauri-apps/api/core');
        const { exists } = await import('@tauri-apps/plugin-fs');
        await localCacheManager.ensureRestored();
        const cacheRoot = localCacheManager.getDirectoryPathTauri();
        if (!cacheRoot) throw new Error('请先选择本地缓存目录后再截帧');
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
        const assetId = `video_frame_source_${Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')}`;
        const path = await localCacheManager.getAssetSourcePath(assetId);
        if (!path || !await exists(path)) {
            const meta = await invoke<{ relativePath: string; absolutePath: string; mimeType: string; size: number }>('download_url_to_local_asset', {
                args: { url, assetId, cacheRoot, subdir: 'videos' },
            });
            if (!await localCacheManager.registerExistingAsset({ assetId, ...meta })) throw new Error('截帧源视频登记失败');
        }
        const source = await localCacheManager.getConvertFileSrcForAsset(assetId);
        if (!source) throw new Error('无法读取截帧源视频');
        return source;
    })().finally(() => pending.delete(url));
    pending.set(url, request);
    return request;
}
