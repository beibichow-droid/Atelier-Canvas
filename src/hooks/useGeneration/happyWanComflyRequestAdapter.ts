import {
    HAPPY_WAN_COMFLY_MODEL_ID,
    HAPPY_WAN_PRIME_COMFLY_MODEL_ID,
    isHappyWanComflyModel,
    normalizeHappyWanComflyDuration,
    normalizeHappyWanComflyResolution,
    resolveHappyWanComflyApiModel,
    type HappyWanComflyResolution,
} from '../../utils/happyWanComfly';
import { normalizeEndpointKey, sharedEndpointId } from '../../config/endpointConnections';
import { soonAccountApiOrigin } from '../../utils/platformApi';
import {
    SOONSTUDIO_OPENROUTER_CHANNEL,
    isSoonOpenRouterChannelGroup,
    loadSoonStudioOpenRouterKeySource,
    resolveOpenRouterSoonApiKey,
    soonOpenRouterChannelTokenGroups,
} from '../../utils/openRouterSoon';

export const HAPPY_WAN_COMFLY_EMPTY_PROMPT = '生成视频';
export const HAPPY_WAN_COMFLY_FRAMES_MISSING_START_ERROR = 'HappyWan 首尾帧模式需要首帧图片';

export const SOON_HAPPY_WAN_MODEL_SLUG = 'alibaba/happywan';
export const SOON_HAPPY_WAN_PRIME_MODEL_SLUG = 'alibaba/happywan-prime';
export const SOON_HAPPY_WAN_RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'] as const;
export const SOON_HAPPY_WAN_MAX_IMAGE_URLS = 9;
export const SOON_HAPPY_WAN_MAX_VIDEO_URLS = 3;
export const SOON_HAPPY_WAN_MAX_AUDIO_URLS = 3;
export const SOON_ALIYUN_HAPPY_WAN_MAX_IMAGE_URLS = 50;
export const SOON_ALIYUN_HAPPY_WAN_MAX_VIDEO_URLS = 10;

export function isSoonHappyWanBaseUrl(baseUrl?: string | null): boolean {
    return sharedEndpointId(String(baseUrl || '')) === 'soonstudio';
}

export function isSoonHappyWanUrl(url?: string | null): boolean {
    const raw = String(url || '').trim();
    if (!raw) return false;
    return isSoonHappyWanBaseUrl(raw) || /\/openrouter\/v1\/videos\b/i.test(raw);
}

/** Soon 默认渠道上的 `happywan` 走 Aliyun 文档（POST /v1/videos + GET /v2/videos/generations/{id}，仅 default 分组） */
export function isSoonAliyunHappyWanModel(currentModel: string | undefined | null): boolean {
    return String(currentModel || '').trim() === HAPPY_WAN_COMFLY_MODEL_ID;
}

export function resolveSoonHappyWanModelSlug(currentModel: string | undefined | null): string {
    return String(currentModel || '').trim() === HAPPY_WAN_PRIME_COMFLY_MODEL_ID
        ? SOON_HAPPY_WAN_PRIME_MODEL_SLUG
        : SOON_HAPPY_WAN_MODEL_SLUG;
}

export function soonHappyWanSubmitUrl(
    baseUrl?: string | null,
    currentModel?: string | null,
): string {
    const origin = soonAccountApiOrigin(String(baseUrl || ''));
    if (isSoonAliyunHappyWanModel(currentModel)) {
        return `${origin}/v1/videos`;
    }
    return `${origin}/openrouter/v1/videos`;
}

export function soonHappyWanPollUrl(
    taskId: string,
    baseUrlOrSubmitEndpoint?: string | null,
    currentModel?: string | null,
): string {
    const origin = soonAccountApiOrigin(String(baseUrlOrSubmitEndpoint || ''));
    if (isSoonAliyunHappyWanModel(currentModel)) {
        return `${origin}/v2/videos/generations/${encodeURIComponent(taskId)}`;
    }
    return `${origin}/openrouter/v1/videos/${encodeURIComponent(taskId)}`;
}

export function resolveSoonHappyWanChannelGroup(
    platformGroup?: unknown,
    apiKey?: string | null,
    currentModel?: string | null,
): string {
    if (isSoonAliyunHappyWanModel(currentModel)) {
        return 'default';
    }
    const selected = String(platformGroup || '').trim();
    if (
        selected &&
        selected !== '__auto__' &&
        selected !== '__model_key__' &&
        !selected.startsWith('__saved_key__:') &&
        !selected.startsWith('saved:')
    ) {
        return selected;
    }
    const key = normalizeEndpointKey(apiKey);
    if (key) {
        const matched = loadSoonStudioOpenRouterKeySource().tokens.find(
            (item) => normalizeEndpointKey(item.key) === key,
        );
        if (matched?.group) return matched.group;
    }
    return SOONSTUDIO_OPENROUTER_CHANNEL;
}

