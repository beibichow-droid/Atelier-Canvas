/**
 * Seed Audio 1.5 - Soon（doubao-seed-audio-1.5）
 * POST {origin}/v1/audio/speech → task_id；GET {origin}/v1/audio/tasks/{task_id} 轮询。
 * 一个模型四种能力，用 mode 选择。
 */
import {
    SEED_AUDIO_VT_FAL_ENHANCEMENTS,
    SEED_AUDIO_VT_FAL_LANGUAGES,
    resolveSeedAudioVtFalEnhancement,
    resolveSeedAudioVtFalLanguage,
} from './seedAudioVideoTranslationFal';

export const SEED_AUDIO_SOON_MODEL_ID = 'seed-audio-1.5-soon';
export const SEED_AUDIO_SOON_API_MODEL = 'doubao-seed-audio-1.5';
export const SEED_AUDIO_SOON_BASE_URL = 'https://api.soonstudio.ai';
export const SEED_AUDIO_SOON_MAX_AUDIO_REFS = 6;
export const SEED_AUDIO_SOON_MAX_PROMPT_CHARS = 2048;

export const SEED_AUDIO_SOON_MODES = [
    { id: 'audio-generation', name: '音频生成' },
    { id: 'video-voice-over', name: '视频配音' },
    { id: 'audio-separation', name: '音频分轨' },
    { id: 'video-dubbing', name: '视频翻配' },
] as const;
export type SeedAudioSoonMode = (typeof SEED_AUDIO_SOON_MODES)[number]['id'];

export const SEED_AUDIO_SOON_LANGUAGES = SEED_AUDIO_VT_FAL_LANGUAGES;
export const SEED_AUDIO_SOON_ENHANCEMENTS = SEED_AUDIO_VT_FAL_ENHANCEMENTS;
export const SEED_AUDIO_SOON_FORMATS = ['wav', 'mp3', 'pcm', 'ogg_opus'] as const;
export type SeedAudioSoonFormat = (typeof SEED_AUDIO_SOON_FORMATS)[number];
export const SEED_AUDIO_SOON_SAMPLE_RATES = [8000, 16000, 24000, 32000, 44100, 48000] as const;

export function isSeedAudioSoonModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEED_AUDIO_SOON_MODEL_ID;
}

export function formatSeedAudioSoonDisplayName(_modelId?: string): string {
    return 'Seed Audio 1.5 - Soon';
}

export function formatSeedAudioSoonDisplayNameShort(_modelId?: string): string {
    return 'Seed Audio 1.5';
}

export function resolveSeedAudioSoonMode(v: unknown): SeedAudioSoonMode {
    const s = String(v || '').trim();
    return (SEED_AUDIO_SOON_MODES.find((m) => m.id === s)?.id ?? 'audio-generation') as SeedAudioSoonMode;
}

export function seedAudioSoonModeNeedsVideo(mode: unknown): boolean {
    const m = resolveSeedAudioSoonMode(mode);
    return m === 'video-voice-over' || m === 'video-dubbing';
}

export function resolveSeedAudioSoonFormat(v: unknown): SeedAudioSoonFormat {
    const s = String(v || '').trim().toLowerCase();
    return (SEED_AUDIO_SOON_FORMATS as readonly string[]).includes(s) ? (s as SeedAudioSoonFormat) : 'wav';
}

/** ogg_opus 只支持 48000 */
export function resolveSeedAudioSoonSampleRate(v: unknown, format?: unknown): number {
    if (resolveSeedAudioSoonFormat(format) === 'ogg_opus') return 48000;
    const n = Number(v);
    return (SEED_AUDIO_SOON_SAMPLE_RATES as readonly number[]).includes(n) ? n : 44100;
}

