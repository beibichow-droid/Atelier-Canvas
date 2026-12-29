import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { loadLocalImage, localImageBlob } from '../localEdit/localEditRuntime';
import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import { clearDirectionBackground, directionCellRect, directionPixelBounds } from '../eightDirections/eightDirections';
import { sequenceLayout, sequencePrompt, sequenceProblem, type SequenceDraft, type SequenceRecipe } from './freeSequence';
import type { SequenceOutput } from './freeSequence.worker';

export type SequenceGeneration = { raw: Blob; original: { blob: Blob; width: number; height: number; name: string }; prompt: string };
export function runSequenceModel(source: string, prompt: string, references: string[], draft: SequenceDraft, config: ApiConfig, run: EditImageRunner, signal: AbortSignal, progress: (n: number) => void) {
    signal.throwIfAborted();
    return new Promise<string[] | null>((resolve, reject) => {
        let task = '', receiving = true;
        const cancelRemote = () => { if (task) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: task } })); };
        const stop = () => { receiving = false; cancelRemote(); reject(new DOMException('已停止自由序列生成。', 'AbortError')); };
        signal.addEventListener('abort', stop, { once: true });
        void Promise.resolve().then(() => { signal.throwIfAborted(); return run(source, prompt, { ...config }, '1:1', draft.resolution, { rawPrompt: true, preserveImageDimensions: true,
            refImages: references, platformGroup: draft.group || undefined, savedApiKeyId: draft.savedApiKeyId || undefined, sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' },
            onRemoteTaskId: id => { task = id; if (signal.aborted) cancelRemote(); }, onProgress: n => { if (receiving && !signal.aborted) progress(n); } }); }).then(resolve, reject).finally(() => { receiving = false; signal.removeEventListener('abort', stop); });
    });
}
export async function generateFreeSequence(draft: SequenceDraft, config: ApiConfig, run: EditImageRunner, signal: AbortSignal, progress: (n: number) => void): Promise<SequenceGeneration> {
    const problem = sequenceProblem(draft); if (problem) throw new Error(problem);
    const allocated: HTMLCanvasElement[] = [], make = (w: number, h: number) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); allocated.push(c); return c; };
    try {
        const original = await loadLocalImage(draft.reference!); allocated.push(original); signal.throwIfAborted();
        const source = make(Math.max(1, Math.floor(original.width * draft.sourceScale / 100)), Math.max(1, Math.floor(original.height * draft.sourceScale / 100))), sc = source.getContext('2d')!; sc.imageSmoothingEnabled = false; sc.drawImage(original, 0, 0, source.width, source.height);
        const atlas = make(6 * draft.cellSize, draft.duration * draft.cellSize), ac = atlas.getContext('2d')!, layout = sequenceLayout(draft.duration);
        const guide = make(layout.grid * 96, layout.grid * 96), gc = guide.getContext('2d')!;
        gc.fillStyle = draft.color; gc.fillRect(0, 0, guide.width, guide.height); gc.strokeStyle = '#858585'; gc.lineWidth = 1;
        for (let i = 0; i < layout.grid * layout.grid; i++) { gc.strokeRect(i % layout.grid * 96 + 5, Math.floor(i / layout.grid) * 96 + 5, 86, 86); if (i < layout.count) { gc.fillStyle = '#303030'; gc.font = '12px sans-serif'; gc.fillText(String(i + 1), i % layout.grid * 96 + 10, Math.floor(i / layout.grid) * 96 + 20); } }
        const prompt = sequencePrompt(draft), urls = await runSequenceModel(source.toDataURL('image/png'), prompt, [guide.toDataURL('image/png')], draft, config, run, signal, n => progress(Math.max(0, Math.min(95, n)) * .65)); signal.throwIfAborted();
        if (!urls?.[0]) throw new Error('模型没有返回序列图，当前成果与草稿已保留。');
        const image = await loadLocalImage({ url: urls[0] }); allocated.push(image); signal.throwIfAborted();
        if (Math.abs(image.width / image.height - 1) > .03) throw new Error('模型返回的帧图不是方形，已停止切帧，请检查 1:1 比例设置。');
        const blob = await matteOriginalBlob({ url: urls[0], width: image.width, height: image.height }); signal.throwIfAborted();
        const rgb = [1, 3, 5].map(i => parseInt(draft.color.slice(i, i + 2), 16));
        for (let i = 0; i < layout.count; i++) {
            const rect = directionCellRect(image.width, image.height, i, layout.grid), cell = make(draft.cellSize, draft.cellSize), context = cell.getContext('2d', { willReadFrequently: true })!; context.imageSmoothingEnabled = draft.style !== 'pixel'; context.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, cell.width, cell.height);
            const check = context.getImageData(0, 0, cell.width, cell.height); clearDirectionBackground(check.data, cell.width, cell.height, rgb, 36);
            const bounds = directionPixelBounds(check.data, cell.width, cell.height); if (!bounds || bounds.count < cell.width * cell.height * .002) throw new Error(`第 ${i + 1} 帧为空，未覆盖当前成果，请调整描述或切换模型。`);
            ac.drawImage(cell, i % 6 * draft.cellSize, Math.floor(i / 6) * draft.cellSize); cell.width = cell.height = 1;
        }
        return { raw: await localImageBlob(atlas), original: { blob, width: image.width, height: image.height, name: `original.${blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png'}` }, prompt };
    } finally { allocated.forEach(c => { c.width = c.height = 1; }); }
}
export function processFreeSequence<T = SequenceOutput>(input: { source: Blob; draft: SequenceDraft; mode: 'process' | 'gif' | 'zip'; prompt?: string; original?: { blob: Blob; name: string } }, signal: AbortSignal, progress: (n: number) => void = () => {}): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./freeSequence.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', cancel); }, cancel = () => { stop(); reject(new DOMException('已停止序列后处理。', 'AbortError')); };
        signal.addEventListener('abort', cancel, { once: true }); worker.onerror = () => { stop(); reject(new Error('自由序列本地处理失败，请重试。')); };
        worker.onmessage = event => { if (typeof event.data.progress === 'number') { progress(event.data.progress); return; } stop(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); }; worker.postMessage(input);
    });
}
export async function restoreSequencePreviews(recipe: SequenceRecipe) {
    const cells = [];
    for (const cell of recipe.cells) cells.push({ ...cell, preview: cell.previewAssetId ? await readLocalPreviewThumbnailAsUrl(cell.previewAssetId).catch(() => null) || cell.preview : cell.preview });
    return { ...recipe, cells };
}