export function soonHappyWanRequestHeaders(
    currentModel: string | undefined | null,
    platformGroup?: unknown,
    apiKey?: string | null,
): Record<string, string> {
    if (isSoonAliyunHappyWanModel(currentModel)) {
        return {
            'x-studio-channel-group': 'default',
            'x-studio-request-model': HAPPY_WAN_COMFLY_MODEL_ID,
        };
    }
    return {
        'x-studio-channel-group': resolveSoonHappyWanChannelGroup(platformGroup, apiKey, currentModel),
        'x-studio-request-model': resolveSoonHappyWanModelSlug(currentModel),
    };
}

/**
 * Soon 上 HappyWan（aliyun/happywan）仅开放 default 分组；HappyWan Prime 走 openrouter 分组（也兼容手动选 default）。
 */
export function resolveSoonHappyWanApiKey(
    currentKey: string | undefined | null,
    platformGroup?: unknown,
    currentModel?: string | null,
): string {
    const selected = String(platformGroup || '').trim();
    const current = normalizeEndpointKey(currentKey);
    const tokens = loadSoonStudioOpenRouterKeySource().tokens;

    if (selected.startsWith('__saved_key__:') || selected.startsWith('saved:')) {
        if (current) return current;
    }

    if (isSoonAliyunHappyWanModel(currentModel)) {
        const defaultToken = tokens.find((item) => item.group === 'default');
        if (defaultToken?.key) return normalizeEndpointKey(defaultToken.key);
        return current || resolveOpenRouterSoonApiKey();
    }

    if (
        selected &&
        selected !== '__auto__' &&
        selected !== '__model_key__'
    ) {
        const exact = tokens.find((item) => item.group === selected);
        if (exact?.key) return normalizeEndpointKey(exact.key);
        if (current) return current;
    }
    if (current) {
        const matched = tokens.find((item) => normalizeEndpointKey(item.key) === current);
        if (matched && isSoonOpenRouterChannelGroup(matched.group)) return current;
    }
    const openRouterGroup = soonOpenRouterChannelTokenGroups(tokens.map((item) => item.group))[0];
    if (openRouterGroup) {
        const token = tokens.find((item) => item.group === openRouterGroup);
        if (token?.key) return normalizeEndpointKey(token.key);
    }
    return current || resolveOpenRouterSoonApiKey();
}

/**
 * 构造 Soon Aliyun HappyWan POST /v1/videos JSON 请求体。
 * 参考文档：https://soonstudio.ai/model/aliyun/happywan
 * - 渠道分组：仅 default（x-studio-channel-group: default）
 * - 轮询地址：GET /v2/videos/generations/{task_id}
 */
export function buildSoonAliyunHappyWanPayload(params: {
    prompt: string;
    resolution: HappyWanComflyResolution;
    duration?: number;
    ratio?: string;
    framesMode: boolean;
    audio?: boolean;
    watermark?: boolean;
    startImage?: string;
    endImage?: string;
    images?: string[];
    videos?: string[];
}): Record<string, unknown> {
    const cleanImages = (params.images || [])
        .map((u) => String(u || '').trim())
        .filter(Boolean)
        .slice(0, SOON_ALIYUN_HAPPY_WAN_MAX_IMAGE_URLS);
    const cleanVideos = (params.videos || [])
        .map((u) => String(u || '').trim())
        .filter(Boolean)
        .slice(0, SOON_ALIYUN_HAPPY_WAN_MAX_VIDEO_URLS);

    let mode: 'text-to-video' | 'image-to-video' | 'reference-to-video';
    if (params.framesMode) {
        mode = 'image-to-video';
    } else if (cleanImages.length === 1 && cleanVideos.length === 0) {
        mode = 'image-to-video';
    } else if (cleanImages.length > 0 || cleanVideos.length > 0) {
        mode = 'reference-to-video';
    } else {
        mode = 'text-to-video';
    }

    const rawRatio = String(params.ratio || '').trim();
    const validRatio = (SOON_HAPPY_WAN_RATIOS as readonly string[]).includes(rawRatio) ? rawRatio : '';
    const aspectRatio = validRatio || (mode === 'text-to-video' ? '16:9' : 'adaptive');
    const duration = typeof params.duration === 'number' && Number.isFinite(params.duration)
        ? String(Math.min(45, Math.max(2, Math.round(params.duration))))
        : 'auto';

    const payload: Record<string, unknown> = {
        model: HAPPY_WAN_COMFLY_MODEL_ID,
        mode,
        prompt: String(params.prompt || '').trim() || HAPPY_WAN_COMFLY_EMPTY_PROMPT,
        resolution: params.resolution.toLowerCase(),
        aspectRatio,
        duration,
        audio: params.audio !== false,
        returnLastFrame: false,
        outputFormat: 'mp4',
        watermark: Boolean(params.watermark),
    };

    if (mode === 'image-to-video') {
        if (params.framesMode) {
            const start = String(params.startImage || '').trim();
            const end = String(params.endImage || '').trim();
            if (!start) {
                throw new Error(HAPPY_WAN_COMFLY_FRAMES_MISSING_START_ERROR);
            }
            if (end) {
                payload.image = start;
                payload.firstFrameUrl = end;
            } else {
                payload.firstFrameUrl = start;
            }
        } else {
            payload.firstFrameUrl = cleanImages[0];
        }
        return payload;
    }

    if (mode === 'reference-to-video') {
        if (cleanImages.length > 0) payload.imageUrls = cleanImages;
        payload.referenceTaskType = 'reference';
        if (cleanVideos.length === 1) {
            payload.video = cleanVideos[0];
        } else if (cleanVideos.length > 1) {
            payload.video = cleanVideos;
        }
    }

    return payload;
}

