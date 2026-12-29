import type { HistoryItem } from '../types';
import {
    buildListPreviewFileFromBlob,
    historyItemSkipsLocalAssetRestore,
    resolveImageSourceToBlob,
} from './globalOssMaterial';
import { assetStore } from './assetStore';
import { runLocalPreviewWork } from './localPreviewWorkQueue';

function dataUrlToBlob(dataUrl: string): Blob | null {
    try {
        const [header, base64] = dataUrl.split(',');
        const mimeMatch = header?.match(/data:([^;]+)/);
        const mime = mimeMatch?.[1] || 'image/jpeg';
        const binary = atob(base64 || '');
        const arr = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
        return new Blob([arr], { type: mime });
    } catch {
        return null;
    }
}

/**
 * 生成图片完成后：生成缩略图并写入 thumbnailStore、本地缓存、assetStore，并更新历史项的 thumbnailUrl / _thumbnailAssetId
 * 用于智能擦除、智能扩图等结果，使预览窗口、生成历史、批量素材管理能使用本地缓存的缩略图
 */
function shouldSkipLocalThumbnailForHistoryItem(item: HistoryItem | undefined): boolean {
    if (!item) return false;
    if (item._globalOssUrlOnly) return true;
    return historyItemSkipsLocalAssetRestore(item);
}

async function shouldSkipLocalThumbnailSave(taskId: string, setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>): Promise<boolean> {
    const { isGlobalOssUploadEnabled } = await import('./mediaHostingOss');
    if (!isGlobalOssUploadEnabled()) return false;
    let item: HistoryItem | undefined;
    setHistory((prev) => {
        item = prev.find((h) => h.id === taskId);
        return prev;
    });
    // 全局 OSS 开启：仅显式本地回退（_assetId）仍写缩略图
    if (item?._assetId) return false;
    return shouldSkipLocalThumbnailForHistoryItem(item);
}

/**
 * 本地缓存模式：等磁盘落盘后用 Rust/preview 链写历史缩略图，禁止 getAssetBlob 读 4K。
 * 可选 onPreviewReady：preview 一就绪就回写画布（避免历史已出图、节点仍魔杖）。
 */
