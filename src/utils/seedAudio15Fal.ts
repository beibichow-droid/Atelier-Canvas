/**
 * Seed Audio 1.5 - Fal（整合 4 个官方端点，按能力模式路由）：
 * - text-to-audio     → bytedance/seed-audio-1.5/text-to-audio
 * - video-dubbing     → bytedance/seed-audio-1.5/video-dubbing
 * - stem-separation   → bytedance/seed-audio-1.5/stem-separation
 * - video-translation → bytedance/seed-audio-1.5/video-translation
 */

import {
    clampSeedAudioFalPitchRate,
    expandSeedAudioFalPromptRefs,
    mapSeedAudioUiRateToFalSpeed,
    mapSeedAudioUiRateToFalVolume,
} from './seedAudioFal';
import {
    SEED_AUDIO_VT_FAL_API_PATH,
    SEED_AUDIO_VT_FAL_ENHANCEMENTS,
    SEED_AUDIO_VT_FAL_LANGUAGES,
    buildSeedAudioVtFalPayload,
    normalizeSeedAudioVtFalGlossaries,
    normalizeSeedAudioVtFalSafetyChecker,
    normalizeSeedAudioVtFalSubtitleUrl,
    resolveSeedAudioVtFalEnhancement,
    resolveSeedAudioVtFalLanguage,
} from './seedAudioVideoTranslationFal';

export const SEED_AUDIO_15_FAL_MODEL_ID = 'seed-audio-1.5-fal';
export const SEED_AUDIO_15_FAL_TEXT_TO_AUDIO_PATH = 'bytedance/seed-audio-1.5/text-to-audio';
export const SEED_AUDIO_15_FAL_VIDEO_DUBBING_PATH = 'bytedance/seed-audio-1.5/video-dubbing';
export const SEED_AUDIO_15_FAL_STEM_SEPARATION_PATH = 'bytedance/seed-audio-1.5/stem-separation';
export const SEED_AUDIO_15_FAL_VIDEO_TRANSLATION_PATH = SEED_AUDIO_VT_FAL_API_PATH;
export const SEED_AUDIO_15_FAL_API_MODEL = SEED_AUDIO_15_FAL_TEXT_TO_AUDIO_PATH;

export const SEED_AUDIO_15_FAL_MAX_PROMPT_CHARS = 2048;
export const SEED_AUDIO_15_FAL_MAX_AUDIO_REFS = 6;
export const SEED_AUDIO_15_FAL_MAX_IMAGE_REFS = 1;
export const SEED_AUDIO_15_FAL_MAX_VIDEO_REFS = 1;

export const SEED_AUDIO_15_FAL_MODES = [
    { id: 'text-to-audio', name: '音频生成' },
    { id: 'video-dubbing', name: '视频配音' },
    { id: 'stem-separation', name: '音频分轨' },
    { id: 'video-translation', name: '视频翻译' },
] as const;
export type SeedAudio15FalMode = (typeof SEED_AUDIO_15_FAL_MODES)[number]['id'];

export const SEED_AUDIO_15_FAL_FORMATS = ['mp3', 'wav', 'pcm', 'ogg_opus'] as const;
export type SeedAudio15FalFormat = (typeof SEED_AUDIO_15_FAL_FORMATS)[number];
export const SEED_AUDIO_15_FAL_SAMPLE_RATES = [8000, 16000, 24000, 32000, 44100, 48000] as const;

export const SEED_AUDIO_15_FAL_LANGUAGES = SEED_AUDIO_VT_FAL_LANGUAGES;
export const SEED_AUDIO_15_FAL_ENHANCEMENTS = SEED_AUDIO_VT_FAL_ENHANCEMENTS;

export const SEED_AUDIO_15_FAL_STEM_DEFAULT_PROMPT =
    'Split this audio into separate tracks for vocals, sound effects, and background music, and provide the name and content description for each track.';

export function isSeedAudio15FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEED_AUDIO_15_FAL_MODEL_ID;
}

export function formatSeedAudio15FalDisplayName(_modelId?: string): string {
    return 'Seed Audio 1.5 - Fal';
}

export function formatSeedAudio15FalDisplayNameShort(_modelId?: string): string {
    return 'Seed Audio 1.5';
}

export function resolveSeedAudio15FalMode(v: unknown): SeedAudio15FalMode {
    const s = String(v || '').trim();
    return (SEED_AUDIO_15_FAL_MODES.find((m) => m.id === s)?.id ?? 'text-to-audio') as SeedAudio15FalMode;
}

export function getSeedAudio15FalApiPath(mode: unknown): string {
    const m = resolveSeedAudio15FalMode(mode);
    switch (m) {
        case 'video-dubbing':
            return SEED_AUDIO_15_FAL_VIDEO_DUBBING_PATH;
        case 'stem-separation':
            return SEED_AUDIO_15_FAL_STEM_SEPARATION_PATH;
        case 'video-translation':
            return SEED_AUDIO_15_FAL_VIDEO_TRANSLATION_PATH;
        case 'text-to-audio':
        default:
            return SEED_AUDIO_15_FAL_TEXT_TO_AUDIO_PATH;
    }
}

