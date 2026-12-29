import { isGrokVideoModel } from '../../config/api.constants';
import { convertGrokPromptToImgTags } from '../../utils/grokImagineVideo15';

export const GROK_V2_MAX_REF_IMAGES = 7;
export const GROK_V2_DEFAULT_MODEL = 'grok-video-3';
export const GROK_V2_IMAGE_CONVERT_ERROR = '图片处理失败，请检查图片链接或跨域设置';

export type GrokV2VideoRequestPlan = {
    endpoint: string;
    durationInt: number;
    aspectRatioStr: string;
    resolutionStr: '480p' | '720p';
    grokRefCount: number;
};

/** 480p/720p；历史 1080p 回落到 720p。 */
export function resolveGrokV2VideoResolution(resolution: unknown): '480p' | '720p' {
    const lowered = String(resolution ?? '').trim().toLowerCase();
    if (lowered.includes('480')) return '480p';
    if (lowered.includes('720')) return '720p';
    return '720p';
}

export function sliceGrokV2RefImages(refImages: string[]): string[] {
    return refImages.slice(0, GROK_V2_MAX_REF_IMAGES);
}

/** /v2 路径与夹取。不写节点、不走 generate()。不并 Grok 1.5 / Fal。 */
export function planGrokV2VideoRequest(params: {
    currentModel: string;
    baseUrl: string;
    durationNum: string | number;
    ratio: string;
    resolution?: unknown;
    refImageCount: number;
}): GrokV2VideoRequestPlan | null {
    if (!isGrokVideoModel(params.currentModel)) return null;
    return {
        endpoint: `${params.baseUrl}/v2/videos/generations`,
        durationInt: parseInt(String(params.durationNum), 10),
        aspectRatioStr: params.ratio && params.ratio !== 'Auto' ? params.ratio : '3:2',
        resolutionStr: resolveGrokV2VideoResolution(params.resolution),
        grokRefCount: Math.min(params.refImageCount, GROK_V2_MAX_REF_IMAGES),
    };
}

export function resolveGrokV2SubmitPrompt(prompt: string, grokRefCount: number): string {
    if (grokRefCount > 0 && !(String(prompt || '').trim())) {
        return `${Array.from({ length: grokRefCount }, (_, i) => `@img${i + 1}`).join(' ')} `;
    }
    return convertGrokPromptToImgTags(prompt || '');
}

/**
 * 仅组 /v2 JSON。参考图转码失败写回仍由装配层处理。
 * 字段是 images 字符串数组，不是 1.5 的 { url }。
 */
export function buildGrokV2VideoPayload(params: {
    prompt: string;
    apiModel: string;
    durationInt: number;
    aspectRatioStr: string;
    resolutionStr: '480p' | '720p';
    grokRefCount: number;
    images?: string[];
}): Record<string, unknown> {
    const grokPayload: Record<string, unknown> = {
        model: params.apiModel || GROK_V2_DEFAULT_MODEL,
        prompt: resolveGrokV2SubmitPrompt(params.prompt, params.grokRefCount),
        ratio: params.aspectRatioStr,
        resolution: params.resolutionStr,
    };
    if (Number.isFinite(params.durationInt) && params.durationInt > 0) {
        grokPayload.duration = params.durationInt;
    }
    if (params.images?.length) grokPayload.images = params.images;
    return grokPayload;
}
