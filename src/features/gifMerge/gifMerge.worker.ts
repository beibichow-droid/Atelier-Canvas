import Zip from 'jszip';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { spriteRegion, spriteThumbnail } from '../spriteSheetAdjust/spriteSheetAdjust';
import { encodeGifFrames } from '../videoToGif/encodeGifFrames';
import type { ProcessImage } from '../gameImageProcess/gameImageProcess';
import { gifMergeDelays, gifMergeManifest, gifMergeProblem, gifMergeSize, mergeGifPixels, type GifMergeDraft } from './gifMerge';
import { decodeGifFrames, inspectGif } from './decodeGif';

export type GifImportOutput = { width: number; height: number; repeat: number; kind: 'gif' | 'image'; thumbnail: Blob; frames: { width: number; height: number; delay: number; thumbnail: Blob }[] };
export type GifMergeOutput = { blob: Blob; thumbnail: Blob; width: number; height: number; format: 'sheet' | 'gif'; archive?: Blob };
export type GifMergeRequest = { mode: 'import'; source: Blob } | { mode: 'sheet' | 'gif' | 'zip' | 'frame'; draft: GifMergeDraft; sources: Record<string, Blob>; frameId?: string };
const png = (image: ProcessImage) => encodeDualAlphaPng(image.data, image.width, image.height);
async function readImage(blob: Blob): Promise<ProcessImage> {
    const bitmap = await createImageBitmap(blob);
    try {
        if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 16777216 || bitmap.width > 16384 || bitmap.height > 16384) throw new Error('图片尺寸超过处理预算。');
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d', { willReadFrequently: true })!; context.drawImage(bitmap, 0, 0);
        const image = { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height }; canvas.width = canvas.height = 1; return image;
    } finally { bitmap.close(); }
}
export async function renderGifMerge(input: GifMergeRequest, progress: (n: number) => void = () => {}): Promise<GifImportOutput | GifMergeOutput | { blob: Blob; width: number; height: number }> {
    if (input.mode === 'import') {
        if (!input.source.size || input.source.size > 36 * 1024 * 1024) throw new Error('单个文件需大于 0 且不超过 36 MB。');
        const bytes = await input.source.arrayBuffer(), signature = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(6, bytes.byteLength))), isGif = /^GIF8[79]a$/.test(signature);
        if (input.source.type === 'image/gif' && !isGif) throw new Error('GIF 文件头无效。');
        const info = isGif ? inspectGif(bytes) : null, images = info ? decodeGifFrames(info) : [await readImage(input.source)], frames: GifImportOutput['frames'] = []; let thumbnail: Blob | null = null;
        for (const image of images) {
            thumbnail ||= await png(spriteThumbnail(image, 512)); frames.push({ width: image.width, height: image.height, delay: 'delay' in image ? image.delay : 100, thumbnail: await png(spriteThumbnail(image, 128)) }); progress(frames.length / (info?.frames.length || 1) * 100);
        }
        return { width: frames[0].width, height: frames[0].height, repeat: info?.repeat ?? 0, kind: isGif ? 'gif' : 'image', thumbnail: thumbnail!, frames };
    }
    const { draft } = input, problem = gifMergeProblem(draft, input.mode === 'frame' ? 'input' : input.mode); if (problem) throw new Error(problem);
    const wanted = input.mode === 'frame' ? draft.frames.filter(frame => frame.id === input.frameId) : draft.frames; if (!wanted.length) throw new Error('没有可读取的帧。');
    const pixels = new Map<string, ProcessImage>(), sources = draft.sources.filter(source => wanted.some(frame => frame.sourceId === source.id));
    for (const [i, source] of sources.entries()) {
        const blob = input.sources[source.id]; if (!blob) throw new Error('缺少原始素材，请重新导入。');
        const frames = wanted.filter(frame => frame.sourceId === source.id), indices = new Set(frames.map(frame => frame.index));
        if (source.kind === 'gif') {
            const info = inspectGif(await blob.arrayBuffer()); if (info.width !== source.media.width || info.height !== source.media.height || info.frames.length !== source.count) throw new Error('GIF 原图与历史记录不符，请重新导入。');
            let index = 0; for (const image of decodeGifFrames(info)) { if (indices.has(index)) for (const frame of frames.filter(f => f.index === index)) pixels.set(frame.id, image); if (++index > Math.max(...indices)) break; }
        } else { const image = await readImage(blob); if (image.width !== source.media.width || image.height !== source.media.height) throw new Error('图片原图与历史尺寸不符。'); frames.forEach(frame => pixels.set(frame.id, image)); }
        progress((i + 1) / sources.length * 50);
    }
    const frames = wanted.map(frame => { const image = pixels.get(frame.id); if (!image) throw new Error('原始帧已缺失，请重新导入。'); return image; });
    if (input.mode === 'frame') return { blob: await png(frames[0]), width: frames[0].width, height: frames[0].height };
    const size = gifMergeSize(draft);
    if (input.mode === 'gif') {
        const blob = encodeGifFrames(frames, { width: size.cellWidth, height: size.cellHeight, delays: gifMergeDelays(draft), repeat: draft.repeat, scale: draft.scale }, n => progress(50 + n * .45));
        return { blob, thumbnail: await png(spriteThumbnail(spriteRegion(frames[0], 0, 0, size.cellWidth, size.cellHeight), 512)), width: size.cellWidth * draft.scale, height: size.cellHeight * draft.scale, format: 'gif' };
    }
    const sheet = mergeGifPixels(frames, draft), blob = await png(sheet), thumbnail = await png(spriteThumbnail(sheet, 512)); progress(75);
    if (input.mode === 'sheet') return { blob, thumbnail, width: sheet.width, height: sheet.height, format: 'sheet' };
    const zip = new Zip(); zip.file('atlas.png', blob); zip.file('index.json', JSON.stringify(gifMergeManifest(draft), null, 2));
    for (const [i, image] of frames.entries()) { zip.file(`frames/${String(i + 1).padStart(4, '0')}.png`, await png(image)); progress(75 + (i + 1) / frames.length * 25); }
    return { blob, thumbnail, width: sheet.width, height: sheet.height, format: 'sheet', archive: await zip.generateAsync({ type: 'blob', compression: 'STORE' }) };
}
if (typeof self !== 'undefined') self.onmessage = async (event: MessageEvent<GifMergeRequest>) => { try { self.postMessage(await renderGifMerge(event.data, progress => self.postMessage({ progress }))); } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); } };
