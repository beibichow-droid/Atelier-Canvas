import { getRatiosForModel } from '../config/api.constants';
import { geminiMediaMode, geminiVideoMode, GEMINI_WEB_VIDEO_RATIOS, GEMINI_WEB_IMAGE_RATIOS } from '../config/geminiWebModels';
import { flowImageModel, flowImageResolutions, FLOW_RATIOS, flowVideoModel, FLOW_VIDEO_RATIOS } from '../config/flowWebModels';
import { getChatAgentResolutionOptions } from './chatAgentGenPrefs';
import { lookupModelAssetCapability } from './modelAssetTransport/modelAssetCapability';
import { GPT_IMAGE_2_ASPECT_RATIO_CHOICES, isGptImage2OfficialSizeUiModel } from './gptImage2OfficialSize';

/** Reuse the canvas catalog; unknown gateway capabilities remain unknown. */
export function canvasAgentModelCapabilities(modelId: string) {
    if (geminiMediaMode(modelId)) return {
        inputType: 'multipart', supportsMultipleImages: true, ratios: geminiVideoMode(modelId) ? GEMINI_WEB_VIDEO_RATIOS : GEMINI_WEB_IMAGE_RATIOS, resolutions: [],
    };
    const video = flowVideoModel(modelId);
    if (video) return { inputType: 'multipart', supportsMultipleImages: true, ratios: FLOW_VIDEO_RATIOS, resolutions: video.resolutions };
    if (flowImageModel(modelId)) return {
        inputType: 'multipart', supportsMultipleImages: true, ratios: [...FLOW_RATIOS], resolutions: [...flowImageResolutions(modelId)],
    };
    const capability = lookupModelAssetCapability(modelId);
    return {
        inputType: capability?.inputType ?? 'unknown',
        supportsMultipleImages: capability?.supportsMultipleImages,
        ratios: isGptImage2OfficialSizeUiModel(modelId)
            ? [...GPT_IMAGE_2_ASPECT_RATIO_CHOICES]
            : getRatiosForModel(modelId).filter((value) => value !== 'Auto'),
        resolutions: getChatAgentResolutionOptions(modelId),
    };
}
