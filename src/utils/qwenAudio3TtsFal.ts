/**
 * Qwen Audio TTS - Fal（Comfly /fal 转发）
 * - 3.0 Flash：alibaba/qwen-audio-3-tts → 画布 qwen-audio-3-tts-fal
 * - 3.1 Plus：alibaba/qwen-audio-3.1-tts/plus → 画布 qwen-audio-3.1-tts-plus-fal
 * - 3.1 Flash：alibaba/qwen-audio-3.1-tts/flash → 画布 qwen-audio-3.1-tts-flash-fal
 * 三者入参相同（text / voice / language），音色与语言列表按型号区分。
 */

import {
    getFalPrefix,
    parseFalErrorMessage,
    pollFalUntilAudio,
    throwIfFalTaskFailed,
} from './falComflyApi';
import { fetchWithTauriProxy } from './tauriProxy';

export const QWEN_AUDIO_3_TTS_FAL_MODEL_ID = 'qwen-audio-3-tts-fal';
export const QWEN_AUDIO_3_TTS_FAL_API_PATH = 'alibaba/qwen-audio-3-tts';
export const QWEN_AUDIO_3_TTS_FAL_API_MODEL = 'alibaba/qwen-audio-3-tts';
export const QWEN_AUDIO_3_TTS_FAL_DEFAULT_VOICE = 'Cherry';
export const QWEN_AUDIO_3_TTS_FAL_DEFAULT_LANGUAGE = 'Auto';
export const QWEN_AUDIO_3_TTS_FAL_PREVIEW_TEXT = '你好，这是音色试听。';

export const QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID = 'qwen-audio-3.1-tts-plus-fal';
export const QWEN_AUDIO_31_TTS_PLUS_FAL_API_PATH = 'alibaba/qwen-audio-3.1-tts/plus';
export const QWEN_AUDIO_31_TTS_PLUS_FAL_API_MODEL = 'alibaba/qwen-audio-3.1-tts/plus';
export const QWEN_AUDIO_31_TTS_FLASH_FAL_MODEL_ID = 'qwen-audio-3.1-tts-flash-fal';
export const QWEN_AUDIO_31_TTS_FLASH_FAL_API_PATH = 'alibaba/qwen-audio-3.1-tts/flash';
export const QWEN_AUDIO_31_TTS_FLASH_FAL_API_MODEL = 'alibaba/qwen-audio-3.1-tts/flash';
export const QWEN_AUDIO_31_TTS_FAL_DEFAULT_VOICE = 'longanhuan_v3.1';

export const QWEN_AUDIO_3_TTS_FAL_VOICES = [
    'Cherry',
    'Serena',
    'Ethan',
    'Chelsie',
    'Momo',
    'Vivian',
    'Moon',
    'Maia',
    'Kai',
    'Nofish',
    'Bella',
    'Jennifer',
    'Ryan',
    'Katerina',
    'Aiden',
    'Mia',
    'Mochi',
    'Bellona',
    'Vincent',
    'Bunny',
    'Neil',
    'Elias',
    'Arthur',
    'Nini',
    'Seren',
    'Pip',
    'Stella',
    'Bodega',
    'Sonrisa',
    'Alek',
    'Dolce',
    'Sohee',
    'Lenn',
    'Emilien',
    'Andre',
    'Jada',
    'Dylan',
    'Li',
    'Marcus',
    'Roy',
    'Peter',
    'Sunny',
    'Eric',
    'Rocky',
    'Kiki',
] as const;

export type QwenAudio3TtsFalVoice = (typeof QWEN_AUDIO_3_TTS_FAL_VOICES)[number];

