import type { HistoryItem } from '../../types';
import type { HistoryStorageMode } from '../../utils/historySqlite';
import { HISTORY_PAGE_SIZE } from '../../utils/historyListLoadPolicy';
import { initializeHistory } from '../../utils/stateInitializers';
import { healStaleGeneratingHistoryList } from '../../utils/historyTaskLifecycle';

export async function readHistoryLoadPage(mode: HistoryStorageMode, offset: number, limit: number) {
    const { loadHistoryPage } = await import('../../utils/historyPersistence');
    const { sanitizeHistoryItemOnLoad } = await import('../../utils/globalOssMaterial');
    const page = await loadHistoryPage({ storageMode: mode, offset, limit });
    return { ...page, items: healStaleGeneratingHistoryList(page.items.map(sanitizeHistoryItemOnLoad)) };
}
export async function readHistoryColdPage(mode: HistoryStorageMode, startup: boolean) {
    if (!startup) return readHistoryLoadPage(mode, 0, HISTORY_PAGE_SIZE);
    let items: HistoryItem[] = [];
    let page = { items, offset: 0, limit: HISTORY_PAGE_SIZE, hasMore: false, total: 0 };
    try {
        const { ensureHistorySqliteMigrated, loadHistoryPage, loadHistoryFromAllSources } = await import('../../utils/historyPersistence');
        await ensureHistorySqliteMigrated();
        page = await loadHistoryPage({ storageMode: mode, offset: 0, limit: HISTORY_PAGE_SIZE });
        items = page.items;
        if (!items.length) items = await loadHistoryFromAllSources();
        if (!items.length) items = initializeHistory();
        else {
            const { sanitizeHistoryItemOnLoad } = await import('../../utils/globalOssMaterial');
            items = items.map(sanitizeHistoryItemOnLoad);
        }
    } catch (error) {
        console.warn('[History] 冷启动读取失败，使用兼容历史:', error);
        items = initializeHistory();
    }
    return { ...page, items: healStaleGeneratingHistoryList(items) };
}
