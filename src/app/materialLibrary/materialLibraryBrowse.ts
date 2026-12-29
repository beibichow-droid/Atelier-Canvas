import type { MaterialLibraryAsset, MaterialLibraryFolder, MaterialLibraryKind } from '../../config/materialLibrary';

export type MaterialKindFilter = 'all' | MaterialLibraryKind;

export type MaterialLibraryBrowseAction =
    | { type: 'openFolder'; path: string }
    | { type: 'goToPath'; path: string | null }
    | { type: 'backToParent'; parentPath: string | null }
    | { type: 'backToFolders' }
    | { type: 'selectAsset'; asset: MaterialLibraryAsset }
    | { type: 'closePreview' };

export type MaterialLibraryBrowseState = {
    drillPath: string | null;
    previewAsset: MaterialLibraryAsset | null;
};

export type MaterialBrowseAsset = {
    asset: MaterialLibraryAsset;
    parentPath: string;
};

export type MaterialBrowseCrumb = {
    name: string;
    path: string;
};

export type MaterialBrowseView = {
    isDrillDown: boolean;
    isSearching: boolean;
    currentFolder: MaterialLibraryFolder;
    parentFolder: MaterialLibraryFolder | null;
    crumbs: MaterialBrowseCrumb[];
    folders: MaterialLibraryFolder[];
    assets: MaterialBrowseAsset[];
};

export const MATERIAL_APPLY_ALL_CONFIRM_THRESHOLD = 12;

export const initialMaterialLibraryBrowseState = (): MaterialLibraryBrowseState => ({
    drillPath: null,
    previewAsset: null,
});

export function materialLibraryBrowseReducer(
    state: MaterialLibraryBrowseState,
    action: MaterialLibraryBrowseAction
): MaterialLibraryBrowseState {
    switch (action.type) {
        case 'openFolder':
            return { drillPath: action.path, previewAsset: null };
        case 'goToPath':
            return { drillPath: action.path, previewAsset: null };
        case 'backToParent':
            return { drillPath: action.parentPath, previewAsset: null };
        case 'backToFolders':
            return { drillPath: null, previewAsset: null };
        case 'selectAsset':
            return { ...state, previewAsset: action.asset };
        case 'closePreview':
            return { ...state, previewAsset: null };
        default:
            return state;
    }
}

export function dispatchMaterialLibraryBrowseEffects(
    action: MaterialLibraryBrowseAction,
    effects: { selectFolder: (path: string | null) => void }
): void {
    switch (action.type) {
        case 'openFolder':
            effects.selectFolder(action.path);
            break;
        case 'goToPath':
            effects.selectFolder(action.path);
            break;
        case 'backToParent':
            effects.selectFolder(action.parentPath);
            break;
        case 'backToFolders':
            effects.selectFolder(null);
            break;
        default:
            break;
    }
}

export function getMaterialSearchTerms(search: string): string[] {
    return search
        .trim()
        .toLocaleLowerCase()
        .split(/\s+/)
        .filter(Boolean);
}

export function assetMatchesSearch(asset: MaterialLibraryAsset, searchTerms: string[]): boolean {
    if (searchTerms.length === 0) return true;
    const assetName = asset.name.toLocaleLowerCase();
    return searchTerms.every((term) => assetName.includes(term));
}

export function folderMatchesSearch(folder: MaterialLibraryFolder, searchTerms: string[]): boolean {
    if (searchTerms.length === 0) return true;
    const folderName = folder.name.toLocaleLowerCase();
    return searchTerms.every((term) => folderName.includes(term));
}

export function folderHasListMatch(
    folder: MaterialLibraryFolder,
    searchTerms: string[],
    kindFilter: MaterialKindFilter
): boolean {
    const assetOk = (asset: MaterialLibraryAsset) =>
        assetMatchesSearch(asset, searchTerms) && (kindFilter === 'all' || asset.kind === kindFilter);
    if (folder.assets.some(assetOk)) return true;
    if (searchTerms.length > 0 && folderMatchesSearch(folder, searchTerms)) return true;
    return folder.children.some((child) => folderHasListMatch(child, searchTerms, kindFilter));
}

export function isMaterialLibraryFavoritesFolder(name: string): boolean {
    const normalized = name.trim().toLowerCase();
    return normalized === '收藏' || normalized === 'favorites';
}

export function findFolderAndParent(
    root: MaterialLibraryFolder,
    path: string | null
): { folder: MaterialLibraryFolder; parent: MaterialLibraryFolder | null } {
    if (!path || path === root.path) return { folder: root, parent: null };
    const walk = (
        folder: MaterialLibraryFolder,
        parent: MaterialLibraryFolder | null
    ): { folder: MaterialLibraryFolder; parent: MaterialLibraryFolder | null } | null => {
        if (folder.path === path) return { folder, parent };
        for (const child of folder.children) {
            const hit = walk(child, folder);
            if (hit) return hit;
        }
        return null;
    };
    return walk(root, null) ?? { folder: root, parent: null };
}

export function buildMaterialBreadcrumbs(
    root: MaterialLibraryFolder,
    currentPath: string
): MaterialBrowseCrumb[] {
    const chain: MaterialBrowseCrumb[] = [];
    const walk = (folder: MaterialLibraryFolder): boolean => {
        if (folder.path === currentPath) {
            if (folder.path !== root.path) chain.push({ name: folder.name, path: folder.path });
            return true;
        }
        for (const child of folder.children) {
            if (walk(child)) {
                if (folder.path !== root.path) chain.unshift({ name: folder.name, path: folder.path });
                return true;
            }
        }
        return false;
    };
    walk(root);
    return chain;
}

