import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import {
    persistDepthVideoForInputImage,
    placeDepthVideoNode,
    resolveDepthVideoSource,
} from '../videoDepth/convertDepthVideo';
import { stabilizeBlobUrlForVideoExtraction } from '../../utils/videoFrameExtract';

export type TrimProgress = { percent: number; text: string };

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消时长裁切');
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
                reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法裁剪'));
                return;
            }
            resolve();
        };
        video.onloadedmetadata = onReady;
        video.onerror = () => {
            reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法裁剪'));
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
    onProgress?: (progress: TrimProgress) => void;
}): Promise<{ blob: Blob; fileName: string } | null> {
    if (!isDesktopRuntime()) return null;
    try {
        const { invoke } = await import('@tauri-apps/api/core');
        const { readFileAsBlob, writeBlobToFile } = await import('../../utils/tauriBinaryIpc');
        opts.onProgress?.({ percent: 10, text: '正在准备时长裁切...' });
        const diskPath = await resolveDiskPath(opts.sourceNode);
        const tempDir = await invoke<string>('get_export_temp_dir');
        const outputPath = joinDesktopPath(tempDir, `trimmed_${Date.now()}.mp4`);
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
                input = joinDesktopPath(tempDir, `trim_src_${Date.now()}.mp4`);
                await writeBlobToFile(input, blob);
                wroteTempInput = true;
            }
        }
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 28, text: '正在时长裁切...' });
        await invoke<string>('ffmpeg_trim_video', {
            args: {
                input,
                outputPath,
                start: opts.start,
                end: opts.end,
            },
        });
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 88, text: '正在读取裁剪结果...' });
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
        return { blob, fileName: 'trimmed_video.mp4' };
    } catch (error) {
        console.warn('[videoTrim] FFmpeg 裁剪不可用，回退浏览器编码:', error);
        return null;
    }
}

async function convertWithCanvas(opts: {
    url: string;
    start: number;
    end: number;
    signal?: AbortSignal;
    onProgress?: (progress: TrimProgress) => void;
}): Promise<{ blob: Blob; fileName: string; width: number; height: number }> {
    const video = await loadVideo(opts.url);
    let recording: MediaRecorder | null = null;
    let capture: MediaStream | null = null;
    try {
        assertAlive(opts.signal);
        const total = Number.isFinite(video.duration) ? video.duration : 0;
        const start = Math.max(0, Math.min(opts.start, Math.max(0, total - 0.02)));
        const end = Math.max(start + 0.02, Math.min(opts.end, total || opts.end));
        const clip = Math.max(0.02, end - start);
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

        const stream = outCanvas.captureStream(fps); capture = stream;
        const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
        const chunks: BlobPart[] = [];
        const recorder =
            typeof MediaRecorder !== 'undefined' && mime
                ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 })
                : null;
        if (!recorder) throw new Error('当前浏览器无法编码裁剪视频');
        recording = recorder;
        recorder.ondataavailable = (e) => {
            if (e.data?.size) chunks.push(e.data);
        };
        const stopped = new Promise<void>((resolve, reject) => {
            recorder.onstop = () => resolve();
            recorder.onerror = () => reject(new Error('时长裁切编码失败'));
        });
        recorder.start();

        const startedAt = performance.now();
        const targetMs = Math.max(1000 / fps, clip * 1000);
        for (let i = 0; i < totalFrames; i++) {
            assertAlive(opts.signal);
            const time =
                totalFrames <= 1 ? start : start + (i / Math.max(1, totalFrames - 1)) * Math.max(0, clip - 0.001);
            await seekVideo(video, time);
            outCtx.drawImage(video, 0, 0, width, height);
            track?.requestFrame?.();
            const due = startedAt + ((i + 1) / totalFrames) * targetMs;
            const wait = due - performance.now();
            if (wait > 1) await delay(wait);
            opts.onProgress?.({
                percent: Math.round(12 + ((i + 1) / totalFrames) * 78),
                text: `正在裁剪视频... ${i + 1}/${totalFrames}`,
            });
        }
        const tail = startedAt + targetMs - performance.now();
        if (tail > 1) await delay(tail);

        recorder.stop();
        await stopped;
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' });
        if (!blob.size) throw new Error('裁剪结果为空');
        return { blob, fileName: `trimmed_video.${ext}`, width, height };
    } finally {
        if (recording?.state === 'recording') recording.stop();
        capture?.getTracks().forEach(track => track.stop());
        video.removeAttribute('src');
        video.load();
        video.remove();
    }
}

export async function convertTrimVideo(opts: {
    videoUrl: string;
    sourceNode?: CanvasNode;
    start: number;
    end: number;
    width?: number;
    height?: number;
    /** Browser frame recording has no audio track; do not silently lose requested sound. */
    requireAudio?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: TrimProgress) => void;
}): Promise<{ blob: Blob; width: number; height: number; fileName: string }> {
    const resolved = await resolveDepthVideoSource(opts.sourceNode, opts.videoUrl);
    const { url, revoke } = resolved.url
        ? resolved
        : await stabilizeBlobUrlForVideoExtraction(opts.videoUrl);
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
            opts.onProgress?.({ percent: 94, text: '正在保存裁剪视频...' });
            return {
                blob: native.blob,
                width: opts.width || 0,
                height: opts.height || 0,
                fileName: native.fileName,
            };
        }
        if (opts.requireAudio) throw new Error('保留原声需要桌面 FFmpeg 裁剪，请检查 FFmpeg，或取消“保留原声”后重试。');
        const fallback = await convertWithCanvas({
            url,
            start: opts.start,
            end: opts.end,
            signal: opts.signal,
            onProgress: opts.onProgress,
        });
        opts.onProgress?.({ percent: 94, text: '正在保存裁剪视频...' });
        return fallback;
    } finally {
        revoke?.();
    }
}

export async function persistAndPlaceTrimVideo(opts: {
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
    const persisted = await persistDepthVideoForInputImage(opts.blob, {
        sourceNodeId: opts.sourceNode.id,
        width: opts.width,
        height: opts.height,
        fileName: opts.fileName,
        source: 'video_crop',
        assetPrefix: 'video_crop',
        extraSettings: {
            videoTrimConfig: {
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
        nodeName: '裁剪视频',
    });
}
