import type { CanvasNode } from '../../types';
import { getRatiosForModel, getResolutionsForModel } from '../../config/api.constants';
import { prepareGenModelSelection } from '../nodes/genImageVideo/prepareGenModelSelection';
import { prepareGenRatioChange, prepareGptImageSizeChange } from '../nodes/genImageVideo/prepareGenSizeChange';
import { prepareGenVideoResolutionChange } from '../nodes/genImageVideo/prepareGenVideoParamChange';
import { hasCompactGenDisplayedMedia } from '../nodes/genImageVideo/utils/compactPreviewUtils';
import { resolveToolbarRatioLabelForModel } from '../../utils/genImageRatioLabel';
import { resolveVideoToolbarParamOptions } from '../../utils/genVideoSettingsParams';
import {
    GPT_IMAGE_2_ASPECT_RATIO_CHOICES,
    getGptImage2OfficialSizeFromParams,
    getGptImage2ParamsFromOfficialSize,
    isGptImage2OfficialSizeUiModel,
    isGptImage2TieredChannelModel,
    normalizeGptImage2AspectRatio,
    normalizeGptImage2Resolution,
    type GptImage2Resolution,
} from '../../utils/gptImage2OfficialSize';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';

export type BoxSelectGenKind = 'gen-image' | 'gen-video' | 'text-node' | 'custom-agent';

export function isBoxSelectGenNode(node: CanvasNode): node is CanvasNode & { type: BoxSelectGenKind } {
    return node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'text-node' || node.type === 'custom-agent';
}

export function isChatBoxSelectKind(kind: BoxSelectGenKind): kind is 'text-node' | 'custom-agent' {
    return kind === 'text-node' || kind === 'custom-agent';
}

export function sharedField<T extends { settings?: CanvasNode['settings'] }>(
    nodes: readonly T[],
    read: (node: T) => string,
): string | null {
    if (!nodes.length) return null;
    const first = read(nodes[0]);
    return nodes.every((node) => read(node) === first) ? first : null;
}

export function readGenModelId(node: { settings?: CanvasNode['settings'] }): string {
    return String(node.settings?.model || '').trim();
}

export function readChatModelId(node: { type?: string; settings?: CanvasNode['settings'] }): string {
    if (node.type === 'custom-agent') return String(node.settings?.modelStage1 || '').trim();
    return String(node.settings?.textNodeChatModel || '').trim();
}

/** 与单节点切 Chat 模型相同：写入模型，并带上该模型记忆的 Key 分组。 */
export function buildChatModelPatch(node: CanvasNode, modelId: string): Partial<CanvasNode> {
    const nextGroup = getModelSettings(modelId)?.platformGroup || PLATFORM_GROUP_AUTO;
    if (node.type === 'custom-agent') {
        return { settings: { modelStage1: modelId, platformGroup: nextGroup } };
    }
    return { settings: { textNodeChatModel: modelId, platformGroup: nextGroup } };
}

export function readGenRatio(node: { settings?: CanvasNode['settings'] }): string {
    return String(node.settings?.ratio || '').trim();
}

export function readGenPlatformGroup(node: { settings?: CanvasNode['settings'] }): string {
    return String(node.settings?.platformGroup || '').trim();
}

/** 与单节点切模型相同：写入模型记忆参数，并把当前比例收到新模型支持的列表里。 */
export function buildGenModelPatch(node: CanvasNode, modelId: string): Partial<CanvasNode> {
    const settings = prepareGenModelSelection(node.type, node.settings, modelId);
    const ratios = getRatiosForModel(modelId);
    const current = String(settings.ratio || '').trim();
    if (ratios.length && !ratios.includes(current)) settings.ratio = ratios[0];
    return { settings: settings as CanvasNode['settings'] };
}

/** 与单节点改比例相同：无成片时连外框一起变，已有成片只改设置。 */
export function buildGenRatioPatch(node: CanvasNode, ratio: string): Partial<CanvasNode> {
    const modelId = readGenModelId(node);
    const ratios = getRatiosForModel(modelId);
    const next = ratios.includes(ratio) ? ratio : ratios[0] || ratio;
    return prepareGenRatioChange(node, hasCompactGenDisplayedMedia(node), next).updates as Partial<CanvasNode>;
}

export function buildGenKeyPatch(group: string): Partial<CanvasNode> {
    return { settings: { platformGroup: group } };
}

/** 比例只展示画幅（16:9）。GPT Image 的像素档改由分辨率承担。 */
export function listBatchAspectRatios(modelId: string): string[] {
    if (isGptImage2OfficialSizeUiModel(modelId)) return [...GPT_IMAGE_2_ASPECT_RATIO_CHOICES];
    return getRatiosForModel(modelId);
}

