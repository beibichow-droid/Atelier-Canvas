import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { getFalPrefix } from '../../utils/falComflyApi';
import {
    KLING_V4_FAL_MAX_EDIT_IMAGES,
    KLING_V4_FAL_MAX_REF_IMAGES,
    KLING_V4_FAL_MAX_REF_VIDEOS,
    apiPathForKlingV4FalMode,
    buildKlingV4FalDefaultReferencePrompt,
    convertKlingV4FalPromptTags,
    isKlingV4FalModel,
    klingV4FalWorkflowNeedsSourceVideo,
    resolveKlingV4FalAspectRatio,
    resolveKlingV4FalDuration,
    resolveKlingV4FalResolution,
    resolveKlingV4FalSubmitMode,
    resolveKlingV4FalWorkflowMode,
    type KlingV4FalMode,
    type KlingV4FalRefType,
    type KlingV4FalResolution,
} from '../../utils/klingV4Fal';

export const KLING_V4_FAL_EMPTY_PROMPT = '生成视频';
export const KLING_V4_FAL_EDIT_DEFAULT_PROMPT =
    '@Video1 Edit this video. Keep everything else the same.';
export const KLING_V4_FAL_I2V_NEED_IMAGE_ERROR = '图生视频需要连接一张首帧图';
export const KLING_V4_FAL_R2V_NEED_REF_ERROR = '参考生视频需要至少连接 1 张参考图或 1 条参考视频';
export const KLING_V4_FAL_EDIT_NEED_VIDEO_ERROR = '视频编辑需要连接一条源视频';
export const KLING_V4_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const KLING_V4_FAL_UNREADABLE_VIDEO_ERROR = '无法读取源视频，请检查连线或重新上传';

export type KlingV4FalRefBundle = {
    imageRefs: string[];
    videoRefs: string[];
    strip: Array<{ type: KlingV4FalRefType }>;
};

export type KlingV4FalRequestPlan = {
    mode: KlingV4FalMode;
    endpoint: string;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: KlingV4FalResolution;
    needsSourceVideo: boolean;
};

type KlingV4FalRefMeta = { type?: string };

function classifyKlingV4FalRef(
    url: string,
    refMetaByRawUrl?: Map<string, KlingV4FalRefMeta>,
): KlingV4FalRefType | 'audio' {
    const meta = refMetaByRawUrl?.get(url);
    if (meta?.type === 'video' || isLikelyVideoRefUrl(url)) return 'video';
    if (meta?.type === 'audio') return 'audio';
    return 'image';
}

/** 图/视频条与 prompt 槽位。音频跳过。条位只跟连线 refImages。 */
export function collectKlingV4FalRefs(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, KlingV4FalRefMeta>;
}): KlingV4FalRefBundle {
    const imageRefs: string[] = [];
    const videoRefs: string[] = [];
    const pushUnique = (arr: string[], u: string) => {
        const t = String(u || '').trim();
        if (!t || arr.includes(t)) return;
        arr.push(t);
    };
    for (const u of params.refImages) {
        const kind = classifyKlingV4FalRef(u, params.refMetaByRawUrl);
        if (kind === 'video') pushUnique(videoRefs, u);
        else if (kind === 'audio') continue;
        else pushUnique(imageRefs, u);
    }
    if (params.refMetaByRawUrl) {
        for (const [rawUrl, meta] of params.refMetaByRawUrl) {
            if (meta.type === 'video') pushUnique(videoRefs, rawUrl);
            else if (meta.type === 'image') pushUnique(imageRefs, rawUrl);
        }
    }

    const strip: Array<{ type: KlingV4FalRefType }> = [];
    const seenStrip = new Set<string>();
    const pushStrip = (u: string, type: KlingV4FalRefType) => {
        const t = String(u || '').trim();
        if (!t || seenStrip.has(t)) return;
        seenStrip.add(t);
        strip.push({ type });
    };
    for (const u of params.refImages) {
        const kind = classifyKlingV4FalRef(u, params.refMetaByRawUrl);
        if (kind === 'video') pushStrip(u, 'video');
        else if (kind === 'audio') continue;
        else pushStrip(u, 'image');
    }
    return { imageRefs, videoRefs, strip };
}

export function sliceKlingV4FalR2vImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, KLING_V4_FAL_MAX_REF_IMAGES);
}

export function sliceKlingV4FalR2vVideos(videoRefs: string[]): string[] {
    return videoRefs.slice(0, KLING_V4_FAL_MAX_REF_VIDEOS);
}

export function sliceKlingV4FalEditImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, KLING_V4_FAL_MAX_EDIT_IMAGES);
}

