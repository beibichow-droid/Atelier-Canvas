import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import { persistExtractedFrameForInputImage } from '../../utils/videoFrameExtract';
import { resolveDepthVideoSource } from '../videoDepth/convertDepthVideo';
import {
    assembleAnimatedWebp,
    canConvert,
    canvasToWebpBytes,
    findFormat,
    frameCount,
    frameDelayMs,
    frameTimestamps,
    outputFileName,
    outputHeight,
    outputWidth,
    qualityForColors,
    seekAndWaitFrame,
    waitCanPlayThrough,
    type GifFormatValue,
} from './gifCore';

export type GifProgress = { percent: number; text: string };

type GifencModule = {
    GIFEncoder: () => {
        writeFrame: (
            index: Uint8Array,
            w: number,
            h: number,
            opts: { palette: number[][]; delay: number },
        ) => void;
        finish: () => void;
        bytes: () => Uint8Array<ArrayBuffer>;
    };
    quantize: (data: Uint8ClampedArray, maxColors: number) => number[][];
    applyPalette: (data: Uint8ClampedArray, palette: number[][]) => Uint8Array;
};

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消动图导出');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
}

async function loadGifenc(): Promise<GifencModule> {
    return import('./vendor/gifenc.js') as Promise<GifencModule>;
}

export async function convertToGif(opts: {
    videoUrl: string;
    sourceNode?: CanvasNode;
    start: number;
    end: number;
    fps: number;
    width: number;
    colors: number;
    format: GifFormatValue;
    signal?: AbortSignal;
    onProgress?: (progress: GifProgress) => void;
}): Promise<{ blob: Blob; width: number; height: number; frames: number; fileName: string }> {
    const format = findFormat(opts.format);
    const { url, revoke } = await resolveDepthVideoSource(opts.sourceNode, opts.videoUrl);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = url.startsWith('http') ? 'anonymous' : null;

    try {
        opts.onProgress?.({ percent: 0, text: '准备中…' });
        video.src = url;
        await waitCanPlayThrough(video);
        assertAlive(opts.signal);

        const srcW = video.videoWidth || 0;
        const srcH = video.videoHeight || 0;
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const outW = outputWidth(opts.width);
        const outH = outputHeight(outW, srcW, srcH);
        if (!canConvert(duration, srcW, opts.start, opts.end, outW) || !outH) {
            throw new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法转换动图');
        }

        const count = frameCount(opts.start, opts.end, opts.fps);
        const times = frameTimestamps(opts.start, opts.fps, count, duration);
        const delay = frameDelayMs(opts.fps);
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('无法创建画布');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        let bytes: Uint8Array<ArrayBuffer>;
        if (format.value === 'gif') {
            opts.onProgress?.({ percent: 4, text: '正在加载 GIF 编码器…' });
            const { GIFEncoder, quantize, applyPalette } = await loadGifenc();
            assertAlive(opts.signal);
            const encoder = GIFEncoder();
            for (let i = 0; i < times.length; i++) {
                assertAlive(opts.signal);
                await seekAndWaitFrame(video, times[i]);
                ctx.drawImage(video, 0, 0, outW, outH);
                const { data } = ctx.getImageData(0, 0, outW, outH);
                const palette = quantize(data, opts.colors);
                encoder.writeFrame(applyPalette(data, palette), outW, outH, { palette, delay });
                opts.onProgress?.({
                    percent: Math.round(((i + 1) / count) * 90),
                    text: `采集帧 ${i + 1}/${count}…`,
                });
            }
            opts.onProgress?.({ percent: 92, text: '正在编码 GIF…' });
            encoder.finish();
            bytes = encoder.bytes();
        } else {
            const quality = qualityForColors(opts.colors);
            const frames: Uint8Array[] = [];
            for (let i = 0; i < times.length; i++) {
                assertAlive(opts.signal);
                await seekAndWaitFrame(video, times[i]);
                ctx.drawImage(video, 0, 0, outW, outH);
                frames.push(await canvasToWebpBytes(canvas, quality));
                opts.onProgress?.({
                    percent: Math.round(((i + 1) / count) * 90),
                    text: `采集帧 ${i + 1}/${count}…`,
                });
            }
            opts.onProgress?.({ percent: 92, text: '正在编码 WebP…' });
            bytes = assembleAnimatedWebp(frames, outW, outH, delay);
        }

        const blob = new Blob([bytes], { type: format.mime });
        if (!blob.size) throw new Error(`转换${format.short}失败`);
        opts.onProgress?.({ percent: 100, text: '' });
        return {
            blob,
            width: outW,
            height: outH,
            frames: count,
            fileName: outputFileName(format),
        };
    } catch (err) {
        if ((err as { cancelled?: boolean })?.cancelled) throw err;
        if (err instanceof Error) throw err;
        throw new Error(`转换${format.short}失败`);
    } finally {
        video.removeAttribute('src');
        video.load();
        video.remove();
        revoke?.();
    }
}

export async function persistAndPlaceGifImage(opts: {
    blob: Blob;
    fileName: string;
    width: number;
    height: number;
    frames: number;
    format: GifFormatValue;
    fps: number;
    colors: number;
    start: number;
    end: number;
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
}): Promise<string> {
    const format = findFormat(opts.format);
    const persisted = await persistExtractedFrameForInputImage(opts.blob, format.ext, {
        sourceNodeId: opts.sourceNode.id,
    });
    const extra = {
        source: 'video_to_gif',
        animatedImage: true,
        imageSize: `${opts.width}×${opts.height}`,
        videoToGifConfig: {
            format: format.value,
            fps: opts.fps,
            colors: opts.colors,
            width: opts.width,
            height: opts.height,
            startTime: opts.start,
            endTime: opts.end,
            frames: opts.frames,
        },
        sourceNodeId: opts.sourceNode.id,
    };
    const nodeW = opts.sourceNode.width ?? 300;
    const nodeH = opts.sourceNode.height ?? 200;
    const display = calcInputImageNodeDisplaySize(opts.width, opts.height);
    const id = opts.generateId();
    const created = createNode(
        id,
        'input-image',
        (opts.sourceNode.x ?? 0) + nodeW + 24,
        opts.sourceNode.y ?? 0,
        format.short,
        { ...persisted.settings, ...extra },
        opts.nodes || [],
    );
    opts.setNodes((prev) => [
        ...prev,
        {
            ...created,
            content: persisted.content,
            width: display.width || nodeW,
            height: display.height || nodeH,
            settings: {
                ...created.settings,
                ...persisted.settings,
                ...extra,
                mediaType: 'image',
            },
        },
    ]);
    opts.setSelectedNodeId?.(id);
    return id;
}
