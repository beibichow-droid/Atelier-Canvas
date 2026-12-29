import { useMemo } from 'react';
import type { ApiConfig } from '../../../../config/api.types';
import type { CanvasNode } from '../../../../types';
import { apiConfigManager } from '../../../../config';
import {
    isAnyNanoBananaFalModel,
    isGemini31FlashImageFalModel,
    isGemini31FlashLiteImageFalModel,
    isGeminiNanoBanana21FalModel,
    isAnyGptImageFalModel,
    isKlingV25TurboUiModel,
    isKlingV26UiModel,
    isKlingV3UiModel,
    isNanoBanana2FalModel,
    isNanoBananaFalModel,
    isMuseImageFalModel,
    isMaiImage25ProFalModel,
    isQwenImage3FalModel,
    isMiniMaxH3ImageFalModel,
} from '../../../../config/api.constants';
import { type MediaHostingProvider } from '../../../../utils/mediaHostingOss';
import { formatPlatformGroupDisplayLabel } from '../../../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../../../hooks/usePlatformGroupTokens';
import {
    buildGenParamsFoldSummary,
    estimateGenImageToolbarReservedPx,
} from '../../../../utils/genImageToolbarLayout';
import { GPT_IMAGE_2_FAL_FORMAT_LABELS } from '../../../../utils/gptImage2Fal';
import { NANO_BANANA_2_FAL_FORMAT_LABELS } from '../../../../utils/nanoBanana2Fal';
import { NANO_BANANA_2_FLASH_FAL_FORMAT_LABELS } from '../../../../utils/nanoBanana2FlashFal';
import { NANO_BANANA_21_FAL_FORMAT_LABELS } from '../../../../utils/nanoBanana21Fal';
import { NANO_BANANA_LITE_FAL_FORMAT_LABELS } from '../../../../utils/nanoBananaLiteFal';
import { NANO_BANANA_FAL_FORMAT_LABELS } from '../../../../utils/nanoBananaFal';
import { MUSE_IMAGE_FAL_FORMAT_LABELS } from '../../../../utils/museImageFal';
import { MAI_IMAGE_25_PRO_FAL_FORMAT_LABELS } from '../../../../utils/maiImage25ProFal';
import { QWEN_IMAGE_3_FAL_FORMAT_LABELS } from '../../../../utils/qwenImage3Fal';
import { MINIMAX_H3_IMAGE_FAL_FORMAT_LABELS } from '../../../../utils/minimaxH3ImageFal';
import { isGptImage2OfficialSizeUiModel } from '../../../../utils/gptImage2OfficialSize';
import {
    resolveGenToolbarModelFlags,
    resolveGenToolbarRatioOptions,
    resolveGenToolbarResolutionOptions,
} from '../utils/genToolbarDerivedState';

export type UseGenToolbarLayoutStateParams = {
    node: CanvasNode;
    currentModel: string;
    currentModelConfig?: ApiConfig;
    isModelHiddenInList?: (modelId: string) => boolean;
    globalOssUploadEnabled: boolean;
    ossConfigured: boolean;
    mediaHostingProvider: MediaHostingProvider;
};