export function scheduleHistoryThumbnailSaveFromLocalAsset(
    taskId: string,
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>,
    opts?: {
        assetId?: string;
        onPreviewReady?: (previewUrl: string) => void;
        onFinalFailure?: () => void;
        /** 本地 preview 队列优先级；刚生成完的结果传高值，压过打开项目时的屏外 preview */
        priority?: number;
    }
): void {
    const contentAssetId = opts?.assetId || taskId;
    void (async () => {
        try {
            const { isCanvasLocalCacheMode, isRemoteHttpUrl } = await import('./canvasStorageMode');
            if (!isCanvasLocalCacheMode()) return;

            if (await shouldSkipLocalThumbnailSave(taskId, setHistory)) return;

            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
            const maxWaitMs = 90_000;
            const pollMs = 200;
            const started = Date.now();
            let previewUrl = '';

            while (Date.now() - started < maxWaitMs) {
                await localCacheManager.ensureRestored();
                if (localCacheManager.isAvailable() && localCacheManager.hasAsset(contentAssetId)) {
                    previewUrl =
                        (await ensureLocalPreviewDisplayUrl(contentAssetId, {
                            maxDim: 512,
                            allowVideoOriginal: true,
                            priority: opts?.priority,
                        })) || '';
                    if (previewUrl && !isRemoteHttpUrl(previewUrl)) break;
                }
                await new Promise((r) => setTimeout(r, pollMs));
            }

            if (!previewUrl || isRemoteHttpUrl(previewUrl)) {
                // preview 生成失败：若原图已落盘则退回 convertFileSrc 直链兜底，避免永久卡 99%
                try {
                    if (localCacheManager.isAvailable() && localCacheManager.hasAsset(contentAssetId)) {
                        const fallbackSrc = await localCacheManager.getConvertFileSrcForAsset(contentAssetId);
                        if (fallbackSrc && !isRemoteHttpUrl(fallbackSrc)) previewUrl = fallbackSrc;
                    }
                } catch {
                    /* ignore */
                }
            }

            if (!previewUrl || isRemoteHttpUrl(previewUrl)) {
                // 原图也未落盘（上游 downloadUrlToLocal 失败被吞）：明确收尾为 failed，绝不静默卡 generating/99
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === taskId && h.status === 'generating'
                            ? {
                                  ...h,
                                  status: 'failed',
                                  progress: 0,
                                  errorMsg: '生成成功但本地缓存落盘失败，请重试或切换存储模式',
                              }
                            : h,
                    ),
                );
                try {
                    opts?.onFinalFailure?.();
                } catch (e) {
                    console.warn('[scheduleHistoryThumbnailSaveFromLocalAsset] onFinalFailure failed:', e);
                }
                return;
            }

            setHistory((prev) =>
                prev.map((h) =>
                    h.id === taskId && !shouldSkipLocalThumbnailForHistoryItem(h)
                        ? {
                              ...h,
                              status: h.status === 'generating' ? 'completed' : h.status,
                              progress: 100,
                              thumbnailUrl: previewUrl,
                              url: h.url || previewUrl,
                              _assetId: String(h._assetId || '').trim() || contentAssetId,
                              _thumbnailAssetId: `preview_${contentAssetId}`,
                              _globalOssUrlOnly: false,
                              ossUploaded: false,
                          }
                        : h,
                ),
            );
            try {
                opts?.onPreviewReady?.(previewUrl);
            } catch (e) {
                console.warn('[scheduleHistoryThumbnailSaveFromLocalAsset] onPreviewReady failed:', e);
            }
        } catch (e) {
            console.warn('[scheduleHistoryThumbnailSaveFromLocalAsset] failed:', e);
        }
    })();
}

export function scheduleHistoryThumbnailSave(
    taskId: string,
    primaryUrl: string,
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>
): void {
    if (!primaryUrl || (!primaryUrl.startsWith('data:image') && !primaryUrl.startsWith('http'))) return;

    (async () => {
        if (await shouldSkipLocalThumbnailSave(taskId, setHistory)) return;
        try {
            const sourceBlob = await resolveImageSourceToBlob(primaryUrl);
            if (!sourceBlob) return;
            const blobUrl = await runLocalPreviewWork(async () => {
                const previewFile = await buildListPreviewFileFromBlob(sourceBlob, `history-${taskId}`);
                const previewDataUrl = await new Promise<string>((resolve, reject) => {
                    const fr = new FileReader();
                    fr.onload = () => resolve(fr.result as string);
                    fr.onerror = () => reject(fr.error);
                    fr.readAsDataURL(previewFile);
                });
                const { localCacheManager } = await import('../hooks/useCacheDirectory');
                if (localCacheManager.isAvailable()) {
                    await localCacheManager.saveThumbnail(taskId, previewDataUrl, 'preview');
                }
                await assetStore.saveBlobAsset(`${taskId}_thumbnail`, previewFile, '');
                return assetStore.getAssetUrl(`${taskId}_thumbnail`);
            });
            if (blobUrl) {
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === taskId && !shouldSkipLocalThumbnailForHistoryItem(h)
                            ? { ...h, thumbnailUrl: blobUrl, _thumbnailAssetId: `${taskId}_thumbnail` }
                            : h
                    )
                );
            }
        } catch (e) {
            console.warn('[scheduleHistoryThumbnailSave] 缩略图保存失败:', e);
        } finally {
            // 图片主资源在 ensureHistoryItemAssetsDownloaded 队列中异步落盘，须等就绪再备份
            try {
                const { isGlobalOssUploadEnabled } = await import('./mediaHostingOss');
                if (!isGlobalOssUploadEnabled()) return;
                const { scheduleHistoryOssAutoUpload } = await import('./historyOssBackup');
                scheduleHistoryOssAutoUpload(taskId, [taskId]);
            } catch (err) {
                console.warn('[scheduleHistoryThumbnailSave] 触发历史云端自动上传失败:', err);
            }
        }
    })();
}