function clampInt(v: unknown, min: number, max: number): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeSeedAudioSoonNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    settings.seedAudioSoonMode = resolveSeedAudioSoonMode(settings.seedAudioSoonMode);
    settings.seedAudioSoonFormat = resolveSeedAudioSoonFormat(settings.seedAudioSoonFormat);
    settings.seedAudioSoonSampleRate = resolveSeedAudioSoonSampleRate(settings.seedAudioSoonSampleRate, settings.seedAudioSoonFormat);
    settings.seedAudioVtLanguage = resolveSeedAudioVtFalLanguage(settings.seedAudioVtLanguage);
    settings.seedAudioVtEnhancement = resolveSeedAudioVtFalEnhancement(settings.seedAudioVtEnhancement);
}

/** 缺少素材时返回提示文字；齐全时返回空串 */
export function seedAudioSoonInputError(opts: {
    mode: unknown;
    prompt: string;
    audioCount: number;
    videoCount: number;
}): string {
    const mode = resolveSeedAudioSoonMode(opts.mode);
    if (mode === 'audio-generation') return opts.prompt.trim() ? '' : '请输入音频提示词，或连接文字节点';
    if (mode === 'audio-separation') return opts.audioCount > 0 ? '' : '音频分轨需要连接一段音频';
    return opts.videoCount > 0 ? '' : '请先连接一个视频节点（最长 6 分钟）';
}

/** 单个素材传字符串，多个传数组（Soon 文档字段类型为 string，最多 6 个） */
function oneOrMany(urls: string[]): string | string[] | undefined {
    const list = urls.map((u) => String(u || '').trim()).filter(Boolean);
    if (!list.length) return undefined;
    return list.length === 1 ? list[0] : list;
}

export function buildSeedAudioSoonPayload(opts: {
    mode: unknown;
    prompt?: string;
    audioUrls?: string[];
    imageUrl?: string;
    videoUrl?: string;
    format?: unknown;
    sampleRate?: unknown;
    speechRate?: unknown;
    loudnessRate?: unknown;
    pitchRate?: unknown;
    language?: unknown;
    enhancement?: unknown;
}): Record<string, unknown> {
    const mode = resolveSeedAudioSoonMode(opts.mode);
    const format = resolveSeedAudioSoonFormat(opts.format);
    const payload: Record<string, unknown> = {
        model: SEED_AUDIO_SOON_API_MODEL,
        mode,
        format,
        output_format: format,
        sample_rate: String(resolveSeedAudioSoonSampleRate(opts.sampleRate, format)),
    };
    const prompt = String(opts.prompt || '').trim().slice(0, SEED_AUDIO_SOON_MAX_PROMPT_CHARS);
    if (prompt && mode !== 'audio-separation') payload.prompt = prompt;

    if (mode === 'audio-generation') {
        payload.speech_rate = clampInt(opts.speechRate, -50, 100);
        payload.loudness_rate = clampInt(opts.loudnessRate, -50, 100);
        payload.pitch_rate = clampInt(opts.pitchRate, -12, 12);
        const audio = oneOrMany((opts.audioUrls || []).slice(0, SEED_AUDIO_SOON_MAX_AUDIO_REFS));
        const image = String(opts.imageUrl || '').trim();
        // 参考音频与参考图互斥，音频优先
        if (audio) payload.audio = audio;
        else if (image) payload.image = image;
    } else if (mode === 'audio-separation') {
        const audio = String(opts.audioUrls?.[0] || '').trim();
        if (audio) payload.audio = audio;
    } else {
        const video = String(opts.videoUrl || '').trim();
        if (video) payload.video = video;
        if (mode === 'video-dubbing') {
            payload.target_language = resolveSeedAudioVtFalLanguage(opts.language);
            payload.dialogue_enhancement = resolveSeedAudioVtFalEnhancement(opts.enhancement);
        }
    }
    return payload;
}

function asRecord(v: unknown): Record<string, unknown> | null {
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Soon 外层常包一层 data；把常见层级摊平后再读字段 */
function layers(data: unknown): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    const queue: unknown[] = [data];
    while (queue.length && out.length < 8) {
        const r = asRecord(queue.shift());
        if (!r) continue;
        out.push(r);
        for (const k of ['data', 'result', 'output', 'response']) queue.push(r[k]);
    }
    return out;
}

