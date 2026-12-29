/** MiniMax Speech / Voice Clone / Voice Design - Fal（Comfly /fal → fal-ai/minimax/*） */

import {
    getFalPrefix,
    parseFalErrorMessage,
    pollFalUntilAudio,
    throwIfFalTaskFailed,
} from './falComflyApi';
import {
    MINIMAX_EMOTIONS,
    MINIMAX_VOICE_PRESETS,
    MINIMAX_VOICE_PREVIEW_TEXT,
    voicePreviewTextForId,
    type MinimaxSpeechTaskMode,
} from './minimaxSpeech';
import { fetchWithTauriProxy } from './tauriProxy';

export const MINIMAX_SPEECH_02_HD_FAL_MODEL_ID = 'minimax-speech-02-hd-fal';
export const MINIMAX_SPEECH_02_TURBO_FAL_MODEL_ID = 'minimax-speech-02-turbo-fal';
export const MINIMAX_SPEECH_26_HD_FAL_MODEL_ID = 'minimax-speech-2.6-hd-fal';
export const MINIMAX_SPEECH_26_TURBO_FAL_MODEL_ID = 'minimax-speech-2.6-turbo-fal';
export const MINIMAX_SPEECH_28_HD_FAL_MODEL_ID = 'minimax-speech-2.8-hd-fal';
export const MINIMAX_SPEECH_28_TURBO_FAL_MODEL_ID = 'minimax-speech-2.8-turbo-fal';
export const MINIMAX_VOICE_CLONE_FAL_MODEL_ID = 'minimax-voice-clone-fal';
export const MINIMAX_VOICE_DESIGN_FAL_MODEL_ID = 'minimax-voice-design-fal';

export const MINIMAX_SPEECH_02_HD_FAL_API_PATH = 'fal-ai/minimax/speech-02-hd';
export const MINIMAX_SPEECH_02_TURBO_FAL_API_PATH = 'fal-ai/minimax/speech-02-turbo';
export const MINIMAX_SPEECH_26_HD_FAL_API_PATH = 'fal-ai/minimax/speech-2.6-hd';
export const MINIMAX_SPEECH_26_TURBO_FAL_API_PATH = 'fal-ai/minimax/speech-2.6-turbo';
export const MINIMAX_SPEECH_28_HD_FAL_API_PATH = 'fal-ai/minimax/speech-2.8-hd';
export const MINIMAX_SPEECH_28_TURBO_FAL_API_PATH = 'fal-ai/minimax/speech-2.8-turbo';
export const MINIMAX_VOICE_CLONE_FAL_API_PATH = 'fal-ai/minimax/voice-clone';
export const MINIMAX_VOICE_DESIGN_FAL_API_PATH = 'fal-ai/minimax/voice-design';

export const MINIMAX_SPEECH_FAL_DEFAULT_VOICE = 'Wise_Woman';
export const MINIMAX_SPEECH_FAL_DEFAULT_SPEED = 1;
export const MINIMAX_SPEECH_FAL_DEFAULT_VOL = 1;
export const MINIMAX_SPEECH_FAL_DEFAULT_PITCH = 0;
export const MINIMAX_VOICE_DESIGN_FAL_DEFAULT_PREVIEW = MINIMAX_VOICE_PREVIEW_TEXT;
export const MINIMAX_SPEECH_02_FAL_MAX_CHARS = 5000;
export const MINIMAX_SPEECH_26_FAL_MAX_CHARS = 10000;
export const MINIMAX_VOICE_DESIGN_FAL_PREVIEW_MAX_CHARS = 500;
export const MINIMAX_VOICE_CLONE_FAL_PREVIEW_MAX_CHARS = 1000;

