import { useCallback } from 'react';
import {
    chooseMaterialLibraryRoot,
    createMaterialFolder,
    deleteMaterialAsset,
    deleteMaterialFolder,
    duplicateMaterialAsset,
    getMaterialLibraryRootPath,
    moveMaterialAsset,
    moveMaterialFolder,
    readMaterialAssetAsBlobUrl,
    renameMaterialAsset,
    renameMaterialFolder,
    duplicateMaterialFolder,
    setMaterialLibraryRootPath,
    writeBlobToFolder,
    importFilesToMaterialFolder,
} from '../config/materialLibrary';
import { syncPersistedMaterialReferences } from '../utils/materialLibraryPathSync';
import { readMaterialImageNaturalDimensions } from '../utils/materialLibraryDisplayPreview';
import { useMaterialPreviewCache } from './materialLibrary/useMaterialPreviewCache';
import { useMaterialDirectoryRuntime } from './materialLibrary/useMaterialDirectory';
import { loadMaterialDirectory, syncScannedMaterialBackupIndex } from './materialLibrary/directoryPorts';

const EMPTY_FOLDERS: import('../config/materialLibrary').MaterialLibraryFolder[] = [];

export function useMaterialLibrary(options?: { enabled?: boolean }) {
    const previewCache = useMaterialPreviewCache();
    const clearPreviewFor = previewCache.clear;
    const clearAllPreviews = previewCache.clearAll;
    const {
        rootPath, setRootPath, tree, index, directoryState, setSelectedFolderPath, refresh, isCurrentScanResult,
    } = useMaterialDirectoryRuntime(getMaterialLibraryRootPath, options?.enabled !== false, {
        load: loadMaterialDirectory, clearPreviews: clearAllPreviews, afterScan: syncScannedMaterialBackupIndex,
    });

    const chooseRoot = useCallback(async () => {
        const selected = await chooseMaterialLibraryRoot();
        if (!selected) return false;
        setMaterialLibraryRootPath(selected);
        setRootPath(selected);
        return true;
    }, []);

    const findAssetByPath = useCallback(
        (assetPath: string) => {
            return index?.assetByPath.get(assetPath) ?? null;
        },
        [index]
    );

    const getAssetPreview = useCallback(
        async (assetPath: string) => {
            const asset = findAssetByPath(assetPath);
            if (!asset) return null;
            if (asset.kind !== 'image' && asset.kind !== 'video' && asset.kind !== 'audio') return null;
            try {
                return await previewCache.get(asset);
            } catch (e) {
                console.warn('[useMaterialLibrary] 预览解析失败:', assetPath, e);
                return null;
            }
        },
        [previewCache, findAssetByPath]
    );

    /** 画布专用：每次从磁盘读取并生成独立 blob，不与侧栏预览缓存共用，避免节点清理导致裂图 */
    const getAssetPreviewForCanvas = useCallback(
        async (assetPath: string) => {
            const asset = findAssetByPath(assetPath);
            if (!asset) return null;
            if (asset.kind !== 'image' && asset.kind !== 'video' && asset.kind !== 'audio') return null;
            return readMaterialAssetAsBlobUrl(asset);
        },
        [findAssetByPath]
    );

    const getPreviewUrl = useCallback(
        async (asset: { path: string; kind?: string }) => {
            if (asset.kind && asset.kind !== 'image' && asset.kind !== 'video' && asset.kind !== 'audio') return null;
            return getAssetPreview(asset.path);
        },
        [getAssetPreview]
    );

    const getPreviewFallbackUrl = previewCache.getFallback;

    const importFiles = useCallback(
        async (targetFolderPath: string) => {
            const destPaths = await importFilesToMaterialFolder(targetFolderPath);
            await refresh(targetFolderPath);
            return destPaths.length;
        },
        [refresh]
    );

    /** 导入后解析为素材对象（供资源库等需要路径列表的调用方） */
    const importImageFiles = useCallback(
        async (targetFolderPath: string) => {
            const destPaths = await importFilesToMaterialFolder(targetFolderPath);
            if (!rootPath || destPaths.length === 0) return [];
            const folders = await refresh(targetFolderPath);
            if (!folders || !isCurrentScanResult(folders)) return [];
            const set = new Set(destPaths);
            return folders.flatMap((f) => f.assets).filter((a) => set.has(a.path) && a.kind === 'image');
        },
        [refresh, rootPath, isCurrentScanResult]
    );

    const createFolder = useCallback(
        async (parentPath: string, name: string) => {
            const created = await createMaterialFolder(parentPath, name);
            await refresh(created);
            return created;
        },
        [refresh]
    );

    const renameFolder = useCallback(
        async (folderPath: string, nextName: string) => {
            const renamed = await renameMaterialFolder(folderPath, nextName);
            await syncPersistedMaterialReferences(folderPath, renamed, { directory: true });
            await refresh(renamed);
            return renamed;
        },
        [refresh]
    );

    const deleteFolder = useCallback(
        async (folderPath: string) => {
            const parent = index?.parentByPath.get(folderPath);
            await deleteMaterialFolder(folderPath);
            await refresh(parent?.path || rootPath || null);
        },
        [index, refresh, rootPath]
    );

    const moveFolder = useCallback(
        async (folderPath: string, targetParentPath: string) => {
            const folder = index?.folderByPath.get(folderPath);
            if (!folder) return null;
            const moved = await moveMaterialFolder(folderPath, targetParentPath, folder.name);
            await syncPersistedMaterialReferences(folderPath, moved, { directory: true });
            await refresh(moved);
            return moved;
        },
        [index, refresh]
    );

    const duplicateFolder = useCallback(
        async (folderPath: string) => {
            const folder = index?.folderByPath.get(folderPath);
            const parent = index?.parentByPath.get(folderPath);
            if (!folder || !parent) return null;
            const copied = await duplicateMaterialFolder(folderPath, parent.path, folder.name);
            await refresh(copied);
            return copied;
        },
        [index, refresh]
    );

    const renameAsset = useCallback(
        async (assetPath: string, parentPath: string, nextName: string) => {
            clearPreviewFor(assetPath);
            const renamed = await renameMaterialAsset(assetPath, parentPath, nextName);
            const newFileName = renamed.split(/[/\\]/).pop() || nextName;
            await syncPersistedMaterialReferences(assetPath, renamed, { newFileName });
            clearPreviewFor(renamed);
            await refresh(parentPath);
            return renamed;
        },
        [clearPreviewFor, refresh]
    );

    const moveAsset = useCallback(
        async (assetPath: string, targetParentPath: string, assetName: string) => {
            clearPreviewFor(assetPath);
            const moved = await moveMaterialAsset(assetPath, targetParentPath, assetName);
            const newFileName = moved.split(/[/\\]/).pop() || assetName;
            await syncPersistedMaterialReferences(assetPath, moved, { newFileName });
            clearPreviewFor(moved);
            await refresh(targetParentPath);
            return moved;
        },
        [clearPreviewFor, refresh]
    );

    const duplicateAsset = useCallback(
        async (assetPath: string, parentPath: string, assetName: string) => {
            const duplicated = await duplicateMaterialAsset(assetPath, parentPath, assetName);
            await refresh(parentPath);
            return duplicated;
        },
        [refresh]
    );

    const removeAsset = useCallback(
        async (assetPath: string, parentPath: string) => {
            clearPreviewFor(assetPath);
            await deleteMaterialAsset(assetPath);
            await refresh(parentPath);
        },
        [clearPreviewFor, refresh]
    );

    const writeBlob = useCallback(
        async (folderPath: string, fileName: string, blob: Blob) => {
            const p = await writeBlobToFolder(folderPath, fileName, blob);
            await refresh(folderPath);
            return p;
        },
        [refresh]
    );

    return {
        rootPath,
        setRootPath,
        tree,
        directoryState,
        setSelectedFolderPath,
        allFolders: index?.allFolders || EMPTY_FOLDERS,
        chooseRoot,
        refresh,
        isCurrentScanResult,
        clearAllPreviews,
        clearPreviewFor,
        getAssetPreview,
        getAssetPreviewForCanvas,
        getPreviewUrl,
        getPreviewFallbackUrl,
        readMaterialImageNaturalDimensions,
        createFolder,
        renameFolder,
        moveFolder,
        duplicateFolder,
        deleteFolder,
        renameAsset,
        moveAsset,
        duplicateAsset,
        deleteAsset: removeAsset,
        writeBlobToFolder: writeBlob,
        importFiles,
        importImageFiles,
    };
}
