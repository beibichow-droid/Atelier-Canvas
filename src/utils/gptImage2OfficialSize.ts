import { getCustomModelConfig, resolveModelTemplateId, resolveModelUiTemplateId } from '../config/customModelTemplates';

function canvasTemplateId(value: string | null | undefined): string {
    const id = String(value || '').trim();
    return resolveModelTemplateId(getCustomModelConfig(id), id).replace(/-official$/, '');
}

/**
 * GPT Image 2 / 2.5：比例 × 分辨率档 → 官方 size（宽x高，小写 x）
 * 对齐当前 size 映射表（1K / 2K / 4K）。
 * `1:3` / `3:1` 不在表内，打开存量节点时分别归并到 9:16 / 21:9。
 */

/** GPT Image 2 -All：1K 走 size；2K/4K 走独立 model + aspect_ratio */
export const GPT_IMAGE_2_ALL_MODEL_ID = 'gpt-image-2-all';
/** 已下线渠道；旧项目节点仍可能保存此 id */
const LEGACY_GPT_IMAGE_2_VIP_MODEL_ID = 'gpt-image-2-vip';
export const GPT_IMAGE_2_2K_MODEL_ID = 'gpt-image-2-2K';
export const GPT_IMAGE_2_4K_MODEL_ID = 'gpt-image-2-4K';
/** 官方 GPT Image 2 请求体 model（固定 gpt-image-2，2K/4K 由 size 映射） */
export const GPT_IMAGE_2_API_SEND_MODEL = 'gpt-image-2';

/** 第三方 GPT Image 2.5：Sunburst（精修）/ Flare（日常） */
export const GPT_IMAGE_25_SUNBURST_MODEL_ID = 'gpt-image-2.5-sunburst';
export const GPT_IMAGE_25_FLARE_MODEL_ID = 'gpt-image-2.5-flare';
/** 第三方 GPT Image 2.6：Sunburst（精修）/ Flare（快速迭代），参数同 2.5 官方档 */
export const GPT_IMAGE_26_SUNBURST_MODEL_ID = 'gpt-image-2.6-sunburst';
export const GPT_IMAGE_26_FLARE_MODEL_ID = 'gpt-image-2.6-flare';

export function isGptImage26Model(modelIdOrName: string | undefined | null): boolean {
    const id = canvasTemplateId(modelIdOrName).toLowerCase();
    return id === GPT_IMAGE_26_SUNBURST_MODEL_ID || id === GPT_IMAGE_26_FLARE_MODEL_ID;
}

/** GPT Image 2.6 输出格式：SVG / GIF 仅 generations（edits 不支持），官方要求 n=1（SVG） */
export const GPT_IMAGE_26_OUTPUT_FORMAT_OPTIONS = ['png', 'svg', 'gif'] as const;
export type GptImage26OutputFormat = (typeof GPT_IMAGE_26_OUTPUT_FORMAT_OPTIONS)[number];
export const GPT_IMAGE_26_OUTPUT_FORMAT_LABELS: Record<GptImage26OutputFormat, string> = {
    png: 'PNG',
    svg: 'SVG',
    gif: 'GIF 动图',
};
/** GIF 帧数 2–64（默认 9）、每帧 20–2000ms 按 10ms 取整（默认 200），见官方 image-generation 指南 */
export const GPT_IMAGE_26_GIF_FRAME_COUNT_OPTIONS = [4, 9, 16, 24, 32, 48, 64] as const;
export const GPT_IMAGE_26_GIF_FRAME_DURATION_OPTIONS = [50, 100, 200, 500, 1000] as const;

export function resolveGptImage26OutputFormat(settings: Record<string, unknown> | undefined): GptImage26OutputFormat {
    const raw = String(settings?.gptImage26OutputFormat || 'png').toLowerCase();
    return (GPT_IMAGE_26_OUTPUT_FORMAT_OPTIONS as readonly string[]).includes(raw) ? (raw as GptImage26OutputFormat) : 'png';
}

export function resolveGptImage26GifParams(settings: Record<string, unknown> | undefined): {
    frameCount: number;
    frameDurationMs: number;
} {
    const count = Math.round(Number(settings?.gptImageFrameCount));
    const ms = Math.round(Number(settings?.gptImageFrameDurationMs) / 10) * 10;
    return {
        frameCount: Number.isFinite(count) && count > 0 ? Math.min(64, Math.max(2, count)) : 9,
        frameDurationMs: Number.isFinite(ms) && ms > 0 ? Math.min(2000, Math.max(20, ms)) : 200,
    };
}

