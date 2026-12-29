import { toastLoading, removeToast, toastError, toastSuccess } from '../../utils/toastStore';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { probeDropImage } from './probeDropImage';
import type { AssetDropServices } from './assetDropTypes';

/** Keep expensive storage/OSS/pose modules lazy, as they were in App. */
export const browserAssetDropServices: AssetDropServices = {
    async history(item, nodes, createObjectURL) {
        const { resolveHistoryItemForInputImageCanvas } = await import('../../utils/inputImageCanvasDrop');
        return resolveHistoryItemForInputImageCanvas(item, nodes, createObjectURL);
    },
    async material(asset) {
        const { resolveMaterialLibraryAssetForCanvas } = await import('../../utils/materialLibraryCanvasResolve');
        return resolveMaterialLibraryAssetForCanvas(asset);
    },
    async dimensions(content, remote, signal) {
        if (signal.aborted) return null;
        if (/^https?:\/\//i.test(remote)) {
            try {
                const { probeHttpImageDimensions } = await import('../../utils/globalOssMaterial');
                if (signal.aborted) return null;
                const size = await probeHttpImageDimensions(remote);
                if (signal.aborted) return null;
                if (size && size.width > 0 && size.height > 0) return { w: size.width, h: size.height };
            } catch { /* Preserve the local/display-image fallback. */ }
        }
        return probeDropImage(content, signal);
    },
    async poseUrl(payload) {
        const { resolvePoseReferenceInsertUrl } = await import('../../config/poseReferenceLibrary');
        return resolvePoseReferenceInsertUrl(payload.itemId, { filePath: payload.filePath, imageUrl: payload.imageUrl, mediaType: payload.mediaType });
    },
    async localSkill(root, relative) {
        const { resolveLocalSkillImageForCanvas } = await import('../../utils/localSkillCanvasDrop');
        return resolveLocalSkillImageForCanvas(root, relative);
    },
    loading: () => toastLoading(isGlobalOssUploadEnabled() ? '正在上传到 OSS…' : '正在发送到画布…'),
    removeLoading: id => removeToast(id),
    error: message => { toastError(message); },
    success: message => { toastSuccess(message); },
    report: error => console.error('[CanvasAssetDrop] 素材落画布失败:', error),
};
