/** 图片输入节点 — 音频素材长条播放器默认尺寸（宽 × 高，逻辑像素） */
export const INPUT_IMAGE_AUDIO_STRIP_SIZE = { width: 444, height: 250 } as const;

export const INPUT_IMAGE_AUDIO_STRIP_MIN_WIDTH = 280;
export const INPUT_IMAGE_AUDIO_STRIP_MAX_WIDTH = 720;

export const INPUT_IMAGE_AUDIO_STRIP_ASPECT =
    INPUT_IMAGE_AUDIO_STRIP_SIZE.width / INPUT_IMAGE_AUDIO_STRIP_SIZE.height;

/** 音频胶囊工具栏上移量（与图片输入顶栏一致，避免贴紧节点/标题） */
export const INPUT_IMAGE_AUDIO_TOOLBAR_TOP_OFFSET_PX = 96;

export function heightForAudioStripWidth(width: number): number {
    return Math.max(56, Math.round(width / INPUT_IMAGE_AUDIO_STRIP_ASPECT));
}

export function clampAudioStripWidth(width: number): number {
    return Math.min(
        INPUT_IMAGE_AUDIO_STRIP_MAX_WIDTH,
        Math.max(INPUT_IMAGE_AUDIO_STRIP_MIN_WIDTH, Math.round(width))
    );
}

/** 解析 Suno 回传时长（秒） */
export function parseSunoSongDuration(song: any): number | undefined {
    const durationMs = song?.metadata?.duration_ms ?? song?.metadata?.durationMs;
    const candidates: unknown[] = [
        song?.duration,
        song?.audio_duration,
        song?.metadata?.duration,
        song?.metadata?.duration_seconds,
        song?.metadata?.length,
        song?.meta?.duration,
        song?.meta?.duration_seconds,
        typeof durationMs === 'number' && durationMs > 0 ? durationMs / 1000 : undefined,
    ];
    for (const raw of candidates) {
        if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
            return raw > 600 ? raw / 1000 : raw;
        }
        if (typeof raw === 'string') {
            const n = parseFloat(raw.replace(/[^\d.]/g, ''));
            if (Number.isFinite(n) && n > 0) return n > 600 ? n / 1000 : n;
        }
    }
    return undefined;
}

/** 解析 Suno 歌曲时长（秒）：API 字段 + 常见 fallback */
export function resolveSunoSongDuration(song: any): number | undefined {
    return (
        parseSunoSongDuration(song) ??
        (typeof song?.duration === 'number' && song.duration > 0 ? song.duration : undefined) ??
        (typeof song?.metadata?.duration === 'number' && song.metadata.duration > 0
            ? song.metadata.duration
            : undefined)
    );
}

/** Suno 流式地址：GET 一次常只拿到当前已生成残片，和播放器实时流不一致 */
export function isSunoStreamingAudioUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    return /audiopipe\.suno\.ai/i.test(u) || /(?:^|[/.])stream[_-]?audio/i.test(u);
}

function collectSunoAudioUrls(song: any): string[] {
    const fields = [
        song?.source_audio_url,
        song?.sourceAudioUrl,
        song?.audio_url,
        song?.audioUrl,
        song?.stream_audio_url,
        song?.streamAudioUrl,
        song?.source_stream_audio_url,
        song?.sourceStreamAudioUrl,
        song?.video_url,
        song?.videoUrl,
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of fields) {
        const url = String(raw || '').trim();
        if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
        seen.add(url);
        out.push(url);
    }
    return out;
}

function scoreSunoAudioUrl(url: string): number {
    if (!url) return -1;
    const path = url.split('?')[0].toLowerCase();
    let score = 0;
    if (/\.mp3$/i.test(path)) score += 100;
    if (/cdn\d*\.suno\.ai/i.test(url)) score += 50;
    if (isSunoStreamingAudioUrl(url)) score -= 80;
    return score;
}

/** 落盘/OSS 优先 CDN MP3，避免 audiopipe 流式残片 */
export function getSunoSongPersistAudioUrl(song: any): string {
    const urls = collectSunoAudioUrls(song);
    if (!urls.length) return '';
    let best = urls[0];
    let bestScore = scoreSunoAudioUrl(best);
    for (let i = 1; i < urls.length; i++) {
        const score = scoreSunoAudioUrl(urls[i]);
        if (score > bestScore) {
            best = urls[i];
            bestScore = score;
        }
    }
    return best;
}

