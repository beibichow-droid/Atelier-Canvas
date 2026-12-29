/** Gemini 3.1 Flash TTS - Fal（fal-ai/gemini-3.1-flash-tts，对应画布 gemini-3.1-flash-tts-fal） */

import {
    getFalPrefix,
    parseFalErrorMessage,
    pollFalUntilAudio,
    throwIfFalTaskFailed,
} from './falComflyApi';
import { fetchWithTauriProxy } from './tauriProxy';

export const GEMINI_31_FLASH_TTS_FAL_MODEL_ID = 'gemini-3.1-flash-tts-fal';
export const GEMINI_31_FLASH_TTS_FAL_API_PATH = 'fal-ai/gemini-3.1-flash-tts';
export const GEMINI_31_FLASH_TTS_FAL_API_MODEL = 'fal-ai/gemini-3.1-flash-tts';
export const GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE = 'Kore';
export const GEMINI_31_FLASH_TTS_FAL_DEFAULT_LANGUAGE = 'Auto';
export const GEMINI_31_FLASH_TTS_FAL_DEFAULT_TEMPERATURE = 1;
export const GEMINI_31_FLASH_TTS_FAL_DEFAULT_FORMAT = 'mp3';
export const GEMINI_31_FLASH_TTS_FAL_PREVIEW_TEXT = '你好，这是音色试听。';

export const GEMINI_31_FLASH_TTS_FAL_VOICES = [
    'Achernar',
    'Achird',
    'Algenib',
    'Algieba',
    'Alnilam',
    'Aoede',
    'Autonoe',
    'Callirrhoe',
    'Charon',
    'Despina',
    'Enceladus',
    'Erinome',
    'Fenrir',
    'Gacrux',
    'Iapetus',
    'Kore',
    'Laomedeia',
    'Leda',
    'Orus',
    'Pulcherrima',
    'Puck',
    'Rasalgethi',
    'Sadachbia',
    'Sadaltager',
    'Schedar',
    'Sulafat',
    'Umbriel',
    'Vindemiatrix',
    'Zephyr',
    'Zubenelgenubi',
] as const;

export type Gemini31FlashTtsFalVoice = (typeof GEMINI_31_FLASH_TTS_FAL_VOICES)[number];

const GEMINI_31_FLASH_TTS_FAL_VOICE_LABELS: Record<Gemini31FlashTtsFalVoice, string> = {
    Achernar: 'Achernar',
    Achird: 'Achird',
    Algenib: 'Algenib',
    Algieba: 'Algieba',
    Alnilam: 'Alnilam',
    Aoede: 'Aoede · 温暖女声',
    Autonoe: 'Autonoe',
    Callirrhoe: 'Callirrhoe',
    Charon: 'Charon · 沉稳男声',
    Despina: 'Despina',
    Enceladus: 'Enceladus',
    Erinome: 'Erinome',
    Fenrir: 'Fenrir',
    Gacrux: 'Gacrux',
    Iapetus: 'Iapetus',
    Kore: 'Kore · 坚定女声',
    Laomedeia: 'Laomedeia',
    Leda: 'Leda',
    Orus: 'Orus',
    Pulcherrima: 'Pulcherrima',
    Puck: 'Puck · 活泼男声',
    Rasalgethi: 'Rasalgethi',
    Sadachbia: 'Sadachbia',
    Sadaltager: 'Sadaltager',
    Schedar: 'Schedar',
    Sulafat: 'Sulafat',
    Umbriel: 'Umbriel',
    Vindemiatrix: 'Vindemiatrix',
    Zephyr: 'Zephyr · 清亮女声',
    Zubenelgenubi: 'Zubenelgenubi',
};

export const GEMINI_31_FLASH_TTS_FAL_VOICE_OPTIONS: Array<{ id: Gemini31FlashTtsFalVoice; name: string }> =
    GEMINI_31_FLASH_TTS_FAL_VOICES.map((id) => ({
        id,
        name: GEMINI_31_FLASH_TTS_FAL_VOICE_LABELS[id],
    }));

