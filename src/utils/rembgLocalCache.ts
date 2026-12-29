/**
 * 去除背景结果落盘：写入 assetStore + 画布本地缓存，供节点展示 / 重开工程 / 下游引用
 */
import { generateId } from './helpers';

export function buildRembgLocalAssetId(nodeId: string): string {
    const safeNode = String(nodeId).replace(/[^\w.-]+/g, '_').slice(0, 48);
    return `rembg_${safeNode}_${Date.now()}_${generateId().slice(0, 8)}`;
}

async function fetchImageBlob(url: string): Promise<Blob> {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`读取抠图结果失败: HTTP ${res.status}`);
    return res.blob();
}

export async function persistRembgResultToLocalCache(
    nodeId: string,
    resultUrl: string,
): Promise<{ assetId: string; displayUrl: string; blob: Blob } | null> {
    if (!resultUrl?.trim()) return null;
    try {
        const blob = await fetchImageBlob(resultUrl);
        if (!blob.size) return null;

        const assetId = buildRembgLocalAssetId(nodeId);
        const { assetStore } = await import('./assetStore');
        const { registerDisplayUrlAssetId } = await import('./helpers');

        await assetStore.init();
        await assetStore.saveBlobAsset(assetId, blob, 'file://rembg-local');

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
                    'file://rembg-local',
                );
            }
        } catch {
            /* 落盘失败仍可用 IDB / content_ref */
        }

        const displayUrl = URL.createObjectURL(blob);
        registerDisplayUrlAssetId(displayUrl, assetId);

        return { assetId, displayUrl, blob };
    } catch (e) {
        console.warn('[rembgLocalCache] persist failed:', e);
        return null;
    }
}
