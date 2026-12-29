import { invoke } from '@tauri-apps/api/core';
import type { HistoryItem } from '../../types';
import { pickHistoryOssThumbUrl, pickHistoryMjSlotThumbUrl, readHistoryHybridListThumbnail } from '../../utils/globalOssMaterial';

export type SearchEntry = { id: string; fingerprint: string };
export type SearchHit = { id: string; score: number };
export type SearchStatus = { ready: boolean; root: string; entries: SearchEntry[] };
export type InstallProgress = { running: boolean; root: string; phase: string; downloaded: number; total: number; error: string };
export type SearchMode = 'oss' | 'local';

export function visualItems(items: HistoryItem[]): HistoryItem[] {
    return items.filter(item => (item.type === 'image' || item.type === 'video') && (!item.status || item.status === 'completed'));
}

function cover(item: HistoryItem): string {
    if (item.mjImages && item.mjImages.length > 1) {
        return pickHistoryMjSlotThumbUrl(item, item.selectedMjImageIndex ?? 0) || '';
    }
    return pickHistoryOssThumbUrl(item) || item._ossThumbnailUrl || item.thumbnailUrl || item.videoPosterUrl || '';
}

export function entryFor(item: HistoryItem): SearchEntry {
    // IDs remain owned by history; changed selected MJ cover must invalidate its embedding.
    return { id: item.id, fingerprint: JSON.stringify([item.type, item._assetId, item.selectedMjImageIndex, item._mjAssetIds, cover(item)]) };
}

export function pendingEntries(items: HistoryItem[], indexed: SearchEntry[]): HistoryItem[] {
    const known = new Map(indexed.map(entry => [entry.id, entry.fingerprint]));
    return items.filter(item => known.get(item.id) !== entryFor(item).fingerprint);
}

export function rankVisualItems<T extends { id: string }>(items: T[], hits: SearchHit[]): T[] {
    const scores = new Map(hits.map(hit => [hit.id, hit.score]));
    // Filter before limiting: a video/model/favorite filter must not lose its matches to other types.
    return items.filter(item => scores.has(item.id)).sort((a, b) => scores.get(b.id)! - scores.get(a.id)!).slice(0, 40);
}

async function thumbnailSource(item: HistoryItem): Promise<string> {
    const local = await readHistoryHybridListThumbnail(item);
    if (local) {
        if (local.startsWith('data:image/')) return local;
        if (!/^https?:/i.test(local) || /^https?:\/\/asset\.localhost\//i.test(local)) {
            const response = await fetch(local);
            if (!response.ok) throw new Error('本地缩略图读取失败');
            const blob = await response.blob();
            if (blob.size > 8 * 1024 * 1024) throw new Error('本地缩略图过大');
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error('本地缩略图读取失败'));
                reader.readAsDataURL(blob);
            });
        }
    }
    const remote = cover(item);
    if (!remote) throw new Error('此素材暂时没有可用封面');
    return remote;
}

export const searchStatus = (mode: SearchMode) => invoke<SearchStatus>('material_search_status', { mode });
export const prepareSearch = () => invoke<void>('material_search_install');
export const installProgress = () => invoke<InstallProgress>('material_search_install_status');
export const cancelInstall = () => invoke<void>('material_search_install_cancel');
export const releaseSearch = () => invoke<void>('material_search_release');
export const pruneSearch = (mode: SearchMode, entries: SearchEntry[]) => invoke<void>('material_search_prune', { mode, entries });
export const querySearch = (mode: SearchMode, query: string, entries: SearchEntry[]) => invoke<SearchHit[]>('material_search_query', { mode, query, entries });
export async function indexItem(mode: SearchMode, item: HistoryItem): Promise<void> {
    const source = await thumbnailSource(item);
    await invoke('material_search_index', { mode, entry: entryFor(item), source });
}
