/** HeyGen Voice / Voice Turbo - Fal（heygen/heygen-voice） */

import {
    getFalPrefix,
    parseFalErrorMessage,
    pollFalUntilAudio,
    throwIfFalTaskFailed,
} from './falComflyApi';
import { fetchWithTauriProxy } from './tauriProxy';

export const HEYGEN_VOICE_FAL_MODEL_ID = 'heygen-voice-fal';
export const HEYGEN_VOICE_TURBO_FAL_MODEL_ID = 'heygen-voice-turbo-fal';
export const HEYGEN_VOICE_FAL_API_PATH = 'heygen/heygen-voice';
export const HEYGEN_VOICE_TURBO_FAL_API_PATH = 'heygen/heygen-voice/turbo';
export const HEYGEN_VOICE_FAL_API_MODEL = HEYGEN_VOICE_FAL_API_PATH;
export const HEYGEN_VOICE_TURBO_FAL_API_MODEL = HEYGEN_VOICE_TURBO_FAL_API_PATH;
export const HEYGEN_VOICE_FAL_DEFAULT_VOICE = 'Jonah';
export const HEYGEN_VOICE_FAL_DEFAULT_LANGUAGE = 'auto';
export const HEYGEN_VOICE_FAL_DEFAULT_EXPRESSIVENESS = 1;
export const HEYGEN_VOICE_FAL_PREVIEW_TEXT = '你好，这是 HeyGen Voice 音色试听。';

const MODEL_META: Record<string, { path: string; label: string; shortLabel: string }> = {
    [HEYGEN_VOICE_FAL_MODEL_ID]: {
        path: HEYGEN_VOICE_FAL_API_PATH,
        label: 'HeyGen Voice - Fal',
        shortLabel: 'HeyGen Voice',
    },
    [HEYGEN_VOICE_TURBO_FAL_MODEL_ID]: {
        path: HEYGEN_VOICE_TURBO_FAL_API_PATH,
        label: 'HeyGen Voice Turbo - Fal',
        shortLabel: 'HeyGen Turbo',
    },
};

export const HEYGEN_VOICE_FAL_VOICES = [
    'Jonah',
    'Nadine',
    'Tabitha',
    'Soren',
    'Elowen',
    'Vincent',
    'Jocelyn',
    'Marielle',
    'Corinne',
    'Lucian',
    'Kieran',
    'Hugh',
    'Noelle',
    'Bram',
    'Ewan',
    'Iona',
    'Cecily',
    'Simon',
    'Weston',
    'Felicity',
    'Gareth',
    'Rory',
    'Meredith',
    'Sabrina',
] as const;

export type HeygenVoiceFalVoice = (typeof HEYGEN_VOICE_FAL_VOICES)[number];

export const HEYGEN_VOICE_FAL_VOICE_OPTIONS: Array<{ id: HeygenVoiceFalVoice; name: string }> =
    HEYGEN_VOICE_FAL_VOICES.map((id) => ({ id, name: id }));

export const HEYGEN_VOICE_FAL_LANGUAGES = [
    'auto',
    'ar', 'be', 'bg', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es',
    'fa', 'fi', 'fr', 'he', 'hi', 'hr', 'hu', 'id', 'it', 'ja',
    'ko', 'mk', 'ms', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl',
    'sr', 'sv', 'ta', 'th', 'tl', 'tr', 'uk', 'vi', 'zh',
] as const;

export type HeygenVoiceFalLanguage = (typeof HEYGEN_VOICE_FAL_LANGUAGES)[number];

const HEYGEN_VOICE_FAL_LANGUAGE_LABELS: Record<HeygenVoiceFalLanguage, string> = {
    auto: '自动',
    ar: '阿拉伯语',
    be: '白俄罗斯语',
    bg: '保加利亚语',
    ca: '加泰罗尼亚语',
    cs: '捷克语',
    da: '丹麦语',
    de: '德语',
    el: '希腊语',
    en: '英语',
    es: '西班牙语',
    fa: '波斯语',
    fi: '芬兰语',
    fr: '法语',
    he: '希伯来语',
    hi: '印地语',
    hr: '克罗地亚语',
    hu: '匈牙利语',
    id: '印尼语',
    it: '意大利语',
    ja: '日语',
    ko: '韩语',
    mk: '马其顿语',
    ms: '马来语',
    nl: '荷兰语',
    pl: '波兰语',
    pt: '葡萄牙语',
    ro: '罗马尼亚语',
    ru: '俄语',
    sk: '斯洛伐克语',
    sl: '斯洛文尼亚语',
    sr: '塞尔维亚语',
    sv: '瑞典语',
    ta: '泰米尔语',
    th: '泰语',
    tl: '菲律宾语',
    tr: '土耳其语',
    uk: '乌克兰语',
    vi: '越南语',
    zh: '中文',
};

export const HEYGEN_VOICE_FAL_LANGUAGE_OPTIONS: Array<{ id: HeygenVoiceFalLanguage; name: string }> =
    HEYGEN_VOICE_FAL_LANGUAGES.map((id) => ({ id, name: HEYGEN_VOICE_FAL_LANGUAGE_LABELS[id] }));