/**
 * 构造 Soon OpenRouter POST /openrouter/v1/videos JSON 请求体（alibaba/happywan / alibaba/happywan-prime）。
 * 参考文档：https://soonstudio.ai/model/openrouter/openrouter%252falibaba%252fhappywan
 */
export function buildSoonHappyWanPayload(params: {
    currentModel: string;
    prompt: string;
    resolution: HappyWanComflyResolution;
    duration?: number;
    ratio?: string;
    framesMode: boolean;
    generateAudio?: boolean;
    seed?: number;
    startImage?: string;
    endImage?: string;
    images?: string[];
    videos?: string[];
    audios?: string[];
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        model: resolveSoonHappyWanModelSlug(params.currentModel),
        prompt: String(params.prompt || '').trim() || HAPPY_WAN_COMFLY_EMPTY_PROMPT,
        resolution: params.resolution.toLowerCase(),
    };
    const rawRatio = String(params.ratio || '').trim();
    if (rawRatio && (SOON_HAPPY_WAN_RATIOS as readonly string[]).includes(rawRatio)) {
        payload.aspect_ratio = rawRatio;
    }
    if (typeof params.duration === 'number' && Number.isFinite(params.duration)) {
        payload.duration = Math.min(45, Math.max(2, Math.round(params.duration)));
    }
    if (typeof params.generateAudio === 'boolean') {
        payload.generate_audio = params.generateAudio;
    }
    if (typeof params.seed === 'number' && Number.isInteger(params.seed)) {
        payload.seed = params.seed;
    }

    if (params.framesMode) {
        const start = String(params.startImage || '').trim();
        const end = String(params.endImage || '').trim();
        if (!start) {
            throw new Error(HAPPY_WAN_COMFLY_FRAMES_MISSING_START_ERROR);
        }
        const frames: Record<string, unknown>[] = [
            { type: 'image_url', image_url: { url: start }, frame_type: 'first_frame' },
        ];
        if (end) {
            frames.push({ type: 'image_url', image_url: { url: end }, frame_type: 'last_frame' });
        }
        payload.frame_images = frames;
        return payload;
    }

    const cleanImages = (params.images || []).map((u) => String(u || '').trim()).filter(Boolean).slice(0, SOON_HAPPY_WAN_MAX_IMAGE_URLS);
    const cleanVideos = (params.videos || []).map((u) => String(u || '').trim()).filter(Boolean).slice(0, SOON_HAPPY_WAN_MAX_VIDEO_URLS);
    const cleanAudios = (params.audios || []).map((u) => String(u || '').trim()).filter(Boolean).slice(0, SOON_HAPPY_WAN_MAX_AUDIO_URLS);

    if (cleanImages.length === 1 && cleanVideos.length === 0 && cleanAudios.length === 0) {
        payload.frame_images = [
            { type: 'image_url', image_url: { url: cleanImages[0] }, frame_type: 'first_frame' },
        ];
        return payload;
    }

    const references: Record<string, unknown>[] = [];
    for (const url of cleanImages) references.push({ type: 'image_url', image_url: { url } });
    for (const url of cleanVideos) references.push({ type: 'video_url', video_url: { url } });
    for (const url of cleanAudios) references.push({ type: 'audio_url', audio_url: { url } });
    if (references.length > 0) {
        payload.input_references = references;
    }
    return payload;
}

