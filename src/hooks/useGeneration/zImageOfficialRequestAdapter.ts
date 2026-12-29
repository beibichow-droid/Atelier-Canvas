import { normalizeAliyunImageBaseUrl } from '../../config/officialImageModels';
import { isZImageOfficialModel } from '../../config/api.constants';

export const Z_IMAGE_OFFICIAL_API_MODEL = 'z-image-turbo';
export const Z_IMAGE_OFFICIAL_ENDPOINT_PATH = '/api/v1/services/aigc/multimodal-generation/generation';
export const Z_IMAGE_OFFICIAL_DEFAULT_SIZE = '1024*1024';

const Z_IMAGE_OFFICIAL_SIZE_1K: Record<string, string> = {
    '1:1': '1024*1024',
    '16:9': '1280*720',
    '9:16': '720*1280',
    '4:3': '1152*864',
    '3:4': '864*1152',
    '3:2': '1248*832',
    '2:3': '832*1248',
    '21:9': '1344*576',
    '9:21': '576*1344',
    '7:9': '896*1152',
    '9:7': '1152*896',
};

const Z_IMAGE_OFFICIAL_SIZE_2K: Record<string, string> = {
    '1:1': '1280*1280',
    '16:9': '1536*864',
    '9:16': '864*1536',
    '4:3': '1472*1104',
    '3:4': '1104*1472',
    '3:2': '1536*1024',
    '2:3': '1024*1536',
    '21:9': '1680*720',
    '9:21': '720*1680',
    '7:9': '1120*1440',
    '9:7': '1440*1120',
};

export type ZImageOfficialRequestPlan = {
    endpoint: string;
    model: string;
    size: string;
};

/** 1K 推荐分辨率；2K/4K 覆盖同比例。未知比例保持 1K 结果，分隔符为 `*`。 */
export function resolveZImageOfficialSize(ratio: string, resolution: string): string {
    const size1k = Z_IMAGE_OFFICIAL_SIZE_1K[ratio] || Z_IMAGE_OFFICIAL_DEFAULT_SIZE;
    if (resolution !== '2K' && resolution !== '4K') return size1k;
    return Z_IMAGE_OFFICIAL_SIZE_2K[ratio] || size1k;
}

/**
 * 通义 Z-Image 官方 multimodal-generation。
 * 不写节点、不走 generate()。不与 Wan 2.6 Image / Gemini 官方图合并。
 */
export function planZImageOfficialRequest(params: {
    currentModel: string;
    baseUrl: string;
    ratio: string;
    resolution: string;
}): ZImageOfficialRequestPlan | null {
    if (!isZImageOfficialModel(params.currentModel)) return null;
    return {
        endpoint: `${normalizeAliyunImageBaseUrl(params.baseUrl)}${Z_IMAGE_OFFICIAL_ENDPOINT_PATH}`,
        model: Z_IMAGE_OFFICIAL_API_MODEL,
        size: resolveZImageOfficialSize(params.ratio, params.resolution),
    };
}

/** DashScope nested JSON。window 调试日志仍由装配层打印。 */
export function buildZImageOfficialPayload(params: {
    model: string;
    prompt: string;
    size: string;
}): Record<string, unknown> {
    return {
        model: params.model,
        input: {
            messages: [
                {
                    role: 'user',
                    content: [{ text: params.prompt }],
                },
            ],
        },
        parameters: {
            prompt_extend: false,
            size: params.size,
        },
    };
}
