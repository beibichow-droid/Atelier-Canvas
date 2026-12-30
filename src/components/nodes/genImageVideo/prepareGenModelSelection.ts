import { getKlingOfficialModel, resolveKlingOfficialMode } from '../../../config/klingOfficial';
import { isKling45Model } from '../../../utils/kling45Fal';
import { isGoogleImageOfficialModel } from '../../../config/googleOfficialModels';
import { normalizeGenProviderModelSelection } from './normalizeGenProviderModelSelection';
import { normalizeGenVideoModelSelection } from './normalizeGenVideoModelSelection';
import { getModelSettings, applyImageModelMemoryToNodeSettings, applyPlatformGroupMemoryToSettings } from '../../../utils/modelSettingsMemory';
import { clampGenImageToolbarRatioSettings } from '../../../utils/genImageRatioLabel';
import { isGptImage2OfficialSizeUiModel } from '../../../utils/gptImage2OfficialSize';
import { isGrokImagineImage20UiModel, GROK_IMAGINE_IMAGE_20_MODEL_ID } from '../../../config/api.constants';
import { GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID } from '../../../utils/grokImagineImage20Fal';
import { GROK_IMAGINE_IMAGE_FAL_MODEL_ID, GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID } from '../../../utils/grokImagineImageFal';
import { GPT_IMAGE_2_FAL_MODEL_ID, GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID, GPT_IMAGE_25_FLARE_FAL_MODEL_ID, GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID } from '../../../utils/gptImage2Fal';
import { NANO_BANANA_2_FAL_MODEL_ID } from '../../../utils/nanoBanana2Fal';
import { GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID } from '../../../utils/nanoBananaLiteFal';
import { GEMINI_NANO_BANANA_21_FAL_MODEL_ID } from '../../../utils/nanoBanana21Fal';
import { NANO_BANANA_3_FAL_MODEL_ID } from '../../../utils/nanoBanana3Fal';
import { MUSE_IMAGE_FAL_MODEL_ID } from '../../../utils/museImageFal';
import { MAI_IMAGE_25_PRO_FAL_MODEL_ID } from '../../../utils/maiImage25ProFal';
import { FIBO_2_GENERATE_FAL_MODEL_ID } from '../../../utils/fibo2GenerateFal';
import { QWEN_IMAGE_3_FAL_MODEL_ID } from '../../../utils/qwenImage3Fal';
import { MINIMAX_H3_IMAGE_FAL_MODEL_ID } from '../../../utils/minimaxH3ImageFal';
import { KLING_V4_LONG_IMAGE_FAL_MODEL_ID } from '../../../utils/klingV4LongImageFal';
import { KLING_V4_IMAGE_FAL_MODEL_ID } from '../../../utils/klingV4ImageFal';
import { Z_IMAGE_TURBO_FAL_MODEL_ID } from '../../../utils/zImageTurboFal';
import { MOSS_IMAGE_FAL_MODEL_ID } from '../../../utils/mossImageFal';
import { SEEDREAM_50_LITE_FAL_MODEL_ID } from '../../../utils/seedream50LiteFal';
import { SEEDREAM_50_PRO_FAL_MODEL_ID, SEEDREAM_50_PRO_US_FAL_MODEL_ID } from '../../../utils/seedream50ProFal';
import { SEEDREAM_55_FAL_MODEL_ID } from '../../../utils/seedream55Fal';
import type { CanvasNode } from '../../../types';

