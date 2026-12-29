import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import type { TerrainRequest } from './terrain.worker';

export function runTerrain<T>(request: TerrainRequest, signal: AbortSignal, progress: (value: number) => void = () => {}): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
        const dispose = () => { worker.terminate(); signal.removeEventListener('abort', stop); };
        const stop = () => { dispose(); reject(new DOMException('已停止地形处理。', 'AbortError')); };
        signal.addEventListener('abort', stop, { once: true });
        worker.onerror = () => { dispose(); reject(new Error('地形处理失败，原地形仍保留。')); };
        worker.onmessage = event => { if (typeof event.data.progress === 'number') { progress(event.data.progress); return; } dispose(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data as T); };
        worker.postMessage(request);
    });
}
export function runTerrainConcept(source: string, prompt: string, config: ApiConfig, ratio: string, resolution: string, group: string, savedKey: string, run: EditImageRunner, signal: AbortSignal, progress: (value: number) => void) {
    signal.throwIfAborted();
    return new Promise<string[] | null>((resolve, reject) => {
        let remote = '', receiving = true;
        const cancel = () => { if (remote) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: remote } })); };
        const stop = () => { receiving = false; cancel(); reject(new DOMException('已停止地形概念图生成。', 'AbortError')); };
        signal.addEventListener('abort', stop, { once: true });
        void Promise.resolve().then(() => { signal.throwIfAborted(); return run(source, prompt, { ...config }, ratio, resolution, { rawPrompt: true, platformGroup: group, savedApiKeyId: savedKey || undefined, sourceSettings: { gptImageOutputFormat: 'png' }, onProgress: value => { if (receiving && !signal.aborted) progress(value); }, onRemoteTaskId: id => { remote = id; if (signal.aborted) cancel(); } }); }).then(resolve, reject).finally(() => { receiving = false; signal.removeEventListener('abort', stop); });
    });
}
