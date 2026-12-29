/**
 * Agent 自动比例：源图吸附 → 用户指定 → 提问 → 模型默认。
 * 档位用当前画布模型的 getRatiosForModel，不是 Qiaodoumayi 那 5 个竖版固定值。
 */
import { geminiImageMode, geminiImageSettings } from '../config/geminiWebModels';
import { getRatiosForModel, RATIOS } from '../config/api.constants';
import {
    findNearestRatioLabel,
    parseImageSizeString,
    parseRatioLabel,
} from './cropAspectRatioRecommend';
import { CHAT_AGENT_RATIO_OPTIONS } from './chatAgentGenPrefs';

export type AgentRatioDecisionSource =
    | 'user_pref'
    | 'user_text'
    | 'ask'
    | 'source_snap'
    | 'model_default'
    | 'unresolved';

export type AgentRatioSourceSize = { width: number; height: number };

export type AgentRatioDecision = {
    ratio?: string;
    source: AgentRatioDecisionSource;
    sourceSize?: AgentRatioSourceSize;
};

const ORIENTATION_RE = /竖版|竖图|竖构图|phone\s*poster|portrait|横版|横图|横构图|landscape|方形|正方形|square/i;

export function listAgentRatioCandidates(modelId?: string, geminiImageFormat?: string): string[] {
    if (geminiImageMode(modelId)) return geminiImageSettings({ geminiImageFormat }).ratios;
    const fromModel = getRatiosForModel(modelId).filter((label) => label !== 'Auto' && parseRatioLabel(label));
    if (fromModel.length > 0) return fromModel;
    const fallback = CHAT_AGENT_RATIO_OPTIONS.filter((label) => label !== '智能' && parseRatioLabel(label));
    if (fallback.length > 0) return fallback;
    return RATIOS.filter((label) => label !== 'Auto' && parseRatioLabel(label));
}

export function clampRatioToCandidates(ratio: string | undefined, candidates: string[]): string | undefined {
    const raw = String(ratio || '').trim().replace(/\s+/g, '');
    if (!raw || raw === '智能' || /^auto$/i.test(raw)) return undefined;
    if (candidates.includes(raw)) return raw;
    const parsed = parseRatioLabel(raw);
    if (!parsed) return undefined;
    return findNearestRatioLabel(parsed.rw, parsed.rh, candidates);
}

export function extractExplicitRatioFromText(text: string, candidates?: string[]): string | undefined {
    const pool = candidates && candidates.length > 0 ? candidates : listAgentRatioCandidates();
    const value = String(text || '');
    if (!value.trim()) return undefined;
    const matches = [...value.matchAll(/(\d{1,2})\s*[:：]\s*(\d{1,2})/g)];
    for (const match of matches) {
        const label = `${match[1]}:${match[2]}`;
        const clamped = clampRatioToCandidates(label, pool);
        if (clamped) return clamped;
    }
    if (/竖版|竖图|竖构图|phone\s*poster|portrait/i.test(value)) {
        return clampRatioToCandidates('9:16', pool) || findNearestRatioLabel(9, 16, pool);
    }
    if (/横版|横图|横构图|landscape/i.test(value)) {
        return clampRatioToCandidates('16:9', pool) || findNearestRatioLabel(16, 9, pool);
    }
    if (/方形|正方形|square/i.test(value)) {
        return clampRatioToCandidates('1:1', pool) || findNearestRatioLabel(1, 1, pool);
    }
    return undefined;
}

export function parsePixelSizeFromFacts(text: string): AgentRatioSourceSize | null {
    const value = String(text || '');
    const labeled = /像素尺寸\s*[：:]\s*(\d{2,5})\s*[x×X*]\s*(\d{2,5})/.exec(value);
    const generic = /(\d{3,5})\s*[x×X]\s*(\d{3,5})/.exec(value);
    const match = labeled || generic;
    if (!match) return null;
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16) return null;
    return { width, height };
}

export function extractOrientationHint(text: string): 'portrait' | 'landscape' | 'square' | null {
    const value = String(text || '');
    if (!ORIENTATION_RE.test(value)) return null;
    if (/竖版|竖图|竖构图|phone\s*poster|portrait/i.test(value)) return 'portrait';
    if (/横版|横图|横构图|landscape/i.test(value)) return 'landscape';
    if (/方形|正方形|square/i.test(value)) return 'square';
    return null;
}