/** Suno 歌曲可播放 URL：有成品直链时不用流式地址 */
export function getSunoSongAudioUrl(song: any): string {
    return (
        getSunoSongPersistAudioUrl(song) ||
        String(song?.audio_url || song?.audioUrl || song?.video_url || '').trim()
    );
}

/** 优先 MP3 直链（cdn*.suno.ai/*.mp3），避免 audiopipe 流式重复占历史 */
function scoreSunoSongForMp3Preference(song: any): number {
    return scoreSunoAudioUrl(getSunoSongAudioUrl(song));
}

/**
 * 选择可靠时长：成品文件以解码为准（Xing 头/码率估算常偏长）；
 * 流式残片解码常偏短，此时才回退播放器元数据。
 */
export function pickReliableAudioDurationSeconds(opts: {
    decoded?: number;
    metadata?: number;
    sizeEstimate?: number;
    url?: string;
}): number | undefined {
    const decoded = opts.decoded && opts.decoded > 0 ? opts.decoded : 0;
    const metadata = opts.metadata && opts.metadata > 0 ? opts.metadata : 0;
    const sizeEstimate = opts.sizeEstimate && opts.sizeEstimate > 0 ? opts.sizeEstimate : 0;
    const streaming = isSunoStreamingAudioUrl(opts.url || '');
    if (decoded > 0) {
        if (streaming && metadata > decoded + 0.5) return metadata;
        return decoded;
    }
    if (metadata > 0) return metadata;
    if (sizeEstimate > 0) return sizeEstimate;
    return undefined;
}

/** 多版本 Suno 结果中只取一条主曲：优先已 complete 的 MP3 直链，其次 batch_index=0 / 更长时长 */
export function pickPrimarySunoSong(songs: any[]): any | undefined {
    if (!songs?.length) return undefined;

    const isCompleteStatus = (song: any): boolean => {
        const st = String(song?.status || song?.state || '').toLowerCase();
        if (!st) return false;
        return (
            st === 'complete' ||
            st === 'completed' ||
            st === 'success' ||
            st === 'succeeded' ||
            st === 'finished' ||
            st === 'done'
        );
    };

    const completePool = songs.filter(isCompleteStatus);
    const pool = completePool.length > 0 ? completePool : songs;

    let best = pool[0];
    let bestScore = scoreSunoSongForMp3Preference(best);
    // batch_index=0 略优先；更长时长略优先（避免过早拿到流式残片）
    if (Number(best?.batch_index) === 0) bestScore += 20;
    const bestDur = resolveSunoSongDuration(best) || 0;
    bestScore += Math.min(bestDur, 600) / 10;

    for (let i = 1; i < pool.length; i++) {
        const candidate = pool[i];
        let score = scoreSunoSongForMp3Preference(candidate);
        if (Number(candidate?.batch_index) === 0) score += 20;
        const dur = resolveSunoSongDuration(candidate) || 0;
        score += Math.min(dur, 600) / 10;
        if (score > bestScore) {
            best = candidate;
            bestScore = score;
        }
    }
    return best;
}

/** 从正在播放的 audio 元素读取已知时长（含 Suno 流式 seekable） */
export function readAudioElementDurationSeconds(audio: HTMLAudioElement): number | undefined {
    const d = audio.duration;
    if (Number.isFinite(d) && d > 0 && d !== Infinity) return d;
    try {
        if (audio.seekable.length > 0) {
            const end = audio.seekable.end(audio.seekable.length - 1);
            if (Number.isFinite(end) && end > 0) return end;
        }
        if (audio.buffered.length > 0) {
            const end = audio.buffered.end(audio.buffered.length - 1);
            if (Number.isFinite(end) && end > 0) return end;
        }
    } catch {
        /* ignore */
    }
    return undefined;
}

