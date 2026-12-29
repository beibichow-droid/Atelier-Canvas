import { invoke } from '@tauri-apps/api/core';
import { localCacheManager } from '../../../hooks/useCacheDirectory';
import { inferMimeFromPath } from '../../../utils/tauriBinaryIpc';

/** Keep desktop imports on disk; the timeline only needs a seekable asset URL. */
export async function cacheTimelineLocalFile(filePath: string, assetId: string) {
    await localCacheManager.ensureRestored();
    const root = localCacheManager.getDirectoryPathTauri();
    if (!root) return null;
    const extension = filePath.match(/\.([a-z0-9]+)$/i)?.[1] || 'mp4';
    const mimeType = ({ avif: 'image/avif', bmp: 'image/bmp' } as Record<string, string>)[extension.toLowerCase()] || inferMimeFromPath(filePath);
    const relativePath = `${mimeType.startsWith('image/') ? 'images' : 'videos'}/${assetId}.${extension}`;
    const absolutePath = `${root.replace(/[/\\]+$/, '')}/${relativePath}`;
    const copied = await invoke<{ succeeded: number; failures: string[] }>('copy_local_files_batch', {
        items: [{ src: filePath, dest: absolutePath }],
    });
    if (copied.succeeded !== 1) throw new Error(copied.failures[0] || '时间线素材落盘失败');
    const registered = await localCacheManager.registerExistingAsset({
        assetId, relativePath, absolutePath, mimeType, size: 0,
    });
    if (!registered) throw new Error('时间线素材登记失败');
    const url = await localCacheManager.getConvertFileSrcForAsset(assetId);
    if (!url) throw new Error('无法读取已落盘的时间线素材');
    return { url, localFilePath: absolutePath, mimeType };
}
