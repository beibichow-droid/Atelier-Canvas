import type { HistoryItem } from '../../types';
import { yieldToMain } from '../../utils/yieldToMain';
import { getHistoryItemSortTime } from '../../utils/historySort';
import { materialAspectRatio } from './batchManageLayout';

export function matchesBatchLibraryFilters(item: HistoryItem, model: string, days: number, ratio: string, now: number) {
    if (model && (item.modelName?.trim() || '未知模型') !== model) return false;
    const timestamp = getHistoryItemSortTime(item);
    if (days && (!timestamp || now - timestamp > days * 86400000)) return false;
    if (ratio) {
        const sourceRatio = (item.ratio || item.mjRatio || '').split(/[:/]/).map(Number);
        const hasDimensions = Number(item.width) > 0 && Number(item.height) > 0;
        const hasRatio = sourceRatio.length === 2 && sourceRatio.every(n => Number.isFinite(n) && n > 0);
        if (item.type === 'audio' || !(hasDimensions || hasRatio)) return false;
        const [w, h] = ratio.split(':').map(Number);
        if (Math.abs(materialAspectRatio({ ...item, mjImages: undefined }) - w / h) > .02) return false;
    }
    return true;
}

export function formatMaterialDuration(duration: number | undefined) {
    if (!duration || !Number.isFinite(duration) || duration < 0) return '';
    const seconds = Math.floor(duration);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export type BatchItemResolvePatch = {
    main?: string;
    poster?: string;
    mj?: string[];
    audio?: string;
    localCached?: boolean;
    blobUrls?: string[];
};

type CatalogPage = { items: HistoryItem[]; offset: number; limit: number; hasMore: boolean };

/** Publish the first page immediately, then yield between pages without limiting full-library search. */
export async function readBatchCatalogPages(
    loadPage: (offset: number) => Promise<CatalogPage>,
    onPage: (page: CatalogPage, first: boolean) => void,
    isCurrent: () => boolean,
) {
    let offset = 0;
    while (isCurrent()) {
        const page = await loadPage(offset);
        if (!isCurrent()) return;
        onPage(page, offset === 0);
        if (!page.hasMore) return;
        const next = page.offset + page.limit;
        if (next <= offset) throw new Error('素材目录分页未前进');
        offset = next;
        await yieldToMain();
    }
}

export function indexBatchAssetOwners(items: HistoryItem[]) {
    const index = new Map<string, HistoryItem[]>();
    for (const item of items) {
        const ids = [item.id, item._assetId, item._thumbnailAssetId, item._audioAssetId, ...(item._mjAssetIds || [])].filter(Boolean) as string[];
        const keys = new Set([
            ...ids.flatMap(id => [id, `preview_${id}`, `thumb_${id}`, `${id}_thumbnail`]),
            item.url, item.originalUrl, item.thumbnailUrl, item.videoPosterUrl, item.audioUrl, ...(item.mjImages || []),
        ].filter(Boolean) as string[]);
        for (const key of keys) {
            const owners = index.get(key);
            if (owners) owners.push(item);
            else index.set(key, [item]);
        }
    }
    return index;
}

function mediaKey(item: HistoryItem) {
    return JSON.stringify([item.status, item.url, item.originalUrl, item.thumbnailUrl, item.videoPosterUrl,
        item._assetId, item._thumbnailAssetId, item._audioAssetId, item._mjAssetIds, item.mjImages, item.mjThumbnails,
        item.audioUrl, item._ossRemoteUrl, item._ossThumbnailUrl]);
}

/** One bounded queue per open library. Refreshes keep the existing cover until its replacement is ready. */
export function createBatchMediaQueue(
    resolve: (item: HistoryItem) => Promise<BatchItemResolvePatch>,
    apply: (id: string, patch: BatchItemResolvePatch) => void,
    onError: (id: string, error: unknown) => void,
) {
    const pending = new Map<string, HistoryItem>();
    const running = new Map<string, { key: string; refresh?: HistoryItem }>();
    const resolved = new Map<string, string>();
    let generation = 0;

    function request(item: HistoryItem, refresh = false) {
        const key = mediaKey(item);
        const active = running.get(item.id);
        if (active) {
            if (refresh || active.key !== key) active.refresh = item;
            return;
        }
        if (!refresh && resolved.get(item.id) === key) return;
        pending.set(item.id, item);
        drain();
    }

    function drain() {
        while (running.size < 10 && pending.size) {
            const item = pending.values().next().value!;
            pending.delete(item.id);
            const task = { key: mediaKey(item), refresh: undefined as HistoryItem | undefined };
            const session = generation;
            running.set(item.id, task);
            void resolve(item).then(patch => {
                if (session !== generation) {
                    patch.blobUrls?.forEach(url => URL.revokeObjectURL(url));
                    return;
                }
                resolved.set(item.id, task.key);
                apply(item.id, patch);
            }).catch(error => {
                if (session === generation) onError(item.id, error);
            }).finally(() => {
                if (session !== generation) return;
                running.delete(item.id);
                if (task.refresh) request(task.refresh, true);
                drain();
            });
        }
    }

    return {
        request,
        refresh(item: HistoryItem) {
            // Unvisited items will resolve when mounted; a background save must not load the entire library.
            if (resolved.has(item.id) || running.has(item.id) || pending.has(item.id)) request(item, true);
        },
        reset() {
            generation++;
            pending.clear();
            running.clear();
            resolved.clear();
        },
    };
}