export type HappyWanComflyRequestPlan = {
    endpoint: string;
    model: string;
    prompt: string;
    resolution: HappyWanComflyResolution;
    duration?: number;
    ratio?: string;
    framesMode: boolean;
    promptExtend: boolean;
    watermark: boolean;
    negativePrompt?: string;
    seed?: number;
};

/** Comfly POST /v1/videos 请求计划（happywan / happywan-prime）；/v2/videos/generations 的模型白名单不含 happywan。 */
export function planHappyWanComflyRequest(params: {
    currentModel: string;
    baseUrl: string;
    prompt: string;
    modelName?: string | null;
    durationUi?: string | number | null;
    resolutionUi?: string | null;
    ratioUi?: string | null;
    settings?: Record<string, unknown> | null;
}): HappyWanComflyRequestPlan | null {
    if (!isHappyWanComflyModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const resolution = normalizeHappyWanComflyResolution(
        params.resolutionUi ?? (settings.resolution as string | undefined),
    );
    const duration = normalizeHappyWanComflyDuration(
        params.durationUi ?? (settings.duration as string | number | undefined),
    );
    const rawNegative = typeof settings.negativePrompt === 'string' ? settings.negativePrompt.trim() : '';
    const rawSeed = settings.seed;
    const seedNum = rawSeed != null && rawSeed !== '' ? Number(rawSeed) : NaN;
    const seed = Number.isInteger(seedNum) && seedNum >= 0 && seedNum <= 2147483647 ? seedNum : undefined;

    return {
        endpoint: `${params.baseUrl.replace(/\/+$/, '')}/v1/videos`,
        model: resolveHappyWanComflyApiModel(params.currentModel, params.modelName),
        prompt: String(params.prompt || '').trim() || HAPPY_WAN_COMFLY_EMPTY_PROMPT,
        resolution,
        duration,
        ratio: String(params.ratioUi ?? (settings.ratio as string | undefined) ?? '').trim() || undefined,
        framesMode: Boolean(settings.veoFramesMode),
        promptExtend: settings.promptExtend !== false,
        watermark: Boolean(settings.wanWatermark ?? settings.watermark),
        negativePrompt: rawNegative || undefined,
        seed,
    };
}

/**
 * 构造 Comfly POST /v1/videos JSON 请求体（文生 / 图生 / 首尾帧）。
 * 字段按 Comfly HappyWan 文档：aspect_ratio、duration（-1 智能时长）、first_frame_url / last_frame_url、image_urls。
 */
export function buildHappyWanComflyPayload(params: {
    model: string;
    prompt: string;
    resolution: HappyWanComflyResolution;
    duration?: number;
    ratio?: string;
    framesMode: boolean;
    promptExtend?: boolean;
    watermark?: boolean;
    negativePrompt?: string;
    seed?: number;
    startImage?: string;
    endImage?: string;
    images?: string[];
}): Record<string, unknown> {
    const rawRatio = String(params.ratio || '').trim();
    const isAutoRatio = !rawRatio || rawRatio.toLowerCase() === 'auto' || rawRatio === '自适应';
    const payload: Record<string, unknown> = {
        model: params.model,
        prompt: String(params.prompt || '').trim() || HAPPY_WAN_COMFLY_EMPTY_PROMPT,
        resolution: params.resolution,
        duration: params.duration ?? -1,
        aspect_ratio: params.framesMode || isAutoRatio ? 'adaptive' : rawRatio,
        watermark: Boolean(params.watermark),
    };

    if (params.framesMode) {
        const start = String(params.startImage || '').trim();
        const end = String(params.endImage || '').trim();
        if (!start) {
            throw new Error(HAPPY_WAN_COMFLY_FRAMES_MISSING_START_ERROR);
        }
        payload.first_frame_url = start;
        if (end) payload.last_frame_url = end;
        return payload;
    }

    const cleanImages = (params.images || []).map((u) => String(u || '').trim()).filter(Boolean);
    if (cleanImages.length === 1) {
        // 单图图生视频：作为首帧
        payload.first_frame_url = cleanImages[0];
    } else if (cleanImages.length > 1) {
        // 多图按参考素材处理，否则 1～2 张图会被推断成首尾帧
        payload.image_urls = cleanImages;
        payload.reference_task_type = 'reference';
    }
    return payload;
}
