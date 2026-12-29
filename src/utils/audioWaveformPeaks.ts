import { BoundedLruCache } from './boundedLruCache';

/** 波形峰值缓存：key 含 url 与条数，以前只增不减。 */
const peakCache = new BoundedLruCache<number[]>({ maxEntries: 200 });
const PEAK_CACHE_VERSION = 'v2';

function cacheKey(audioUrl: string, barCount: number): string {
    return `${PEAK_CACHE_VERSION}:${barCount}:${audioUrl}`;
}

export function getCachedWaveformPeaks(audioUrl: string, barCount: number): number[] | null {
    return peakCache.get(cacheKey(audioUrl, barCount)) ?? null;
}

export function fallbackPeaks(seed: string, count: number): number[] {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
        h ^= i;
        h = Math.imul(h, 16777619);
        const n = ((h >>> 0) % 1000) / 1000;
        out.push(0.12 + n * 0.78);
    }
    return out;
}

export function waveformPeakDynamicRange(peaks: number[]): number {
    if (peaks.length < 2) return 0;
    return Math.max(...peaks) - Math.min(...peaks);
}

export function normalizePeaksForDisplay(peaks: number[]): number[] {
    if (!peaks.length) return peaks;
    const max = Math.max(...peaks, 1e-6);
    const min = Math.min(...peaks);
    const range = max - min;
    if (range < 0.02) {
        return peaks.map((p) => Math.max(0.12, Math.min(1, p)));
    }
    return peaks.map((p) => 0.1 + ((p - min) / range) * 0.86);
}

function peaksFromAudioBuffer(audioBuffer: AudioBuffer, barCount: number): number[] {
    const channel = audioBuffer.getChannelData(0);
    if (!channel.length) return [];
    const block = Math.max(1, Math.floor(channel.length / barCount));
    const raw: number[] = [];

    for (let i = 0; i < barCount; i++) {
        const start = i * block;
        let sumSq = 0;
        let count = 0;
        let peak = 0;

        for (let j = 0; j < block && start + j < channel.length; j++) {
            const v = Math.abs(channel[start + j]);
            peak = Math.max(peak, v);
            sumSq += v * v;
            count++;
        }

        const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
        raw.push(peak * 0.55 + rms * 0.45);
    }

    return normalizePeaksForDisplay(raw);
}

async function fetchAudioArrayBuffer(audioUrl: string): Promise<ArrayBuffer | null> {
    if (audioUrl.startsWith('blob:') || audioUrl.startsWith('data:')) {
        try {
            const res = await fetch(audioUrl);
            if (!res.ok) return null;
            return res.arrayBuffer();
        } catch {
            return null;
        }
    }

    if (audioUrl.startsWith('http://') || audioUrl.startsWith('https://')) {
        try {
            const { downloadWithFallback } = await import('./tauriDownloader');
            const blob = await downloadWithFallback(audioUrl, 300000);
            if (blob.size > 0) return blob.arrayBuffer();
        } catch {
            /* fall through */
        }

        try {
            const res = await fetch(audioUrl, { mode: 'cors', credentials: 'omit' });
            if (res.ok) return res.arrayBuffer();
        } catch {
            /* fall through */
        }

        try {
            const { assetStore } = await import('./assetStore');
            const blob = await assetStore.getAssetBlobByRemoteUrl(audioUrl);
            if (blob?.size) return blob.arrayBuffer();
        } catch {
            /* ignore */
        }
    }

    return null;
}

export type WaveformDecodeResult = {
    peaks: number[];
    durationSeconds: number;
};

export async function decodeWaveformPeaksWithDuration(
    audioUrl: string,
    barCount: number,
): Promise<WaveformDecodeResult | null> {
    if (!audioUrl) return null;

    const cached = getCachedWaveformPeaks(audioUrl, barCount);
    if (cached?.length) {
        return { peaks: cached, durationSeconds: 0 };
    }

    try {
        const buf = await fetchAudioArrayBuffer(audioUrl);
        if (!buf) return null;
        const ctx = new AudioContext();
        try {
            const audioBuffer = await ctx.decodeAudioData(buf.slice(0));
            const peaks = peaksFromAudioBuffer(audioBuffer, barCount);
            if (!peaks.length) return null;
            peakCache.set(cacheKey(audioUrl, barCount), peaks);
            return { peaks, durationSeconds: audioBuffer.duration };
        } finally {
            void ctx.close();
        }
    } catch {
        return null;
    }
}

export async function decodeWaveformPeaks(audioUrl: string, barCount: number): Promise<number[] | null> {
    const result = await decodeWaveformPeaksWithDuration(audioUrl, barCount);
    return result?.peaks ?? null;
}

export function waveformBarHeightPx(peak: number, trackHeight: number, minPx = 2): number {
    if (!Number.isFinite(trackHeight) || trackHeight <= 0) return minPx;
    return Math.max(minPx, Math.round(peak * trackHeight * 0.9));
}
