import { isGptImage26SoonModel, isGptImage26_1kSoonModel, isGptImage25_1kSoonModel } from '../../../utils/gptImage26Soon';
import { getJimengCanvasModel, getJimengCanvasQuality } from '../../../utils/jimengCanvasModels';
import { getOfficialImageConfig } from '../../../config/officialImageModels';
import { getRunwareConfig } from '../../../config/runwareModels';
import {
    isGrokImagineImage20UiModel, isGptImage2FalModel, isGptImage25FalModel,
    GROK_IMAGE_QUALITY_OPTIONS, GROK_IMAGE_QUALITY_LABELS, resolveGrokImageQuality,
} from '../../../config/api.constants';
import { isGptImage2ApiModel, getGptImageFamilyQualityOptions, getGptImageFamilyQualityLabels, resolveGptImageFamilyApiQuality } from '../../../utils/gptImage2OfficialSize';
import { GPT_IMAGE_2_FAL_QUALITY_LABELS } from '../../../utils/gptImage2Fal';
import { getCustomModelConfig, resolveModelUiTemplateId } from '../../../config/customModelTemplates';
import { OPENROUTER_IMAGE_QUALITY_LABELS, getOpenRouterImageModel, resolveOpenRouterImageQuality } from '../../../config/openRouterImageModels';

type QualityValues = { grokImageQuality?: string; gptImageQuality?: string };

/** 保留原先的按需读取范围：fal 和旧版 GPT 不从记忆补质量默认值。 */
export function usesGenQualityMemory(nodeType: string, model: string): boolean {
    model = resolveModelUiTemplateId(getCustomModelConfig(model), model);
    return nodeType === 'gen-image' && (isGrokImagineImage20UiModel(model) ||
        isGptImage2ApiModel(model) || isGptImage25FalModel(model));
}

/** 只派生选项、选中值和字段；不读取存储或写入节点。 */
export function resolveGenQualityControls(nodeType: string, currentModel: string, settings?: QualityValues, memory?: QualityValues | null) {
    // Soon gpt-image-2.5-1k：quality 为 auto / low / medium / high
    if (nodeType === 'gen-image' && isGptImage25_1kSoonModel(currentModel)) {
        const values = ['auto', 'low', 'medium', 'high'];
        const labels: Record<string, string> = { auto: '自动', low: '低', medium: '中', high: '高' };
        const selected = settings?.gptImageQuality || memory?.gptImageQuality || 'auto';
        return { options: values.map(value => ({ value, label: labels[value] })),
            selected: values.includes(selected) ? selected : 'auto', field: 'gptImageQuality' as const };
    }
    // Soon gpt-image-2.6-1k：quality 为 auto / low
    if (nodeType === 'gen-image' && isGptImage26_1kSoonModel(currentModel)) {
        const values = ['auto', 'low'];
        const labels: Record<string, string> = { auto: '自动', low: '低' };
        const selected = settings?.gptImageQuality || memory?.gptImageQuality || 'auto';
        return { options: values.map(value => ({ value, label: labels[value] })),
            selected: values.includes(selected) ? selected : 'auto', field: 'gptImageQuality' as const };
    }
    const jimeng = nodeType === 'gen-image' ? getJimengCanvasModel(currentModel)?.qualities : undefined;
    if (jimeng) {
        const labels: Record<string, string> = { auto: '自动', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' };
        return { options: ['auto', ...jimeng].map(value => ({ value, label: labels[value] || value })),
            selected: getJimengCanvasQuality(currentModel, settings?.gptImageQuality) || 'auto', field: 'gptImageQuality' as const };
    }
    const official = getOfficialImageConfig(currentModel);
    if (nodeType === 'gen-image' && official?.qualities?.length) {
        const selected = settings?.gptImageQuality || memory?.gptImageQuality || 'auto';
        const labels: Record<string, string> = { auto: '自动', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高' };
        return { options: official.qualities.map(value => ({ value, label: labels[value] || value })),
            selected: official.qualities.includes(selected) ? selected : 'auto', field: 'gptImageQuality' as const };
    }
    const custom = getCustomModelConfig(currentModel) || getRunwareConfig(currentModel);
    if (custom?.customProtocol && !JSON.stringify(custom.customProtocol.body).includes('"$quality"')) return { options: undefined, selected: undefined, field: 'gptImageQuality' as const };
    if (custom?.qualities?.length) return { options: custom.qualities.map((value) => ({ value, label: value })), selected: custom.qualities.includes(settings?.gptImageQuality || '') ? settings!.gptImageQuality : custom.qualities[0], field: 'gptImageQuality' as const };
    currentModel = resolveModelUiTemplateId(custom, currentModel);
    const openRouterImage = getOpenRouterImageModel(currentModel);
    if (nodeType === 'gen-image' && openRouterImage?.quality.length) {
        const selected = resolveOpenRouterImageQuality(currentModel, settings?.gptImageQuality);
        return {
            options: openRouterImage.quality.map(value => ({ value, label: OPENROUTER_IMAGE_QUALITY_LABELS[value] || value })),
            selected,
            field: 'gptImageQuality' as const,
        };
    }
    /** GPT / Grok Imagine 2.0 质量档：并入比例/画质合并弹层 */
    const showGrokQuality =
        nodeType === 'gen-image' && isGrokImagineImage20UiModel(currentModel);
    // Soon gpt-image-2.6 线路不提供 quality
    const showGptQuality =
        nodeType === 'gen-image' &&
        !showGrokQuality &&
        !isGptImage26SoonModel(currentModel) &&
        (isGptImage2FalModel(currentModel) ||
            isGptImage25FalModel(currentModel) ||
            isGptImage2ApiModel(currentModel) ||
            ((currentModel.includes('gpt-image') || currentModel.includes('gpt-4o-image')) &&
                !isGptImage2ApiModel(currentModel)));
    const gptQualityOptions = showGrokQuality
        ? GROK_IMAGE_QUALITY_OPTIONS.map((q) => ({
              value: q,
              label: GROK_IMAGE_QUALITY_LABELS[q] || q,
          }))
        : showGptQuality
          ? (isGptImage2ApiModel(currentModel) ||
                isGptImage25FalModel(currentModel)
                ? [...getGptImageFamilyQualityOptions(currentModel)]
                : isGptImage2FalModel(currentModel)
                  ? ['auto', 'high', 'medium', 'low']
                  : ['standard', 'hd']
            ).map((q) => ({
                value: q,
                label: isGptImage2FalModel(currentModel)
                    ? GPT_IMAGE_2_FAL_QUALITY_LABELS[q] || q
                    : isGptImage2ApiModel(currentModel) || isGptImage25FalModel(currentModel)
                      ? getGptImageFamilyQualityLabels(currentModel)[q] || q
                      : q === 'hd'
                        ? 'HD'
                        : 'Std',
            }))
        : undefined;
    const selectedGptQuality = showGrokQuality
        ? resolveGrokImageQuality(
              settings?.grokImageQuality as string,
              memory?.grokImageQuality,
          )
        : showGptQuality
          ? isGptImage2ApiModel(currentModel) || isGptImage25FalModel(currentModel)
              ? resolveGptImageFamilyApiQuality(
                    currentModel,
                    settings?.gptImageQuality as string,
                    memory?.gptImageQuality,
                )
              : String(
                    (settings?.gptImageQuality as string) ||
                        (isGptImage2FalModel(currentModel) ? 'high' : 'standard'),
                )
          : undefined;
    return { options: gptQualityOptions, selected: selectedGptQuality,
        field: showGrokQuality ? 'grokImageQuality' as const : 'gptImageQuality' as const };
}
