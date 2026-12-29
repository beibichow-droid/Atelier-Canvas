import { truncateLabelHead3 } from '../config/api.constants';
import { sumToolbarButtonLabelsWidth } from './dropdownScrollToSelected';

export type GenImageToolbarReservedOptions = {
    /** 与底栏可见按钮文案一致（OSS/平台等长文案应已 truncate） */
    paramLabels: string[];
    /** 图床勾选占宽 */
    ossCheckboxPx?: number;
    playButtonPx?: number;
    /** 模型区与参数区、播放钮之间的间距余量 */
    edgeGapPx?: number;
};

/** 底栏折叠摘要：最多 3 段，用中点分隔 */
export function buildGenParamsFoldSummary(
    parts: Array<string | null | undefined>,
    fallback = '参数',
): string {
    const chunks = parts.map((part) => String(part || '').trim()).filter(Boolean);
    return chunks.slice(0, 3).join(' · ') || fallback;
}

/** 估算绘画节点底栏右侧参数区宽度，供模型区 maxWidth 预留，避免 ml-auto 产生中间缝隙或挤出节点 */
export function estimateGenImageToolbarReservedPx(opts: GenImageToolbarReservedOptions): number {
    const labels = opts.paramLabels.map((l) => String(l || '').trim()).filter(Boolean);
    if (!labels.length) return 0;

    let total = sumToolbarButtonLabelsWidth(labels, { gapPx: 2, padPx: 12 });
    total += opts.ossCheckboxPx ?? 0;
    total += opts.playButtonPx ?? 32;
    total += opts.edgeGapPx ?? 8;
    return Math.ceil(total);
}

/** 底栏控件多时缩短 OSS / Cloudinary 等图床标签 */
export function compactGenImageOssToolbarLabel(label: string, compact: boolean): string {
    return compact ? truncateLabelHead3(label) : label;
}