export const GEMINI_31_FLASH_TTS_FAL_LANGUAGES = [
    'Auto',
    'Chinese Mandarin (China)',
    'Chinese Mandarin (Taiwan)',
    'English (US)',
    'English (UK)',
    'English (India)',
    'English (Australia)',
    'Japanese (Japan)',
    'Korean (South Korea)',
    'French (France)',
    'French (Canada)',
    'German (Germany)',
    'Spanish (Spain)',
    'Spanish (Mexico)',
    'Spanish (Latin America)',
    'Portuguese (Brazil)',
    'Portuguese (Portugal)',
    'Italian (Italy)',
    'Russian (Russia)',
    'Arabic (Egypt)',
    'Arabic (World)',
    'Hindi (India)',
    'Indonesian (Indonesia)',
    'Thai (Thailand)',
    'Vietnamese (Vietnam)',
    'Turkish (Turkey)',
    'Dutch (Netherlands)',
    'Polish (Poland)',
    'Ukrainian (Ukraine)',
    'Romanian (Romania)',
    'Bangla (Bangladesh)',
    'Marathi (India)',
    'Tamil (India)',
    'Telugu (India)',
    'Afrikaans (South Africa)',
    'Albanian (Albania)',
    'Amharic (Ethiopia)',
    'Armenian (Armenia)',
    'Azerbaijani (Azerbaijan)',
    'Basque (Spain)',
    'Belarusian (Belarus)',
    'Bulgarian (Bulgaria)',
    'Burmese (Myanmar)',
    'Catalan (Spain)',
    'Cebuano (Philippines)',
    'Croatian (Croatia)',
    'Czech (Czech Republic)',
    'Danish (Denmark)',
    'Estonian (Estonia)',
    'Filipino (Philippines)',
    'Finnish (Finland)',
    'Galician (Spain)',
    'Georgian (Georgia)',
    'Greek (Greece)',
    'Gujarati (India)',
    'Haitian Creole (Haiti)',
    'Hebrew (Israel)',
    'Hungarian (Hungary)',
    'Icelandic (Iceland)',
    'Javanese (Java)',
    'Kannada (India)',
    'Konkani (India)',
    'Lao (Laos)',
    'Latin (Vatican City)',
    'Latvian (Latvia)',
    'Lithuanian (Lithuania)',
    'Luxembourgish (Luxembourg)',
    'Macedonian (North Macedonia)',
    'Maithili (India)',
    'Malagasy (Madagascar)',
    'Malay (Malaysia)',
    'Malayalam (India)',
    'Mongolian (Mongolia)',
    'Nepali (Nepal)',
    'Norwegian Bokmal (Norway)',
    'Norwegian Nynorsk (Norway)',
    'Odia (India)',
    'Pashto (Afghanistan)',
    'Persian (Iran)',
    'Punjabi (India)',
    'Serbian (Serbia)',
    'Sindhi (India)',
    'Sinhala (Sri Lanka)',
    'Slovak (Slovakia)',
    'Slovenian (Slovenia)',
    'Swahili (Kenya)',
    'Swedish (Sweden)',
    'Urdu (Pakistan)',
] as const;

export type Gemini31FlashTtsFalLanguage = (typeof GEMINI_31_FLASH_TTS_FAL_LANGUAGES)[number];

