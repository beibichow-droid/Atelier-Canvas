import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { loadLocalImage } from '../localEdit/localEditRuntime';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { readBoundedZipBlob } from '../layerComposer/layerComposerRuntime';
import { MAX_MAP_PIXELS, mapExpansion, mapPatches, mapProblem, mapPrompt, mapRequestFrame, mapSeam, parseMapDraft, pasteMapPatch, shiftMapMarks, type MapDraft } from './mapStitch';

export type MapOutput = { blob: Blob; thumbnail: Blob; width: number; height: number; draft: MapDraft; seam?: number; prompt: string };
const canvas = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });
function callMapModel(source: string, prompt: string, config: ApiConfig, draft: MapDraft, ratio: string, run: EditImageRunner, signal: AbortSignal, progress: (value: number) => void) {
    signal.throwIfAborted();
    return new Promise<string[] | null>((resolve, reject) => {
        let remote = '', receiving = true;
        const cancel = () => { if (remote) window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: remote } })); };
        const abort = () => { receiving = false; cancel(); reject(new DOMException('已停止等待地图生成。', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true });
        void Promise.resolve().then(() => { signal.throwIfAborted(); return run(source, prompt, { ...config }, ratio, draft.resolution, { rawPrompt: true, preserveImageDimensions: true, platformGroup: draft.group, savedApiKeyId: draft.savedApiKeyId || undefined,
            sourceSettings: { gptImageOutputFormat: 'png', gptImageBackground: 'opaque' }, onProgress: value => { if (receiving && !signal.aborted) progress(value); },
            onRemoteTaskId: id => { remote = id; if (signal.aborted) cancel(); } }); }).then(resolve, reject).finally(() => { receiving = false; signal.removeEventListener('abort', abort); });
    });
}
export function packMapImage(input: { data?: Uint8ClampedArray; source?: Blob; width: number; height: number; draft: MapDraft; mode: 'image' | 'zip' | 'psd' }, signal: AbortSignal): Promise<{ blob: Blob; thumbnail: Blob; width: number; height: number }> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./mapStitch.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', abort); }, abort = () => { stop(); reject(new DOMException('已停止地图处理。', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true }); worker.onerror = () => { stop(); reject(new Error('地图本地处理失败，请重试。')); };
        worker.onmessage = event => { stop(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); };
        worker.postMessage(input, input.data ? [input.data.buffer] : []);
    });
}
export async function generateMap(draft: MapDraft, config: ApiConfig, run: EditImageRunner, signal: AbortSignal, progress: (value: number) => void, initial = false): Promise<MapOutput> {
    const allocated: HTMLCanvasElement[] = [], make = (w: number, h: number) => { const value = canvas(w, h); allocated.push(value); return value; };
    try {
        if (initial) {
            const [a, b] = draft.ratio.split(':').map(Number), validRatio = a > 0 && b > 0 && Number.isFinite(a / b);
            const seed = make(validRatio ? Math.max(1, Math.round(64 * a / Math.max(a, b))) : 64, validRatio ? Math.max(1, Math.round(64 * b / Math.max(a, b))) : 64);
            const prompt = mapPrompt(draft), urls = await callMapModel(seed.toDataURL('image/png'), prompt, config, draft, draft.ratio, run, signal, value => progress(value * .9)); signal.throwIfAborted();
            if (!urls?.[0]) throw new Error('模型没有返回地图，当前地图已保留。');
            const image = await loadLocalImage({ url: urls[0] }); allocated.push(image); signal.throwIfAborted();
            const pixels = image.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, image.width, image.height).data;
            if (!pixels.some((value, i) => i % 4 === 3 && value)) throw new Error('模型返回了空白地图，当前地图已保留。');
            const output = await packMapImage({ data: pixels, width: image.width, height: image.height, draft, mode: 'image' }, signal);
            return { ...output, draft: { ...draft, previous: draft.document, document: { media: { url: '', width: output.width, height: output.height }, offsetX: 0, offsetY: 0, marks: [] } }, prompt };
        }
        const problem = mapProblem(draft); if (problem) throw new Error(problem);
        const document = draft.document!, image = await loadLocalImage(document.media); allocated.push(image); signal.throwIfAborted();
        if (image.width !== document.media.width || image.height !== document.media.height) throw new Error('地图尺寸发生变化，请重新导入地图。');
        const plan = mapExpansion(image.width, image.height, draft.direction, draft.band), work = make(plan.width, plan.height), context = work.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(image, plan.x, plan.y); const pixels = context.getImageData(0, 0, work.width, work.height).data;
        const patches = mapPatches(image.width, image.height, draft.direction, draft.band, draft.split), prompts: string[] = [];
        for (const [i, patch] of patches.entries()) {
            signal.throwIfAborted();
            const request = mapRequestFrame(patch.width, patch.height, config.ratios || []), input = make(request.width, request.height), inputContext = input.getContext('2d')!;
            inputContext.imageSmoothingEnabled = draft.style !== 'pixel';
            inputContext.drawImage(work, patch.destination.x - patch.target.x, patch.destination.y - patch.target.y, patch.width, patch.height, request.left, request.top, patch.width * request.scale, patch.height * request.scale);
            const prompt = mapPrompt(draft, request, { index: i, count: patches.length }); prompts.push(prompt);
            const urls = await callMapModel(input.toDataURL('image/png'), prompt, config, draft, request.ratio, run, signal, value => progress((i + Math.min(95, Math.max(0, value)) / 100) / patches.length * 90)); signal.throwIfAborted();
            if (!urls?.[0]) throw new Error(`第 ${i + 1} 块没有返回图片，当前地图已保留。`);
            const generated = await loadLocalImage({ url: urls[0] }); allocated.push(generated); signal.throwIfAborted();
            if (Math.abs(generated.width / generated.height / (request.width / request.height) - 1) > .04) throw new Error(`第 ${i + 1} 块的返回比例不符，未拼接；请检查模型设置或改用其他分块数。`);
            const tile = make(patch.width, patch.height), tileContext = tile.getContext('2d', { willReadFrequently: true })!; tileContext.imageSmoothingEnabled = draft.style !== 'pixel';
            tileContext.drawImage(generated, request.left / request.width * generated.width, request.top / request.height * generated.height, patch.width * request.scale / request.width * generated.width, patch.height * request.scale / request.height * generated.height, 0, 0, tile.width, tile.height);
            const values = tileContext.getImageData(0, 0, tile.width, tile.height).data;
            let visible = 0; for (let y = 0; y < patch.target.height; y++) for (let x = 0; x < patch.target.width; x++) if (values[((patch.target.y + y) * tile.width + patch.target.x + x) * 4 + 3]) visible++;
            if (!visible) throw new Error(`第 ${i + 1} 块的扩展区域为空，当前地图已保留。`);
            pasteMapPatch(pixels, work.width, values, patch);
            context.drawImage(tile, patch.target.x, patch.target.y, patch.target.width, patch.target.height, patch.destination.x, patch.destination.y, patch.target.width, patch.target.height);
            input.width = input.height = generated.width = generated.height = tile.width = tile.height = 1;
        }
        const seam = mapSeam(pixels, work.width, work.height, draft.direction, draft.band); progress(94);
        const output = await packMapImage({ data: pixels, width: work.width, height: work.height, draft, mode: 'image' }, signal);
        return { ...output, draft: { ...draft, previous: document, document: { media: { url: '', width: work.width, height: work.height }, offsetX: document.offsetX - plan.x, offsetY: document.offsetY - plan.y, marks: shiftMapMarks(document.marks, plan.x, plan.y) } }, seam, prompt: prompts.join('\n\n—— 下一块 ——\n\n') };
    } finally { allocated.forEach(image => { image.width = image.height = 1; }); }
}
export async function exportMap(draft: MapDraft, mode: 'zip' | 'psd', signal: AbortSignal) {
    const document = draft.document!;
    return packMapImage({ source: await matteOriginalBlob(document.media), width: document.media.width, height: document.media.height, draft, mode }, signal);
}
export async function importMapArchive(file: File, valid: () => boolean): Promise<MapDraft> {
    if (!valid() || !file.size || file.size > 100 * 1024 * 1024) throw new Error('请选择不超过 100 MB 的地图工程。');
    const { default: Zip } = await import('jszip'), zip = await Zip.loadAsync(await file.arrayBuffer()), metadata = zip.file('map.json'), image = zip.file('map.png');
    if (!metadata || !image) throw new Error('工程包缺少 map.json 或 map.png。');
    const manifest = JSON.parse(await (await readBoundedZipBlob(metadata, 8 * 1024 * 1024, valid)).text());
    if (manifest.format !== 'atelier-map-stitch' || manifest.version !== 1) throw new Error('请选择本工具导出的地图工程。');
    const blob = new Blob([await readBoundedZipBlob(image, 40 * 1024 * 1024, valid)], { type: 'image/png' }), bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
    if (width !== manifest.width || height !== manifest.height || width * height > MAX_MAP_PIXELS) throw new Error('地图工程尺寸无效。');
    const draft = parseMapDraft(JSON.stringify({ ...manifest.draft, document: { ...manifest.draft?.document, media: { url: '', assetId: 'import-map', width, height } } }));
    if (!valid()) throw new Error('工具已关闭，已停止导入。');
    draft.document!.media = await storeMatteMedia(blob, '地图工程.png', crypto.randomUUID(), width, height); return draft;
}
