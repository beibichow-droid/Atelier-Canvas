/**
 * 素材库预览 / 拖入画布：本地优先；无本地时回落 OSS（素材库备份或全局 canvas-materials）。
 */



import { readFile } from '@tauri-apps/plugin-fs';

import type { MaterialLibraryAsset } from '../config/materialLibrary';

import {

    getMaterialLibraryRootPath,

    materialMimeFromName,

    readMaterialAssetAsBlobUrl,

} from '../config/materialLibrary';

import {

    buildMediaHostingOssPublicUrl,

    getMaterialRootPrefix,

    isGlobalOssUploadEnabled,

    loadMediaHostingOssConfig,

} from './mediaHostingOss';

import {

    buildMaterialOssObjectKey,

    buildMaterialOssRootPrefix,

    loadMaterialOssBackupSettings,

} from './materialOssBackup';

import { isTauriEnvironment } from './tauriProxy';

import {

    OSS_REMOTE_URL_SETTING_KEY,

    OSS_THUMBNAIL_URL_SETTING_KEY,

    OSS_URL_ONLY_MODE_KEY,

    buildUrlOnlyNodePatch,

    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,

    ossImagesPathFromUrl,

    uploadGlobalMaterialFile,

    type GlobalMaterialUploadResult,

} from './globalOssMaterial';

import { protectMaterialLibraryBlobUrl } from './materialLibraryBlobRegistry';
import {
    getMaterialBackupOssOriginalUrl,
    getMaterialBackupOssThumbUrl,
    saveMaterialBackupOssIndexEntry,
} from './materialLibraryBackupOssIndex';
import {
    getMaterialLibOssIndexEntry,
    saveMaterialLibOssIndexEntry,
} from './materialLibraryGlobalOssIndex';
import {
    createMaterialImageDisplayBlobUrl,
    materialAssetExistsOnDisk,
} from './materialLibraryDisplayPreview';

export type MaterialCanvasResolveResult = {
    content: string;
    settingsExtras: Record<string, unknown>;
};

function normalizeFsPathForCompare(p: string): string {
    return String(p || '')
        .trim()
        .replace(/\\/g, '/')
        .replace(/\/+$/, '')
        .toLowerCase();
}

function materialPathRelativeToRoot(root: string, assetPath: string): string | null {
    const rootNorm = normalizeFsPathForCompare(root);
    const pathNorm = normalizeFsPathForCompare(assetPath);
    if (!rootNorm || !pathNorm) return null;
    if (pathNorm === rootNorm) return '';
    const prefix = `${rootNorm}/`;
    if (!pathNorm.startsWith(prefix)) return null;
    return pathNorm.slice(prefix.length);
}



async function localFileExists(path: string): Promise<boolean> {
    return materialAssetExistsOnDisk(path);
}



async function readAssetAsFile(asset: MaterialLibraryAsset): Promise<File | null> {

    if (!isTauriEnvironment()) return null;

    try {

        const bytes = await readFile(asset.path);

        const mime = materialMimeFromName(asset.name);

        return new File([bytes], asset.name, { type: mime });

    } catch (e) {

        console.warn('[materialLibraryCanvasResolve] 读取本地文件失败:', asset.path, e);

        return null;

    }

}



/** 素材库 OSS 备份目录下的公网 URL（Material Category Management/assets/...） */

export async function getMaterialLibraryAssetOssPublicUrl(

    asset: MaterialLibraryAsset

): Promise<string | null> {

    if (!isTauriEnvironment()) return null;

    const matOss = loadMaterialOssBackupSettings();

    if (!matOss.enabled) return null;



    const cfg = loadMediaHostingOssConfig();

    if (!cfg.bucket?.trim() || !cfg.endpoint?.trim()) return null;



    const root = await getMaterialLibraryRootPath();

    if (!root) return null;



    const rel = materialPathRelativeToRoot(root, asset.path);

    if (rel == null || rel === '') return null;



    const prefix = buildMaterialOssRootPrefix(cfg, matOss.folderName);

    const key = buildMaterialOssObjectKey(prefix, rel);

    return buildMediaHostingOssPublicUrl(cfg, key);

}



async function uploadMaterialAssetToGlobalOss(

    asset: MaterialLibraryAsset

): Promise<GlobalMaterialUploadResult | null> {

    if (!isGlobalOssUploadEnabled() || !isTauriEnvironment()) return null;

    const file = await readAssetAsFile(asset);

    if (!file) return null;

    try {

        const result = await uploadGlobalMaterialFile(file);

        saveMaterialLibOssIndexEntry(asset.path, {

            remoteUrl: result.remoteUrl,

            displayUrl: result.displayUrl,

            updatedAt: Date.now(),

        });

        return result;

    } catch (e) {

        console.warn('[materialLibraryCanvasResolve] 上传全局 OSS 失败:', asset.path, e);

        return null;

    }

}



function buildUrlOnlySettingsExtras(

    uploaded: GlobalMaterialUploadResult,

    base: Record<string, unknown>

): Record<string, unknown> {

    const patch = buildUrlOnlyNodePatch(uploaded);

    return {

        ...base,

        ...(patch.settings as Record<string, unknown>),

    };

}