/** 恢复模型记忆、规范化参数并生成单次提交的设置，不写入节点。 */
export function prepareGenModelSelection(nodeType: CanvasNode['type'], settings: CanvasNode['settings'], modelId: string) {
    // 从记忆中读取该模型的设置
    const modelMemory = getModelSettings(modelId);
    const newSettings: Record<string, unknown> = { 
        ...(settings || {}), 
        model: modelId 
    };
    // 切换视频模型不继承首尾帧：否则不支持的模型仍藏参考缩略条
    if (nodeType === 'gen-video') {
        delete newSettings.customVideoMode;
        delete newSettings.customVideoAudio;
        delete newSettings.veoOfficialWorkflowMode;
        newSettings.veoFramesMode = false;
        newSettings.metasoMixedReferences = false;
        newSettings.metasoRegenerationMode = undefined;
        if (modelId === 'minimax-h3-metaso') {
            newSettings.metasoFastMode = modelMemory?.metasoFastMode === true;
            newSettings.metasoContextIr = modelMemory?.metasoContextIr || 'default';
        }
    }
    applyPlatformGroupMemoryToSettings(modelId, newSettings);
    
    const previousRatio = settings?.ratio === 'auto' && typeof settings.ratioBeforeGptAuto === 'string'
        ? settings.ratioBeforeGptAuto : settings?.ratio;
    if (nodeType === 'gen-image') {
        if (previousRatio) newSettings.ratio = previousRatio;
        // 切换模型：保留用户当前底栏比例，勿用目标模型记忆覆盖
        applyImageModelMemoryToNodeSettings(modelId, modelMemory, newSettings, {
            preserveRatio: true,
        });
    } else if (modelMemory) {
        // 视频：同样保留当前比例；其余参数仍按目标模型记忆恢复
        if (modelMemory.resolution) newSettings.resolution = modelMemory.resolution;
        if (modelMemory.imageCount) newSettings.batchCount = modelMemory.imageCount;
        if (modelMemory.videoDuration) newSettings.duration = `${modelMemory.videoDuration}s`;
        if (modelMemory.videoResolution) newSettings.resolution = modelMemory.videoResolution;
        if (modelMemory.seedanceGenerateAudio != null) newSettings.seedanceGenerateAudio = modelMemory.seedanceGenerateAudio;
        if (modelMemory.seedanceVolcGenerateAudio != null) newSettings.seedanceVolcGenerateAudio = modelMemory.seedanceVolcGenerateAudio;
        if (modelMemory.seedanceVolcMcpWebSearch != null) newSettings.seedanceVolcMcpWebSearch = modelMemory.seedanceVolcMcpWebSearch;
        if (modelMemory.seedanceVolcIsUploadAsset != null) newSettings.seedanceVolcIsUploadAsset = modelMemory.seedanceVolcIsUploadAsset;
        if (modelMemory.seedanceVolcNsfw != null) newSettings.seedanceVolcNsfw = modelMemory.seedanceVolcNsfw;
        if (modelMemory.seedanceVolcCameraFixed != null) newSettings.seedanceVolcCameraFixed = modelMemory.seedanceVolcCameraFixed;
        if (modelMemory.seedanceOutputFormat != null) newSettings.seedanceOutputFormat = modelMemory.seedanceOutputFormat;
        if (modelMemory.seedanceBitrateMode != null) newSettings.seedanceBitrateMode = modelMemory.seedanceBitrateMode;
        if (modelMemory.wanAudio != null) newSettings.wanAudio = modelMemory.wanAudio;
        if (modelMemory.promptExtend != null) newSettings.promptExtend = modelMemory.promptExtend;
        if (modelMemory.promptExpansionMode != null) {
            newSettings.promptExpansionMode = modelMemory.promptExpansionMode;
        }
        if (modelMemory.wanWatermark != null) {
            newSettings.wanWatermark = modelMemory.wanWatermark;
        }
        if (modelMemory.wan30Prime != null) newSettings.wan30Prime = modelMemory.wan30Prime;
        if (modelMemory.enableThinking != null) newSettings.enableThinking = modelMemory.enableThinking;
    }
    normalizeGenProviderModelSelection(newSettings, nodeType, modelId, modelMemory);
    
    if (nodeType === 'gen-video') {
        normalizeGenVideoModelSelection(newSettings, modelId, modelMemory);
    }
    
    const kling = getKlingOfficialModel(modelId);
    if (kling && !isKling45Model(modelId)) {
        const defaultResolution = kling.modelName === 'kling-4.0' ? '1080p' : kling.resolutions![0];
        newSettings.resolution = kling.resolutions!.find(r => r.toLowerCase() === String(newSettings.resolution).toLowerCase()) || defaultResolution;
        if (!kling.ratios!.includes(String(newSettings.ratio))) newSettings.ratio = kling.ratios![0];
        if (kling.type === 'Video') {
            if (!kling.durations!.includes(String(newSettings.duration))) newSettings.duration = kling.modelName.startsWith('kling-4.') ? '10s' : '5s';
            newSettings.klingV4FalWorkflowMode = resolveKlingOfficialMode(modelId, newSettings);
        }
        const supportsElements = kling.klingKind === 'omni' || kling.type === 'Image' && kling.modelName !== 'kling-v2-1' || kling.modelName === 'kling-3.0';
        const supportsVoices = kling.modelName === 'kling-4.0' || kling.modelName === 'kling-2.6' && kling.klingKind !== 'motion';
        if (!supportsElements) delete newSettings.klingOfficialElementIds;
        if (!supportsVoices) delete newSettings.klingOfficialVoiceIds;
    }

    if (nodeType === 'gen-image') {
        const batchCapableModels = [
            'nano-banana-2',
            'gemini-3.1-flash-image-preview',
            'gemini-nano-banana-2.1',
            GEMINI_NANO_BANANA_21_FAL_MODEL_ID,
            'gemini-nano-banana-3',
            NANO_BANANA_3_FAL_MODEL_ID,
            'gemini-3.1-flash-image-preview-fal',
            GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID,
            NANO_BANANA_2_FAL_MODEL_ID,
            MUSE_IMAGE_FAL_MODEL_ID,
            MAI_IMAGE_25_PRO_FAL_MODEL_ID,
            FIBO_2_GENERATE_FAL_MODEL_ID,
            QWEN_IMAGE_3_FAL_MODEL_ID,
            MINIMAX_H3_IMAGE_FAL_MODEL_ID,
            KLING_V4_IMAGE_FAL_MODEL_ID,
            KLING_V4_LONG_IMAGE_FAL_MODEL_ID,
            SEEDREAM_50_LITE_FAL_MODEL_ID,
            SEEDREAM_50_PRO_FAL_MODEL_ID,
            SEEDREAM_50_PRO_US_FAL_MODEL_ID,
            SEEDREAM_55_FAL_MODEL_ID,
            'gpt-image',
            'gpt-image-1.5',
            'gpt-image-2',
            'gpt-image-2.5-sunburst',
            'gpt-image-2.5-flare',
            'gpt-image-2.6-sunburst',
            'gpt-image-2.6-flare',
            'gpt-image-2.6-soon',
            'gpt-image-2.6-1k-soon',
            'gpt-image-2.5-1k-soon',
            'gpt-image-2-all',
            GPT_IMAGE_2_FAL_MODEL_ID,
            GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID,
            GPT_IMAGE_25_FLARE_FAL_MODEL_ID,
            GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID,
            'gpt-image-2.6-flare-fal',
            'flux-kontext',
            'z-image-official',
            Z_IMAGE_TURBO_FAL_MODEL_ID,
            MOSS_IMAGE_FAL_MODEL_ID,
            GROK_IMAGINE_IMAGE_20_MODEL_ID, // 官方 n≤10
            GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID, // Fal num_images≤4
            GROK_IMAGINE_IMAGE_FAL_MODEL_ID,
            GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID,
        ];
        if (!batchCapableModels.includes(modelId) && !isGrokImagineImage20UiModel(modelId) && !isGoogleImageOfficialModel(modelId)) {
            newSettings.batchSize = 1;
            newSettings.batchCount = 1;
        }
        Object.assign(newSettings, clampGenImageToolbarRatioSettings(modelId, newSettings));
        // GPT 自适应把 ratio 写成 auto，切回时仍需原比例（包括 GPT 不支持的宽高比）。
        if (newSettings.ratio === 'auto' && isGptImage2OfficialSizeUiModel(modelId) && previousRatio) {
            newSettings.ratioBeforeGptAuto = previousRatio;
        } else if (settings?.ratioBeforeGptAuto) {
            newSettings.ratioBeforeGptAuto = undefined;
        }
    }
    return newSettings;
}
