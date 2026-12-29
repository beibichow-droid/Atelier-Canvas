import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import type { PixelDraft, PixelRecipe } from './pixelOptimize';

export type PixelOutput = Pick<PixelRecipe, 'palette' | 'grid'> & { blob: Blob; thumbnail: Blob; width: number; height: number };
export async function runPixelOptimize(draft: PixelDraft, signal: AbortSignal, onProgress: (n: number) => void): Promise<PixelOutput> {
    const source = await matteOriginalBlob(draft.source!);
    signal.throwIfAborted();
    const template = draft.mode === 'palette' ? await matteOriginalBlob(draft.template!) : undefined;
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./pixelOptimize.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
        const abort = () => { stop(); reject(new DOMException('已停止处理。', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true });
        worker.onerror = () => { stop(); reject(new Error('本地像素处理失败，请重试。')); };
        worker.onmessage = event => {
            if (typeof event.data.progress === 'number') { onProgress(event.data.progress); return; }
            stop();
            if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data);
        };
        worker.postMessage({ source, template, draft });
    });
}
