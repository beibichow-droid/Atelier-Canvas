import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { getFalPrefix } from '../../utils/falComflyApi';
import {
    KLING_NATIVE_4K_FAL_MAX_REF_IMAGES,
    KLING_NATIVE_4K_FAL_MAX_V2V_IMAGES,
    apiPathForKlingO3FalMode,
    buildKlingNative4kFalDefaultReferencePrompt,
    buildKlingNative4kFalElements,
    convertKlingNative4kFalPromptTags,
    isKlingO1FalFamily,
    isKlingO3FalFamily,
    klingNative4kFalWorkflowNeedsSourceVideo,
    resolveKlingO3FalVariant,
    resolveKlingNative4kFalAspectRatio,
    resolveKlingNative4kFalDuration,
    resolveKlingNative4kFalGenerateAudio,
    resolveKlingNative4kFalKeepAudio,
    resolveKlingNative4kFalSubmitMode,
    resolveKlingNative4kFalWorkflowMode,
    type KlingNative4kFalMode,
    type KlingNative4kFalUiMode,
    type KlingO3FalVariant,
} from '../../utils/klingNative4kFal';

export const KLING_NATIVE_4K_FAL_EDIT_NEED_VIDEO_ERROR = '视频转视频编辑需要连接一条源视频';
export const KLING_NATIVE_4K_FAL_V2V_NEED_VIDEO_ERROR = '视频转视频参考需要连接一条参考视频';
export const KLING_NATIVE_4K_FAL_R2V_NEED_IMAGE_ERROR = '视频参考需要至少连接 1 张参考图';
export const KLING_NATIVE_4K_FAL_I2V_NEED_FRAME_ERROR = '图生视频需要连接参考图或首帧';
export const KLING_O1_FAL_T2V_NEED_IMAGE_ERROR = 'Kling O1 常规生产需要连接参考图或首帧';
export const KLING_NATIVE_4K_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const KLING_NATIVE_4K_FAL_UNREADABLE_VIDEO_ERROR = '无法读取源视频，请检查连线或重新上传';
export const KLING_NATIVE_4K_FAL_EDIT_DEFAULT_PROMPT =
    '@Video1 Edit this video. Keep everything else the same.';
export const KLING_NATIVE_4K_FAL_V2V_DEFAULT_PROMPT =
    '@Video1 Follow the motion of the reference video.';

export type KlingNative4kFalRefType = 'image' | 'video';

export type KlingNative4kFalRefBundle = {
    imageRefs: string[];
    videoRefs: string[];
    strip: Array<{ type: KlingNative4kFalRefType }>;
};

export type KlingNative4kFalRequestFlags = {
    workflowMode: KlingNative4kFalUiMode;
    isFramesMode: boolean;
};

export type KlingNative4kFalRequestPlan = {
    workflowMode: KlingNative4kFalUiMode;
    isFramesMode: boolean;
    mode: KlingNative4kFalMode;
    variant: KlingO3FalVariant;
    endpoint: string;
    durationStr: string;
    aspectRatio: '16:9' | '9:16' | '1:1' | 'auto';
    generateAudio: boolean;
    keepAudio: boolean;
    needsSourceVideo: boolean;
    isO1: boolean;
};

/** 常规生产才开首尾帧。不写节点。 */
export function resolveKlingNative4kFalRequestFlags(
    settings?: Record<string, unknown> | null,
): KlingNative4kFalRequestFlags {
    const workflowMode = resolveKlingNative4kFalWorkflowMode(settings);
    return {
        workflowMode,
        isFramesMode: workflowMode === 't2v' && !!settings?.veoFramesMode,
    };
}

type KlingNative4kFalRefMeta = { type?: string };

function classifyKlingNative4kFalRef(
    url: string,
    refMetaByRawUrl?: Map<string, KlingNative4kFalRefMeta>,
): KlingNative4kFalRefType | 'audio' {
    const meta = refMetaByRawUrl?.get(url);
    if (meta?.type === 'video' || isLikelyVideoRefUrl(url)) return 'video';
    if (meta?.type === 'audio') return 'audio';
    return 'image';
}

