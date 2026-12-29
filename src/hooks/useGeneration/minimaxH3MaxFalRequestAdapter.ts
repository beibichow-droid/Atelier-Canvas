import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { isLikelyAudioReferenceUrl } from '../../utils/connectedReferenceStripUtils';
import { getFalPrefix } from '../../utils/falComflyApi';
import {
    MINIMAX_H3_MAX_FAL_MAX_REF_FILES,
    apiPathForMiniMaxH3MaxFal,
    buildMiniMaxH3MaxFalDefaultReferencePrompt,
    convertMiniMaxH3MaxFalPromptTags,
    isMiniMaxH3MaxFalCameraEnabled,
    isMiniMaxH3MaxFalLipSyncEnabled,
    isMiniMaxH3MaxFalModel,
    isMiniMaxH3MaxFalReframeEnabled,
    isMiniMaxH3MaxFalTurboEnabled,
    mapMiniMaxH3MaxFalReframeResolution,
    miniMaxH3MaxFalPromptHasReferenceLabels,
    resolveMiniMaxH3MaxFalAspectRatio,
    resolveMiniMaxH3MaxFalCameraPrompt,
    resolveMiniMaxH3MaxFalDuration,
    resolveMiniMaxH3MaxFalMode,
    resolveMiniMaxH3MaxFalPromptExpansion,
    resolveMiniMaxH3MaxFalResolution,
    type MiniMaxH3MaxFalMode,
    type MiniMaxH3MaxFalPromptExpansion,
    type MiniMaxH3MaxFalRefType,
    type MiniMaxH3MaxFalResolution,
} from '../../utils/minimaxH3MaxFal';

export const MINIMAX_H3_MAX_FAL_AUDIO_ONLY_ERROR =
    '音频不能作为唯一参考，请同时连接至少一张参考图或一条参考视频';
export const MINIMAX_H3_MAX_FAL_CAMERA_NEED_IMAGE_ERROR = '相机控制需要连接一张参考图作为首帧';
export const MINIMAX_H3_MAX_FAL_LIPSYNC_NEED_IMAGE_ERROR = '口型同步需要连接一张参考图';
export const MINIMAX_H3_MAX_FAL_LIPSYNC_NEED_AUDIO_ERROR = '口型同步需要连接一段音频（至少 5 秒）';
export const MINIMAX_H3_MAX_FAL_REFRAME_NEED_VIDEO_ERROR = '画幅扩展需要连接一条源视频';
export const MINIMAX_H3_MAX_FAL_I2V_NEED_IMAGE_ERROR = '图生视频需要连接参考图或首帧';
export const MINIMAX_H3_MAX_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const MINIMAX_H3_MAX_FAL_R2V_NEED_REF_ERROR =
    '全能参考需要至少连接一张参考图、一条参考视频或一段参考音频';

export type MiniMaxH3MaxFalRequestFlags = {
    turbo: boolean;
    camera: boolean;
    lipsync: boolean;
    reframe: boolean;
    isFramesMode: boolean;
};

export type MiniMaxH3MaxFalOmniItem = {
    url: string;
    type: MiniMaxH3MaxFalRefType;
};

export type MiniMaxH3MaxFalOmniBundle = {
    imageRefs: string[];
    videoRefs: string[];
    audioRefs: string[];
    strip: Array<{ type: MiniMaxH3MaxFalRefType }>;
};

export type MiniMaxH3MaxFalRequestPlan = {
    mode: MiniMaxH3MaxFalMode;
    endpoint: string;
    durationSec: number;
    resolutionStr: MiniMaxH3MaxFalResolution;
    expansion: MiniMaxH3MaxFalPromptExpansion;
};

type MiniMaxH3MaxFalRefMeta = { type?: string };

/** Turbo / 相机 / 口型同步 / 画幅扩展 / 首尾帧互斥。导演会话不走这里。 */
export function resolveMiniMaxH3MaxFalRequestFlags(
    settings: Record<string, unknown> | undefined | null,
): MiniMaxH3MaxFalRequestFlags {
    const turbo = isMiniMaxH3MaxFalTurboEnabled(settings);
    const camera = isMiniMaxH3MaxFalCameraEnabled(settings);
    const lipsync = isMiniMaxH3MaxFalLipSyncEnabled(settings);
    const reframe = isMiniMaxH3MaxFalReframeEnabled(settings);
    return {
        turbo,
        camera,
        lipsync,
        reframe,
        isFramesMode: !turbo && !camera && !lipsync && !reframe && !!settings?.veoFramesMode,
    };
}

function classifyMiniMaxH3MaxFalOmni(
    url: string,
    refMetaByRawUrl?: Map<string, MiniMaxH3MaxFalRefMeta>,
): MiniMaxH3MaxFalRefType {
    const meta = refMetaByRawUrl?.get(url);
    if (meta?.type === 'video' || isLikelyVideoRefUrl(url)) return 'video';
    if (meta?.type === 'audio' || isLikelyAudioReferenceUrl(url)) return 'audio';
    return 'image';
}

/**
 * 按模式收集全能参考条。首尾帧模式不收条（走 veo_start / veo_end）。
 * 不读节点、不上传。
 */
