import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { MAX_TWEEN_EDGE, tweenFrames, type FrameBuffer, type TweenOptions } from './frameTween';

const pixels = async (blob: Blob) => {
    const bitmap = await createImageBitmap(blob);
    try {
        if (!bitmap.width || !bitmap.height || bitmap.width > MAX_TWEEN_EDGE || bitmap.height > MAX_TWEEN_EDGE) throw new Error(`两帧都需要在 ${MAX_TWEEN_EDGE}×${MAX_TWEEN_EDGE} 以内。`);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('无法读取帧像素。');
        context.drawImage(bitmap, 0, 0);
        const frame = context.getImageData(0, 0, bitmap.width, bitmap.height);
        return { data: frame.data, width: bitmap.width, height: bitmap.height };
    } finally { bitmap.close(); }
};

const thumbnail = async (frame: FrameBuffer, hardEdge: boolean) => {
    const full = new OffscreenCanvas(frame.width, frame.height);
    full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height), 0, 0);
    const scale = Math.min(1, 256 / Math.max(frame.width, frame.height));
    const preview = new OffscreenCanvas(Math.max(1, Math.round(frame.width * scale)), Math.max(1, Math.round(frame.height * scale)));
    const context = preview.getContext('2d')!;
    context.imageSmoothingEnabled = !hardEdge;
    context.drawImage(full, 0, 0, preview.width, preview.height);
    return preview.convertToBlob({ type: 'image/png' });
};

self.onmessage = async (event: MessageEvent<{ start: Blob; end: Blob; options: TweenOptions }>) => {
    try {
        const start = await pixels(event.data.start), end = await pixels(event.data.end);
        self.postMessage({ progress: 8 });
        const frames = tweenFrames(start, end, event.data.options, value => self.postMessage({ progress: value }));
        const packed = [];
        for (const frame of frames) packed.push({ blob: await encodeDualAlphaPng(frame.data, frame.width, frame.height), thumbnail: await thumbnail(frame, event.data.options.hardEdge), width: frame.width, height: frame.height });
        self.postMessage({ frames: packed });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
};
