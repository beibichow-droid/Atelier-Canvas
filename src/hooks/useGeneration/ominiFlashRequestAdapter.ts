import {
    isOminiVideoModel,
    resolveOminiVideoSize,
    OMINI_FLASH_10S_API_MODEL,
} from '../../config/api.constants';
import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';

export type OminiFlashRequestPlan = {
    endpoint: string;
    model: string;
    size: string;
    seconds: string;
};

export type OminiInputReference = {
    url: string;
    mediaType: 'image' | 'video';
};

/** Omini Flash `POST /v1/videos` multipart 字段。不写节点、不走 generate()。不与 Fal Omni Flash 合并。 */
export function planOminiFlashRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    ratio: string;
    durationNum: number;
}): OminiFlashRequestPlan | null {
    if (!isOminiVideoModel(params.currentModel)) return null;
    return {
        endpoint: `${params.baseUrl}/v1/videos`,
        model: params.modelName || OMINI_FLASH_10S_API_MODEL,
        size: resolveOminiVideoSize(params.ratio),
        seconds: String(params.durationNum),
    };
}

/**
 * 视频口优先，否则参考条第一张。口有值则按视频上传。
 * 不读节点、不上传、不走 generate 入口。
 */
export function pickOminiInputReference(params: {
    videoPortRef?: string | null;
    refImages: string[];
    refMetaByRawUrl?: Map<string, { type?: string }>;
}): OminiInputReference | null {
    const videoPortRef = params.videoPortRef || null;
    const url = videoPortRef || params.refImages[0] || '';
    if (!url) return null;
    const meta = params.refMetaByRawUrl?.get(url);
    const mediaType: 'image' | 'video' =
        videoPortRef || meta?.type === 'video' || isLikelyVideoRefUrl(url) ? 'video' : 'image';
    return { url, mediaType };
}

/**
 * 仅组 multipart 文本字段。input_reference 解析仍由装配层处理。
 * 不返回 FormData，避免协议层绑浏览器 I/O。
 */
export function buildOminiFlashFormFields(params: {
    model: string;
    prompt: string;
    size: string;
    seconds: string;
}): Record<string, string> {
    return {
        model: params.model,
        prompt: params.prompt,
        size: params.size,
        seconds: params.seconds,
        watermark: 'false',
    };
}