export const MINIMAX_SPEECH_FAL_LANGUAGE_BOOSTS = [
    'auto',
    'Chinese',
    'Chinese,Yue',
    'English',
    'Arabic',
    'Russian',
    'Spanish',
    'French',
    'Portuguese',
    'German',
    'Turkish',
    'Dutch',
    'Ukrainian',
    'Vietnamese',
    'Indonesian',
    'Japanese',
    'Italian',
    'Korean',
    'Thai',
    'Polish',
    'Romanian',
    'Greek',
    'Czech',
    'Finnish',
    'Hindi',
    'Bulgarian',
    'Danish',
    'Hebrew',
    'Malay',
    'Slovak',
    'Swedish',
    'Croatian',
    'Hungarian',
    'Norwegian',
    'Slovenian',
    'Catalan',
    'Nynorsk',
    'Afrikaans',
] as const;

export type MinimaxSpeechFalLanguageBoost = (typeof MINIMAX_SPEECH_FAL_LANGUAGE_BOOSTS)[number];

export const MINIMAX_SPEECH_FAL_SYSTEM_VOICES = [
    { id: 'Wise_Woman', name: '智慧女声', gradient: 'from-violet-400 to-purple-700' },
    { id: 'Friendly_Person', name: '友善', gradient: 'from-sky-500 to-blue-700' },
    { id: 'Inspirational_girl', name: '励志少女', gradient: 'from-pink-400 to-rose-600' },
    { id: 'Deep_Voice_Man', name: '低沉男声', gradient: 'from-slate-600 to-zinc-800' },
    { id: 'Calm_Woman', name: '沉稳女声', gradient: 'from-cyan-500 to-blue-700' },
    { id: 'Casual_Guy', name: '随性男声', gradient: 'from-amber-600 to-orange-800' },
    { id: 'Lively_Girl', name: '活泼女孩', gradient: 'from-rose-400 to-pink-600' },
    { id: 'Patient_Man', name: '耐心男声', gradient: 'from-emerald-600 to-teal-800' },
    { id: 'Young_Knight', name: '青年骑士', gradient: 'from-blue-600 to-slate-700' },
    { id: 'Determined_Man', name: '坚定男声', gradient: 'from-neutral-600 to-neutral-800' },
    { id: 'Lovely_Girl', name: '可爱女孩', gradient: 'from-orange-300 to-amber-500' },
    { id: 'Decent_Boy', name: '得体男孩', gradient: 'from-indigo-500 to-blue-700' },
    { id: 'Imposing_Manner', name: '气势男声', gradient: 'from-stone-600 to-amber-900' },
    { id: 'Elegant_Man', name: '优雅男声', gradient: 'from-teal-400 to-cyan-700' },
    { id: 'Abbess', name: '修女', gradient: 'from-purple-500 to-fuchsia-700' },
    { id: 'Sweet_Girl_2', name: '甜美女孩', gradient: 'from-pink-300 to-red-400' },
    { id: 'Exuberant_Girl', name: '热情女孩', gradient: 'from-fuchsia-400 to-pink-600' },
] as const;

export const MINIMAX_SPEECH_FAL_VOICE_OPTIONS = [
    ...MINIMAX_VOICE_PRESETS,
    ...MINIMAX_SPEECH_FAL_SYSTEM_VOICES.filter(
        (voice) => !MINIMAX_VOICE_PRESETS.some((preset) => String(preset.id) === voice.id),
    ),
];

const MINIMAX_SPEECH_FAL_EMOTIONS = new Set([
    'happy',
    'sad',
    'angry',
    'fearful',
    'disgusted',
    'surprised',
    'neutral',
]);

type MinimaxSpeechFalKind = 'tts-text' | 'tts-prompt' | 'voice-clone' | 'voice-design';

