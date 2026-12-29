import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { loadLocalImage } from '../localEdit/localEditRuntime';
import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import { starterProblem, starterPrompt, type StarterDraft, type StarterMatte } from './starterCharacter';
import type { StarterOutput } from './starterCharacter.worker';

export type StarterGeneration = { blob: Blob; width: number; height: number; prompt: string };
export function runStarterModel(source: string, prompt: string, draft: StarterDraft, config: ApiConfig, run: EditImageRunner, signal: AbortSignal, progress: (n: number) => void) {
    signal.throwIfAborted();
    return new Promise<string[] | null>((resolve, reject) => {
        let task = '', receiving = true;
        const cancelRemote = () => { if (task) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: task } })); };
        const stop = () => { receiving = false; cancelRemote(); reject(new DOMException('已停止等待角色生成。', 'AbortError')); };
        signal.addEventListener('abort', stop, { once: true });
        void Promise.resolve().then(() => { signal.throwIfAborted(); return run(source, prompt, { ...config }, '1:1', draft.resolution, { rawPrompt: true, preserveImageDimensions: true, platformGroup: draft.group || undefined, savedApiKeyId: draft.savedApiKeyId || undefined,
            sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' }, onRemoteTaskId: id => { task = id; if (signal.aborted) cancelRemote(); }, onProgress: value => { if (receiving && !signal.aborted) progress(value); } }); }).then(resolve, reject).finally(() => { receiving = false; signal.removeEventListener('abort', stop); });
    });
}
export async function generateStarter(draft: StarterDraft, config: ApiConfig, run: EditImageRunner, signal: AbortSignal, progress: (value: number) => void): Promise<StarterGeneration> {
    const problem = starterProblem(draft); if (problem) throw new Error(problem);
    let source: HTMLCanvasElement | undefined;
    try {
        source = draft.reference ? await loadLocalImage(draft.reference) : Object.assign(document.createElement('canvas'), { width: 512, height: 512 }); signal.throwIfAborted();
        if (!draft.reference) { const context = source.getContext('2d')!; context.fillStyle = draft.matte.color; context.fillRect(0, 0, source.width, source.height); }
        const prompt = starterPrompt(draft), urls = await runStarterModel(source.toDataURL('image/png'), prompt, draft, config, run, signal, progress); signal.throwIfAborted();
        if (!urls?.[0]) throw new Error('模型没有返回角色图，已有成果已保留。');
        const blob = await matteOriginalBlob({ url: urls[0], width: 1, height: 1 }); signal.throwIfAborted();
        const bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
        if (width < 16 || height < 16 || width * height > 16777216) throw new Error('模型返回的角色图尺寸无效，请检查图像模型设置。');
        return { blob, width, height, prompt };
    } finally { if (source) source.width = source.height = 1; }
}
export function starterWorker<T = StarterOutput>(input: { source: Blob; options: StarterMatte } | { files: { name: string; blob: Blob }[]; manifest: unknown }, signal: AbortSignal, progress: (value: number) => void = () => {}): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./starterCharacter.worker.ts', import.meta.url), { type: 'module' });
        const dispose = () => { worker.terminate(); signal.removeEventListener('abort', cancel); }, cancel = () => { dispose(); reject(new DOMException('已停止本地角色处理。', 'AbortError')); };
        signal.addEventListener('abort', cancel, { once: true }); worker.onerror = () => { dispose(); reject(new Error('角色本地处理失败，原图已保留，可重试修复。')); };
        worker.onmessage = event => { if (typeof event.data.progress === 'number') { progress(event.data.progress); return; } dispose(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); }; worker.postMessage(input);
    });
}