export function readBatchAspectRatio(node: CanvasNode): string {
    const modelId = readGenModelId(node);
    if (isGptImage2OfficialSizeUiModel(modelId)) {
        const raw = String(node.settings?.ratio || '').trim();
        const fromSize = raw && raw.toLowerCase() !== 'auto' ? getGptImage2ParamsFromOfficialSize(raw) : null;
        return normalizeGptImage2AspectRatio(
            String(node.settings?.gptImage2AspectRatio || '') || fromSize?.aspectRatio || '1:1',
        );
    }
    return resolveToolbarRatioLabelForModel(modelId, readGenRatio(node));
}

function gptResolutionChoices(modelId: string): GptImage2Resolution[] {
    return isGptImage2TieredChannelModel(modelId) ? ['1k', '2k', '4k'] : ['auto', '1k', '2k', '4k'];
}

export function listBatchResolutions(
    modelId: string,
    nodeType: CanvasNode['type'],
    settings?: Record<string, unknown>,
): Array<{ value: string; label: string }> {
    if (isGptImage2OfficialSizeUiModel(modelId)) {
        return gptResolutionChoices(modelId).map((value) => ({
            value,
            label: value === 'auto' ? 'Auto' : value.toUpperCase(),
        }));
    }
    if (nodeType === 'gen-video') {
        const params = resolveVideoToolbarParamOptions(modelId, settings || {});
        if (!params.showResolutionSection) return [];
        return params.resolutionOptions.map((value) => ({ value, label: value }));
    }
    return getResolutionsForModel(modelId).map((value) => ({ value, label: value }));
}

export function readBatchResolution(node: CanvasNode): string {
    const modelId = readGenModelId(node);
    const settings = (node.settings || {}) as Record<string, unknown>;
    if (isGptImage2OfficialSizeUiModel(modelId)) {
        const raw = String(settings.ratio || '').trim();
        const fromSize = raw && raw.toLowerCase() !== 'auto' ? getGptImage2ParamsFromOfficialSize(raw) : null;
        const fallback = isGptImage2TieredChannelModel(modelId) ? '1k' : 'auto';
        let resolution = normalizeGptImage2Resolution(
            String(settings.gptImage2Resolution || '') || fromSize?.resolution || fallback,
        );
        if (isGptImage2TieredChannelModel(modelId) && (resolution === 'auto' || resolution === 'custom')) resolution = '1k';
        if (resolution === 'custom') resolution = fromSize?.resolution || '2k';
        return resolution;
    }
    if (node.type === 'gen-video') return resolveVideoToolbarParamOptions(modelId, settings).selectedResolution;
    return String(settings.resolution || '').trim();
}

function buildGptSizePatch(node: CanvasNode, aspect: string, resolution: string): Partial<CanvasNode> {
    const modelId = readGenModelId(node);
    const ar = normalizeGptImage2AspectRatio(aspect);
    const res = normalizeGptImage2Resolution(resolution);
    const ratioVal = res === 'auto'
        ? 'auto'
        : isGptImage2TieredChannelModel(modelId) && (res === '2k' || res === '4k')
            ? ar
            : getGptImage2OfficialSizeFromParams(ar, res) || 'auto';
    return prepareGptImageSizeChange(node, hasCompactGenDisplayedMedia(node), {
        gptImage2AspectRatio: ar,
        gptImage2Resolution: res,
        ratio: ratioVal,
        gptImage2CustomSize: undefined,
        previewActualSize: undefined,
        previewSize: undefined,
        imageSize: undefined,
    }).updates as Partial<CanvasNode>;
}

export function buildGenAspectPatch(node: CanvasNode, aspect: string): Partial<CanvasNode> {
    const modelId = readGenModelId(node);
    if (isGptImage2OfficialSizeUiModel(modelId)) return buildGptSizePatch(node, aspect, readBatchResolution(node));
    return buildGenRatioPatch(node, aspect);
}

export function buildGenResolutionPatch(node: CanvasNode, resolution: string): Partial<CanvasNode> {
    const modelId = readGenModelId(node);
    if (isGptImage2OfficialSizeUiModel(modelId)) return buildGptSizePatch(node, readBatchAspectRatio(node), resolution);
    if (node.type === 'gen-video') {
        const settings = (node.settings || {}) as Record<string, unknown>;
        const params = resolveVideoToolbarParamOptions(modelId, settings);
        return { settings: prepareGenVideoResolutionChange(modelId, settings, resolution, params.resolutionField).settings as CanvasNode['settings'] };
    }
    return { settings: { resolution } };
}
