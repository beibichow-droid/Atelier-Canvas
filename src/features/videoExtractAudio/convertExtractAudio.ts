import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { resolveDepthVideoSource } from '../videoDepth/convertDepthVideo';
import { stabilizeBlobUrlForVideoExtraction } from '../../utils/videoFrameExtract';
import {
    AUDIO_BITRATE_KBPS,
    AUDIO_NODE_SIZE,
    ERR_EMPTY_SOURCE,
    ERR_EXTRACT_FAILED,
    ERR_NO_AUDIO_TRACK,
    ERR_NO_NODE_FACTORY,
    ERR_UPLOAD_FAILED,
    MSG_EXTRACTING,
    MSG_SAVING,
    SOURCE_VIDEO_EXTRACT_AUDIO,
    buildAudioFilename,
    clampExtractRange,
    selectAudioOutput,
    toFriendlyExtractError,
    type AudioOutputSpec,
} from './audioExtractCore';

export type ExtractAudioProgress = { percent: number; text: string };

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消提取音频');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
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

function floatTo16BitPCM(float32: Float32Array): Int16Array {
    const int16 = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
        const s = Math.max(-1, Math.min(1, float32[i]));
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return int16;
}

function writeWavFromBuffer(buffer: AudioBuffer): Blob {
    const channels = Math.max(1, buffer.numberOfChannels);
    const sampleRate = buffer.sampleRate;
    const frames = buffer.length;
    const bitsPerSample = 16;
    const blockAlign = channels * (bitsPerSample / 8);
    const dataSize = frames * blockAlign;
    const header = 44;
    const bytes = new ArrayBuffer(header + dataSize);
    const view = new DataView(bytes);
    const writeAscii = (offset: number, text: string) => {
        for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    };
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);
    const pcm = new Int16Array(bytes, header);
    const left = buffer.getChannelData(0);
    const right = channels > 1 ? buffer.getChannelData(1) : left;
    for (let i = 0; i < frames; i++) {
        const l = Math.max(-1, Math.min(1, left[i] || 0));
        pcm[i * channels] = l < 0 ? l * 0x8000 : l * 0x7fff;
        if (channels > 1) {
            const r = Math.max(-1, Math.min(1, right[i] || 0));
            pcm[i * channels + 1] = r < 0 ? r * 0x8000 : r * 0x7fff;
        }
    }
    return new Blob([bytes], { type: 'audio/wav' });
}

async function encodeMp3FromBuffer(buffer: AudioBuffer): Promise<Blob | null> {
    try {
        const lamejsModule = await import('lamejs');
        const lamejs = (lamejsModule as { default?: typeof lamejsModule }).default ?? lamejsModule;
        const Mp3Encoder = (lamejs as { Mp3Encoder?: new (c: number, r: number, b: number) => { encodeBuffer: (l: Int16Array, r?: Int16Array) => Int8Array; flush: () => Int8Array } }).Mp3Encoder;
        if (!Mp3Encoder) return null;
        const channels = Math.min(2, Math.max(1, buffer.numberOfChannels));
        const encoder = new Mp3Encoder(channels, buffer.sampleRate, AUDIO_BITRATE_KBPS);
        const left = floatTo16BitPCM(buffer.getChannelData(0));
        const right = channels > 1 ? floatTo16BitPCM(buffer.getChannelData(1)) : left;
        const block = 1152;
        const chunks: Int8Array[] = [];
        for (let i = 0; i < left.length; i += block) {
            const next = encoder.encodeBuffer(left.subarray(i, i + block), right.subarray(i, i + block));
            if (next.length) chunks.push(next);
        }
        const flush = encoder.flush();
        if (flush.length) chunks.push(flush);
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        if (!total) return null;
        const bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.length;
        }
        return new Blob([bytes], { type: 'audio/mpeg' });
    } catch {
        return null;
    }
}

function sliceAudioBuffer(source: AudioBuffer, start: number, end: number): AudioBuffer {
    const range = clampExtractRange(start, end, source.duration);
    const sampleRate = source.sampleRate;
    const from = Math.max(0, Math.min(source.length, Math.floor(range.start * sampleRate)));
    const to = Math.max(from + 1, Math.min(source.length, Math.ceil(range.end * sampleRate)));
    const length = Math.max(1, to - from);
    const sliced = new AudioBuffer({
        length,
        numberOfChannels: source.numberOfChannels,
        sampleRate,
    });
    for (let channel = 0; channel < source.numberOfChannels; channel++) {
        sliced.copyToChannel(source.getChannelData(channel).subarray(from, from + length), channel);
    }
    return sliced;
}

