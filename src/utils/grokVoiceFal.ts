/** Grok Voice - Fal（xai/grok-voice，对应画布 grok-voice-fal） */

import {
    getFalPrefix,
    parseFalErrorMessage,
    pollFalUntilAudio,
    throwIfFalTaskFailed,
} from './falComflyApi';
import { fetchWithTauriProxy } from './tauriProxy';

export const GROK_VOICE_FAL_MODEL_ID = 'grok-voice-fal';
export const GROK_VOICE_FAL_API_PATH = 'xai/grok-voice';
export const GROK_VOICE_FAL_TTS_PATH = 'xai/tts/v1';
export const GROK_VOICE_FAL_API_MODEL = 'xai/grok-voice';
export const GROK_VOICE_FAL_PREVIEW_TEXT = '你好，这是音色试听。';

/** Fal xai/grok-voice 内置回复音色；空字符串表示走 Grok 默认音色 */
export const GROK_VOICE_FAL_VOICES = [
    'carina',
    'zagan',
    'helix',
    'orion',
    'luna',
    'iris',
    'altair',
    'zenith',
    'perseus',
    'helios',
    'lux',
    'kepler',
    'rigel',
    'cosmo',
    'celeste',
    'ursa',
    'sirius',
    'lumen',
    'castor',
    'naksh',
    'atlas',
    'aurora',
    'liora',
    'ara',
    'eve',
    'leo',
    'rex',
    'sal',
] as const;

export type GrokVoiceFalVoice = (typeof GROK_VOICE_FAL_VOICES)[number];

export const GROK_VOICE_FAL_VOICE_OPTIONS: Array<{ id: '' | GrokVoiceFalVoice; name: string }> = [
    { id: '', name: '默认' },
    ...GROK_VOICE_FAL_VOICES.map((id) => ({
        id,
        name: id.charAt(0).toUpperCase() + id.slice(1),
    })),
];

export function isGrokVoiceFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GROK_VOICE_FAL_MODEL_ID;
}

export function formatGrokVoiceFalDisplayName(_modelId?: string): string {
    return 'Grok Voice - Fal';
}

export function formatGrokVoiceFalDisplayNameShort(_modelId?: string): string {
    return 'Grok Voice';
}

export function resolveGrokVoiceFalVoice(voice: unknown): GrokVoiceFalVoice | '' {
    const id = String(voice || '').trim().toLowerCase();
    if ((GROK_VOICE_FAL_VOICES as readonly string[]).includes(id)) {
        return id as GrokVoiceFalVoice;
    }
    return '';
}

export function normalizeGrokVoiceFalNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    settings.voiceId = resolveGrokVoiceFalVoice(settings.voiceId);
}

/** 试听空音色时走 TTS 默认 eve */
export function resolveGrokVoiceFalPreviewVoice(voice: unknown): GrokVoiceFalVoice {
    return resolveGrokVoiceFalVoice(voice) || 'eve';
}

export function buildGrokVoiceFalTtsPayload(params: {
    text?: string;
    voice?: string;
}): Record<string, unknown> {
    const text = String(params.text || '').trim() || GROK_VOICE_FAL_PREVIEW_TEXT;
    return {
        text,
        voice: resolveGrokVoiceFalPreviewVoice(params.voice),
        language: 'auto',
    };
}

/** 短句试听：Comfly /fal → xai/tts/v1，28 个内置音色与 grok-voice 一致 */
export async function previewGrokVoiceFal(params: {
    baseUrl: string;
    apiKey: string;
    voice?: string;
}): Promise<string> {
    const falPrefix = getFalPrefix(params.baseUrl);
    const payload = buildGrokVoiceFalTtsPayload({ voice: params.voice });
    const submitResp = await fetchWithTauriProxy(`${falPrefix}/${GROK_VOICE_FAL_TTS_PATH}`, {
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
        throw new Error('Grok 音色试听返回无效 JSON');
    }
    if (!submitResp.ok) {
        throw new Error(
            parseFalErrorMessage(submitData) ||
                String(submitData.error || submitData.message || `Grok 音色试听失败（HTTP ${submitResp.status}）`),
        );
    }
    throwIfFalTaskFailed(submitData);
    const result = await pollFalUntilAudio({
        falPrefix,
        apiKey: params.apiKey,
        modelPath: GROK_VOICE_FAL_TTS_PATH,
        submitData,
    });
    return result.audioUrl;
}