const MINIMAX_SPEECH_FAL_VARIANTS: Record<string, {
    apiPath: string;
    apiModel: string;
    label: string;
    shortLabel: string;
    kind: MinimaxSpeechFalKind;
    maxChars: number;
    cloneSupported: boolean;
    designSupported: boolean;
}> = {
    [MINIMAX_SPEECH_02_HD_FAL_MODEL_ID]: {
        apiPath: MINIMAX_SPEECH_02_HD_FAL_API_PATH,
        apiModel: MINIMAX_SPEECH_02_HD_FAL_API_PATH,
        label: 'MiniMax Speech 02 HD - Fal',
        shortLabel: '02 HD',
        kind: 'tts-text',
        maxChars: MINIMAX_SPEECH_02_FAL_MAX_CHARS,
        cloneSupported: true,
        designSupported: true,
    },
    [MINIMAX_SPEECH_02_TURBO_FAL_MODEL_ID]: {
        apiPath: MINIMAX_SPEECH_02_TURBO_FAL_API_PATH,
        apiModel: MINIMAX_SPEECH_02_TURBO_FAL_API_PATH,
        label: 'MiniMax Speech 02 Turbo - Fal',
        shortLabel: '02 Turbo',
        kind: 'tts-text',
        maxChars: MINIMAX_SPEECH_02_FAL_MAX_CHARS,
        cloneSupported: true,
        designSupported: true,
    },
    [MINIMAX_SPEECH_26_HD_FAL_MODEL_ID]: {
        apiPath: MINIMAX_SPEECH_26_HD_FAL_API_PATH,
        apiModel: MINIMAX_SPEECH_26_HD_FAL_API_PATH,
        label: 'MiniMax Speech 2.6 HD - Fal',
        shortLabel: '2.6 HD',
        kind: 'tts-prompt',
        maxChars: MINIMAX_SPEECH_26_FAL_MAX_CHARS,
        cloneSupported: true,
        designSupported: true,
    },
    [MINIMAX_SPEECH_26_TURBO_FAL_MODEL_ID]: {
        apiPath: MINIMAX_SPEECH_26_TURBO_FAL_API_PATH,
        apiModel: MINIMAX_SPEECH_26_TURBO_FAL_API_PATH,
        label: 'MiniMax Speech 2.6 Turbo - Fal',
        shortLabel: '2.6 Turbo',
        kind: 'tts-prompt',
        maxChars: MINIMAX_SPEECH_26_FAL_MAX_CHARS,
        cloneSupported: true,
        designSupported: true,
    },
    [MINIMAX_SPEECH_28_HD_FAL_MODEL_ID]: {
        apiPath: MINIMAX_SPEECH_28_HD_FAL_API_PATH,
        apiModel: MINIMAX_SPEECH_28_HD_FAL_API_PATH,
        label: 'MiniMax Speech 2.8 HD - Fal',
        shortLabel: '2.8 HD',
        kind: 'tts-prompt',
        maxChars: MINIMAX_SPEECH_26_FAL_MAX_CHARS,
        cloneSupported: true,
        designSupported: true,
    },
    [MINIMAX_SPEECH_28_TURBO_FAL_MODEL_ID]: {
        apiPath: MINIMAX_SPEECH_28_TURBO_FAL_API_PATH,
        apiModel: MINIMAX_SPEECH_28_TURBO_FAL_API_PATH,
        label: 'MiniMax Speech 2.8 Turbo - Fal',
        shortLabel: '2.8 Turbo',
        kind: 'tts-prompt',
        maxChars: MINIMAX_SPEECH_26_FAL_MAX_CHARS,
        cloneSupported: true,
        designSupported: true,
    },
    [MINIMAX_VOICE_CLONE_FAL_MODEL_ID]: {
        apiPath: MINIMAX_VOICE_CLONE_FAL_API_PATH,
        apiModel: MINIMAX_VOICE_CLONE_FAL_API_PATH,
        label: 'MiniMax Voice Clone - Fal',
        shortLabel: 'Voice Clone',
        kind: 'voice-clone',
        maxChars: MINIMAX_VOICE_CLONE_FAL_PREVIEW_MAX_CHARS,
        cloneSupported: true,
        designSupported: false,
    },
    [MINIMAX_VOICE_DESIGN_FAL_MODEL_ID]: {
        apiPath: MINIMAX_VOICE_DESIGN_FAL_API_PATH,
        apiModel: MINIMAX_VOICE_DESIGN_FAL_API_PATH,
        label: 'MiniMax Voice Design - Fal',
        shortLabel: 'Voice Design',
        kind: 'voice-design',
        maxChars: MINIMAX_VOICE_DESIGN_FAL_PREVIEW_MAX_CHARS,
        cloneSupported: false,
        designSupported: true,
    },
};

