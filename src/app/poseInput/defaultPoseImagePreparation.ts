import { createPoseImagePreparation } from './poseImagePreparation';
import { buildUrlOnlyNodePatch, isGlobalOssUploadEnabled, isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl, uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';

const preparation = createPoseImagePreparation({
    store: async () => (await import('../../utils/assetStore')).assetStore,
    blob: async url => { const response = await fetch(url);
        if (!response.ok) throw new Error(`素材读取失败 (${response.status})`); return response.blob(); },
    id: () => `pose_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, now: Date.now,
    ossEnabled: isGlobalOssUploadEnabled, publicOss: isOssPublicHttpUrl,
    normalizeOss: url => normalizeOssPublicHttpUrl(url) || url,
    upload: uploadBlobUrlToGlobalMaterialImage, ossPatch: buildUrlOnlyNodePatch,
    warn: (message, error) => console.warn('[PoseInput] ' + message, error),
});
export const preparePoseImageForCanvas = preparation.local;
export async function resolvePoseImageForCanvasInsert(url: string, name?: string, mediaType: 'image' | 'video' | 'audio' = 'image') {
    if (mediaType === 'image') return preparation.resolve(url, name);
    const { resolveMaterialLibraryAssetForCanvas } = await import('../../utils/materialLibraryCanvasResolve');
    const prepared = await resolveMaterialLibraryAssetForCanvas({
        id: url, path: url, name: url.split(/[/\\]/).pop() || name || 'Eagle', kind: mediaType,
    });
    if (!prepared) throw new Error('无法读取 Eagle 原文件');
    return { url: prepared.content, settingsExtras: { ...prepared.settingsExtras, mediaType } };
}
