import type { CanvasNode } from '../../../types';
import {
    buildCompactGenNodeLightboxPayload,
    resolveCompactGenMainDisplayOriginalUrl,
} from '../../../utils/compactGenVersions';
import { getGenNodeOssOriginalUrl, isOssPublicHttpUrl } from '../../../utils/globalOssMaterial';
import { isCanvasLocalCacheMode } from '../../../utils/canvasStorageMode';
import { getFullBlobForDisplayUrl } from '../../../utils/helpers';

/**
 * 绘画节点工具态（框选裁剪 / 改图）解析当前主图原图 URL。
 * 禁止落在 thumbnails/；本地缓存优先读盘原图。
 */
export async function resolveGenMediaToolOriginalUrl(
    node: CanvasNode,
    liveDisplayUrl?: string | null,
): Promise<{ url: string; assetId?: string; naturalWidth?: number; naturalHeight?: number }> {
    const live = String(liveDisplayUrl || '').trim();
    const settings = (node.settings || {}) as Record<string, unknown>;
    const assetId =
        (typeof settings._contentAssetId === 'string' && settings._contentAssetId.trim()) ||
        (typeof settings._assetId === 'string' && settings._assetId.trim()) ||
        (typeof (node as { _contentAssetId?: string })._contentAssetId === 'string'
            ? String((node as { _contentAssetId?: string })._contentAssetId).trim()
            : '') ||
        (Array.isArray(settings.generatedImages)
            ? String(
                  (settings.generatedImages as Array<{ assetId?: string; id?: string }>)[0]?.assetId ||
                      (settings.generatedImages as Array<{ id?: string }>)[0]?.id ||
                      '',
              ).trim()
            : '');

    let url = '';

    const paired = resolveCompactGenMainDisplayOriginalUrl(node, live);
    if (paired.originalUrl && !/\/thumbnails\//i.test(paired.originalUrl)) {
        url = paired.originalUrl;
    }

    if (!url) {
        const oss = getGenNodeOssOriginalUrl(node);
        if (oss && !/\/thumbnails\//i.test(oss)) url = oss;
    }

    if (!url || /\/thumbnails\//i.test(url)) {
        try {
            const payload = await buildCompactGenNodeLightboxPayload(node, {
                displayFallbackUrl: live || undefined,
                isVideoNode: false,
            });
            const fromPayload = String(payload.originalUrl || payload.url || '').trim();
            if (fromPayload && !/\/thumbnails\//i.test(fromPayload)) {
                url = fromPayload;
            } else if (fromPayload) {
                url = fromPayload;
            }
            const payloadAsset =
                typeof (payload as { _assetId?: string })._assetId === 'string'
                    ? String((payload as { _assetId?: string })._assetId).trim()
                    : '';
            if (payloadAsset && !assetId) {
                return finalize(url, payloadAsset);
            }
        } catch {
            /* fall through */
        }
    }

    if (isCanvasLocalCacheMode() && assetId) {
        try {
            // 优先 convertFileSrc（不进 JS 堆），再才退到 blob ObjectURL
            const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();
            const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
            if (convertSrc) return finalize(convertSrc, assetId);

            const { readLocalOriginalAssetAsUrl } = await import('../../../utils/historyLocalAssetResolve');
            const localOriginal = await readLocalOriginalAssetAsUrl(
                assetId,
                url && isOssPublicHttpUrl(url) ? url : undefined,
            );
            if (localOriginal) {
                return finalize(localOriginal, assetId);
            }
        } catch {
            /* fall through */
        }
    }

    // 仅当仍无可用原图、且当前是会话 blob/data 时才读整图进堆（框选裁剪兜底）
    if ((!url || /\/thumbnails\//i.test(url)) && (live.startsWith('blob:') || live.startsWith('data:'))) {
        try {
            const fullBlob = await getFullBlobForDisplayUrl(live, assetId || null, null);
            if (fullBlob) {
                const objectUrl = URL.createObjectURL(fullBlob);
                return finalize(objectUrl, assetId || undefined);
            }
        } catch {
            /* fall through */
        }
    }

    if (!url) url = live;
    return finalize(url, assetId || undefined);
}

async function finalize(
    url: string,
    assetId?: string,
): Promise<{ url: string; assetId?: string; naturalWidth?: number; naturalHeight?: number }> {
    const trimmed = String(url || '').trim();
    if (!trimmed) return { url: '', assetId };
    // OSS / 公网 URL：不主动 Image() 整图解码探尺寸，避免 JS 堆尖峰；尺寸由节点侧已有 dims 兜底
    if (
        trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('local-asset://') ||
        isOssPublicHttpUrl(trimmed)
    ) {
        return { url: trimmed, assetId };
    }
    let naturalWidth: number | undefined;
    let naturalHeight: number | undefined;
    // 仅对 blob/data 等本地显示 URL 做轻量探尺寸（框选需要）
    if (typeof Image !== 'undefined' && (trimmed.startsWith('blob:') || trimmed.startsWith('data:'))) {
        try {
            const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
                const img = new Image();
                img.onload = () =>
                    resolve({
                        w: img.naturalWidth || img.width,
                        h: img.naturalHeight || img.height,
                    });
                img.onerror = () => resolve(null);
                img.src = trimmed;
            });
            if (dims && dims.w > 0 && dims.h > 0) {
                naturalWidth = dims.w;
                naturalHeight = dims.h;
            }
        } catch {
            /* ignore */
        }
    }
    return { url: trimmed, assetId, naturalWidth, naturalHeight };
}
