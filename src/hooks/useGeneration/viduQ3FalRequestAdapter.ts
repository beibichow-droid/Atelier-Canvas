import { getFalPrefix } from '../../utils/falComflyApi';
import {
    VIDU_Q3_FAL_AUDIO_KEY,
    apiPathForViduQ3Fal,
    isViduQ3TurboFalModel,
    isViduQ3VideoFalModel,
    resolveViduQ3FalAspectRatio,
    resolveViduQ3FalDuration,
    resolveViduQ3FalResolution,
    type ViduQ3FalMode,
    type ViduQ3FalResolution,
} from '../../utils/viduQ3Fal';

export const VIDU_Q3_FAL_EMPTY_PROMPT = '生成视频';
export const VIDU_Q3_FAL_NEED_START_ERROR = 'Vidu Q3 首尾帧需要连接首帧图';
export const VIDU_Q3_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type ViduQ3FalRequestPlan = {
    mode: ViduQ3FalMode;
    endpoint: string;
    durationSec: number;
    resolutionStr: ViduQ3FalResolution;
    aspectRatio: string;
    audio: boolean;
    seed: number | null;
};

/**
 * 帧口优先：首+尾 → 图生+end_image_url；仅首帧 → 图生。
 * 参考条：无图文生，一张图生，第二张当尾帧。不写节点、不走 generate()。
 */
export function resolveViduQ3FalMode(params: {
    framesMode: boolean;
    startUrl?: string | null;
    endUrl?: string | null;
    refImageCount: number;
}): ViduQ3FalMode {
    if (params.framesMode && params.startUrl) return 'i2v';
    if (!params.framesMode && params.refImageCount > 0) return 'i2v';
    return 't2v';
}

export function pickViduQ3FalSourceImages(params: {
    framesMode: boolean;
    startUrl?: string | null;
    endUrl?: string | null;
    refImages: string[];
}): { start?: string; end?: string } {
    if (params.framesMode) {
        const start = params.startUrl || undefined;
        const end = params.endUrl || undefined;
        return start ? { start, end } : {};
    }
    const images = params.refImages.filter(Boolean);
    if (images.length === 0) return {};
    return { start: images[0], end: images[1] };
}

/** Fal 路径与夹取。不写节点、不走 generate()。不与官方 Vidu Q3 / Mix Fal 合并。 */
export function planViduQ3FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    framesMode: boolean;
    startUrl?: string | null;
    endUrl?: string | null;
    refImageCount: number;
    settings?: Record<string, unknown>;
}): ViduQ3FalRequestPlan | null {
    if (!isViduQ3VideoFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const seedRaw = settings.seed;
    const mode = resolveViduQ3FalMode({
        framesMode: params.framesMode,
        startUrl: params.startUrl,
        endUrl: params.endUrl,
        refImageCount: params.refImageCount,
    });
    const startEnd = mode === 'i2v' && !!(params.framesMode ? params.endUrl : params.refImageCount >= 2);
    const minSec = isViduQ3TurboFalModel(params.currentModel) && !params.framesMode ? 3 : 1;
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForViduQ3Fal(params.currentModel, mode)}`,
        durationSec: resolveViduQ3FalDuration(params.durationUi, minSec),
        resolutionStr: resolveViduQ3FalResolution(params.resolutionUi, startEnd),
        aspectRatio: resolveViduQ3FalAspectRatio(params.ratioUi),
        audio: settings[VIDU_Q3_FAL_AUDIO_KEY] !== false,
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
    };
}

/**
 * 仅组 Fal JSON。图片读取失败写回仍由装配层处理。
 * 文生发 aspect_ratio；图生发 image_url，可选 end_image_url。audio 默认 true。
 */
export function buildViduQ3FalPayload(params: {
    mode: ViduQ3FalMode;
    prompt: string;
    durationSec: number;
    resolutionStr: ViduQ3FalResolution;
    aspectRatio: string;
    audio: boolean;
    seed?: number | null;
    imageUrl?: string;
    endImageUrl?: string;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        duration: params.durationSec,
        resolution: params.resolutionStr,
        audio: params.audio,
    };
    const trimmed = String(params.prompt || '').trim();
    if (params.mode === 't2v') {
        falPayload.prompt = trimmed || VIDU_Q3_FAL_EMPTY_PROMPT;
        falPayload.aspect_ratio = params.aspectRatio;
    } else {
        if (trimmed) falPayload.prompt = trimmed;
        if (params.imageUrl) falPayload.image_url = params.imageUrl;
        if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    }
    if (params.seed != null && Number.isFinite(Number(params.seed))) {
        falPayload.seed = Number(params.seed);
    }
    return falPayload;
}