const QWEN_AUDIO_3_TTS_FAL_VOICE_LABELS: Record<QwenAudio3TtsFalVoice, string> = {
    Cherry: 'Cherry',
    Serena: 'Serena',
    Ethan: 'Ethan',
    Chelsie: 'Chelsie',
    Momo: 'Momo',
    Vivian: 'Vivian',
    Moon: 'Moon',
    Maia: 'Maia',
    Kai: 'Kai',
    Nofish: 'Nofish',
    Bella: 'Bella',
    Jennifer: 'Jennifer',
    Ryan: 'Ryan',
    Katerina: 'Katerina',
    Aiden: 'Aiden',
    Mia: 'Mia',
    Mochi: 'Mochi',
    Bellona: 'Bellona',
    Vincent: 'Vincent',
    Bunny: 'Bunny',
    Neil: 'Neil',
    Elias: 'Elias',
    Arthur: 'Arthur',
    Nini: 'Nini',
    Seren: 'Seren',
    Pip: 'Pip',
    Stella: 'Stella',
    Bodega: 'Bodega',
    Sonrisa: 'Sonrisa',
    Alek: 'Alek',
    Dolce: 'Dolce',
    Sohee: 'Sohee',
    Lenn: 'Lenn',
    Emilien: 'Emilien',
    Andre: 'Andre',
    Jada: 'Jada · 上海',
    Dylan: 'Dylan · 北京',
    Li: 'Li · 南京',
    Marcus: 'Marcus · 陕西',
    Roy: 'Roy · 闽南',
    Peter: 'Peter · 天津',
    Sunny: 'Sunny · 四川',
    Eric: 'Eric · 四川',
    Rocky: 'Rocky · 粤语',
    Kiki: 'Kiki · 粤语',
};

export const QWEN_AUDIO_3_TTS_FAL_VOICE_OPTIONS: Array<{ id: QwenAudio3TtsFalVoice; name: string }> =
    QWEN_AUDIO_3_TTS_FAL_VOICES.map((id) => ({
        id,
        name: QWEN_AUDIO_3_TTS_FAL_VOICE_LABELS[id],
    }));

export const QWEN_AUDIO_3_TTS_FAL_LANGUAGES = [
    'Auto',
    'Chinese',
    'English',
    'Spanish',
    'Russian',
    'Italian',
    'French',
    'Korean',
    'Japanese',
    'German',
    'Portuguese',
] as const;

export type QwenAudio3TtsFalLanguage = (typeof QWEN_AUDIO_3_TTS_FAL_LANGUAGES)[number];

export const QWEN_AUDIO_3_TTS_FAL_LANGUAGE_OPTIONS: Array<{ id: QwenAudio3TtsFalLanguage; name: string }> = [
    { id: 'Auto', name: '自动' },
    { id: 'Chinese', name: '中文' },
    { id: 'English', name: '英语' },
    { id: 'Spanish', name: '西班牙语' },
    { id: 'Russian', name: '俄语' },
    { id: 'Italian', name: '意大利语' },
    { id: 'French', name: '法语' },
    { id: 'Korean', name: '韩语' },
    { id: 'Japanese', name: '日语' },
    { id: 'German', name: '德语' },
    { id: 'Portuguese', name: '葡萄牙语' },
];

// ---- Qwen Audio 3.1 TTS（Plus / Flash）----

/** Plus 仅四个系统音色；Flash 在此基础上增加英文优选音色与各语种单音色（见 fal 文档 VoiceEnum）。 */
const QWEN_AUDIO_31_TTS_SYSTEM_VOICES: Array<{ id: string; name: string }> = [
    { id: 'longanhuan_v3.1', name: '龙安欢' },
    { id: 'longanlingxin_v3.1', name: '龙安灵心' },
    { id: 'longanfengyue_v3.1', name: '龙安风月' },
    { id: 'xunanchuan_v3.1', name: '许安川' },
];

const QWEN_AUDIO_31_TTS_FLASH_EN_VOICES = [
    'Emily', 'Luna', 'Eric', 'Luca', 'Abby', 'Annie', 'Ava', 'Beth', 'Betty', 'Cally',
    'Cindy', 'Donna', 'Andy', 'Brian', 'David',
];