/** gpt-image-2 / gpt-image-2-all 可选画质（不含 auto） */
export const GPT_IMAGE_2_API_QUALITY_OPTIONS = ['high', 'medium', 'low'] as const;
export type GptImage2ApiQuality = (typeof GPT_IMAGE_2_API_QUALITY_OPTIONS)[number];

/** gpt-image-2.5-* / 2.6-* 官方画质；默认 auto */
export const GPT_IMAGE_25_API_QUALITY_OPTIONS = ['auto', 'max', 'xhigh', 'high', 'medium', 'low'] as const;
export type GptImage25ApiQuality = (typeof GPT_IMAGE_25_API_QUALITY_OPTIONS)[number];

/** 官方背景参数；透明底仅可搭配 PNG / WebP，本项目统一固定 PNG。 */
export const GPT_IMAGE_2_BACKGROUND_OPTIONS = ['auto', 'transparent'] as const;
export type GptImage2Background = 'auto' | 'opaque' | 'transparent';

export function resolveGptImage2Background(
    value?: string | null,
    fallback: GptImage2Background = 'auto',
): GptImage2Background {
    const raw = String(value || fallback).trim().toLowerCase();
    if (raw === 'transparent' || raw === 'opaque' || raw === 'auto') {
        return raw;
    }
    return fallback;
}

/**
 * Comfly/网关：`background=transparent` 在官转及 ssvip 等分组透传。
 * default 等逆向分组常忽略该字段，只会按提示词偶发出透明。
 */
export function isGptImage2OfficialTransparentGroup(
    platformGroup?: string | null,
): boolean {
    const g = String(platformGroup || '').trim();
    if (!g || g === 'default' || g === 'auto') return false;
    if (g === 'origin' || g === 'ssvip') return true;
    return g.startsWith('openai官');
}

/** 透明底提示词兜底（官方建议在 prompt 中写明透明背景） */
export function appendGptImage2TransparentPromptHint(prompt: string): string {
    const base = String(prompt || '').trim();
    if (/transparent\s+background|透明(?:底|背景)|alpha\s*channel/i.test(base)) {
        return base;
    }
    const hint = 'isolated subject on a fully transparent background, no floor or backdrop';
    return base ? `${base}, ${hint}` : hint;
}

/** gpt-image-2 / gpt-image-2-all 画质 UI 文案（节点存小写 high/medium/low，API 原样） */
export const GPT_IMAGE_2_API_QUALITY_LABELS: Record<string, string> = {
    high: '高画质',
    medium: '中画质',
    low: '低画质',
};

/** gpt-image-2.5 画质 UI 文案 */
export const GPT_IMAGE_25_API_QUALITY_LABELS: Record<string, string> = {
    auto: '自动',
    max: '最高',
    xhigh: '超高',
    high: '高',
    medium: '中',
    low: '低',
};

/** 解析有效画质：无效或历史 auto 时回退到记忆或 high */
export function resolveGptImage2ApiQuality(
    value?: string | null,
    fallback?: string | null,
): GptImage2ApiQuality {
    const raw = String(value || fallback || 'high').trim().toLowerCase();
    if ((GPT_IMAGE_2_API_QUALITY_OPTIONS as readonly string[]).includes(raw)) {
        return raw as GptImage2ApiQuality;
    }
    return 'high';
}

export function resolveGptImage25ApiQuality(
    value?: string | null,
    fallback?: string | null,
): GptImage25ApiQuality {
    const raw = String(value || fallback || 'auto').trim().toLowerCase();
    if ((GPT_IMAGE_25_API_QUALITY_OPTIONS as readonly string[]).includes(raw)) {
        return raw as GptImage25ApiQuality;
    }
    return 'auto';
}

export function isGptImage25Model(modelIdOrName: string | undefined | null): boolean {
    const id = canvasTemplateId(modelIdOrName).toLowerCase();
    return (
        id === GPT_IMAGE_25_SUNBURST_MODEL_ID ||
        id === GPT_IMAGE_25_FLARE_MODEL_ID ||
        id === GPT_IMAGE_26_SUNBURST_MODEL_ID ||
        id === GPT_IMAGE_26_FLARE_MODEL_ID
    );
}

/** 官方 2.5 + Fal 2.5：同一套画质档（auto/max/xhigh/high/medium/low） */
export function isGptImage25QualityUiModel(modelIdOrName: string | undefined | null): boolean {
    const id = canvasTemplateId(modelIdOrName).toLowerCase();
    return (
        isGptImage25Model(id) ||
        id === 'gpt-image-2.5-sunburst-fal' ||
        id === 'gpt-image-2.5-flare-fal' ||
        id === 'gpt-image-2.6-sunburst-fal' ||
        id === 'gpt-image-2.6-flare-fal'
    );
}