const VOICE_BY_LOWER = new Map(
    MINIMAX_SPEECH_FAL_VOICE_OPTIONS.map((voice) => [voice.id.toLowerCase(), voice.id] as const),
);
const LANGUAGE_BY_LOWER = new Map(
    MINIMAX_SPEECH_FAL_LANGUAGE_BOOSTS.map((id) => [id.toLowerCase(), id] as const),
);

function variantOf(modelId: string | undefined | null) {
    return MINIMAX_SPEECH_FAL_VARIANTS[String(modelId || '').trim()] || null;
}

export function isMinimaxSpeechFalModel(modelId: string | undefined | null): boolean {
    return Boolean(variantOf(modelId));
}

export function isMinimaxSpeechFalTtsModel(modelId: string | undefined | null): boolean {
    const kind = variantOf(modelId)?.kind;
    return kind === 'tts-text' || kind === 'tts-prompt';
}

export function isMinimaxSpeechFalCloneModel(modelId: string | undefined | null): boolean {
    return variantOf(modelId)?.kind === 'voice-clone';
}

export function isMinimaxSpeechFalDesignModel(modelId: string | undefined | null): boolean {
    return variantOf(modelId)?.kind === 'voice-design';
}

export function isMinimaxSpeechFalCloneSupported(modelId: string | undefined | null): boolean {
    return Boolean(variantOf(modelId)?.cloneSupported);
}

export function isMinimaxSpeechFalDesignSupported(modelId: string | undefined | null): boolean {
    return Boolean(variantOf(modelId)?.designSupported);
}

export function resolveMinimaxSpeechFalApiPath(modelId: string | undefined | null): string {
    return variantOf(modelId)?.apiPath || MINIMAX_SPEECH_26_HD_FAL_API_PATH;
}

export function resolveMinimaxSpeechFalTtsApiPath(modelId: string | undefined | null): string {
    const variant = variantOf(modelId);
    if (variant && (variant.kind === 'tts-text' || variant.kind === 'tts-prompt')) {
        return variant.apiPath;
    }
    return MINIMAX_SPEECH_02_HD_FAL_API_PATH;
}

export function formatMinimaxSpeechFalDisplayName(modelId?: string): string {
    return variantOf(modelId)?.label || 'MiniMax Speech - Fal';
}

export function formatMinimaxSpeechFalDisplayNameShort(modelId?: string): string {
    return variantOf(modelId)?.shortLabel || 'Speech';
}

export function minimaxSpeechFalMaxChars(modelId: string | undefined | null): number {
    return variantOf(modelId)?.maxChars || MINIMAX_SPEECH_26_FAL_MAX_CHARS;
}

export function minimaxSpeechFalUsesPromptField(modelId: string | undefined | null): boolean {
    return variantOf(modelId)?.kind === 'tts-prompt';
}

export function resolveMinimaxSpeechFalVoice(voice: unknown): string {
    const id = String(voice || '').trim();
    if (!id) return MINIMAX_SPEECH_FAL_DEFAULT_VOICE;
    if (VOICE_BY_LOWER.has(id.toLowerCase())) return VOICE_BY_LOWER.get(id.toLowerCase()) || MINIMAX_SPEECH_FAL_DEFAULT_VOICE;
    if (/^[A-Za-z][\w-]{7,255}$/.test(id)) return id;
    return MINIMAX_SPEECH_FAL_DEFAULT_VOICE;
}

export function resolveMinimaxSpeechFalSpeed(value: unknown): number {
    const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
    if (!Number.isFinite(n)) return MINIMAX_SPEECH_FAL_DEFAULT_SPEED;
    return Math.min(2, Math.max(0.5, Math.round(n * 10) / 10));
}

