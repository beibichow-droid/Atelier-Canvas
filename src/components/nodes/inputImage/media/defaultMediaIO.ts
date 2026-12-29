import type { MediaIO } from './mediaPorts';
import { isCanvasLocalCacheMode } from '../../../../utils/canvasStorageMode';
import { isGlobalOssUploadEnabled, uploadGlobalMaterialFile, buildUrlOnlyNodePatch } from '../../../../utils/globalOssMaterial';
import { invalidateLazyContentCacheForRef } from '../../../../hooks/useLazyContent';
import { showAppToast } from '../../../../utils/appToastBridge';

export const defaultMediaIO: MediaIO = {
    localMode: isCanvasLocalCacheMode, ossEnabled: isGlobalOssUploadEnabled,
    upload: uploadGlobalMaterialFile, ossPatch: buildUrlOnlyNodePatch,
    async persist(...args) {
        const { persistReplacedInputImageToLocalCache } = await import('../../../../utils/inputImageReplaceLocalCache');
        return persistReplacedInputImageToLocalCache(...args);
    },
    invalidate: invalidateLazyContentCacheForRef,
    warn: (message, error) => {
        console.warn('[InputMedia] ' + message, error);
        showAppToast('error', message);
    },
};

