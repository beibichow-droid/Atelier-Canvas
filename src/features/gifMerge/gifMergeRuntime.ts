import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import type { GifMergeDraft } from './gifMerge';
import type { GifMergeRequest } from './gifMerge.worker';

export function runGifMerge<T>(input: GifMergeRequest, signal: AbortSignal, progress: (n: number) => void = () => {}): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./gifMerge.worker.ts', import.meta.url), { type: 'module' });
        const dispose = () => { worker.terminate(); signal.removeEventListener('abort', stop); }, stop = () => { dispose(); reject(new DOMException('已停止 GIF 处理。', 'AbortError')); };
        signal.addEventListener('abort', stop, { once: true }); worker.onerror = () => { dispose(); reject(new Error('GIF 本地处理失败，请检查文件或尺寸。')); };
        worker.onmessage = event => { if (typeof event.data.progress === 'number') { progress(event.data.progress); return; } dispose(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); };
        worker.postMessage(input);
    });
}
export async function readGifMergeSources(draft: GifMergeDraft, signal: AbortSignal, frameId?: string) {
    const ids = new Set(draft.frames.filter(frame => !frameId || frame.id === frameId).map(frame => frame.sourceId)), sources: Record<string, Blob> = {};
    for (const source of draft.sources.filter(source => ids.has(source.id))) { signal.throwIfAborted(); sources[source.id] = await matteOriginalBlob(source.media); }
    signal.throwIfAborted(); return sources;
}
export async function restoreGifMergePreviews(draft: GifMergeDraft, signal: AbortSignal) {
    const previews: Record<string, string> = {};
    for (const frame of draft.frames) { signal.throwIfAborted(); previews[frame.id] = frame.previewAssetId ? await readLocalPreviewThumbnailAsUrl(frame.previewAssetId).catch(() => null) || frame.preview : frame.preview; }
    signal.throwIfAborted(); return previews;
}