async function decodeAudioFromUrl(url: string): Promise<AudioBuffer> {
    const response = await fetch(url);
    if (!response.ok) {
        const err = new Error(`源视频下载失败 (${response.status})`);
        (err as Error & { status?: number }).status = response.status;
        throw err;
    }
    const blob = await response.blob();
    const context = new (window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)();
    try {
        return await context.decodeAudioData(await blob.arrayBuffer());
    } finally {
        void context.close();
    }
}

function specFromBlob(blob: Blob, preferred: AudioOutputSpec): AudioOutputSpec {
    if (blob.type.includes('mpeg') || blob.type.includes('mp3')) return selectAudioOutput(true);
    if (blob.type.includes('wav')) return selectAudioOutput(false);
    return preferred;
}

async function convertWithFfmpeg(opts: {
    url: string;
    sourceNode?: CanvasNode;
    start: number;
    end: number;
    signal?: AbortSignal;
    onProgress?: (progress: ExtractAudioProgress) => void;
}): Promise<{ blob: Blob; spec: AudioOutputSpec } | null> {
    if (!isDesktopRuntime()) return null;
    try {
        const { invoke } = await import('@tauri-apps/api/core');
        const { readFileAsBlob, writeBlobToFile } = await import('../../utils/tauriBinaryIpc');
        opts.onProgress?.({ percent: 12, text: '正在准备提取音频...' });
        const diskPath = await resolveDiskPath(opts.sourceNode);
        const tempDir = await invoke<string>('get_export_temp_dir');
        const spec = selectAudioOutput(true);
        const outputPath = joinDesktopPath(tempDir, `${Date.now()}_${buildAudioFilename(spec)}`);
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
                opts.onProgress?.({ percent: 18, text: '正在下载源视频...' });
                const res = await fetch(opts.url);
                if (!res.ok) {
                    const err = new Error(`源视频下载失败 (${res.status})`);
                    (err as Error & { status?: number }).status = res.status;
                    throw err;
                }
                const blob = await res.blob();
                assertAlive(opts.signal);
                input = joinDesktopPath(tempDir, `extract_audio_src_${Date.now()}.mp4`);
                await writeBlobToFile(input, blob);
                wroteTempInput = true;
            }
        }
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 36, text: MSG_EXTRACTING });
        const written = await invoke<string>('ffmpeg_extract_audio', {
            args: {
                input,
                outputPath,
                start: opts.start,
                end: opts.end,
            },
        });
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 86, text: '正在读取音频...' });
        const blob = await readFileAsBlob(written || outputPath);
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
            await remove(written || outputPath);
        } catch {
            /* already copied */
        }
        if (!blob.size) return null;
        return { blob, spec: specFromBlob(blob, spec) };
    } catch (error) {
        if ((error as { cancelled?: boolean })?.cancelled) throw error;
        const message = error instanceof Error ? error.message : String(error || '');
        if (message.includes(ERR_NO_AUDIO_TRACK)) throw new Error(ERR_NO_AUDIO_TRACK);
        console.warn('[videoExtractAudio] FFmpeg 提取不可用，回退浏览器编码:', error);
        return null;
    }
}

async function convertWithBrowser(opts: {
    url: string;
    start: number;
    end: number;
    signal?: AbortSignal;
    onProgress?: (progress: ExtractAudioProgress) => void;
}): Promise<{ blob: Blob; spec: AudioOutputSpec }> {
    opts.onProgress?.({ percent: 20, text: '正在解码音轨...' });
    const decoded = await decodeAudioFromUrl(opts.url);
    assertAlive(opts.signal);
    if (!(decoded.duration > 0) || decoded.length < 32) throw new Error(ERR_NO_AUDIO_TRACK);
    opts.onProgress?.({ percent: 48, text: MSG_EXTRACTING });
    const sliced = sliceAudioBuffer(decoded, opts.start, opts.end);
    const mp3 = await encodeMp3FromBuffer(sliced);
    assertAlive(opts.signal);
    if (mp3 && mp3.size > 0) return { blob: mp3, spec: selectAudioOutput(true) };
    opts.onProgress?.({ percent: 72, text: '正在回退为 WAV...' });
    const wav = writeWavFromBuffer(sliced);
    if (!wav.size) throw new Error(ERR_EXTRACT_FAILED);
    return { blob: wav, spec: selectAudioOutput(false) };
}

export async function convertExtractAudio(opts: {
    videoUrl: string;
    sourceNode?: CanvasNode;
    start: number;
    end: number;
    signal?: AbortSignal;
    onProgress?: (progress: ExtractAudioProgress) => void;
}): Promise<{ blob: Blob; spec: AudioOutputSpec; fileName: string }> {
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
        const result = native || await convertWithBrowser({
            url,
            start: opts.start,
            end: opts.end,
            signal: opts.signal,
            onProgress: opts.onProgress,
        });
        opts.onProgress?.({ percent: 94, text: MSG_SAVING });
        return {
            blob: result.blob,
            spec: result.spec,
            fileName: buildAudioFilename(result.spec),
        };
    } catch (error) {
        if ((error as { cancelled?: boolean })?.cancelled) throw error;
        throw new Error(toFriendlyExtractError(error, url));
    } finally {
        revoke?.();
    }
}

