import { getResolutionsForModel, getDurationsForModel, isBasicNanoBananaComflyModel, normalizeNanoBananaComflyNodeSettings, isGrokImagineImage20UiModel, resolveGrokImageQuality } from '../../../config/api.constants';
import { normalizeGptImage2AllNodeSettings, normalizeGptImage2NodeSettings } from '../../../utils/modelSettingsMemory';
import { isGrokImagineImage20FalModel, normalizeGrokImagineImage20FalNodeSettings } from '../../../utils/grokImagineImage20Fal';
import { isGrokImagineImageFalModel, normalizeGrokImagineImageFalNodeSettings } from '../../../utils/grokImagineImageFal';
import { isGrok15VideoModel } from '../../../utils/grokImagineVideo15';
import { isGrok15VideoFalModel, normalizeGrok15VideoFalNodeSettings } from '../../../utils/grokImagineVideo15Fal';
import { isGrokImagineVideoFalModel, normalizeGrokImagineVideoFalNodeSettings } from '../../../utils/grokImagineVideoFal';
import { isGeminiOmniFlashFalModel, normalizeGeminiOmniFlashFalNodeSettings } from '../../../utils/geminiOmniFlashFal';
import { isGeminiOmniFlashSoonModel, normalizeGeminiOmniFlashSoonNodeSettings } from '../../../utils/geminiOmniFlashSoon';
import {
    getGoogleOfficialImageConfig,
    getGoogleOfficialVideoConfig,
    isGoogleImageOfficialModel,
    isGoogleOmniOfficialModel,
    isGoogleVeoOfficialModel,
    isNanoBanana3OfficialModel,
} from '../../../config/googleOfficialModels';
import { isKlingO3FalFamily, normalizeKlingNative4kFalNodeSettings } from '../../../utils/klingNative4kFal';
import { isHappyHorseFalModel, normalizeHappyHorseFalNodeSettings } from '../../../utils/happyHorseFal';
import { isKling45Model, kling45Params } from '../../../utils/kling45Fal';
import { isKlingV4FalModel, normalizeKlingV4FalNodeSettings } from '../../../utils/klingV4Fal';
import { isFlux3VideoFalModel, normalizeFlux3FalNodeSettings } from '../../../utils/flux3VideoFal';
import { isGptImage2OfficialFormatModel } from '../../../utils/gptImage2OfficialSize';
import { getCustomModelConfig, resolveModelUiTemplateId } from '../../../config/customModelTemplates';
import { isAnyGptImageFalModel, normalizeAnyGptImageFalNodeSettings } from '../../../utils/gptImage2Fal';
import { NANO_BANANA_2_FAL_MODEL_ID, normalizeNanoBanana2FalNodeSettings } from '../../../utils/nanoBanana2Fal';
import { GEMINI_31_FLASH_IMAGE_FAL_MODEL_ID, normalizeGemini31FlashImageFalNodeSettings } from '../../../utils/nanoBanana2FlashFal';
import { GEMINI_NANO_BANANA_21_FAL_MODEL_ID, normalizeGeminiNanoBanana21FalNodeSettings } from '../../../utils/nanoBanana21Fal';
import {
    NANO_BANANA_3_FAL_MODEL_ID,
    normalizeNanoBanana3FalNodeSettings,
    resolveNanoBanana3FalBackground,
    resolveNanoBanana3FalThinkingLevel,
} from '../../../utils/nanoBanana3Fal';
import { GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID, normalizeGemini31FlashLiteImageFalNodeSettings } from '../../../utils/nanoBananaLiteFal';
import { NANO_BANANA_FAL_MODEL_ID, normalizeNanoBananaFalNodeSettings } from '../../../utils/nanoBananaFal';
import { MUSE_IMAGE_FAL_MODEL_ID, normalizeMuseImageFalNodeSettings } from '../../../utils/museImageFal';
import { MAI_IMAGE_25_PRO_FAL_MODEL_ID, normalizeMaiImage25ProFalNodeSettings } from '../../../utils/maiImage25ProFal';
import { FIBO_2_GENERATE_FAL_MODEL_ID, normalizeFibo2GenerateFalNodeSettings } from '../../../utils/fibo2GenerateFal';
import { QWEN_IMAGE_3_FAL_MODEL_ID, normalizeQwenImage3FalNodeSettings } from '../../../utils/qwenImage3Fal';
import { MINIMAX_H3_IMAGE_FAL_MODEL_ID, normalizeMiniMaxH3ImageFalNodeSettings } from '../../../utils/minimaxH3ImageFal';
import { KLING_V4_LONG_IMAGE_FAL_MODEL_ID, normalizeKlingV4LongImageFalNodeSettings } from '../../../utils/klingV4LongImageFal';
import { KLING_V4_IMAGE_FAL_MODEL_ID, normalizeKlingV4ImageFalNodeSettings } from '../../../utils/klingV4ImageFal';
import { Z_IMAGE_TURBO_FAL_MODEL_ID, normalizeZImageTurboFalNodeSettings } from '../../../utils/zImageTurboFal';
import { MOSS_IMAGE_FAL_MODEL_ID, normalizeMossImageFalNodeSettings } from '../../../utils/mossImageFal';
import { SEEDREAM_50_LITE_FAL_MODEL_ID, normalizeSeedream50LiteFalNodeSettings } from '../../../utils/seedream50LiteFal';
import { isSeedream50ProFalModel, normalizeSeedream50ProFalNodeSettings } from '../../../utils/seedream50ProFal';
import { isSeedream55FalModel, normalizeSeedream55FalNodeSettings } from '../../../utils/seedream55Fal';
import { GROK_3_VIDEO_FAL_MODEL_ID, normalizeGrok3VideoFalNodeSettings } from '../../../utils/grok3VideoFal';
import { GOOGLE_VEO3_FAL_MODEL_ID, GOOGLE_VEO31_PRO_FAL_MODEL_ID, GOOGLE_VEO31_FAST_FAL_MODEL_ID, GOOGLE_VEO31_LITE_FAL_MODEL_ID, normalizeVeo31FalNodeSettings } from '../../../utils/veo31VideoFal';
import { SORA_2_FAL_MODEL_ID, SORA_2_PRO_FAL_MODEL_ID, normalizeSora2FalNodeSettings } from '../../../utils/sora2VideoFal';
import { KLING_V25_TURBO_FAL_MODEL_ID, KLING_V26_FAL_MODEL_ID, KLING_V3_FAL_MODEL_ID, normalizeKlingFalNodeSettings } from '../../../utils/klingVideoFal';
import { MINIMAX_H3_MAX_FAL_MODEL_ID, normalizeMiniMaxH3MaxFalNodeSettings } from '../../../utils/minimaxH3MaxFal';
import type { CanvasNode } from '../../../types';
import type { ModelSettings } from '../../../utils/modelSettingsMemory';
import { METASO_IMAGE_MODEL_ID, METASO_IMAGE_RESOLUTIONS } from '../../../config/metasoImage';

