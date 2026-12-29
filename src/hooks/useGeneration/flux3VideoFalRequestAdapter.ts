import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { getFalPrefix } from '../../utils/falComflyApi';
import {
    FLUX_3_FAL_DEFAULT_SAFETY_TOLERANCE,
    FLUX_3_FAL_MAX_KEYFRAMES,
    apiPathForFlux3FalMode,
    buildFlux3FalKeyframes,
    flux3FalWorkflowNeedsSourceVideo,
    isFlux3VideoFalModel,
    resolveFlux3FalApiAspectRatio,
    resolveFlux3FalDuration,
    resolveFlux3FalGenerateAudio,
    resolveFlux3FalResolution,
    resolveFlux3FalSubmitMode,
    resolveFlux3FalWorkflowMode,
    type Flux3FalMode,
    type Flux3FalUiMode,
} from '../../utils/flux3VideoFal';

export const FLUX_3_FAL_EDIT_NEED_VIDEO_ERROR =
    '编辑视频需要连接一条源视频（MP4，15 秒 / 50MB 内）';
export const FLUX_3_FAL_EXTEND_NEED_VIDEO_ERROR =
    '延长视频需要连接一条源视频（MP4，15 秒 / 50MB 内）';
export const FLUX_3_FAL_I2V_NEED_FRAME_ERROR = '图生视频需要连接参考图或首帧';
export const FLUX_3_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const FLUX_3_FAL_FLF_NEED_FRAMES_ERROR = '首尾帧需要连接首帧和尾帧';
export const FLUX_3_FAL_UNREADABLE_FLF_ERROR = '无法读取首帧或尾帧，请检查连线或重新上传图片';
export const FLUX_3_FAL_KEYFRAMES_MIN_ERROR = '关键帧模式至少需要 2 张参考图';
export const FLUX_3_FAL_UNREADABLE_VIDEO_ERROR = '无法读取源视频，请检查连线或重新上传';
export const FLUX_3_FAL_EDIT_DEFAULT_PROMPT = 'Edit this video. Keep everything else the same.';
export const FLUX_3_FAL_EXTEND_DEFAULT_PROMPT =
    'The camera keeps tracking as the subject continues the same action.';

export type Flux3FalRefBundle = {
    imageRefs: string[];
    videoRefs: string[];
};

export type Flux3FalRequestFlags = {
    workflowMode: Flux3FalUiMode;
    isFramesMode: boolean;
};

export type Flux3FalRequestPlan = {
    workflowMode: Flux3FalUiMode;
    isFramesMode: boolean;
    mode: Flux3FalMode;
    endpoint: string;
    durationValue: number | 'auto';
    aspectRatio: string;
    resolutionStr: '720p' | '1080p';
    generateAudio: boolean;
    needsSourceVideo: boolean;
};

/** 常规生产才开首尾帧。不写节点。 */
export function resolveFlux3FalRequestFlags(
    settings?: Record<string, unknown> | null,
): Flux3FalRequestFlags {
    const workflowMode = resolveFlux3FalWorkflowMode(settings);
    return {
        workflowMode,
        isFramesMode: workflowMode === 't2v' && !!settings?.veoFramesMode,
    };
}

type Flux3FalRefMeta = { type?: string };

/**
 * 图/视频条。音频跳过。meta 只补漏，不改连线顺序。
 */
export function collectFlux3FalRefs(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, Flux3FalRefMeta>;
}): Flux3FalRefBundle {
    const imageRefs: string[] = [];
    const videoRefs: string[] = [];
    const pushUnique = (arr: string[], u: string) => {
        const t = String(u || '').trim();
        if (!t || arr.includes(t)) return;
        arr.push(t);
    };
    for (const u of params.refImages) {
        const meta = params.refMetaByRawUrl?.get(u);
        if (meta?.type === 'video' || isLikelyVideoRefUrl(u)) pushUnique(videoRefs, u);
        else if (meta?.type === 'audio') continue;
        else pushUnique(imageRefs, u);
    }
    if (params.refMetaByRawUrl) {
        for (const [rawUrl, meta] of params.refMetaByRawUrl) {
            if (meta.type === 'video') pushUnique(videoRefs, rawUrl);
            else if (meta.type === 'image') pushUnique(imageRefs, rawUrl);
        }
    }
    return { imageRefs, videoRefs };
}

export function sliceFlux3FalKeyframeImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, FLUX_3_FAL_MAX_KEYFRAMES);
}

