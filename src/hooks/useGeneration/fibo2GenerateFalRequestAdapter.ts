import { getFalPrefix } from '../../utils/falComflyApi';
import {
    FIBO_2_GENERATE_FAL_API_PATH,
    FIBO_2_GENERATE_FAL_MAX_REFERENCE_IMAGES,
    isFibo2GenerateFalModel,
    resolveFibo2GenerateFalAspectRatio,
    resolveFibo2GenerateFalSeed,
    resolveFibo2GenerateFalStyle,
} from '../../utils/fibo2GenerateFal';

export { FIBO_2_GENERATE_FAL_MAX_REFERENCE_IMAGES };

export const FIBO_2_GENERATE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Fibo2GenerateFalRequestPlan = {
    endpoint: string;
    isReference: boolean;
    syncMode: boolean;
    aspectRatio: string;
    seed: number;
    style?: string;
};

/** 参考图最多 1 张。文生不选图。不读节点、不解析 URL。 */
export function pickFibo2GenerateFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, FIBO_2_GENERATE_FAL_MAX_REFERENCE_IMAGES);
}

/** Fibo 2.0 Generate。文生与参考图同一 endpoint。不写节点、不走 generate()。 */
export function planFibo2GenerateFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isReference: boolean;
    ratio: string;
    settings?: Record<string, unknown>;
}): Fibo2GenerateFalRequestPlan | null {
    if (!isFibo2GenerateFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const style = params.isReference ? undefined : resolveFibo2GenerateFalStyle(settings.fiboStyle);
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${FIBO_2_GENERATE_FAL_API_PATH}`,
        isReference: params.isReference,
        syncMode: Boolean(settings.falSyncMode ?? false),
        aspectRatio: resolveFibo2GenerateFalAspectRatio(
            params.ratio || (settings.ratio as string | undefined) || (settings.aspectRatio as string | undefined),
        ),
        seed: resolveFibo2GenerateFalSeed(settings.seed),
        ...(style ? { style } : {}),
    };
}

/**
 * 仅组 Fal JSON。有参考图时不发 style。空 prompt 省略。
 * 不发 vgl / num_images / output_format。
 */
export function buildFibo2GenerateFalPayload(params: {
    prompt: string;
    aspectRatio: string;
    syncMode: boolean;
    seed: number;
    style?: string;
    imageUrl?: string;
}): Record<string, unknown> {
    const prompt = params.prompt.trim();
    const imageUrl = String(params.imageUrl || '').trim();
    const style = imageUrl || !prompt ? undefined : params.style;
    return {
        ...(prompt ? { prompt } : {}),
        aspect_ratio: params.aspectRatio,
        sync_mode: params.syncMode,
        seed: params.seed,
        ...(style ? { style } : {}),
        ...(imageUrl ? { image_url: imageUrl } : {}),
    };
}