/**
 * 图/视频条与 prompt 槽位。音频跳过。
 * 条位只跟连线 refImages；meta 补漏的图/视频不进 strip。
 */
export function collectKlingNative4kFalRefs(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, KlingNative4kFalRefMeta>;
}): KlingNative4kFalRefBundle {
    const imageRefs: string[] = [];
    const videoRefs: string[] = [];
    const pushUnique = (arr: string[], u: string) => {
        const t = String(u || '').trim();
        if (!t || arr.includes(t)) return;
        arr.push(t);
    };
    for (const u of params.refImages) {
        const kind = classifyKlingNative4kFalRef(u, params.refMetaByRawUrl);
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

    const strip: Array<{ type: KlingNative4kFalRefType }> = [];
    const seenStrip = new Set<string>();
    const pushStrip = (u: string, type: KlingNative4kFalRefType) => {
        const t = String(u || '').trim();
        if (!t || seenStrip.has(t)) return;
        seenStrip.add(t);
        strip.push({ type });
    };
    for (const u of params.refImages) {
        const kind = classifyKlingNative4kFalRef(u, params.refMetaByRawUrl);
        if (kind === 'video') pushStrip(u, 'video');
        else if (kind === 'audio') continue;
        else pushStrip(u, 'image');
    }

    return { imageRefs, videoRefs, strip };
}

export function sliceKlingNative4kFalR2vImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, KLING_NATIVE_4K_FAL_MAX_REF_IMAGES);
}

export function sliceKlingNative4kFalV2vImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, KLING_NATIVE_4K_FAL_MAX_V2V_IMAGES);
}

/**
 * i2v 选待解析起止图。仅帧模式才读尾帧；非帧只用 imageRefs[0]。
 * 不读节点、不上传。不与 Gemini Omni Flash Fal 混用。
 */
