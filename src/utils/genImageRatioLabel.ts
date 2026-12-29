import { getRatiosForModel } from '../config/api.constants';
import {
    getGptImage2ParamsFromOfficialSize,
    isGptImage2OfficialSizeUiModel,
} from './gptImage2OfficialSize';

const WXH_RATIO_RE = /^\d+\s*[xX×]\s*\d+$/i;

function normalizeWxH(raw: string): string {
    return raw.toLowerCase().replace(/\s/g, '').replace('×', 'x');
}

/** 按宽高比就近匹配模型可选比例 */
function approximateAspectRatioLabel(w: number, h: number, options: readonly string[]): string | null {
    if (!w || !h) return null;
    const target = w / h;
    let best: string | null = null;
    let bestDiff = Infinity;
    for (const opt of options) {
        if (opt === 'Auto') continue;
        // 支持 19.5:9 等小数比例（xAI Grok Imagine）
        const m = opt.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
        if (!m) continue;
        const rw = Number(m[1]);
        const rh = Number(m[2]);
        if (!rw || !rh) continue;
        const diff = Math.abs(target - rw / rh);
        if (diff < bestDiff) {
            bestDiff = diff;
            best = opt;
        }
    }
    return best;
}

/**
 * 将节点 ratio 解析为当前模型底栏应展示的比例标签。
 * GPT Image 2 等 WxH 档模型原样返回；其它模型会把 2048x1152 等反查为 16:9。
 */
export function resolveToolbarRatioLabelForModel(
    modelId: string | undefined,
    ratio: string | null | undefined,
): string {
    const id = String(modelId || '').trim();
    const raw = String(ratio ?? '').trim();
    const ratioOptions = getRatiosForModel(id);

    if (isGptImage2OfficialSizeUiModel(id)) {
        return raw || 'Auto';
    }

    if (!raw) {
        return ratioOptions.includes('Auto') ? 'Auto' : ratioOptions[0] || 'Auto';
    }

    if (ratioOptions.includes(raw)) {
        return raw;
    }

    if (raw.toLowerCase() === 'auto' && ratioOptions.includes('Auto')) {
        return 'Auto';
    }

    if (WXH_RATIO_RE.test(raw)) {
        const normalized = normalizeWxH(raw);
        const parsed = getGptImage2ParamsFromOfficialSize(normalized);
        if (parsed && ratioOptions.includes(parsed.aspectRatio)) {
            return parsed.aspectRatio;
        }
        const m = normalized.match(/^(\d+)x(\d+)$/);
        if (m) {
            const approx = approximateAspectRatioLabel(
                parseInt(m[1], 10),
                parseInt(m[2], 10),
                ratioOptions,
            );
            if (approx) return approx;
        }
    }

    return ratioOptions.includes('Auto') ? 'Auto' : ratioOptions[0] || '1:1';
}

/** 绘画底栏：非 GPT Image 2 WxH 模型时，将 ratio 约束为比例标签 */
export function clampGenImageToolbarRatioSettings(
    modelId: string,
    settings: Record<string, unknown>,
): Record<string, unknown> {
    if (isGptImage2OfficialSizeUiModel(modelId)) return settings;
    const next = { ...settings };
    const resolved = resolveToolbarRatioLabelForModel(modelId, String(next.ratio ?? ''));
    if (resolved !== String(next.ratio ?? '')) {
        next.ratio = resolved;
    }
    return next;
}
