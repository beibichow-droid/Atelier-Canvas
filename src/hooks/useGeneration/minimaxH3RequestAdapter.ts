import {
    isMiniMaxH3Model,
    mapMiniMaxH3ResolutionToApi,
    resolveMiniMaxH3AspectRatio,
    MINIMAX_H3_API_MODEL,
} from '../../config/api.constants';
import { sharedEndpointId } from '../../config/endpointConnections';
import { soonAccountApiOrigin } from '../../utils/platformApi';
import { soonVideoRequestHeaders } from '../../utils/soonVideoApi';

export const MINIMAX_H3_MAX_IMAGE_URLS = 9;
export const MINIMAX_H3_MAX_VIDEO_URLS = 3;
export const MINIMAX_H3_MAX_AUDIO_URLS = 3;

export type MiniMaxH3RequestProtocol = 'comfly-multipart' | 'soon-v2';

export type MiniMaxH3RequestPlan = {
    protocol: MiniMaxH3RequestProtocol;
    useMultipart: boolean;
    endpoint: string;
    model: string;
    seconds: number;
    resolution: '2K' | '768P';
    aspectRatio: string;
    headers?: Record<string, string>;
};

export type MiniMaxH3FormFields = {
    model: string;
    prompt: string;
    seconds: string;
    resolution: string;
    aspect_ratio: string;
    imageUrls: string[];
    videoUrls: string[];
    audioUrls: string[];
};

export type SoonMiniMaxH3ContentItem =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string }; role: 'first_frame' | 'last_frame' | 'reference_image' }
    | { type: 'video_url'; video_url: { url: string }; role: 'reference_video' }
    | { type: 'audio_url'; audio_url: { url: string }; role: 'reference_audio' };

export type SoonMiniMaxH3Payload = {
    model: string;
    content: SoonMiniMaxH3ContentItem[];
    resolution: '2K' | '768P';
    duration: number;
    ratio: string;
};

export function isSoonMiniMaxH3BaseUrl(baseUrl?: string | null): boolean {
    return sharedEndpointId(String(baseUrl || '')) === 'soonstudio';
}

export function isSoonMiniMaxH3Url(url?: string | null): boolean {
    const raw = String(url || '').trim();
    if (!raw) return false;
    return isSoonMiniMaxH3BaseUrl(raw) || /\/minimax\/v2\/(?:video_generation|query\/video_generation)\b/i.test(raw);
}

export function soonMiniMaxH3ApiOrigin(baseUrlOrEndpoint?: string | null): string {
    return soonAccountApiOrigin(String(baseUrlOrEndpoint || ''));
}

export function soonMiniMaxH3SubmitUrl(baseUrl?: string | null): string {
    return `${soonMiniMaxH3ApiOrigin(baseUrl)}/minimax/v2/video_generation`;
}

export function soonMiniMaxH3PollUrl(taskId: string, baseUrlOrSubmitEndpoint?: string | null): string {
    return `${soonMiniMaxH3ApiOrigin(baseUrlOrSubmitEndpoint)}/minimax/v2/query/video_generation/${encodeURIComponent(taskId)}`;
}

export function soonMiniMaxH3RequestHeaders(
    model?: string,
    apiKey?: string,
    platformGroup?: unknown,
): Record<string, string> {
    return soonVideoRequestHeaders(model || MINIMAX_H3_API_MODEL, apiKey, platformGroup);
}

export function clampMiniMaxH3Seconds(durationNum: number): number {
    return Math.min(15, Math.max(5, Number.isFinite(durationNum) ? durationNum : 5));
}

/**
 * MiniMax-H3 路由：
 * - Soon（soonstudio.ai / api*.soonstudio.ai）：官方 V2 `POST /minimax/v2/video_generation` JSON
 * - 其它第三方（Comfly 等）：`POST /v1/videos` multipart
 * 不写节点、不走 generate()。不与 Hailuo / Fal H3 Max 合并。
 */