export function resolveMinimaxSpeechFalVol(value: unknown): number {
    const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
    if (!Number.isFinite(n)) return MINIMAX_SPEECH_FAL_DEFAULT_VOL;
    return Math.min(10, Math.max(0.01, Math.round(n * 10) / 10));
}

export function resolveMinimaxSpeechFalPitch(value: unknown): number {
    const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(n)) return MINIMAX_SPEECH_FAL_DEFAULT_PITCH;
    return Math.min(12, Math.max(-12, Math.round(n)));
}

export function resolveMinimaxSpeechFalEmotion(emotion: unknown): string | undefined {
    const id = String(emotion || '').trim();
    if (!id) return undefined;
    if (id === 'calm') return 'neutral';
    if (MINIMAX_SPEECH_FAL_EMOTIONS.has(id)) return id;
    return undefined;
}

export function resolveMinimaxSpeechFalLanguageBoost(value: unknown): MinimaxSpeechFalLanguageBoost | undefined {
    const id = String(value || '').trim();
    if (!id) return undefined;
    return LANGUAGE_BY_LOWER.get(id.toLowerCase());
}

export function resolveMinimaxSpeechFalClonePreviewModel(modelId: string | undefined | null): 'speech-02-hd' | 'speech-02-turbo' {
    return String(modelId || '').includes('turbo') ? 'speech-02-turbo' : 'speech-02-hd';
}

export function resolveMinimaxSpeechFalTaskMode(
    modelId: string | undefined | null,
    mode: unknown,
): MinimaxSpeechTaskMode {
    if (isMinimaxSpeechFalCloneModel(modelId)) return 'voice-clone';
    if (isMinimaxSpeechFalDesignModel(modelId)) return 'voice-design';
    if (mode === 'voice-clone' && isMinimaxSpeechFalCloneSupported(modelId)) return 'voice-clone';
    if (mode === 'voice-design' && isMinimaxSpeechFalDesignSupported(modelId)) return 'voice-design';
    return 'tts';
}

export function resolveMinimaxSpeechFalDesignPreviewText(value: unknown): string {
    const text = String(value || '').trim();
    return (text || MINIMAX_VOICE_DESIGN_FAL_DEFAULT_PREVIEW).slice(0, MINIMAX_VOICE_DESIGN_FAL_PREVIEW_MAX_CHARS);
}

export function normalizeMinimaxSpeechFalNodeSettings(settings: Record<string, unknown>): void {
    const modelId = String(settings.model || '').trim();
    settings.speechTaskMode = resolveMinimaxSpeechFalTaskMode(modelId, settings.speechTaskMode);
    settings.voiceId = resolveMinimaxSpeechFalVoice(settings.voiceId);
    settings.speechSpeed = resolveMinimaxSpeechFalSpeed(settings.speechSpeed);
    settings.speechVol = resolveMinimaxSpeechFalVol(settings.speechVol);
    settings.speechPitch = resolveMinimaxSpeechFalPitch(settings.speechPitch);
    const emotion = String(settings.emotion || '').trim();
    if (emotion && !MINIMAX_EMOTIONS.some((item) => item.value === emotion) && emotion !== 'neutral') {
        settings.emotion = '';
    }
    settings.speechDesignPreviewText = resolveMinimaxSpeechFalDesignPreviewText(settings.speechDesignPreviewText);
}

