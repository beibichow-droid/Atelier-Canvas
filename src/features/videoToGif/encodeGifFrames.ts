import { GIFEncoder, applyPalette, quantize } from './vendor/gifenc.js';
import { resizeProcessImage, type ProcessImage } from '../gameImageProcess/gameImageProcess';

export function encodeGifFrames(frames: ProcessImage[], options: { width: number; height: number; delays: number[]; repeat: number; scale: number; center?: boolean }, progress: (n: number) => void = () => {}) {
    const { width, height, scale } = options, outputWidth = width * scale, outputHeight = height * scale;
    if (!frames.length || frames.length > 300 || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !Number.isInteger(scale) || scale < 1 || scale > 8 || outputWidth > 4096 || outputHeight > 4096 || outputWidth * outputHeight * frames.length > 48 * 1024 * 1024) throw new Error('GIF 尺寸或总像素超过处理预算，请减少帧数或倍率。');
    if (frames.some(frame => frame.width < 1 || frame.height < 1 || frame.width > width || frame.height > height || frame.data.length !== frame.width * frame.height * 4) || options.delays.length !== frames.length || options.delays.some(delay => !Number.isFinite(delay) || delay < 0 || delay > 655350) || !Number.isInteger(options.repeat) || options.repeat < -1 || options.repeat > 65535) throw new Error('GIF 帧数据、时间或循环设置无效。');
    const stride = Math.max(1, Math.ceil(frames.reduce((n, f) => n + f.width * f.height, 0) / 32768)), samples: number[] = []; let position = 0, first: number[] | null = null;
    for (const frame of frames) for (let p = 0; p < frame.data.length; p += 4, position++) {
        const rgba = frame.data; if (rgba[p + 3] < 128) continue;
        first ||= Array.from(rgba.subarray(p, p + 4)); if (position % stride === 0) samples.push(rgba[p], rgba[p + 1], rgba[p + 2], 255);
    }
    const opaque = samples.length ? quantize(new Uint8ClampedArray(samples), 255) : [first?.slice(0, 3) || [0, 0, 0]], palette = [[0, 0, 0], ...opaque], encoder = GIFEncoder();
    const write = encoder.writeFrame as (pixels: Uint8Array, width: number, height: number, options: { palette: number[][]; delay: number; transparent: boolean; transparentIndex: number; dispose: number; repeat: number }) => void;
    for (const [i, frame] of frames.entries()) {
        const padded = new Uint8ClampedArray(width * height * 4), x = options.center ? Math.floor((width - frame.width) / 2) : 0, y = options.center ? Math.floor((height - frame.height) / 2) : 0;
        for (let row = 0; row < frame.height; row++) padded.set(frame.data.subarray(row * frame.width * 4, (row + 1) * frame.width * 4), ((y + row) * width + x) * 4);
        const scaled = resizeProcessImage({ data: padded, width, height }, outputWidth, outputHeight, false, true), pixels = applyPalette(scaled.data, opaque);
        for (let p = 0; p < pixels.length; p++) pixels[p] = scaled.data[p * 4 + 3] < 128 ? 0 : pixels[p] + 1;
        write(pixels, outputWidth, outputHeight, { palette, delay: options.delays[i], transparent: true, transparentIndex: 0, dispose: 2, repeat: options.repeat }); progress((i + 1) / frames.length * 100);
    }
    encoder.finish(); return new Blob([new Uint8Array(encoder.bytes())], { type: 'image/gif' });
}
