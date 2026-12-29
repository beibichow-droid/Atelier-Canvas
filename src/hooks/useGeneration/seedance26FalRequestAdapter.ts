import { getFalPrefix } from '../../utils/falComflyApi';
import {
    resolveSeedance25WorkflowMode,
    seedance25WorkflowConstraints,
    seedance25WorkflowPrompt,
} from '../../utils/seedance25Workflow';
import {
    SEEDANCE_26_FAL_END_USER_ID_KEY,
    SEEDANCE_26_FAL_MAX_AUDIO_URLS,
    SEEDANCE_26_FAL_MAX_IMAGE_URLS,
    SEEDANCE_26_FAL_MAX_VIDEO_URLS,
    SEEDANCE_26_FAL_RETURN_LAST_FRAME_KEY,
    apiPathForSeedance26Fal,
    assertSeedance26FalInputs,
    buildSeedance26FalDefaultReferencePrompt,
    convertSeedance26FalPromptTags,
    isSeedance26FalModel,
    resolveSeedance26FalAspectRatio,
    resolveSeedance26FalBitrateMode,
    resolveSeedance26FalCodec,
    resolveSeedance26FalDuration,
    resolveSeedance26FalMode,
    resolveSeedance26FalOutputFormat,
    resolveSeedance26FalResolution,
    seedance26FalPromptHasReferenceLabels,
    type Seedance26FalBitrateMode,
    type Seedance26FalCodec,
    type Seedance26FalDuration,
    type Seedance26FalMode,
    type Seedance26FalOutputFormat,
    type Seedance26FalRefType,
    type Seedance26FalResolution,
    type Seedance26FalTask,
} from '../../utils/seedance26Fal';

export const SEEDANCE_26_FAL_EMPTY_PROMPT = '生成视频';
export const SEEDANCE_26_FAL_I2V_NEED_IMAGE_ERROR = '首尾帧需要连接首帧图片';
export const SEEDANCE_26_FAL_R2V_NEED_REF_ERROR =
    '参考生视频需要至少连接一张参考图或一条参考视频';
export const SEEDANCE_26_FAL_AUDIO_ONLY_ERROR =
    '参考生视频至少需要一张参考图或一条参考视频（不能只连音频）';
export const SEEDANCE_26_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Seedance26FalRequestPlan = {
    mode: Seedance26FalMode;
    task: Seedance26FalTask;
    endpoint: string;
    duration: Seedance26FalDuration;
    resolutionStr: Seedance26FalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance26FalBitrateMode;
    codec?: Seedance26FalCodec;
    outputFormat?: Seedance26FalOutputFormat;
    returnLastFrame?: boolean;
    endUserId?: string;
    seed: number | null;
};

function workflowToFalTask(workflow: string): Seedance26FalTask {
    if (workflow === 'edit') return 'editing';
    if (workflow === 'extend') return 'extension';
    if (workflow === 'reference') return 'reference';
    return 'auto';
}

