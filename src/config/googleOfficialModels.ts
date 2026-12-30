import type { ApiConfig } from './api.types';

// Official Google Gemini API generative media & LLM catalog (checked 2026-12-30):
// LLM / Text & Multimodal: https://ai.google.dev/gemini-api/docs/models
// Image: https://aistudio.google.com/docs/image-generation
// Video (Omni 1.2 Flash): https://aistudio.google.com/docs/omni
// Video (Veo 3.1): https://aistudio.google.com/docs/veo
export const GOOGLE_OFFICIAL_BASE_URL = 'https://generativelanguage.googleapis.com';

export type GoogleOfficialChatEffort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

type GoogleOfficialChatModelSpec = {
    modelName: string;
    label: string;
    efforts: readonly GoogleOfficialChatEffort[];
    defaultEffort: GoogleOfficialChatEffort;
    contextWindow: number;
    maxOutputTokens: number;
    videos: boolean;
};

const GOOGLE_CHAT_SPECS: readonly GoogleOfficialChatModelSpec[] = [
    // Gemini 4 Frontier Series (1M unified context, 128K output, tools + vision + video + audio + Google Search)
    {
        modelName: 'gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        efforts: ['low', 'medium', 'high'],
        defaultEffort: 'medium',
        contextWindow: 1_048_576,
        maxOutputTokens: 131_072,
        videos: true,
    },
    {
        modelName: 'gemini-4-neon',
        label: 'Gemini 4 Neon',
        efforts: ['low', 'medium', 'high', 'xhigh'],
        defaultEffort: 'high',
        contextWindow: 1_048_576,
        maxOutputTokens: 131_072,
        videos: true,
    },
    {
        modelName: 'gemini-helium',
        label: 'Gemini 4 Helium',
        efforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
        defaultEffort: 'high',
        contextWindow: 1_048_576,
        maxOutputTokens: 131_072,
        videos: true,
    },
    {
        modelName: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        efforts: ['low', 'medium', 'high', 'xhigh'],
        defaultEffort: 'high',
        contextWindow: 1_048_576,
        maxOutputTokens: 131_072,
        videos: true,
    },
    // Gemini 3.x Production & High-Throughput Series (1M context, 64K output)
    {
        modelName: 'gemini-3.8-flash',
        label: 'Gemini 3.8 Flash',
        efforts: ['low', 'medium', 'high'],
        defaultEffort: 'medium',
        contextWindow: 1_048_576,
        maxOutputTokens: 65_536,
        videos: true,
    },
    {
        modelName: 'gemini-3.5-flash',
        label: 'Gemini 3.5 Flash',
        efforts: ['minimal', 'low', 'medium', 'high'],
        defaultEffort: 'medium',
        contextWindow: 1_048_576,
        maxOutputTokens: 65_536,
        videos: true,
    },
    {
        modelName: 'gemini-3.1-pro-preview',
        label: 'Gemini 3.1 Pro',
        efforts: ['low', 'medium', 'high'],
        defaultEffort: 'high',
        contextWindow: 1_048_576,
        maxOutputTokens: 65_536,
        videos: true,
    },
    {
        modelName: 'gemini-3.1-flash-lite',
        label: 'Gemini 3.1 Flash Lite',
        efforts: ['minimal', 'low', 'medium', 'high'],
        defaultEffort: 'low',
        contextWindow: 1_048_576,
        maxOutputTokens: 65_536,
        videos: true,
    },
    // Gemma 4 Cloud-Hosted Open-Weight Series (256K context, 32K output, tools + vision)
    {
        modelName: 'gemma-4-31b-it',
        label: 'Gemma 4 31B',
        efforts: ['minimal', 'high'],
        defaultEffort: 'high',
        contextWindow: 262_144,
        maxOutputTokens: 32_768,
        videos: false,
    },
    {
        modelName: 'gemma-4-26b-a4b-it',
        label: 'Gemma 4 26B MoE',
        efforts: ['minimal', 'high'],
        defaultEffort: 'high',
        contextWindow: 262_144,
        maxOutputTokens: 32_768,
        videos: false,
    },
];

export const GOOGLE_OFFICIAL_CHAT_CONFIGS: ApiConfig[] = GOOGLE_CHAT_SPECS.map((spec) => ({
    id: `google:${spec.modelName}`,
    provider: `${spec.label} · Google`,
    modelName: spec.modelName,
    type: 'Chat',
    key: '',
    url: GOOGLE_OFFICIAL_BASE_URL,
    followGlobalBaseUrl: false,
    chatProtocol: 'chat',
    nativeChat: { protocol: 'gemini' },
    chatCapabilities: {
        contextWindow: spec.contextWindow,
        maxOutputTokens: spec.maxOutputTokens,
        tools: true,
        images: true,
        videos: spec.videos,
    },
}));

