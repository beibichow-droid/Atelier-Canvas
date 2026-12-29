/** Seed Audio 1.5 视频翻译 - Fal（bytedance/seed-audio-1.5/video-translation）：输入视频，输出配音音轨 + 配音视频 */

export const SEED_AUDIO_VT_FAL_MODEL_ID = 'seed-audio-1.5-video-translation-fal';
export const SEED_AUDIO_VT_FAL_API_PATH = 'bytedance/seed-audio-1.5/video-translation';
export const SEED_AUDIO_VT_FAL_API_MODEL = 'bytedance/seed-audio-1.5/video-translation';

export const SEED_AUDIO_VT_FAL_LANGUAGES: ReadonlyArray<{ id: string; name: string }> = [
    { id: 'zh', name: '中文' },
    { id: 'en', name: '英语' },
    { id: 'ja', name: '日语' },
    { id: 'ko', name: '韩语' },
    { id: 'de', name: '德语' },
    { id: 'fr', name: '法语' },
    { id: 'es-ES', name: '西班牙语（西班牙）' },
    { id: 'es-MX', name: '西班牙语（墨西哥）' },
    { id: 'pt-BR', name: '葡萄牙语（巴西）' },
    { id: 'pt-PT', name: '葡萄牙语（葡萄牙）' },
    { id: 'it', name: '意大利语' },
    { id: 'ru', name: '俄语' },
    { id: 'ar', name: '阿拉伯语' },
    { id: 'hi', name: '印地语' },
    { id: 'th', name: '泰语' },
    { id: 'vi', name: '越南语' },
    { id: 'id', name: '印尼语' },
    { id: 'ms', name: '马来语' },
    { id: 'fil', name: '菲律宾语' },
    { id: 'tr', name: '土耳其语' },
    { id: 'nl', name: '荷兰语' },
    { id: 'pl', name: '波兰语' },
    { id: 'sv', name: '瑞典语' },
    { id: 'fi', name: '芬兰语' },
    { id: 'da', name: '丹麦语' },
    { id: 'no', name: '挪威语' },
    { id: 'cs', name: '捷克语' },
    { id: 'hu', name: '匈牙利语' },
    { id: 'el', name: '希腊语' },
    { id: 'ro', name: '罗马尼亚语' },
];

export const SEED_AUDIO_VT_FAL_ENHANCEMENTS: ReadonlyArray<{ id: string; name: string }> = [
    { id: 'off', name: '关闭' },
    { id: 'low', name: '低' },
    { id: 'medium', name: '中' },
    { id: 'high', name: '高' },
];

export const SEED_AUDIO_VT_FAL_FORMATS = ['mp3', 'wav', 'pcm', 'ogg_opus'] as const;
export type SeedAudioVtFalFormat = (typeof SEED_AUDIO_VT_FAL_FORMATS)[number];
export const SEED_AUDIO_VT_FAL_SAMPLE_RATES = [8000, 16000, 24000, 32000, 44100, 48000] as const;

export type SeedAudioVtFalGlossary = {
    source: string;
    target: string;
};

export function normalizeSeedAudioVtFalSubtitleUrl(v: unknown): string {
    return String(v || '').trim();
}

export function normalizeSeedAudioVtFalGlossaries(v: unknown): SeedAudioVtFalGlossary[] {
    if (!Array.isArray(v)) return [];
    const out: SeedAudioVtFalGlossary[] = [];
    for (const item of v) {
        if (!item || typeof item !== 'object') continue;
        const r = item as { source?: unknown; target?: unknown };
        out.push({
            source: String(r.source || ''),
            target: String(r.target || ''),
        });
    }
    return out;
}

export function normalizeSeedAudioVtFalSafetyChecker(v: unknown): boolean {
    return v === undefined || v === null ? true : Boolean(v);
}

export function isSeedAudioVideoTranslationFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEED_AUDIO_VT_FAL_MODEL_ID;
}

export function formatSeedAudioVtFalDisplayName(_modelId?: string): string {
    return 'Seed Audio 1.5 视频翻译 - Fal';
}

export function formatSeedAudioVtFalDisplayNameShort(_modelId?: string): string {
    return '视频翻译';
}

export function resolveSeedAudioVtFalLanguage(v: unknown): string {
    const s = String(v || '').trim();
    return SEED_AUDIO_VT_FAL_LANGUAGES.some((l) => l.id === s) ? s : 'en';
}

export function resolveSeedAudioVtFalEnhancement(v: unknown): string {
    const s = String(v || '').trim();
    return SEED_AUDIO_VT_FAL_ENHANCEMENTS.some((l) => l.id === s) ? s : 'off';
}

