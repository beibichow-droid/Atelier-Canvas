/**
 * 调色烘焙结果落盘：写入 assetStore + 新画布缓存/images，供灯箱/下载/重开工程使用
 */
import { generateId } from './helpers';

export function buildColorAdjustLocalAssetId(nodeId: string): string {
  const safeNode = String(nodeId).replace(/[^\w.-]+/g, '_').slice(0, 48);
  return `color_adjust_${safeNode}_${Date.now()}_${generateId().slice(0, 8)}`;
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl, { cache: 'no-store' });
  if (!res.ok) throw new Error(`读取调色结果失败: HTTP ${res.status}`);
  return res.blob();
}

export async function persistColorAdjustResultToLocalCache(
  nodeId: string,
  resultDataUrl: string,
): Promise<{ assetId: string; displayUrl: string; blob: Blob } | null> {
  if (!resultDataUrl?.startsWith('data:image')) return null;
  try {
    const blob = await dataUrlToBlob(resultDataUrl);
    if (!blob.size) return null;

    const assetId = buildColorAdjustLocalAssetId(nodeId);
    const { assetStore } = await import('./assetStore');
    const {
      registerDisplayUrlAssetId,
      resizeBlobForDisplay,
      PREVIEW_CALLBACK_MAX_DIM,
      PREVIEW_CALLBACK_QUALITY,
    } = await import('./helpers');

    await assetStore.init();
    await assetStore.saveBlobAsset(assetId, blob, 'file://color-adjust-local');

    try {
      const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
        '../hooks/useCacheDirectory'
      );
      await ensureCacheRootReadyForWrite();
      if (localCacheManager.isAvailable()) {
        await localCacheManager.saveAsset(
          assetId,
          blob,
          blob.type || 'image/png',
          'file://color-adjust-local',
        );
      }
    } catch {
      /* 落盘失败仍可用 IDB / content_ref */
    }

    const displayBlob = await resizeBlobForDisplay(
      blob,
      PREVIEW_CALLBACK_MAX_DIM,
      PREVIEW_CALLBACK_QUALITY,
    );
    const displayUrl = URL.createObjectURL(displayBlob);
    registerDisplayUrlAssetId(displayUrl, assetId);

    return { assetId, displayUrl, blob };
  } catch (e) {
    console.warn('[colorAdjustLocalCache] persist failed:', e);
    return null;
  }
}