/** [音色后缀, 语种中文名] → qwen-audio-3.1-tts-flash-<后缀> */
const QWEN_AUDIO_31_TTS_FLASH_LANG_VOICES: Array<[string, string]> = [
    ['nagi_ja', '日语'], ['haneul_ko', '韩语'], ['aube_fr', '法语'], ['lerche_de', '德语'],
    ['veter_ru', '俄语'], ['rugiada_it', '意大利语'], ['albor_es', '西班牙语'], ['brisa_es_mx', '墨西哥西班牙语'],
    ['farol_pt', '葡萄牙语'], ['aurora_pt_br', '巴西葡萄牙语'], ['naseem_ar', '阿拉伯语'], ['embun_id', '印尼语'],
    ['may_vi', '越南语'], ['bayu_ms', '马来语'], ['sailom_th', '泰语'], ['hiraya_tl', '菲律宾语'],
    ['zora_bg', '保加利亚语'], ['linde_nl', '荷兰语'], ['hajnal_hu', '匈牙利语'], ['senin_ro', '罗马尼亚语'],
    ['birk_da', '丹麦语'], ['lipa_hr', '克罗地亚语'], ['avgi_el', '希腊语'], ['jitrenka_cs', '捷克语'],
    ['solglimt_nn', '挪威语'], ['glimma_sv', '瑞典语'], ['svar_hi', '印地语'], ['iskra_sk', '斯洛伐克语'],
    ['aava_fi', '芬兰语'], ['sahar_ur', '乌尔都语'], ['jasna_sr', '塞尔维亚语'], ['ausra_lt', '立陶宛语'],
    ['rasa_lv', '拉脱维亚语'], ['deniz_tr', '土耳其语'], ['ava_fa', '波斯语'], ['or_he', '希伯来语'],
    ['ayalguu_mn', '蒙古语'], ['zarja_sl', '斯洛文尼亚语'], ['ishiq_az', '阿塞拜疆语'], ['zorza_pl', '波兰语'],
    ['alba_ca', '加泰罗尼亚语'], ['romduol_km', '高棉语'], ['dao_lo', '老挝语'], ['tsiskari_ka', '格鲁吉亚语'],
    ['lente_af', '南非荷兰语'], ['kiran_ne', '尼泊尔语'], ['zorka_be', '白俄罗斯语'], ['nilaav_ml', '马拉雅拉姆语'],
    ['staer_lb', '卢森堡语'], ['drita_sq', '阿尔巴尼亚语'], ['nila_ta', '泰米尔语'], ['aruna_si', '僧伽罗语'],
    ['vennela_te', '泰卢固语'], ['sade_et', '爱沙尼亚语'], ['bituon_ceb', '宿务语'], ['vedrina_bs', '波斯尼亚语'],
    ['layaung_my', '缅甸语'], ['luys_hy', '亚美尼亚语'], ['lumen_la', '拉丁语'], ['birta_is', '冰岛语'],
    ['zerniq_mt', '马耳他语'], ['nuru_sw', '斯瓦希里语'], ['arai_kk', '哈萨克语'], ['zetwal_crs', '塞舌尔克里奥尔语'],
    ['zoria_uk', '乌克兰语'],
];

export const QWEN_AUDIO_31_TTS_PLUS_FAL_VOICE_OPTIONS: Array<{ id: string; name: string }> =
    QWEN_AUDIO_31_TTS_SYSTEM_VOICES;

export const QWEN_AUDIO_31_TTS_FLASH_FAL_VOICE_OPTIONS: Array<{ id: string; name: string }> = [
    ...QWEN_AUDIO_31_TTS_SYSTEM_VOICES,
    ...QWEN_AUDIO_31_TTS_FLASH_EN_VOICES.map((n) => ({ id: `${n}_v3.1`, name: `${n} · 英语` })),
    ...QWEN_AUDIO_31_TTS_FLASH_LANG_VOICES.map(([suffix, lang]) => {
        const base = suffix.split('_')[0];
        return {
            id: `qwen-audio-3.1-tts-flash-${suffix}`,
            name: `${base.charAt(0).toUpperCase()}${base.slice(1)} · ${lang}`,
        };
    }),
];

export const QWEN_AUDIO_31_TTS_FAL_LANGUAGES = [
    'Auto', 'Chinese', 'English', 'Spanish', 'Russian', 'Italian', 'French', 'Korean', 'Japanese',
    'German', 'Portuguese', 'Vietnamese', 'Indonesian', 'Arabic', 'Malay', 'Thai', 'Filipino', 'Other',
    'Cantonese', 'Northeastern Chinese', 'Gansu', 'Guizhou', 'Henan', 'Hebei', 'Hubei', 'Hunan',
    'Ningxia', 'Shaanxi', 'Shanxi', 'Shandong', 'Qingdao', 'Sichuan', 'Chongqing', 'Yunnan', 'Jiangxi',
    'Zhejiang', 'Ningbo', 'Shanghainese',
] as const;

