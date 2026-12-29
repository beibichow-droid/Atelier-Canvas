/**
 * 分镜图表节点：图片模型比例/分辨率与 AI 绘画节点、generateChartBatch 发送逻辑对齐。
 */
import { getRatiosForModel, getResolutionsForModel } from '../config/api.constants';
import {
    normalizeGptImage2AspectRatio,
    normalizeGptImage2Resolution,
    getGptImage2ParamsFromOfficialSize,
} from './gptImage2OfficialSize';
import {
    normalizeGptImage2AllNodeSettings,
    normalizeGptImage2NodeSettings,
} from './modelSettingsMemory';
import { resolveToolbarRatioLabelForModel } from './genImageRatioLabel';
import {
    isGptImage2AllModel,
    isGptImage2TieredChannelModel,
    isGptImage2OfficialFormatModel,
    isGptImage2ApiModel,
    resolveGptImageFamilyApiQuality,
    getGptImageFamilyQualityLabels,
} from './gptImage2OfficialSize';
import { isAnyGptImageFalModel, isGptImage2FalModel, isGptImage25FalModel, normalizeAnyGptImageFalNodeSettings, GPT_IMAGE_2_FAL_QUALITY_LABELS } from './gptImage2Fal';

function isGptImage2OfficialChartModel(modelId: string): boolean {
    return (
        isGptImage2OfficialFormatModel(modelId) ||
        isGptImage2TieredChannelModel(modelId) ||
        isAnyGptImageFalModel(modelId)
    );
}

/** 分镜图表批量：GPT Image 2 官方系在 getRatiosForModel 为空时解析比例 */
export function resolveChartBatchRatioSel(
    modelId: string,
    chartRatio: string,
    base?: Record<string, unknown>,
): string {
    const rawR = (chartRatio || '').trim() || 'Auto';
    const rOpts = getRatiosForModel(modelId);
    if (rOpts.length > 0) {
        return rOpts.includes(rawR) ? rawR : (rOpts[0] ?? '1:1');
    }

    if (!isGptImage2OfficialChartModel(modelId)) {
        return rawR || '1:1';
    }

    const storedAr = String(base?.gptImage2AspectRatio || '').trim();
    if (storedAr) {
        return normalizeGptImage2AspectRatio(storedAr);
    }

    const fromNodeRatio = String(base?.ratio || '').trim();
    const ratioCandidate = rawR !== 'Auto' && rawR.toLowerCase() !== 'auto' ? rawR : fromNodeRatio;
    if (/^\d+\s*[xX]\s*\d+$/i.test(ratioCandidate)) {
        const parsed = getGptImage2ParamsFromOfficialSize(
            ratioCandidate.toLowerCase().replace(/\s/g, ''),
        );
        if (parsed) return parsed.aspectRatio;
    }
    if (/^\d+:\d+$/.test(ratioCandidate.replace(/\s/g, ''))) {
        return normalizeGptImage2AspectRatio(ratioCandidate.replace(/\s/g, ''));
    }
    if (ratioCandidate && ratioCandidate.toLowerCase() !== 'auto') {
        return normalizeGptImage2AspectRatio(ratioCandidate);
    }
    return '1:1';
}

/** 分镜图表批量：GPT Image 2 优先读 gptImage2Resolution，避免误用通用 resolution 默认 2K */
export function resolveChartBatchResolutionSel(
    modelId: string,
    chartResolution: string,
    base?: Record<string, unknown>,
): string {
    const resOpts = getResolutionsForModel(modelId);
    let resSel = (chartResolution || '').trim() || '2K';

    if (isGptImage2OfficialChartModel(modelId)) {
        const g2res = String(base?.gptImage2Resolution || '').trim();
        if (g2res) {
            resSel = g2res;
        } else {
            const ratioRaw = String(base?.ratio || chartResolution || '').trim();
            if (/^\d+\s*[xX]\s*\d+$/i.test(ratioRaw)) {
                const parsed = getGptImage2ParamsFromOfficialSize(
                    ratioRaw.toLowerCase().replace(/\s/g, ''),
                );
                if (parsed) resSel = parsed.resolution;
            }
        }
        return resSel;
    }

    if (resOpts.length > 0) {
        resSel = resOpts.includes(resSel) ? resSel : (resOpts[0] ?? '2K');
    }
    return resSel;
}

/** 批量生成时合并到节点 settings，供 buildRequest 读取（尤其 GPT Image 2 读 node.settings 而非仅函数参数） */
export function mergeChartBatchImageNodeSettings(
    base: Record<string, unknown> | undefined,
    modelId: string,
    chartRatio: string,
    chartResolution: string,
): Record<string, unknown> {
    const out: Record<string, unknown> = { ...(base || {}) };
    const ratioSel = resolveChartBatchRatioSel(modelId, chartRatio, base);
    const resSel = resolveChartBatchResolutionSel(modelId, chartResolution, base);

    out.ratio = ratioSel;
    out.resolution = resSel;

    if (
        isGptImage2OfficialFormatModel(modelId) ||
        isGptImage2TieredChannelModel(modelId) ||
        isAnyGptImageFalModel(modelId)
    ) {
        const ar = normalizeGptImage2AspectRatio(ratioSel === 'Auto' ? '1:1' : ratioSel);
        let g2r = normalizeGptImage2Resolution(resSel);
        if (isGptImage2TieredChannelModel(modelId)) {
            if (g2r === 'auto' || g2r === 'custom') g2r = '1k';
            if (g2r !== '1k' && g2r !== '2k' && g2r !== '4k') g2r = '1k';
        }
        out.gptImage2AspectRatio = ar;
        out.gptImage2Resolution = g2r;
        if (isGptImage2TieredChannelModel(modelId)) {
            normalizeGptImage2AllNodeSettings(out);
        } else if (isGptImage2OfficialFormatModel(modelId)) {
            normalizeGptImage2NodeSettings(out);
        } else if (isAnyGptImageFalModel(modelId)) {
            normalizeAnyGptImageFalNodeSettings(modelId, out);
        } else {
            out.ratio = ratioSel === 'Auto' ? 'Auto' : ratioSel;
        }
    }

    return out;
}

