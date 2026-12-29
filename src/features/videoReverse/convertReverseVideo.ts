import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import {
    persistDepthVideoForInputImage,
    placeDepthVideoNode,
    resolveDepthVideoSource,
} from '../videoDepth/convertDepthVideo';
import { stabilizeBlobUrlForVideoExtraction } from '../../utils/videoFrameExtract';
import {
    ERR_EMPTY_SOURCE,
    ERR_NO_NODE_FACTORY,
    ERR_REVERSE_FAILED,
    MSG_REVERSING,
    MSG_SAVING,
    NODE_LABEL,
    OUTPUT_FILENAME,
    SOURCE_VIDEO_REVERSE,
    clampReverseRange,
    sourceTimeForReverseFrame,
    toFriendlyReverseError,
} from './reverseCore';

export type ReverseProgress = { percent: number; text: string };

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消视频倒序');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => {
        window.setTimeout(resolve, ms);
    });
}

function isDesktopRuntime(): boolean {
    if (typeof window === 'undefined') return false;
    const runtime = window as Window & { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
    return Boolean(runtime.__TAURI__ || runtime.__TAURI_INTERNALS__);
}

function joinDesktopPath(directory: string, fileName: string): string {
    const separator = directory.includes('\\') ? '\\' : '/';
    return `${directory.replace(/[\\/]+$/, '')}${separator}${fileName}`;
}

function pickRecorderMime(): { mime: string; ext: 'mp4' | 'webm' } {
    const mp4 = ['video/mp4;codecs=avc1.42E01E', 'video/mp4'];
    const webm = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (const mime of mp4) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
            return { mime, ext: 'mp4' };
        }
    }
    for (const mime of webm) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
            return { mime, ext: 'webm' };
        }
    }
    return { mime: '', ext: 'webm' };
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const safe = Number.isFinite(video.duration)
            ? Math.max(0, Math.min(time, Math.max(0, video.duration - 0.001)))
            : Math.max(0, time);
        const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
            resolve();
        };
        const onError = () => {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
            reject(new Error(video.error?.message || '视频解码失败'));
        };
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('error', onError);
        if (Math.abs(video.currentTime - safe) < 0.0008) {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
            resolve();
            return;
        }
        video.currentTime = safe;
    });
}

async function loadVideo(url: string): Promise<HTMLVideoElement> {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = url.startsWith('http') ? 'anonymous' : null;
    await new Promise<void>((resolve, reject) => {
        const onReady = () => {
            if (!video.videoWidth) {
                reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法倒序'));
                return;
            }
            resolve();
        };
        video.onloadedmetadata = onReady;
        video.onerror = () => {
            reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法倒序'));
        };
        video.src = url;
    });
    return video;
}

async function resolveDiskPath(node?: CanvasNode): Promise<string | null> {
    if (!node) return null;
    const sett = (node.settings || {}) as Record<string, unknown>;
    const assetId =
        (typeof sett._localCacheAssetId === 'string' && sett._localCacheAssetId.trim()) ||
        (typeof sett._contentAssetId === 'string' && sett._contentAssetId.trim()) ||
        (typeof sett._assetId === 'string' && sett._assetId.trim()) ||
        '';
    if (!assetId) return null;
    try {
        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        const path = await localCacheManager.getAssetSourcePath(assetId);
        return path || null;
    } catch {
        return null;
    }
}

