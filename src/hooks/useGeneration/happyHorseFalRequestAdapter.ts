import { isLikelyVideoRefUrl } from '../../utils/agentAliyunOssMedia';
import { getFalPrefix } from '../../utils/falComflyApi';
import {
    HAPPY_HORSE_FAL_MAX_EDIT_IMAGES,
    HAPPY_HORSE_FAL_MAX_REF_IMAGES,
    apiPathForHappyHorseFalMode,
    buildHappyHorseFalDefaultReferencePrompt,
    convertHappyHorseFalPromptTags,
    happyHorseFalPromptHasReferenceLabels,
    happyHorseFalWorkflowNeedsSourceVideo,
    isHappyHorseFalModel,
    resolveHappyHorseFalAspectRatio,
    resolveHappyHorseFalAudioSetting,
    resolveHappyHorseFalDuration,
    resolveHappyHorseFalResolution,
    resolveHappyHorseFalSubmitMode,
    resolveHappyHorseFalWorkflowMode,
    type HappyHorseFalAudioSetting,
    type HappyHorseFalMode,
    type HappyHorseFalRefType,
    type HappyHorseFalResolution,
} from '../../utils/happyHorseFal';

export const HAPPY_HORSE_FAL_EMPTY_PROMPT = '生成视频';
export const HAPPY_HORSE_FAL_I2V_DEFAULT_PROMPT = 'Bring the scene in the image to life.';
export const HAPPY_HORSE_FAL_EDIT_DEFAULT_PROMPT = 'Edit this video. Keep everything else the same.';
export const HAPPY_HORSE_FAL_I2V_NEED_IMAGE_ERROR = '图像转视频需要连接一张首帧图';
export const HAPPY_HORSE_FAL_R2V_NEED_IMAGE_ERROR = '参考视频需要至少连接 1 张参考图';
export const HAPPY_HORSE_FAL_EDIT_NEED_VIDEO_ERROR = '视频剪辑需要连接一条源视频';
export const HAPPY_HORSE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const HAPPY_HORSE_FAL_UNREADABLE_VIDEO_ERROR = '无法读取源视频，请检查连线或重新上传';

export type HappyHorseFalRefBundle = {
    imageRefs: string[];
    videoRefs: string[];
    strip: Array<{ type: HappyHorseFalRefType }>;
};

export type HappyHorseFalRequestPlan = {
    mode: HappyHorseFalMode;
    endpoint: string;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: HappyHorseFalResolution;
    audioSetting: HappyHorseFalAudioSetting;
    seed: number | null;
    needsSourceVideo: boolean;
};

type HappyHorseFalRefMeta = { type?: string };

function classifyHappyHorseFalRef(
    url: string,
    refMetaByRawUrl?: Map<string, HappyHorseFalRefMeta>,
): HappyHorseFalRefType | 'audio' {
    const meta = refMetaByRawUrl?.get(url);
    if (meta?.type === 'video' || isLikelyVideoRefUrl(url)) return 'video';
    if (meta?.type === 'audio') return 'audio';
    return 'image';
}

/**
 * 图/视频条与 prompt 槽位。音频跳过。
 * 条位只跟连线 refImages；meta 补漏的图/视频不进 strip。
 */
export function collectHappyHorseFalRefs(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, HappyHorseFalRefMeta>;
}): HappyHorseFalRefBundle {
    const imageRefs: string[] = [];
    const videoRefs: string[] = [];
    const pushUnique = (arr: string[], u: string) => {
        const t = String(u || '').trim();
        if (!t || arr.includes(t)) return;
        arr.push(t);
    };
    for (const u of params.refImages) {
        const kind = classifyHappyHorseFalRef(u, params.refMetaByRawUrl);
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

    const strip: Array<{ type: HappyHorseFalRefType }> = [];
    const seenStrip = new Set<string>();
    const pushStrip = (u: string, type: HappyHorseFalRefType) => {
        const t = String(u || '').trim();
        if (!t || seenStrip.has(t)) return;
        seenStrip.add(t);
        strip.push({ type });
    };
    for (const u of params.refImages) {
        const kind = classifyHappyHorseFalRef(u, params.refMetaByRawUrl);
        if (kind === 'video') pushStrip(u, 'video');
        else if (kind === 'audio') continue;
        else pushStrip(u, 'image');
    }

    return { imageRefs, videoRefs, strip };
}

export function sliceHappyHorseFalR2vImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, HAPPY_HORSE_FAL_MAX_REF_IMAGES);
}

export function sliceHappyHorseFalEditImages(imageRefs: string[]): string[] {
    return imageRefs.slice(0, HAPPY_HORSE_FAL_MAX_EDIT_IMAGES);
}