const QWEN_AUDIO_31_TTS_EXTRA_LANGUAGE_LABELS: Record<string, string> = {
    Vietnamese: '越南语', Indonesian: '印尼语', Arabic: '阿拉伯语', Malay: '马来语', Thai: '泰语',
    Filipino: '菲律宾语', Other: '其他语言', Cantonese: '粤语', 'Northeastern Chinese': '东北话',
    Gansu: '甘肃话', Guizhou: '贵州话', Henan: '河南话', Hebei: '河北话', Hubei: '湖北话', Hunan: '湖南话',
    Ningxia: '宁夏话', Shaanxi: '陕西话', Shanxi: '山西话', Shandong: '山东话', Qingdao: '青岛话',
    Sichuan: '四川话', Chongqing: '重庆话', Yunnan: '云南话', Jiangxi: '江西话', Zhejiang: '浙江话',
    Ningbo: '宁波话', Shanghainese: '上海话',
};

export const QWEN_AUDIO_31_TTS_FAL_LANGUAGE_OPTIONS: Array<{ id: string; name: string }> =
    QWEN_AUDIO_31_TTS_FAL_LANGUAGES.map((id) => ({
        id,
        name: QWEN_AUDIO_3_TTS_FAL_LANGUAGE_OPTIONS.find((o) => o.id === id)?.name
            || QWEN_AUDIO_31_TTS_EXTRA_LANGUAGE_LABELS[id]
            || id,
    }));

type QwenTtsFalVariant = {
    modelId: string;
    apiPath: string;
    displayName: string;
    shortName: string;
    defaultVoice: string;
    voiceOptions: Array<{ id: string; name: string }>;
    languageOptions: Array<{ id: string; name: string }>;
};

const QWEN_TTS_FAL_VARIANTS: QwenTtsFalVariant[] = [
    {
        modelId: QWEN_AUDIO_3_TTS_FAL_MODEL_ID,
        apiPath: QWEN_AUDIO_3_TTS_FAL_API_PATH,
        displayName: 'Qwen Audio 3.0 TTS Flash - Fal',
        shortName: 'Qwen TTS',
        defaultVoice: QWEN_AUDIO_3_TTS_FAL_DEFAULT_VOICE,
        voiceOptions: QWEN_AUDIO_3_TTS_FAL_VOICE_OPTIONS,
        languageOptions: QWEN_AUDIO_3_TTS_FAL_LANGUAGE_OPTIONS,
    },
    {
        modelId: QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID,
        apiPath: QWEN_AUDIO_31_TTS_PLUS_FAL_API_PATH,
        displayName: 'Qwen Audio 3.1 TTS Plus - Fal',
        shortName: 'Qwen 3.1 Plus',
        defaultVoice: QWEN_AUDIO_31_TTS_FAL_DEFAULT_VOICE,
        voiceOptions: QWEN_AUDIO_31_TTS_PLUS_FAL_VOICE_OPTIONS,
        languageOptions: QWEN_AUDIO_31_TTS_FAL_LANGUAGE_OPTIONS,
    },
    {
        modelId: QWEN_AUDIO_31_TTS_FLASH_FAL_MODEL_ID,
        apiPath: QWEN_AUDIO_31_TTS_FLASH_FAL_API_PATH,
        displayName: 'Qwen Audio 3.1 TTS Flash - Fal',
        shortName: 'Qwen 3.1 Flash',
        defaultVoice: QWEN_AUDIO_31_TTS_FAL_DEFAULT_VOICE,
        voiceOptions: QWEN_AUDIO_31_TTS_FLASH_FAL_VOICE_OPTIONS,
        languageOptions: QWEN_AUDIO_31_TTS_FAL_LANGUAGE_OPTIONS,
    },
];

/** 未传或无法识别的 modelId 回退到 3.0 Flash，保持旧调用行为不变。 */
function getQwenTtsFalVariant(modelId?: string | null): QwenTtsFalVariant {
    const id = String(modelId || '').trim();
    return QWEN_TTS_FAL_VARIANTS.find((v) => v.modelId === id) || QWEN_TTS_FAL_VARIANTS[0];
}