export function pickSourceSizeFromCanvasNodes(
    nodes: ReadonlyArray<{
        type?: string;
        width?: number;
        height?: number;
        hasMedia?: boolean;
        hasOutput?: boolean;
        isSelected?: boolean;
        imageSize?: unknown;
        settings?: { imageSize?: unknown };
    }>,
): AgentRatioSourceSize | null {
    const media = nodes.filter((node) => {
        const type = String(node.type || '');
        if (!['input-image', 'preview', 'gen-image'].includes(type)) return false;
        if (!(node.hasMedia || node.hasOutput)) return false;
        const fromLabel = parseImageSizeString(node.imageSize ?? node.settings?.imageSize);
        return Boolean(fromLabel && fromLabel.w >= 16 && fromLabel.h >= 16);
    });
    if (media.length === 0) return null;
    const selected = media.filter((node) => node.isSelected);
    const node = selected[0] || media[0];
    const labeled = parseImageSizeString(node.imageSize ?? node.settings?.imageSize);
    if (!labeled) return null;
    return { width: labeled.w, height: labeled.h };
}

export function snapRatioFromSourceSize(
    size: AgentRatioSourceSize,
    candidates: string[],
): string | undefined {
    if (!(size.width > 8 && size.height > 8) || candidates.length === 0) return undefined;
    return findNearestRatioLabel(size.width, size.height, candidates);
}

export function resolveAgentGenerationRatio(input: {
    prefsRatio?: string;
    userText?: string;
    askFeedback?: string;
    pixelFacts?: string;
    sourceSize?: AgentRatioSourceSize | null;
    modelId?: string;
    geminiImageFormat?: string;
    candidateRatios?: string[];
    requireDefault?: boolean;
}): AgentRatioDecision {
    const candidates = input.candidateRatios?.length
        ? input.candidateRatios
        : listAgentRatioCandidates(input.modelId, input.geminiImageFormat);

    const pref = clampRatioToCandidates(input.prefsRatio, candidates);
    if (pref) return { ratio: pref, source: 'user_pref' };

    const fromText = extractExplicitRatioFromText(input.userText || '', candidates);
    if (fromText) return { ratio: fromText, source: 'user_text' };

    const fromAsk = extractExplicitRatioFromText(input.askFeedback || '', candidates);
    if (fromAsk) return { ratio: fromAsk, source: 'ask' };

    const size = input.sourceSize || parsePixelSizeFromFacts(input.pixelFacts || '');
    if (size) {
        const snapped = snapRatioFromSourceSize(size, candidates);
        if (snapped) return { ratio: snapped, source: 'source_snap', sourceSize: size };
    }

    const orientation = extractOrientationHint(input.pixelFacts || '');
    if (orientation) {
        const dummy = orientation === 'portrait'
            ? { width: 9, height: 16 }
            : orientation === 'landscape'
              ? { width: 16, height: 9 }
              : { width: 1, height: 1 };
        const snapped = snapRatioFromSourceSize(dummy, candidates);
        if (snapped) return { ratio: snapped, source: 'source_snap', sourceSize: dummy };
    }

    if (input.requireDefault) {
        const fallback = candidates.includes('16:9')
            ? '16:9'
            : candidates.includes('1:1')
              ? '1:1'
              : candidates[0];
        return fallback ? { ratio: fallback, source: 'model_default' } : { source: 'unresolved' };
    }
    return { source: 'unresolved' };
}

export function isIntelligentAgentRatio(prefsRatio?: string): boolean {
    const raw = String(prefsRatio || '').trim();
    return !raw || raw === '智能' || /^auto$/i.test(raw);
}

/** 画布比例为「智能」且用户没写明画幅时必须提问。选项来自当前模型，不靠源图静默吸附。 */
export function shouldAskAgentRatio(input: {
    askMode?: 'auto' | 'inquire';
    prefsRatio?: string;
    userText?: string;
    askFeedback?: string;
    pixelFacts?: string;
    sourceSize?: AgentRatioSourceSize | null;
    modelId?: string;
    geminiImageFormat?: string;
}): boolean {
    if (!isIntelligentAgentRatio(input.prefsRatio)) return false;
    return !resolveAgentGenerationRatio({
        prefsRatio: input.prefsRatio,
        userText: input.userText,
        askFeedback: input.askFeedback,
        modelId: input.modelId,
        geminiImageFormat: input.geminiImageFormat,
        requireDefault: false,
    }).ratio;
}
