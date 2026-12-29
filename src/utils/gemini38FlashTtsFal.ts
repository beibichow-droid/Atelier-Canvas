/** Gemini 3.8 Flash / Flash Lite TTS - Fal（google/gemini-3.8-flash-tts） */

import {
    getFalPrefix,
    parseFalErrorMessage,
    pollFalUntilAudio,
    throwIfFalTaskFailed,
} from './falComflyApi';
import {
    GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE,
    GEMINI_31_FLASH_TTS_FAL_PREVIEW_TEXT,
    resolveGemini31FlashTtsFalSpeakers,
    resolveGemini31FlashTtsFalStyleInstructions,
    resolveGemini31FlashTtsFalVoice,
    type Gemini31FlashTtsFalSpeaker,
    type Gemini31FlashTtsFalVoice,
} from './gemini31FlashTtsFal';
import { fetchWithTauriProxy } from './tauriProxy';

export const GEMINI_38_FLASH_TTS_FAL_MODEL_ID = 'gemini-3.8-flash-tts-fal';
export const GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID = 'gemini-3.8-flash-lite-tts-fal';
export const GEMINI_38_FLASH_TTS_FAL_API_PATH = 'google/gemini-3.8-flash-tts';
export const GEMINI_38_FLASH_LITE_TTS_FAL_API_PATH = 'google/gemini-3.8-flash-lite-tts';
export const GEMINI_38_FLASH_TTS_FAL_API_MODEL = GEMINI_38_FLASH_TTS_FAL_API_PATH;
export const GEMINI_38_FLASH_LITE_TTS_FAL_API_MODEL = GEMINI_38_FLASH_LITE_TTS_FAL_API_PATH;
export const GEMINI_38_FLASH_TTS_FAL_DEFAULT_VOICE = GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE;
export const GEMINI_38_FLASH_TTS_FAL_PREVIEW_TEXT = GEMINI_31_FLASH_TTS_FAL_PREVIEW_TEXT;

const MODEL_META: Record<string, { path: string; label: string; shortLabel: string }> = {
    [GEMINI_38_FLASH_TTS_FAL_MODEL_ID]: {
        path: GEMINI_38_FLASH_TTS_FAL_API_PATH,
        label: 'Gemini 3.8 Flash TTS - Fal',
        shortLabel: 'Gemini 3.8 TTS',
    },
    [GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID]: {
        path: GEMINI_38_FLASH_LITE_TTS_FAL_API_PATH,
        label: 'Gemini 3.8 Flash Lite TTS - Fal',
        shortLabel: 'Gemini 3.8 Lite',
    },
};

export type Gemini38FlashTtsFalVoice = Gemini31FlashTtsFalVoice;
export type Gemini38FlashTtsFalSpeaker = Gemini31FlashTtsFalSpeaker;
export type Gemini38FlashTtsFalTurn = {
    speaker_id: string;
    text: string;
    style_instructions?: string;
};

export function isGemini38FlashTtsFalModel(modelId: string | undefined | null): boolean {
    return Object.prototype.hasOwnProperty.call(MODEL_META, String(modelId || '').trim());
}

export function gemini38FlashTtsFalApiPath(modelId: string | undefined | null): string {
    return MODEL_META[String(modelId || '').trim()]?.path || GEMINI_38_FLASH_TTS_FAL_API_PATH;
}

export function formatGemini38FlashTtsFalDisplayName(modelId?: string): string {
    return MODEL_META[String(modelId || '').trim()]?.label || MODEL_META[GEMINI_38_FLASH_TTS_FAL_MODEL_ID].label;
}

export function formatGemini38FlashTtsFalDisplayNameShort(modelId?: string): string {
    return MODEL_META[String(modelId || '').trim()]?.shortLabel || MODEL_META[GEMINI_38_FLASH_TTS_FAL_MODEL_ID].shortLabel;
}

export function resolveGemini38FlashTtsFalVoice(voice: unknown): Gemini38FlashTtsFalVoice {
    return resolveGemini31FlashTtsFalVoice(voice);
}

