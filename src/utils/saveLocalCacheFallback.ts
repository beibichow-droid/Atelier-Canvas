/**
 * 项目保存兜底：当 `convertUrlsToDataURLs` fetch 失败、即将写 N/A 占位前，
 * 尝试从「本地资源缓存目录 + IndexedDB」捞回原图，避免老项目越保存越烂。
 *
 * 触发场景：
 *   - 上一进程残留的 `blob:tauri://...` 已死链
 *   - 远程 OSS 图临时网络抖动
 *   - 失效的 OSS 链接（早期上传的图片，远端已失效但本地缓存还在）
 *
 * 使用方式：保存项目时把 `createSaveLocalCacheFallback()` 返回的回调透传给
 * `convertUrlsToDataURLs(..., { localCacheFallback })`。
 *
 * 命中策略（按 URL 类型分流）：
 *   blob:                → `displayUrlToAssetId` 反查 → assetStore / localCacheManager
 *   http(s)://           → `localCacheManager.manifest.assets[*].remoteUrl` 精确匹配
 *   其它（file:/路径等）→ 跳过，由 placeholder/keep 处理
 */
import { assetStore } from './assetStore';
import { getAssetIdForDisplayBlobUrl } from './helpers';
import { resolveAssetIdToDataUrl } from './projectLocalAssetResolve';

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function readAssetBlob(assetId: string): Promise<Blob | null> {
  const id = (assetId || '').trim();
  if (!id) return null;
  // 优先磁盘缓存目录（Tauri 大概率走这条），失败回退 IndexedDB
  try {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.ensureRestored();
    if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
      const r = await localCacheManager.readAsset(id);
      if (r?.blob && r.blob.size > 0) return r.blob;
    }
  } catch {
    /* ignore，继续 IDB */
  }
  try {
    await assetStore.init();
    const b = await assetStore.getAssetBlob(id);
    if (b && b.size > 0) return b;
  } catch {
    /* ignore */
  }
  return null;
}

async function findAssetIdByRemoteUrl(remoteUrl: string): Promise<string | null> {
  try {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.ensureRestored();
    if (!localCacheManager.isAvailable()) return null;
    const manifest = localCacheManager.getManifest();
    if (!manifest?.assets) return null;
    for (const [id, entry] of Object.entries(manifest.assets)) {
      if ((entry as { remoteUrl?: string }).remoteUrl === remoteUrl) return id;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * 创建一个保存项目用的本地缓存兜底回调。
 * 命中即返回 dataURL，让 `urlToDataURL` 不要写 N/A。
 */
export function createSaveLocalCacheFallback(): (failedUrl: string) => Promise<string | null> {
  return async (failedUrl: string): Promise<string | null> => {
    if (!failedUrl) return null;
    try {
      let assetId: string | null = null;

      if (failedUrl.startsWith('blob:')) {
        assetId = getAssetIdForDisplayBlobUrl(failedUrl);
      } else if (failedUrl.startsWith('http://') || failedUrl.startsWith('https://')) {
        assetId = await findAssetIdByRemoteUrl(failedUrl);
      } else {
        return null;
      }

      if (!assetId) return null;
      const data = await resolveAssetIdToDataUrl(assetId);
      if (data) return data;

      const blob = await readAssetBlob(assetId);
      if (!blob) return null;

      const dataUrl = await blobToDataUrl(blob);
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
        return dataUrl;
      }
    } catch {
      /* ignore，让上层走 placeholder */
    }
    return null;
  };
}
