import { getFalPrefix } from '../../utils/falComflyApi';
import {
    assertSeedance25WorkflowInputs, resolveSeedance25WorkflowMode, seedance25WorkflowConstraints,
    seedance25WorkflowPrompt,
} from '../../utils/seedance25Workflow';
import {
    apiPathForSeedance25Fal,
    buildSeedance25FalDefaultReferencePrompt,
    convertSeedance25FalPromptTags,
    SEEDANCE_25_FAL_DRAFT_COMPLETE_PATH,
    isSeedance25FalDraftCompleteResolution,
    isSeedance25FalDraftModel,
    isSeedance25FalModel,
    readSeedance25FalDraftId,
    resolveSeedance25FalAspectRatio,
    resolveSeedance25FalBitrateMode,
    resolveSeedance25FalDuration,
    resolveSeedance25FalMode,
    resolveSeedance25FalResolution,
    seedance25FalPromptHasReferenceLabels,
    type Seedance25FalBitrateMode,
    type Seedance25FalDuration,
    type Seedance25FalMode,
    type Seedance25FalRefType,
    type Seedance25FalResolution,
    type Seedance25FalTask,
} from '../../utils/seedance25Fal';

export const SEEDANCE_25_FAL_EMPTY_PROMPT = '生成视频';
export const SEEDANCE_25_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const SEEDANCE_25_FAL_DRAFT_NEED_ID_ERROR =
    '请先用 480p 发送草稿，成功后再选择 1080p 发送';

export type Seedance25FalRequestPlan = {
    mode: Seedance25FalMode;
    task: Seedance25FalTask;
    endpoint: string;
    duration: Seedance25FalDuration;
    resolutionStr: Seedance25FalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance25FalBitrateMode;
    seed: number | null;
    draft: boolean;
};

/** Fal 路径与夹取。不写节点、不走 generate()。不与第三方 Seedance 2.5 合并。 */
export function planSeedance25FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    settings?: Record<string, unknown>;
}): Seedance25FalRequestPlan | null {
    if (!isSeedance25FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const workflow = resolveSeedance25WorkflowMode(settings, false);
    assertSeedance25WorkflowInputs(workflow, { images: params.imageCount, videos: params.videoCount, audios: params.audioCount });
    const seedRaw = settings.seed;
    const mode = resolveSeedance25FalMode({
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    const draft = isSeedance25FalDraftModel(params.currentModel);
    return {
        mode,
        task: workflow === 'edit' ? 'editing' : workflow === 'extend' ? 'extension' : workflow === 'reference' ? 'reference' : 'auto',
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForSeedance25Fal(mode)}`,
        duration: resolveSeedance25FalDuration(params.durationUi),
        resolutionStr: draft ? '480p' : resolveSeedance25FalResolution(params.resolutionUi),
        aspectRatio: resolveSeedance25FalAspectRatio(params.ratioUi),
        generateAudio: settings.seedanceGenerateAudio !== false,
        bitrateMode: resolveSeedance25FalBitrateMode(settings),
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
        draft,
    };
}

/**
 * 草稿模型选 1080p 时走 draft/complete。
 * 返回 null 表示仍走文生/参考生；'missing-draft' 表示还没有 draft_id。
 */
export function planSeedance25FalDraftComplete(params: {
    currentModel: string;
    baseUrl: string;
    resolutionUi: string;
    settings?: Record<string, unknown>;
}): { endpoint: string; payload: Record<string, unknown> } | 'missing-draft' | null {
    if (!isSeedance25FalDraftModel(params.currentModel)) return null;
    if (!isSeedance25FalDraftCompleteResolution(params.resolutionUi)) return null;
    const draftId = readSeedance25FalDraftId(params.settings);
    if (!draftId) return 'missing-draft';
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${SEEDANCE_25_FAL_DRAFT_COMPLETE_PATH}`,
        payload: buildSeedance25FalDraftCompletePayload(draftId),
    };
}

export function buildSeedance25FalDraftCompletePayload(draftId: string): Record<string, unknown> {
    return {
        draft_id: draftId,
        resolution: '1080p',
        codec: 'auto',
    };
}

export function resolveSeedance25FalSubmitPrompt(params: {
    prompt: string;
    mode: Seedance25FalMode;
    strip: Array<{ type: Seedance25FalRefType }>;
}): string {
    const tagged = convertSeedance25FalPromptTags(params.prompt || '', params.strip);
    if (params.mode === 't2v') return tagged.trim() || SEEDANCE_25_FAL_EMPTY_PROMPT;
    return tagged.trim();
}

/**
 * 仅组 Fal JSON。参考素材读取失败写回仍由装配层处理。
 * 自适应时长发 duration:"auto"。
 */
export function buildSeedance25FalPayload(params: {
    prompt: string;
    duration: Seedance25FalDuration;
    resolutionStr: Seedance25FalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance25FalBitrateMode;
    seed?: number | null;
    mode: Seedance25FalMode;
    draft?: boolean;
    task?: Seedance25FalTask;
    referenceImageUrls?: string[];
    referenceVideoUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    const task = params.task || 'auto';
    const workflow = task === 'editing' ? 'edit' : task === 'extension' ? 'extend' : task;
    const images = params.referenceImageUrls || [];
    const videos = params.referenceVideoUrls || [];
    const audios = params.referenceAudioUrls || [];
    assertSeedance25WorkflowInputs(workflow, { images: images.length, videos: videos.length, audios: audios.length });
    const constraints = seedance25WorkflowConstraints(workflow, videos.length > 0);
    const falPayload: Record<string, unknown> = {
        resolution: params.resolutionStr,
        aspect_ratio: constraints.inheritRatio ? 'auto' : params.aspectRatio,
        duration: constraints.inheritDuration ? 'auto' : params.duration,
        generate_audio: params.generateAudio,
        bitrate_mode: params.bitrateMode,
    };
    if (params.draft) {
        falPayload.draft = true;
        falPayload.resolution = '480p';
    }
    const prompt = seedance25WorkflowPrompt(String(params.prompt || '').trim(), workflow);
    if (prompt) falPayload.prompt = prompt;
    else if (params.mode === 't2v') falPayload.prompt = SEEDANCE_25_FAL_EMPTY_PROMPT;
    if (params.seed != null && Number.isFinite(Number(params.seed))) {
        falPayload.seed = Number(params.seed);
    }
    if (params.mode === 'r2v') {
        falPayload.task = task;
        if (images.length) falPayload.image_urls = images;
        if (videos.length) falPayload.video_urls = videos;
        if (audios.length) falPayload.audio_urls = audios;
    }
    return falPayload;
}

/** r2v 无 @Image/@Video/@Audio 标签时补默认引用前缀。 */
export function applySeedance25FalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
    audioCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (seedance25FalPromptHasReferenceLabels(taggedPrompt)) return falPayload;
    const prefix = buildSeedance25FalDefaultReferencePrompt(imageCount, videoCount, audioCount);
    const next = prefix ? `${prefix}${taggedPrompt}`.trim() : taggedPrompt.trim();
    if (next) falPayload.prompt = next;
    else delete falPayload.prompt;
    return falPayload;
}
