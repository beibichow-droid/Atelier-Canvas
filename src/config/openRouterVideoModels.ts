import type { ApiConfig } from './api.types';
import { OPENROUTER_BASE_URL } from './openRouterModels';
import { isSoonStudioOpenRouterSend, openRouterSoonChatHeaders, resolveOpenRouterRequestModelName, resolveOpenRouterSoonVideosUrl } from '../utils/openRouterSoon';

/**
 * OpenRouter Video API（2026-10-16）：POST /api/v1/videos，再 GET /api/v1/videos/{id}。
 * 只收录画布 Fal 视频渠道里、OpenRouter 视频目录也有的型号。
 * 目录里没有：Sora 2 / Sora 2 Pro、Veo 3.1 Pro、Kling v2.5 / v2.6 / O3 / Native 4K、Vidu、Omini-Flash、Grok3。
 * https://openrouter.ai/docs/api/api-reference/video-generation/submit-a-video-generation-request
 */
export type OpenRouterVideoSpec = {
    id: string;
    slug: string;
    label: string;
    falId: string;
    aspectRatios: readonly string[];
    durations: readonly number[];
    resolutions: readonly string[];
    frames: readonly ('first_frame' | 'last_frame')[];
    /** Seedance 2 系才接收音频、视频参考 */
    mediaRefs: boolean;
    /** 固定任务：extend = 延长连线的第 1 条视频，其余视频作参考 */
    task?: 'extend';
};

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const GROK_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3'] as const;
const SEEDANCE_20_RATIOS = ['1:1', '3:4', '9:16', '4:3', '16:9', '21:9', '9:21'] as const;

export const OPENROUTER_SEEDANCE_25_MODEL_ID = 'openrouter:bytedance/seedance-2.5';