const GEMINI_31_FLASH_TTS_FAL_LANGUAGE_LABELS: Record<Gemini31FlashTtsFalLanguage, string> = {
    Auto: '自动',
    'Chinese Mandarin (China)': '中文（普通话）',
    'Chinese Mandarin (Taiwan)': '中文（台湾）',
    'English (US)': '英语（美国）',
    'English (UK)': '英语（英国）',
    'English (India)': '英语（印度）',
    'English (Australia)': '英语（澳大利亚）',
    'Japanese (Japan)': '日语',
    'Korean (South Korea)': '韩语',
    'French (France)': '法语（法国）',
    'French (Canada)': '法语（加拿大）',
    'German (Germany)': '德语',
    'Spanish (Spain)': '西班牙语（西班牙）',
    'Spanish (Mexico)': '西班牙语（墨西哥）',
    'Spanish (Latin America)': '西班牙语（拉美）',
    'Portuguese (Brazil)': '葡萄牙语（巴西）',
    'Portuguese (Portugal)': '葡萄牙语（葡萄牙）',
    'Italian (Italy)': '意大利语',
    'Russian (Russia)': '俄语',
    'Arabic (Egypt)': '阿拉伯语（埃及）',
    'Arabic (World)': '阿拉伯语',
    'Hindi (India)': '印地语',
    'Indonesian (Indonesia)': '印尼语',
    'Thai (Thailand)': '泰语',
    'Vietnamese (Vietnam)': '越南语',
    'Turkish (Turkey)': '土耳其语',
    'Dutch (Netherlands)': '荷兰语',
    'Polish (Poland)': '波兰语',
    'Ukrainian (Ukraine)': '乌克兰语',
    'Romanian (Romania)': '罗马尼亚语',
    'Bangla (Bangladesh)': '孟加拉语',
    'Marathi (India)': '马拉地语',
    'Tamil (India)': '泰米尔语',
    'Telugu (India)': '泰卢固语',
    'Afrikaans (South Africa)': '南非荷兰语',
    'Albanian (Albania)': '阿尔巴尼亚语',
    'Amharic (Ethiopia)': '阿姆哈拉语',
    'Armenian (Armenia)': '亚美尼亚语',
    'Azerbaijani (Azerbaijan)': '阿塞拜疆语',
    'Basque (Spain)': '巴斯克语',
    'Belarusian (Belarus)': '白俄罗斯语',
    'Bulgarian (Bulgaria)': '保加利亚语',
    'Burmese (Myanmar)': '缅甸语',
    'Catalan (Spain)': '加泰罗尼亚语',
    'Cebuano (Philippines)': '宿务语',
    'Croatian (Croatia)': '克罗地亚语',
    'Czech (Czech Republic)': '捷克语',
    'Danish (Denmark)': '丹麦语',
    'Estonian (Estonia)': '爱沙尼亚语',
    'Filipino (Philippines)': '菲律宾语',
    'Finnish (Finland)': '芬兰语',
    'Galician (Spain)': '加利西亚语',
    'Georgian (Georgia)': '格鲁吉亚语',
    'Greek (Greece)': '希腊语',
    'Gujarati (India)': '古吉拉特语',
    'Haitian Creole (Haiti)': '海地克里奥尔语',
    'Hebrew (Israel)': '希伯来语',
    'Hungarian (Hungary)': '匈牙利语',
    'Icelandic (Iceland)': '冰岛语',
    'Javanese (Java)': '爪哇语',
    'Kannada (India)': '卡纳达语',
    'Konkani (India)': '孔卡尼语',
    'Lao (Laos)': '老挝语',
    'Latin (Vatican City)': '拉丁语',
    'Latvian (Latvia)': '拉脱维亚语',
    'Lithuanian (Lithuania)': '立陶宛语',
    'Luxembourgish (Luxembourg)': '卢森堡语',
    'Macedonian (North Macedonia)': '马其顿语',
    'Maithili (India)': '迈蒂利语',
    'Malagasy (Madagascar)': '马尔加什语',
    'Malay (Malaysia)': '马来语',
    'Malayalam (India)': '马拉雅拉姆语',
    'Mongolian (Mongolia)': '蒙古语',
    'Nepali (Nepal)': '尼泊尔语',
    'Norwegian Bokmal (Norway)': '挪威语（书面）',
    'Norwegian Nynorsk (Norway)': '挪威语（新挪威）',
    'Odia (India)': '奥里亚语',
    'Pashto (Afghanistan)': '普什图语',
    'Persian (Iran)': '波斯语',
    'Punjabi (India)': '旁遮普语',
    'Serbian (Serbia)': '塞尔维亚语',
    'Sindhi (India)': '信德语',
    'Sinhala (Sri Lanka)': '僧伽罗语',
    'Slovak (Slovakia)': '斯洛伐克语',
    'Slovenian (Slovenia)': '斯洛文尼亚语',
    'Swahili (Kenya)': '斯瓦希里语',
    'Swedish (Sweden)': '瑞典语',
    'Urdu (Pakistan)': '乌尔都语',
};