/** 尺寸弹层「背景」：官方 2 / 2.5、-All、Fal 2.5。Fal 2.0 无 background 参数。 */
export function isGptImageBackgroundUiModel(modelIdOrName: string | undefined | null): boolean {
    const id = resolveModelUiTemplateId(getCustomModelConfig(modelIdOrName || ''), String(modelIdOrName || ''));
    return (
        isGptImage2OfficialFormatModel(id) ||
        isGptImage2AllModel(id) ||
        id === 'gpt-image-2.5-sunburst-fal' ||
        id === 'gpt-image-2.5-flare-fal' ||
        id === 'gpt-image-2.6-sunburst-fal' ||
        id === 'gpt-image-2.6-flare-fal'
    );
}

export function getGptImageFamilyQualityOptions(modelIdOrName: string | undefined | null): readonly string[] {
    return isGptImage25QualityUiModel(modelIdOrName)
        ? GPT_IMAGE_25_API_QUALITY_OPTIONS
        : GPT_IMAGE_2_API_QUALITY_OPTIONS;
}

export function getGptImageFamilyQualityLabels(modelIdOrName: string | undefined | null): Record<string, string> {
    if (isGptImage25QualityUiModel(modelIdOrName)) return GPT_IMAGE_25_API_QUALITY_LABELS;
    return { high: '高', medium: '中', low: '低' };
}

export function resolveGptImageFamilyApiQuality(
    modelIdOrName: string | undefined | null,
    value?: string | null,
    fallback?: string | null,
): string {
    if (isGptImage25QualityUiModel(modelIdOrName)) return resolveGptImage25ApiQuality(value, fallback);
    return resolveGptImage2ApiQuality(value, fallback);
}

export function isGptImage2ApiModel(modelIdOrName: string | undefined | null): boolean {
    const id = canvasTemplateId(modelIdOrName);
    return (
        id === 'gpt-image-2' ||
        id === GPT_IMAGE_2_ALL_MODEL_ID ||
        id === LEGACY_GPT_IMAGE_2_VIP_MODEL_ID ||
        isGptImage25Model(id)
    );
}

export function isGptImage2AllModel(modelIdOrName: string | undefined | null): boolean {
    return String(modelIdOrName || '').trim() === GPT_IMAGE_2_ALL_MODEL_ID;
}

/** 旧节点 gpt-image-2-vip → 当前 gpt-image-2 配置与 API model */
export function resolveLegacyGptImage2CanvasModelId(modelIdOrName: string | undefined | null): string {
    const id = String(modelIdOrName || '').trim();
    return id === LEGACY_GPT_IMAGE_2_VIP_MODEL_ID ? 'gpt-image-2' : id;
}

/** 与官方 gpt-image-2 相同 UI/发参：AUTO + 1K/2K/4K/custom 走 size */
export function isGptImage2OfficialFormatModel(modelIdOrName: string | undefined | null): boolean {
    const id = canvasTemplateId(modelIdOrName);
    return id === 'gpt-image-2' || id === LEGACY_GPT_IMAGE_2_VIP_MODEL_ID || isGptImage25Model(id);
}

/** -All 专用：无 AUTO、1K size / 2K·4K aspect_ratio 分档发送 */
export function isGptImage2TieredChannelModel(modelIdOrName: string | undefined | null): boolean {
    return isGptImage2AllModel(modelIdOrName);
}

/** GPT Image 2 -All：2K/4K 使用 aspect_ratio 参数（不传 size） */
export function isGptImage2AllAspectRatioApiMode(resolution: string | null | undefined): boolean {
    const res = normalizeGptImage2Resolution(resolution);
    return res === '2k' || res === '4k';
}

/** 按分辨率档解析 -All 实际请求的 model 名 */
export function resolveGptImage2AllApiModel(
    resolution: string | null | undefined,
    _canvasModelId?: string | null | undefined,
): string {
    const res = normalizeGptImage2Resolution(resolution);
    if (res === '2k') return GPT_IMAGE_2_2K_MODEL_ID;
    if (res === '4k') return GPT_IMAGE_2_4K_MODEL_ID;
    return GPT_IMAGE_2_ALL_MODEL_ID;
}

/** 官方 GPT Image 2：API 固定发 gpt-image-2（不按 2K/4K 替换 model） */
export function resolveGptImage2OfficialApiSendModel(
    _resolution?: string | null | undefined,
): string {
    return GPT_IMAGE_2_API_SEND_MODEL;
}

