import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { Lut3DData } from '../../utils/lut3dCore';
import type { LutColorState } from '../../utils/lutProcessor';
import { applyLutColorGrading, resolveLutData } from '../../utils/lutProcessor';
import { serializeCubeFile } from '../../utils/lutCubeSerialize';
import { stabilizeBlobUrlForVideoExtraction } from '../../utils/videoFrameExtract';
import {
    persistDepthVideoForInputImage,
    placeDepthVideoNode,
    resolveDepthVideoSource,
} from '../videoDepth/convertDepthVideo';

export type LutVideoProgress = { percent: number; text: string };

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消视频调色');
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
        video.onloadedmetadata = () => {
            if (!video.videoWidth) {
                reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法调色'));
                return;
            }
            resolve();
        };
        video.onerror = () => {
            reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法调色'));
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

function mapManualToEq(state: LutColorState): {
    brightness: number;
    contrast: number;
    saturation: number;
    gamma: number;
    vignette: number;
} {
    const m = state.manual || {};
    const exposure = (m.exposure ?? 0) / 100;
    const brightness = (m.brightness ?? 0) / 100;
    return {
        brightness: Math.max(-1, Math.min(1, brightness * 0.35 + exposure * 0.22)),
        contrast: Math.max(0.2, Math.min(2.4, 1 + (m.contrast ?? 0) / 120)),
        saturation: Math.max(0, Math.min(3, 1 + (m.saturation ?? 0) / 100)),
        gamma: Math.max(0.35, Math.min(2.6, 1 - exposure * 0.28)),
        vignette: Math.max(-1, Math.min(1, (m.vignette ?? 0) / 100)),
    };
}

async function convertWithFfmpeg(opts: {
    url: string;
    sourceNode?: CanvasNode;
    state: LutColorState;
    customLut?: Lut3DData | null;
    signal?: AbortSignal;
    onProgress?: (progress: LutVideoProgress) => void;
}): Promise<{ blob: Blob; fileName: string } | null> {
    if (!isDesktopRuntime()) return null;
    try {
        const { invoke } = await import('@tauri-apps/api/core');
        const { readFileAsBlob, writeBlobToFile } = await import('../../utils/tauriBinaryIpc');
        opts.onProgress?.({ percent: 10, text: '正在准备 LUT 调色...' });
        const lut = await resolveLutData(opts.state, opts.customLut);
        const tempDir = await invoke<string>('get_export_temp_dir');
        const outputPath = joinDesktopPath(tempDir, `lut_graded_${Date.now()}.mp4`);
        let cubePath = '';
        if (lut) {
            cubePath = joinDesktopPath(tempDir, `lut_${Date.now()}.cube`);
            await writeBlobToFile(cubePath, new Blob([serializeCubeFile(lut)], { type: 'text/plain' }));
        }
        const diskPath = await resolveDiskPath(opts.sourceNode);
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
                input = joinDesktopPath(tempDir, `lut_src_${Date.now()}.mp4`);
                await writeBlobToFile(input, blob);
                wroteTempInput = true;
            }
        }
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 28, text: '正在应用 LUT 调色...' });
        const eq = mapManualToEq(opts.state);
        await invoke<string>('ffmpeg_lut_video', {
            args: {
                input,
                outputPath,
                cubePath: cubePath || null,
                strength: opts.state.strength ?? 100,
                brightness: eq.brightness,
                contrast: eq.contrast,
                saturation: eq.saturation,
                gamma: eq.gamma,
                vignette: eq.vignette,
            },
        });
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 88, text: '正在读取调色结果...' });
        const blob = await readFileAsBlob(outputPath);
        try {
            const { remove } = await import('@tauri-apps/plugin-fs');
            await remove(outputPath);
            if (cubePath) await remove(cubePath);
            if (wroteTempInput) await remove(input);
        } catch {
            /* already copied */
        }
        if (!blob.size) return null;
        return { blob, fileName: 'lut_graded_video.mp4' };
    } catch (error) {
        console.warn('[videoLut] FFmpeg 调色不可用，回退浏览器编码:', error);
        return null;
    }
}

