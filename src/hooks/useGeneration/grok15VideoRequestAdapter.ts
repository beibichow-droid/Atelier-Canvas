import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import {
    GROK_15_SETTINGS_VOICES_KEY,
    applyGrok15OpenAiCompatPayload,
    clampGrok15ExtendDuration,
    clampGrok15VideoDuration,
    convertGrokPromptToOfficialImageTags,
    grok15UsesOpenAiCompatPath,
    grok15VideoSubmitPath,
    grok15WorkflowNeedsSourceVideo,
    isGrok15VideoModel,
    normalizeGrok15ReferenceVoices,
    resolveGrok15SubmitApiModel,
    resolveGrok15SubmitWorkflowMode,
    resolveGrok15VideoAspectRatio,
    resolveGrok15VideoResolution,
    resolveGrok15WorkflowMode,
    type Grok15WorkflowMode,
} from '../../utils/grokImagineVideo15';

export const GROK_15_MAX_REF_IMAGES = 7;
export const GROK_15_EDIT_NEED_VIDEO_ERROR = '视频剪辑需要连接一条源视频';
export const GROK_15_EXTEND_NEED_VIDEO_ERROR = '视频扩展需要连接一条源视频';
export const GROK_15_I2V_NEED_IMAGE_ERROR = '图像转视频需要至少连接 1 张图片';
export const GROK_15_R2V_VIDEO_LINK_ERROR =
    '「参考视频」使用参考图（最多 7 张）或预设音色，不支持视频链接。源视频请改用「视频剪辑」或「视频扩展」。';
export const GROK_15_R2V_NEED_REF_ERROR = '参考视频需要至少 1 张参考图或选择参考音色';
export const GROK_15_I2V_DEFAULT_PROMPT = 'Animate this image';
export const GROK_15_T2V_DEFAULT_PROMPT = 'Generate a video';
export const GROK_15_EDIT_DEFAULT_PROMPT = 'Edit this video';
export const GROK_15_EXTEND_DEFAULT_PROMPT = 'Continue this video';

export type Grok15VideoRefBundle = {
    imageRefs: string[];
    videoRefs: string[];
};

export type Grok15VideoRequestPlan = {
    requestedMode: Grok15WorkflowMode;
    mode: Grok15WorkflowMode;
    endpoint: string;
    openAiCompat: boolean;
    durationInt: number;
    aspectRatioStr: string;
    resolutionStr: '480p' | '720p' | '1080p';
    apiModel: string;
    voices: string[];
    needsSourceVideo: boolean;
    promotedFromI2v: boolean;
};

type Grok15RefMeta = { type?: string };

/**
 * 图/视频条。音频跳过。meta 只补漏，不改连线顺序。
 */
export function collectGrok15VideoRefs(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, Grok15RefMeta>;
}): Grok15VideoRefBundle {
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

export function sliceGrok15R2vImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, GROK_15_MAX_REF_IMAGES);
}

/**
 * i2v 用参考条第一张。r2v 仍走 sliceGrok15R2vImages。
 * 不读节点、不上传。不与 Grok 3 Fal / Flux 3 Fal 混用。
 */
export function pickGrok15SourceImages(params: {
    mode: Grok15WorkflowMode;
    imageRefs: string[];
}): string[] {
    if (params.mode !== 'i2v') return [];
    return params.imageRefs.slice(0, 1);
}

export function resolveGrok15SourceVideoError(mode: Grok15WorkflowMode): string {
    return mode === 'edit' ? GROK_15_EDIT_NEED_VIDEO_ERROR : GROK_15_EXTEND_NEED_VIDEO_ERROR;
}

export function resolveGrok15R2vNeedRefError(hasVideo: boolean): string {
    return hasVideo ? GROK_15_R2V_VIDEO_LINK_ERROR : GROK_15_R2V_NEED_REF_ERROR;
}