export function buildMinimaxSpeechFalTtsPayload(params: {
    modelId: string;
    text?: string;
    voice?: string;
    speed?: number;
    vol?: number;
    pitch?: number;
    emotion?: string;
    languageBoost?: string | null;
}): Record<string, unknown> {
    const text = String(params.text || '').trim() || MINIMAX_VOICE_PREVIEW_TEXT;
    const voiceSetting: Record<string, unknown> = {
        voice_id: resolveMinimaxSpeechFalVoice(params.voice),
        speed: resolveMinimaxSpeechFalSpeed(params.speed),
        vol: resolveMinimaxSpeechFalVol(params.vol),
        pitch: resolveMinimaxSpeechFalPitch(params.pitch),
    };
    const emotion = resolveMinimaxSpeechFalEmotion(params.emotion);
    if (emotion) voiceSetting.emotion = emotion;
    const payload: Record<string, unknown> = {
        voice_setting: voiceSetting,
        audio_setting: {
            sample_rate: 32000,
            bitrate: 128000,
            format: 'mp3',
            channel: 1,
        },
        output_format: 'url',
    };
    if (minimaxSpeechFalUsesPromptField(params.modelId)) {
        payload.prompt = text.slice(0, minimaxSpeechFalMaxChars(params.modelId));
    } else {
        payload.text = text.slice(0, minimaxSpeechFalMaxChars(params.modelId));
    }
    const languageBoost = resolveMinimaxSpeechFalLanguageBoost(params.languageBoost);
    if (languageBoost) payload.language_boost = languageBoost;
    return payload;
}

export function buildMinimaxSpeechFalClonePayload(params: {
    modelId: string;
    audioUrl: string;
    text?: string;
    noiseReduction?: boolean;
    volumeNormalization?: boolean;
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        audio_url: String(params.audioUrl || '').trim(),
        noise_reduction: Boolean(params.noiseReduction),
        need_volume_normalization: Boolean(params.volumeNormalization),
        model: resolveMinimaxSpeechFalClonePreviewModel(params.modelId),
    };
    const text = String(params.text || '').trim();
    if (text) payload.text = text.slice(0, MINIMAX_VOICE_CLONE_FAL_PREVIEW_MAX_CHARS);
    return payload;
}

export function buildMinimaxSpeechFalDesignPayload(params: {
    prompt?: string;
    previewText?: string;
}): Record<string, unknown> {
    return {
        prompt: String(params.prompt || '').trim(),
        preview_text: resolveMinimaxSpeechFalDesignPreviewText(params.previewText),
    };
}

async function submitMinimaxSpeechFal(params: {
    baseUrl: string;
    apiKey: string;
    modelPath: string;
    payload: Record<string, unknown>;
    errorLabel: string;
}): Promise<Record<string, unknown>> {
    const falPrefix = getFalPrefix(params.baseUrl);
    const submitResp = await fetchWithTauriProxy(`${falPrefix}/${params.modelPath}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify(params.payload),
    });
    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await submitResp.json()) as Record<string, unknown>;
    } catch {
        throw new Error(`${params.errorLabel}返回无效 JSON`);
    }
    if (!submitResp.ok) {
        throw new Error(
            parseFalErrorMessage(submitData) ||
                String(submitData.error || submitData.message || `${params.errorLabel}失败（HTTP ${submitResp.status}）`),
        );
    }
    throwIfFalTaskFailed(submitData);
    return submitData;
}

/** 短句试听：Comfly /fal → fal-ai/minimax/speech-* */
export async function previewMinimaxSpeechFal(params: {
    baseUrl: string;
    apiKey: string;
    modelId: string;
    voice?: string;
}): Promise<string> {
    const modelId = isMinimaxSpeechFalTtsModel(params.modelId)
        ? params.modelId
        : MINIMAX_SPEECH_02_HD_FAL_MODEL_ID;
    const modelPath = resolveMinimaxSpeechFalTtsApiPath(modelId);
    const payload = buildMinimaxSpeechFalTtsPayload({
        modelId,
        text: voicePreviewTextForId(String(params.voice || '')),
        voice: params.voice,
    });
    const submitData = await submitMinimaxSpeechFal({
        baseUrl: params.baseUrl,
        apiKey: params.apiKey,
        modelPath,
        payload,
        errorLabel: 'MiniMax TTS 音色试听',
    });
    const result = await pollFalUntilAudio({
        falPrefix: getFalPrefix(params.baseUrl),
        apiKey: params.apiKey,
        modelPath,
        submitData,
    });
    return result.audioUrl;
}
