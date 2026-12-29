import type { MaterialLibraryAsset, MaterialLibraryFolder, MaterialLibraryKind } from '../config/materialLibrary';
import { MATERIAL_LIBRARY_DEFAULT_FOLDERS } from '../config/materialLibrary';

export type MaterialAtMentionEntry = {
    id: string;
    name: string;
    category: string;
    materialAsset: MaterialLibraryAsset;
    canvasMediaKind: 'image' | 'video';
};

/** 仅收录各顶层文件夹（及子文件夹）内素材，按顶层文件夹名分类；不展示「未分类」 */
export function collectMaterialAtMentionEntries(
    tree: MaterialLibraryFolder | null,
    options?: { kinds?: MaterialLibraryKind[] }
): MaterialAtMentionEntry[] {
    if (!tree) return [];
    const kinds = options?.kinds ?? ['image', 'video'];
    const kindSet = new Set(kinds);
    const items: MaterialAtMentionEntry[] = [];

    const pushAsset = (asset: MaterialLibraryAsset, category: string) => {
        if (!kindSet.has(asset.kind)) return;
        const baseName = asset.name.replace(/\.[^/.]+$/, '') || asset.name;
        items.push({
            id: asset.path,
            name: baseName,
            category,
            materialAsset: asset,
            canvasMediaKind: asset.kind === 'video' ? 'video' : 'image',
        });
    };

    const walk = (folder: MaterialLibraryFolder, topCategory: string) => {
        for (const asset of folder.assets) pushAsset(asset, topCategory);
        for (const child of folder.children) walk(child, topCategory);
    };

    for (const child of tree.children) walk(child, child.name);

    return items;
}

/** @ 资产库分类列表：与素材库侧栏顶层文件夹一致 */
export function getMaterialAtMentionCategoryNames(tree: MaterialLibraryFolder | null): string[] {
    if (!tree || tree.children.length === 0) return [...MATERIAL_LIBRARY_DEFAULT_FOLDERS];
    return tree.children.map((c) => c.name);
}