/** 设置里误填 gpt-image-2-2K / gpt-image-2-4K 等分档 model 时，官方渠道仍发 gpt-image-2 */
export function coerceGptImage2OfficialApiModelName(modelName: string | null | undefined): string {
    const raw = String(modelName || '').trim();
    const m = raw.toLowerCase();
    if (!m) return GPT_IMAGE_2_API_SEND_MODEL;
    if (isGptImage25Model(m)) return raw;
    if (m === 'gpt-image-2' || m === LEGACY_GPT_IMAGE_2_VIP_MODEL_ID) return GPT_IMAGE_2_API_SEND_MODEL;
    if (
        m === GPT_IMAGE_2_2K_MODEL_ID.toLowerCase() ||
        m === GPT_IMAGE_2_4K_MODEL_ID.toLowerCase() ||
        /^gpt-image-2-(2k|4k)$/.test(m)
    ) {
        return GPT_IMAGE_2_API_SEND_MODEL;
    }
    return String(modelName || '').trim();
}

/** -All 在 2K/4K 模式下解析 aspect_ratio 参数 */
export function resolveGptImage2AllAspectRatioForApi(
    settings: Record<string, unknown> | undefined,
    fallbackRatio?: string | null,
): GptImage2AspectRatio {
    const fromSetting = String(settings?.gptImage2AspectRatio || '').trim();
    if (fromSetting) return normalizeGptImage2AspectRatio(fromSetting);
    const raw = resolveGptImage2RatioInputForApi(settings, fallbackRatio);
    if (/^\d+:\d+$/.test(raw.replace(/\s/g, ''))) {
        return normalizeGptImage2AspectRatio(raw);
    }
    const parsed = getGptImage2ParamsFromOfficialSize(raw);
    if (parsed) return parsed.aspectRatio;
    return '1:1';
}

/** 绘画节点底部：官方比例 × 分辨率档（gpt-image-2 / gpt-image-2-fal / 2.5 Fal 支持 Auto/1K/2K/4K；-All 固定 1K） */
export function isGptImage2OfficialSizeUiModel(modelIdOrName: string | undefined | null): boolean {
    const id = resolveModelUiTemplateId(getCustomModelConfig(modelIdOrName || ''), String(modelIdOrName || ''));
    return (
        isGptImage2ApiModel(id) ||
        id === 'gpt-image-2-fal' ||
        id === 'gpt-image-2.5-sunburst-fal' ||
        id === 'gpt-image-2.5-flare-fal' ||
        id === 'gpt-image-2.6-sunburst-fal' ||
        id === 'gpt-image-2.6-flare-fal'
    );
}

export type GptImage2AspectRatio =
    | '1:1'
    | '16:9'
    | '9:16'
    | '9:21'
    | '4:3'
    | '3:4'
    | '3:2'
    | '2:3'
    | '5:4'
    | '4:5'
    | '21:9'
    | '2:1'
    | '1:2'
    | '3:1'
    | '1:3';

export type GptImage2Resolution = 'auto' | '1k' | '2k' | '4k' | 'custom';

/** API 自定义尺寸边界（见 GPT Image 2 官方 size 契约） */
export const GPT_IMAGE_2_CUSTOM_SIZE_MIN_PIXELS = 655_360;
export const GPT_IMAGE_2_CUSTOM_SIZE_MAX_PIXELS = 8_294_400;
export const GPT_IMAGE_2_CUSTOM_SIZE_MAX_EDGE = 3840;
export const GPT_IMAGE_2_CUSTOM_SIZE_MAX_ASPECT = 3;

/**
 * 绘画节点比例下拉，顺序对齐 size 映射表。
 * 已移除：3:1、1:3（存量见 normalizeGptImage2AspectRatio 兜底）。
 */
export const GPT_IMAGE_2_ASPECT_RATIO_CHOICES: readonly GptImage2AspectRatio[] = [
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '5:4',
    '4:5',
    '21:9',
    '9:21',
    '2:1',
    '1:2',
];

/** 映射表已下架的极端比例 → 最近常规比例（打开存量节点时归并） */
const GPT_IMAGE_2_LONG_ASPECT_RATIO_FALLBACK: Readonly<Record<string, GptImage2AspectRatio>> = {
    '1:3': '9:16',
    '3:1': '21:9',
};

export const GPT_IMAGE_2_RESOLUTION_CHOICES: readonly GptImage2Resolution[] = ['auto', '1k', '2k', '4k'];

