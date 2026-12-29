import type { ApiConfig } from './api.types';

export const GEMINI_WEB_MUSIC_MODEL = 'gemini-web-music';
export const GEMINI_WEB_MUSIC_CONFIG: ApiConfig = { id: GEMINI_WEB_MUSIC_MODEL, type: 'Music', modelName: 'Gemini 音乐', provider: 'Gemini 音乐', key: '', url: '' };

export type GeminiMusicReceipt = { scope: string; tabId: string };
export type GeminiMusicPreferences = { modelId: string } & Partial<Record<(typeof geminiMusicControls)[number]['key'], string>>;

export const geminiMusicControls = [
    { key: 'geminiMusicDuration', label: '时长', english: 'Duration', options: [
        ['短版', 'Short'], ['标准', 'Standard'],
    ] },
    { key: 'geminiMusicVocals', label: '人声', english: 'Vocals', options: [
        ['自定义', 'Custom'], ['开启人声', 'Vocals on'], ['纯音乐', 'Instrumental'],
    ] },
    { key: 'geminiMusicGenre', label: '流派', english: 'Genre', options: [
        ['自定义', 'Custom'], ['流行', 'Pop'], ['嘻哈与说唱', 'Hip-hop & rap'],
        ['摇滚', 'Rock'], ['韩国流行音乐', 'K-pop'], ['拉丁', 'Latin'], ['电子', 'Electronic'],
        ['R&B', 'R&B'], ['乡村', 'Country'], ['非洲节拍', 'Afrobeats'], ['雷鬼', 'Reggae'],
        ['爵士与布鲁斯', 'Jazz & blues'], ['古典', 'Classical'], ['民谣', 'Folk'],
        ['低保真', 'Lo-fi'], ['原声', 'Acoustic'], ['电影配乐', 'Cinematic'], ['氛围音乐', 'Ambient'],
    ] },
] as const;