export function planMiniMaxH3Request(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    durationNum: number;
    ratio: string;
    resolution?: string;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    framesMode?: boolean;
    apiKey?: string;
    platformGroup?: unknown;
}): MiniMaxH3RequestPlan | null {
    if (!isMiniMaxH3Model(params.currentModel)) return null;
    const model = params.modelName || MINIMAX_H3_API_MODEL;
    const seconds = clampMiniMaxH3Seconds(params.durationNum);
    const resolution = mapMiniMaxH3ResolutionToApi(params.resolution);
    const aspectRatio = resolveMiniMaxH3AspectRatio(params.ratio, {
        hasImageRefs: params.imageCount > 0,
        hasVideoRefs: params.videoCount > 0,
        hasAudioRefs: params.audioCount > 0,
        framesMode: params.framesMode,
    });
    if (isSoonMiniMaxH3BaseUrl(params.baseUrl)) {
        const soonHeaders = soonMiniMaxH3RequestHeaders(model, params.apiKey, params.platformGroup);
        return {
            protocol: 'soon-v2',
            useMultipart: false,
            endpoint: soonMiniMaxH3SubmitUrl(params.baseUrl),
            model,
            seconds,
            resolution,
            aspectRatio,
            headers: {
                ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
                ...soonHeaders,
            },
        };
    }
    const base = String(params.baseUrl || '').replace(/\/+$/, '');
    return {
        protocol: 'comfly-multipart',
        useMultipart: true,
        endpoint: `${base}/v1/videos`,
        model,
        seconds,
        resolution,
        aspectRatio,
    };
}

/**
 * 仅组 multipart 字段。媒体 URL 解析仍由装配层处理。
 * 不返回 FormData，避免协议层绑浏览器 I/O。
 */
export function buildMiniMaxH3FormFields(params: {
    model: string;
    prompt: string;
    seconds: number;
    resolution: string;
    aspectRatio: string;
    imageUrls?: string[];
    videoUrls?: string[];
    audioUrls?: string[];
}): MiniMaxH3FormFields {
    return {
        model: params.model,
        prompt: params.prompt,
        seconds: String(params.seconds),
        resolution: params.resolution,
        aspect_ratio: params.aspectRatio,
        imageUrls: params.imageUrls || [],
        videoUrls: params.videoUrls || [],
        audioUrls: params.audioUrls || [],
    };
}

/**
 * Soon MiniMax-H3 V2 官方 JSON：`POST /minimax/v2/video_generation`。
 * content 必须含非空 text；纯文生 ratio 不可为 adaptive；首尾帧 ratio 固定 adaptive。
 */
export function buildSoonMiniMaxH3Payload(params: {
    model: string;
    prompt: string;
    seconds: number;
    resolution: '2K' | '768P';
    aspectRatio: string;
    framesMode?: boolean;
    startImage?: string;
    endImage?: string;
    imageUrls?: string[];
    videoUrls?: string[];
    audioUrls?: string[];
}): SoonMiniMaxH3Payload {
    const text = String(params.prompt || '').trim() || '生成视频';
    const content: SoonMiniMaxH3ContentItem[] = [{ type: 'text', text }];
    if (params.framesMode) {
        const start = String(params.startImage || '').trim();
        const end = String(params.endImage || '').trim();
        if (start) content.push({ type: 'image_url', image_url: { url: start }, role: 'first_frame' });
        if (end) content.push({ type: 'image_url', image_url: { url: end }, role: 'last_frame' });
    } else {
        for (const raw of params.imageUrls || []) {
            const url = String(raw || '').trim();
            if (url) content.push({ type: 'image_url', image_url: { url }, role: 'reference_image' });
        }
        for (const raw of params.videoUrls || []) {
            const url = String(raw || '').trim();
            if (url) content.push({ type: 'video_url', video_url: { url }, role: 'reference_video' });
        }
        for (const raw of params.audioUrls || []) {
            const url = String(raw || '').trim();
            if (url) content.push({ type: 'audio_url', audio_url: { url }, role: 'reference_audio' });
        }
    }
    const hasMedia = content.length > 1;
    const rawRatio = String(params.aspectRatio || '').trim();
    const ratio = params.framesMode
        ? 'adaptive'
        : !hasMedia && (!rawRatio || rawRatio === 'adaptive' || rawRatio === 'Auto')
          ? '16:9'
          : rawRatio || (hasMedia ? 'adaptive' : '16:9');
    return {
        model: params.model || MINIMAX_H3_API_MODEL,
        content,
        resolution: params.resolution,
        duration: clampMiniMaxH3Seconds(params.seconds),
        ratio,
    };
}
