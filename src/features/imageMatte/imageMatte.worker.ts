import { encodeDualAlphaPng, MAX_DUAL_ALPHA_PIXELS } from '../dualAlpha/dualAlphaCore';
import { applyMatte, type MatteMode, type MatteOptions } from './imageMatte';

self.onmessage = async (event: MessageEvent<{ source: Blob; black?: Blob; mode: MatteMode; options: MatteOptions }>) => {
    const bitmaps: ImageBitmap[] = [];
    try {
        const { source, black, mode, options } = event.data;
        const image = await createImageBitmap(source); bitmaps.push(image);
        const { width, height } = image;
        if (!width || !height || width * height > MAX_DUAL_ALPHA_PIXELS) throw new Error('图片超过 1677 万像素，请缩小后重试。');
        const read = (bitmap: ImageBitmap, background?: string) => {
            const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d', { willReadFrequently: true })!;
            if (background) { context.fillStyle = background; context.fillRect(0, 0, width, height); }
            context.drawImage(bitmap, 0, 0);
            return context.getImageData(0, 0, width, height).data;
        };
        let blackData: Uint8ClampedArray | undefined;
        if (mode === 'dual') {
            if (!black) throw new Error('请添加黑底图。');
            const other = await createImageBitmap(black); bitmaps.push(other);
            if (other.width !== width || other.height !== height) throw new Error('黑白两张图的宽、高必须分别相同。');
            blackData = read(other, '#000000');
        }
        self.postMessage({ progress: 25 });
        const result = applyMatte(read(image, mode === 'dual' ? '#ffffff' : undefined), width, height, mode, options, blackData, progress => self.postMessage({ progress }));
        const blob = await encodeDualAlphaPng(result.data, width, height);
        const full = new OffscreenCanvas(width, height);
        full.getContext('2d')!.putImageData(new ImageData(result.data, width, height), 0, 0);
        const ratio = Math.min(1, 512 / Math.max(width, height)), preview = new OffscreenCanvas(Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio)));
        preview.getContext('2d')!.drawImage(full, 0, 0, preview.width, preview.height);
        const thumbnail = await preview.convertToBlob({ type: 'image/png' });
        self.postMessage({ blob, thumbnail, width, height, inconsistentRatio: result.inconsistentRatio });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
    finally { bitmaps.forEach(bitmap => bitmap.close()); }
};
