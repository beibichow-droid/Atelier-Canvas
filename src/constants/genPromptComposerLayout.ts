import type { CSSProperties } from 'react';

/** 画布悬浮提示词面板的屏幕宽度 */
export const GEN_FLOATING_PROMPT_PANEL_WIDTH_PX = 760;

/** qiaodomayi 文字节点底栏：min-w 640 / max-w 650 */
export const TEXT_NODE_FLOATING_PROMPT_PANEL_WIDTH_PX = 650;
export const TEXT_NODE_FLOATING_PROMPT_PANEL_MIN_WIDTH_PX = 640;

export const TEXT_NODE_FLOATING_PROMPT_PANEL_HOST_STYLE: CSSProperties = {
    width: `min(${TEXT_NODE_FLOATING_PROMPT_PANEL_WIDTH_PX}px, 90vw)`,
    minWidth: `min(${TEXT_NODE_FLOATING_PROMPT_PANEL_MIN_WIDTH_PX}px, 90vw)`,
    maxWidth: `min(${TEXT_NODE_FLOATING_PROMPT_PANEL_WIDTH_PX}px, 90vw)`,
    boxSizing: 'border-box',
    flexShrink: 0,
};

/**
 * 画布浮层使用画布缩放的倒数，让输入框在任意画布倍率下都保持固定的屏幕尺寸。
 * 这里只兜底非法 zoom；正常画布缩放不做阈值或倍率截断。
 */
export function getCanvasLockedUiScale(zoom: number): number {
    if (!Number.isFinite(zoom) || zoom <= 0) return 1;
    return 1 / zoom;
}

/** qiaodomayi `uAe`: 浮层距节点的世界偏移，缩小时有上限以免飘太远。 */
export function getQiaodoumayiFloatOffsetPx(zoom: number, base = 48, max = 60): number {
    return Math.min(base * getCanvasLockedUiScale(zoom), max);
}

/** 折叠态提示词编辑区高度（卡片总高约 200px；文字/音乐/语音/绘画紧凑悬浮共用） */
export const GEN_FLOATING_PROMPT_COLLAPSED_PX = 80;

/**
 * 绘画紧凑悬浮顶部参考条单行占位（pt-2.5 + 38px 槽 + pb-2）。
 * pt 给左上角标留空，避免 overflow-x-auto 裁掉序号。
 */
export const GEN_FLOATING_REFERENCE_STRIP_ROW_PX = 56;

/** 提示词卡片底：沿用画布节点表面色，不用 #2F2F2F */
export const GEN_FLOATING_PROMPT_CARD_SURFACE_DARK =
    'bg-[#1f1f1f] border-white/10 shadow-none';
export const GEN_FLOATING_PROMPT_CARD_SURFACE_LIGHT =
    'bg-white border-[rgba(0,0,0,0.18)] shadow-none';

/** 展开态提示词编辑区高度（卡片总高约 516px） */
export const GEN_FLOATING_PROMPT_EXPANDED_PX = 400;

/** 可靠宽度：不依赖 Tailwind JIT，避免节点壳 460px 挤压悬浮面板 */
export const GEN_FLOATING_PROMPT_PANEL_HOST_STYLE: CSSProperties = {
    width: `min(${GEN_FLOATING_PROMPT_PANEL_WIDTH_PX}px, 90vw)`,
    maxWidth: `min(${GEN_FLOATING_PROMPT_PANEL_WIDTH_PX}px, 90vw)`,
    boxSizing: 'border-box',
    flexShrink: 0,
};

/**
 * 文字 / 音乐 / 语音节点：节点下方悬浮提示词外层容器（与 GenImageVideoNodeInline 紧凑悬浮一致）
 */
export const GEN_FLOATING_PROMPT_PANEL_HOST_CLASS =
    'pointer-events-auto absolute left-1/2 top-full z-[120] flex min-h-0 max-h-[min(90vh,720px)] min-w-0 shrink-0 flex-col overflow-visible';

/** gen-image / gen-video 紧凑悬浮提示词外层（横向对齐由 compactGenAlignTransform 处理） */
export const GEN_FLOATING_PROMPT_PANEL_COMPACT_OUTER_CLASS =
    'absolute left-1/2 top-full z-[120] flex min-h-0 max-h-[min(90vh,720px)] min-w-0 shrink-0 flex-col overflow-visible';

/** 圆角卡片：配色走节点表面 */
export const GEN_FLOATING_PROMPT_PANEL_CARD_CLASS =
    'box-border flex w-full min-w-0 flex-col rounded-2xl border px-3 pb-2 pt-3';

/** 提示词输入区外层：与绘画 group/prompt + p-2 一致 */
export const GEN_FLOATING_PROMPT_PROMPT_GROUP_CLASS =
    'group/prompt relative mb-2 min-w-0 shrink-0 overflow-hidden';

export const GEN_FLOATING_PROMPT_PROMPT_INNER_CLASS =
    'flex w-full min-w-0 flex-col overflow-hidden bg-transparent p-2';