export function extractSeedAudioSoonTaskId(data: unknown): string {
    for (const r of layers(data)) {
        for (const k of ['task_id', 'taskId', 'id']) {
            const v = r[k];
            if (typeof v === 'string' && v.trim()) return v.trim();
            if (typeof v === 'number') return String(v);
        }
    }
    const root = asRecord(data);
    return typeof root?.data === 'string' ? root.data.trim() : '';
}

export function readSeedAudioSoonStatus(data: unknown): string {
    for (const r of layers(data)) {
        const v = r.status ?? r.state ?? r.task_status;
        if (typeof v === 'string' && v.trim()) return v.trim().toUpperCase();
    }
    return '';
}

export function isSeedAudioSoonSuccess(status: string): boolean {
    return ['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'DONE', 'FINISHED'].includes(status);
}

export function isSeedAudioSoonFailure(status: string): boolean {
    return ['FAILURE', 'FAILED', 'FAIL', 'ERROR', 'CANCELLED', 'CANCELED', 'TIMEOUT', 'EXPIRED'].includes(status);
}

function urlOf(v: unknown): string {
    if (typeof v === 'string') return /^https?:\/\//i.test(v.trim()) ? v.trim() : '';
    if (Array.isArray(v)) {
        for (const item of v) {
            const u = urlOf(item);
            if (u) return u;
        }
        return '';
    }
    const r = asRecord(v);
    return r ? urlOf(r.url ?? r.audio_url ?? r.file_url) : '';
}

export type SeedAudioSoonResult = {
    audioUrl: string;
    videoUrl: string;
    subtitlesUrl: string;
    /** 音频分轨：人声 / 伴奏等，按返回顺序 */
    stems: Array<{ name: string; url: string }>;
    duration?: number;
};

export function pickSeedAudioSoonResult(data: unknown): SeedAudioSoonResult {
    const result: SeedAudioSoonResult = { audioUrl: '', videoUrl: '', subtitlesUrl: '', stems: [] };
    for (const r of layers(data)) {
        result.audioUrl ||= urlOf(r.audio) || urlOf(r.audio_url) || urlOf(r.audios) || urlOf(r.audio_urls);
        result.videoUrl ||= urlOf(r.video) || urlOf(r.video_url);
        result.subtitlesUrl ||= urlOf(r.subtitles) || urlOf(r.subtitle_url) || urlOf(r.srt_url);
        for (const key of ['stems', 'tracks']) {
            const list = r[key];
            if (Array.isArray(list) && !result.stems.length) {
                list.forEach((item, i) => {
                    const url = urlOf(item);
                    const name = String(asRecord(item)?.name || asRecord(item)?.type || `track${i + 1}`);
                    if (url) result.stems.push({ name, url });
                });
            }
        }
        for (const key of ['vocals', 'vocal', 'vocal_url', 'accompaniment', 'background', 'instrumental']) {
            const url = urlOf(r[key]);
            if (url && !result.stems.some((s) => s.url === url)) result.stems.push({ name: key.replace(/_url$/, ''), url });
        }
        if (result.duration == null) {
            const d = Number(r.duration ?? r.audio_duration);
            if (Number.isFinite(d) && d > 0) result.duration = d;
        }
    }
    // 只有一个网址时（如 url 字段），当作音频
    if (!result.audioUrl) {
        for (const r of layers(data)) {
            const u = urlOf(r.url) || urlOf(r.urls);
            if (u && u !== result.videoUrl) {
                result.audioUrl = u;
                break;
            }
        }
    }
    if (!result.audioUrl && result.stems.length) result.audioUrl = result.stems[0].url;
    return result;
}

export function readSeedAudioSoonError(data: unknown, fallback: string): string {
    for (const r of layers(data)) {
        for (const k of ['fail_reason', 'error_message', 'errorMessage', 'message', 'error']) {
            const v = r[k];
            if (typeof v === 'string' && v.trim()) return v.trim();
            const nested = asRecord(v);
            if (nested && typeof nested.message === 'string' && nested.message.trim()) return nested.message.trim();
        }
    }
    return fallback;
}