/** Fal 路径与夹取。不写节点、不走 generate()。常规生产按连线图数选端点。 */
export function planHappyHorseFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    resolution?: string;
    imageCount?: number;
}): HappyHorseFalRequestPlan | null {
    if (!isHappyHorseFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const workflow = resolveHappyHorseFalWorkflowMode(settings);
    const mode = resolveHappyHorseFalSubmitMode(workflow, params.imageCount ?? 0);
    const seedRaw = settings.seed;
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForHappyHorseFalMode(mode)}`,
        durationSec: resolveHappyHorseFalDuration(
            String(settings.duration || params.durationNum),
        ),
        aspectRatio: resolveHappyHorseFalAspectRatio(params.ratio),
        resolutionStr: resolveHappyHorseFalResolution(
            params.resolution ?? String(settings.resolution || ''),
        ),
        audioSetting: resolveHappyHorseFalAudioSetting(settings),
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
        needsSourceVideo: happyHorseFalWorkflowNeedsSourceVideo(mode),
    };
}

export function resolveHappyHorseFalSubmitPrompt(params: {
    prompt: string;
    strip: Array<{ type: HappyHorseFalRefType }>;
    mode: HappyHorseFalMode;
}): string {
    return convertHappyHorseFalPromptTags(params.prompt || '', params.strip, params.mode);
}

/**
 * 仅组 Fal JSON。图/视频读取失败写回仍由装配层处理。
 * i2v / edit 不传 aspect_ratio；edit 不传 duration，走 audio_setting。
 */
export function buildHappyHorseFalPayload(params: {
    prompt: string;
    mode: HappyHorseFalMode;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: HappyHorseFalResolution;
    audioSetting: HappyHorseFalAudioSetting;
    seed?: number | null;
    imageUrl?: string;
    imageUrls?: string[];
    videoUrl?: string;
    referenceImageUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        resolution: params.resolutionStr,
        enable_safety_checker: true,
    };
    if (params.mode === 't2v' || params.mode === 'r2v') {
        falPayload.aspect_ratio = params.aspectRatio;
    }
    if (params.mode === 't2v' || params.mode === 'i2v' || params.mode === 'r2v') {
        falPayload.duration = params.durationSec;
    }
    if (params.mode === 'edit') {
        falPayload.audio_setting = params.audioSetting;
    }
    if (params.seed != null && Number.isFinite(Number(params.seed))) {
        falPayload.seed = Number(params.seed);
    }

    const prompt = String(params.prompt || '').trim();
    if (params.mode === 't2v') {
        falPayload.prompt = prompt || HAPPY_HORSE_FAL_EMPTY_PROMPT;
    } else if (params.mode === 'i2v') {
        if (prompt) falPayload.prompt = prompt;
        if (params.imageUrl) falPayload.image_url = params.imageUrl;
    } else if (params.mode === 'r2v') {
        falPayload.prompt = prompt;
        const images = (params.imageUrls || []).slice(0, HAPPY_HORSE_FAL_MAX_REF_IMAGES);
        if (images.length) falPayload.image_urls = images;
    } else {
        falPayload.prompt = prompt;
        if (params.videoUrl) falPayload.video_url = params.videoUrl;
        const refs = (params.referenceImageUrls || []).slice(0, HAPPY_HORSE_FAL_MAX_EDIT_IMAGES);
        if (refs.length) falPayload.reference_image_urls = refs;
    }
    return falPayload;
}

/** r2v 无 characterN 时补角色前缀；仍空则用默认句。 */
export function applyHappyHorseFalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (happyHorseFalPromptHasReferenceLabels(taggedPrompt, 'r2v')) {
        if (!taggedPrompt.trim()) falPayload.prompt = HAPPY_HORSE_FAL_EMPTY_PROMPT;
        return falPayload;
    }
    const prefix = buildHappyHorseFalDefaultReferencePrompt(imageCount, 'r2v');
    falPayload.prompt = prefix
        ? `${prefix}${taggedPrompt}`.trim() || HAPPY_HORSE_FAL_EMPTY_PROMPT
        : taggedPrompt.trim() || HAPPY_HORSE_FAL_EMPTY_PROMPT;
    return falPayload;
}

/** edit 无 @Image 时补标签；仍空则用默认剪辑句。 */
export function applyHappyHorseFalEditDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (!happyHorseFalPromptHasReferenceLabels(taggedPrompt, 'edit')) {
        const prefix = buildHappyHorseFalDefaultReferencePrompt(imageCount, 'edit');
        falPayload.prompt = prefix
            ? `${prefix}${taggedPrompt}`.trim()
            : taggedPrompt.trim();
    }
    if (!(String(falPayload.prompt || '').trim())) {
        falPayload.prompt = HAPPY_HORSE_FAL_EDIT_DEFAULT_PROMPT;
    }
    return falPayload;
}

export function applyHappyHorseFalI2vDefaultPrompt(
    falPayload: Record<string, unknown>,
): Record<string, unknown> {
    if (!(String(falPayload.prompt || '').trim())) {
        falPayload.prompt = HAPPY_HORSE_FAL_I2V_DEFAULT_PROMPT;
    }
    return falPayload;
}