/** Fal 路径与参数夹取。不写节点、不走 generate()。不与 2.5 Fal 合并。 */
export function planSeedance26FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    framesMode: boolean;
    hasStart: boolean;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    settings?: Record<string, unknown>;
}): Seedance26FalRequestPlan | null {
    if (!isSeedance26FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const workflow = resolveSeedance25WorkflowMode(settings, true);
    const framesMode = params.framesMode || workflow === 'frames';
    const mode = resolveSeedance26FalMode({
        framesMode,
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    const task = workflowToFalTask(workflow);
    assertSeedance26FalInputs({
        mode,
        task,
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    const constraints = seedance25WorkflowConstraints(workflow, params.videoCount > 0);
    const seedRaw = settings.seed;
    const endUserRaw = String(settings[SEEDANCE_26_FAL_END_USER_ID_KEY] ?? '').trim();
    return {
        mode,
        task,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForSeedance26Fal(mode)}`,
        duration: constraints.inheritDuration ? 'auto' : resolveSeedance26FalDuration(params.durationUi),
        resolutionStr: resolveSeedance26FalResolution(params.resolutionUi),
        aspectRatio: mode === 'i2v' || constraints.inheritRatio
            ? 'auto'
            : resolveSeedance26FalAspectRatio(params.ratioUi),
        generateAudio: settings.seedanceGenerateAudio !== false,
        bitrateMode: resolveSeedance26FalBitrateMode(settings),
        codec: resolveSeedance26FalCodec(settings),
        outputFormat: resolveSeedance26FalOutputFormat(settings),
        returnLastFrame: settings[SEEDANCE_26_FAL_RETURN_LAST_FRAME_KEY] === true ? true : undefined,
        endUserId: endUserRaw || undefined,
        seed: seedRaw != null && seedRaw !== '' && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
    };
}

export function resolveSeedance26FalSubmitPrompt(params: {
    prompt: string;
    mode: Seedance26FalMode;
    strip: Array<{ type: Seedance26FalRefType }>;
}): string {
    const tagged = convertSeedance26FalPromptTags(params.prompt || '', params.strip);
    if (params.mode === 't2v') return tagged.trim() || SEEDANCE_26_FAL_EMPTY_PROMPT;
    return tagged.trim();
}

/**
 * 仅组 Fal JSON（严格对齐 bytedance/seedance-2.6/{text,image,reference}-to-video schema）。
 * - text-to-video：prompt 必填，不含 image_url / image_urls / task / seed
 * - image-to-video：image_url 必填、end_image_url / prompt 可选，aspect_ratio 固定 auto，不含 task / seed
 * - reference-to-video：task / image_urls / video_urls / audio_urls / seed / prompt 均按 schema 发送
 */
export function buildSeedance26FalPayload(params: {
    prompt: string;
    duration: Seedance26FalDuration;
    resolutionStr: Seedance26FalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance26FalBitrateMode;
    codec?: Seedance26FalCodec;
    outputFormat?: Seedance26FalOutputFormat;
    returnLastFrame?: boolean;
    endUserId?: string;
    seed?: number | null;
    mode: Seedance26FalMode;
    task?: Seedance26FalTask;
    imageUrl?: string;
    endImageUrl?: string;
    referenceImageUrls?: string[];
    referenceVideoUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        resolution: params.resolutionStr,
        aspect_ratio: params.mode === 'i2v' ? 'auto' : params.aspectRatio,
        duration: params.duration,
        generate_audio: params.generateAudio,
        bitrate_mode: params.bitrateMode,
    };
    if (params.codec) falPayload.codec = params.codec;
    if (params.outputFormat) falPayload.output_format = params.outputFormat;
    if (params.returnLastFrame === true) falPayload.return_last_frame = true;
    if (params.endUserId && params.endUserId.trim()) falPayload.end_user_id = params.endUserId.trim();

    const workflow = params.task === 'editing' ? 'edit' : params.task === 'extension' ? 'extend' : 'auto';
    const prompt = params.mode === 'r2v'
        ? seedance25WorkflowPrompt(String(params.prompt || '').trim(), workflow)
        : String(params.prompt || '').trim();
    if (prompt) falPayload.prompt = prompt;
    else if (params.mode === 't2v') falPayload.prompt = SEEDANCE_26_FAL_EMPTY_PROMPT;

    if (params.mode === 'i2v') {
        if (params.imageUrl) falPayload.image_url = params.imageUrl;
        if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    } else if (params.mode === 'r2v') {
        const images = (params.referenceImageUrls || []).slice(0, SEEDANCE_26_FAL_MAX_IMAGE_URLS);
        const videos = (params.referenceVideoUrls || []).slice(0, SEEDANCE_26_FAL_MAX_VIDEO_URLS);
        const audios = (params.referenceAudioUrls || []).slice(0, SEEDANCE_26_FAL_MAX_AUDIO_URLS);
        falPayload.task = params.task || 'reference';
        if (images.length) falPayload.image_urls = images;
        if (videos.length) falPayload.video_urls = videos;
        if (audios.length) falPayload.audio_urls = audios;
        if (params.seed != null && Number.isFinite(Number(params.seed))) {
            falPayload.seed = Number(params.seed);
        }
    }
    return falPayload;
}

/** r2v 无 @Image/@Video/@Audio 标签时补默认引用前缀。 */
export function applySeedance26FalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
    audioCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (seedance26FalPromptHasReferenceLabels(taggedPrompt)) return falPayload;
    const prefix = buildSeedance26FalDefaultReferencePrompt(imageCount, videoCount, audioCount);
    const next = prefix ? `${prefix}${taggedPrompt}`.trim() : taggedPrompt.trim();
    if (next) falPayload.prompt = next;
    else delete falPayload.prompt;
    return falPayload;
}