export const GOOGLE_IMAGE_STANDARD_RATIOS = [
    'Auto', '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9',
];

export const GOOGLE_IMAGE_WIDE_RATIOS = [
    ...GOOGLE_IMAGE_STANDARD_RATIOS, '1:4', '4:1', '1:8', '8:1',
];

export const GOOGLE_VIDEO_RATIOS = ['16:9', '9:16'];
export const GOOGLE_OMNI_OFFICIAL_DURATIONS: string[] = Array.from({ length: 13 }, (_, i) => `${i + 3}s`);
export const GOOGLE_OMNI_OFFICIAL_EXTEND_DURATIONS: string[] = Array.from({ length: 8 }, (_, i) => `${i + 3}s`);
export const GOOGLE_OMNI_OFFICIAL_RESOLUTIONS = ['360p', '720p', '1080p', '4K'];
export const GOOGLE_OMNI_OFFICIAL_UPSCALE_RESOLUTIONS = ['720p', '1080p', '4K'];
export const GOOGLE_VEO_OFFICIAL_DURATIONS = ['4s', '6s', '8s'];
export const GOOGLE_VEO_OFFICIAL_RESOLUTIONS = ['720P', '1080P', '4K'];
export const GOOGLE_VEO_LITE_OFFICIAL_RESOLUTIONS = ['720P', '1080P'];

export const GOOGLE_NANO_BANANA_3_OFFICIAL_ID = 'gemini-nano-banana-3-official';
export const GOOGLE_NANO_BANANA_21_OFFICIAL_ID = 'gemini-nano-banana-2.1-official';
export const GOOGLE_NANO_BANANA_2_OFFICIAL_ID = 'gemini-3.1-flash-image-official';
export const GOOGLE_NANO_BANANA_2_LITE_OFFICIAL_ID = 'gemini-3.1-flash-lite-image-official';
export const GOOGLE_NANO_BANANA_PRO_OFFICIAL_ID = 'gemini-3-pro-image-official';
export const GOOGLE_NANO_BANANA_1_OFFICIAL_ID = 'gemini-2.5-flash-image-official';

export const GOOGLE_OMNI_12_FLASH_OFFICIAL_ID = 'gemini-omni-1.2-flash-official';
export const GOOGLE_VEO_31_OFFICIAL_ID = 'veo-3.1-official';
export const GOOGLE_VEO_31_FAST_OFFICIAL_ID = 'veo-3.1-fast-official';
export const GOOGLE_VEO_31_LITE_OFFICIAL_ID = 'veo-3.1-lite-official';

export const GOOGLE_OFFICIAL_IMAGE_CONFIGS: ApiConfig[] = [
    {
        id: GOOGLE_NANO_BANANA_3_OFFICIAL_ID,
        provider: 'Nano Banana 3 · Google',
        modelName: 'gemini-nano-banana-3',
        type: 'Image',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_IMAGE_WIDE_RATIOS,
        resolutions: ['Auto', '1K', '2K', '4K', '8K'],
    },
    {
        id: GOOGLE_NANO_BANANA_21_OFFICIAL_ID,
        provider: 'Nano Banana 2.1 · Google',
        modelName: 'gemini-nano-banana-2.1',
        type: 'Image',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_IMAGE_WIDE_RATIOS,
        resolutions: ['Auto', '1K', '2K', '4K'],
    },
    {
        id: GOOGLE_NANO_BANANA_2_OFFICIAL_ID,
        provider: 'Nano Banana 2 · Google',
        modelName: 'gemini-3.1-flash-image',
        type: 'Image',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_IMAGE_WIDE_RATIOS,
        resolutions: ['Auto', '512px', '1K', '2K', '4K'],
    },
    {
        id: GOOGLE_NANO_BANANA_2_LITE_OFFICIAL_ID,
        provider: 'Nano Banana 2 Lite · Google',
        modelName: 'gemini-3.1-flash-lite-image',
        type: 'Image',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_IMAGE_STANDARD_RATIOS,
        resolutions: ['1K'],
    },
    {
        id: GOOGLE_NANO_BANANA_PRO_OFFICIAL_ID,
        provider: 'Nano Banana Pro · Google',
        modelName: 'gemini-3-pro-image',
        type: 'Image',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_IMAGE_STANDARD_RATIOS,
        resolutions: ['Auto', '1K', '2K', '4K'],
    },
    {
        id: GOOGLE_NANO_BANANA_1_OFFICIAL_ID,
        provider: 'Nano Banana · Google',
        modelName: 'gemini-2.5-flash-image',
        type: 'Image',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_IMAGE_STANDARD_RATIOS,
        resolutions: ['Auto'],
    },
];

