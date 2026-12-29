import {
    resolveGeminiOmniFlashFalAspectRatio,
    resolveGeminiOmniFlashFalResolution,
    resolveGeminiOmniFlashFalSubmitMode,
    resolveGeminiOmniFlashFalWorkflowMode,
    type GeminiOmniFlashFalMode,
    type GeminiOmniFlashFalUiMode,
} from './geminiOmniFlashFal';
import {
    clampGeminiOmniFlashSoonDuration,
    GEMINI_OMNI_FLASH_SOON_API_MODEL,
    GEMINI_OMNI_FLASH_SOON_MAX_IMAGES,
    GEMINI_OMNI_FLASH_SOON_MAX_VIDEOS,
    isGeminiOmniFlashSoonModel,
} from './geminiOmniFlashSoon';
import { resolveSoonVideoApiKey, soonVideoApiOrigin, soonVideoRequestHeaders } from './soonVideoApi';

export function geminiOmniFlashSoonSubmitUrl(): string {
    return `${soonVideoApiOrigin()}/v1/videos`;
}

export function geminiOmniFlashSoonPollUrl(taskId: string, submitUrl?: string): string {
    const root = String(submitUrl || '').trim().replace(/\/+$/, '');
    const base = /\/v1\/videos$/i.test(root) ? root : geminiOmniFlashSoonSubmitUrl();
    return `${base}/${encodeURIComponent(taskId)}`;
}

export function geminiOmniFlashSoonRequestHeaders(apiKey: string): Record<string, string> {
    return {
        Authorization: `Bearer ${apiKey}`,
        ...soonVideoRequestHeaders(GEMINI_OMNI_FLASH_SOON_API_MODEL, apiKey),
    };
}

export function resolveGeminiOmniFlashSoonResolution(raw: string | undefined): string {
    const mapped = resolveGeminiOmniFlashFalResolution(raw);
    if (mapped === '4k') return '4K';
    return mapped.replace(/p$/i, 'P');
}

export function resolveGeminiOmniFlashSoonAspectRatio(ratio: string | undefined): '16:9' | '9:16' | 'auto' {
    const r = String(ratio || '').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto' || r === '自适应') return 'auto';
    return resolveGeminiOmniFlashFalAspectRatio(r);
}

export function extractGeminiOmniFlashSoonRequestId(
    data: Record<string, unknown> | null | undefined,
): string {
    if (!data || typeof data !== 'object') return '';
    const nested =
        data.data && typeof data.data === 'object' && !Array.isArray(data.data)
            ? (data.data as Record<string, unknown>)
            : {};
    return String(
        data.id ||
            data.task_id ||
            data.taskId ||
            data.request_id ||
            data.requestId ||
            nested.id ||
            nested.task_id ||
            nested.taskId ||
            nested.request_id ||
            '',
    ).trim();
}