export function pickKlingNative4kFalFrameSources(params: {
    mode: KlingNative4kFalMode;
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

export function resolveKlingNative4kFalSourceVideoError(mode: KlingNative4kFalMode): string {
    return mode === 'edit'
        ? KLING_NATIVE_4K_FAL_EDIT_NEED_VIDEO_ERROR
        : KLING_NATIVE_4K_FAL_V2V_NEED_VIDEO_ERROR;
}

/** Fal 路径与工作流。不写节点、不走 generate()。不并官方 motion / v2.6 Fal。 */
export function planKlingNative4kFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    imageCount: number;
    hasStart: boolean;
    hasEnd: boolean;
}): KlingNative4kFalRequestPlan | null {
    if (!isKlingO3FalFamily(params.currentModel)) return null;
    const variant = resolveKlingO3FalVariant(params.currentModel) || '4k';
    const isO1 = isKlingO1FalFamily(params.currentModel);
    const workflowMode = resolveKlingNative4kFalWorkflowMode(params.settings);
    const isFramesMode = workflowMode === 't2v' && !!params.settings?.veoFramesMode;
    const mode = resolveKlingNative4kFalSubmitMode(workflowMode, {
        imageCount: params.imageCount,
        framesMode: isFramesMode,
        hasStart: params.hasStart,
        hasEnd: params.hasEnd,
    });
    return {
        workflowMode,
        isFramesMode,
        mode,
        variant,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForKlingO3FalMode(mode, variant)}`,
        durationStr: resolveKlingNative4kFalDuration(
            String(params.settings?.duration || params.durationNum),
            { maxSec: isO1 ? 10 : 15 },
        ),
        aspectRatio: resolveKlingNative4kFalAspectRatio(params.ratio, mode),
        generateAudio: isO1 ? false : resolveKlingNative4kFalGenerateAudio(params.settings || undefined),
        keepAudio: resolveKlingNative4kFalKeepAudio(params.settings || undefined),
        needsSourceVideo: klingNative4kFalWorkflowNeedsSourceVideo(mode),
        isO1,
    };
}

export function resolveKlingNative4kFalSubmitPrompt(
    prompt: string,
    strip: Array<{ type: KlingNative4kFalRefType }>,
    mode: KlingNative4kFalMode,
): string {
    return convertKlingNative4kFalPromptTags(prompt || '', strip, {
        imageAsElement: mode === 'r2v',
    });
}

/**
 * 仅组 Fal JSON。首帧 / 源视频读取失败写回仍由装配层处理。
 * r2v 走 elements；edit / v2v-ref 带 keep_audio。
 */
export function buildKlingNative4kFalVideoPayload(params: {
    prompt: string;
    mode: KlingNative4kFalMode;
    durationStr: string;
    aspectRatio: string;
    generateAudio: boolean;
    keepAudio: boolean;
    imageUrl?: string;
    endImageUrl?: string;
    hostedImageUrls?: string[];
    imageUrls?: string[];
    videoUrl?: string;
    isO1?: boolean;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: (params.prompt || '').trim() || ' ',
    };
    if (!params.isO1) {
        falPayload.shot_type = 'customize';
    }
    if (params.mode === 't2v' || params.mode === 'i2v' || params.mode === 'r2v') {
        falPayload.duration = params.durationStr;
        if (!params.isO1) falPayload.generate_audio = params.generateAudio;
    }
    if (params.mode === 't2v' || params.mode === 'r2v' || params.mode === 'v2v-ref') {
        falPayload.aspect_ratio = params.aspectRatio;
    }
    if (params.mode === 'v2v-ref') {
        falPayload.duration = params.durationStr;
    }
    if (params.mode === 'edit' || params.mode === 'v2v-ref') {
        falPayload.keep_audio = params.keepAudio;
    }
    if (params.imageUrl) {
        falPayload[params.isO1 && params.mode === 'i2v' ? 'start_image_url' : 'image_url'] =
            params.imageUrl;
    }
    if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    if (params.mode === 'r2v' && params.hostedImageUrls) {
        falPayload.elements = buildKlingNative4kFalElements(params.hostedImageUrls);
    }
    if (params.imageUrls?.length) falPayload.image_urls = params.imageUrls;
    if (params.videoUrl) falPayload.video_url = params.videoUrl;
    return falPayload;
}

/** r2v 无 @Element / @Image 时补角色元素前缀。 */
export function applyKlingNative4kFalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (/@Element\d+/i.test(taggedPrompt) || /@Image\d+/i.test(taggedPrompt)) return falPayload;
    const prefix = buildKlingNative4kFalDefaultReferencePrompt(imageCount, 0, {
        imageAsElement: true,
    });
    falPayload.prompt = prefix
        ? `${prefix}${taggedPrompt}`.trim() || ' '
        : taggedPrompt.trim() || ' ';
    return falPayload;
}

/** edit / v2v-ref 无 @Video / @Image 时补标签；仍空则用默认剪辑句。 */
export function applyKlingNative4kFalV2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    mode: KlingNative4kFalMode,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (!/@Video\d+/i.test(taggedPrompt) && !/@Image\d+/i.test(taggedPrompt)) {
        const prefix = buildKlingNative4kFalDefaultReferencePrompt(imageCount, 1);
        falPayload.prompt = prefix
            ? `${prefix}${taggedPrompt}`.trim() || ' '
            : taggedPrompt.trim() || ' ';
    }
    if (!(String(falPayload.prompt || '').trim())) {
        falPayload.prompt =
            mode === 'edit'
                ? KLING_NATIVE_4K_FAL_EDIT_DEFAULT_PROMPT
                : KLING_NATIVE_4K_FAL_V2V_DEFAULT_PROMPT;
    }
    return falPayload;
}
