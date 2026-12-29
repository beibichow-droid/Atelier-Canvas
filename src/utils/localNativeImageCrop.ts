/**
 * 本地缓存：宫格/自由/快速切分走 Rust + C:\\ffmpeg 磁盘直切，避免 WebView 整图解码。
 */
import type { CanvasNode } from '../types';
import type { CropRect } from './helpers';
import type { CropSplitPersistedImage } from './globalOssMaterial';
import { PREVIEW_CALLBACK_MAX_DIM, registerDisplayUrlAssetId } from './helpers';
import { yieldToMain } from './yieldToMain';

export type NativeRegionCropResult = {
    images: { url: string; width: number; height: number }[];
    preparedLocal: CropSplitPersistedImage[];
    engine: string;
};

function collectSourceAssetIdHints(sourceNode?: CanvasNode | null): string[] {
    if (!sourceNode) return [];
    const st = (sourceNode.settings || {}) as Record<string, unknown>;
    return [
        st._localCacheAssetId,
        st._contentAssetId,
        st._assetId,
        st._selectedImageAssetId,
        (sourceNode as { _contentAssetId?: string })._contentAssetId,
    ]
        .map((x) => String(x || '').trim())
        .filter(Boolean);
}

/**
 * 解析可磁盘直切的源：本地缓存 images/ 相对路径。
 * 失败返回 null → 调用方回退 Canvas splitImageByRegions。
 */