/** 绘画节点分辨率下拉（含自定义 WxH，-All 仍只用 1K 档） */
export const GPT_IMAGE_2_RESOLUTION_CHOICES_WITH_CUSTOM: readonly GptImage2Resolution[] = [
    'auto',
    '1k',
    '2k',
    '4k',
    'custom',
];

/** 分辨率下拉（AUTO 已移至比例下拉，不含 auto） */
export const GPT_IMAGE_2_MANUAL_RESOLUTION_CHOICES: readonly Exclude<GptImage2Resolution, 'auto'>[] = [
    '1k',
    '2k',
    '4k',
    'custom',
];

/** 从 AUTO 切回固定比例时的默认输出档 */
export const GPT_IMAGE_2_DEFAULT_MANUAL_RESOLUTION: Exclude<GptImage2Resolution, 'auto' | 'custom'> = '2k';

/** 文档常用示例尺寸，供自定义面板快捷选择（按方图 / 3:2 / 2K / 4K 横竖成对排列） */
export const GPT_IMAGE_2_QUICK_CUSTOM_SIZES: readonly string[] = [
    '1024x1024',
    '2048x2048',
    '1536x1024',
    '1024x1536',
    '2560x1440',
    '1440x2560',
    '3840x2160',
    '2160x3840',
];

/** 仅比例标签（无 WxH）时默认按 1K 档发送 */
export const RATIO_LABEL_TO_1K_SIZE: Readonly<Record<GptImage2AspectRatio, string>> = {
    '1:1': '1024x1024',
    '16:9': '1280x720',
    '9:16': '720x1280',
    '9:21': '624x1456',
    '4:3': '1152x864',
    '3:4': '864x1152',
    '3:2': '1248x832',
    '2:3': '832x1248',
    '5:4': '1120x896',
    '4:5': '896x1120',
    '21:9': '1456x624',
    '2:1': '2048x1024',
    '1:2': '1024x2048',
    '3:1': '2048x688',
    '1:3': '688x2048',
};

const SIZE_MAP: Readonly<Record<GptImage2AspectRatio, Readonly<Partial<Record<Exclude<GptImage2Resolution, 'auto'>, string>>>>> = {
    '1:1': { '1k': '1024x1024', '2k': '2048x2048', '4k': '2880x2880' },
    '16:9': { '1k': '1280x720', '2k': '2560x1440', '4k': '3840x2160' },
    '9:16': { '1k': '720x1280', '2k': '1440x2560', '4k': '2160x3840' },
    '9:21': { '1k': '624x1456', '2k': '1296x3024', '4k': '1584x3696' },
    '4:3': { '1k': '1152x864', '2k': '2304x1728', '4k': '3264x2448' },
    '3:4': { '1k': '864x1152', '2k': '1728x2304', '4k': '2448x3264' },
    '3:2': { '1k': '1248x832', '2k': '2496x1664', '4k': '3504x2336' },
    '2:3': { '1k': '832x1248', '2k': '1664x2496', '4k': '2336x3504' },
    '5:4': { '1k': '1120x896', '2k': '2240x1792', '4k': '3200x2560' },
    '4:5': { '1k': '896x1120', '2k': '1792x2240', '4k': '2560x3200' },
    '21:9': { '1k': '1456x624', '2k': '3024x1296', '4k': '3696x1584' },
    '2:1': { '1k': '2048x1024', '2k': '2688x1344', '4k': '3840x1920' },
    '1:2': { '1k': '1024x2048', '2k': '1344x2688', '4k': '1920x3840' },
    '3:1': { '1k': '2048x688', '2k': '3840x1280' },
    '1:3': { '1k': '688x2048', '2k': '1280x3840' },
};

/** 旧版 WxH → 比例 + 档位（打开存量节点时升级为新表像素） */
const LEGACY_PIXEL_TO_AR_RES: Readonly<
    Record<string, { aspectRatio: GptImage2AspectRatio; resolution: Exclude<GptImage2Resolution, 'auto'> }>