async function convertWithFfmpeg(opts: {
    url: string;
    sourceNode?: CanvasNode;
    start: number;
    end: number;
    signal?: AbortSignal;
    onProgress?: (progress: ReverseProgress) => void;
}): Promise<{ blob: Blob; fileName: string } | null> {
    if (!isDesktopRuntime()) return null;
    try {
        const { invoke } = await import('@tauri-apps/api/core');
        const { readFileAsBlob, writeBlobToFile } = await import('../../utils/tauriBinaryIpc');
        opts.onProgress?.({ percent: 10, text: '正在准备视频倒序...' });
        const diskPath = await resolveDiskPath(opts.sourceNode);
        const tempDir = await invoke<string>('get_export_temp_dir');
        const outputPath = joinDesktopPath(tempDir, `reversed_${Date.now()}.mp4`);
        let input = diskPath || '';
        let wroteTempInput = false;
        if (!input) {
            const looksLikeDisk =
                /^file:/i.test(opts.url) ||
                /^[A-Za-z]:[\\/]/.test(opts.url) ||
                opts.url.startsWith('\\\\');
            if (looksLikeDisk) {
                input = opts.url;
            } else {
                opts.onProgress?.({ percent: 16, text: '正在下载源视频...' });
                const res = await fetch(opts.url);
                if (!res.ok) throw new Error(`源视频下载失败 (${res.status})`);
                const blob = await res.blob();
                assertAlive(opts.signal);
                input = joinDesktopPath(tempDir, `reverse_src_${Date.now()}.mp4`);
                await writeBlobToFile(input, blob);
                wroteTempInput = true;
            }
        }
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 28, text: MSG_REVERSING });
        await invoke<string>('ffmpeg_reverse_video', {
            args: {
                input,
                outputPath,
                start: opts.start,
                end: opts.end,
            },
        });
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 88, text: '正在读取倒序结果...' });
        const blob = await readFileAsBlob(outputPath);
        if (wroteTempInput) {
            try {
                const { remove } = await import('@tauri-apps/plugin-fs');
                await remove(input);
            } catch {
                /* ignore */
            }
        }
        try {
            const { remove } = await import('@tauri-apps/plugin-fs');
            await remove(outputPath);
        } catch {
            /* already copied into blob */
        }
        if (!blob.size) return null;
        return { blob, fileName: OUTPUT_FILENAME };
    } catch (error) {
        if ((error as { cancelled?: boolean })?.cancelled) throw error;
        console.warn('[videoReverse] FFmpeg 倒序不可用，回退浏览器编码:', error);
        return null;
    }
}

async function convertWithCanvas(opts: {
    url: string;
    start: number;
    end: number;
    signal?: AbortSignal;
    onProgress?: (progress: ReverseProgress) => void;
}): Promise<{ blob: Blob; fileName: string; width: number; height: number }> {
    const video = await loadVideo(opts.url);
    try {
        assertAlive(opts.signal);
        const total = Number.isFinite(video.duration) ? video.duration : 0;
        const range = clampReverseRange(opts.start, opts.end, total || opts.end);
        const clip = Math.max(0.02, range.end - range.start);
        const fps = 24;
        const totalFrames = Math.max(1, Math.round(clip * fps));
        const { mime, ext } = pickRecorderMime();
        const width = video.videoWidth;
        const height = video.videoHeight;
        const outCanvas = document.createElement('canvas');
        outCanvas.width = width;
        outCanvas.height = height;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) throw new Error('无法创建画布');
        outCtx.imageSmoothingEnabled = true;
        outCtx.imageSmoothingQuality = 'high';

        const stream = outCanvas.captureStream(fps);
        const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
        const chunks: BlobPart[] = [];
        const recorder =
            typeof MediaRecorder !== 'undefined' && mime
                ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 })
                : null;
        if (!recorder) throw new Error('当前浏览器无法编码倒序视频');
        recorder.ondataavailable = (e) => {
            if (e.data?.size) chunks.push(e.data);
        };
        const stopped = new Promise<void>((resolve, reject) => {
            recorder.onstop = () => resolve();
            recorder.onerror = () => reject(new Error(ERR_REVERSE_FAILED));
        });
        recorder.start();

        const startedAt = performance.now();
        const targetMs = Math.max(1000 / fps, clip * 1000);
        for (let i = 0; i < totalFrames; i++) {
            assertAlive(opts.signal);
            await seekVideo(video, sourceTimeForReverseFrame(i, totalFrames, range.start, range.end));
            outCtx.drawImage(video, 0, 0, width, height);
            track?.requestFrame?.();
            const due = startedAt + ((i + 1) / totalFrames) * targetMs;
            const wait = due - performance.now();
            if (wait > 1) await delay(wait);
            opts.onProgress?.({
                percent: Math.round(12 + ((i + 1) / totalFrames) * 78),
                text: `${MSG_REVERSING} ${i + 1}/${totalFrames}`,
            });
        }
        const tail = startedAt + targetMs - performance.now();
        if (tail > 1) await delay(tail);

        recorder.stop();
        await stopped;
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' });
        if (!blob.size) throw new Error('倒序结果为空');
        return { blob, fileName: `reversed_video.${ext}`, width, height };
    } finally {
        video.removeAttribute('src');
        video.load();
        video.remove();
    }
}

