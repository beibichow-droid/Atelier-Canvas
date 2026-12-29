import type JSZip from 'jszip';
import { matteOriginalBlob, storeMatteMedia } from '../imageMatte/imageMatteRuntime';
import { COMPOSER_LAYERS, COMPOSER_SLOTS, MAX_COMPOSER_PIXELS, composerLayout, composerProblem, parseComposerDraft, type ComposerDraft, type ComposerLayer, type ComposerRecipe, type ComposerSlot } from './layerComposer';

export type ComposerOutput = { layers: Record<ComposerLayer, { blob: Blob; thumbnail: Blob }>; layout: ReturnType<typeof composerLayout> };
export async function runComposer(draft: ComposerDraft, signal: AbortSignal, onProgress: (n: number) => void): Promise<ComposerOutput> {
    const sources: Partial<Record<ComposerSlot, Blob>> = {};
    for (const slot of COMPOSER_SLOTS) { if (draft.inputs[slot].media) sources[slot] = await matteOriginalBlob(draft.inputs[slot].media!); signal.throwIfAborted(); }
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./layerComposer.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
        const abort = () => { stop(); reject(new DOMException('已停止合成。', 'AbortError')); };
        signal.addEventListener('abort', abort, { once: true });
        worker.onerror = () => { stop(); reject(new Error('本地图层合成失败，请检查素材和尺寸。')); };
        worker.onmessage = event => {
            if (typeof event.data.progress === 'number') { onProgress(event.data.progress); return; }
            stop(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data);
        };
        worker.postMessage({ draft, sources });
    });
}
export function composerManifest(recipe: ComposerRecipe, sources: Partial<Record<ComposerSlot, string>>) {
    return { format: 'atelier-layer-composer', version: 1, frameIndexBase: 0, order: ['character', 'weapon', 'effect', 'occlusion'],
        draft: { ...recipe.draft, inputs: Object.fromEntries(COMPOSER_SLOTS.map(slot => { const { media: _media, ...grid } = recipe.draft.inputs[slot]; return [slot, { ...grid, file: sources[slot] }]; })) },
        output: { box: recipe.box, columns: recipe.columns, count: recipe.count, frames: Array.from({ length: recipe.count }, (_, index) => ({ index,
            x: index % recipe.columns * recipe.box.width, y: Math.floor(index / recipe.columns) * recipe.box.height, width: recipe.box.width, height: recipe.box.height })) } };
}
export async function composerArchive(recipe: ComposerRecipe, parametersOnly = false) {
    const sources: Partial<Record<ComposerSlot, string>> = {}, originals: Partial<Record<ComposerSlot, Blob>> = {};
    for (const slot of COMPOSER_SLOTS) if (recipe.draft.inputs[slot].media) {
        const blob = await matteOriginalBlob(recipe.draft.inputs[slot].media!); originals[slot] = blob;
        sources[slot] = `sources/${slot}.${blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png'}`;
    }
    const json = JSON.stringify(composerManifest(recipe, sources), null, 2);
    if (parametersOnly) return new Blob([json], { type: 'application/json' });
    const { default: Zip } = await import('jszip'), zip = new Zip();
    zip.file('project.json', json);
    for (const slot of COMPOSER_SLOTS) if (originals[slot]) zip.file(sources[slot]!, await originals[slot]!.arrayBuffer());
    for (const layer of COMPOSER_LAYERS) zip.file(`layers/${layer}.png`, await (await matteOriginalBlob(recipe.layers[layer])).arrayBuffer());
    return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
/** Bound decompression before collecting bytes; importing an archive never extracts paths to disk. */
export function readBoundedZipBlob(entry: JSZip.JSZipObject, limit: number, valid: () => boolean): Promise<Blob> {
    return new Promise((resolve, reject) => {
        const chunks: Uint8Array<ArrayBuffer>[] = []; let total = 0, failed = false;
        // JSZip ships this streaming API but omits it from JSZipObject's type declaration.
        const stream = (entry as JSZip.JSZipObject & { internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> }).internalStream('uint8array');
        stream.on('data', data => {
            if (failed) return;
            if (!valid()) { failed = true; stream.pause(); reject(new Error('已停止恢复工程。')); return; }
            total += data.length;
            if (total > limit) { failed = true; stream.pause(); reject(new Error('工程中的文件过大，请使用本工具导出的工程包。')); }
            else chunks.push(new Uint8Array(data));
        }).on('error', error => { failed = true; reject(error); }).on('end', () => { if (!failed) resolve(new Blob(chunks)); }).resume();
    });
}
export async function importComposerArchive(file: File, valid: () => boolean): Promise<ComposerDraft> {
    if (!valid()) throw new Error('已停止恢复工程。');
    if (!file.size || file.size > 120 * 1024 * 1024) throw new Error('工程包需大于 0 且不超过 120 MB。');
    const { default: Zip } = await import('jszip'), zip = await Zip.loadAsync(await file.arrayBuffer());
    const json = zip.file('project.json'); if (!json) throw new Error('工程包中缺少 project.json。');
    const manifest = JSON.parse(await (await readBoundedZipBlob(json, 8 * 1024 * 1024, valid)).text());
    if (manifest.format !== 'atelier-layer-composer' || manifest.version !== 1 || !manifest.draft) throw new Error('请选择本工具导出的 Atelier 图层合成工程。');
    const raw = { ...manifest.draft, inputs: {} as Record<string, unknown> }, files: Partial<Record<ComposerSlot, { blob: Blob; width: number; height: number; name: string }>> = {};
    for (const slot of COMPOSER_SLOTS) {
        const input = manifest.draft.inputs?.[slot] || {}, path = input.file;
        raw.inputs[slot] = { ...input, media: undefined };
        if (!path) continue;
        if (typeof path !== 'string' || !new RegExp(`^sources/${slot}\\.(png|jpg|webp)$`).test(path)) throw new Error('工程素材路径无效。');
        const entry = zip.file(path); if (!entry) throw new Error(`工程缺少 ${path}。`);
        const bytes = await readBoundedZipBlob(entry, 36 * 1024 * 1024, valid), blob = new Blob([bytes], { type: path.endsWith('jpg') ? 'image/jpeg' : path.endsWith('webp') ? 'image/webp' : 'image/png' });
        const bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
        if (!width || !height || width * height > MAX_COMPOSER_PIXELS) throw new Error('工程素材超过 1677 万像素。');
        files[slot] = { blob, width, height, name: path.split('/').pop()! };
        raw.inputs[slot] = { ...input, media: { url: '', assetId: 'archive-input', width, height } };
    }
    const draft = parseComposerDraft(JSON.stringify(raw)), problem = composerProblem(draft); if (problem) throw new Error(problem);
    for (const slot of COMPOSER_SLOTS) {
        if (!valid()) throw new Error('工具已关闭，已停止导入。');
        const source = files[slot];
        if (source) draft.inputs[slot].media = await storeMatteMedia(source.blob, source.name, crypto.randomUUID(), source.width, source.height);
    }
    return draft;
}