/** 跳过 ID3v2 标签，定位 MP3 帧起始 */
function skipId3v2Tag(u8: Uint8Array): number {
    if (u8.length < 10) return 0;
    if (u8[0] !== 0x49 || u8[1] !== 0x44 || u8[2] !== 0x33) return 0;
    const size =
        ((u8[6] & 0x7f) << 21) |
        ((u8[7] & 0x7f) << 14) |
        ((u8[8] & 0x7f) << 7) |
        (u8[9] & 0x7f);
    return Math.min(u8.length, 10 + size);
}

/** 已下载 MP3 按常见码率估算时长（元数据/解码失败时的兜底） */
function estimateMp3DurationFromSize(totalBytes: number, id3Skip = 0): number | undefined {
    const audioBytes = totalBytes - id3Skip;
    if (audioBytes < 80_000) return undefined;
    for (const bitrate of [128000, 192000, 256000, 320000, 160000, 96000]) {
        const seconds = (audioBytes * 8) / bitrate;
        if (seconds >= 45 && seconds <= 720) return seconds;
    }
    return undefined;
}

/** 通过下载并解码音频获取精确时长（Electron 原生下载绕过 CORS） */
async function probeAudioDurationViaDecode(
    url: string,
): Promise<{ decoded?: number; sizeEstimate?: number }> {
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(url, 300000, {
            cacheResult: !isSunoStreamingAudioUrl(url),
        });
        if (!blob.size) return {};
        const buf = await blob.arrayBuffer();
        const u8 = new Uint8Array(buf);
        const id3Skip = skipId3v2Tag(u8);

        let fromDecode: number | undefined;
        try {
            const ctx = new AudioContext();
            try {
                const audioBuffer = await ctx.decodeAudioData(buf.slice(0));
                fromDecode = audioBuffer.duration > 0 ? audioBuffer.duration : undefined;
            } finally {
                void ctx.close();
            }
        } catch {
            /* decodeAudioData 对部分 MP3 编码会失败，走码率估算 */
        }

        return {
            decoded: fromDecode,
            sizeEstimate: estimateMp3DurationFromSize(blob.size, id3Skip),
        };
    } catch {
        return {};
    }
}

function probeAudioDurationViaMetadata(url: string): Promise<number | undefined> {
    return new Promise((resolve) => {
        const audio = document.createElement('audio');
        audio.preload = 'auto';
        let best = 0;
        const finish = (value?: number) => {
            try {
                audio.removeAttribute('src');
                audio.load();
            } catch {
                /* ignore */
            }
            const resolved = Math.max(best, value || 0);
            resolve(resolved > 0 ? resolved : undefined);
        };
        const noteDuration = () => {
            const d = readAudioElementDurationSeconds(audio);
            if (d && d > best) best = d;
        };
        const timer = window.setTimeout(() => finish(), 25000);
        audio.addEventListener('loadedmetadata', noteDuration, { once: false });
        audio.addEventListener('durationchange', noteDuration);
        audio.addEventListener('progress', noteDuration);
        audio.addEventListener(
            'canplaythrough',
            () => {
                noteDuration();
                window.clearTimeout(timer);
                finish();
            },
            { once: true },
        );
        audio.addEventListener(
            'error',
            () => {
                window.clearTimeout(timer);
                finish(undefined);
            },
            { once: true },
        );
        audio.src = url;
    });
}