async function convertWithCanvas(opts: {
    url: string;
    state: LutColorState;
    customLut?: Lut3DData | null;
    signal?: AbortSignal;
    onProgress?: (progress: LutVideoProgress) => void;
}): Promise<{ blob: Blob; fileName: string; width: number; height: number }> {
    const video = await loadVideo(opts.url);
    try {
        assertAlive(opts.signal);
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const fps = 16;
        const totalFrames = Math.max(1, Math.round((duration || 1 / fps) * fps));
        const { mime, ext } = pickRecorderMime();
        const width = video.videoWidth;
        const height = video.videoHeight;
        const outCanvas = document.createElement('canvas');
        outCanvas.width = width;
        outCanvas.height = height;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) throw new Error('无法创建画布');

        const stream = outCanvas.captureStream(fps);
        const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
        const chunks: BlobPart[] = [];
        const recorder =
            typeof MediaRecorder !== 'undefined' && mime
                ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 })
                : null;
        if (!recorder) throw new Error('当前浏览器无法编码调色视频');
        recorder.ondataavailable = (e) => {
            if (e.data?.size) chunks.push(e.data);
        };
        const stopped = new Promise<void>((resolve, reject) => {
            recorder.onstop = () => resolve();
            recorder.onerror = () => reject(new Error('视频调色编码失败'));
        });
        recorder.start();

        const startedAt = performance.now();
        const targetMs = Math.max(1000 / fps, (duration || 1 / fps) * 1000);
        for (let i = 0; i < totalFrames; i++) {
            assertAlive(opts.signal);
            const time = totalFrames <= 1 ? 0 : (i / Math.max(1, totalFrames - 1)) * Math.max(0, duration - 0.001);
            await seekVideo(video, time);
            outCtx.drawImage(video, 0, 0, width, height);
            const frameUrl = outCanvas.toDataURL('image/jpeg', 0.9);
            const graded = await applyLutColorGrading(frameUrl, opts.state, opts.customLut, Math.max(width, height));
            const img = await loadImage(graded);
            outCtx.drawImage(img, 0, 0, width, height);
            track?.requestFrame?.();
            const due = startedAt + ((i + 1) / totalFrames) * targetMs;
            const wait = due - performance.now();
            if (wait > 1) await delay(wait);
            opts.onProgress?.({
                percent: Math.round(12 + ((i + 1) / totalFrames) * 78),
                text: `正在调色视频... ${i + 1}/${totalFrames}`,
            });
        }
        const tail = startedAt + targetMs - performance.now();
        if (tail > 1) await delay(tail);
        recorder.stop();
        await stopped;
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' });
        if (!blob.size) throw new Error('调色结果为空');
        return { blob, fileName: `lut_graded_video.${ext}`, width, height };
    } finally {
        video.removeAttribute('src');
        video.load();
        video.remove();
    }
}

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('调色帧解码失败'));
        img.src = src;
    });
}

export async function convertLutVideo(opts: {
    videoUrl: string;
    sourceNode?: CanvasNode;
    state: LutColorState;
    customLut?: Lut3DData | null;
    width?: number;
    height?: number;
    signal?: AbortSignal;
    onProgress?: (progress: LutVideoProgress) => void;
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
            state: opts.state,
            customLut: opts.customLut,
            signal: opts.signal,
            onProgress: opts.onProgress,
        });
        if (native) {
            opts.onProgress?.({ percent: 94, text: '正在保存调色视频...' });
            return {
                blob: native.blob,
                width: opts.width || 0,
                height: opts.height || 0,
                fileName: native.fileName,
            };
        }
        const fallback = await convertWithCanvas({
            url,
            state: opts.state,
            customLut: opts.customLut,
            signal: opts.signal,
            onProgress: opts.onProgress,
        });
        opts.onProgress?.({ percent: 94, text: '正在保存调色视频...' });
        return fallback;
    } finally {
        revoke?.();
    }
}

export async function persistAndPlaceLutVideo(opts: {
    blob: Blob;
    fileName: string;
    width: number;
    height: number;
    sourceNode: CanvasNode;
    state: LutColorState;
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
        source: 'video_lut',
        assetPrefix: 'video_lut',
        extraSettings: {
            lutColor: opts.state,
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
        nodeName: 'LUT调色视频',
    });
}
