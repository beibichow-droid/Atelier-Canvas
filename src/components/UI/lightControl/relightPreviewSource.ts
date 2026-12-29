import { isVolcengineTosObjectUrl } from '../../../utils/ossFetchProxy';
import { isTauriAssetProtocolUrl } from '../../../utils/canvasStorageMode';

/**
 * 本地缓存画布地址（convertFileSrc / local-asset）。
 * 这些地址可以给 <img> 显示，但没有 CORS，WebGL 和 canvas 直接采样会失败。
 * 必须先读成同源像素，球体预览和节点上的实时打光才能用。
 */
export function isRelightLocalDiskUrl(url: string | undefined | null): boolean {
  const value = String(url || '').trim();
  if (!value) return false;
  return (
    isTauriAssetProtocolUrl(value) ||
    value.startsWith('asset:') ||
    value.startsWith('local-asset://')
  );
}

async function readLocalDiskBlob(url: string): Promise<Blob> {
  if (url.startsWith('local-asset://')) {
    const assetId = decodeURIComponent(url.slice('local-asset://'.length)).trim();
    if (!assetId) throw new Error('relight image');
    const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
    await localCacheManager.ensureRestored();
    const row = await localCacheManager.readAsset(assetId);
    if (row?.blob?.size) return row.blob;
    throw new Error('relight image');
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error('relight image');
  const blob = await response.blob();
  if (!blob.size) throw new Error('relight image');
  return blob;
}

/** 读成可上传到 WebGL / canvas 的位图。本地缓存先落成同源 Blob，避免 asset.localhost 污染画布。 */
export async function loadRelightBitmap(url: string): Promise<ImageBitmap> {
  const trimmed = String(url || '').trim();
  if (!trimmed) throw new Error('relight image');
  if (isRelightLocalDiskUrl(trimmed)) {
    return createImageBitmap(await readLocalDiskBlob(trimmed));
  }
  const remote = /^https?:\/\//i.test(trimmed);
  const opaqueCdn = remote && (/aliyuncs\.com/i.test(trimmed) || isVolcengineTosObjectUrl(trimmed));
  if (opaqueCdn) {
    const { downloadWithFallback } = await import('../../../utils/tauriDownloader');
    return createImageBitmap(await downloadWithFallback(trimmed, 120000));
  }
  const response = await fetch(trimmed);
  if (!response.ok) throw new Error('relight image');
  return createImageBitmap(await response.blob());
}

export function bitmapToJpegDataUrl(bitmap: ImageBitmap, maxEdge: number): string {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width || 1, bitmap.height || 1, 1));
  const width = Math.max(1, Math.round((bitmap.width || maxEdge) * scale));
  const height = Math.max(1, Math.round((bitmap.height || maxEdge) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('relight: 2d');
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.72);
}
