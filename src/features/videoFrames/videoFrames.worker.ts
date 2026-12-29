import Zip from 'jszip';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { frameBounds, frameSheetLayout, frameSignature, fitVideoFrame, matteVideoFrame, similarVideoFrames, unionFrameBounds, type FrameOptions, type VideoFrame } from './videoFrames';

type Input = { mode: 'build' | 'similar' | 'archive'; sources: Blob[]; times: number[]; options: FrameOptions; selected: number[]; frames?: VideoFrame[]; archive?: 'raw' | 'frames' | 'all' };
self.onmessage = async ({ data: input }: MessageEvent<Input>) => {
    try {
        if (input.mode === 'similar') { self.postMessage({ similar: similarVideoFrames(input.frames || [], input.options.ignoreNeighbors) }); return; }
        if (!input.sources.length || input.sources.length > 300) throw new Error('需要 1–300 帧。');
        const o = input.options, selected = [...new Set(input.selected)].filter(i => Number.isInteger(i) && i >= 0 && i < input.sources.length).sort((a, b) => a - b), layout = frameSheetLayout(selected.length, o);
        if (!selected.length || layout.width * layout.height > 16777216 || layout.width > 16384 || layout.height > 16384) throw new Error('序列图尺寸无效或过大，请减少帧数或单帧尺寸。');
        const processed: Blob[] = [], stats: { index: number; hash: string; signature: number[]; bounds: ReturnType<typeof frameBounds>; width: number; height: number; rawThumbnail: Blob }[] = [];
        let pixels = 0;
        for (const [index, source] of input.sources.entries()) {
            const image = await createImageBitmap(source);
            try {
                pixels += image.width * image.height;
                if (image.width * image.height > 16777216 || pixels > 128 * 1024 * 1024) throw new Error('采样帧总像素超过处理预算。');
                const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d', { willReadFrequently: true })!; context.drawImage(image, 0, 0);
                const raw = { data: context.getImageData(0, 0, image.width, image.height).data, width: image.width, height: image.height };
                const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(raw.data)), hash = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, '0')).join('');
                const result = matteVideoFrame(raw, o);
                const scale = Math.min(1, 96 / Math.max(image.width, image.height)), thumb = new OffscreenCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
                thumb.getContext('2d')!.drawImage(image, 0, 0, thumb.width, thumb.height);
                stats.push({ index, hash, signature: frameSignature(raw), bounds: frameBounds(result), width: image.width, height: image.height, rawThumbnail: await thumb.convertToBlob({ type: 'image/png' }) });
                processed.push(await encodeDualAlphaPng(result.data, result.width, result.height)); canvas.width = canvas.height = 1;
                self.postMessage({ progress: (index + 1) / input.sources.length * 50 });
            } finally { image.close(); }
        }
        const sharedBox = unionFrameBounds(selected.map(i => stats[i].bounds)), sheet = new OffscreenCanvas(layout.width, layout.height), context = sheet.getContext('2d')!;
        const previews: { index: number; blob: Blob }[] = [], manifest: unknown[] = [], zip = input.mode === 'archive' ? new Zip() : null;
        // Keep thumbnails for every sampled frame so deselected poses can be selected again.
        for (const [index, source] of processed.entries()) {
            const image = await createImageBitmap(source);
            try {
                const raw = new OffscreenCanvas(image.width, image.height), ctx = raw.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(image, 0, 0);
                const box = o.alignment === 'individual' ? stats[index].bounds : o.alignment === 'union' ? sharedBox : null;
                const cell = fitVideoFrame({ data: ctx.getImageData(0, 0, raw.width, raw.height).data, width: raw.width, height: raw.height }, o, box);
                const canvas = new OffscreenCanvas(o.width, o.height); canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(cell.data), o.width, o.height), 0, 0);
                const ratio = Math.min(1, 96 / Math.max(o.width, o.height)), thumb = new OffscreenCanvas(Math.max(1, Math.round(o.width * ratio)), Math.max(1, Math.round(o.height * ratio))), tc = thumb.getContext('2d')!;
                tc.imageSmoothingEnabled = !o.nearest; tc.drawImage(canvas, 0, 0, thumb.width, thumb.height); previews.push({ index, blob: await thumb.convertToBlob({ type: 'image/png' }) });
                const position = selected.indexOf(index);
                if (position >= 0) {
                    const x = o.padding + position % layout.columns * (o.width + o.gap), y = o.padding + Math.floor(position / layout.columns) * (o.height + o.gap);
                    context.drawImage(canvas, x, y); const name = `frame_${String(position + 1).padStart(5, '0')}.png`;
                    manifest.push({ name, sourceIndex: index, time: input.times[index], durationMs: 1000 / o.fps, x, y, width: o.width, height: o.height, crop: box });
                    if (zip && input.archive !== 'raw') zip.file(`frames/${name}`, await canvas.convertToBlob({ type: 'image/png' }));
                    if (zip && input.archive !== 'frames') zip.file(`sampled/${name}`, input.sources[index]);
                }
                raw.width = raw.height = canvas.width = canvas.height = thumb.width = thumb.height = 1;
                self.postMessage({ progress: 50 + (index + 1) / processed.length * 45 });
            } finally { image.close(); }
        }
        const blob = await sheet.convertToBlob({ type: 'image/png' }), ratio = Math.min(1, 512 / Math.max(sheet.width, sheet.height)), thumbnail = new OffscreenCanvas(Math.max(1, Math.round(sheet.width * ratio)), Math.max(1, Math.round(sheet.height * ratio))), tc = thumbnail.getContext('2d')!;
        tc.imageSmoothingEnabled = !o.nearest; tc.drawImage(sheet, 0, 0, thumbnail.width, thumbnail.height);
        const index = { format: 'atelier-video-frames', version: 1, ...layout, cell: { width: o.width, height: o.height }, padding: o.padding, gap: o.gap, fps: o.fps, frames: manifest, options: o };
        if (zip) { zip.file('atlas.png', blob); zip.file('index.json', JSON.stringify(index, null, 2)); self.postMessage({ blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }) }); }
        else self.postMessage({ blob, thumbnail: await thumbnail.convertToBlob({ type: 'image/png' }), width: sheet.width, height: sheet.height, stats, previews, index });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