/**
 * i2v 只选首帧（帧模式也不带尾帧）；flf 双帧，可回退条图第 1/2 张。
 * 不读节点、不上传。不与 Kling Native 4K Fal 混用。
 */
export function pickFlux3FalFrameSources(params: {
    mode: Flux3FalMode;
    isFramesMode: boolean;
    startFrame?: string | null;
    endFrame?: string | null;
    imageRefs: string[];
}): { startSource?: string; endSource?: string } {
    if (params.mode === 'i2v') {
        const startSource = params.isFramesMode
            ? params.startFrame || params.imageRefs[0]
            : params.imageRefs[0];
        return startSource ? { startSource } : {};
    }
    if (params.mode === 'flf') {
        const startSource = params.startFrame || params.imageRefs[0];
        const endSource = params.endFrame || params.imageRefs[1];
        return {
            startSource: startSource || undefined,
            endSource: endSource || undefined,
        };
    }
    return {};
}

export function resolveFlux3FalSourceVideoError(mode: Flux3FalMode): string {
    return mode === 'edit' ? FLUX_3_FAL_EDIT_NEED_VIDEO_ERROR : FLUX_3_FAL_EXTEND_NEED_VIDEO_ERROR;
}

/** Fal 路径与工作流。不写节点、不走 generate()。不并 Grok 1.5 / Kling Native 4k。 */
export function planFlux3FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    imageCount: number;
    hasStart: boolean;
    hasEnd: boolean;
}): Flux3FalRequestPlan | null {
    if (!isFlux3VideoFalModel(params.currentModel)) return null;
    const workflowMode = resolveFlux3FalWorkflowMode(params.settings);
    const isFramesMode = workflowMode === 't2v' && !!params.settings?.veoFramesMode;
    const mode = resolveFlux3FalSubmitMode(workflowMode, {
        imageCount: params.imageCount,
        framesMode: isFramesMode,
        hasStart: params.hasStart,
        hasEnd: params.hasEnd,
    });
    return {
        workflowMode,
        isFramesMode,
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForFlux3FalMode(mode)}`,
        durationValue: resolveFlux3FalDuration(
            String(params.settings?.duration || params.durationNum),
            mode,
        ),
        aspectRatio: resolveFlux3FalApiAspectRatio(params.ratio),
        resolutionStr: resolveFlux3FalResolution(String(params.settings?.resolution || '720p')),
        generateAudio: resolveFlux3FalGenerateAudio(params.settings),
        needsSourceVideo: flux3FalWorkflowNeedsSourceVideo(mode),
    };
}

/**
 * 仅组 Fal JSON。首帧 / 源视频读取失败写回仍由装配层处理。
 * edit 不带画幅/时长/音频；空提示词用默认剪辑句。
 */
export function buildFlux3FalVideoPayload(params: {
    prompt: string;
    mode: Flux3FalMode;
    durationValue: number | 'auto';
    aspectRatio: string;
    resolutionStr: string;
    generateAudio: boolean;
    imageUrl?: string;
    startImageUrl?: string;
    endImageUrl?: string;
    hostedImageUrls?: string[];
    videoUrl?: string;
}): Record<string, unknown> {
    const trimmed = String(params.prompt || '').trim();
    const falPayload: Record<string, unknown> = {
        prompt:
            trimmed ||
            (params.mode === 'edit'
                ? FLUX_3_FAL_EDIT_DEFAULT_PROMPT
                : params.mode === 'extend'
                  ? FLUX_3_FAL_EXTEND_DEFAULT_PROMPT
                  : ' '),
        safety_tolerance: FLUX_3_FAL_DEFAULT_SAFETY_TOLERANCE,
    };
    if (params.mode !== 'edit') {
        falPayload.aspect_ratio = params.aspectRatio;
        falPayload.resolution = params.resolutionStr;
        falPayload.duration = params.durationValue;
        falPayload.generate_audio = params.generateAudio;
    }
    if (params.imageUrl) falPayload.image_url = params.imageUrl;
    if (params.startImageUrl) falPayload.start_image_url = params.startImageUrl;
    if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    if (params.mode === 'keyframes' && params.hostedImageUrls) {
        const durationSec =
            typeof params.durationValue === 'number' ? params.durationValue : 5;
        falPayload.keyframes = buildFlux3FalKeyframes(params.hostedImageUrls, durationSec);
    }
    if (params.videoUrl) falPayload.video_url = params.videoUrl;
    return falPayload;
}