export const GEMINI_31_FLASH_TTS_FAL_LANGUAGE_OPTIONS: Array<{ id: Gemini31FlashTtsFalLanguage; name: string }> =
    GEMINI_31_FLASH_TTS_FAL_LANGUAGES.map((id) => ({
        id,
        name: GEMINI_31_FLASH_TTS_FAL_LANGUAGE_LABELS[id],
    }));

export const GEMINI_31_FLASH_TTS_FAL_FORMATS = ['mp3', 'wav', 'ogg_opus'] as const;
export type Gemini31FlashTtsFalFormat = (typeof GEMINI_31_FLASH_TTS_FAL_FORMATS)[number];

export const GEMINI_31_FLASH_TTS_FAL_FORMAT_OPTIONS: Array<{ id: Gemini31FlashTtsFalFormat; name: string }> = [
    { id: 'mp3', name: 'MP3' },
    { id: 'wav', name: 'WAV' },
    { id: 'ogg_opus', name: 'OGG Opus' },
];

export type Gemini31FlashTtsFalSpeaker = {
    speaker_id: string;
    voice: Gemini31FlashTtsFalVoice;
};

const VOICE_BY_LOWER = new Map(
    GEMINI_31_FLASH_TTS_FAL_VOICES.map((id) => [id.toLowerCase(), id] as const),
);
const LANGUAGE_BY_LOWER = new Map(
    GEMINI_31_FLASH_TTS_FAL_LANGUAGES.map((id) => [id.toLowerCase(), id] as const),
);

export function isGemini31FlashTtsFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GEMINI_31_FLASH_TTS_FAL_MODEL_ID;
}

export function formatGemini31FlashTtsFalDisplayName(_modelId?: string): string {
    return 'Gemini 3.1 Flash TTS - Fal';
}

export function formatGemini31FlashTtsFalDisplayNameShort(_modelId?: string): string {
    return 'Gemini TTS';
}

export function resolveGemini31FlashTtsFalVoice(voice: unknown): Gemini31FlashTtsFalVoice {
    const id = String(voice || '').trim();
    if ((GEMINI_31_FLASH_TTS_FAL_VOICES as readonly string[]).includes(id)) {
        return id as Gemini31FlashTtsFalVoice;
    }
    return VOICE_BY_LOWER.get(id.toLowerCase()) || GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE;
}

export function resolveGemini31FlashTtsFalLanguage(language: unknown): Gemini31FlashTtsFalLanguage {
    const id = String(language || '').trim();
    if ((GEMINI_31_FLASH_TTS_FAL_LANGUAGES as readonly string[]).includes(id)) {
        return id as Gemini31FlashTtsFalLanguage;
    }
    return LANGUAGE_BY_LOWER.get(id.toLowerCase()) || GEMINI_31_FLASH_TTS_FAL_DEFAULT_LANGUAGE;
}

export function resolveGemini31FlashTtsFalFormat(format: unknown): Gemini31FlashTtsFalFormat {
    const id = String(format || '').trim().toLowerCase();
    if (id === 'ogg' || id === 'opus') return 'ogg_opus';
    if ((GEMINI_31_FLASH_TTS_FAL_FORMATS as readonly string[]).includes(id)) {
        return id as Gemini31FlashTtsFalFormat;
    }
    return GEMINI_31_FLASH_TTS_FAL_DEFAULT_FORMAT;
}

export function resolveGemini31FlashTtsFalTemperature(value: unknown): number {
    const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
    if (!Number.isFinite(n)) return GEMINI_31_FLASH_TTS_FAL_DEFAULT_TEMPERATURE;
    return Math.min(2, Math.max(0, Math.round(n * 10) / 10));
}

