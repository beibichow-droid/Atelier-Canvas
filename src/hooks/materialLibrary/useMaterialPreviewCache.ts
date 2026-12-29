import { useLayoutEffect, useState } from 'react';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';
import { shouldInvalidateMaterialPreviewCache } from '../../utils/materialLibraryDisplayPreview';
import { protectMaterialLibraryBlobUrl, unprotectMaterialLibraryBlobUrl } from '../../utils/materialLibraryBlobRegistry';
import { createMaterialPreviewCache } from './previewCache';

/** Browser resource ownership, separate from folder IO and canvas asset ownership. */
export function useMaterialPreviewCache() {
    const [cache] = useState(() => createMaterialPreviewCache<MaterialLibraryAsset>({
        load: async asset => {
            const { resolveMaterialLibraryPreviewCandidates } = await import('../../utils/materialLibraryCanvasResolve');
            return resolveMaterialLibraryPreviewCandidates(asset);
        },
        isInvalid: shouldInvalidateMaterialPreviewCache,
        protect: protectMaterialLibraryBlobUrl,
        release: url => {
            unprotectMaterialLibraryBlobUrl(url);
            try { URL.revokeObjectURL(url); } catch { /* best-effort browser cleanup */ }
        },
    }));
    useLayoutEffect(() => {
        cache.activate();
        return cache.dispose;
    }, [cache]);
    return cache;
}
