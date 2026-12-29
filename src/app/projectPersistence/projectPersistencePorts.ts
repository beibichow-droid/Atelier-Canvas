import { saveProject, saveProjectAutosavePatch } from '../../utils/projectStore';
import { beginProjectAssetWriteSession, endProjectAssetWriteSession } from '../../utils/projectFileStore';
import { clearProjectMediaResolveCaches, clearProjectSaveMediaResolveCache } from '../../utils/projectLocalAssetResolve';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { prepareLocalCacheReferencePayload } from '../../utils/projectLocalRefPersist';
import { extractOversizedMediaWithManifest } from '../../utils/projectAssetManifest';
import { createProjectSnapshotId } from '../../utils/projectAutosavePatch';

/** IO adapter only. Serialization services have no React state or project identity ownership. */
export const projectPersistencePorts = {
    saveSnapshot: saveProject,
    savePatch: saveProjectAutosavePatch,
    beginAssetWrite: beginProjectAssetWriteSession,
    endAssetWrite: endProjectAssetWriteSession,
    clearResolveCaches: clearProjectMediaResolveCaches,
    clearSaveCache: clearProjectSaveMediaResolveCache,
    isOss: isGlobalOssUploadEnabled,
    prepareLocalRefs: prepareLocalCacheReferencePayload,
    extractOversizedMedia: extractOversizedMediaWithManifest,
    createSnapshotId: createProjectSnapshotId,
    stringify: (value: unknown): string => JSON.stringify(value),
    now: () => Date.now(),
    flushLocalCache: async () => {
        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        await localCacheManager.flushPendingAssets({ force: true });
        await localCacheManager.flushManifest({ force: true });
        // Original nonblocking, throttled repair; the durable flush above must be awaited.
        void localCacheManager.pruneMissingManifestAssets().catch(() => {});
    },
};

export type ProjectPersistencePorts = typeof projectPersistencePorts;