/**
 * 视频生成完成且落本地缓存后：从 mp4 抽首帧 → WebP preview 缩略图，并回写历史项封面字段
 */
export function scheduleHistoryVideoPosterSave(
    taskId: string,
    setHistory?: React.Dispatch<React.SetStateAction<HistoryItem[]>>,
    opts?: { assetId?: string; remotePlayUrl?: string }
): void {
    const contentAssetId = opts?.assetId || taskId;
    void (async () => {
        try {
            const { isGlobalOssUploadEnabled } = await import('./mediaHostingOss');
            if (isGlobalOssUploadEnabled()) return;

            let remotePlayUrl = String(opts?.remotePlayUrl || '').trim();
            if (setHistory) {
                let skipLocal = false;
                setHistory((prev) => {
                    const item = prev.find((h) => h.id === taskId);
                    skipLocal = shouldSkipLocalThumbnailForHistoryItem(item);
                    if (!remotePlayUrl && item) {
                        const candidate =
                            item._ossRemoteUrl ||
                            item.originalUrl ||
                            (item.url && /^https?:\/\//i.test(item.url) && !/asset\.(localhost|tauri\.localhost)/i.test(item.url)
                                ? item.url
                                : '');
                        if (candidate && /^https?:\/\//i.test(candidate)) {
                            remotePlayUrl = candidate;
                        }
                    }
                    return prev;
                });
                if (skipLocal) return;
            }

            const { ensureHistoryVideoPreviewThumbnailForAssetId } = await import('./historyOssBackup');
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const { isBrowserCorsHostileVideoUrl } = await import('./image');
            await localCacheManager.ensureRestored();
            const maxWaitMs = 120_000;
            const pollMs = 1500;
            const started = Date.now();
            const remoteSafeForBrowserPoster =
                !!remotePlayUrl && !isBrowserCorsHostileVideoUrl(remotePlayUrl);
            while (Date.now() - started < maxWaitMs) {
                // Phase1：视频可能仅落盘不写 IDB，优先等 manifest
                if (localCacheManager.hasAsset(contentAssetId)) break;
                const record = await assetStore.getAssetRecord(contentAssetId);
                if (record?.blob && record.blob.size > 0) break;
                // 仅「有 CORS」的远程可先抽封面；OSS/TOS 必须等落盘后读盘抽帧
                if (remoteSafeForBrowserPoster) break;
                await new Promise((r) => setTimeout(r, pollMs));
            }

            await ensureHistoryVideoPreviewThumbnailForAssetId(contentAssetId, {
                remotePlayUrl: remoteSafeForBrowserPoster ? remotePlayUrl : undefined,
            });

            if (!setHistory) return;
            const thumbAssetId = `${contentAssetId}_thumbnail`;
            const blobUrl = await assetStore.getAssetUrl(thumbAssetId);
            if (!blobUrl) {
                const { readHistoryHybridListThumbnail } = await import('./globalOssMaterial');
                const dataUrl = await readHistoryHybridListThumbnail({ id: taskId, _assetId: contentAssetId });
                if (!dataUrl) return;
                setHistory((prev) =>
                    prev.map((h) =>
                        h.id === taskId ? { ...h, thumbnailUrl: dataUrl, videoPosterUrl: dataUrl } : h
                    )
                );
                return;
            }
            setHistory((prev) =>
                prev.map((h) =>
                    h.id === taskId
                        ? {
                              ...h,
                              thumbnailUrl: blobUrl,
                              videoPosterUrl: blobUrl,
                              _thumbnailAssetId: thumbAssetId,
                          }
                        : h
                )
            );
        } catch (e) {
            console.warn('[scheduleHistoryVideoPosterSave] 视频封面保存失败:', e);
        }
    })();
}
