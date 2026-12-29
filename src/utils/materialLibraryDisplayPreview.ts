/**
 * 素材库 / 资源库 UI 图片预览：与图片输入节点画布常态一致，最长边约 256px、质量 0.72。
 * 画布拖入节点仍用 readMaterialAssetAsBlobUrl 原图，不在此降级。
 */
import { exists } from '@tauri-apps/plugin-fs';
import type { MaterialLibraryAsset } from '../config/materialLibrary';
import { readMaterialAssetAsBlobUrl } from '../config/materialLibrary';
import { protectMaterialLibraryBlobUrl } from './materialLibraryBlobRegistry';
import { thumbnailStore } from './thumbnailStore';

export function isRemoteMaterialPreviewUrl(url: string): boolean {
    return /^https?:\/\//i.test(String(url || '').trim());
}

/**
 * 侧栏预览 URL 缓存是否应作废：本地已有文件时不应继续用 OSS 回落 URL；
 * 本地已删时不应继续用 blob URL。
 */
export async function shouldInvalidateMaterialPreviewCache(
    assetPath: string,
    cachedUrl: string
): Promise<boolean> {
    const url = String(cachedUrl || '').trim();
    if (!url) return true;
    const local = await materialAssetExistsOnDisk(assetPath);
    if (local && isRemoteMaterialPreviewUrl(url)) return true;
    if (!local && url.startsWith('blob:')) return true;
    return false;
}

/** 素材文件是否仍在磁盘上（避免 JSON/缓存路径失效时 readFile 抛未捕获异常） */
export async function materialAssetExistsOnDisk(assetPath: string): Promise<boolean> {
    const p = String(assetPath || '').trim();
    if (!p) return false;
    try {
        return await exists(p);
    } catch {
        return false;
    }
}

/** 与 InputImageNode 画布预览 CANVAS_DISPLAY_MAX 一致 */
export const MATERIAL_LIBRARY_CANVAS_DISPLAY_MAX_PX = 256;
/** 与 InputImageNode 画布预览 JPEG 质量一致 */
export const MATERIAL_LIBRARY_CANVAS_DISPLAY_QUALITY = 0.72;

async function dataUrlToBlobUrl(dataUrl: string): Promise<string> {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
}

/**
 * 将已有 blob URL 降级为画布级预览；若无需缩放则复用原 URL 并登记保护。
 */
export async function downscaleBlobUrlForCanvasDisplay(fullUrl: string): Promise<string> {
    const dims = await thumbnailStore.getImageDimensions(fullUrl);
    if (
        dims.width > 0 &&
        dims.height > 0 &&
        dims.width <= MATERIAL_LIBRARY_CANVAS_DISPLAY_MAX_PX &&
        dims.height <= MATERIAL_LIBRARY_CANVAS_DISPLAY_MAX_PX
    ) {
        protectMaterialLibraryBlobUrl(fullUrl);
        return fullUrl;
    }

    const dataUrl = await thumbnailStore.generateThumbnail(
        fullUrl,
        MATERIAL_LIBRARY_CANVAS_DISPLAY_MAX_PX,
        MATERIAL_LIBRARY_CANVAS_DISPLAY_QUALITY
    );
    if (!dataUrl || dataUrl === fullUrl) {
        protectMaterialLibraryBlobUrl(fullUrl);
        return fullUrl;
    }

    let displayUrl: string;
    try {
        displayUrl = await dataUrlToBlobUrl(dataUrl);
    } catch {
        displayUrl = dataUrl;
    }

    if (fullUrl.startsWith('blob:') && displayUrl !== fullUrl) {
        try {
            URL.revokeObjectURL(fullUrl);
        } catch {
            /* ignore */
        }
    }
    if (displayUrl.startsWith('blob:')) {
        protectMaterialLibraryBlobUrl(displayUrl);
    }
    return displayUrl;
}

/** 从磁盘读图并生成 UI 用降级 blob URL（列表 / 资源库 / 悬停大卡） */
export async function createMaterialImageDisplayBlobUrl(asset: MaterialLibraryAsset): Promise<string | null> {
    if (!(await materialAssetExistsOnDisk(asset.path))) return null;
    let fullUrl: string;
    try {
        fullUrl = await readMaterialAssetAsBlobUrl(asset);
    } catch {
        return null;
    }
    try {
        return await downscaleBlobUrlForCanvasDisplay(fullUrl);
    } catch {
        protectMaterialLibraryBlobUrl(fullUrl);
        return fullUrl;
    }
}

/** 读取图片原始像素尺寸（悬停卡分辨率文案用，不走降级图尺寸） */
export async function readMaterialImageNaturalDimensions(
    asset: MaterialLibraryAsset
): Promise<{ w: number; h: number } | null> {
    if (!(await materialAssetExistsOnDisk(asset.path))) return null;
    let fullUrl: string;
    try {
        fullUrl = await readMaterialAssetAsBlobUrl(asset);
    } catch {
        return null;
    }
    try {
        const dims = await thumbnailStore.getImageDimensions(fullUrl);
        if (dims.width > 0 && dims.height > 0) {
            return { w: dims.width, h: dims.height };
        }
        return null;
    } finally {
        if (fullUrl.startsWith('blob:')) {
            try {
                URL.revokeObjectURL(fullUrl);
            } catch {
                /* ignore */
            }
        }
    }
}
