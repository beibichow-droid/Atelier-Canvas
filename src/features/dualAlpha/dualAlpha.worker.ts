import { encodeDualAlphaPng, MAX_DUAL_ALPHA_PIXELS, restoreDualAlpha, type DualAlphaOptions } from './dualAlphaCore';

self.onmessage = async (event: MessageEvent<{ white: Blob; black: Blob; options: DualAlphaOptions }>) => {
    const images: ImageBitmap[] = [];
    try {
        for (const blob of [event.data.white, event.data.black]) images.push(await createImageBitmap(blob));
        const [white, black] = images, { width, height } = white;
        if (width !== black.width || height !== black.height) throw new Error(`双图尺寸不一致：白底 ${width} × ${height}，黑底 ${black.width} × ${black.height}。请使用相同尺寸，不会自动拉伸。`);
        if (width * height > MAX_DUAL_ALPHA_PIXELS) throw new Error('图片超过 1677 万像素，请使用较小的双图。');
        const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('当前环境无法读取图片像素。');
        const pixels = images.map((image, index) => {
            ctx.fillStyle = index ? '#000' : '#fff'; ctx.fillRect(0, 0, width, height); ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, width, height).data;
        });
        images.forEach(image => image.close());
        const result = restoreDualAlpha(pixels[0], pixels[1], width, height, event.data.options);
        const blob = await encodeDualAlphaPng(result.data, width, height);
        for (let p = 0; p < result.data.length; p += 4) {
            result.data[p] = result.data[p + 1] = result.data[p + 2] = result.data[p + 3]; result.data[p + 3] = 255;
        }
        ctx.putImageData(new ImageData(result.data, width, height), 0, 0);
        const scale = Math.min(1, 1280 / Math.max(width, height));
        const maskCanvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
        maskCanvas.getContext('2d')!.drawImage(canvas, 0, 0, maskCanvas.width, maskCanvas.height);
        self.postMessage({ blob, mask: await maskCanvas.convertToBlob({ type: 'image/png' }), width, height, hazeCount: result.hazeCount, inconsistentRatio: result.inconsistentRatio });
    } catch (error) {
        self.postMessage({ error: error instanceof Error ? error.message : '图片处理失败，请检查双图后重试。' });
    } finally { images.forEach(image => image.close()); }
};