function resolveOptionId(options: Array<{ id: string }>, raw: unknown, fallback: string): string {
    const id = String(raw || '').trim();
    if (!id) return fallback;
    const exact = options.find((o) => o.id === id);
    if (exact) return exact.id;
    const lower = id.toLowerCase();
    return options.find((o) => o.id.toLowerCase() === lower)?.id || fallback;
}

/** Qwen Audio TTS - Fal 任一型号（3.0 Flash / 3.1 Plus / 3.1 Flash） */
export function isQwenAudio3TtsFalModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return QWEN_TTS_FAL_VARIANTS.some((v) => v.modelId === id);
}

export function getQwenAudio3TtsFalApiPath(modelId?: string | null): string {
    return getQwenTtsFalVariant(modelId).apiPath;
}

export function getQwenAudio3TtsFalVoiceOptions(modelId?: string | null): Array<{ id: string; name: string }> {
    return getQwenTtsFalVariant(modelId).voiceOptions;
}

export function getQwenAudio3TtsFalLanguageOptions(modelId?: string | null): Array<{ id: string; name: string }> {
    return getQwenTtsFalVariant(modelId).languageOptions;
}

export function formatQwenAudio3TtsFalDisplayName(modelId?: string): string {
    return getQwenTtsFalVariant(modelId).displayName;
}

export function formatQwenAudio3TtsFalDisplayNameShort(modelId?: string): string {
    return getQwenTtsFalVariant(modelId).shortName;
}

export function resolveQwenAudio3TtsFalVoice(voice: unknown, modelId?: string | null): string {
    const variant = getQwenTtsFalVariant(modelId);
    return resolveOptionId(variant.voiceOptions, voice, variant.defaultVoice);
}

export function resolveQwenAudio3TtsFalLanguage(language: unknown, modelId?: string | null): string {
    const variant = getQwenTtsFalVariant(modelId);
    return resolveOptionId(variant.languageOptions, language, QWEN_AUDIO_3_TTS_FAL_DEFAULT_LANGUAGE);
}

export function normalizeQwenAudio3TtsFalNodeSettings(settings: Record<string, unknown>): void {
    const modelId = String(settings.model || '');
    settings.speechTaskMode = 'tts';
    settings.voiceId = resolveQwenAudio3TtsFalVoice(settings.voiceId, modelId);
    settings.qwenTtsLanguage = resolveQwenAudio3TtsFalLanguage(settings.qwenTtsLanguage, modelId);
}

export function buildQwenAudio3TtsFalPayload(params: {
    text?: string;
    voice?: string;
    language?: string;
    modelId?: string;
}): Record<string, unknown> {
    const text = String(params.text || '').trim() || QWEN_AUDIO_3_TTS_FAL_PREVIEW_TEXT;
    return {
        text,
        voice: resolveQwenAudio3TtsFalVoice(params.voice, params.modelId),
        language: resolveQwenAudio3TtsFalLanguage(params.language, params.modelId),
    };
}

/** 短句试听：Comfly /fal → 对应型号的 Fal 路径 */
export async function previewQwenAudio3TtsFal(params: {
    baseUrl: string;
    apiKey: string;
    voice?: string;
    language?: string;
    modelId?: string;
}): Promise<string> {
    const falPrefix = getFalPrefix(params.baseUrl);
    const apiPath = getQwenAudio3TtsFalApiPath(params.modelId);
    const payload = buildQwenAudio3TtsFalPayload({
        voice: params.voice,
        language: params.language,
        modelId: params.modelId,
    });
    const submitResp = await fetchWithTauriProxy(`${falPrefix}/${apiPath}`, {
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
        throw new Error('Qwen TTS 音色试听返回无效 JSON');
    }
    if (!submitResp.ok) {
        throw new Error(
            parseFalErrorMessage(submitData) ||
                String(submitData.error || submitData.message || `Qwen TTS 音色试听失败（HTTP ${submitResp.status}）`),
        );
    }
    throwIfFalTaskFailed(submitData);
    const result = await pollFalUntilAudio({
        falPrefix,
        apiKey: params.apiKey,
        modelPath: apiPath,
        submitData,
    });
    return result.audioUrl;
}
