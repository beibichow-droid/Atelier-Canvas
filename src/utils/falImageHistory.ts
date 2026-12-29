import type { HistoryItem } from '../types';
import { isAnyGptImageFalModel, resolveGptImageFalApiPath } from './gptImage2Fal';
import { MAI_IMAGE_25_PRO_FAL_API_PATH, isMaiImage25ProFalModel } from './maiImage25ProFal';
import { FIBO_2_GENERATE_FAL_API_PATH, isFibo2GenerateFalModel } from './fibo2GenerateFal';
import { MUSE_IMAGE_FAL_API_PATH, isMuseImageFalModel } from './museImageFal';
import { NANO_BANANA_FAL_API_PATH, isNanoBananaFalModel } from './nanoBananaFal';
import { NANO_BANANA_2_FAL_API_PATH, isNanoBanana2FalModel } from './nanoBanana2Fal';
import { NANO_BANANA_21_FAL_API_PATH, isGeminiNanoBanana21FalModel } from './nanoBanana21Fal';
import { NANO_BANANA_3_FAL_API_PATH, isNanoBanana3FalModel } from './nanoBanana3Fal';
import { QWEN_IMAGE_3_FAL_API_PATH, isQwenImage3FalModel } from './qwenImage3Fal';
import { MINIMAX_H3_IMAGE_FAL_API_PATH, isMiniMaxH3ImageFalModel } from './minimaxH3ImageFal';
import { KLING_V4_LONG_IMAGE_FAL_API_PATH, isKlingV4LongImageFalModel } from './klingV4LongImageFal';
import { KLING_V4_IMAGE_FAL_API_PATH, isKlingV4ImageFalModel } from './klingV4ImageFal';
import { GROK_IMAGINE_IMAGE_20_FAL_API_PATH, isGrokImagineImage20FalModel } from './grokImagineImage20Fal';
import { resolveGrokImagineImageFalApiPath, isGrokImagineImageFalModel } from './grokImagineImageFal';
import { Z_IMAGE_TURBO_FAL_API_PATH, isZImageTurboFalModel } from './zImageTurboFal';
import { MOSS_IMAGE_FAL_API_PATH, isMossImageFalModel } from './mossImageFal';
import { SEEDREAM_50_LITE_FAL_API_PATH, isSeedream50LiteFalModel } from './seedream50LiteFal';
import { isSeedream50ProFalModel, resolveSeedream50ProFalApiPath } from './seedream50ProFal';
import { SEEDREAM_55_FAL_API_PATH, isSeedream55FalModel } from './seedream55Fal';
import { extractFalRequestId } from './hunyuan3dFal';

export { extractFalRequestId };

export function isFalImageHistoryItem(item: Pick<HistoryItem, 'type' | 'modelName' | 'falModelPath' | 'apiConfig'>): boolean {
    if (item.type !== 'image') return false;
    if (String(item.falModelPath || '').trim()) return true;
    const modelId = item.apiConfig?.modelId;
    if (
        isMaiImage25ProFalModel(modelId) ||
        isFibo2GenerateFalModel(modelId) ||
        isMuseImageFalModel(modelId) ||
        isAnyGptImageFalModel(modelId) ||
        isNanoBananaFalModel(modelId) ||
        isNanoBanana2FalModel(modelId) ||
        isGeminiNanoBanana21FalModel(modelId) ||
        isNanoBanana3FalModel(modelId) ||
        isQwenImage3FalModel(modelId) ||
        isMiniMaxH3ImageFalModel(modelId) ||
        isKlingV4ImageFalModel(modelId) ||
        isKlingV4LongImageFalModel(modelId) ||
        isGrokImagineImage20FalModel(modelId) ||
        isGrokImagineImageFalModel(modelId) ||
        isZImageTurboFalModel(modelId) ||
        isMossImageFalModel(modelId) ||
        isSeedream50LiteFalModel(modelId) ||
        isSeedream50ProFalModel(modelId) ||
        isSeedream55FalModel(modelId)
    ) {
        return true;
    }
    const name = String(item.modelName || '').toLowerCase();
    return name.includes(' - fal') || /(?:^|\s)fal$/.test(name.trim());
}

