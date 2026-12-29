import type { MaterialLibraryAsset, MaterialLibraryFolder } from '../../config/materialLibrary';

export function buildFolderIndex(tree: MaterialLibraryFolder) {
    const folderByPath = new Map<string, MaterialLibraryFolder>();
    const parentByPath = new Map<string, MaterialLibraryFolder | null>();
    const assetByPath = new Map<string, MaterialLibraryAsset>();
    const allFolders: MaterialLibraryFolder[] = [];
    const walk = (folder: MaterialLibraryFolder, parent: MaterialLibraryFolder | null) => {
        folderByPath.set(folder.path, folder);
        parentByPath.set(folder.path, parent);
        allFolders.push(folder);
        // Preserve the previous first-match lookup semantics for duplicate paths.
        for (const asset of folder.assets) if (!assetByPath.has(asset.path)) assetByPath.set(asset.path, asset);
        for (const child of folder.children) walk(child, folder);
    };
    walk(tree, null);
    return { folderByPath, parentByPath, assetByPath, allFolders };
}

export type FolderIndex = ReturnType<typeof buildFolderIndex>;