/** 官方路径与工作流。不写节点、不走 generate()。不并 Grok 3 Fal /v2。 */
export function planGrok15VideoRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    imageCount: number;
    hasSourceVideo: boolean;
    resolvedPlatformGroup?: string | null;
}): Grok15VideoRequestPlan | null {
    if (!isGrok15VideoModel(params.currentModel)) return null;
    const requestedMode = resolveGrok15WorkflowMode(
        params.settings,
        params.imageCount,
        params.hasSourceVideo,
    );
    const mode = resolveGrok15SubmitWorkflowMode(requestedMode, params.imageCount);
    const openAiCompat = grok15UsesOpenAiCompatPath(params.resolvedPlatformGroup);
    const durationParsed = parseInt(String(params.durationNum), 10);
    return {
        requestedMode,
        mode,
        openAiCompat,
        endpoint: grok15VideoSubmitPath(params.baseUrl, mode, { openAiCompat }),
        durationInt:
            mode === 'extend'
                ? clampGrok15ExtendDuration(durationParsed)
                : clampGrok15VideoDuration(durationParsed),
        aspectRatioStr: resolveGrok15VideoAspectRatio(params.ratio),
        resolutionStr: resolveGrok15VideoResolution(params.settings?.resolution, mode),
        apiModel: resolveGrok15SubmitApiModel(mode),
        voices: normalizeGrok15ReferenceVoices(params.settings?.[GROK_15_SETTINGS_VOICES_KEY]),
        needsSourceVideo: grok15WorkflowNeedsSourceVideo(mode),
        promotedFromI2v: mode !== requestedMode,
    };
}

export function resolveGrok15SubmitPrompt(prompt: string): string {
    return convertGrokPromptToOfficialImageTags(prompt || '');
}

function resolveGrok15PayloadPrompt(
    grokPrompt: string,
    mode: Grok15WorkflowMode,
    grokRefCount: number,
): string {
    if (String(grokPrompt || '').trim()) return grokPrompt;
    if (mode === 'r2v' && grokRefCount > 0) {
        return `${Array.from({ length: grokRefCount }, (_, i) => `<IMAGE_${i + 1}>`).join(' ')} `;
    }
    if (mode === 'edit') return GROK_15_EDIT_DEFAULT_PROMPT;
    if (mode === 'extend') return GROK_15_EXTEND_DEFAULT_PROMPT;
    if (mode === 'i2v') return GROK_15_I2V_DEFAULT_PROMPT;
    return GROK_15_T2V_DEFAULT_PROMPT;
}

/**
 * 仅组官方 JSON。图/源视频读取失败写回仍由装配层处理。
 * 剪辑/扩展 model 必须是 grok-imagine-video。
 */
export function buildGrok15VideoPayload(params: {
    grokPrompt: string;
    mode: Grok15WorkflowMode;
    apiModel: string;
    durationInt: number;
    aspectRatioStr: string;
    resolutionStr: string;
    openAiCompat: boolean;
    grokRefCount?: number;
    imageUrl?: string;
    referenceImageUrls?: string[];
    voices?: string[];
    videoUrl?: string;
}): Record<string, unknown> {
    const grokRefCount = params.grokRefCount ?? params.referenceImageUrls?.length ?? 0;
    const grok15Payload: Record<string, unknown> = {
        model: params.apiModel,
        prompt: resolveGrok15PayloadPrompt(params.grokPrompt, params.mode, grokRefCount),
    };
    if (
        params.mode === 't2v' ||
        params.mode === 'i2v' ||
        params.mode === 'r2v' ||
        params.mode === 'extend'
    ) {
        grok15Payload.duration = params.durationInt;
    }
    if (params.mode === 't2v' || params.mode === 'i2v' || params.mode === 'r2v') {
        grok15Payload.aspect_ratio = params.aspectRatioStr;
        grok15Payload.resolution = params.resolutionStr;
    }
    if (params.imageUrl) grok15Payload.image = { url: params.imageUrl };
    if (params.referenceImageUrls?.length) {
        grok15Payload.reference_images = params.referenceImageUrls.map((url) => ({ url }));
    }
    if (params.voices && params.voices.length > 0) {
        grok15Payload.reference_audios = params.voices.map((voice_id) => ({ voice_id }));
    }
    if (params.videoUrl) grok15Payload.video = { url: params.videoUrl };
    return params.openAiCompat ? applyGrok15OpenAiCompatPayload(grok15Payload) : grok15Payload;
}