/** 将当前 settings 约束到模型支持的比例/分辨率（写入节点，避免 UI 与发送不一致） */
export function clampStoryboardChartImageSettings(
    modelId: string,
    prev: Record<string, unknown> | undefined,
): Record<string, unknown> {
    const out: Record<string, unknown> = { ...(prev || {}) };
    const rOpts = getRatiosForModel(modelId);
    const isGpt2Official =
        isGptImage2OfficialFormatModel(modelId) || isGptImage2TieredChannelModel(modelId) || isAnyGptImageFalModel(modelId);
    const rawRatio = String(out.ratio ?? 'Auto').trim() || 'Auto';
    let ratio = isGpt2Official ? rawRatio : resolveToolbarRatioLabelForModel(modelId, rawRatio);
    const isWxH = /^\d+\s*[xX]\s*\d+$/i.test(ratio);
    if (
        !rOpts.includes(ratio) &&
        !(isGpt2Official && (isWxH || /^\d+:\d+$/.test(ratio.replace(/\s/g, ''))))
    ) {
        ratio = rOpts[0] ?? '1:1';
    }
    if (ratio !== rawRatio) {
        out.ratio = ratio;
    }

    const resOpts = getResolutionsForModel(modelId);
    let resolution = String(out.resolution ?? '').trim();
    if (resOpts.length > 0) {
        if (!resOpts.includes(resolution)) {
            out.resolution = resOpts[0] ?? '2K';
        }
    } else if (!resolution) {
        out.resolution = '2K';
    }

    if (isGptImage2OfficialFormatModel(modelId)) {
        normalizeGptImage2NodeSettings(out);
    } else if (isAnyGptImageFalModel(modelId)) {
        normalizeAnyGptImageFalNodeSettings(modelId, out);
    } else if (isGptImage2TieredChannelModel(modelId)) {
        const ar = normalizeGptImage2AspectRatio(ratio === 'Auto' ? '1:1' : ratio);
        out.gptImage2AspectRatio = ar;
        let g2res = normalizeGptImage2Resolution(String(out.gptImage2Resolution || out.resolution || '1k'));
        if (g2res === 'auto' || g2res === 'custom') g2res = '1k';
        if (g2res !== '1k' && g2res !== '2k' && g2res !== '4k') g2res = '1k';
        out.gptImage2Resolution = g2res;
        normalizeGptImage2AllNodeSettings(out);
    }

    return out;
}

/** 工具栏右侧「比例·分辨率」摘要（与 AI 绘画节点可读性一致） */
export function formatStoryboardChartRatioResSummary(
    modelId: string,
    settings: Record<string, unknown> | undefined,
): string {
    const s = settings || {};
    let ratioLabel = String(s.ratio ?? 'Auto').trim() || 'Auto';
    if (/^\d+\s*[xX]\s*\d+/i.test(ratioLabel) && s.gptImage2AspectRatio) {
        ratioLabel = String(s.gptImage2AspectRatio).trim();
    }
    let resLabel = String(s.resolution ?? '2K').trim() || '2K';
    if (isGptImage2OfficialFormatModel(modelId) || isAnyGptImageFalModel(modelId)) {
        const g2 = String(s.gptImage2Resolution || '').trim().toLowerCase();
        if (g2 === 'auto') {
            ratioLabel = 'Auto';
            resLabel = '';
        } else if (g2 === 'custom') {
            const wxh = String(s.gptImage2CustomSize || s.ratio || '').trim();
            resLabel = wxh ? wxh.replace('x', '×') : '自定义';
        } else if (g2) {
            resLabel = g2.toUpperCase();
        }
    }
    if (isGptImage2TieredChannelModel(modelId)) {
        const g2res = String(s.gptImage2Resolution || '1k').trim().toLowerCase();
        if (g2res) resLabel = g2res.toUpperCase();
    }
    if (isGptImage2ApiModel(modelId) || isGptImage25FalModel(modelId)) {
        const q = resolveGptImageFamilyApiQuality(modelId, s.gptImageQuality as string);
        const qLabel = getGptImageFamilyQualityLabels(modelId)[q] || q;
        if (ratioLabel === 'Auto') return `Auto·${qLabel}`;
        return `${ratioLabel}·${resLabel}·${qLabel}`;
    }
    if (isGptImage2FalModel(modelId)) {
        const q = String(s.gptImageQuality || 'high');
        const qLabel = GPT_IMAGE_2_FAL_QUALITY_LABELS[q] || q;
        if (ratioLabel === 'Auto') return `Auto·${qLabel}`;
        return `${ratioLabel}·${resLabel}·${qLabel}`;
    }
    if ((modelId.includes('gpt-image') || modelId.includes('gpt-4o-image')) && !modelId.includes('gpt-image-2') && getResolutionsForModel(modelId).length === 0) {
        const q = String(s.gptImageQuality || 'standard');
        resLabel = q === 'hd' ? 'HD' : 'Std';
    }
    return `${ratioLabel}·${resLabel}`;
}