export async function persistExtractedAudioForInputImage(
    blob: Blob,
    opts: {
        sourceNodeId: string;
        fileName: string;
        spec: AudioOutputSpec;
        extraSettings?: Record<string, unknown>;
    },
): Promise<{ content: string; settings: Record<string, unknown> }> {
    const file = new File([blob], opts.fileName, { type: blob.type || opts.spec.mime });
    const { isGlobalOssUploadEnabled, uploadGlobalMaterialAudio, buildUrlOnlyNodePatch } =
        await import('../../utils/globalOssMaterial');

    if (isGlobalOssUploadEnabled()) {
        try {
            const uploaded = await uploadGlobalMaterialAudio(file);
            const patch = buildUrlOnlyNodePatch(uploaded, {
                mediaType: 'audio',
                source: SOURCE_VIDEO_EXTRACT_AUDIO,
                musicTitle: '提取音频',
                ...(opts.extraSettings || {}),
            });
            return {
                content: String(patch.content || uploaded.displayUrl),
                settings: (patch.settings || {}) as Record<string, unknown>,
            };
        } catch (error) {
            console.warn('[videoExtractAudio] OSS 上传失败，回退本地:', error);
        }
    }

    const sourceId = String(opts.sourceNodeId || 'audio').replace(/[^\w.-]+/g, '_').slice(0, 48);
    const assetId = `video_extract_audio_${sourceId}_${Date.now()}`;
    const { assetStore } = await import('../../utils/assetStore');
    await assetStore.init();
    await assetStore.saveBlobAsset(assetId, blob, `file://video_extract_audio/${opts.fileName}`, 'local');
    try {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../../hooks/useCacheDirectory');
        const { isCanvasLocalCacheMode } = await import('../../utils/canvasStorageMode');
        if (isCanvasLocalCacheMode()) {
            await ensureCacheRootReadyForWrite();
            if (localCacheManager.isAvailable()) {
                await localCacheManager.saveAsset(
                    assetId,
                    blob,
                    blob.type || opts.spec.mime,
                    `file://video_extract_audio/${opts.fileName}`,
                );
            }
        }
    } catch {
        /* IDB 仍可用 */
    }
    const displayUrl = await assetStore.getAssetUrl(assetId);
    if (!displayUrl) throw new Error(ERR_UPLOAD_FAILED);
    const { mergeInputImageLocalCacheAssetSettings } = await import('../../utils/editImageHistoryLocalCache');
    return {
        content: displayUrl,
        settings: {
            ...mergeInputImageLocalCacheAssetSettings({ mediaType: 'audio' }, assetId),
            mediaType: 'audio',
            source: SOURCE_VIDEO_EXTRACT_AUDIO,
            musicTitle: '提取音频',
            ...(opts.extraSettings || {}),
        },
    };
}

export async function persistAndPlaceExtractedAudio(opts: {
    blob: Blob;
    spec: AudioOutputSpec;
    fileName: string;
    sourceNode: CanvasNode;
    startTime: number;
    endTime: number;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
}): Promise<string> {
    if (!opts.generateId || !opts.setNodes) throw new Error(ERR_NO_NODE_FACTORY);
    const persisted = await persistExtractedAudioForInputImage(opts.blob, {
        sourceNodeId: opts.sourceNode.id,
        fileName: opts.fileName,
        spec: opts.spec,
        extraSettings: {
            videoExtractAudioConfig: {
                startTime: opts.startTime,
                endTime: opts.endTime,
                duration: opts.endTime - opts.startTime,
                format: opts.spec.ext,
            },
            sourceNodeId: opts.sourceNode.id,
        },
    });
    const nodeW = opts.sourceNode.width ?? 300;
    const id = opts.generateId();
    const created = createNode(
        id,
        'input-image',
        (opts.sourceNode.x ?? 0) + nodeW + 24,
        opts.sourceNode.y ?? 0,
        '提取音频',
        persisted.settings,
        opts.nodes || [],
    );
    opts.setNodes((prev) => [
        ...prev,
        {
            ...created,
            content: persisted.content,
            width: AUDIO_NODE_SIZE.width,
            height: AUDIO_NODE_SIZE.height,
            settings: {
                ...created.settings,
                ...persisted.settings,
                mediaType: 'audio',
            },
        },
    ]);
    opts.setSelectedNodeId?.(id);
    return id;
}