export function resolveFalImageHistoryModelPath(item: Pick<HistoryItem, 'modelName' | 'falModelPath' | 'apiConfig'>): string {
    const stored = String(item.falModelPath || '').trim();
    if (stored) return stored;
    const modelId = String(item.apiConfig?.modelId || '').trim();
    if (isMaiImage25ProFalModel(modelId)) return MAI_IMAGE_25_PRO_FAL_API_PATH;
    if (isFibo2GenerateFalModel(modelId)) return FIBO_2_GENERATE_FAL_API_PATH;
    if (isMuseImageFalModel(modelId)) return MUSE_IMAGE_FAL_API_PATH;
    if (isAnyGptImageFalModel(modelId)) return resolveGptImageFalApiPath(modelId, false);
    if (isNanoBananaFalModel(modelId)) return NANO_BANANA_FAL_API_PATH;
    if (isNanoBanana2FalModel(modelId)) return NANO_BANANA_2_FAL_API_PATH;
    if (isGeminiNanoBanana21FalModel(modelId)) return NANO_BANANA_21_FAL_API_PATH;
    if (isNanoBanana3FalModel(modelId)) return NANO_BANANA_3_FAL_API_PATH;
    if (isQwenImage3FalModel(modelId)) return QWEN_IMAGE_3_FAL_API_PATH;
    if (isMiniMaxH3ImageFalModel(modelId)) return MINIMAX_H3_IMAGE_FAL_API_PATH;
    if (isKlingV4ImageFalModel(modelId)) return KLING_V4_IMAGE_FAL_API_PATH;
    if (isKlingV4LongImageFalModel(modelId)) return KLING_V4_LONG_IMAGE_FAL_API_PATH;
    if (isGrokImagineImage20FalModel(modelId)) return GROK_IMAGINE_IMAGE_20_FAL_API_PATH;
    if (isGrokImagineImageFalModel(modelId)) return resolveGrokImagineImageFalApiPath(modelId, false);
    if (isZImageTurboFalModel(modelId)) return Z_IMAGE_TURBO_FAL_API_PATH;
    if (isMossImageFalModel(modelId)) return MOSS_IMAGE_FAL_API_PATH;
    if (isSeedream50LiteFalModel(modelId)) return SEEDREAM_50_LITE_FAL_API_PATH;
    if (isSeedream50ProFalModel(modelId)) return resolveSeedream50ProFalApiPath(modelId, false);
    if (isSeedream55FalModel(modelId)) return SEEDREAM_55_FAL_API_PATH;
    const name = String(item.modelName || '').toLowerCase();
    if (name.includes('mai image')) return MAI_IMAGE_25_PRO_FAL_API_PATH;
    if (name.includes('h3 image') || name.includes('minimax h3 image')) return MINIMAX_H3_IMAGE_FAL_API_PATH;
    if (name.includes('kling v4 long image') || name.includes('kling/v4/long-image')) return KLING_V4_LONG_IMAGE_FAL_API_PATH;
    if (name.includes('kling image v4') || name.includes('kling/v4/text-to-image') || name.includes('kling/v4/image-to-image')) return KLING_V4_IMAGE_FAL_API_PATH;
    if (name.includes('fibo 2')) return FIBO_2_GENERATE_FAL_API_PATH;
    if (name.includes('muse-image') || name.includes('muse image')) return MUSE_IMAGE_FAL_API_PATH;
    return '';
}

export function recoverFalImageHistoryItem(
    item: HistoryItem,
    nodeSettings?: Record<string, unknown> | null,
): HistoryItem {
    const settings = nodeSettings && typeof nodeSettings === 'object' ? nodeSettings : {};
    const requestId = String(item.remoteTaskId || settings.falImageRequestId || '').trim();
    const falModelPath = String(
        item.falModelPath || settings.falImageModelPath || resolveFalImageHistoryModelPath(item) || '',
    ).trim();
    return {
        ...item,
        remoteTaskId: requestId || item.remoteTaskId,
        falModelPath: falModelPath || item.falModelPath,
    };
}
