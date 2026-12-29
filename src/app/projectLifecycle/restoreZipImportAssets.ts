import { isProjectImportAborted } from './projectImportRequest';

export type ZipImportAssetEntry = {
    assetId: string;
    fileName: string;
    mimeType: string;
    remoteUrl?: string;
};

export type ZipImportAssetPorts = {
    assertCurrent(): void;
    isCurrent(): boolean;
    readFile(fileName: string): Promise<ArrayBuffer | undefined>;
    saveAsset(assetId: string, blob: Blob, remoteUrl: string): Promise<void | boolean>;
    saveCache?(assetId: string, blob: Blob, mimeType: string, remoteUrl?: string, subdir?: string): Promise<void | boolean>;
    progress?(done: number, total: number): void;
};

/** 按条目恢复 ZIP 资源。已开始的单条写盘不回滚，取消后不再读下一条。 */
export async function restoreZipImportAssets(
    entries: ZipImportAssetEntry[],
    ports: ZipImportAssetPorts,
): Promise<number> {
    let restored = 0;
    for (const entry of entries) {
        ports.assertCurrent();
        try {
            const bytes = await ports.readFile(entry.fileName);
            if (!bytes) continue;
            ports.assertCurrent();
            const blob = new Blob([bytes], { type: entry.mimeType });
            const isThumbnail = entry.assetId.startsWith('preview_') || entry.assetId.startsWith('thumb_');
            if (!isThumbnail) await ports.saveAsset(entry.assetId, blob, entry.remoteUrl || '');
            if (ports.saveCache && ports.isCurrent()) {
                await ports.saveCache(
                    entry.assetId, blob, entry.mimeType, entry.remoteUrl,
                    isThumbnail ? 'thumbnails' : undefined,
                );
            }
            restored++;
            if (restored % 5 === 0 || restored === entries.length) ports.progress?.(restored, entries.length);
        } catch (error) {
            if (isProjectImportAborted(error)) throw error;
            console.warn(`[useProjectIO] ⚠️ ZIP 资源恢复失败: ${entry.assetId}`, error);
        }
    }
    return restored;
}

export type ZipHistoryMediaItem = {
    url?: string;
    mjImages?: string[];
    audioUrl?: string;
    mjOriginalUrl?: string;
    thumbnailUrl?: string;
    _assetId?: string;
    _mjAssetIds?: Array<string | undefined>;
    _audioAssetId?: string;
    _mjOriginalAssetId?: string;
    _thumbnailAssetId?: string;
};

export type ZipHistoryMediaPorts = {
    assertCurrent(): void;
    resolve(assetId: string): Promise<string | null | undefined>;
};

async function fillEmptyHistoryUrl(
    current: string | undefined,
    assetId: string | undefined,
    ports: ZipHistoryMediaPorts,
    assign: (url: string) => void,
) {
    if (!assetId || (current && current !== '')) return;
    ports.assertCurrent();
    const url = await ports.resolve(assetId);
    ports.assertCurrent();
    if (url) assign(url);
}

/** 只回填空 URL。await 后再闸，取消不写当前条，也不扫后面的历史。 */
export async function restoreZipHistoryMediaUrls(
    history: ZipHistoryMediaItem[],
    ports: ZipHistoryMediaPorts,
): Promise<void> {
    for (const item of history) {
        ports.assertCurrent();
        await fillEmptyHistoryUrl(item.url, item._assetId, ports, (url) => { item.url = url; });
        const mjIds = item._mjAssetIds;
        if (mjIds && item.mjImages) {
            for (let i = 0; i < mjIds.length; i++) {
                const slot = mjIds[i];
                await fillEmptyHistoryUrl(item.mjImages[i], slot, ports, (url) => { item.mjImages![i] = url; });
            }
        }
        await fillEmptyHistoryUrl(item.audioUrl, item._audioAssetId, ports, (url) => { item.audioUrl = url; });
        await fillEmptyHistoryUrl(item.mjOriginalUrl, item._mjOriginalAssetId, ports, (url) => { item.mjOriginalUrl = url; });
        await fillEmptyHistoryUrl(item.thumbnailUrl, item._thumbnailAssetId, ports, (url) => { item.thumbnailUrl = url; });
    }
}