export const GOOGLE_OFFICIAL_VIDEO_CONFIGS: ApiConfig[] = [
    {
        id: GOOGLE_OMNI_12_FLASH_OFFICIAL_ID,
        provider: 'Omni 1.2 Flash · Google',
        modelName: 'gemini-omni-1.2-flash',
        type: 'Video',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_VIDEO_RATIOS,
        durations: GOOGLE_OMNI_OFFICIAL_DURATIONS,
        resolutions: GOOGLE_OMNI_OFFICIAL_RESOLUTIONS,
    },
    {
        id: GOOGLE_VEO_31_OFFICIAL_ID,
        provider: 'Veo 3.1 · Google',
        modelName: 'veo-3.1-generate-preview',
        type: 'Video',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_VIDEO_RATIOS,
        durations: GOOGLE_VEO_OFFICIAL_DURATIONS,
        resolutions: GOOGLE_VEO_OFFICIAL_RESOLUTIONS,
    },
    {
        id: GOOGLE_VEO_31_FAST_OFFICIAL_ID,
        provider: 'Veo 3.1 Fast · Google',
        modelName: 'veo-3.1-fast-generate-preview',
        type: 'Video',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_VIDEO_RATIOS,
        durations: GOOGLE_VEO_OFFICIAL_DURATIONS,
        resolutions: GOOGLE_VEO_OFFICIAL_RESOLUTIONS,
    },
    {
        id: GOOGLE_VEO_31_LITE_OFFICIAL_ID,
        provider: 'Veo 3.1 Lite · Google',
        modelName: 'veo-3.1-lite-generate-preview',
        type: 'Video',
        key: '',
        url: GOOGLE_OFFICIAL_BASE_URL,
        followGlobalBaseUrl: false,
        ratios: GOOGLE_VIDEO_RATIOS,
        durations: GOOGLE_VEO_OFFICIAL_DURATIONS,
        resolutions: GOOGLE_VEO_LITE_OFFICIAL_RESOLUTIONS,
    },
];

const GOOGLE_CHAT_ID_SET = new Set(GOOGLE_OFFICIAL_CHAT_CONFIGS.map((c) => c.id));
const GOOGLE_CHAT_SPEC_BY_ID = new Map<string, GoogleOfficialChatModelSpec>(
    GOOGLE_CHAT_SPECS.map((spec) => [`google:${spec.modelName}`, spec] as const),
);
const GOOGLE_CHAT_SPEC_BY_MODEL_NAME = new Map(
    GOOGLE_CHAT_SPECS.map((spec) => [spec.modelName.toLowerCase(), spec] as const),
);
const GOOGLE_IMAGE_ID_SET = new Set(GOOGLE_OFFICIAL_IMAGE_CONFIGS.map((c) => c.id));
const GOOGLE_VEO_ID_SET = new Set([
    GOOGLE_VEO_31_OFFICIAL_ID,
    GOOGLE_VEO_31_FAST_OFFICIAL_ID,
    GOOGLE_VEO_31_LITE_OFFICIAL_ID,
]);
const GOOGLE_VIDEO_ID_SET = new Set(GOOGLE_OFFICIAL_VIDEO_CONFIGS.map((c) => c.id));

function findGoogleOfficialChatSpec(
    id?: string | null,
    modelName?: string | null,
): GoogleOfficialChatModelSpec | undefined {
    const key = String(id || '').trim();
    if (key) {
        const byId = GOOGLE_CHAT_SPEC_BY_ID.get(key);
        if (byId) return byId;
        if (key.startsWith('google:')) {
            const byStripped = GOOGLE_CHAT_SPEC_BY_MODEL_NAME.get(key.slice('google:'.length).toLowerCase());
            if (byStripped) return byStripped;
        }
    }
    const rawName = String(modelName || '').trim().toLowerCase();
    return rawName ? GOOGLE_CHAT_SPEC_BY_MODEL_NAME.get(rawName) : undefined;
}

export function getGoogleOfficialChatConfig(id: string | null | undefined): ApiConfig | undefined {
    const key = String(id || '').trim();
    return GOOGLE_OFFICIAL_CHAT_CONFIGS.find((c) => c.id === key);
}

export function isGoogleChatOfficialModel(id: string | null | undefined): boolean {
    const key = String(id || '').trim();
    return GOOGLE_CHAT_ID_SET.has(key) || key.startsWith('google:');
}

export function getGoogleOfficialChatEfforts(
    id: string | null | undefined,
    modelName?: string | null,
): GoogleOfficialChatEffort[] {
    const spec = findGoogleOfficialChatSpec(id, modelName);
    if (spec) return [...spec.efforts];
    if (isGoogleChatOfficialModel(id)) return ['low', 'medium', 'high'];
    return [];
}