> = {
    '2048x1152': { aspectRatio: '16:9', resolution: '2k' },
    '1152x2048': { aspectRatio: '9:16', resolution: '2k' },
    '864x2016': { aspectRatio: '9:21', resolution: '1k' },
    '1152x2688': { aspectRatio: '9:21', resolution: '2k' },
    '1248x2912': { aspectRatio: '9:21', resolution: '2k' },
    '1648x3840': { aspectRatio: '9:21', resolution: '4k' },
    '1536x1024': { aspectRatio: '3:2', resolution: '1k' },
    '2048x1360': { aspectRatio: '3:2', resolution: '2k' },
    '1024x1536': { aspectRatio: '2:3', resolution: '1k' },
    '1360x2048': { aspectRatio: '2:3', resolution: '2k' },
    '2912x1248': { aspectRatio: '21:9', resolution: '2k' },
    '3840x1648': { aspectRatio: '21:9', resolution: '4k' },
    '1536x768': { aspectRatio: '2:1', resolution: '1k' },
    '3072x1536': { aspectRatio: '2:1', resolution: '2k' },
    '768x1536': { aspectRatio: '1:2', resolution: '1k' },
    '1536x3072': { aspectRatio: '1:2', resolution: '2k' },
};

export function normalizeGptImage2AspectRatio(raw: string): GptImage2AspectRatio {
    const t = String(raw || '').trim();
    if ((GPT_IMAGE_2_ASPECT_RATIO_CHOICES as readonly string[]).includes(t)) return t as GptImage2AspectRatio;
    const longFallback = GPT_IMAGE_2_LONG_ASPECT_RATIO_FALLBACK[t];
    if (longFallback) return longFallback;
    return '1:1';
}

export function normalizeGptImage2Resolution(raw: string | null | undefined): GptImage2Resolution {
    const t = String(raw || '').trim().toLowerCase();
    if (t === '1k' || t === '2k' || t === '4k' || t === 'auto' || t === 'custom') return t as GptImage2Resolution;
    if (t === '自定义' || t === 'customsize') return 'custom';
    if (t === '1' || t === '1024') return '1k';
    if (t === '2' || t === '2048') return '2k';
    if (t === '4' || t === '4096') return '4k';
    return 'auto';
}

export interface GptImage2CustomSizeValidation {
    valid: boolean;
    width: number;
    height: number;
    normalized?: string;
    reason?: string;
}

/** 自定义边长规整到 16 倍数（最小 16，最大长边上限） */
export function roundGptImage2CustomEdge(value: number): number {
    const rounded = Math.max(16, Math.round(value / 16) * 16);
    return Math.min(GPT_IMAGE_2_CUSTOM_SIZE_MAX_EDGE, rounded);
}

/**
 * 锁定宽高比时由一边推算另一边。
 * @param aspectRatioWh 宽/高（如 1000×2000 → 0.5）
 */
export function computeGptImage2LinkedEdge(
    primaryEdge: number,
    aspectRatioWh: number,
    targetSide: 'width' | 'height',
): number {
    if (!Number.isFinite(primaryEdge) || primaryEdge <= 0) return 16;
    const ratio = Number.isFinite(aspectRatioWh) && aspectRatioWh > 0 ? aspectRatioWh : 1;
    const raw = targetSide === 'width' ? primaryEdge * ratio : primaryEdge / ratio;
    return roundGptImage2CustomEdge(raw);
}

/** 解析 WxH 字符串（支持 x / ×，忽略空格） */
export function parseGptImage2WxHString(raw: string | null | undefined): { width: number; height: number } | null {
    const m = String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/\s/g, '')
        .match(/^(\d+)[x×](\d+)$/);
    if (!m) return null;
    const width = parseInt(m[1], 10);
    const height = parseInt(m[2], 10);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16) return null;
    return { width, height };
}

/**
 * 校验并规范化自定义尺寸：长边≤3840、16 倍数、比例≤3:1、总像素在 API 允许区间。
 */
export function validateGptImage2CustomSize(width: number, height: number): GptImage2CustomSizeValidation {
    let w = Math.round(width);
    let h = Math.round(height);
    w = Math.max(16, Math.round(w / 16) * 16);
    h = Math.max(16, Math.round(h / 16) * 16);
    const longEdge = Math.max(w, h);
    const shortEdge = Math.min(w, h);
    const pixels = w * h;
    if (longEdge > GPT_IMAGE_2_CUSTOM_SIZE_MAX_EDGE) {
        return { valid: false, width: w, height: h, reason: `长边不能超过 ${GPT_IMAGE_2_CUSTOM_SIZE_MAX_EDGE} 像素` };
    }
    if (w % 16 !== 0 || h % 16 !== 0) {
        return { valid: false, width: w, height: h, reason: '宽高须为 16 的倍数' };
    }
    if (shortEdge > 0 && longEdge / shortEdge > GPT_IMAGE_2_CUSTOM_SIZE_MAX_ASPECT) {
        return { valid: false, width: w, height: h, reason: '长短边比例不能超过 3:1' };
    }
    if (pixels < GPT_IMAGE_2_CUSTOM_SIZE_MIN_PIXELS) {
        return { valid: false, width: w, height: h, reason: '总像素过小（约 640×1024 起）' };
    }
    if (pixels > GPT_IMAGE_2_CUSTOM_SIZE_MAX_PIXELS) {
        return { valid: false, width: w, height: h, reason: '总像素超过 API 上限' };
    }
    return { valid: true, width: w, height: h, normalized: `${w}x${h}` };
}

