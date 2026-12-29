/**
 * 将音频 URL 或 Blob 转为 MP3 并返回 Blob，用于「下载为 MP3」等能力
 * 使用 Web Audio API 解码 + lamejs 编码
 */

import { saveToDisk } from './nativeStore';
import { sanitizeDownloadFileName } from './downloadFileName';

const SAMPLE_BLOCK = 1152; // lamejs 推荐每次编码的采样数

function normalizeDownloadFilename(filename: string): string {
    const ext = (filename || '').toLowerCase();
    const baseName = ext.endsWith('.mp3') ? filename : `${filename.replace(/\.[^.]+$/, '') || 'audio'}.mp3`;
    return sanitizeDownloadFileName(baseName);
}

async function fetchAudioBlob(url: string): Promise<Blob | null> {
    try {
        if (url.startsWith('blob:') || url.startsWith('data:')) {
            const response = await fetch(url);
            return response.ok ? response.blob() : null;
        }
        if (url.startsWith('http://') || url.startsWith('https://')) {
            const useTauriFirst = typeof window !== 'undefined' && '__TAURI__' in window;
            if (useTauriFirst) {
                try {
                    const { downloadWithFallback } = await import('./tauriDownloader');
                    return await downloadWithFallback(url, 120000);
                } catch {
                    /* 降级 fetch */
                }
            }
            const response = await fetch(url, { method: 'GET', mode: 'cors' });
            return response.ok ? response.blob() : null;
        }
    } catch {
        return null;
    }
    return null;
}

function floatTo16BitPCM(float32: Float32Array): Int16Array {
    const int16 = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
        const s = Math.max(-1, Math.min(1, float32[i]));
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return int16;
}

/**
 * 将音频 URL 转为 MP3 Blob
 * @param url 音频 URL（支持 http/https/blob/data）
 * @param options 可选：采样率、比特率等
 * @returns MP3 Blob，失败时返回 null
 */
export async function convertAudioUrlToMp3(
    url: string,
    options?: { sampleRate?: number; bitrate?: number }
): Promise<Blob | null> {
    try {
        const blob = await fetchAudioBlob(url);
        if (!blob) return null;
        return convertAudioBlobToMp3(blob, options);
    } catch {
        return null;
    }
}

/**
 * 将音频 Blob 转为 MP3 Blob
 * @param blob 音频 Blob（wav/ogg/mp3/m4a 等浏览器可解码格式）
 * @param options 可选：比特率（默认 128）
 * @returns MP3 Blob，失败时返回 null
 */
export async function convertAudioBlobToMp3(
    blob: Blob,
    options?: { sampleRate?: number; bitrate?: number }
): Promise<Blob | null> {
    const bitrate = options?.bitrate ?? 128;
    try {
        const arrayBuffer = await blob.arrayBuffer();
        const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
        const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
        const numChannels = decoded.numberOfChannels;
        const sampleRate = decoded.sampleRate;
        const left = decoded.getChannelData(0);
        const right = numChannels > 1 ? decoded.getChannelData(1) : left;

        // 动态引入 lamejs（CommonJS 包可能挂在 default 上）
        const lamejsModule = await import('lamejs');
        const lamejs = lamejsModule.default ?? lamejsModule;
        const Mp3Encoder = lamejs.Mp3Encoder;
        if (!Mp3Encoder) throw new Error('lamejs.Mp3Encoder not found');
        const mp3Encoder = new Mp3Encoder(numChannels, sampleRate, bitrate);

        const left16 = floatTo16BitPCM(left);
        const right16 = numChannels > 1 ? floatTo16BitPCM(right) : left16;

        const mp3Chunks: Int8Array[] = [];
        for (let i = 0; i < left16.length; i += SAMPLE_BLOCK) {
            const leftChunk = left16.subarray(i, i + SAMPLE_BLOCK);
            const rightChunk = right16.subarray(i, i + SAMPLE_BLOCK);
            const mp3buf = mp3Encoder.encodeBuffer(leftChunk, rightChunk);
            if (mp3buf.length > 0) mp3Chunks.push(mp3buf);
        }
        const flush = mp3Encoder.flush();
        if (flush.length > 0) mp3Chunks.push(flush);

        const totalLength = mp3Chunks.reduce((acc, c) => acc + c.length, 0);
        const mp3 = new Uint8Array(totalLength);
        let offset = 0;
        for (const c of mp3Chunks) {
            mp3.set(c, offset);
            offset += c.length;
        }
        return new Blob([mp3], { type: 'audio/mpeg' });
    } catch {
        return null;
    }
}

/**
 * 下载音频到用户指定目录（Tauri saveToDisk），不打开新标签页播放器
 */
export async function downloadAudioToUserFolder(
    url: string,
    filename: string,
    options?: { preferMp3?: boolean },
): Promise<boolean> {
    const baseName = normalizeDownloadFilename(filename);
    try {
        let blob: Blob | null = null;
        if (options?.preferMp3 !== false) {
            blob = await convertAudioUrlToMp3(url);
        }
        if (!blob) {
            blob = await fetchAudioBlob(url);
        }
        if (!blob) return false;
        await saveToDisk(blob, baseName);
        return true;
    } catch (error) {
        console.error('[audioToMp3] downloadAudioToUserFolder failed:', error);
        return false;
    }
}

/**
 * 触发下载 MP3 到用户指定目录
 * @param url 音频 URL
 * @param filename 保存文件名（建议 .mp3）
 */
export async function downloadAudioAsMp3(url: string, filename: string): Promise<boolean> {
    return downloadAudioToUserFolder(url, filename, { preferMp3: true });
}