/** 画布节点：content 用 OSS 缩略图，settings 含原图字段 */
function materialUrlOnlyCanvasResult(
    uploaded: GlobalMaterialUploadResult,
    base: Record<string, unknown>
): MaterialCanvasResolveResult {
    const patch = buildUrlOnlyNodePatch(uploaded, base);
    return {
        content: (patch.content as string) || uploaded.displayUrl,
        settingsExtras: (patch.settings || base) as Record<string, unknown>,
    };
}



function ossThumbPathFromUrl(url: string): string {
    const u = String(url || '').trim();
    if (!u) return u;
    if (/\/thumbnails\//i.test(u)) return u;
    if (/\/images\//i.test(u)) return u.replace(/\/images\//i, '/thumbnails/');
    return u;
}

function normalizeMaterialOssOriginalUrl(url: string): string {
    const u = String(url || '').trim();
    if (!u || !isOssPublicHttpUrl(u)) return u;
    return ossImagesPathFromUrl(u);
}

/** OSS images/ 原图 URL（素材库侧栏回落、保存校验） */
export async function getMaterialLibraryRemoteOriginalUrl(
    asset: MaterialLibraryAsset
): Promise<string | null> {
    const fromBackup = getMaterialBackupOssOriginalUrl(asset.path);
    if (fromBackup) return normalizeMaterialOssOriginalUrl(fromBackup);

    const indexed = getMaterialLibOssIndexEntry(asset.path);
    if (indexed?.remoteUrl && isOssPublicHttpUrl(indexed.remoteUrl)) {
        return normalizeMaterialOssOriginalUrl(normalizeOssPublicHttpUrl(indexed.remoteUrl));
    }

    return null;
}

/** OSS thumbnails/ URL（输入节点 / 资源库网格预览） */
export async function getMaterialLibraryRemoteThumbUrl(
    asset: MaterialLibraryAsset,
    originalUrl?: string | null
): Promise<string | null> {
    const thumbFromBackup = getMaterialBackupOssThumbUrl(asset.path);
    if (thumbFromBackup && /\/thumbnails\//i.test(thumbFromBackup)) {
        return thumbFromBackup;
    }

    const indexed = getMaterialLibOssIndexEntry(asset.path);
    if (indexed?.displayUrl && isOssPublicHttpUrl(indexed.displayUrl)) {
        return indexed.displayUrl;
    }

    const orig = originalUrl ?? (await getMaterialLibraryRemoteOriginalUrl(asset));
    if (orig) return ossThumbPathFromUrl(orig);

    return thumbFromBackup || orig;
}

/** @deprecated 使用 getMaterialLibraryRemoteOriginalUrl */
export async function getMaterialLibraryRemotePreviewUrl(
    asset: MaterialLibraryAsset
): Promise<string | null> {
    return getMaterialLibraryRemoteOriginalUrl(asset);
}

export type MaterialLibraryPreviewCandidates = {
    /** 素材库侧栏：本地 256px 缩略图 blob 或 OSS thumbnails/ */
    primary: string | null;
    /** 本地预览失败时的 OSS 回落（图片为 thumbnails/，视频/音频为远程直链） */
    fallback: string | null;
};

/**
 * 素材库侧栏：图片本地生成缩略图 blob；无本地时 OSS 仅用 thumbnails/，不拉 images/ 原图。
 */
export async function resolveMaterialLibraryPreviewCandidates(
    asset: MaterialLibraryAsset
): Promise<MaterialLibraryPreviewCandidates> {
    const hasLocal = await localFileExists(asset.path);
    let local: string | null = null;

    if (hasLocal) {
        try {
            if (asset.kind === 'image') {
                local = await createMaterialImageDisplayBlobUrl(asset);
            } else if (asset.kind === 'video' || asset.kind === 'audio') {
                local = await readMaterialAssetAsBlobUrl(asset);
                if (local?.startsWith('blob:')) protectMaterialLibraryBlobUrl(local);
            }
        } catch (e) {
            console.warn('[materialLibraryCanvasResolve] 预览本地读取失败:', e);
        }
    }

    let remoteFallback: string | null = null;
    if (asset.kind === 'image') {
        const remoteOriginal = await getMaterialLibraryRemoteOriginalUrl(asset);
        const remoteThumb = await getMaterialLibraryRemoteThumbUrl(asset, remoteOriginal);
        remoteFallback = remoteThumb ? normalizeOssPublicHttpUrl(remoteThumb) : null;
    } else {
        const remoteOriginal = await getMaterialLibraryRemoteOriginalUrl(asset);
        remoteFallback = remoteOriginal ? normalizeOssPublicHttpUrl(remoteOriginal) : null;
    }

    const primary = local ?? remoteFallback;
    const fallback =
        local && remoteFallback && local !== remoteFallback ? remoteFallback : null;

    return { primary, fallback };
}

/**
 * 资源库网格 / 输入节点画布：256px 缩略图（本地生成或 OSS thumbnails/）。
 */
export async function resolveMaterialLibraryThumbPreviewUrl(
    asset: MaterialLibraryAsset
): Promise<string | null> {
    if (asset.kind === 'image') {
        const { primary } = await resolveMaterialLibraryPreviewCandidates(asset);
        return primary;
    }
    return resolveMaterialLibraryPreviewUrl(asset);
}

/** 资源库详情 / 大图预览：本地原图 blob；无本地时 OSS images/ 原图（非 thumbnails/） */
export async function resolveMaterialLibraryOriginalPreviewUrl(
    asset: MaterialLibraryAsset
): Promise<string | null> {
    if (asset.kind !== 'image') {
        return resolveMaterialLibraryPreviewUrl(asset);
    }
    const hasLocal = await localFileExists(asset.path);
    if (hasLocal) {
        try {
            const url = await readMaterialAssetAsBlobUrl(asset);
            if (url?.startsWith('blob:')) protectMaterialLibraryBlobUrl(url);
            return url;
        } catch (e) {
            console.warn('[materialLibraryCanvasResolve] 原图本地读取失败:', e);
        }
    }
    const remote = await getMaterialLibraryRemoteOriginalUrl(asset);
    return remote ? normalizeOssPublicHttpUrl(remote) : null;
}

export async function resolveMaterialLibraryPreviewUrl(
    asset: MaterialLibraryAsset
): Promise<string | null> {
    const { primary } = await resolveMaterialLibraryPreviewCandidates(asset);
    return primary;
}



/**
 * 拖入画布：本地 blob 优先；无本地则 OSS（先查本地上传索引，无则上传；未开全局则素材库备份 OSS）。
 */

export async function resolveMaterialLibraryAssetForCanvas(

    asset: MaterialLibraryAsset

): Promise<MaterialCanvasResolveResult | null> {

    const mediaType =

        asset.kind === 'video' ? 'video' : asset.kind === 'audio' ? 'audio' : 'image';

    const baseSettings: Record<string, unknown> = {

        _materialLibraryPath: asset.path,

        mediaType,

    };

    const hasLocal = await localFileExists(asset.path);

    const remoteOriginal =
        asset.kind === 'image' || asset.kind === 'video' || asset.kind === 'audio'
            ? await getMaterialLibraryRemoteOriginalUrl(asset)
            : null;

    /** 有 OSS 备份索引时优先 URL-only：画布缩略图 + 灯箱原图与全局 OSS 节点一致 */
    if (remoteOriginal && isOssPublicHttpUrl(remoteOriginal)) {
        const orig = normalizeMaterialOssOriginalUrl(remoteOriginal);
        const remoteThumb = await getMaterialLibraryRemoteThumbUrl(asset, orig);
        const displayUrl =
            remoteThumb && isOssPublicHttpUrl(remoteThumb)
                ? remoteThumb
                : asset.kind === 'image'
                  ? ossThumbPathFromUrl(orig)
                  : orig;
        return materialUrlOnlyCanvasResult(
            {
                remoteUrl: orig,
                displayUrl,
                mediaType,
            },
            baseSettings,
        );
    }

    const indexed = getMaterialLibOssIndexEntry(asset.path);
    if (indexed && isOssPublicHttpUrl(indexed.remoteUrl)) {
        const orig = normalizeMaterialOssOriginalUrl(indexed.remoteUrl);
        const thumb = indexed.displayUrl || (await getMaterialLibraryRemoteThumbUrl(asset, orig)) || ossThumbPathFromUrl(orig);
        return materialUrlOnlyCanvasResult(
            {
                remoteUrl: orig,
                displayUrl: thumb,
                mediaType,
            },
            baseSettings
        );
    }

    if (isGlobalOssUploadEnabled() && hasLocal) {
        const uploaded = await uploadMaterialAssetToGlobalOss(asset);
        if (uploaded) {
            return materialUrlOnlyCanvasResult(uploaded, baseSettings);
        }
    }

    if (hasLocal) {
        try {
            if (asset.kind === 'image') {
                const displayUrl = await resolveMaterialLibraryThumbPreviewUrl(asset);
                const blobUrl = await readMaterialAssetAsBlobUrl(asset);
                if (blobUrl?.startsWith('blob:')) protectMaterialLibraryBlobUrl(blobUrl);
                const extras: Record<string, unknown> = {
                    ...baseSettings,
                    _blobUrl: blobUrl,
                };
                if (!displayUrl && !blobUrl) {
                    throw new Error('empty local image');
                }
                return {
                    content: displayUrl || blobUrl,
                    settingsExtras: extras,
                };
            }

            const blobUrl = await readMaterialAssetAsBlobUrl(asset);
            if (blobUrl?.startsWith('blob:')) protectMaterialLibraryBlobUrl(blobUrl);
            return { content: blobUrl, settingsExtras: { ...baseSettings, _blobUrl: blobUrl } };
        } catch (e) {
            console.warn('[materialLibraryCanvasResolve] 本地读取失败，尝试 OSS:', e);
        }
    }

    return null;
}


