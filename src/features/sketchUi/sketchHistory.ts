import { invoke } from '@tauri-apps/api/core';
import type { HistoryItem } from '../../types';
import { ensureHistorySqlite } from '../../utils/historySqlite';
import { rememberDeletedHistoryIds } from '../../utils/historyPersistence';
import { isTeachingMode } from '../../utils/teachingMode';

export type SketchImage = HistoryItem & { sketchTitle: string; sketchLayer: string };
export type SketchHistoryPage = { items: SketchImage[]; total: number; hasMore: boolean };
export const SKETCH_PAGE_SIZE = 24;

async function requireSqlite() {
    if (!await ensureHistorySqlite()) throw new Error('无法打开 Atelier 图片历史数据库，请检查缓存目录后重试。');
}

export async function registerSketchImageSource(nodeId: string, title: string, layerName: string) {
    await requireSqlite();
    await invoke('history_db_register_sketch_source', { nodeId, title: title.trim().slice(0, 200), layerName: layerName.trim().slice(0, 200) });
}

export async function readSketchHistory(offset: number) {
    await requireSqlite();
    return invoke<SketchHistoryPage>('history_db_sketch_page', { offset, limit: SKETCH_PAGE_SIZE, teachingOnly: isTeachingMode() });
}

export async function clearSketchHistory() {
    await requireSqlite();
    const ids = await invoke<string[]>('history_db_clear_sketch_images', { teachingOnly: isTeachingMode() });
    // Keep the session's deletion filter in sync without tombstoning shared media URLs.
    rememberDeletedHistoryIds(ids);
    return ids;
}
