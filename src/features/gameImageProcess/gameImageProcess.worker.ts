import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { MAX_PROCESS_PIXELS, runGameImageProcess, type ProcessDraft } from './gameImageProcess';

self.onmessage = async (event: MessageEvent<{ source: Blob; draft: ProcessDraft }>) => {
    let bitmap: ImageBitmap | undefined;
    try {
        bitmap = await createImageBitmap(event.data.source);
        const { width, height } = bitmap;
        if (!width || !height || width * height > MAX_PROCESS_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        const input = new OffscreenCanvas(width, height), context = input.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(bitmap, 0, 0);
        self.postMessage({ progress: 10 });
        const result = runGameImageProcess({ data: context.getImageData(0, 0, width, height).data, width, height }, event.data.draft, progress => self.postMessage({ progress }));
        const blob = await encodeDualAlphaPng(result.data, result.width, result.height);
        const full = new OffscreenCanvas(result.width, result.height);
        full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(result.data), result.width, result.height), 0, 0);
        const ratio = Math.min(1, 512 / Math.max(result.width, result.height)), preview = new OffscreenCanvas(Math.max(1, Math.round(result.width * ratio)), Math.max(1, Math.round(result.height * ratio)));
        const previewContext = preview.getContext('2d')!;
        previewContext.imageSmoothingEnabled = event.data.draft.mode === 'fine' && !event.data.draft.options.nearest;
        previewContext.drawImage(full, 0, 0, preview.width, preview.height);
        self.postMessage({ blob, thumbnail: await preview.convertToBlob({ type: 'image/png' }), width: result.width, height: result.height, steps: result.steps });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
    finally { bitmap?.close(); }
};