export function collectMiniMaxH3MaxFalOmniRefs(params: {
    isFramesMode: boolean;
    turbo: boolean;
    camera: boolean;
    lipsync?: boolean;
    reframe?: boolean;
    refImages: string[];
    refMetaByRawUrl?: Map<string, MiniMaxH3MaxFalRefMeta>;
    videoPortRef?: string | null;
    audioPortRef?: string | null;
}): MiniMaxH3MaxFalOmniBundle {
    const orderedOmni: MiniMaxH3MaxFalOmniItem[] = [];
    const seenOmni = new Set<string>();
    const pushOmni = (u: string, type?: MiniMaxH3MaxFalRefType) => {
        const t = String(u || '').trim();
        if (!t || seenOmni.has(t)) return;
        seenOmni.add(t);
        orderedOmni.push({
            url: t,
            type: type || classifyMiniMaxH3MaxFalOmni(t, params.refMetaByRawUrl),
        });
    };

    const reframeActive = Boolean(params.reframe) && !params.camera && !params.lipsync;
    if (!params.isFramesMode && reframeActive) {
        for (const u of params.refImages) {
            if (classifyMiniMaxH3MaxFalOmni(u, params.refMetaByRawUrl) === 'video') pushOmni(u, 'video');
        }
        if (params.videoPortRef) pushOmni(params.videoPortRef, 'video');
        if (params.refMetaByRawUrl) {
            for (const [rawUrl, meta] of params.refMetaByRawUrl) {
                if (seenOmni.has(rawUrl)) continue;
                if (meta.type === 'video') pushOmni(rawUrl, 'video');
            }
        }
    } else if (!params.isFramesMode && (params.turbo || params.camera || params.lipsync)) {
        for (const u of params.refImages) {
            const type = classifyMiniMaxH3MaxFalOmni(u, params.refMetaByRawUrl);
            if (type === 'image') pushOmni(u, 'image');
            else if (params.lipsync && type === 'audio') pushOmni(u, 'audio');
        }
        if (params.lipsync && params.audioPortRef) pushOmni(params.audioPortRef, 'audio');
        if (params.refMetaByRawUrl) {
            for (const [rawUrl, meta] of params.refMetaByRawUrl) {
                if (seenOmni.has(rawUrl)) continue;
                if (meta.type === 'image') pushOmni(rawUrl, 'image');
                else if (params.lipsync && meta.type === 'audio') pushOmni(rawUrl, 'audio');
            }
        }
    } else if (!params.isFramesMode && !params.turbo && !params.camera && !params.lipsync && !reframeActive) {
        for (const u of params.refImages) pushOmni(u);
        if (params.videoPortRef) pushOmni(params.videoPortRef, 'video');
        if (params.audioPortRef) pushOmni(params.audioPortRef, 'audio');
        if (params.refMetaByRawUrl) {
            for (const [rawUrl, meta] of params.refMetaByRawUrl) {
                if (seenOmni.has(rawUrl)) continue;
                if (meta.type === 'video') pushOmni(rawUrl, 'video');
                else if (meta.type === 'audio') pushOmni(rawUrl, 'audio');
                else if (meta.type === 'image') pushOmni(rawUrl, 'image');
            }
        }
    }

    const clampedOmni = orderedOmni.slice(0, MINIMAX_H3_MAX_FAL_MAX_REF_FILES);
    return {
        imageRefs: clampedOmni.filter((x) => x.type === 'image').map((x) => x.url),
        videoRefs: clampedOmni.filter((x) => x.type === 'video').map((x) => x.url),
        audioRefs: clampedOmni.filter((x) => x.type === 'audio').map((x) => x.url),
        strip: clampedOmni.map((x) => ({ type: x.type })),
    };
}