function assertSoonHttps(url: string, label: string): string {
    const value = String(url || '').trim();
    if (!/^https:\/\//i.test(value)) throw new Error(`${label}需要公网 HTTPS 地址`);
    return value;
}

export type GeminiOmniFlashSoonRequestPlan = {
    workflowMode: GeminiOmniFlashFalUiMode;
    isFramesMode: boolean;
    mode: GeminiOmniFlashFalMode;
    endpoint: string;
    apiKey: string;
    headers: Record<string, string>;
    durationSec: number;
    aspectRatio: '16:9' | '9:16' | 'auto';
    resolutionStr: string;
    needsSourceVideo: boolean;
};

export function planGeminiOmniFlashSoonRequest(params: {
    currentModel: string;
    apiKey?: string | null;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    imageCount: number;
    hasStart: boolean;
    hasEnd: boolean;
}): GeminiOmniFlashSoonRequestPlan | null {
    if (!isGeminiOmniFlashSoonModel(params.currentModel)) return null;
    const apiKey = resolveSoonVideoApiKey(params.apiKey, 'Gemini Omni Flash 走 Soon，请先在 Soon 端点配置 API Key');
    const workflowMode = resolveGeminiOmniFlashFalWorkflowMode(params.settings);
    const isFramesMode = workflowMode === 't2v' && !!params.settings?.veoFramesMode;
    const mode = resolveGeminiOmniFlashFalSubmitMode(workflowMode, {
        imageCount: params.imageCount,
        framesMode: isFramesMode,
        hasStart: params.hasStart,
        hasEnd: params.hasEnd,
    });
    return {
        workflowMode,
        isFramesMode,
        mode,
        endpoint: geminiOmniFlashSoonSubmitUrl(),
        apiKey,
        headers: {
            ...geminiOmniFlashSoonRequestHeaders(apiKey),
            'Content-Type': 'application/json',
        },
        durationSec: clampGeminiOmniFlashSoonDuration(parseInt(String(params.durationNum), 10)),
        aspectRatio: resolveGeminiOmniFlashSoonAspectRatio(params.ratio),
        resolutionStr: resolveGeminiOmniFlashSoonResolution(String(params.settings?.resolution || '720p')),
        needsSourceVideo: mode === 'edit' || mode === 'extend' || mode === 'upscale',
    };
}

export function buildGeminiOmniFlashSoonVideoPayload(params: {
    prompt: string;
    durationSec: number;
    aspectRatio: string;
    resolution: string;
    mode: GeminiOmniFlashFalMode;
    isFramesMode: boolean;
    imageUrl?: string;
    endImageUrl?: string;
    imageUrls?: string[];
    referenceVideoUrls?: string[];
    videoUrl?: string;
    seed?: string;
}): Record<string, unknown> {
    const images = (params.imageUrls || []).map((url) => String(url || '').trim()).filter(Boolean);
    const videos = (params.referenceVideoUrls || []).map((url) => String(url || '').trim()).filter(Boolean);
    const first = String(params.imageUrl || '').trim();
    const last = String(params.endImageUrl || '').trim();
    const sourceVideo = String(params.videoUrl || '').trim();
    if (params.mode === 'i2v' && params.isFramesMode) {
        if (!first) throw new Error('图生视频需要连接参考图或首帧');
        if (images.length || videos.length || sourceVideo) {
            throw new Error('首尾帧不能和参考图、参考视频一起传');
        }
        if (last && !first) throw new Error('提供尾帧时必须同时提供首帧');
    } else if ((params.mode === 'edit' || params.mode === 'extend' || params.mode === 'upscale') && !sourceVideo && videos.length === 0) {
        throw new Error('编辑视频需要连接一条源视频');
    }
    if (images.length > GEMINI_OMNI_FLASH_SOON_MAX_IMAGES) {
        throw new Error(`参考图最多 ${GEMINI_OMNI_FLASH_SOON_MAX_IMAGES} 张`);
    }
    if (videos.length > GEMINI_OMNI_FLASH_SOON_MAX_VIDEOS) {
        throw new Error(`参考视频最多 ${GEMINI_OMNI_FLASH_SOON_MAX_VIDEOS} 条`);
    }

    const payload: Record<string, unknown> = {
        model: GEMINI_OMNI_FLASH_SOON_API_MODEL,
        prompt: String(params.prompt || '').trim() || '生成视频',
        aspect_ratio: resolveGeminiOmniFlashSoonAspectRatio(params.aspectRatio),
        duration: clampGeminiOmniFlashSoonDuration(params.durationSec),
        resolution: resolveGeminiOmniFlashSoonResolution(params.resolution),
    };
    const seed = String(params.seed || '').trim();
    if (seed) payload.seed = seed;

    if (params.mode === 'i2v' && params.isFramesMode) {
        payload.first_image_url = assertSoonHttps(first, '首帧');
        if (last) payload.last_image_url = assertSoonHttps(last, '尾帧');
        return payload;
    }
    if (params.mode === 'edit' || params.mode === 'extend' || params.mode === 'upscale') {
        const videoRefs = (sourceVideo ? [sourceVideo, ...videos] : videos)
            .map((url) => assertSoonHttps(url, '参考视频'))
            .slice(0, GEMINI_OMNI_FLASH_SOON_MAX_VIDEOS);
        payload.reference_videos = videoRefs;
        return payload;
    }
    const imageRefs = (first && !images.includes(first) ? [first, ...images] : images)
        .map((url) => assertSoonHttps(url, '参考图'))
        .slice(0, GEMINI_OMNI_FLASH_SOON_MAX_IMAGES);
    const videoRefs = videos
        .map((url) => assertSoonHttps(url, '参考视频'))
        .slice(0, GEMINI_OMNI_FLASH_SOON_MAX_VIDEOS);
    if (imageRefs.length) payload.reference_image_urls = imageRefs;
    if (videoRefs.length) payload.reference_videos = videoRefs;
    return payload;
}

export function pickGeminiOmniFlashSoonVideoUrl(data: Record<string, unknown> | null | undefined): string {
    if (!data || typeof data !== 'object') return '';
    const nested =
        data.data && typeof data.data === 'object' && !Array.isArray(data.data)
            ? (data.data as Record<string, unknown>)
            : {};
    const videoObj =
        data.video && typeof data.video === 'object' && !Array.isArray(data.video)
            ? (data.video as Record<string, unknown>)
            : nested.video && typeof nested.video === 'object' && !Array.isArray(nested.video)
              ? (nested.video as Record<string, unknown>)
              : {};
    const fromList = (value: unknown): string => {
        if (!Array.isArray(value) || value.length === 0) return '';
        const first = value[0];
        if (typeof first === 'string') return first.trim();
        if (first && typeof first === 'object') return String((first as Record<string, unknown>).url || '').trim();
        return '';
    };
    return String(
        data.url ||
            data.video_url ||
            videoObj.url ||
            nested.url ||
            nested.video_url ||
            fromList(data.data) ||
            fromList(data.videos) ||
            fromList(nested.videos) ||
            '',
    ).trim();
}