const VOICE_BY_LOWER = new Map(
    HEYGEN_VOICE_FAL_VOICES.map((id) => [id.toLowerCase(), id] as const),
);
const LANGUAGE_BY_LOWER = new Map(
    HEYGEN_VOICE_FAL_LANGUAGES.map((id) => [id.toLowerCase(), id] as const),
);

export function isHeygenVoiceFalModel(modelId: string | undefined | null): boolean {
    return Object.prototype.hasOwnProperty.call(MODEL_META, String(modelId || '').trim());
}

export function heygenVoiceFalApiPath(modelId: string | undefined | null): string {
    return MODEL_META[String(modelId || '').trim()]?.path || HEYGEN_VOICE_FAL_API_PATH;
}

export function formatHeygenVoiceFalDisplayName(modelId?: string): string {
    return MODEL_META[String(modelId || '').trim()]?.label || MODEL_META[HEYGEN_VOICE_FAL_MODEL_ID].label;
}

export function formatHeygenVoiceFalDisplayNameShort(modelId?: string): string {
    return MODEL_META[String(modelId || '').trim()]?.shortLabel || MODEL_META[HEYGEN_VOICE_FAL_MODEL_ID].shortLabel;
}

export function resolveHeygenVoiceFalVoice(voice: unknown): HeygenVoiceFalVoice {
    const id = String(voice || '').trim();
    if ((HEYGEN_VOICE_FAL_VOICES as readonly string[]).includes(id)) {
        return id as HeygenVoiceFalVoice;
    }
    return VOICE_BY_LOWER.get(id.toLowerCase()) || HEYGEN_VOICE_FAL_DEFAULT_VOICE;
}

export function resolveHeygenVoiceFalLanguage(language: unknown): HeygenVoiceFalLanguage {
    const id = String(language || '').trim();
    if ((HEYGEN_VOICE_FAL_LANGUAGES as readonly string[]).includes(id)) {
        return id as HeygenVoiceFalLanguage;
    }
    return LANGUAGE_BY_LOWER.get(id.toLowerCase()) || HEYGEN_VOICE_FAL_DEFAULT_LANGUAGE;
}

export function resolveHeygenVoiceFalExpressiveness(value: unknown): number {
    if (value == null || value === '') return HEYGEN_VOICE_FAL_DEFAULT_EXPRESSIVENESS;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return HEYGEN_VOICE_FAL_DEFAULT_EXPRESSIVENESS;
    const clamped = Math.min(1, Math.max(0, n));
    return Math.round(clamped * 100) / 100;
}

export function normalizeHeygenVoiceFalNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    settings.voiceId = resolveHeygenVoiceFalVoice(settings.voiceId);
    settings.heygenVoiceLanguage = resolveHeygenVoiceFalLanguage(settings.heygenVoiceLanguage);
    settings.heygenExpressiveness = resolveHeygenVoiceFalExpressiveness(settings.heygenExpressiveness);
}

export function buildHeygenVoiceFalPayload(params: {
    text?: string;
    voice?: string;
    language?: string;
    expressiveness?: unknown;
    referenceAudioUrl?: string;
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        text: String(params.text || '').trim() || HEYGEN_VOICE_FAL_PREVIEW_TEXT,
        expressiveness_boost: resolveHeygenVoiceFalExpressiveness(params.expressiveness),
    };
    const language = resolveHeygenVoiceFalLanguage(params.language);
    if (language !== 'auto') payload.language = language;
    const reference = String(params.referenceAudioUrl || '').trim();
    if (reference) payload.reference_audio_url = reference;
    else payload.voice = resolveHeygenVoiceFalVoice(params.voice);
    return payload;
}

/** 短句试听：Comfly /fal → heygen/heygen-voice */
export async function previewHeygenVoiceFal(params: {
    baseUrl: string;
    apiKey: string;
    modelId?: string;
    voice?: string;
    language?: string;
    expressiveness?: unknown;
}): Promise<string> {
    const falPrefix = getFalPrefix(params.baseUrl);
    const modelPath = heygenVoiceFalApiPath(params.modelId);
    const payload = buildHeygenVoiceFalPayload({
        voice: params.voice,
        language: params.language,
        expressiveness: params.expressiveness,
    });
    const submitResp = await fetchWithTauriProxy(`${falPrefix}/${modelPath}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(payload),
    });
    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await submitResp.json()) as Record<string, unknown>;
    } catch {
        throw new Error('HeyGen Voice 音色试听返回无效 JSON');
    }
    if (!submitResp.ok) {
        throw new Error(
            parseFalErrorMessage(submitData) ||
                String(submitData.error || submitData.message || `HeyGen Voice 音色试听失败（HTTP ${submitResp.status}）`),
        );
    }
    throwIfFalTaskFailed(submitData);
    const result = await pollFalUntilAudio({
        falPrefix,
        apiKey: params.apiKey,
        modelPath,
        submitData,
    });
    return result.audioUrl;
}
