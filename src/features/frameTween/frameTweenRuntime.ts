import type { TweenOptions } from './frameTween';

export type TweenOutput = { blob: Blob; thumbnail: Blob; width: number; height: number };
export function runFrameTween(start: Blob, end: Blob, options: TweenOptions, signal: AbortSignal, onProgress: (value: number) => void): Promise<TweenOutput[]> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./frameTween.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
        const abort = () => { stop(); reject(new DOMException('已停止补帧。', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true });
        worker.onerror = () => { stop(); reject(new Error('光流补帧失败，请换一对更小的帧重试。')); };
        worker.onmessage = event => {
            if (typeof event.data.progress === 'number') { onProgress(event.data.progress); return; }
            stop();
            if (event.data.error) reject(new Error(event.data.error));
            else resolve(event.data.frames);
        };
        worker.postMessage({ start, end, options });
    });
}