/** 底栏布局推导：compact 模式、预留宽度、平台组 UI、比例/分辨率选项 */
export function useGenToolbarLayoutState({
    node,
    currentModel,
    currentModelConfig,
    isModelHiddenInList,
    globalOssUploadEnabled: _globalOssUploadEnabled,
    ossConfigured: _ossConfigured,
    mediaHostingProvider: _mediaHostingProvider,
}: UseGenToolbarLayoutStateParams) {
    const modelFlags = resolveGenToolbarModelFlags(currentModel);
    const usesGptStyleSizeUi =
        node.type === 'gen-image' &&
        (isGptImage2OfficialSizeUiModel(currentModel) || currentModel === 'codex-image');
    const ratioOptions = resolveGenToolbarRatioOptions(currentModel);
    const resolutionOptions = resolveGenToolbarResolutionOptions(currentModel);

    const nodePlatformGroup = String(
        (node.settings as Record<string, unknown> | undefined)?.platformGroup || '',
    ).trim();
    const uiResolution = String(node.settings?.resolution ?? 'Auto');
    const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
    const isCurrentModelHidden = isModelHiddenInList?.(currentModel) ?? false;
    const showGatewayKeyPicker = useShowGatewayKeyPicker(currentModelConfig, globalBaseUrl);
    const showThirdPartyPlatformUi =
        currentModel !== 'codex-image' &&
        showGatewayKeyPicker &&
        !isCurrentModelHidden;

    const isKlingVideoToolbar =
        node.type === 'gen-video' &&
        (modelFlags.isKlingOmni ||
            isKlingV25TurboUiModel(currentModel) ||
            isKlingV26UiModel(currentModel) ||
            isKlingV3UiModel(currentModel));
    const isCompactVideoToolbar = isKlingVideoToolbar;
    const isDenseImageToolbar =
        node.type === 'gen-image' &&
        (isAnyNanoBananaFalModel(currentModel) ||
            isAnyGptImageFalModel(currentModel) ||
            isMuseImageFalModel(currentModel) ||
            isMaiImage25ProFalModel(currentModel) ||
            isQwenImage3FalModel(currentModel) ||
            isMiniMaxH3ImageFalModel(currentModel));
    const isCompactToolbar = isCompactVideoToolbar || isDenseImageToolbar;

    const isGenImageToolbarCompact =
        node.type === 'gen-image' &&
        (isCompactToolbar || usesGptStyleSizeUi);
    const isGenVideoToolbarCompact = node.type === 'gen-video';
    const isGenNodeToolbarCompact = isGenImageToolbarCompact || isGenVideoToolbarCompact;

    const paramsFoldSummary = useMemo(() => {
        const settings = (node.settings || {}) as Record<string, unknown>;
        const parts: Array<string | null> = [];
        if (currentModel === 'codex-image') {
            parts.push('Codex');
        } else if (showThirdPartyPlatformUi) {
            parts.push(formatPlatformGroupDisplayLabel(nodePlatformGroup || 'default'));
        }
        if (
            node.type === 'gen-image' &&
            (isAnyNanoBananaFalModel(currentModel) ||
                isMuseImageFalModel(currentModel) ||
                isMaiImage25ProFalModel(currentModel) ||
                isQwenImage3FalModel(currentModel) ||
                isMiniMaxH3ImageFalModel(currentModel))
        ) {
            const fmtKey = String(settings.gptImageOutputFormat || 'png').toLowerCase();
            const fmtLabels = isMiniMaxH3ImageFalModel(currentModel)
                ? MINIMAX_H3_IMAGE_FAL_FORMAT_LABELS
                : isQwenImage3FalModel(currentModel)
                ? QWEN_IMAGE_3_FAL_FORMAT_LABELS
                : isMaiImage25ProFalModel(currentModel)
                  ? MAI_IMAGE_25_PRO_FAL_FORMAT_LABELS
                  : isMuseImageFalModel(currentModel)
                    ? MUSE_IMAGE_FAL_FORMAT_LABELS
                    : isNanoBananaFalModel(currentModel)
                      ? NANO_BANANA_FAL_FORMAT_LABELS
                      : isGemini31FlashLiteImageFalModel(currentModel)
                        ? NANO_BANANA_LITE_FAL_FORMAT_LABELS
                        : isGeminiNanoBanana21FalModel(currentModel)
                          ? NANO_BANANA_21_FAL_FORMAT_LABELS
                        : isGemini31FlashImageFalModel(currentModel)
                          ? NANO_BANANA_2_FLASH_FAL_FORMAT_LABELS
                          : isNanoBanana2FalModel(currentModel)
                            ? NANO_BANANA_2_FAL_FORMAT_LABELS
                            : GPT_IMAGE_2_FAL_FORMAT_LABELS;
            parts.push(fmtLabels[fmtKey] || 'PNG');
        }
        if (node.type === 'gen-image') {
            const rawBatchSize = Number(settings.batchSize || 1);
            if (Number.isFinite(rawBatchSize) && rawBatchSize > 0) {
                parts.push(`${Math.max(1, Math.floor(rawBatchSize))}×`);
            }
        }
        return buildGenParamsFoldSummary(parts);
    }, [node.type, node.settings, currentModel, showThirdPartyPlatformUi, nodePlatformGroup]);

    const genImageToolbarReservedPx = useMemo(() => {
        if (node.type !== 'gen-image' || !isGenImageToolbarCompact) return 0;
        return estimateGenImageToolbarReservedPx({
            paramLabels: ['···'],
        });
    }, [node.type, isGenImageToolbarCompact]);

    const genVideoToolbarReservedPx = useMemo(() => {
        if (node.type !== 'gen-video' || !isGenVideoToolbarCompact) return 0;
        return estimateGenImageToolbarReservedPx({
            paramLabels: ['···'],
        });
    }, [node.type, isGenVideoToolbarCompact]);

    const genNodeToolbarReservedPx = genImageToolbarReservedPx || genVideoToolbarReservedPx;

    return {
        ...modelFlags,
        ratioOptions,
        resolutionOptions,
        nodePlatformGroup,
        uiResolution,
        showThirdPartyPlatformUi,
        isGenNodeToolbarCompact,
        genNodeToolbarReservedPx,
        paramsFoldSummary,
    };
}