export const OPENROUTER_VIDEO_MODELS: OpenRouterVideoSpec[] = [
    { id: 'openrouter:google/veo-3.1', slug: 'google/veo-3.1', label: 'Veo 3.1', falId: 'google-veo3-fal', aspectRatios: ['16:9', '9:16'], durations: [4, 6, 8], resolutions: ['720p', '1080p', '4K'], frames: ['first_frame', 'last_frame'], mediaRefs: false },
    { id: 'openrouter:google/veo-3.1-fast', slug: 'google/veo-3.1-fast', label: 'Veo 3.1 Fast', falId: 'google-veo3.1-fast-fal', aspectRatios: ['16:9', '9:16'], durations: [4, 6, 8], resolutions: ['720p', '1080p', '4K'], frames: ['first_frame', 'last_frame'], mediaRefs: false },
    { id: 'openrouter:google/veo-3.1-lite', slug: 'google/veo-3.1-lite', label: 'Veo 3.1 Lite', falId: 'google-veo3.1-lite-fal', aspectRatios: ['16:9', '9:16'], durations: [4, 6, 8], resolutions: ['720p', '1080p'], frames: ['first_frame', 'last_frame'], mediaRefs: false },
    { id: 'openrouter:black-forest-labs/flux-3-video', slug: 'black-forest-labs/flux-3-video', label: 'Flux 3', falId: 'flux-3-fal', aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], durations: range(5, 20), resolutions: ['720p', '1080p', '2K', '4K'], frames: ['first_frame', 'last_frame'], mediaRefs: false },
    { id: 'openrouter:x-ai/grok-imagine-video', slug: 'x-ai/grok-imagine-video', label: 'Grok-Imagine', falId: 'grok-imagine-video-fal', aspectRatios: GROK_RATIOS, durations: range(1, 15), resolutions: ['480p', '720p'], frames: ['first_frame'], mediaRefs: false },
    { id: 'openrouter:x-ai/grok-imagine-video-1.5', slug: 'x-ai/grok-imagine-video-1.5', label: 'Grok 1.5', falId: 'grok-1.5-video-fal', aspectRatios: GROK_RATIOS, durations: range(1, 15), resolutions: ['480p', '720p', '1080p'], frames: ['first_frame'], mediaRefs: false },
    { id: 'openrouter:minimax/hailuo-3-max', slug: 'minimax/hailuo-3-max', label: 'MiniMax H3 Max', falId: 'minimax-h3-max-fal', aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], durations: range(5, 15), resolutions: ['768p', '480p'], frames: ['first_frame', 'last_frame'], mediaRefs: false },
    { id: 'openrouter:alibaba/wan-3.0-prime', slug: 'alibaba/wan-3.0-prime', label: 'Wan 3.0 Prime', falId: 'wan-3.0-fal', aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16'], durations: range(2, 30), resolutions: ['480p', '720p', '1080p'], frames: ['first_frame'], mediaRefs: false },
    { id: 'openrouter:alibaba/happyhorse-1.0', slug: 'alibaba/happyhorse-1.0', label: 'Happy Horse 1.0', falId: 'happy-horse-fal', aspectRatios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', '9:21'], durations: range(3, 15), resolutions: ['720p', '1080p'], frames: ['first_frame'], mediaRefs: false },
    { id: 'openrouter:alibaba/happywan-prime', slug: 'alibaba/happywan-prime', label: 'HappyWan Prime', falId: 'happy-wan-prime-fal', aspectRatios: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], durations: range(2, 45), resolutions: ['480p', '720p', '1080p'], frames: ['first_frame', 'last_frame'], mediaRefs: true },
    // 同一上游型号的延长入口：id 单独一个，请求仍发 alibaba/happywan-prime + task: extend
    { id: 'openrouter:alibaba/happywan-prime-extend', slug: 'alibaba/happywan-prime', label: 'HappyWan Prime Extend', falId: 'happy-wan-extend-fal', aspectRatios: [], durations: range(2, 45), resolutions: ['480p', '720p', '1080p'], frames: [], mediaRefs: false, task: 'extend' },
    { id: 'openrouter:bytedance/seedance-2.0', slug: 'bytedance/seedance-2.0', label: 'Seedance 2.0', falId: 'seedance-2.0-fal', aspectRatios: SEEDANCE_20_RATIOS, durations: range(4, 15), resolutions: ['480p', '720p', '1080p', '4K'], frames: ['first_frame', 'last_frame'], mediaRefs: true },
    { id: OPENROUTER_SEEDANCE_25_MODEL_ID, slug: 'bytedance/seedance-2.5', label: 'Seedance 2.5', falId: 'seedance-2.5-fal', aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'], durations: range(4, 30), resolutions: ['480p', '720p'], frames: ['first_frame', 'last_frame'], mediaRefs: true },
    { id: 'openrouter:bytedance/seedance-2.5-flash', slug: 'bytedance/seedance-2.5-flash', label: 'Seedance 2.5 Flash', falId: 'seedance-2.5-flash-fal', aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'], durations: range(4, 30), resolutions: ['480p', '720p'], frames: ['first_frame', 'last_frame'], mediaRefs: true },
    { id: 'openrouter:bytedance/seedance-2.0-fast', slug: 'bytedance/seedance-2.0-fast', label: 'Seedance 2.0 Flash', falId: 'seedance-2.0-fast-fal', aspectRatios: SEEDANCE_20_RATIOS, durations: range(4, 15), resolutions: ['480p', '720p'], frames: ['first_frame', 'last_frame'], mediaRefs: true },
    { id: 'openrouter:bytedance/seedance-2.0-mini', slug: 'bytedance/seedance-2.0-mini', label: 'Seedance 2.0 Mini', falId: 'seedance-2.0-mini-fal', aspectRatios: SEEDANCE_20_RATIOS, durations: range(4, 15), resolutions: ['480p', '720p'], frames: ['first_frame', 'last_frame'], mediaRefs: true },
];

const BY_ID = new Map(OPENROUTER_VIDEO_MODELS.map(model => [model.id, model]));

export const OPENROUTER_VIDEO_CONFIGS: ApiConfig[] = OPENROUTER_VIDEO_MODELS.map(model => ({
    id: model.id,
    provider: `${model.label} · OpenRouter`,
    modelName: model.slug,
    type: 'Video',
    key: '',
    url: OPENROUTER_BASE_URL,
    followGlobalBaseUrl: false,
    durations: model.durations.map(seconds => `${seconds}s`),
    resolutions: model.resolutions.length > 1 ? ['Auto', ...model.resolutions] : [...model.resolutions],
}));

export function isOpenRouterVideoModel(modelId: string | null | undefined): boolean {
    return BY_ID.has(String(modelId || '').trim());
}

export function getOpenRouterVideoModel(modelId: string | null | undefined): OpenRouterVideoSpec | undefined {
    return BY_ID.get(String(modelId || '').trim());
}

export function getOpenRouterVideoUiRatios(modelId: string | null | undefined): string[] {
    const spec = getOpenRouterVideoModel(modelId);
    return spec ? ['Auto', ...spec.aspectRatios] : [];
}

export function getOpenRouterVideoUiDurations(modelId: string | null | undefined): string[] {
    const spec = getOpenRouterVideoModel(modelId);
    return spec ? spec.durations.map(seconds => `${seconds}s`) : [];
}

export function getOpenRouterVideoUiResolutions(modelId: string | null | undefined): string[] {
    const spec = getOpenRouterVideoModel(modelId);
    if (!spec?.resolutions.length) return [];
    return spec.resolutions.length > 1 ? ['Auto', ...spec.resolutions] : [...spec.resolutions];
}

export function getOpenRouterVideoDefaultDuration(modelId: string | null | undefined): string {
    const spec = getOpenRouterVideoModel(modelId);
    if (!spec?.durations.length) return '5s';
    const prefer = [8, 5, 6, 4].find(seconds => spec.durations.includes(seconds)) ?? spec.durations[0];
    return `${prefer}s`;
}

export function openRouterVideoEndpoint(baseUrl: string): string {
    if (isSoonStudioOpenRouterSend()) return resolveOpenRouterSoonVideosUrl();
    const root = String(baseUrl || OPENROUTER_BASE_URL).trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
    return `${root}/v1/videos`;
}

/** Soon 视频文档：x-studio-channel-group: openrouter（另附 x-studio-request-model 便于日志）。官库不附加。 */
export function openRouterVideoRequestHeaders(modelName: string): Record<string, string> {
    if (!isSoonStudioOpenRouterSend()) return {};
    return openRouterSoonChatHeaders(modelName);
}

export function openRouterVideoPollUrl(baseUrl: string, jobId: string): string {
    return `${openRouterVideoEndpoint(baseUrl)}/${encodeURIComponent(jobId)}`;
}

function pickAllowed(raw: string | undefined, allowed: readonly string[]): string | undefined {
    const value = String(raw || '').trim();
    if (!value || /^auto$/i.test(value)) return undefined;
    return allowed.find(item => item.toLowerCase() === value.toLowerCase());
}

function snapDuration(raw: string | undefined, allowed: readonly number[]): number | undefined {
    const seconds = Number.parseInt(String(raw || '').trim(), 10);
    if (!Number.isFinite(seconds) || !allowed.length) return allowed[0];
    if (allowed.includes(seconds)) return seconds;
    return allowed.reduce((best, item) => Math.abs(item - seconds) < Math.abs(best - seconds) ? item : best);
}

function mediaKind(url: string): 'image' | 'video' | 'audio' {
    const value = url.trim().toLowerCase();
    if (value.startsWith('data:video/') || /\.(mp4|webm|mov)(?:[?#]|$)/i.test(value)) return 'video';
    if (value.startsWith('data:audio/') || /\.(mp3|wav|m4a|aac|ogg)(?:[?#]|$)/i.test(value)) return 'audio';
    return 'image';
}

export function buildOpenRouterVideoPayload(input: {
    modelId: string;
    prompt: string;
    ratio?: string;
    resolution?: string;
    duration?: string;
    referenceUrls?: string[];
    seedance25WorkflowMode?: string;
}): Record<string, unknown> {
    const spec = getOpenRouterVideoModel(input.modelId);
    if (!spec) throw new Error(`未知的 OpenRouter 视频模型: ${input.modelId}`);
    const payload: Record<string, unknown> = { model: resolveOpenRouterRequestModelName(spec.slug), prompt: input.prompt };
    const aspectRatio = pickAllowed(input.ratio, spec.aspectRatios);
    const resolution = pickAllowed(input.resolution, spec.resolutions);
    const duration = snapDuration(input.duration, spec.durations);
    if (aspectRatio) payload.aspect_ratio = aspectRatio;
    if (resolution) payload.resolution = resolution;
    if (duration) payload.duration = duration;

    if (spec.task === 'extend') {
        const videos = (input.referenceUrls || []).map(url => String(url || '').trim()).filter(Boolean);
        if (!videos.length) throw new Error('视频延长需要连接一条要延长的源视频');
        payload.task = 'extend';
        payload.input_references = videos.slice(0, 5).map(url => ({ type: 'video_url', video_url: { url } }));
        return payload;
    }

    const images: string[] = [];
    const videos: string[] = [];
    const audios: string[] = [];
    for (const raw of input.referenceUrls || []) {
        const url = String(raw || '').trim();
        if (!url) continue;
        const kind = mediaKind(url);
        if (kind === 'video') videos.push(url);
        else if (kind === 'audio') audios.push(url);
        else images.push(url);
    }

    const frames: Record<string, unknown>[] = [];
    let usedImages = 0;
    const useFrames = spec.id !== OPENROUTER_SEEDANCE_25_MODEL_ID ||
        (input.seedance25WorkflowMode !== 'auto' && input.seedance25WorkflowMode !== 'reference');
    if (useFrames && spec.frames.includes('first_frame') && images[0]) {
        frames.push({ type: 'image_url', image_url: { url: images[0] }, frame_type: 'first_frame' });
        usedImages = 1;
    }
    if (useFrames && spec.frames.includes('last_frame') && images[usedImages]) {
        frames.push({ type: 'image_url', image_url: { url: images[usedImages] }, frame_type: 'last_frame' });
        usedImages += 1;
    }
    if (frames.length) payload.frame_images = frames;

    const references: Record<string, unknown>[] = images.slice(usedImages, usedImages + 9).map(url => ({
        type: 'image_url',
        image_url: { url },
    }));
    if (spec.mediaRefs) {
        for (const url of videos.slice(0, 3)) references.push({ type: 'video_url', video_url: { url } });
        for (const url of audios.slice(0, 3)) references.push({ type: 'audio_url', audio_url: { url } });
    }
    if (references.length) payload.input_references = references;
    return payload;
}

/** 完成态优先用免鉴权的签名地址。unsigned_urls 需要请求头里的 Key，播放器打不开。 */
export function openRouterVideoOutputUrls(data: Record<string, unknown> | null | undefined): string[] {
    const pick = (value: unknown) => Array.isArray(value)
        ? value.map(item => String(item || '').trim()).filter(item => /^https?:\/\//i.test(item))
        : [];
    const signed = pick(data?.urls);
    return signed.length ? signed : pick(data?.unsigned_urls);
}
