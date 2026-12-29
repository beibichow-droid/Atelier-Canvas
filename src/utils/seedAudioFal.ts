/** Seed Audio 1.0 - Fal（bytedance/seed-audio-1.0，对应画布 seed-audio-1.0-fal） */

export const SEED_AUDIO_FAL_MODEL_ID = 'seed-audio-1.0-fal';
export const SEED_AUDIO_FAL_API_PATH = 'bytedance/seed-audio-1.0';
export const SEED_AUDIO_FAL_API_MODEL = 'bytedance/seed-audio-1.0';
export const SEED_AUDIO_FAL_MAX_PROMPT_CHARS = 2048;
export const SEED_AUDIO_FAL_MAX_AUDIO_REFS = 3;
export const SEED_AUDIO_FAL_MAX_IMAGE_REFS = 1;
export const SEED_AUDIO_FAL_FORMATS = ['wav', 'mp3', 'pcm', 'ogg_opus'] as const;
export type SeedAudioFalFormat = (typeof SEED_AUDIO_FAL_FORMATS)[number];
export const SEED_AUDIO_FAL_SAMPLE_RATES = [8000, 16000, 24000, 32000, 44100, 48000] as const;

export const SEED_AUDIO_FAL_PRESET_VOICES: ReadonlyArray<{ id: string; name: string }> = [
    { id: '', name: '默认（自动）' },
    { id: 'stokie_en', name: 'Stokie (EN)' },
    { id: 'vivi_mixed_en_zh_ja_es_id', name: 'Vivi (多语)' },
    { id: 'mindy_en_es_id_pt_zh', name: 'Mindy (多语)' },
    { id: 'kian_en_zh', name: 'Kian (中英)' },
    { id: 'cedric_en_zh', name: 'Cedric (中英)' },
    { id: 'sophie_en_zh', name: 'Sophie (中英)' },
    { id: 'jean_en_zh', name: 'Jean (中英)' },
    { id: 'magnus_en_zh', name: 'Magnus (中英)' },
    { id: 'mabel_en_zh', name: 'Mabel (中英)' },
    { id: 'nadia_en_zh', name: 'Nadia (中英)' },
    { id: 'opal_en_zh', name: 'Opal (中英)' },
    { id: 'pearl_en_zh', name: 'Pearl (中英)' },
    { id: 'quentin_en_zh', name: 'Quentin (中英)' },
    { id: 'corinne_mixed_en_zh', name: 'Corinne (中英混)' },
    { id: 'esther_mixed_en_zh', name: 'Esther (中英混)' },
    { id: 'lyla_mixed_en_zh', name: 'Lyla (中英混)' },
    { id: 'tracy_es_zh', name: 'Tracy (西中)' },
    { id: 'sandy_es_mixed_en_zh', name: 'Sandy (西中英)' },
    { id: 'felix_zh', name: 'Felix (中文)' },
    { id: 'celeste_zh', name: 'Celeste (中文)' },
    { id: 'monkey_king_zh', name: '孙悟空 (中文)' },
];

export function normalizeSeedAudioFalVoice(v: unknown): string {
    return String(v || '').trim();
}

export function normalizeSeedAudioFalMultilingual(v: unknown): boolean {
    return Boolean(v);
}

export function normalizeSeedAudioFalSafetyChecker(v: unknown): boolean {
    return v === undefined || v === null ? true : Boolean(v);
}

export function isSeedAudioFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEED_AUDIO_FAL_MODEL_ID;
}

export function formatSeedAudioFalDisplayName(_modelId?: string): string {
    return 'Seed Audio 1.0 - Fal';
}

export function formatSeedAudioFalDisplayNameShort(_modelId?: string): string {
    return 'Seed Audio';
}

export function normalizeSeedAudioFalFormat(v: unknown): SeedAudioFalFormat {
    const s = String(v || '').trim().toLowerCase();
    if ((SEED_AUDIO_FAL_FORMATS as readonly string[]).includes(s)) {
        return s as SeedAudioFalFormat;
    }
    return 'wav';
}

export function normalizeSeedAudioFalSampleRate(v: unknown): number {
    const n = Number(v);
    if ((SEED_AUDIO_FAL_SAMPLE_RATES as readonly number[]).includes(n)) return n;
    return 24000;
}

export function clampSeedAudioFalSpeechRate(v: unknown): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(-50, Math.round(n)));
}

export function clampSeedAudioFalLoudnessRate(v: unknown): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.min(100, Math.max(-50, Math.round(n)));
}

export function clampSeedAudioFalPitchRate(v: unknown): number {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.min(12, Math.max(-12, Math.round(n)));
}

