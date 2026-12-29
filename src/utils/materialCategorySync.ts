/**
 * 批量素材管理中的分类名称与素材→分类映射（生成历史批量整理用）。
 * AI 绘画 / 视频 `@` 资产库已改为从磁盘素材库目录拉取，不再读取本模块。
 * 同窗口内 localStorage 更新不会触发 `storage` 事件，故在写入后派发自定义事件以便实时同步。
 */

export const BATCH_CATEGORY_NAMES_KEY = 'qiaodoumayi_batch_category_names';
export const BATCH_ITEM_CATEGORY_MAP_KEY = 'qiaodoumayi_batch_item_category_map';
export const MATERIAL_CATEGORY_CHANGED_EVENT = 'qiaodoumayi-material-category-changed';

export function notifyMaterialCategoryChanged(): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new Event(MATERIAL_CATEGORY_CHANGED_EVENT));
}

export function readMaterialCategoryStateFromLocalStorage(): {
    categoryNames: string[];
    itemCategoryMap: Record<string, string>;
} {
    let categoryNames: string[] = [];
    let itemCategoryMap: Record<string, string> = {};
    try {
        const rawNames = localStorage.getItem(BATCH_CATEGORY_NAMES_KEY);
        const parsedNames = rawNames ? JSON.parse(rawNames) : [];
        if (Array.isArray(parsedNames) && parsedNames.length > 0) {
            categoryNames = parsedNames.map((x: unknown) => String(x || '').trim()).filter(Boolean);
        }
    } catch {
        /* ignore */
    }
    try {
        const rawMap = localStorage.getItem(BATCH_ITEM_CATEGORY_MAP_KEY);
        const parsedMap = rawMap ? JSON.parse(rawMap) : {};
        if (parsedMap && typeof parsedMap === 'object') {
            itemCategoryMap = parsedMap as Record<string, string>;
        }
    } catch {
        /* ignore */
    }
    return { categoryNames, itemCategoryMap };
}
