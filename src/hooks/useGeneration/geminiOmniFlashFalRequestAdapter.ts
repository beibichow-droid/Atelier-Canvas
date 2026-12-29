import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { getFalPrefix } from '../../utils/falComflyApi';
import {
    GEMINI_OMNI_FLASH_FAL_MAX_REF_VIDEOS,
    apiPathForGeminiOmniFlashFalMode,
    buildGeminiOmniFlashFalDefaultReferencePrompt,
    clampGeminiOmniFlash12FalDuration,
    clampGeminiOmniFlashFalDuration,
    convertGeminiOmniFlashFalPromptTags,
    geminiOmniFlashFalMaxRefImages,
    geminiOmniFlashFalWorkflowNeedsSourceVideo,
    isGeminiOmniFlash12FalModel,
    isGeminiOmniFlashFalModel,
    resolveGeminiOmniFlash12FalUpscaleResolution,
    resolveGeminiOmniFlashFalAspectRatio,
    resolveGeminiOmniFlashFalResolution,
    resolveGeminiOmniFlashFalSubmitMode,
    resolveGeminiOmniFlashFalWorkflowMode,
    type GeminiOmniFlashFalMode,
    type GeminiOmniFlashFalUiMode,
} from '../../utils/geminiOmniFlashFal';

export const GEMINI_OMNI_FLASH_FAL_NEED_SOURCE_VIDEO_ERROR = '编辑视频需要连接一条源视频';
export const GEMINI_OMNI_FLASH_FAL_EXTEND_NEED_VIDEO_ERROR = '延长视频需要连接一条源视频';
export const GEMINI_OMNI_FLASH_FAL_UPSCALE_NEED_VIDEO_ERROR = '超分视频需要连接一条源视频';
export const GEMINI_OMNI_FLASH_FAL_R2V_NEED_REF_ERROR =
    '视频参考需要至少连接 1 张参考图或 1 条参考视频';
export const GEMINI_OMNI_FLASH_FAL_I2V_NEED_FRAME_ERROR = '图生视频需要连接参考图或首帧';
export const GEMINI_OMNI_FLASH_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const GEMINI_OMNI_FLASH_FAL_UNREADABLE_VIDEO_ERROR = '无法读取源视频，请检查连线或重新上传';
export const GEMINI_OMNI_FLASH_FAL_EDIT_DEFAULT_PROMPT =
    'Edit this video. Keep everything else the same.';
export const GEMINI_OMNI_FLASH_FAL_EXTEND_DEFAULT_PROMPT = 'Continue the scene.';

export type GeminiOmniFlashFalRefType = 'image' | 'video';

export type GeminiOmniFlashFalRefBundle = {
    imageRefs: string[];
    videoRefs: string[];
    strip: Array<{ type: GeminiOmniFlashFalRefType }>;
};

export type GeminiOmniFlashFalRequestFlags = {
    workflowMode: GeminiOmniFlashFalUiMode;
    isFramesMode: boolean;
};

export type GeminiOmniFlashFalRequestPlan = {
    workflowMode: GeminiOmniFlashFalUiMode;
    isFramesMode: boolean;
    mode: GeminiOmniFlashFalMode;
    endpoint: string;
    durationSec: number;
    aspectRatio: '16:9' | '9:16';
    resolutionStr: '360p' | '720p' | '1080p' | '4k';
    needsSourceVideo: boolean;
};

/** 常规生产才开首尾帧。不写节点。 */
export function resolveGeminiOmniFlashFalRequestFlags(
    settings?: Record<string, unknown> | null,
    modelId?: string | null,
): GeminiOmniFlashFalRequestFlags {
    const workflowMode = resolveGeminiOmniFlashFalWorkflowMode(settings, modelId);
    return {
        workflowMode,
        isFramesMode: workflowMode === 't2v' && !!settings?.veoFramesMode,
    };
}

type GeminiOmniFlashFalRefMeta = { type?: string };