/** 画布语速 -50~100（0 正常）→ Fal speed 0.5~2（1 正常） */
export function mapSeedAudioUiRateToFalSpeed(v: unknown): number {
    return Math.round((1 + clampSeedAudioFalSpeechRate(v) / 100) * 100) / 100;
}

/** 画布音量 -50~100（0 正常）→ Fal volume 0.5~2（1 正常） */
export function mapSeedAudioUiRateToFalVolume(v: unknown): number {
    return Math.round((1 + clampSeedAudioFalLoudnessRate(v) / 100) * 100) / 100;
}

export function normalizeSeedAudioFalNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    if (settings.seedAudioFormat == null) settings.seedAudioFormat = 'wav';
    if (settings.seedAudioSampleRate == null) settings.seedAudioSampleRate = 24000;
    if (settings.seedAudioSpeechRate == null) settings.seedAudioSpeechRate = 0;
    if (settings.seedAudioLoudnessRate == null) settings.seedAudioLoudnessRate = 0;
    if (settings.seedAudioPitchRate == null) settings.seedAudioPitchRate = 0;
    if (settings.seedAudioFalVoice == null) settings.seedAudioFalVoice = '';
    if (settings.seedAudioFalMultilingual == null) settings.seedAudioFalMultilingual = false;
    if (settings.seedAudioEnableSafetyChecker == null) settings.seedAudioEnableSafetyChecker = true;
}

/**
 * 画布 @音频N / @1 → Fal @Audio1 / @Audio2 / @Audio3。
 * 图生音频不在 prompt 里写 @图片N。
 */
export function expandSeedAudioFalPromptRefs(prompt: string, audioCount: number): string {
    if (!prompt) return prompt;
    let out = prompt;
    if (audioCount <= 0) {
        out = out
            .replace(/@(?:Audio|音频|图片)\d+/gi, ' ')
            .replace(/@\d+/g, ' ')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();
        return out.slice(0, SEED_AUDIO_FAL_MAX_PROMPT_CHARS);
    }
    out = out.replace(/@音频(\d+)/g, '@Audio$1');
    out = out.replace(/@(\d+)/g, (match, numStr) => {
        const pos = parseInt(numStr, 10);
        if (!pos || pos < 1 || pos > audioCount) return match;
        return `@Audio${pos}`;
    });
    return out.slice(0, SEED_AUDIO_FAL_MAX_PROMPT_CHARS);
}

export function buildSeedAudioFalPayload(opts: {
    prompt: string;
    voice?: unknown;
    audioUrls?: string[];
    imageUrl?: string;
    format?: unknown;
    sampleRate?: unknown;
    speechRate?: unknown;
    loudnessRate?: unknown;
    pitchRate?: unknown;
    multilingual?: unknown;
    enableSafetyChecker?: unknown;
}): Record<string, unknown> {
    const audioUrls = (opts.audioUrls || [])
        .map((u) => String(u || '').trim())
        .filter(Boolean)
        .slice(0, SEED_AUDIO_FAL_MAX_AUDIO_REFS);
    const imageUrl = String(opts.imageUrl || '').trim();
    const useAudio = audioUrls.length > 0;
    const useImage = !useAudio && Boolean(imageUrl);
    const voice = normalizeSeedAudioFalVoice(opts.voice);

    const payload: Record<string, unknown> = {
        prompt: expandSeedAudioFalPromptRefs(opts.prompt, useAudio ? audioUrls.length : 0),
        output_format: normalizeSeedAudioFalFormat(opts.format),
        sample_rate: normalizeSeedAudioFalSampleRate(opts.sampleRate),
        speed: mapSeedAudioUiRateToFalSpeed(opts.speechRate),
        volume: mapSeedAudioUiRateToFalVolume(opts.loudnessRate),
        pitch: clampSeedAudioFalPitchRate(opts.pitchRate),
    };
    if (voice) payload.voice = voice;
    if (useAudio) payload.audio_urls = audioUrls;
    if (useImage) payload.image_url = imageUrl;
    if (typeof opts.multilingual === 'boolean') payload.multilingual = opts.multilingual;
    if (typeof opts.enableSafetyChecker === 'boolean') {
        payload.enable_safety_checker = opts.enableSafetyChecker;
    }
    return payload;
}

export function formatSeedAudioFalError(error: unknown): string {
    const raw =
        error instanceof Error && error.message
            ? error.message
            : String(error || '').trim();
    if (!raw) return 'Seed Audio 生成失败';
    if (/ImageSize|image\s*size|图片.*(尺寸|大小|过小)/i.test(raw)) {
        return '参考图片尺寸过小或无效，请换一张更大的图片后重试';
    }
    if (/InvalidPayload|Bad Request|400\b/i.test(raw)) {
        return '参考素材不被上游接受（请确认已连接可访问的图片/音频，且图片不要过小）';
    }
    return raw;
}