/** 将用户输入规范为 API 可接受的 WxH；无效则返回 null */
export function normalizeGptImage2CustomSizeString(raw: string | null | undefined): string | null {
    const parsed = parseGptImage2WxHString(raw);
    if (!parsed) return null;
    const v = validateGptImage2CustomSize(parsed.width, parsed.height);
    return v.valid && v.normalized ? v.normalized : null;
}

/** ratio 是否为合法自定义 WxH（不在官方比例×档位表中） */
export function isGptImage2CustomWxHSize(raw: string | null | undefined): boolean {
    const normalized = normalizeGptImage2CustomSizeString(raw);
    if (!normalized) return false;
    return getGptImage2ParamsFromOfficialSize(normalized) == null;
}

export function getGptImage2OfficialSizeFromParams(
    aspectRatio: GptImage2AspectRatio,
    resolution: GptImage2Resolution
): string | null {
    const ar = normalizeGptImage2AspectRatio(aspectRatio);
    if (resolution === 'auto') return 'auto';
    const entry = SIZE_MAP[ar];
    if (!entry) return null;
    const size = entry[resolution];
    if (size) return size;
    // 1:3 / 3:1 等参考表无 4K 档，回退 2K
    if (resolution === '4k' && entry['2k']) return entry['2k'];
    return null;
}

/** Fal GPT Image 2：官方 WxH → { width, height }（满足 16 对齐、像素与宽高比限制） */
export function officialWxHToFalImageDimensions(
    size: string,
): { width: number; height: number } | null {
    const m = String(size || '').trim().toLowerCase().match(/^(\d+)x(\d+)$/);
    if (!m) return null;
    let width = parseInt(m[1], 10);
    let height = parseInt(m[2], 10);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16) return null;
    width = Math.round(width / 16) * 16;
    height = Math.round(height / 16) * 16;
    const pixels = width * height;
    if (pixels < 655_360 || pixels > 8_294_400) return null;
    const ratio = Math.max(width, height) / Math.min(width, height);
    if (ratio > 3) return null;
    return { width, height };
}

/** 比例 × 1K/2K/4K → Fal API image_size 对象（全比例走 SIZE_MAP） */
export function getGptImage2FalImageSizeDimensions(
    aspectRatio: GptImage2AspectRatio,
    resolution: Exclude<GptImage2Resolution, 'auto'>,
): { width: number; height: number } | null {
    const wxh = getGptImage2OfficialSizeFromParams(aspectRatio, resolution);
    if (!wxh || wxh === 'auto') return null;
    return officialWxHToFalImageDimensions(wxh);
}

export function getGptImage2ParamsFromOfficialSize(
    size: string
): { aspectRatio: GptImage2AspectRatio; resolution: Exclude<GptImage2Resolution, 'auto'> } | null {
    const s = String(size || '').trim().toLowerCase();
    if (!s) return null;
    // 全量 SIZE_MAP（含已下架长条），调用方再经 normalizeGptImage2AspectRatio 归并到 UI 可选比例
    for (const ar of Object.keys(SIZE_MAP) as GptImage2AspectRatio[]) {
        const m = SIZE_MAP[ar];
        for (const res of ['1k', '2k', '4k'] as const) {
            if (m?.[res]?.toLowerCase() === s) {
                return {
                    aspectRatio: normalizeGptImage2AspectRatio(ar),
                    resolution: res,
                };
            }
        }
    }
    const legacy = LEGACY_PIXEL_TO_AR_RES[s];
    if (legacy) {
        return {
            aspectRatio: normalizeGptImage2AspectRatio(legacy.aspectRatio),
            resolution: legacy.resolution,
        };
    }
    return null;
}

/**
 * 请求体 size 字段：白名单 WxH 原样；纯比例串结合 resolutionSetting 升 2K/4K；
 * 比例为 Auto/空时若 resolutionSetting 为 1k/2k/4k 则按 1:1 取官方 WxH，否则 auto。
 */