function classifyGeminiOmniFlashFalRef(
    url: string,
    refMetaByRawUrl?: Map<string, GeminiOmniFlashFalRefMeta>,
): GeminiOmniFlashFalRefType | 'audio' {
    const meta = refMetaByRawUrl?.get(url);
    if (meta?.type === 'video' || isLikelyVideoRefUrl(url)) return 'video';
    if (meta?.type === 'audio') return 'audio';
    return 'image';
}

/**
 * 图/视频条与 prompt 槽位。音频跳过。
 * 条位只跟连线 refImages；meta 补漏的图/视频不进 strip。
 */
export function collectGeminiOmniFlashFalRefs(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, GeminiOmniFlashFalRefMeta>;
}): GeminiOmniFlashFalRefBundle {
    const imageRefs: string[] = [];
    const videoRefs: string[] = [];
    const pushUnique = (arr: string[], u: string) => {
        const t = String(u || '').trim();
        if (!t || arr.includes(t)) return;
        arr.push(t);
    };
    for (const u of params.refImages) {
        const kind = classifyGeminiOmniFlashFalRef(u, params.refMetaByRawUrl);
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

    const strip: Array<{ type: GeminiOmniFlashFalRefType }> = [];
    const seenStrip = new Set<string>();
    const pushStrip = (u: string, type: GeminiOmniFlashFalRefType) => {
        const t = String(u || '').trim();
        if (!t || seenStrip.has(t)) return;
        seenStrip.add(t);
        strip.push({ type });
    };
    for (const u of params.refImages) {
        const kind = classifyGeminiOmniFlashFalRef(u, params.refMetaByRawUrl);
        if (kind === 'video') pushStrip(u, 'video');
        else if (kind === 'audio') continue;
        else pushStrip(u, 'image');
    }

    return { imageRefs, videoRefs, strip };
}

export function sliceGeminiOmniFlashFalR2vRefs(
    imageRefs: string[],
    videoRefs: string[],
    modelId?: string | null,
): { imgSlice: string[]; vidSlice: string[] } {
    return {
        imgSlice: imageRefs.slice(0, geminiOmniFlashFalMaxRefImages(modelId)),
        vidSlice: videoRefs.slice(0, GEMINI_OMNI_FLASH_FAL_MAX_REF_VIDEOS),
    };
}

/**
 * i2v 选待解析起止图。仅帧模式才读尾帧；非帧只用 imageRefs[0]。
 * 不读节点、不上传。不与 MiniMax H3 Max Fal 混用。
 */
export function pickGeminiOmniFlashFalFrameSources(params: {
    mode: GeminiOmniFlashFalMode;
    isFramesMode: boolean;
    startFrame?: string | null;
    endFrame?: string | null;
    imageRefs: string[];
}): { startSource?: string; endSource?: string } {
    if (params.mode !== 'i2v') return {};
    const startSource = params.isFramesMode
        ? params.startFrame || params.imageRefs[0]
        : params.imageRefs[0];
    if (!startSource) return {};
    const endSource = params.isFramesMode ? params.endFrame || undefined : undefined;
    return { startSource, endSource: endSource || undefined };
}

/** Fal 路径与工作流。不写节点、不走 generate()。 */
export function planGeminiOmniFlashFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    imageCount: number;
    hasStart: boolean;
    hasEnd: boolean;
}): GeminiOmniFlashFalRequestPlan | null {
    if (!isGeminiOmniFlashFalModel(params.currentModel)) return null;
    const workflowMode = resolveGeminiOmniFlashFalWorkflowMode(params.settings, params.currentModel);
    const isFramesMode = workflowMode === 't2v' && !!params.settings?.veoFramesMode;
    const mode = resolveGeminiOmniFlashFalSubmitMode(workflowMode, {
        imageCount: params.imageCount,
        framesMode: isFramesMode,
        hasStart: params.hasStart,
        hasEnd: params.hasEnd,
    });
    const v12 = isGeminiOmniFlash12FalModel(params.currentModel);
    const parsedDuration = parseInt(String(params.durationNum), 10);
    return {
        workflowMode,
        isFramesMode,
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForGeminiOmniFlashFalMode(mode, params.currentModel)}`,
        durationSec: v12
            ? clampGeminiOmniFlash12FalDuration(parsedDuration, {
                  mode,
                  hasEndImage: mode === 'i2v' && params.hasEnd,
              })
            : clampGeminiOmniFlashFalDuration(parsedDuration),
        aspectRatio: resolveGeminiOmniFlashFalAspectRatio(params.ratio),
        resolutionStr:
            mode === 'upscale'
                ? resolveGeminiOmniFlash12FalUpscaleResolution(
                      String(params.settings?.resolution || '1080p'),
                  )
                : resolveGeminiOmniFlashFalResolution(String(params.settings?.resolution || '720p')),
        needsSourceVideo: geminiOmniFlashFalWorkflowNeedsSourceVideo(mode),
    };
}

export function resolveGeminiOmniFlashFalSubmitPrompt(
    prompt: string,
    strip: Array<{ type: GeminiOmniFlashFalRefType }>,
): string {
    return convertGeminiOmniFlashFalPromptTags(prompt || '', strip);
}

/**
 * 仅组 Fal JSON。首帧 / 源视频读取失败写回仍由装配层处理。
 * edit 不带 aspect_ratio / duration；extend 不带 aspect_ratio；upscale 只有视频和分辨率。
 */
export function buildGeminiOmniFlashFalVideoPayload(params: {
    prompt: string;
    resolutionStr: string;
    mode: GeminiOmniFlashFalMode;
    aspectRatio: string;
    durationSec: number;
    imageUrl?: string;
    endImageUrl?: string;
    imageUrls?: string[];
    referenceVideoUrls?: string[];
    videoUrl?: string;
}): Record<string, unknown> {
    const trimmed = String(params.prompt || '').trim();
    if (params.mode === 'upscale') {
        const upscalePayload: Record<string, unknown> = {
            resolution: params.resolutionStr,
        };
        if (params.videoUrl) upscalePayload.video_url = params.videoUrl;
        return upscalePayload;
    }
    const falPayload: Record<string, unknown> = {
        prompt:
            params.mode === 'edit' && !trimmed
                ? GEMINI_OMNI_FLASH_FAL_EDIT_DEFAULT_PROMPT
                : params.mode === 'extend' && !trimmed
                  ? GEMINI_OMNI_FLASH_FAL_EXTEND_DEFAULT_PROMPT
                  : trimmed || ' ',
        resolution: params.resolutionStr,
    };
    if (params.mode === 'extend') {
        falPayload.duration = params.durationSec;
    } else if (params.mode !== 'edit') {
        falPayload.aspect_ratio = params.aspectRatio;
        falPayload.duration = params.durationSec;
    }
    if (params.imageUrl) falPayload.image_url = params.imageUrl;
    if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    if (params.imageUrls?.length) falPayload.image_urls = params.imageUrls;
    if (params.referenceVideoUrls?.length) {
        falPayload.reference_video_urls = params.referenceVideoUrls;
    }
    if (params.videoUrl) falPayload.video_url = params.videoUrl;
    return falPayload;
}

/** r2v 无 IMAGE/VIDEO_REF 标签时补默认引用前缀。 */
export function applyGeminiOmniFlashFalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (/<(?:IMAGE|VIDEO)_REF_\d+>/.test(taggedPrompt)) return falPayload;
    const prefix = buildGeminiOmniFlashFalDefaultReferencePrompt(imageCount, videoCount);
    falPayload.prompt = prefix
        ? `${prefix}${taggedPrompt}`.trim() || ' '
        : taggedPrompt.trim() || ' ';
    return falPayload;
}
