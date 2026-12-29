import { KLING_OFFICIAL_CONFIGS } from './klingOfficial';
import type { ApiConfig } from './api.types';

// Official API catalogs checked 2026-10-28:
// https://developers.openai.com/api/reference/resources/images/methods/generate
// https://help.aliyun.com/en/model-studio/qwen-image-generation-and-editing-api-reference
// https://help.aliyun.com/en/model-studio/wan-image-generation-and-editing-api-reference
// https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-api
// https://ai.google.dev/gemini-api/docs/generate-content/image-generation
export const OPENAI_IMAGE_OFFICIAL_URL = 'https://api.openai.com';
export const ALIYUN_IMAGE_OFFICIAL_URL = 'https://dashscope.aliyuncs.com';
const GOOGLE_URL = 'https://generativelanguage.googleapis.com';
const ARK_URL = 'https://ark.cn-beijing.volces.com';
const RATIOS = ['Auto', '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const GEMINI_WIDE_RATIOS = [...RATIOS, '1:4', '4:1', '1:8', '8:1'];

export const OFFICIAL_IMAGE_CONFIGS: ApiConfig[] = [
    ...KLING_OFFICIAL_CONFIGS.filter(c => c.type === 'Image'),
    ...[
        ['gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst'],
        ['gpt-image-2.6-flare', 'GPT Image 2.6 Flare'],
        ['gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst'],
        ['gpt-image-2.5-flare', 'GPT Image 2.5 Flare'],
        ['gpt-image-2', 'GPT Image 2'],
        ['gpt-image-1.5', 'GPT Image 1.5'],
        ['gpt-image-1-mini', 'GPT Image 1 Mini'],
    ].map(([modelName, label]): ApiConfig => ({
        id: `${modelName}-official`, provider: `${label} · OpenAI`, modelName,
        type: 'Image', key: '', url: OPENAI_IMAGE_OFFICIAL_URL, followGlobalBaseUrl: false,
        requestMode: 'sync',
        ratios: modelName.startsWith('gpt-image-1') ? ['Auto', '1:1', '3:2', '2:3'] : [],
        resolutions: [],
        qualities: ['auto', 'low', 'medium', 'high', ...(/^gpt-image-2\.[56]-/.test(modelName) ? ['xhigh', 'max'] : [])],
    })),
    ...[
        ['qwen-image-3.0-pro-official', 'Qwen Image 3.0 Pro', 'qwen-image-3.0-pro'],
        ['qwen-image-3.0-official', 'Qwen Image 3.0', 'qwen-image-3.0'],
        ['qwen-image-2.1-pro-official', 'Qwen Image 2.1 Pro', 'qwen-image-2.1-pro'],
        ['qwen-image-2.1-turbo-official', 'Qwen Image 2.1 Turbo', 'qwen-image-2.1-turbo'],
        ['wan-2.7-image-pro-official', 'Wan 2.7 Image Pro', 'wan2.7-image-pro'],
        ['wan-2.7-image-official', 'Wan 2.7 Image', 'wan2.7-image'],
        ['wan-2.6-image-official', 'Wan 2.6 Image', 'wan2.6-image'],
        ['z-image-official', 'Z-Image Turbo', 'z-image-turbo'],
    ].map(([id, label, modelName]): ApiConfig => ({
        id, provider: `${label} 官`, modelName, type: 'Image', key: '',
        url: ALIYUN_IMAGE_OFFICIAL_URL, followGlobalBaseUrl: false,
        ratios: id === 'z-image-official' || modelName === 'wan2.6-image' ? RATIOS.filter(r => r !== '4:5' && r !== '5:4') : RATIOS,
        resolutions: id === 'z-image-official' || modelName === 'wan2.6-image' ? []
            : modelName === 'wan2.7-image-pro' ? ['Auto', '1K', '2K', '4K'] : ['Auto', '1K', '2K'],
    })),
    ...[
        ['seedream-5.0-pro', 'Seedream 5.0 Pro', 'doubao-seedream-5-0-pro-260628', ['1K', '1.5K', '2K']],
        ['seedream-5.0-flash', 'Seedream 5.0 Flash', 'doubao-seedream-5-0-flash-260915', ['1K', '1.5K', '2K']],
        ['seedream-5.0-lite', 'Seedream 5.0 Lite', 'doubao-seedream-5-0-260128', ['2K', '3K', '4K']],
        ['seedream-4.5', 'Seedream 4.5', 'doubao-seedream-4-5-251128', ['2K', '4K']],
        ['seedream-4.0', 'Seedream 4.0', 'doubao-seedream-4-0-250828', ['1K', '2K', '4K']],
    ].map(([id, label, modelName, resolutions]): ApiConfig => ({
        id: id as string, provider: `${label} 官`, modelName: modelName as string,
        type: 'Image', key: '', url: ARK_URL, followGlobalBaseUrl: false,
        // Seedream 5.0 Pro 官方像素表（SEEDREAM_50_PRO_1K_WH / 2K_WH）没有 4:5 / 5:4，选了会静默出正方形图
        ratios: id === 'seedream-5.0-pro' ? RATIOS.filter(r => r !== '4:5' && r !== '5:4') : RATIOS,
        resolutions: resolutions as string[],
    })),
    ...[
        ['gemini-nano-banana-2.1-official', 'Gemini Nano Banana 2.1', 'gemini-nano-banana-2.1', ['Auto', '1K', '2K', '4K']],
        ['gemini-3.1-flash-lite-image-official', 'Gemini 3.1 Flash Lite Image', 'gemini-3.1-flash-lite-image', ['1K']],
        ['gemini-3.1-flash-image-official', 'Gemini 3.1 Flash Image', 'gemini-3.1-flash-image', ['Auto', '512px', '1K', '2K', '4K']],
        ['gemini-3-pro-image-official', 'Gemini 3 Pro Image', 'gemini-3-pro-image', ['Auto', '1K', '2K', '4K']],
        ['gemini-2.5-flash-image-official', 'Gemini 2.5 Flash Image', 'gemini-2.5-flash-image', ['Auto']],
    ].map(([id, label, modelName, resolutions]): ApiConfig => ({
        id: id as string, provider: `${label} 官`, modelName: modelName as string,
        type: 'Image', key: '', url: GOOGLE_URL, followGlobalBaseUrl: false,
        ratios: String(id).includes('nano-banana-2.1') || id === 'gemini-3.1-flash-image-official' ? GEMINI_WIDE_RATIOS : RATIOS,
        resolutions: resolutions as string[],
    })),
];

export function getOfficialImageConfig(id: string | undefined | null): ApiConfig | undefined {
    return OFFICIAL_IMAGE_CONFIGS.find(config => config.id === id);
}

export function isOpenAiImageOfficialModel(id: string | undefined | null): boolean {
    return getOfficialImageConfig(id)?.url === OPENAI_IMAGE_OFFICIAL_URL;
}

export function isAliyunImageOfficialModel(id: string | undefined | null): boolean {
    return getOfficialImageConfig(id)?.url === ALIYUN_IMAGE_OFFICIAL_URL;
}

export function isAliyunUnifiedImageModel(id: string | undefined | null): boolean {
    return isAliyunImageOfficialModel(id) && id !== 'z-image-official' && id !== 'wan-2.6-image-official';
}

export function normalizeAliyunImageBaseUrl(value: string): string {
    const base = value.trim().replace(/\/+$/, '');
    if (!base || /^https?:\/\/(127\.0\.0\.1|localhost):9527\/api\/proxy$/i.test(base)) return ALIYUN_IMAGE_OFFICIAL_URL;
    return base.replace(/\/api\/v1(?:\/services\/aigc\/(?:multimodal-generation|image-generation)\/generation)?$/i, '');
}
