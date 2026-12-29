/**
 * 可灵 4.0：Soon 文档的官方请求体，只把地址换成 api.soonstudio.ai（或已选的 api-hk / api-us）。
 * POST /v1/videos，参考素材用 referenceImages / referenceVideos / referenceAudios。
 */

import { soonVideoApiOrigin, soonVideoRequestHeaders, resolveSoonVideoApiKey } from '../../utils/soonVideoApi';
import { isKling40VideoModel, KLING_40_API_MODEL } from '../../utils/kling40Model';

export const KLING_40_MAX_IMAGES = 10;
export const KLING_40_MAX_VIDEOS = 5;
export const KLING_40_MAX_AUDIOS = 3;
export const KLING_40_NEED_SOON_KEY_ERROR = '可灵 4.0 走 Soon，请先在 Soon 端点配置 API Key';

const KLING_40_RATIOS = ['16:9', '9:16', '1:1'] as const;

export function kling40ApiOrigin(): string {
    return soonVideoApiOrigin();
}

export function kling40SubmitUrl(): string {
    return `${kling40ApiOrigin()}/v1/videos`;
}

export function kling40PollUrl(taskId: string, submitUrl?: string): string {
    const root = String(submitUrl || '').trim().replace(/\/+$/, '');
    const base = /\/v1\/videos$/i.test(root) ? root : kling40SubmitUrl();
    return `${base}/${encodeURIComponent(taskId)}`;
}

/** 当前 Key 若属于 Soon 分组，带上该分组；否则按文档走 default。 */
export function kling40RequestHeaders(apiKey?: string): Record<string, string> {
    return soonVideoRequestHeaders(KLING_40_API_MODEL, apiKey);
}

/** 模型钉在 Soon 上。Comfly/T8 的 Key 不能拿去打这个地址。 */
export function resolveKling40ApiKey(currentKey: string | undefined | null): string {
    return resolveSoonVideoApiKey(currentKey, KLING_40_NEED_SOON_KEY_ERROR);
}

export function clampKling40Duration(raw: string | number | undefined): number {
    const seconds = Number.parseInt(String(raw ?? '').replace(/s$/i, '').trim(), 10);
    if (!Number.isFinite(seconds)) return 5;
    return Math.min(30, Math.max(4, seconds));
}

export function resolveKling40Resolution(raw: string | undefined): '720p' | '1080p' {
    return String(raw || '').trim().toLowerCase().startsWith('1080') ? '1080p' : '720p';
}

export function resolveKling40Ratio(raw: string | undefined): (typeof KLING_40_RATIOS)[number] {
    const value = String(raw || '').trim();
    return (KLING_40_RATIOS as readonly string[]).includes(value) ? (value as (typeof KLING_40_RATIOS)[number]) : '16:9';
}

export function kling40Prompt(prompt: string): string {
    return String(prompt || '').trim() || '生成视频';
}

export type Kling40RequestPlan = {
    endpoint: string;
    apiKey: string;
    headers: Record<string, string>;
    duration: number;
    resolution: '720p' | '1080p';
    ratio: (typeof KLING_40_RATIOS)[number];
};

export function planKling40Request(params: {
    currentModel: string;
    apiKey?: string | null;
    duration?: string | number;
    resolution?: string;
    ratio?: string;
}): Kling40RequestPlan | null {
    if (!isKling40VideoModel(params.currentModel)) return null;
    const apiKey = resolveKling40ApiKey(params.apiKey);
    return {
        endpoint: kling40SubmitUrl(),
        apiKey,
        headers: {
            Authorization: `Bearer ${apiKey}`,
            ...kling40RequestHeaders(apiKey),
        },
        duration: clampKling40Duration(params.duration),
        resolution: resolveKling40Resolution(params.resolution),
        ratio: resolveKling40Ratio(params.ratio),
    };
}

/** 只组文档里的 JSON。空的参考字段不发。 */
export function buildKling40Payload(params: {
    prompt: string;
    duration: number;
    resolution: string;
    ratio: string;
    referenceImages?: string[];
    referenceVideos?: string[];
    referenceAudios?: string[];
}): Record<string, unknown> {
    const images = (params.referenceImages || []).map((url) => String(url || '').trim()).filter(Boolean).slice(0, KLING_40_MAX_IMAGES);
    const videos = (params.referenceVideos || []).map((url) => String(url || '').trim()).filter(Boolean).slice(0, KLING_40_MAX_VIDEOS);
    const audios = (params.referenceAudios || []).map((url) => String(url || '').trim()).filter(Boolean).slice(0, KLING_40_MAX_AUDIOS);
    const payload: Record<string, unknown> = {
        model: KLING_40_API_MODEL,
        prompt: kling40Prompt(params.prompt),
        duration: params.duration,
        resolution: resolveKling40Resolution(params.resolution),
        ratio: resolveKling40Ratio(params.ratio),
    };
    if (images.length) payload.referenceImages = images;
    if (videos.length) payload.referenceVideos = videos;
    if (audios.length) payload.referenceAudios = audios;
    return payload;
}

export function assertKling40PublicHttps(url: string, label: string): string {
    const value = String(url || '').trim();
    if (!/^https:\/\//i.test(value)) {
        throw new Error(`${label}需要公网 HTTPS 地址`);
    }
    return value;
}