export function resolveGemini38FlashTtsFalStyleInstructions(value: unknown): string {
    return resolveGemini31FlashTtsFalStyleInstructions(value);
}

/** 对话必须恰好两个不同说话人。多出来的会被丢掉。 */
export function resolveGemini38FlashTtsFalSpeakers(raw: unknown): Gemini38FlashTtsFalSpeaker[] {
    const speakers: Gemini38FlashTtsFalSpeaker[] = [];
    const seen = new Set<string>();
    for (const speaker of resolveGemini31FlashTtsFalSpeakers(raw)) {
        const key = speaker.speaker_id.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        speakers.push(speaker);
        if (speakers.length >= 2) break;
    }
    return speakers;
}

export function parseGemini38FlashTtsFalDialogueTurns(
    text: unknown,
    speakers: readonly Gemini38FlashTtsFalSpeaker[],
): Gemini38FlashTtsFalTurn[] {
    if (speakers.length !== 2) return [];
    const byAlias = new Map(speakers.map((speaker) => [speaker.speaker_id.toLowerCase(), speaker.speaker_id]));
    const lines = String(text || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return [];
    const turns: Gemini38FlashTtsFalTurn[] = [];
    for (const line of lines) {
        const match = line.match(/^([^:：]{1,40})[:：]\s*(.+)$/);
        const alias = match?.[1]?.trim().toLowerCase() || '';
        const spoken = match?.[2]?.trim() || '';
        const speakerId = byAlias.get(alias);
        if (!speakerId || !spoken) return [];
        turns.push({ speaker_id: speakerId, text: spoken });
    }
    return turns;
}

export function normalizeGemini38FlashTtsFalNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    settings.voiceId = resolveGemini38FlashTtsFalVoice(settings.voiceId);
    settings.geminiTtsStyleInstructions = resolveGemini38FlashTtsFalStyleInstructions(
        settings.geminiTtsStyleInstructions,
    );
    settings.geminiTtsSpeakers = resolveGemini38FlashTtsFalSpeakers(settings.geminiTtsSpeakers);
}

export function buildGemini38FlashTtsFalPayload(params: {
    text?: string;
    voice?: string;
    styleInstructions?: string;
    speakers?: unknown;
}): Record<string, unknown> {
    const style = resolveGemini38FlashTtsFalStyleInstructions(params.styleInstructions);
    const speakers = resolveGemini38FlashTtsFalSpeakers(params.speakers);
    const turns = parseGemini38FlashTtsFalDialogueTurns(params.text, speakers);
    if (speakers.length === 2 && turns.length > 0) {
        const payload: Record<string, unknown> = { speakers, turns };
        if (style) payload.style_instructions = style;
        return payload;
    }
    const payload: Record<string, unknown> = {
        prompt: String(params.text || '').trim() || GEMINI_38_FLASH_TTS_FAL_PREVIEW_TEXT,
        voice: resolveGemini38FlashTtsFalVoice(params.voice),
    };
    if (style) payload.style_instructions = style;
    return payload;
}

/** 短句试听：Comfly /fal → google/gemini-3.8-flash-tts */
export async function previewGemini38FlashTtsFal(params: {
    baseUrl: string;
    apiKey: string;
    modelId?: string;
    voice?: string;
    styleInstructions?: string;
}): Promise<string> {
    const falPrefix = getFalPrefix(params.baseUrl);
    const modelPath = gemini38FlashTtsFalApiPath(params.modelId);
    const payload = buildGemini38FlashTtsFalPayload({
        voice: params.voice,
        styleInstructions: params.styleInstructions,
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
        throw new Error('Gemini TTS 音色试听返回无效 JSON');
    }
    if (!submitResp.ok) {
        throw new Error(
            parseFalErrorMessage(submitData) ||
                String(submitData.error || submitData.message || `Gemini TTS 音色试听失败（HTTP ${submitResp.status}）`),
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
