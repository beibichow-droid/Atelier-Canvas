import { applyImageModelMemoryToNodeSettings, getModelSettings, normalizeGptImage2NodeSettings } from '../../../../utils/modelSettingsMemory';
import { isAnyGptImageFalModel, isMuseImageFalModel, isMaiImage25ProFalModel, isGrokImagineImage20FalModel, isGrokImagineImageFalModel, isQwenImage3FalModel, isMiniMaxH3ImageFalModel, isSeedream50LiteFalModel, isSeedream50ProFalModel, isSeedream55FalModel } from '../../../../config/api.constants';
import { isGptImage2OfficialSizeUiModel } from '../../../../utils/gptImage2OfficialSize';
import { normalizeAnyGptImageFalNodeSettings } from '../../../../utils/gptImage2Fal';
import { normalizeMuseImageFalNodeSettings } from '../../../../utils/museImageFal';
import { normalizeMaiImage25ProFalNodeSettings } from '../../../../utils/maiImage25ProFal';
import { normalizeQwenImage3FalNodeSettings } from '../../../../utils/qwenImage3Fal';
import { normalizeMiniMaxH3ImageFalNodeSettings } from '../../../../utils/minimaxH3ImageFal';
import { normalizeSeedream50LiteFalNodeSettings } from '../../../../utils/seedream50LiteFal';
import { normalizeSeedream50ProFalNodeSettings } from '../../../../utils/seedream50ProFal';
import { normalizeSeedream55FalNodeSettings } from '../../../../utils/seedream55Fal';
import { normalizeGrokImagineImage20FalNodeSettings } from '../../../../utils/grokImagineImage20Fal';
import { normalizeGrokImagineImageFalNodeSettings } from '../../../../utils/grokImagineImageFal';

/** Restore model memory on a copy, then apply the existing provider constraints. */
export function prepareEditImageModelSettings(id: string, current: Record<string, unknown>, preserveRatio = false) {
    const settings = { ...current };
    applyImageModelMemoryToNodeSettings(id, getModelSettings(id), settings, { preserveRatio });
    if (isAnyGptImageFalModel(id)) normalizeAnyGptImageFalNodeSettings(id, settings);
    else if (isGptImage2OfficialSizeUiModel(id)) normalizeGptImage2NodeSettings(settings);
    else if (isMuseImageFalModel(id)) normalizeMuseImageFalNodeSettings(settings);
    else if (isMaiImage25ProFalModel(id)) normalizeMaiImage25ProFalNodeSettings(settings);
    else if (isQwenImage3FalModel(id)) normalizeQwenImage3FalNodeSettings(settings);
    else if (isMiniMaxH3ImageFalModel(id)) normalizeMiniMaxH3ImageFalNodeSettings(settings);
    else if (isSeedream50LiteFalModel(id)) normalizeSeedream50LiteFalNodeSettings(settings);
    else if (isSeedream50ProFalModel(id)) normalizeSeedream50ProFalNodeSettings(settings);
    else if (isSeedream55FalModel(id)) normalizeSeedream55FalNodeSettings(settings);
    else if (isGrokImagineImage20FalModel(id)) normalizeGrokImagineImage20FalNodeSettings(settings);
    else if (isGrokImagineImageFalModel(id)) normalizeGrokImagineImageFalNodeSettings(settings);
    return settings;
}

/** Eraser keeps its existing platform field and selection-vs-initialization ratio semantics. */
export function prepareEraserModelSettings(id: string, current: Record<string, unknown>, preserveRatio: boolean) {
    const settings = prepareEditImageModelSettings(id, current, preserveRatio);
    settings.eraserPlatformGroup = settings.platformGroup;
    delete settings.platformGroup;
    return settings;
}
