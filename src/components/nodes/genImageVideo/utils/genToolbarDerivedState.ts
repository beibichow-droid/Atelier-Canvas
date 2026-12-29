import {
    isMjVideoModel,
    isMidjourneyImageModel,
    isWan26Model,
    isKlingOmniVideoModel,
    isKlingV3OmniModel,
    getRatiosForModel,
    getResolutionsForModel,
} from '../../../../config/api.constants';
import {
    KLING_V25_TURBO_FAL_MODEL_ID,
    KLING_V26_FAL_MODEL_ID,
    KLING_V3_FAL_MODEL_ID,
} from '../../../../utils/klingVideoFal';

/** 底栏 lazy chunk 内自算模型旗标，避免 api 漏传 */
export function resolveGenToolbarModelFlags(currentModel: string) {
    const isMjVideo = isMjVideoModel(currentModel);
    const isMidjourney = !isMjVideo && isMidjourneyImageModel(currentModel);

    return {
        isMidjourney,
        isWan26: isWan26Model(currentModel),
        isKlingOmni: isKlingOmniVideoModel(currentModel),
        isKlingV3Omni: isKlingV3OmniModel(currentModel),
        isKlingV25Fal: currentModel === KLING_V25_TURBO_FAL_MODEL_ID,
        isKlingV26Fal: currentModel === KLING_V26_FAL_MODEL_ID,
        isKlingV3Fal: currentModel === KLING_V3_FAL_MODEL_ID,
    };
}

export function resolveGenToolbarRatioOptions(currentModel: string) {
    return getRatiosForModel(currentModel);
}

export function resolveGenToolbarResolutionOptions(currentModel: string) {
    return getResolutionsForModel(currentModel);
}
