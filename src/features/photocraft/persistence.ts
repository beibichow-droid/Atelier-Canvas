import type { HistoryItem } from '../../types';
import { assetStore } from '../../utils/assetStore';
import { createHistoryTimeFields } from '../../utils/historySort';
import { isGlobalOssUploadEnabled } from '../../utils/globalOssMaterial';
import { getFullBlobForDisplayUrl } from '../../utils/helpers';
import { fetchMediaUrlAsBlobForChat } from '../../utils/chatLocalMedia';
import { resolveMaterialLibraryOriginalPreviewUrl } from '../../utils/materialLibraryCanvasResolve';
import { readMotionAssetFile } from '../../app/studioShell/studioMotionAssets';
import type { PhotoCraftSource } from './session';
import { downloadPhotoCraftProject, findCloudPhotoCraftProject, uploadPhotoCraftProject } from './cloudStorage';

export type PhotoCraftReply = {
    hasDocument: boolean; name?: string; width?: number; height?: number; documentId?: string;
    revision?: number; dirty?: boolean; layers?: number; warnings?: string[];
    image: Uint8Array; project: Uint8Array;
    menus?: PhotoCraftMenu[];
    canUndo?: boolean; canRedo?: boolean; uiStatus?: string;
    selection?: PhotoCraftSelection | null;
    fillToken?: number; crop?: PhotoCraftRect; mask?: Uint8Array;
};
export type PhotoCraftRect = { x: number; y: number; width: number; height: number };
export type PhotoCraftSelection = { bounds: number[]; screen: PhotoCraftRect; viewport: PhotoCraftRect; editing: boolean };
export type PhotoCraftMenu = { id?: string; label?: string; shortcut?: string; enabled?: boolean; checked?: boolean; separator?: boolean; children?: PhotoCraftMenu[] };
export type PhotoCraftBridge = { ready: Promise<void>; request: (action: string, payload?: object, bytes?: Uint8Array) => Promise<PhotoCraftReply>;
    saveFile?: (bytes: Uint8Array, filename: string, mime: string) => Promise<void> };

export async function readPhotoCraftSource(source: PhotoCraftSource): Promise<File> {
    if ('file' in source) return source.file;
    if ('asset' in source) {
        const { node, assetId } = source.asset;
        const settings = node?.settings;
        // Stable asset IDs survive preview URL rehydration; replaced images must not reopen the old project.
        const samePreview = settings?.photoCraftPreviewAssetId
            ? settings.photoCraftPreviewAssetId === assetId
            : settings?.photoCraftPreviewUrl === node?.content;
        const projectId = source.asset.history?.photoCraftProjectAssetId
            || (samePreview && typeof settings?.photoCraftProjectAssetId === 'string' ? settings.photoCraftProjectAssetId : undefined);
        if (projectId) {
            let cloud = source.asset.history?.photoCraftCloudProject
                || (samePreview ? settings?.photoCraftCloudProject as HistoryItem['photoCraftCloudProject'] : undefined);
            let project = await assetStore.getAssetBlob(projectId);
            if (!project?.size && !cloud) cloud = await findCloudPhotoCraftProject(projectId);
            if (!project?.size && cloud) project = await downloadPhotoCraftProject(cloud, projectId);
            if (!project?.size) throw new Error('图层工程缓存不可用，请恢复缓存目录；原预览图片仍保留在素材历史中。');
            return new File([project], `${source.asset.name}.pcraft`);
        }
        return readMotionAssetFile(source.asset);
    }
    const url = await resolveMaterialLibraryOriginalPreviewUrl(source.library);
    if (!url) throw new Error('素材原图不可用，请检查素材目录');
    const blob = await getFullBlobForDisplayUrl(url) || await fetchMediaUrlAsBlobForChat(url);
    if (!blob.size) throw new Error('原始素材为空');
    return new File([blob], source.library.name, { type: blob.type });
}

/** Files are durable before their SQL history record is published. The source is never replaced. */
export async function storePhotoCraftResult(result: PhotoCraftReply): Promise<HistoryItem> {
    if (!result.hasDocument || !result.image.byteLength || !result.project.byteLength) throw new Error('编辑结果为空，尚未保存');
    const id = crypto.randomUUID();
    const projectId = `local_photocraft_${id}`;
    const imageId = `local_${id}`;
    const blob = new Blob([new Uint8Array(result.image)], { type: 'image/png' });
    await assetStore.init();
    if (!await assetStore.saveBlobAsset(projectId, new Blob([new Uint8Array(result.project)], { type: 'application/x-photocraft' }), 'file://photocraft/project.pcraft', 'local')) {
        throw new Error('图层工程保存失败，请检查缓存目录后重试');
    }
    const item: HistoryItem = { id, type: 'image', url: '', prompt: `${result.name || '未命名图片'} · PS`, modelName: 'PhotoCraft · 本地编辑',
        studioTool: 'photocraft', photoCraftProjectAssetId: projectId, status: 'completed', progress: 100,
        ...createHistoryTimeFields(Date.now()), width: result.width, height: result.height };
    if (isGlobalOssUploadEnabled()) {
        return uploadPhotoCraftProject(item, result.project, blob);
    }
    if (!await assetStore.saveBlobAsset(imageId, blob, 'file://photocraft/result.png', 'local')) throw new Error('图片保存到本地缓存失败，请重试');
    const url = await assetStore.getAssetUrl(imageId);
    if (!url) throw new Error('已保存的图片暂时无法读取，请检查缓存目录');
    return { ...item, url, _assetId: imageId };
}
