import type { HistoryItem } from '../../types';
import { filterHistoryByCurrentStorageMode } from '../../utils/globalOssMaterial';
import { getKnownQiniuCdnDomainHosts, getOssConfigEpoch } from '../../utils/mediaHostingOss';

/** React history records are immutable. Reuse unchanged records' URL classification only. */
export function createHistoryPanelStorageFilter() {
    let configuration = '';
    let cache = new WeakMap<HistoryItem, HistoryItem | null>();
    return (items: HistoryItem[]): HistoryItem[] => {
        // Custom CDN hosts may also change after an upload, without a settings change.
        const current = `${getOssConfigEpoch()}|${getKnownQiniuCdnDomainHosts().join('|')}`;
        if (current !== configuration) {
            configuration = current;
            cache = new WeakMap();
        }
        const result: HistoryItem[] = [];
        for (const item of items) {
            let visible = cache.get(item);
            if (visible === undefined) {
                visible = filterHistoryByCurrentStorageMode([item])[0] ?? null;
                cache.set(item, visible);
            }
            if (visible) result.push(visible);
        }
        return result;
    };
}