export function seedAudio15FalModeNeedsVideo(mode: unknown): boolean {
    const m = resolveSeedAudio15FalMode(mode);
    return m === 'video-dubbing' || m === 'video-translation';
}

export function seedAudio15FalModeAcceptsAudioRefs(mode: unknown): boolean {
    const m = resolveSeedAudio15FalMode(mode);
    return m === 'text-to-audio' || m === 'video-dubbing' || m === 'stem-separation';
}

export function seedAudio15FalModeAcceptsImageRef(mode: unknown): boolean {
    return resolveSeedAudio15FalMode(mode) === 'text-to-audio';
}

export function seedAudio15FalModeSupportsProsody(mode: unknown): boolean {
    const m = resolveSeedAudio15FalMode(mode);
    return m === 'text-to-audio' || m === 'video-dubbing';
}

export function resolveSeedAudio15FalFormat(v: unknown): SeedAudio15FalFormat {
    const s = String(v || '').trim().toLowerCase();
    return (SEED_AUDIO_15_FAL_FORMATS as readonly string[]).includes(s) ? (s as SeedAudio15FalFormat) : 'mp3';
}

/** ogg_opus 只支持 48000 Hz；其余默认 44100 Hz */
export function resolveSeedAudio15FalSampleRate(v: unknown, format?: unknown): number {
    if (resolveSeedAudio15FalFormat(format) === 'ogg_opus') return 48000;
    const n = Number(v);
    return (SEED_AUDIO_15_FAL_SAMPLE_RATES as readonly number[]).includes(n) ? n : 44100;
}

export function normalizeSeedAudio15FalNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    settings.seedAudio15FalMode = resolveSeedAudio15FalMode(settings.seedAudio15FalMode);
    settings.seedAudio15FalFormat = resolveSeedAudio15FalFormat(settings.seedAudio15FalFormat);
    settings.seedAudio15FalSampleRate = resolveSeedAudio15FalSampleRate(
        settings.seedAudio15FalSampleRate,
        settings.seedAudio15FalFormat,
    );
    if (settings.seedAudioSpeechRate == null) settings.seedAudioSpeechRate = 0;
    if (settings.seedAudioLoudnessRate == null) settings.seedAudioLoudnessRate = 0;
    if (settings.seedAudioPitchRate == null) settings.seedAudioPitchRate = 0;
    settings.seedAudioVtLanguage = resolveSeedAudioVtFalLanguage(settings.seedAudioVtLanguage);
    settings.seedAudioVtEnhancement = resolveSeedAudioVtFalEnhancement(settings.seedAudioVtEnhancement);
    if (settings.seedAudioVtSubtitleUrl == null) settings.seedAudioVtSubtitleUrl = '';
    if (!Array.isArray(settings.seedAudioVtGlossaries)) settings.seedAudioVtGlossaries = [];
    settings.seedAudioEnableSafetyChecker = normalizeSeedAudioVtFalSafetyChecker(settings.seedAudioEnableSafetyChecker);
}

/** 缺少必填输入时返回提示；齐全时返回空串 */
export function seedAudio15FalInputError(opts: {
    mode: unknown;
    prompt: string;
    audioCount: number;
    videoCount: number;
}): string {
    const mode = resolveSeedAudio15FalMode(opts.mode);
    if (mode === 'text-to-audio') {
        return opts.prompt.trim() ? '' : '请输入音频提示词，或连接文字节点';
    }
    if (mode === 'video-dubbing') {
        if (opts.videoCount <= 0) return '视频配音需要先连接一个视频节点（MP4/MOV，4–360 秒）';
        return opts.prompt.trim() ? '' : '视频配音需要输入完整的对白文本与配音要求';
    }
    if (mode === 'stem-separation') {
        return opts.audioCount > 0 ? '' : '音频分轨需要先连接一段音频（WAV/MP3，2–360 秒，不超过 90 MB）';
    }
    return opts.videoCount > 0 ? '' : '视频翻译需要先连接一个视频节点（MP4/MOV，4–360 秒，含中文或英文语音）';
}