export function resolveSeedAudioVtFalFormat(v: unknown): SeedAudioVtFalFormat {
    const s = String(v || '').trim().toLowerCase();
    return (SEED_AUDIO_VT_FAL_FORMATS as readonly string[]).includes(s) ? (s as SeedAudioVtFalFormat) : 'mp3';
}

/** ogg_opus 只支持 48000 */
export function resolveSeedAudioVtFalSampleRate(v: unknown, format?: unknown): number {
    if (resolveSeedAudioVtFalFormat(format) === 'ogg_opus') return 48000;
    const n = Number(v);
    return (SEED_AUDIO_VT_FAL_SAMPLE_RATES as readonly number[]).includes(n) ? n : 44100;
}

export function normalizeSeedAudioVtFalNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    settings.seedAudioVtLanguage = resolveSeedAudioVtFalLanguage(settings.seedAudioVtLanguage);
    settings.seedAudioVtEnhancement = resolveSeedAudioVtFalEnhancement(settings.seedAudioVtEnhancement);
    settings.seedAudioVtFormat = resolveSeedAudioVtFalFormat(settings.seedAudioVtFormat);
    settings.seedAudioVtSampleRate = resolveSeedAudioVtFalSampleRate(settings.seedAudioVtSampleRate, settings.seedAudioVtFormat);
    if (settings.seedAudioVtSubtitleUrl == null) settings.seedAudioVtSubtitleUrl = '';
    if (!Array.isArray(settings.seedAudioVtGlossaries)) settings.seedAudioVtGlossaries = [];
    if (settings.seedAudioEnableSafetyChecker == null) settings.seedAudioEnableSafetyChecker = true;
}

export function buildSeedAudioVtFalPayload(opts: {
    videoUrl: string;
    language?: unknown;
    enhancement?: unknown;
    format?: unknown;
    sampleRate?: unknown;
    subtitleUrl?: unknown;
    glossaries?: unknown;
    enableSafetyChecker?: unknown;
}): Record<string, unknown> {
    const format = resolveSeedAudioVtFalFormat(opts.format);
    const payload: Record<string, unknown> = {
        video_url: String(opts.videoUrl || '').trim(),
        target_language: resolveSeedAudioVtFalLanguage(opts.language),
        dialogue_enhancement: resolveSeedAudioVtFalEnhancement(opts.enhancement),
        output_format: format,
        sample_rate: resolveSeedAudioVtFalSampleRate(opts.sampleRate, format),
    };
    const subtitleUrl = normalizeSeedAudioVtFalSubtitleUrl(opts.subtitleUrl);
    if (subtitleUrl) {
        payload.subtitle_url = subtitleUrl;
    } else {
        const validGlossaries = normalizeSeedAudioVtFalGlossaries(opts.glossaries)
            .map((g) => ({ source: g.source.trim(), target: g.target.trim() }))
            .filter((g) => g.source && g.target);
        if (validGlossaries.length > 0) {
            payload.glossaries = validGlossaries;
        }
    }
    if (typeof opts.enableSafetyChecker === 'boolean') {
        payload.enable_safety_checker = opts.enableSafetyChecker;
    }
    return payload;
}

function pickFileUrl(v: unknown): string {
    if (typeof v === 'string') return /^https?:\/\//i.test(v) ? v : '';
    if (v && typeof v === 'object') {
        const url = (v as { url?: unknown }).url;
        return typeof url === 'string' ? url : '';
    }
    return '';
}

/** 读取完成结果里的配音视频与字幕地址（结果可能包在 data / response 中） */
export function pickSeedAudioVtFalExtras(data: Record<string, unknown> | null | undefined): {
    videoUrl: string;
    subtitlesUrl: string;
    sourceSubtitlesUrl: string;
} {
    const root = (data || {}) as Record<string, unknown>;
    const inner = [root, root.data, root.response].find(
        (o) => o && typeof o === 'object' && (o as Record<string, unknown>).video,
    ) as Record<string, unknown> | undefined;
    const r = inner || root;
    return {
        videoUrl: pickFileUrl(r.video),
        subtitlesUrl: pickFileUrl(r.subtitles),
        sourceSubtitlesUrl: pickFileUrl(r.source_subtitles),
    };
}

export function formatSeedAudioVtFalError(error: unknown): string {
    const raw = error instanceof Error && error.message ? error.message : String(error || '').trim();
    if (!raw) return '视频翻译失败';
    if (/duration|fps|aspect|pixel|too (long|short|large)/i.test(raw)) {
        return `视频不符合要求（4–360 秒、12–60 fps、宽高比 0.4–2.5、不超过 200 MB）：${raw}`;
    }
    return raw;
}