export function getGoogleOfficialDefaultChatEffort(
    id: string | null | undefined,
    modelName?: string | null,
): GoogleOfficialChatEffort {
    return findGoogleOfficialChatSpec(id, modelName)?.defaultEffort ?? 'medium';
}

export function googleChatOfficialSupportsWebSearch(id: string | null | undefined): boolean {
    return isGoogleChatOfficialModel(id);
}

export function getGoogleOfficialImageConfig(id: string | null | undefined): ApiConfig | undefined {
    const key = String(id || '').trim();
    return GOOGLE_OFFICIAL_IMAGE_CONFIGS.find((c) => c.id === key);
}

export function getGoogleOfficialVideoConfig(id: string | null | undefined): ApiConfig | undefined {
    const key = String(id || '').trim();
    return GOOGLE_OFFICIAL_VIDEO_CONFIGS.find((c) => c.id === key);
}

export function isGoogleImageOfficialModel(id: string | null | undefined): boolean {
    return GOOGLE_IMAGE_ID_SET.has(String(id || '').trim());
}

export function isNanoBanana3OfficialModel(id: string | null | undefined): boolean {
    return String(id || '').trim() === GOOGLE_NANO_BANANA_3_OFFICIAL_ID;
}

export function isGoogleOmniOfficialModel(id: string | null | undefined): boolean {
    return String(id || '').trim() === GOOGLE_OMNI_12_FLASH_OFFICIAL_ID;
}

export function isGoogleVeoOfficialModel(id: string | null | undefined): boolean {
    return GOOGLE_VEO_ID_SET.has(String(id || '').trim());
}

export function isGoogleVideoOfficialModel(id: string | null | undefined): boolean {
    return GOOGLE_VIDEO_ID_SET.has(String(id || '').trim());
}

export function isGoogleOfficialModel(id: string | null | undefined): boolean {
    const key = String(id || '').trim();
    return (
        isGoogleChatOfficialModel(key) ||
        GOOGLE_IMAGE_ID_SET.has(key) ||
        GOOGLE_VIDEO_ID_SET.has(key)
    );
}

export function isGoogleOfficialUrl(url: string | null | undefined): boolean {
    try {
        return new URL(String(url || '')).origin === GOOGLE_OFFICIAL_BASE_URL;
    } catch {
        return false;
    }
}

export function normalizeGoogleOfficialBaseUrl(value: string | null | undefined): string {
    const base = String(value || '').trim().replace(/\/+$/, '');
    if (!base) return GOOGLE_OFFICIAL_BASE_URL;
    return base.replace(/\/v1(?:beta)?$/i, '') || GOOGLE_OFFICIAL_BASE_URL;
}

/** Nano Banana 3 / 3.1 Flash / 3 Pro 支持 thinkingConfig.thinkingLevel */
export function googleImageOfficialSupportsThinking(id: string | null | undefined): boolean {
    const key = String(id || '').trim();
    return (
        key === GOOGLE_NANO_BANANA_3_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_2_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_PRO_OFFICIAL_ID
    );
}

/** Nano Banana 3 / 2.1 / 2 / Pro 支持 Google Search 联网生图 */
export function googleImageOfficialSupportsWebSearch(id: string | null | undefined): boolean {
    const key = String(id || '').trim();
    return (
        key === GOOGLE_NANO_BANANA_3_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_21_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_2_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_PRO_OFFICIAL_ID
    );
}

/** Nano Banana 3 / 2.1 / 2 支持 Google Image Search 图片检索接地 */
export function googleImageOfficialSupportsImageSearch(id: string | null | undefined): boolean {
    const key = String(id || '').trim();
    return (
        key === GOOGLE_NANO_BANANA_3_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_21_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_2_OFFICIAL_ID
    );
}

/** Nano Banana 3 / 2.1 / 2 / 2 Lite 支持输入视频生图（video-to-image） */
export function googleImageOfficialSupportsVideoInput(id: string | null | undefined): boolean {
    const key = String(id || '').trim();
    return (
        key === GOOGLE_NANO_BANANA_3_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_21_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_2_OFFICIAL_ID ||
        key === GOOGLE_NANO_BANANA_2_LITE_OFFICIAL_ID
    );
}

/** Veo 3.1 & Veo 3.1 Fast 支持 referenceImages（最多 3 张资产参考）与视频延长；Veo 3.1 Lite 仅文生/图生/首尾帧 */
export function googleVeoOfficialSupportsReferenceAndExtend(id: string | null | undefined): boolean {
    const key = String(id || '').trim();
    return key === GOOGLE_VEO_31_OFFICIAL_ID || key === GOOGLE_VEO_31_FAST_OFFICIAL_ID;
}
