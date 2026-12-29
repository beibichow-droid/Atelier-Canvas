import { getFalPrefix } from '../../utils/falComflyApi';
import { resolveSeedance25WorkflowMode, seedance25WorkflowConstraints, seedance25WorkflowPrompt } from '../../utils/seedance25Workflow';
import {
    SEEDANCE_25_FLASH_FAL_MAX_AUDIO_URLS,
    SEEDANCE_25_FLASH_FAL_MAX_IMAGE_URLS,
    SEEDANCE_25_FLASH_FAL_MAX_VIDEO_URLS,
    apiPathForSeedance25FlashFal,
    assertSeedance25FlashFalInputs,
    buildSeedance25FlashFalDefaultReferencePrompt,
    convertSeedance25FlashFalPromptTags,
    isSeedance25FlashFalModel,
    resolveSeedance25FlashFalAspectRatio,
    resolveSeedance25FlashFalBitrateMode,
    resolveSeedance25FlashFalDuration,
    resolveSeedance25FlashFalMode,
    resolveSeedance25FlashFalResolution,
    seedance25FlashFalPromptHasReferenceLabels,
    type Seedance25FlashFalBitrateMode,
    type Seedance25FlashFalDuration,
    type Seedance25FlashFalMode,
    type Seedance25FlashFalRefType,
    type Seedance25FlashFalResolution,
    type Seedance25FlashFalTask,
} from '../../utils/seedance25FlashFal';

export const SEEDANCE_25_FLASH_FAL_EMPTY_PROMPT = '生成视频';
export const SEEDANCE_25_FLASH_FAL_I2V_NEED_IMAGE_ERROR = '首尾帧需要连接首帧图片';
export const SEEDANCE_25_FLASH_FAL_R2V_NEED_REF_ERROR =
    '参考生视频需要至少连接一张参考图或一条参考视频';
export const SEEDANCE_25_FLASH_FAL_AUDIO_ONLY_ERROR =
    '参考生视频至少需要一张参考图或一条参考视频（不能只连音频）';
export const SEEDANCE_25_FLASH_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Seedance25FlashFalRequestPlan = {
    mode: Seedance25FlashFalMode;
    task: Seedance25FlashFalTask;
    endpoint: string;
    duration: Seedance25FlashFalDuration;
    resolutionStr: Seedance25FlashFalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance25FlashFalBitrateMode;
    seed: number | null;
};

function workflowToFalTask(workflow: string): Seedance25FlashFalTask {
    if (workflow === 'edit') return 'editing';
    if (workflow === 'extend') return 'extension';
    if (workflow === 'reference') return 'reference';
    return 'auto';
}

/** Fal 路径与夹取。不写节点、不走 generate()。不与 Seedance 2.5 Fal / 2.0 Flash 合并。 */
export function planSeedance25FlashFalRequest(params: {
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
}): Seedance25FlashFalRequestPlan | null {
    if (!isSeedance25FlashFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const workflow = resolveSeedance25WorkflowMode(settings, true);
    const framesMode = params.framesMode || workflow === 'frames';
    const mode = resolveSeedance25FlashFalMode({
        framesMode,
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    const task = workflowToFalTask(workflow);
    assertSeedance25FlashFalInputs({
        mode,
        task,
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    const constraints = seedance25WorkflowConstraints(workflow, params.videoCount > 0);
    const seedRaw = settings.seed;
    return {
        mode,
        task,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForSeedance25FlashFal(mode)}`,
        duration: constraints.inheritDuration ? 'auto' : resolveSeedance25FlashFalDuration(params.durationUi),
        resolutionStr: resolveSeedance25FlashFalResolution(params.resolutionUi),
        aspectRatio: mode === 'i2v' || constraints.inheritRatio
            ? 'auto'
            : resolveSeedance25FlashFalAspectRatio(params.ratioUi),
        generateAudio: settings.seedanceGenerateAudio !== false,
        bitrateMode: resolveSeedance25FlashFalBitrateMode(settings),
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
    };
}

export function resolveSeedance25FlashFalSubmitPrompt(params: {
    prompt: string;
    mode: Seedance25FlashFalMode;
    strip: Array<{ type: Seedance25FlashFalRefType }>;
}): string {
    const tagged = convertSeedance25FlashFalPromptTags(params.prompt || '', params.strip);
    if (params.mode === 'r2v') return tagged.trim();
    return tagged.trim() || SEEDANCE_25_FLASH_FAL_EMPTY_PROMPT;
}

/**
 * 仅组 Fal JSON。参考素材读取失败写回仍由装配层处理。
 * 图生 aspect_ratio 固定 auto。自适应时长发 duration:"auto"。
 */
export function buildSeedance25FlashFalPayload(params: {
    prompt: string;
    duration: Seedance25FlashFalDuration;
    resolutionStr: Seedance25FlashFalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance25FlashFalBitrateMode;
    seed?: number | null;
    mode: Seedance25FlashFalMode;
    task?: Seedance25FlashFalTask;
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
    const workflow = params.task === 'editing' ? 'edit' : params.task === 'extension' ? 'extend' : 'auto';
    const prompt = params.mode === 'r2v'
        ? seedance25WorkflowPrompt(String(params.prompt || '').trim(), workflow)
        : String(params.prompt || '').trim();
    if (prompt) falPayload.prompt = prompt;
    else if (params.mode !== 'r2v') falPayload.prompt = SEEDANCE_25_FLASH_FAL_EMPTY_PROMPT;
    if (params.mode === 'i2v') {
        if (params.imageUrl) falPayload.image_url = params.imageUrl;
        if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    } else if (params.mode === 'r2v') {
        const images = (params.referenceImageUrls || []).slice(0, SEEDANCE_25_FLASH_FAL_MAX_IMAGE_URLS);
        const videos = (params.referenceVideoUrls || []).slice(0, SEEDANCE_25_FLASH_FAL_MAX_VIDEO_URLS);
        const audios = (params.referenceAudioUrls || []).slice(0, SEEDANCE_25_FLASH_FAL_MAX_AUDIO_URLS);
        falPayload.task = params.task || 'auto';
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
export function applySeedance25FlashFalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
    audioCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (seedance25FlashFalPromptHasReferenceLabels(taggedPrompt)) return falPayload;
    const prefix = buildSeedance25FlashFalDefaultReferencePrompt(imageCount, videoCount, audioCount);
    const next = prefix ? `${prefix}${taggedPrompt}`.trim() : taggedPrompt.trim();
    if (next) falPayload.prompt = next;
    else delete falPayload.prompt;
    return falPayload;
}
