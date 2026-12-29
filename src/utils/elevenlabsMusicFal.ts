/** Elevenlabs Music v2 / v2.5 - Fal（elevenlabs/music/v2{,.5}，对应画布 elevenlabs-music-v2{,.5}-fal） */

export const ELEVENLABS_MUSIC_V2_FAL_MODEL_ID = 'elevenlabs-music-v2-fal';
export const ELEVENLABS_MUSIC_V25_FAL_MODEL_ID = 'elevenlabs-music-v2.5-fal';
export const ELEVENLABS_MUSIC_FAL_MODEL_ID = ELEVENLABS_MUSIC_V25_FAL_MODEL_ID;
export const ELEVENLABS_MUSIC_V2_FAL_API_PATH = 'elevenlabs/music/v2';
export const ELEVENLABS_MUSIC_V25_FAL_API_PATH = 'elevenlabs/music/v2.5';
export const ELEVENLABS_MUSIC_FAL_API_PATH = ELEVENLABS_MUSIC_V25_FAL_API_PATH;
export const ELEVENLABS_MUSIC_V2_FAL_API_MODEL = 'elevenlabs/music/v2';
export const ELEVENLABS_MUSIC_V25_FAL_API_MODEL = 'elevenlabs/music/v2.5';
export const ELEVENLABS_MUSIC_FAL_API_MODEL = ELEVENLABS_MUSIC_V25_FAL_API_MODEL;
export const ELEVENLABS_MUSIC_FAL_OUTPUT_FORMAT = 'mp3_48000_192';

export const ELEVENLABS_MUSIC_FAL_LENGTH_MIN_MS = 3000;
export const ELEVENLABS_MUSIC_FAL_LENGTH_MAX_MS = 600000;
export const ELEVENLABS_MUSIC_FAL_LENGTH_MIN_SEC = 3;
export const ELEVENLABS_MUSIC_FAL_LENGTH_MAX_SEC = 600;

const ELEVENLABS_MUSIC_FAL_VARIANTS: Record<string, {
    apiPath: string;
    apiModel: string;
    label: string;
    shortLabel: string;
}> = {
    [ELEVENLABS_MUSIC_V2_FAL_MODEL_ID]: {
        apiPath: ELEVENLABS_MUSIC_V2_FAL_API_PATH,
        apiModel: ELEVENLABS_MUSIC_V2_FAL_API_MODEL,
        label: 'Elevenlabs Music v2 - Fal',
        shortLabel: 'Music v2',
    },
    [ELEVENLABS_MUSIC_V25_FAL_MODEL_ID]: {
        apiPath: ELEVENLABS_MUSIC_V25_FAL_API_PATH,
        apiModel: ELEVENLABS_MUSIC_V25_FAL_API_MODEL,
        label: 'Elevenlabs Music v2.5 - Fal',
        shortLabel: 'Music v2.5',
    },
};

export function isElevenlabsMusicFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() in ELEVENLABS_MUSIC_FAL_VARIANTS;
}

export function resolveElevenlabsMusicFalApiPath(modelId: string | undefined | null): string {
    const id = String(modelId || '').trim();
    return ELEVENLABS_MUSIC_FAL_VARIANTS[id]?.apiPath || ELEVENLABS_MUSIC_V25_FAL_API_PATH;
}

export function formatElevenlabsMusicFalDisplayName(modelId?: string): string {
    const id = String(modelId || '').trim();
    return ELEVENLABS_MUSIC_FAL_VARIANTS[id]?.label || 'Elevenlabs Music - Fal';
}

export function formatElevenlabsMusicFalDisplayNameShort(modelId?: string): string {
    const id = String(modelId || '').trim();
    return ELEVENLABS_MUSIC_FAL_VARIANTS[id]?.shortLabel || 'Music';
}

export function clampElevenlabsMusicFalLengthMs(ms: number): number {
    return Math.min(
        ELEVENLABS_MUSIC_FAL_LENGTH_MAX_MS,
        Math.max(ELEVENLABS_MUSIC_FAL_LENGTH_MIN_MS, Math.round(ms)),
    );
}

export function resolveElevenlabsMusicFalLengthMs(sec: number | undefined): number | undefined {
    if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return undefined;
    return clampElevenlabsMusicFalLengthMs(sec * 1000);
}

export function buildElevenlabsMusicFalPayload(params: {
    prompt?: string;
    musicLengthSec?: number;
    forceInstrumental?: boolean;
    outputFormat?: string;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {};
    const prompt = String(params.prompt || '').trim();
    if (prompt) falPayload.prompt = prompt;
    const musicLengthMs = resolveElevenlabsMusicFalLengthMs(params.musicLengthSec);
    if (musicLengthMs != null) falPayload.music_length_ms = musicLengthMs;
    if (params.forceInstrumental) falPayload.force_instrumental = true;
    const outputFormat = String(params.outputFormat || '').trim();
    falPayload.output_format = outputFormat || ELEVENLABS_MUSIC_FAL_OUTPUT_FORMAT;
    return falPayload;
}