export async function convertReverseVideo(opts: {
    videoUrl: string;
    sourceNode?: CanvasNode;
    start: number;
    end: number;
    width?: number;
    height?: number;
    signal?: AbortSignal;
    onProgress?: (progress: ReverseProgress) => void;
}): Promise<{ blob: Blob; width: number; height: number; fileName: string }> {
    const sourceUrl = String(opts.videoUrl || '').trim();
    if (!sourceUrl) throw new Error(ERR_EMPTY_SOURCE);
    const resolved = await resolveDepthVideoSource(opts.sourceNode, sourceUrl);
    const { url, revoke } = resolved.url
        ? resolved
        : await stabilizeBlobUrlForVideoExtraction(sourceUrl);
    try {
        opts.onProgress?.({ percent: 8, text: '正在读取源视频...' });
        const native = await convertWithFfmpeg({
            url,
            sourceNode: opts.sourceNode,
            start: opts.start,
            end: opts.end,
            signal: opts.signal,
            onProgress: opts.onProgress,
        });
        if (native) {
            opts.onProgress?.({ percent: 94, text: MSG_SAVING });
            return {
                blob: native.blob,
                width: opts.width || 0,
                height: opts.height || 0,
                fileName: native.fileName,
            };
        }
        const fallback = await convertWithCanvas({
            url,
            start: opts.start,
            end: opts.end,
            signal: opts.signal,
            onProgress: opts.onProgress,
        });
        opts.onProgress?.({ percent: 94, text: MSG_SAVING });
        return fallback;
    } catch (error) {
        if ((error as { cancelled?: boolean })?.cancelled) throw error;
        throw new Error(toFriendlyReverseError(error));
    } finally {
        revoke?.();
    }
}

export async function persistAndPlaceReverseVideo(opts: {
    blob: Blob;
    fileName: string;
    width: number;
    height: number;
    sourceNode: CanvasNode;
    startTime: number;
    endTime: number;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
}): Promise<string> {
    if (!opts.generateId || !opts.setNodes) throw new Error(ERR_NO_NODE_FACTORY);
    const persisted = await persistDepthVideoForInputImage(opts.blob, {
        sourceNodeId: opts.sourceNode.id,
        width: opts.width,
        height: opts.height,
        fileName: opts.fileName,
        source: SOURCE_VIDEO_REVERSE,
        assetPrefix: 'video_reverse',
        extraSettings: {
            videoReverseConfig: {
                startTime: opts.startTime,
                endTime: opts.endTime,
                duration: opts.endTime - opts.startTime,
            },
            sourceNodeId: opts.sourceNode.id,
        },
    });
    return placeDepthVideoNode({
        sourceNode: opts.sourceNode,
        persisted,
        width: opts.width,
        height: opts.height,
        nodes: opts.nodes,
        generateId: opts.generateId,
        setNodes: opts.setNodes,
        setSelectedNodeId: opts.setSelectedNodeId,
        nodeName: NODE_LABEL,
    });
}