export function collectAllMaterialAssets(folder: MaterialLibraryFolder): MaterialBrowseAsset[] {
    const out: MaterialBrowseAsset[] = [];
    const walk = (current: MaterialLibraryFolder) => {
        for (const asset of current.assets) out.push({ asset, parentPath: current.path });
        for (const child of current.children) walk(child);
    };
    walk(folder);
    return out;
}

export function mergeFavoriteAssets(
    folder: MaterialLibraryFolder,
    favoritePaths: Set<string>,
    allAssets: MaterialBrowseAsset[]
): MaterialBrowseAsset[] {
    const seen = new Set<string>();
    const out: MaterialBrowseAsset[] = [];
    for (const asset of folder.assets) {
        seen.add(asset.path);
        out.push({ asset, parentPath: folder.path });
    }
    for (const item of allAssets) {
        if (!favoritePaths.has(item.asset.path) || seen.has(item.asset.path)) continue;
        seen.add(item.asset.path);
        out.push(item);
    }
    return out;
}

function collectMatchingFolders(
    folders: MaterialLibraryFolder[],
    searchTerms: string[],
    kindFilter: MaterialKindFilter
): MaterialLibraryFolder[] {
    const out: MaterialLibraryFolder[] = [];
    for (const folder of folders) {
        if (folderHasListMatch(folder, searchTerms, kindFilter)) out.push(folder);
        else out.push(...collectMatchingFolders(folder.children, searchTerms, kindFilter));
    }
    return out;
}

export function collectMaterialBrowseView(args: {
    tree: MaterialLibraryFolder;
    drillPath: string | null;
    searchTerms: string[];
    kindFilter: MaterialKindFilter;
    favoritePaths: Set<string>;
}): MaterialBrowseView {
    const { tree, drillPath, searchTerms, kindFilter, favoritePaths } = args;
    const isSearching = searchTerms.length > 0;
    const located = findFolderAndParent(tree, drillPath);
    const currentFolder = located.folder;
    const isDrillDown = currentFolder.path !== tree.path;
    const parentFolder = located.parent;
    const crumbs = isDrillDown ? buildMaterialBreadcrumbs(tree, currentFolder.path) : [];
    const assetOk = (asset: MaterialLibraryAsset) =>
        assetMatchesSearch(asset, searchTerms) && (kindFilter === 'all' || asset.kind === kindFilter);

    if (isSearching) {
        return {
            isDrillDown,
            isSearching,
            currentFolder,
            parentFolder,
            crumbs,
            folders: collectMatchingFolders(tree.children, searchTerms, kindFilter),
            assets: collectAllMaterialAssets(tree).filter(({ asset }) => assetOk(asset)),
        };
    }

    if (!isDrillDown) {
        const folders =
            kindFilter === 'all'
                ? tree.children
                : tree.children.filter((folder) => {
                      if (folderHasListMatch(folder, [], kindFilter)) return true;
                      if (!isMaterialLibraryFavoritesFolder(folder.name) || favoritePaths.size === 0) return false;
                      return collectAllMaterialAssets(tree).some(
                          ({ asset }) => favoritePaths.has(asset.path) && asset.kind === kindFilter
                      );
                  });
        return {
            isDrillDown,
            isSearching,
            currentFolder: tree,
            parentFolder: null,
            crumbs,
            folders,
            assets: tree.assets.filter(assetOk).map((asset) => ({ asset, parentPath: tree.path })),
        };
    }

    let assets: MaterialBrowseAsset[] = currentFolder.assets.map((asset) => ({
        asset,
        parentPath: currentFolder.path,
    }));
    if (isMaterialLibraryFavoritesFolder(currentFolder.name)) {
        assets = mergeFavoriteAssets(currentFolder, favoritePaths, collectAllMaterialAssets(tree));
    }

    return {
        isDrillDown,
        isSearching,
        currentFolder,
        parentFolder,
        crumbs,
        folders:
            kindFilter === 'all'
                ? currentFolder.children
                : currentFolder.children.filter((folder) => folderHasListMatch(folder, [], kindFilter)),
        assets: assets.filter(({ asset }) => assetOk(asset)),
    };
}

export function remapFavoritePaths(paths: Set<string>, oldPath: string, nextPath: string | null, directory = false): Set<string> {
    const normalize = (path: string) => path.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
    const old = normalize(oldPath);
    let changed = false;
    const next = new Set<string>();
    for (const path of paths) {
        const value = normalize(path);
        if (value === old || (directory && value.startsWith(`${old}/`))) {
            changed = true;
            if (nextPath) next.add(nextPath.replace(/[/\\]$/, '') + path.slice(old.length));
        } else next.add(path);
    }
    return changed ? next : paths;
}

export async function downloadMaterialLibraryAsset(
    asset: MaterialLibraryAsset,
    getPreviewUrl: (asset: MaterialLibraryAsset) => Promise<string | null>
): Promise<boolean> {
    const url = await getPreviewUrl(asset);
    if (!url) return false;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = asset.name;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
}

export function formatMaterialDuration(sec: number | null | undefined): string {
    if (sec == null || !Number.isFinite(sec) || sec <= 0) return '未知';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
}