/** 提供商专用参数规范化，仅修改模型选择命令创建的草稿。 */
export function normalizeGenProviderModelSelection(newSettings: Record<string, unknown>, nodeType: CanvasNode['type'], modelId: string, modelMemory?: ModelSettings | null) {
    if (nodeType === 'gen-image' && modelId === METASO_IMAGE_MODEL_ID) {
        if (!METASO_IMAGE_RESOLUTIONS.includes(String(newSettings.resolution))) newSettings.resolution = '2K';
        newSettings.promptExtend = modelMemory?.promptExtend ?? true;
    }
    if (nodeType === 'gen-image' && isGrokImagineImage20UiModel(modelId)) {
        newSettings.grokImageQuality = resolveGrokImageQuality(
            newSettings.grokImageQuality as string | undefined,
            modelMemory?.grokImageQuality,
        );
    }
    if (nodeType === 'gen-image' && isGrokImagineImage20FalModel(modelId)) {
        normalizeGrokImagineImage20FalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && isGrokImagineImageFalModel(modelId)) {
        normalizeGrokImagineImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && isGptImage2OfficialFormatModel(resolveModelUiTemplateId(getCustomModelConfig(modelId), modelId))) {
        normalizeGptImage2NodeSettings(newSettings);
        const custom = getCustomModelConfig(modelId);
        if (custom) {
            if (custom.resolutions?.length && !custom.resolutions.some((r) => r.toLowerCase() === String(newSettings.gptImage2Resolution).toLowerCase())) newSettings.gptImage2Resolution = custom.resolutions[0].toLowerCase();
            if (custom.ratios?.length && !custom.ratios.includes(String(newSettings.gptImage2AspectRatio))) newSettings.gptImage2AspectRatio = custom.ratios[0];
            normalizeGptImage2NodeSettings(newSettings);
        }
    }
    if (nodeType === 'gen-image' && modelId === 'gpt-image-2-all') {
        normalizeGptImage2AllNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && isAnyGptImageFalModel(modelId)) {
        normalizeAnyGptImageFalNodeSettings(modelId, newSettings);
    }
    if (nodeType === 'gen-image' && modelId === NANO_BANANA_2_FAL_MODEL_ID) {
        normalizeNanoBanana2FalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === GEMINI_31_FLASH_IMAGE_FAL_MODEL_ID) {
        normalizeGemini31FlashImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === GEMINI_NANO_BANANA_21_FAL_MODEL_ID) {
        normalizeGeminiNanoBanana21FalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === NANO_BANANA_3_FAL_MODEL_ID) {
        normalizeNanoBanana3FalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID) {
        normalizeGemini31FlashLiteImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === NANO_BANANA_FAL_MODEL_ID) {
        normalizeNanoBananaFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === MUSE_IMAGE_FAL_MODEL_ID) {
        normalizeMuseImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === MAI_IMAGE_25_PRO_FAL_MODEL_ID) {
        normalizeMaiImage25ProFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === FIBO_2_GENERATE_FAL_MODEL_ID) {
        normalizeFibo2GenerateFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === QWEN_IMAGE_3_FAL_MODEL_ID) {
        normalizeQwenImage3FalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === MINIMAX_H3_IMAGE_FAL_MODEL_ID) {
        normalizeMiniMaxH3ImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === KLING_V4_LONG_IMAGE_FAL_MODEL_ID) {
        normalizeKlingV4LongImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === KLING_V4_IMAGE_FAL_MODEL_ID) {
        normalizeKlingV4ImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === Z_IMAGE_TURBO_FAL_MODEL_ID) {
        normalizeZImageTurboFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === MOSS_IMAGE_FAL_MODEL_ID) {
        normalizeMossImageFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && modelId === SEEDREAM_50_LITE_FAL_MODEL_ID) {
        normalizeSeedream50LiteFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && isSeedream50ProFalModel(modelId)) {
        normalizeSeedream50ProFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && isSeedream55FalModel(modelId)) {
        normalizeSeedream55FalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && isBasicNanoBananaComflyModel(modelId)) {
        normalizeNanoBananaComflyNodeSettings(newSettings);
    }
    if (nodeType === 'gen-image' && isGoogleImageOfficialModel(modelId)) {
        const gCfg = getGoogleOfficialImageConfig(modelId);
        if (gCfg?.ratios?.length && !gCfg.ratios.includes(String(newSettings.ratio || 'Auto'))) {
            newSettings.ratio = 'Auto';
        }
        if (gCfg?.resolutions?.length && !gCfg.resolutions.includes(String(newSettings.resolution || ''))) {
            newSettings.resolution = gCfg.resolutions[0] || 'Auto';
        }
        if (isNanoBanana3OfficialModel(modelId)) {
            newSettings.nb3ThinkingLevel = resolveNanoBanana3FalThinkingLevel(newSettings.nb3ThinkingLevel);
            newSettings.nb3Background = resolveNanoBanana3FalBackground(newSettings.nb3Background);
        }
    }
    if (nodeType === 'gen-video' && modelId === GROK_3_VIDEO_FAL_MODEL_ID) {
        normalizeGrok3VideoFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-video' && isGrok15VideoFalModel(modelId)) {
        newSettings.model = modelId;
        normalizeGrok15VideoFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-video' && isGrokImagineVideoFalModel(modelId)) {
        newSettings.model = modelId;
        normalizeGrokImagineVideoFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-video' && isGrok15VideoModel(modelId)) {
        if (!newSettings.grok15WorkflowMode || newSettings.grok15WorkflowMode === 'i2v') {
            newSettings.grok15WorkflowMode = 't2v';
        }
        const durs = getDurationsForModel(modelId);
        if (!durs.includes(String(newSettings.duration || ''))) {
            newSettings.duration = '10s';
        }
        const ress = getResolutionsForModel(modelId);
        if (!ress.includes(String(newSettings.resolution || ''))) {
            newSettings.resolution = '720p';
        }
    }
    if (nodeType === 'gen-video' && isGeminiOmniFlashSoonModel(modelId)) {
        newSettings.model = modelId;
        normalizeGeminiOmniFlashSoonNodeSettings(newSettings);
    }
    if (nodeType === 'gen-video' && (isGeminiOmniFlashFalModel(modelId) || isGoogleOmniOfficialModel(modelId))) {
        newSettings.model = modelId;
        normalizeGeminiOmniFlashFalNodeSettings(newSettings, modelId);
    }
    if (nodeType === 'gen-video' && isGoogleVeoOfficialModel(modelId)) {
        newSettings.model = modelId;
        const gVideo = getGoogleOfficialVideoConfig(modelId);
        const ratios = gVideo?.ratios || ['16:9', '9:16'];
        if (!ratios.includes(String(newSettings.ratio || ''))) {
            newSettings.ratio = '16:9';
        }
        const durations = gVideo?.durations || ['4s', '6s', '8s'];
        if (!durations.includes(String(newSettings.duration || ''))) {
            newSettings.duration = '8s';
        }
        const resolutions = gVideo?.resolutions || ['720P', '1080P'];
        const matchRes = resolutions.find(
            (r) => r.toLowerCase() === String(newSettings.resolution || '').toLowerCase(),
        );
        newSettings.resolution = matchRes || resolutions[0] || '720P';
    }
    if (nodeType === 'gen-video' && isKlingO3FalFamily(modelId)) {
        newSettings.model = modelId;
        normalizeKlingNative4kFalNodeSettings(newSettings, modelId);
    }
    if (nodeType === 'gen-video' && isHappyHorseFalModel(modelId)) {
        newSettings.model = modelId;
        normalizeHappyHorseFalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-video' && isKling45Model(modelId)) {
        Object.assign(newSettings, kling45Params(newSettings, modelId), { kling45FalDraftMode: false, kling45FalDraftInput: undefined });
    }
    if (nodeType === 'gen-video' && isKlingV4FalModel(modelId)) {
        newSettings.model = modelId;
        normalizeKlingV4FalNodeSettings(newSettings);
    }
    if (nodeType === 'gen-video' && isFlux3VideoFalModel(modelId)) {
        newSettings.model = modelId;
        normalizeFlux3FalNodeSettings(newSettings);
    }
    if (
        nodeType === 'gen-video' &&
        (modelId === GOOGLE_VEO3_FAL_MODEL_ID ||
            modelId === GOOGLE_VEO31_PRO_FAL_MODEL_ID ||
            modelId === GOOGLE_VEO31_FAST_FAL_MODEL_ID ||
            modelId === GOOGLE_VEO31_LITE_FAL_MODEL_ID)
    ) {
        newSettings.model = modelId;
        normalizeVeo31FalNodeSettings(newSettings);
    }
    if (
        nodeType === 'gen-video' &&
        (modelId === SORA_2_FAL_MODEL_ID || modelId === SORA_2_PRO_FAL_MODEL_ID)
    ) {
        newSettings.model = modelId;
        normalizeSora2FalNodeSettings(newSettings);
    }
    if (
        nodeType === 'gen-video' &&
        (modelId === KLING_V25_TURBO_FAL_MODEL_ID ||
            modelId === KLING_V26_FAL_MODEL_ID ||
            modelId === KLING_V3_FAL_MODEL_ID)
    ) {
        newSettings.model = modelId;
        normalizeKlingFalNodeSettings(newSettings, modelId);
    }
    if (nodeType === 'gen-video' && modelId === MINIMAX_H3_MAX_FAL_MODEL_ID) {
        newSettings.model = modelId;
        normalizeMiniMaxH3MaxFalNodeSettings(newSettings);
    }
}