export function resolveGemini31FlashTtsFalStyleInstructions(value: unknown): string {
    return String(value || '').trim();
}

export function resolveGemini31FlashTtsFalSpeakers(raw: unknown): Gemini31FlashTtsFalSpeaker[] {
    if (!Array.isArray(raw)) return [];
    const speakers: Gemini31FlashTtsFalSpeaker[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const speakerId = String((item as { speaker_id?: unknown }).speaker_id || '').trim();
        if (!speakerId || seen.has(speakerId)) continue;
        seen.add(speakerId);
        speakers.push({
            speaker_id: speakerId,
            voice: resolveGemini31FlashTtsFalVoice((item as { voice?: unknown }).voice),
        });
    }
    return speakers;
}

export function gemini31FlashTtsFalFileExt(format: Gemini31FlashTtsFalFormat): 'mp3' | 'wav' | 'ogg' {
    if (format === 'wav') return 'wav';
    if (format === 'ogg_opus') return 'ogg';
    return 'mp3';
}

export function normalizeGemini31FlashTtsFalNodeSettings(settings: Record<string, unknown>): void {
    settings.speechTaskMode = 'tts';
    settings.voiceId = resolveGemini31FlashTtsFalVoice(settings.voiceId);
    settings.geminiTtsLanguage = resolveGemini31FlashTtsFalLanguage(settings.geminiTtsLanguage);
    settings.geminiTtsStyleInstructions = resolveGemini31FlashTtsFalStyleInstructions(
        settings.geminiTtsStyleInstructions,
    );
    settings.geminiTtsTemperature = resolveGemini31FlashTtsFalTemperature(settings.geminiTtsTemperature);
    settings.geminiTtsOutputFormat = resolveGemini31FlashTtsFalFormat(settings.geminiTtsOutputFormat);
    settings.geminiTtsSpeakers = resolveGemini31FlashTtsFalSpeakers(settings.geminiTtsSpeakers);
}

export function buildGemini31FlashTtsFalPayload(params: {
    text?: string;
    voice?: string;
    language?: string;
    styleInstructions?: string;
    temperature?: number;
    outputFormat?: string;
    speakers?: unknown;
}): Record<string, unknown> {
    const prompt = String(params.text || '').trim() || GEMINI_31_FLASH_TTS_FAL_PREVIEW_TEXT;
    const language = resolveGemini31FlashTtsFalLanguage(params.language);
    const speakers = resolveGemini31FlashTtsFalSpeakers(params.speakers);
    const payload: Record<string, unknown> = {
        prompt,
        temperature: resolveGemini31FlashTtsFalTemperature(params.temperature),
        output_format: resolveGemini31FlashTtsFalFormat(params.outputFormat),
    };
    const style = resolveGemini31FlashTtsFalStyleInstructions(params.styleInstructions);
    if (style) payload.style_instructions = style;
    if (language !== GEMINI_31_FLASH_TTS_FAL_DEFAULT_LANGUAGE) {
        payload.language_code = language;
    }
    if (speakers.length > 0) {
        payload.speakers = speakers;
    } else {
        payload.voice = resolveGemini31FlashTtsFalVoice(params.voice);
    }
    return payload;
}

/** 短句试听：Comfly /fal → fal-ai/gemini-3.1-flash-tts */
export async function previewGemini31FlashTtsFal(params: {
    baseUrl: string;
    apiKey: string;
    voice?: string;
    language?: string;
    styleInstructions?: string;
}): Promise<string> {
    const falPrefix = getFalPrefix(params.baseUrl);
    const payload = buildGemini31FlashTtsFalPayload({
        voice: params.voice,
        language: params.language,
        styleInstructions: params.styleInstructions,
    });
    const submitResp = await fetchWithTauriProxy(`${falPrefix}/${GEMINI_31_FLASH_TTS_FAL_API_PATH}`, {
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
        modelPath: GEMINI_31_FLASH_TTS_FAL_API_PATH,
        submitData,
    });
    return result.audioUrl;
}
