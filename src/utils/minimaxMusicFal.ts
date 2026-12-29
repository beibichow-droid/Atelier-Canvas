/** MiniMax Music 2.5 / 2.6 - Fal（fal-ai/minimax-music/v2.{5,6}，对应画布 minimax-music-2.{5,6}-fal） */

import { MINIMAX_MUSIC_MAX_LYRICS } from './minimaxSpeech';

export const MINIMAX_MUSIC_25_FAL_MODEL_ID = 'minimax-music-2.5-fal';
export const MINIMAX_MUSIC_26_FAL_MODEL_ID = 'minimax-music-2.6-fal';
export const MINIMAX_MUSIC_FAL_MODEL_ID = MINIMAX_MUSIC_26_FAL_MODEL_ID;
export const MINIMAX_MUSIC_25_FAL_API_PATH = 'fal-ai/minimax-music/v2.5';
export const MINIMAX_MUSIC_26_FAL_API_PATH = 'fal-ai/minimax-music/v2.6';
export const MINIMAX_MUSIC_FAL_API_PATH = MINIMAX_MUSIC_26_FAL_API_PATH;
export const MINIMAX_MUSIC_25_FAL_API_MODEL = 'fal-ai/minimax-music/v2.5';
export const MINIMAX_MUSIC_26_FAL_API_MODEL = 'fal-ai/minimax-music/v2.6';
export const MINIMAX_MUSIC_FAL_API_MODEL = MINIMAX_MUSIC_26_FAL_API_MODEL;
export const MINIMAX_MUSIC_FAL_MIN_PROMPT = 10;
export const MINIMAX_MUSIC_FAL_MAX_PROMPT = 2000;
export { MINIMAX_MUSIC_MAX_LYRICS as MINIMAX_MUSIC_FAL_MAX_LYRICS };

const MINIMAX_MUSIC_FAL_VARIANTS: Record<string, {
    apiPath: string;
    apiModel: string;
    label: string;
    shortLabel: string;
}> = {
    [MINIMAX_MUSIC_25_FAL_MODEL_ID]: {
        apiPath: MINIMAX_MUSIC_25_FAL_API_PATH,
        apiModel: MINIMAX_MUSIC_25_FAL_API_MODEL,
        label: 'MiniMax Music 2.5 - Fal',
        shortLabel: 'Music 2.5',
    },
    [MINIMAX_MUSIC_26_FAL_MODEL_ID]: {
        apiPath: MINIMAX_MUSIC_26_FAL_API_PATH,
        apiModel: MINIMAX_MUSIC_26_FAL_API_MODEL,
        label: 'MiniMax Music 2.6 - Fal',
        shortLabel: 'Music 2.6',
    },
};

export function isMinimaxMusicFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() in MINIMAX_MUSIC_FAL_VARIANTS;
}

export function resolveMinimaxMusicFalApiPath(modelId: string | undefined | null): string {
    const id = String(modelId || '').trim();
    return MINIMAX_MUSIC_FAL_VARIANTS[id]?.apiPath || MINIMAX_MUSIC_26_FAL_API_PATH;
}

export function formatMinimaxMusicFalDisplayName(modelId?: string): string {
    const id = String(modelId || '').trim();
    return MINIMAX_MUSIC_FAL_VARIANTS[id]?.label || 'MiniMax Music - Fal';
}

export function formatMinimaxMusicFalDisplayNameShort(modelId?: string): string {
    const id = String(modelId || '').trim();
    return MINIMAX_MUSIC_FAL_VARIANTS[id]?.shortLabel || 'Music';
}

export function clampMinimaxMusicFalPrompt(prompt: string): string {
    return String(prompt || '').trim().slice(0, MINIMAX_MUSIC_FAL_MAX_PROMPT);
}

export function clampMinimaxMusicFalLyrics(lyrics: string): string {
    return String(lyrics || '').trim().slice(0, MINIMAX_MUSIC_MAX_LYRICS);
}

/** 与官方 MiniMax music 同一套字段：prompt / lyrics / lyrics_optimizer / is_instrumental */
export function buildMinimaxMusicFalPayload(params: {
    prompt?: string;
    lyrics?: string;
    isInstrumental?: boolean;
    lyricsOptimizer?: boolean;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: clampMinimaxMusicFalPrompt(params.prompt || ''),
        audio_setting: {
            sample_rate: 44100,
            bitrate: 256000,
            format: 'mp3',
        },
    };
    const isInstrumental = Boolean(params.isInstrumental);
    const lyrics = clampMinimaxMusicFalLyrics(params.lyrics || '');
    if (isInstrumental) {
        falPayload.is_instrumental = true;
        falPayload.lyrics_optimizer = false;
        return falPayload;
    }
    if (lyrics) {
        falPayload.lyrics = lyrics;
        falPayload.lyrics_optimizer = false;
        return falPayload;
    }
    falPayload.lyrics_optimizer = params.lyricsOptimizer !== false;
    return falPayload;
}