async function resolveLocalDiskSourceForCrop(
    imageUrl: string,
    sourceNode?: CanvasNode | null,
): Promise<{ cacheRoot: string; relativePath: string; sourceAssetId: string } | null> {
    const isTauri =
        typeof window !== 'undefined' &&
        ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
    if (!isTauri) return null;

    try {
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        const { isGlobalOssUploadEnabled } = await import('./globalOssMaterial');
        if (!isCanvasLocalCacheMode() || isGlobalOssUploadEnabled()) return null;

        const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
            '../hooks/useCacheDirectory'
        );
        await ensureCacheRootReadyForWrite();
        await localCacheManager.ensureRestored();
        const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
        if (!cacheRoot || !localCacheManager.isAvailable()) return null;

        const tryAssetId = async (assetId: string) => {
            const id = String(assetId || '').trim();
            if (!id || !localCacheManager.hasAsset(id)) return null;
            const meta = localCacheManager.getAssetManifestMeta(id);
            const relativePath = String(meta?.fileName || '').trim().replace(/\\/g, '/');
            if (!relativePath || /\/thumbnails\//i.test(relativePath)) return null;
            return { cacheRoot, relativePath, sourceAssetId: id };
        };

        for (const id of collectSourceAssetIdHints(sourceNode)) {
            const hit = await tryAssetId(id);
            if (hit) return hit;
        }

        // convertFileSrc / asset.localhost：用 URL 末段匹配 manifest.fileName
        const url = String(imageUrl || '').trim();
        if (
            url &&
            (url.includes('asset.localhost') ||
                /asset\.localhost/i.test(url) ||
                url.includes('/images/'))
        ) {
            try {
                const decoded = decodeURIComponent(url);
                const leaf = decoded.split(/[/\\]/).pop()?.split('?')[0] || '';
                if (leaf) {
                    const manifest = (
                        localCacheManager as unknown as {
                            manifest?: { assets?: Record<string, { fileName?: string }> };
                        }
                    ).manifest;
                    const entries = manifest?.assets || {};
                    for (const [id, entry] of Object.entries(entries)) {
                        const fn = String(entry?.fileName || '').replace(/\\/g, '/');
                        if (
                            (fn.endsWith(`/${leaf}`) || fn === leaf || fn.endsWith(leaf)) &&
                            !/\/thumbnails\//i.test(fn)
                        ) {
                            return { cacheRoot, relativePath: fn, sourceAssetId: id };
                        }
                    }
                }
            } catch {
                /* fall through */
            }
        }

        // 远程 HTTPS：先 Rust 直写再切
        if (/^https?:\/\//i.test(url) && !url.includes('asset.localhost')) {
            const tempId = `crop_src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
            try {
                const { invoke } = await import('@tauri-apps/api/core');
                type DirectMeta = {
                    assetId: string;
                    relativePath: string;
                    absolutePath: string;
                    mimeType: string;
                    size: number;
                    fileName: string;
                    remoteUrl: string;
                };
                const meta = await invoke<DirectMeta>('download_url_to_local_asset', {
                    args: {
                        url,
                        assetId: tempId,
                        cacheRoot,
                        fileNameHint: `crop_src_${tempId}.png`,
                    },
                });
                if (meta?.relativePath) {
                    await localCacheManager.registerExistingAsset({
                        assetId: meta.assetId || tempId,
                        relativePath: meta.relativePath,
                        mimeType: meta.mimeType,
                        size: meta.size,
                        remoteUrl: meta.remoteUrl || url,
                        absolutePath: meta.absolutePath,
                    });
                    return {
                        cacheRoot,
                        relativePath: meta.relativePath.replace(/\\/g, '/'),
                        sourceAssetId: meta.assetId || tempId,
                    };
                }
            } catch (e) {
                console.warn('[native crop] 远程原图直写失败:', e);
            }
        }

        return null;
    } catch (e) {
        console.warn('[native crop] 解析本地源失败:', e);
        return null;
    }
}

/**
 * 本地缓存区域裁切。成功则返回 preview URL + 已登记 assetId（可直接填占位节点）。
 */
export async function tryCropRegionsViaLocalNative(params: {
    imageUrl: string;
    regions: CropRect[];
    sourceNode?: CanvasNode | null;
    preferFfmpeg?: boolean;
    idPrefix?: string;
}): Promise<NativeRegionCropResult | null> {
    const regions = (params.regions || []).filter((r) => r && r.w > 0 && r.h > 0);
    if (!regions.length) return null;

    const source = await resolveLocalDiskSourceForCrop(params.imageUrl, params.sourceNode);
    if (!source) return null;

    const prefix =
        String(params.idPrefix || '').trim() ||
        `crop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const splitAssetIds = regions.map((_, i) => `${prefix}_${i}`);

    try {
        const { invoke } = await import('@tauri-apps/api/core');
        const { localCacheManager } = await import('../hooks/useCacheDirectory');

        type NativeSlot = {
            assetId: string;
            relativePath: string;
            absolutePath: string;
            mimeType: string;
            size: number;
            fileName: string;
            previewAssetId: string;
            previewRelativePath: string;
            previewAbsolutePath: string;
            previewSize: number;
            width: number;
            height: number;
        };
        type NativeResult = { slots: NativeSlot[]; engine: string };

        const result = await invoke<NativeResult>('crop_local_asset_image_regions', {
            args: {
                cacheRoot: source.cacheRoot,
                sourceRelativePath: source.relativePath,
                regions: regions.map((r) => ({
                    x: Math.max(0, Math.round(r.x)),
                    y: Math.max(0, Math.round(r.y)),
                    w: Math.max(1, Math.round(r.w)),
                    h: Math.max(1, Math.round(r.h)),
                })),
                splitAssetIds,
                previewMaxDim: PREVIEW_CALLBACK_MAX_DIM,
                preferFfmpeg: params.preferFfmpeg !== false,
            },
        });

        if (!result?.slots?.length || result.slots.length !== regions.length) return null;

        const images: { url: string; width: number; height: number }[] = [];
        const preparedLocal: CropSplitPersistedImage[] = [];

        for (let i = 0; i < result.slots.length; i++) {
            if (i > 0) await yieldToMain();
            const slot = result.slots[i];
            const assetId = slot.assetId || splitAssetIds[i];
            await localCacheManager.registerExistingAsset({
                assetId,
                relativePath: slot.relativePath,
                mimeType: slot.mimeType || 'image/png',
                size: slot.size,
                absolutePath: slot.absolutePath,
            });
            if (slot.previewRelativePath) {
                await localCacheManager.registerExistingAsset({
                    assetId: slot.previewAssetId || `preview_${assetId}`,
                    relativePath: slot.previewRelativePath,
                    mimeType: 'image/jpeg',
                    size: slot.previewSize,
                    absolutePath: slot.previewAbsolutePath,
                });
            }
            const previewUrl =
                (await localCacheManager.getConvertFileSrcForAsset(
                    slot.previewAssetId || `preview_${assetId}`,
                )) ||
                (await localCacheManager.getConvertFileSrcForAsset(assetId)) ||
                '';
            if (previewUrl) registerDisplayUrlAssetId(previewUrl, assetId);
            const width = Math.max(1, Number(slot.width) || regions[i].w);
            const height = Math.max(1, Number(slot.height) || regions[i].h);
            images.push({ url: previewUrl, width, height });
            preparedLocal.push({ url: previewUrl, width, height, assetId });
        }

        console.info('[native crop] 区域裁切完成', {
            engine: result.engine,
            count: images.length,
            sourceAssetId: source.sourceAssetId,
        });
        return { images, preparedLocal, engine: result.engine || 'ffmpeg' };
    } catch (e) {
        console.warn('[native crop] Rust/ffmpeg 区域裁切失败，将回退 Canvas:', e);
        return null;
    }
}

function pickHttpsSourceUrl(imageUrl: string, sourceNode?: CanvasNode | null): string {
    const direct = String(imageUrl || '').trim();
    if (/^https?:\/\//i.test(direct) && !/asset\.localhost/i.test(direct)) return direct;
    const st = (sourceNode?.settings || {}) as Record<string, unknown>;
    const candidates = [
        st._ossRemoteUrl,
        st.originalUrl,
        st._remoteUrl,
        typeof sourceNode?.content === 'string' ? sourceNode.content : '',
    ]
        .map((x) => String(x || '').trim())
        .filter((u) => /^https?:\/\//i.test(u) && !/asset\.localhost/i.test(u));
    return candidates[0] || '';
}

/**
 * 全局 OSS：本机临时目录 ffmpeg/Rust 切图 → 读成 blob URL（再由现有链路上传 OSS）。
 * 不写本地缓存 images/；调用方用完后 blob 会被 upload 流程 revoke。
 */
export async function tryCropRegionsNativeForOssUpload(params: {
    imageUrl: string;
    regions?: CropRect[];
    sourceNode?: CanvasNode | null;
    preferFfmpeg?: boolean;
    /** MJ：自动 2×2，忽略 regions */
    auto2x2?: boolean;
}): Promise<{ images: { url: string; width: number; height: number }[]; engine: string } | null> {
    const isTauri =
        typeof window !== 'undefined' &&
        ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
    if (!isTauri) return null;

    try {
        const { isGlobalOssUploadEnabled } = await import('./globalOssMaterial');
        if (!isGlobalOssUploadEnabled()) return null;

        const auto2x2 = Boolean(params.auto2x2);
        const regions = (params.regions || []).filter((r) => r && r.w > 0 && r.h > 0);
        if (!auto2x2 && !regions.length) return null;

        const sourceUrl = pickHttpsSourceUrl(params.imageUrl, params.sourceNode);
        if (!sourceUrl) {
            console.warn('[native crop OSS] 无可用 HTTPS 原图，跳过本机切图');
            return null;
        }

        const { invoke } = await import('@tauri-apps/api/core');
        type TempSlot = {
            absolutePath: string;
            previewAbsolutePath: string;
            width: number;
            height: number;
            size: number;
            previewSize: number;
        };
        type TempResult = { workDir: string; slots: TempSlot[]; engine: string };

        const result = await invoke<TempResult>('crop_image_regions_temp', {
            args: {
                sourceUrl,
                regions: auto2x2
                    ? []
                    : regions.map((r) => ({
                          x: Math.max(0, Math.round(r.x)),
                          y: Math.max(0, Math.round(r.y)),
                          w: Math.max(1, Math.round(r.w)),
                          h: Math.max(1, Math.round(r.h)),
                      })),
                auto2x2,
                previewMaxDim: PREVIEW_CALLBACK_MAX_DIM,
                preferFfmpeg: params.preferFfmpeg !== false,
            },
        });

        if (!result?.slots?.length) return null;
        if (!auto2x2 && result.slots.length !== regions.length) return null;

        const { readFileAsBlob } = await import('./tauriBinaryIpc');
        const images: { url: string; width: number; height: number }[] = [];
        try {
            for (let i = 0; i < result.slots.length; i++) {
                if (i > 0) await yieldToMain();
                const slot = result.slots[i];
                const blob = await readFileAsBlob(slot.absolutePath);
                if (!blob?.size) throw new Error(`空切片文件 [${i}]`);
                const url = URL.createObjectURL(blob);
                images.push({
                    url,
                    width: Math.max(1, Number(slot.width) || regions[i]?.w || 1),
                    height: Math.max(1, Number(slot.height) || regions[i]?.h || 1),
                });
            }
        } catch (e) {
            for (const img of images) {
                try {
                    if (img.url.startsWith('blob:')) URL.revokeObjectURL(img.url);
                } catch {
                    /* ignore */
                }
            }
            throw e;
        } finally {
            try {
                await invoke('cleanup_crop_work_dir', { workDir: result.workDir });
            } catch {
                /* ignore */
            }
        }

        console.info('[native crop OSS] 本机切图完成，待上传', {
            engine: result.engine,
            count: images.length,
        });
        return { images, engine: result.engine || 'ffmpeg' };
    } catch (e) {
        console.warn('[native crop OSS] 本机切图失败，将回退 Canvas:', e);
        return null;
    }
}