/** Fal 路径与夹取。不写节点。常规生产按连线图数选端点。 */
export function planKlingV4FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    resolution?: string;
    imageCount?: number;
}): KlingV4FalRequestPlan | null {
    if (!isKlingV4FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const workflow = resolveKlingV4FalWorkflowMode(settings);
    const mode = resolveKlingV4FalSubmitMode(workflow, params.imageCount ?? 0);
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForKlingV4FalMode(mode)}`,
        durationSec: resolveKlingV4FalDuration(String(settings.duration || params.durationNum)),
        aspectRatio: resolveKlingV4FalAspectRatio(params.ratio, mode),
        resolutionStr: resolveKlingV4FalResolution(params.resolution ?? String(settings.resolution || '')),
        needsSourceVideo: klingV4FalWorkflowNeedsSourceVideo(mode),
    };
}

export function resolveKlingV4FalSubmitPrompt(params: {
    prompt: string;
    strip: Array<{ type: KlingV4FalRefType }>;
    mode: KlingV4FalMode;
}): string {
    return convertKlingV4FalPromptTags(params.prompt || '', params.strip, params.mode);
}

/**
 * 仅组 Fal JSON。图生用 start_image_url，不传 aspect_ratio。
 * 视频编辑传 duration / resolution / video_url，不传 aspect_ratio。
 */
export function buildKlingV4FalPayload(params: {
    prompt: string;
    mode: KlingV4FalMode;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: KlingV4FalResolution;
    imageUrl?: string;
    imageUrls?: string[];
    videoUrls?: string[];
    videoUrl?: string;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        resolution: params.resolutionStr,
        duration: params.durationSec,
    };
    if (params.mode === 't2v' || params.mode === 'r2v') {
        falPayload.aspect_ratio = params.aspectRatio;
    }
    const prompt = String(params.prompt || '').trim();
    if (params.mode === 't2v') {
        falPayload.prompt = prompt || KLING_V4_FAL_EMPTY_PROMPT;
    } else if (params.mode === 'i2v') {
        // 文档：prompt 可省略，省略时无文本引导直接动起来
        if (prompt) falPayload.prompt = prompt;
        if (params.imageUrl) falPayload.start_image_url = params.imageUrl;
    } else if (params.mode === 'r2v') {
        falPayload.prompt = prompt || KLING_V4_FAL_EMPTY_PROMPT;
        const images = (params.imageUrls || []).slice(0, KLING_V4_FAL_MAX_REF_IMAGES);
        const videos = (params.videoUrls || []).slice(0, KLING_V4_FAL_MAX_REF_VIDEOS);
        if (images.length) falPayload.image_urls = images;
        if (videos.length) falPayload.video_urls = videos;
    } else {
        falPayload.prompt = prompt || KLING_V4_FAL_EDIT_DEFAULT_PROMPT;
        if (params.videoUrl) falPayload.video_url = params.videoUrl;
        const images = (params.imageUrls || []).slice(0, KLING_V4_FAL_MAX_EDIT_IMAGES);
        if (images.length) falPayload.image_urls = images;
    }
    return falPayload;
}

export function applyKlingV4FalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
): Record<string, unknown> {
    let text = String(falPayload.prompt || '').trim();
    if (!/@Image\d+/i.test(text) && !/@Video\d+/i.test(text)) {
        const prefix = buildKlingV4FalDefaultReferencePrompt(imageCount, videoCount);
        text = prefix ? `${prefix}${text}`.trim() : text;
    }
    const body = text.replace(/@(?:Video|Image)\d+/gi, '').trim();
    if (!body) {
        const prefix = buildKlingV4FalDefaultReferencePrompt(imageCount, videoCount);
        text = `${prefix}${KLING_V4_FAL_EMPTY_PROMPT}`.trim();
    }
    falPayload.prompt = text || KLING_V4_FAL_EMPTY_PROMPT;
    return falPayload;
}

export function applyKlingV4FalEditDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
): Record<string, unknown> {
    let text = String(falPayload.prompt || '').trim();
    if (!/@Video\d+/i.test(text) && !/@Image\d+/i.test(text)) {
        const prefix = buildKlingV4FalDefaultReferencePrompt(imageCount, 1);
        text = prefix ? `${prefix}${text}`.trim() : text;
    }
    if (!/@Video\d+/i.test(text)) text = `@Video1 ${text}`.trim();
    if (imageCount > 0 && !/@Image\d+/i.test(text)) {
        const images = buildKlingV4FalDefaultReferencePrompt(imageCount, 0).trim();
        text = text.replace(/@Video1/i, `@Video1 ${images}`);
    }
    const body = text.replace(/@(?:Video|Image)\d+/gi, '').trim();
    if (!body) {
        const prefix = buildKlingV4FalDefaultReferencePrompt(imageCount, 1);
        text = `${prefix}Edit this video. Keep everything else the same.`.trim();
    }
    falPayload.prompt = text || KLING_V4_FAL_EDIT_DEFAULT_PROMPT;
    return falPayload;
}