/** Fal 路径与夹取。不写节点、不走 generate()。导演模式由装配层提前 return。 */
export function planMiniMaxH3MaxFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    turbo: boolean;
    camera: boolean;
    lipsync?: boolean;
    reframe?: boolean;
    isFramesMode: boolean;
    hasStart: boolean;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    hasReferenceImage: boolean;
    durationSetting: string;
    resolution: string;
    promptExpansionMode?: string;
}): MiniMaxH3MaxFalRequestPlan | null {
    if (!isMiniMaxH3MaxFalModel(params.currentModel)) return null;
    const mode = resolveMiniMaxH3MaxFalMode({
        veoFramesMode: params.isFramesMode,
        hasStartFrame: params.hasStart,
        hasReferenceImage: params.hasReferenceImage,
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
        turbo: params.turbo,
        camera: params.camera,
        lipsync: params.lipsync,
        reframe: params.reframe,
    });
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForMiniMaxH3MaxFal(mode)}`,
        durationSec: resolveMiniMaxH3MaxFalDuration(params.durationSetting),
        resolutionStr: resolveMiniMaxH3MaxFalResolution(params.resolution, mode),
        expansion: resolveMiniMaxH3MaxFalPromptExpansion(params.promptExpansionMode),
    };
}

export function resolveMiniMaxH3MaxFalSubmitPrompt(params: {
    prompt: string;
    mode: MiniMaxH3MaxFalMode;
    strip: Array<{ type: MiniMaxH3MaxFalRefType }>;
}): string {
    if (
        params.mode === 'turbo' ||
        params.mode === 'turbo-i2v' ||
        params.mode === 'lipsync' ||
        params.mode === 'reframe'
    ) {
        return String(params.prompt || '');
    }
    if (params.mode === 'camera') {
        return resolveMiniMaxH3MaxFalCameraPrompt(params.prompt);
    }
    return convertMiniMaxH3MaxFalPromptTags(params.prompt || '', params.strip);
}

/**
 * 仅组 Fal JSON。首帧 / 全能素材读取失败写回仍由装配层处理。
 * t2v / r2v / turbo 带 aspect_ratio；图生、相机控制与口型同步不带。
 * 口型同步只发 image_url + audio_url，时长跟随音频。
 * 画幅扩展只发 video_url + aspect_ratio + resolution，时长与音频跟随源视频。
 */
export function buildMiniMaxH3MaxFalVideoPayload(params: {
    prompt: string;
    ratio: string;
    durationSec: number;
    resolutionStr: MiniMaxH3MaxFalResolution;
    expansion: MiniMaxH3MaxFalPromptExpansion;
    mode: MiniMaxH3MaxFalMode;
    imageUrl?: string;
    endImageUrl?: string;
    audioUrl?: string;
    videoUrl?: string;
    enableTranscription?: boolean;
    cameraTrajectory?: unknown;
    referenceImageUrls?: string[];
    referenceVideoUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    if (params.mode === 'reframe') {
        const prompt = (params.prompt || '').trim();
        const payload: Record<string, unknown> = {
            video_url: params.videoUrl,
            aspect_ratio: resolveMiniMaxH3MaxFalAspectRatio(params.ratio, 'reframe'),
            resolution: mapMiniMaxH3MaxFalReframeResolution(params.resolutionStr),
            enable_safety_checker: true,
        };
        if (prompt) payload.prompt = prompt;
        return payload;
    }
    if (params.mode === 'lipsync') {
        return {
            image_url: params.imageUrl,
            audio_url: params.audioUrl,
            resolution: params.resolutionStr,
            enable_transcription: params.enableTranscription !== false,
            enable_safety_checker: true,
        };
    }
    const falPayload: Record<string, unknown> = {
        prompt: (params.prompt || '').trim() || ' ',
        duration: params.durationSec,
        resolution: params.resolutionStr,
        prompt_expansion_mode: params.expansion,
        enable_safety_checker: true,
    };
    if (params.mode === 't2v' || params.mode === 'r2v' || params.mode === 'turbo') {
        falPayload.aspect_ratio = resolveMiniMaxH3MaxFalAspectRatio(
            params.ratio,
            params.mode === 'turbo' ? 't2v' : params.mode,
        );
    }
    if (params.imageUrl) falPayload.image_url = params.imageUrl;
    if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    if (params.cameraTrajectory) falPayload.camera_trajectory = params.cameraTrajectory;
    if (params.referenceImageUrls?.length) {
        falPayload.reference_image_urls = params.referenceImageUrls;
    }
    if (params.referenceVideoUrls?.length) {
        falPayload.reference_video_urls = params.referenceVideoUrls;
    }
    if (params.referenceAudioUrls?.length) {
        falPayload.reference_audio_urls = params.referenceAudioUrls;
    }
    return falPayload;
}

/**
 * i2v / turbo-i2v / camera 选待解析起止图。帧口优先；turbo 第二张可作尾帧。
 * camera 不选尾帧。不读节点、不上传。不与全能条混用。
 */
export function pickMiniMaxH3MaxFalFrameSources(params: {
    mode: MiniMaxH3MaxFalMode;
    startFrame?: string | null;
    endFrame?: string | null;
    imageRefs: string[];
    refImages: string[];
}): { startSource?: string; endSource?: string } {
    if (
        params.mode !== 'i2v' &&
        params.mode !== 'turbo-i2v' &&
        params.mode !== 'camera' &&
        params.mode !== 'lipsync'
    ) {
        return {};
    }
    const startSource = params.startFrame || params.imageRefs[0] || params.refImages[0] || undefined;
    if (!startSource) return {};
    if (params.mode === 'camera' || params.mode === 'lipsync') return { startSource };
    const endSource =
        params.endFrame ||
        (params.mode === 'turbo-i2v' && params.imageRefs.length >= 2 ? params.imageRefs[1] : undefined);
    return { startSource, endSource: endSource || undefined };
}

/** r2v 无 Image/Video/Audio 标签时补默认引用前缀。 */
export function applyMiniMaxH3MaxFalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
    audioCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (miniMaxH3MaxFalPromptHasReferenceLabels(taggedPrompt)) return falPayload;
    const prefix = buildMiniMaxH3MaxFalDefaultReferencePrompt(imageCount, videoCount, audioCount);
    falPayload.prompt = prefix
        ? `${prefix}${taggedPrompt}`.trim() || ' '
        : taggedPrompt.trim() || ' ';
    return falPayload;
}
