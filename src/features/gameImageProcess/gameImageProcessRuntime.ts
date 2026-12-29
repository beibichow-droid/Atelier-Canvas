import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import type { ProcessDraft, ProcessStep } from './gameImageProcess';

export type ProcessOutput = { blob: Blob; thumbnail: Blob; width: number; height: number; steps: ProcessStep[] };
export async function runImageProcess(draft: ProcessDraft, signal: AbortSignal, onProgress: (n: number) => void): Promise<ProcessOutput> {
    const source = await matteOriginalBlob(draft.source!);
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./gameImageProcess.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
        const abort = () => { stop(); reject(new DOMException('已停止处理。', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true });
        worker.onerror = () => { stop(); reject(new Error('本地图片处理失败，请重试。')); };
        worker.onmessage = event => {
            if (typeof event.data.progress === 'number') { onProgress(event.data.progress); return; }
            stop();
            if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data);
        };
        worker.postMessage({ source, draft });
    });
}