export function buildSeedAudio15FalPayload(opts: {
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
    subtitleUrl?: unknown;
    glossaries?: unknown;
    enableSafetyChecker?: unknown;
}): Record<string, unknown> {
    const mode = resolveSeedAudio15FalMode(opts.mode);
    const format = resolveSeedAudio15FalFormat(opts.format);
    const sampleRate = resolveSeedAudio15FalSampleRate(opts.sampleRate, format);
    const enableSafetyChecker = normalizeSeedAudioVtFalSafetyChecker(opts.enableSafetyChecker);

    if (mode === 'video-translation') {
        return buildSeedAudioVtFalPayload({
            videoUrl: String(opts.videoUrl || '').trim(),
            language: opts.language,
            enhancement: opts.enhancement,
            format,
            sampleRate,
            subtitleUrl: normalizeSeedAudioVtFalSubtitleUrl(opts.subtitleUrl),
            glossaries: normalizeSeedAudioVtFalGlossaries(opts.glossaries),
            enableSafetyChecker,
        });
    }

    if (mode === 'stem-separation') {
        const audioUrl = String(opts.audioUrls?.[0] || '').trim();
        const prompt = String(opts.prompt || '').trim().slice(0, SEED_AUDIO_15_FAL_MAX_PROMPT_CHARS);
        const payload: Record<string, unknown> = {
            audio_url: audioUrl,
            output_format: format,
            sample_rate: sampleRate,
            enable_safety_checker: enableSafetyChecker,
        };
        if (prompt) payload.prompt = prompt;
        return payload;
    }

    const audioUrls = (opts.audioUrls || [])
        .map((u) => String(u || '').trim())
        .filter(Boolean)
        .slice(0, SEED_AUDIO_15_FAL_MAX_AUDIO_REFS);

    if (mode === 'video-dubbing') {
        const payload: Record<string, unknown> = {
            video_url: String(opts.videoUrl || '').trim(),
            prompt: expandSeedAudioFalPromptRefs(String(opts.prompt || ''), audioUrls.length),
            output_format: format,
            sample_rate: sampleRate,
            speed: mapSeedAudioUiRateToFalSpeed(opts.speechRate),
            volume: mapSeedAudioUiRateToFalVolume(opts.loudnessRate),
            pitch: clampSeedAudioFalPitchRate(opts.pitchRate),
            enable_safety_checker: enableSafetyChecker,
        };
        if (audioUrls.length > 0) payload.audio_urls = audioUrls;
        return payload;
    }

    // text-to-audio
    const imageUrl = String(opts.imageUrl || '').trim();
    const useAudio = audioUrls.length > 0;
    const useImage = !useAudio && Boolean(imageUrl);
    const payload: Record<string, unknown> = {
        prompt: expandSeedAudioFalPromptRefs(String(opts.prompt || ''), useAudio ? audioUrls.length : 0),
        output_format: format,
        sample_rate: sampleRate,
        speed: mapSeedAudioUiRateToFalSpeed(opts.speechRate),
        volume: mapSeedAudioUiRateToFalVolume(opts.loudnessRate),
        pitch: clampSeedAudioFalPitchRate(opts.pitchRate),
        enable_safety_checker: enableSafetyChecker,
    };
    if (useAudio) payload.audio_urls = audioUrls;
    if (useImage) payload.image_url = imageUrl;
    return payload;
}

export type SeedAudio15FalStem = {
    name: string;
    description: string;
    url: string;
};

function pickAudioFileUrl(v: unknown): string {
    if (typeof v === 'string') return /^https?:\/\//i.test(v.trim()) ? v.trim() : '';
    if (v && typeof v === 'object') {
        const url = (v as { url?: unknown }).url;
        return typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? url.trim() : '';
    }
    return '';
}

/** 读取 stem-separation 返回的 stems 列表（兼容顶层或包在 data / response 中） */
export function pickSeedAudio15FalStems(data: Record<string, unknown> | null | undefined): SeedAudio15FalStem[] {
    const root = (data || {}) as Record<string, unknown>;
    const container = [root, root.data, root.response].find(
        (o) => o && typeof o === 'object' && Array.isArray((o as Record<string, unknown>).stems),
    ) as Record<string, unknown> | undefined;
    const rawStems = container?.stems;
    if (!Array.isArray(rawStems)) return [];
    const out: SeedAudio15FalStem[] = [];
    rawStems.forEach((item, index) => {
        if (!item || typeof item !== 'object') return;
        const r = item as { audio?: unknown; type?: unknown; name?: unknown; description?: unknown; url?: unknown };
        const url = pickAudioFileUrl(r.audio) || pickAudioFileUrl(r.url);
        if (!url) return;
        const name = String(r.type || r.name || `stem_${index + 1}`).trim() || `stem_${index + 1}`;
        const description = String(r.description || '').trim();
        out.push({ name, description, url });
    });
    return out;
}

export function formatSeedAudio15FalError(error: unknown, mode?: unknown): string {
    const raw = error instanceof Error && error.message ? error.message : String(error || '').trim();
    const m = resolveSeedAudio15FalMode(mode);
    if (!raw) {
        if (m === 'stem-separation') return 'Seed Audio 1.5 音频分轨失败';
        if (m === 'video-dubbing') return 'Seed Audio 1.5 视频配音失败';
        if (m === 'video-translation') return 'Seed Audio 1.5 视频翻译失败';
        return 'Seed Audio 1.5 生成失败';
    }
    if ((m === 'video-dubbing' || m === 'video-translation') && /duration|fps|aspect|pixel|too (long|short|large)/i.test(raw)) {
        return `视频不符合要求（4–360 秒、12–60 fps、宽高比 0.4–2.5、不超过 200 MB）：${raw}`;
    }
    if (m === 'stem-separation' && /duration|too (long|short|large)|size/i.test(raw)) {
        return `音频不符合要求（WAV/MP3，2–360 秒，不超过 90 MB）：${raw}`;
    }
    if (/ImageSize|image\s*size|图片.*(尺寸|大小|过小)/i.test(raw)) {
        return '参考图片尺寸或宽高比无效（需 300–6000 px、宽高比 0.4–2.5、不超过 10 MB），请换图重试';
    }
    return raw;
}
