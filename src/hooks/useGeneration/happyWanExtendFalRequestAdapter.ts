import { getFalPrefix } from '../../utils/falComflyApi';
import {
    HAPPY_WAN_EXTEND_FAL_MAX_REF_VIDEOS,
    HAPPY_WAN_EXTEND_FAL_PATH,
    convertHappyWanExtendFalPromptTags,
    isHappyWanExtendFalModel,
    resolveHappyWanExtendFalDuration,
    resolveHappyWanExtendFalResolution,
    type HappyWanExtendFalResolution,
} from '../../utils/happyWanExtendFal';
import { collectHappyHorseFalRefs } from './happyHorseFalRequestAdapter';

export const HAPPY_WAN_EXTEND_FAL_EMPTY_PROMPT = '延长视频，保持画面和人物连贯';
export const HAPPY_WAN_EXTEND_FAL_NEED_VIDEO_ERROR = '视频延长需要连接一条要延长的源视频';
export const HAPPY_WAN_EXTEND_FAL_UNREADABLE_VIDEO_ERROR = '无法读取源视频，请检查连线或重新上传';

export type HappyWanExtendFalRequestPlan = {
    endpoint: string;
    durationSec: number | null;
    resolutionStr: HappyWanExtendFalResolution;
    audio: boolean;
};

/** 只取视频连线；第 1 条为源视频，其余为参考视频。图片/音频忽略。 */
export function collectHappyWanExtendFalVideoRefs(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, { type?: string }>;
}): { sourceVideo: string | null; referenceVideos: string[]; strip: Array<{ type: string }> } {
    const { videoRefs, strip } = collectHappyHorseFalRefs(params);
    return {
        sourceVideo: videoRefs[0] ?? null,
        referenceVideos: videoRefs.slice(1, 1 + HAPPY_WAN_EXTEND_FAL_MAX_REF_VIDEOS),
        strip,
    };
}

/** Fal 路径与夹取。不写节点、不走 generate()。 */
export function planHappyWanExtendFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    durationUi: string | number | undefined;
    resolutionUi: string | undefined;
    settings?: Record<string, unknown> | null;
}): HappyWanExtendFalRequestPlan | null {
    if (!isHappyWanExtendFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${HAPPY_WAN_EXTEND_FAL_PATH}`,
        durationSec: resolveHappyWanExtendFalDuration(params.durationUi),
        resolutionStr: resolveHappyWanExtendFalResolution(params.resolutionUi),
        audio: settings.wanAudio !== false,
    };
}

export function resolveHappyWanExtendFalSubmitPrompt(params: {
    prompt: string;
    strip: Array<{ type: string }>;
}): string {
    const tagged = convertHappyWanExtendFalPromptTags(params.prompt || '', params.strip).trim();
    return tagged || HAPPY_WAN_EXTEND_FAL_EMPTY_PROMPT;
}

/** 仅组 Fal JSON。自适应时长发 duration:null。 */
export function buildHappyWanExtendFalPayload(params: {
    prompt: string;
    videoUrl: string;
    referenceVideoUrls?: string[];
    durationSec: number | null;
    resolutionStr: HappyWanExtendFalResolution;
    audio: boolean;
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        prompt: String(params.prompt || '').trim() || HAPPY_WAN_EXTEND_FAL_EMPTY_PROMPT,
        video_url: params.videoUrl,
        resolution: params.resolutionStr,
        duration: params.durationSec,
        audio: params.audio,
        enable_safety_checker: true,
    };
    const refs = (params.referenceVideoUrls || []).slice(0, HAPPY_WAN_EXTEND_FAL_MAX_REF_VIDEOS);
    if (refs.length) payload.reference_video_urls = refs;
    return payload;
}