/** 探测远程音频时长（秒）：成品以解码为准，避免 Xing 头/128k 估算把 1 分多显示成 2 分多 */
export async function probeAudioDurationSeconds(url: string): Promise<number | undefined> {
    const trimmed = String(url || '').trim();
    if (!/^https?:\/\//i.test(trimmed)) return undefined;
    const [fromMeta, fromFile] = await Promise.all([
        probeAudioDurationViaMetadata(trimmed).catch(() => undefined),
        probeAudioDurationViaDecode(trimmed).catch(() => undefined),
    ]);
    return pickReliableAudioDurationSeconds({
        decoded: fromFile?.decoded,
        metadata: fromMeta,
        sizeEstimate: fromFile?.sizeEstimate,
        url: trimmed,
    });
}

export function isInputImageAudioNode(node: {
    type: string;
    settings?: Record<string, unknown>;
    previewType?: string;
}): boolean {
    return (
        node.type === 'input-image' &&
        (node.settings?.mediaType === 'audio' ||
         node.settings?.shotBreakdownRole === 'music' ||
         (node as { previewType?: string }).previewType === 'audio')
    );
}

export function isGenSpeechAudioStripNode(node: {
    type: string;
    settings?: Record<string, unknown>;
}): boolean {
    return node.type === 'gen-speech' && Boolean(node.settings?.audioUrl);
}

export function isGenMusicAudioStripNode(node: {
    type: string;
    settings?: Record<string, unknown>;
}): boolean {
    return node.type === 'gen-music' && Boolean(node.settings?.audioUrl);
}

type AudioStripSuccessPatch = {
    isGenerating: false;
    content: string;
    settings: Record<string, unknown>;
    errorMsg?: undefined;
    prompt?: string;
};

type AudioStripSuccessUpdate = AudioStripSuccessPatch & {
    previewType: 'audio';
    width: number;
    height: number;
};

function buildAudioStripSuccessUpdate(
    node: { width?: number; settings?: Record<string, unknown> },
    patch: AudioStripSuccessPatch,
    stripFlag: 'speechAudioStrip' | 'musicAudioStrip',
): AudioStripSuccessUpdate {
    const stripW = clampAudioStripWidth(node.width || INPUT_IMAGE_AUDIO_STRIP_SIZE.width);
    return {
        ...patch,
        previewType: 'audio',
        width: stripW,
        height: heightForAudioStripWidth(stripW),
        settings: {
            ...patch.settings,
            [stripFlag]: true,
            isGenerating: false,
            progress: 100,
            error: null,
        },
    };
}

/**
 * 语音合成成功后收拢为音频长条，并强制结束生成态。
 * OSS 异步回写必须走这里：旧快照里的 isGenerating:true 不能再被当成「新一轮生成」。
 */
export function buildGenSpeechAudioStripSuccessUpdate(
    node: { width?: number; settings?: Record<string, unknown> },
    patch: AudioStripSuccessPatch,
): AudioStripSuccessUpdate {
    return buildAudioStripSuccessUpdate(node, patch, 'speechAudioStrip');
}

/** 生成音乐成功后收拢为与语音合成一致的音频长条尺寸 */
export function buildGenMusicAudioStripSuccessUpdate(
    node: { width?: number; settings?: Record<string, unknown> },
    patch: AudioStripSuccessPatch,
): AudioStripSuccessUpdate {
    return buildAudioStripSuccessUpdate(node, patch, 'musicAudioStrip');
}

/** 无自定义尺寸时，将节点收拢为音频长条比例 */
export function withInputImageAudioStripLayout(
    updates: Partial<{ width?: number; height?: number; settings?: Record<string, unknown>; content?: string }>,
    node: { content?: string; settings?: Record<string, unknown> }
): typeof updates {
    const settings = { ...(node.settings || {}), ...(updates.settings || {}) } as Record<string, unknown>;
    if (settings.mediaType !== 'audio' || settings.hasCustomSize) {
        return updates;
    }
    const content = updates.content !== undefined ? updates.content : node.content;
    if (!content) return updates;
    const w = clampAudioStripWidth(INPUT_IMAGE_AUDIO_STRIP_SIZE.width);
    return {
        ...updates,
        width: w,
        height: heightForAudioStripWidth(w),
        settings: {
            ...settings,
            imageSize: undefined,
        },
    };
}

const AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|aac|flac|opus|weba)(\?|$)/i;

export function getInputImageAudioFormatLabel(
    audioUrl: string,
    fileName?: string,
    settingsFormat?: string
): string {
    const fromSettings = (settingsFormat || '').trim().toUpperCase();
    if (fromSettings && fromSettings.length <= 5) return fromSettings;
    const fromName = (fileName || '').split('.').pop()?.toUpperCase();
    if (fromName && fromName.length <= 5) return fromName;
    const path = (audioUrl || '').split('?')[0];
    const m = path.match(AUDIO_EXT_RE);
    if (m?.[1]) return m[1].toUpperCase();
    if (audioUrl.startsWith('data:audio/mpeg') || audioUrl.startsWith('data:audio/mp3')) return 'MP3';
    if (audioUrl.startsWith('data:audio/wav')) return 'WAV';
    if (audioUrl.startsWith('data:audio/ogg')) return 'OGG';
    return 'AUDIO';
}
