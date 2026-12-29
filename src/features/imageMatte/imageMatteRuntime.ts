import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { buildListPreviewFileFromBlob, persistHistoryListThumbnailLocal } from '../../utils/globalOssMaterial';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import { blobToDataURL, getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { localMediaUrl } from '../localEdit/localEditRuntime';
import type { MatteDraft, MatteMedia } from './imageMatte';

export type MatteOutput = { blob: Blob; thumbnail: Blob; width: number; height: number; inconsistentRatio: number };
export const matteOriginalBlob = async (media: MatteMedia) => getBlobFromUrl(await localMediaUrl(media), { compressForApi: false });

/** Store original bytes separately from the lightweight list/preview image. */
export async function storeMatteMedia(blob: Blob, name: string, id: string, width: number, height: number, thumbnail?: Blob): Promise<MatteMedia> {
    const stored = await storeLayerSplitBlobs([blob], [name], id, { resolveLocalUrls: false });
    if (stored.usedOss) return { url: stored.remoteUrls[0], thumbnailUrl: stored.thumbnailUrls[0], name, width, height };
    const assetId = stored.assetIds[0];
    if (!assetId) throw new Error('原图保存失败，请重试保存。');
    const preview = thumbnail ? new File([thumbnail], `${id}.png`, { type: 'image/png' }) : await buildListPreviewFileFromBlob(blob, id, 512);
    await persistHistoryListThumbnailLocal(assetId, preview);
    const thumbnailUrl = await readLocalPreviewThumbnailAsUrl(assetId) || await blobToDataURL(preview);
    return { url: '', assetId, thumbnailUrl, name, width, height };
}

export async function runMatte(draft: MatteDraft, signal: AbortSignal, onProgress: (n: number) => void): Promise<MatteOutput> {
    const source = await matteOriginalBlob((draft.mode === 'dual' ? draft.inputs.white : draft.inputs.source)!);
    const black = draft.mode === 'dual' ? await matteOriginalBlob(draft.inputs.black!) : undefined;
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./imageMatte.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
        const abort = () => { stop(); reject(new DOMException('已停止处理。', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true });
        worker.onerror = () => { stop(); reject(new Error('本地去背处理失败，请重试。')); };
        worker.onmessage = event => {
            if (typeof event.data.progress === 'number') { onProgress(event.data.progress); return; }
            stop();
            if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data);
        };
        worker.postMessage({ source, black, mode: draft.mode, options: draft.options });
    });
}
