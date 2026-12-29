import type { HistoryItem } from '../../types';

function sameStrings(a?: string[] | null, b?: string[] | null): boolean {
    if (a === b || (!a?.length && !b?.length)) return true;
    return !!a && !!b && a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Persistence policy only. Progress stays in the task runtime; this never changes React history. */
export function planHistoryPersistence(previous: HistoryItem[], next: HistoryItem[]) {
    const previousById = new Map(previous.map((item) => [String(item.id), item]));
    // Do not use some(): every terminal item in a single React commit needs the immediate UPSERT.
    const terminal = next.filter((item) => {
        if (item.status !== 'completed' && item.status !== 'failed') return false;
        const old = previousById.get(String(item.id));
        return old?.status !== 'completed' && old?.status !== 'failed';
    });
    const changed = terminal.length > 0 || next.length !== previous.length || next.some((item) => {
        const old = previousById.get(String(item.id));
        if (!old) return true;
        return old.status !== item.status || old.url !== item.url || old.thumbnailUrl !== item.thumbnailUrl ||
            old.videoPosterUrl !== item.videoPosterUrl || old.errorMsg !== item.errorMsg ||
            String(old.remoteTaskId || '') !== String(item.remoteTaskId || '') ||
            String(old.falModelPath || '') !== String(item.falModelPath || '') ||
            old.apiConfig?.modelId !== item.apiConfig?.modelId || old.apiConfig?.baseUrl !== item.apiConfig?.baseUrl ||
            old.mjNeedsSplit !== item.mjNeedsSplit || old._assetId !== item._assetId ||
            old._ossThumbnailUrl !== item._ossThumbnailUrl || old._ossRemoteUrl !== item._ossRemoteUrl ||
            old.studioTool !== item.studioTool || old.sceneGeneration !== item.sceneGeneration || old.eightDirections !== item.eightDirections ||
            old.photoCraftProjectAssetId !== item.photoCraftProjectAssetId ||
            old.photoCraftCloudProject !== item.photoCraftCloudProject ||
            old.harnessImage !== item.harnessImage ||
            old.pixelCharacter !== item.pixelCharacter ||
            old.imageMatte !== item.imageMatte ||
            old.videoFrames !== item.videoFrames ||
            old.freeSequence !== item.freeSequence ||
            old.starterCharacter !== item.starterCharacter ||
            old.hd2dCharacter !== item.hd2dCharacter ||
            old.effectLibrary !== item.effectLibrary ||
            old.tileAdjust !== item.tileAdjust ||
            old.spriteSheetAdjust !== item.spriteSheetAdjust ||
            old.gifMerge !== item.gifMerge ||
            old.hd2dOptimize !== item.hd2dOptimize ||
            old.mapStitch !== item.mapStitch ||
            old.terrainEditor !== item.terrainEditor ||
            old.proceduralTerrain !== item.proceduralTerrain ||
            old.layerComposer !== item.layerComposer ||
            old.spineLab !== item.spineLab ||
            old.imageProcess !== item.imageProcess ||
            old.assetFlow !== item.assetFlow ||
            old.frameTween !== item.frameTween ||
            old.pixelOptimize !== item.pixelOptimize ||
            old.characterActions !== item.characterActions ||
            !sameStrings(old.mjImages, item.mjImages) || !sameStrings(old.mjThumbnails, item.mjThumbnails) ||
            !sameStrings(old._mjAssetIds, item._mjAssetIds);
    });
    return { terminal, changed };
}
