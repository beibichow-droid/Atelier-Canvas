import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { MAX_PIXEL_PIXELS, optimizePixels, type PixelDraft, type PixelImage } from './pixelOptimize';

self.onmessage = async (event: MessageEvent<{ source: Blob; template?: Blob; draft: PixelDraft }>) => {
    const bitmaps: ImageBitmap[] = [];
    try {
        const read = async (blob: Blob): Promise<PixelImage> => {
            const bitmap = await createImageBitmap(blob); bitmaps.push(bitmap);
            const { width, height } = bitmap;
            if (!width || !height || width * height > MAX_PIXEL_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
            const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d', { willReadFrequently: true })!;
            context.drawImage(bitmap, 0, 0);
            return { data: context.getImageData(0, 0, width, height).data, width, height };
        };
        const { source, template, draft } = event.data;
        const image = await read(source), reference = draft.mode === 'palette' && template ? await read(template) : undefined;
        self.postMessage({ progress: 15 });
        const result = optimizePixels(image, draft, reference, progress => self.postMessage({ progress }));
        self.postMessage({ progress: 92 });
        const blob = await encodeDualAlphaPng(result.data, result.width, result.height);
        const full = new OffscreenCanvas(result.width, result.height);
        full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(result.data), result.width, result.height), 0, 0);
        const ratio = Math.min(1, 512 / Math.max(result.width, result.height)), preview = new OffscreenCanvas(Math.max(1, Math.round(result.width * ratio)), Math.max(1, Math.round(result.height * ratio)));
        const context = preview.getContext('2d')!; context.imageSmoothingEnabled = false;
        context.drawImage(full, 0, 0, preview.width, preview.height);
        self.postMessage({ blob, thumbnail: await preview.convertToBlob({ type: 'image/png' }), width: result.width, height: result.height, palette: result.palette, grid: result.grid });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
    finally { bitmaps.forEach(bitmap => bitmap.close()); }
};
