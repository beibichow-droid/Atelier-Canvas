import type { PoseReferenceItem } from '../config/poseReferenceLibrary';
import { materialKindFromName } from '../config/materialLibrary';
import { buildEagleFilePath, getEagleFolders, getEagleItems, getEagleLibraryInfo, type EagleFolder, type EagleItem } from './eagleService';

export function eagleItemToMaterial(item: EagleItem, libraryPath: string, names: Map<string, string>): PoseReferenceItem {
    const ext = item.ext.toLowerCase();
    return {
        id: `eagle:${item.id}`, title: item.name, imageUrl: '',
        category: item.folders.map(id => names.get(id)).filter(Boolean).join(' / ') || '未分类',
        kind: ['avif', 'apng', 'ico'].includes(ext) ? 'image' : materialKindFromName(`file.${ext}`),
        filePath: buildEagleFilePath(libraryPath, item), ext, size: item.size,
        width: item.width, height: item.height, duration: item.duration,
        tags: item.tags, annotation: item.annotation, folders: item.folders, noThumbnail: item.noThumbnail,
        modificationTime: item.modificationTime,
    };
}

export function withEagleFolderCounts(folders: EagleFolder[], counts: Map<string, number>, descendantCounts: Map<string, number>): EagleFolder[] {
    return folders.map(folder => {
        const children = withEagleFolderCounts(folder.children || [], counts, descendantCounts);
        const imageCount = counts.get(folder.id) || 0;
        return { ...folder, children, imageCount, descendantImageCount: descendantCounts.get(folder.id) || 0 };
    });
}

/** 只分页读取元数据；不扫描磁盘、不加载原文件或全库缩略图。 */
export async function loadEagleLibrary(onProgress: (count: number) => void, current: () => boolean) {
    const [folders, info] = await Promise.all([getEagleFolders(), getEagleLibraryInfo()]);
    const names = new Map<string, string>();
    const parents = new Map<string, string | undefined>();
    const visit = (rows: EagleFolder[], parent?: string) => rows.forEach(folder => {
        names.set(folder.id, folder.name);
        parents.set(folder.id, parent);
        visit(folder.children || [], folder.id);
    });
    visit(folders);
    const items: PoseReferenceItem[] = [], seen = new Set<string>(), counts = new Map<string, number>();
    const descendantCounts = new Map<string, number>();
    const limit = 1000;
    // Eagle 的 offset 是页号（0、1、2…），不是已读取的条目数。
    for (let offset = 0; current(); offset++) {
        const page = await getEagleItems({ limit, offset, orderBy: 'CREATEDATE' });
        if (!current()) return null;
        let added = 0;
        for (const item of page) {
            if (seen.has(item.id)) continue;
            seen.add(item.id); added++;
            if (item.isDeleted) continue;
            items.push(eagleItemToMaterial(item, info.library.path, names));
            const ancestors = new Set<string>();
            for (const id of new Set(item.folders)) {
                counts.set(id, (counts.get(id) || 0) + 1);
                for (let parent: string | undefined = id; parent && !ancestors.has(parent); parent = parents.get(parent)) ancestors.add(parent);
            }
            for (const id of ancestors) descendantCounts.set(id, (descendantCounts.get(id) || 0) + 1);
        }
        onProgress(items.length);
        if (page.length < limit) {
            const latest = await getEagleLibraryInfo();
            if (!current()) return null;
            if (latest.library.path !== info.library.path) throw new Error('Eagle 已切换资源库，请刷新后重试');
            return { items, folders: withEagleFolderCounts(folders, counts, descendantCounts), libraryPath: info.library.path };
        }
        if (!added) throw new Error('Eagle 分页未推进，请刷新后重试');
    }
    return null;
}
