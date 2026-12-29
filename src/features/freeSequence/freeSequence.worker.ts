import Zip from 'jszip';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { cropProcessImage, type ProcessImage } from '../gameImageProcess/gameImageProcess';
import { packSequencePixels, processSequenceFrame, quantizeSequence, sequenceGif, sequencePlan, sequenceSize, type SequenceCell, type SequenceDraft } from './freeSequence';

export type SequenceOutput = { blob: Blob; thumbnail: Blob; width: number; height: number; digest: string; cells: SequenceCell[]; previews: Blob[] };
type Request = { source: Blob; draft: SequenceDraft; mode: 'process' | 'gif' | 'zip'; prompt?: string; original?: { blob: Blob; name: string } };
export async function renderFreeSequence(input: Request, progress: (n: number) => void = () => {}): Promise<SequenceOutput | { blob: Blob }> {
    const { draft, mode } = input, image = await createImageBitmap(input.source);
    try {
        if (image.width !== draft.cellSize * 6 || image.height !== draft.cellSize * draft.duration) throw new Error('原始序列图的尺寸与记录不符，请重新选择生成记录。');
        const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d', { willReadFrequently: true })!; context.drawImage(image, 0, 0);
        const plan = sequencePlan(draft.duration, draft.post), processed: ProcessImage[] = [];
        for (const [i, cell] of plan.entries()) {
            const pixels = context.getImageData(cell.sourceIndex % 6 * draft.cellSize, Math.floor(cell.sourceIndex / 6) * draft.cellSize, draft.cellSize, draft.cellSize);
            processed.push(processSequenceFrame({ data: pixels.data, width: draft.cellSize, height: draft.cellSize }, draft)); progress((i + 1) / plan.length * 40);
        }
        const size = sequenceSize(draft), packed = quantizeSequence(packSequencePixels(processed, size.columns), draft.post.colors);
        const cells: SequenceCell[] = plan.map((cell, i) => ({ ...cell, x: i % size.columns * size.cell, y: Math.floor(i / size.columns) * size.cell, width: size.cell, height: size.cell, preview: '' }));
        const frames = cells.map(cell => cropProcessImage(packed, { left: cell.x, top: cell.y, right: packed.width - cell.x - cell.width, bottom: packed.height - cell.y - cell.height }));
        const blob = await encodeDualAlphaPng(packed.data, packed.width, packed.height), digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), v => v.toString(16).padStart(2, '0')).join('');
        progress(55);
        if (mode === 'gif') return { blob: sequenceGif(frames, cells.map(cell => cell.delayMs), draft.loop) };
        if (mode === 'zip') {
            const zip = new Zip(); zip.file('atlas.png', blob); zip.file('raw-atlas.png', input.source); zip.file('preview.gif', sequenceGif(frames, cells.map(cell => cell.delayMs), draft.loop));
            for (const [i, frame] of frames.entries()) { zip.file(`frames/frame_${String(i + 1).padStart(4, '0')}.png`, await encodeDualAlphaPng(frame.data, frame.width, frame.height)); progress(55 + (i + 1) / frames.length * 35); }
            if (input.original) zip.file(`model-original/${input.original.name}`, input.original.blob);
            zip.file('index.json', JSON.stringify({ format: 'atelier-free-sequence', version: 1, width: packed.width, height: packed.height, durationMs: draft.duration * 1000, loop: draft.loop, digest, frames: cells.map(({ preview, previewAssetId, ...cell }) => cell) }, null, 2));
            zip.file('task.json', JSON.stringify({ description: draft.description, duration: draft.duration, loop: draft.loop, style: draft.style, color: draft.color, cellSize: draft.cellSize, post: draft.post, modelId: draft.modelId, prompt: input.prompt || '' }, null, 2));
            return { blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }) };
        }
        const full = new OffscreenCanvas(packed.width, packed.height); full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(packed.data), packed.width, packed.height), 0, 0);
        const ratio = Math.min(1, 512 / Math.max(packed.width, packed.height)), thumbnail = new OffscreenCanvas(Math.max(1, Math.round(packed.width * ratio)), Math.max(1, Math.round(packed.height * ratio)));
        const ctx = thumbnail.getContext('2d')!; ctx.imageSmoothingEnabled = false; ctx.drawImage(full, 0, 0, thumbnail.width, thumbnail.height);
        const previews: Blob[] = [];
        for (const cell of cells) { const thumb = new OffscreenCanvas(Math.min(96, cell.width), Math.min(96, cell.height)), tc = thumb.getContext('2d')!; tc.imageSmoothingEnabled = false; tc.drawImage(full, cell.x, cell.y, cell.width, cell.height, 0, 0, thumb.width, thumb.height); previews.push(await thumb.convertToBlob({ type: 'image/png' })); }
        progress(95); return { blob, thumbnail: await thumbnail.convertToBlob({ type: 'image/png' }), width: packed.width, height: packed.height, digest, cells, previews };
    } finally { image.close(); }
}
if (typeof self !== 'undefined') self.onmessage = async (event: MessageEvent<Request>) => {
    try { self.postMessage(await renderFreeSequence(event.data, progress => self.postMessage({ progress }))); }
    catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
