export const STUDIO_SEARCH_OPEN_EVENT = 'studio-search-open';
export const openStudioSearch = () => window.dispatchEvent(new Event(STUDIO_SEARCH_OPEN_EVENT));

export const STUDIO_SEARCH_TABS = ['全部', '操作', '对话', '画布', '工作区', '工具'] as const;
export type StudioSearchTab = typeof STUDIO_SEARCH_TABS[number];
export type StudioSearchItem = {
    id: string;
    category: Exclude<StudioSearchTab, '全部'>;
    title: string;
    detail: string;
    keywords?: string;
    updatedAt?: number;
    run: () => void | Promise<unknown>;
};

export function filterStudioSearch(items: StudioSearchItem[], tab: StudioSearchTab, query: string) {
    const words = query.replace(/\0/g, '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return items.filter(item => {
        if (tab !== '全部' && item.category !== tab) return false;
        if (!words.length) return true;
        const text = `${item.title}\n${item.detail}\n${item.keywords || ''}`.toLocaleLowerCase();
        return words.every(word => text.includes(word));
    })
        .sort((a, b) => STUDIO_SEARCH_TABS.indexOf(a.category) - STUDIO_SEARCH_TABS.indexOf(b.category)
            || (b.updatedAt || 0) - (a.updatedAt || 0));
}
