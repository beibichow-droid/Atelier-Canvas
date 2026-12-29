import { isMjVideoModel } from '../../config/api.constants';

export const MJ_VIDEO_DEFAULT_MODE = 'fast';
export const MJ_VIDEO_DEFAULT_MOTION = 'low';

export type MjVideoRequestPlan = {
    endpoint: string;
    mjMode: string;
    motion: string;
    prompt: string;
};

export function appendMjVideoAspectRatio(prompt: string, ratio: string): string {
    const mjVideoPrompt = prompt.trim();
    if (ratio && ratio !== 'Auto' && !mjVideoPrompt.includes('--ar ')) {
        return `${mjVideoPrompt} --ar ${ratio}`.trim();
    }
    return mjVideoPrompt;
}

/** MJ Video `/mj/submit/video`。不写节点、不走 generate()。不与 Midjourney Imagine 合并。 */
export function planMjVideoRequest(params: {
    currentModel: string;
    baseUrl: string;
    prompt: string;
    ratio: string;
    mjMode?: string;
    mjMotion?: string;
}): MjVideoRequestPlan | null {
    if (!isMjVideoModel(params.currentModel)) return null;
    const mjMode = params.mjMode || MJ_VIDEO_DEFAULT_MODE;
    return {
        endpoint: `${params.baseUrl}/${mjMode}/mj/submit/video`,
        mjMode,
        motion: params.mjMotion || MJ_VIDEO_DEFAULT_MOTION,
        prompt: appendMjVideoAspectRatio(params.prompt, params.ratio),
    };
}

/**
 * 仅组 MJ Video JSON。首帧解析仍由装配层处理。
 * 文生也发 image: ''，与原请求体一致。
 */
export function buildMjVideoPayload(params: {
    prompt: string;
    motion: string;
    image?: string;
}): Record<string, unknown> {
    return {
        prompt: params.prompt,
        motion: params.motion,
        image: params.image || '',
    };
}

/**
 * 有参考条用第一张做首帧。文生不选图，装配层仍发 image: ''。
 * 不读节点、不上传。
 */
export function pickMjVideoSourceImage(refImages: string[]): string | null {
    return refImages.length > 0 ? refImages[0] : null;
}