export function resolveGptImage2SizeForApi(
    raw: string | undefined | null,
    resolutionSetting?: string | null,
    customSize?: string | null
): string {
    const s = String(raw ?? '').trim().toLowerCase();
    const resNorm = normalizeGptImage2Resolution(resolutionSetting);

    if (resNorm === 'auto') {
        return 'auto';
    }

    if (resNorm === 'custom') {
        const fromCustom = normalizeGptImage2CustomSizeString(customSize || s);
        if (fromCustom) return fromCustom;
        return 'auto';
    }

    // 比例为 Auto / 空时，若 resolutionSetting 为 1k/2k/4k 则按 1:1 取官方 WxH（扩图/改图弹窗）
    if (!s || s === 'auto') {
        const fromMap = getGptImage2OfficialSizeFromParams('1:1', resNorm);
        if (fromMap) return fromMap;
        return 'auto';
    }

    const customFromRaw = normalizeGptImage2CustomSizeString(s);
    if (customFromRaw && !getGptImage2ParamsFromOfficialSize(customFromRaw)) {
        return customFromRaw;
    }

    const parsed = getGptImage2ParamsFromOfficialSize(s);
    if (parsed) {
        const ar = normalizeGptImage2AspectRatio(parsed.aspectRatio);
        const upgraded = getGptImage2OfficialSizeFromParams(ar, parsed.resolution);
        return upgraded || 'auto';
    }
    if (/^\d+:\d+$/.test(s)) {
        const ar = normalizeGptImage2AspectRatio(s);
        const res = normalizeGptImage2Resolution(resolutionSetting);
        if (res !== 'auto' && res !== 'custom') {
            const fromMap = getGptImage2OfficialSizeFromParams(ar, res);
            if (fromMap) return fromMap;
        }
        return RATIO_LABEL_TO_1K_SIZE[ar] || 'auto';
    }
    return 'auto';
}

/** buildRequest 兜底：输出档 auto 或 ratio=auto 时不再用 gptImage2AspectRatio 覆盖 */
export function resolveGptImage2RatioInputForApi(
    settings: Record<string, unknown> | undefined,
    fallbackRatio?: string | null,
): string {
    const res = normalizeGptImage2Resolution(String(settings?.gptImage2Resolution || ''));
    const rawSize = String((settings?.ratio as string) || fallbackRatio || '').trim();

    if (res === 'auto') {
        return 'auto';
    }

    const gpt2Aspect = String(settings?.gptImage2AspectRatio || '').trim();
    if (
        gpt2Aspect &&
        (!rawSize ||
            rawSize.toLowerCase() === 'auto' ||
            (rawSize === '1:1' && gpt2Aspect !== '1:1'))
    ) {
        return gpt2Aspect;
    }
    return rawSize;
}

/**
 * 官方 GPT Image 2：比例 × 1K/2K/4K/custom → 仅 API `size`（WxH），不向请求体传 2k/4k 字面量或 aspect_ratio。
 */
export function resolveGptImage2OfficialApiSizeFromNodeSettings(
    settings: Record<string, unknown> | undefined,
    fallbackRatio?: string | null,
): string {
    const res = normalizeGptImage2Resolution(
        String(settings?.gptImage2Resolution || settings?.resolution || ''),
    );

    if (res === 'auto') {
        return 'auto';
    }

    if (res === 'custom') {
        const custom = normalizeGptImage2CustomSizeString(
            String(settings?.gptImage2CustomSize || settings?.ratio || fallbackRatio || ''),
        );
        return custom || 'auto';
    }

    let aspect: GptImage2AspectRatio = '1:1';
    const g2ar = String(settings?.gptImage2AspectRatio || '').trim();
    const ratioStr = String((settings?.ratio as string) || fallbackRatio || '').trim();

    if (g2ar) {
        aspect = normalizeGptImage2AspectRatio(g2ar);
    } else if (/^\d+\s*[xX]\s*\d+$/i.test(ratioStr)) {
        const parsed = getGptImage2ParamsFromOfficialSize(ratioStr.toLowerCase().replace(/\s/g, ''));
        if (parsed) aspect = normalizeGptImage2AspectRatio(parsed.aspectRatio);
    } else if (/^\d+:\d+$/.test(ratioStr.replace(/\s/g, ''))) {
        aspect = normalizeGptImage2AspectRatio(ratioStr.replace(/\s/g, ''));
    } else if (ratioStr && ratioStr.toLowerCase() !== 'auto') {
        aspect = normalizeGptImage2AspectRatio(ratioStr);
    }

    const fromMap = getGptImage2OfficialSizeFromParams(aspect, res);
    if (fromMap) return fromMap;

    return resolveGptImage2SizeForApi(ratioStr, res, settings?.gptImage2CustomSize as string | undefined);
}
