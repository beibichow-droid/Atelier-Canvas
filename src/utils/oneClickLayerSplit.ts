/** 图层拆分：层数限制、清单解析、单层出图说明。出图走现有图生图。 */

export const ONE_CLICK_LAYER_MIN = 2;
export const ONE_CLICK_LAYER_MAX = 8;
export const ONE_CLICK_LAYER_DEFAULT = 3;

export type OneClickSplitMode = 'auto' | 'options' | 'regions';
export type OneClickCutoutMode = 'subject' | 'effect';

export interface OneClickLayerPlan {
    id: number;
    name: string;
    description: string;
}

export interface OneClickSplitOption {
    id: string;
    label: string;
    selected: boolean;
}

export interface CutoutSettings {
    background: number;
    foreground: number;
    edge: number;
    feather: number;
    defringe: number;
}

export const DEFAULT_SPLIT_OPTIONS: OneClickSplitOption[] = [
    { id: 'text', label: '文字', selected: true },
    { id: 'character', label: '角色', selected: true },
    { id: 'background', label: '背景', selected: true },
];

export function clampLayerCount(value: unknown): number {
    const n = Math.round(Number(value) || ONE_CLICK_LAYER_DEFAULT);
    return Math.min(ONE_CLICK_LAYER_MAX, Math.max(ONE_CLICK_LAYER_MIN, n));
}

/** 宽高各自对齐到最近的 16 倍数，下限 16。 */
export function align16(value: number): number {
    return Math.max(16, Math.floor((Math.max(1, Math.round(value)) + 7) / 16) * 16);
}

export function alignSize(width: number, height: number): { width: number; height: number } {
    return { width: align16(width), height: align16(height) };
}

export function sanitizeLayerName(value: unknown, fallback: string): string {
    return (String(value || '').trim() || fallback).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 56);
}

export function cutoutDefaults(mode: OneClickCutoutMode): CutoutSettings {
    return mode === 'effect'
        ? { background: 0, foreground: 100, edge: 0, feather: 100, defringe: 45 }
        : { background: 18, foreground: 78, edge: 2, feather: 8, defringe: 65 };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
    const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-4, edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

export function buildPlannerPrompt(count: number): string {
    return [
        `把这张图分成恰好 ${count} 层。层与层分开，叠回去能盖住整张画面。`,
        `编号 1 到 ${count}：1 在最前面，${count} 是最底下的背景。`,
        '每一层之后都会单独做成带透明通道的 PNG，不要依赖白色底。',
        '只回复 JSON，不要代码块，也不要解释。',
        '结构：{"layers":[{"id":1,"name":"短名称","description":"这一层有什么、在画面哪、多大、什么颜色、边缘怎样"}]}',
    ].join('\n');
}

export function buildLayerPrompt(input: {
    mode: OneClickSplitMode;
    layer: OneClickLayerPlan;
    catalog: string;
    width: number;
    height: number;
}): string {
    const size = `${input.width}×${input.height}`;
    const { layer } = input;
    if (input.mode === 'regions') {
        return [
            `对照原图和第二张带红框的图，只取出 ${layer.id} 号红框里的完整内容。`,
            '红框线条和框上的数字都不要画出来，框外面的东西也不要。',
            `内容停在原图原来的位置、大小、角度和光线上，画面尺寸是 ${size}。`,
            '输出带透明通道的 PNG。不要白底、黑底、棋盘、拼贴、裁切，也不要另画内容。',
        ].join('\n');
    }
    if (input.mode === 'options') {
        return [
            `只从原图取出「${layer.name}」，做成单独一层。`,
            `它在原图里的位置、大小、角度、细节和光线都保持不变，画面尺寸是 ${size}。`,
            '输出带透明通道的 PNG。不要白底、黑底、棋盘、拼贴、裁切，也不要另画内容。',
        ].join('\n');
    }
    return [
        '下面是整张图的分层清单，这次只画其中一层。',
        input.catalog,
        `只保留编号 ${layer.id}「${layer.name}」：${layer.description}`,
        `画面尺寸固定为 ${size}，宽高比与原图相同。`,
        '这一层的位置、大小、角度、透视和光线必须和原图一致。其它编号全部去掉。输出带透明通道的 PNG。不要白底、黑底、棋盘、拼贴、裁切、挪动或另画内容。',
    ].join('\n');
}

export function catalogOf(plan: OneClickLayerPlan[]): string {
    return plan.map((layer) => `ID ${layer.id}「${layer.name}」：${layer.description}`).join('\n');
}

function planFromLine(line: string, index: number): OneClickLayerPlan {
    const name = sanitizeLayerName(line.split(/[：:]/)[0], `图层 ${index + 1}`);
    const description = String(line || name).trim();
    return { id: index + 1, name, description };
}

/** 层数以用户设定为准：缺则补齐，多则截断，id 重排为 1..n。 */
export function parseLayerPlan(text: string, expected: number): OneClickLayerPlan[] {
    const count = clampLayerCount(expected);
    const raw = String(text || '').trim();
    let parsed: { layers?: unknown } | null = null;
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    const candidate = fenced || (start >= 0 && end > start ? raw.slice(start, end + 1) : '');
    try {
        parsed = candidate ? (JSON.parse(candidate) as { layers?: unknown }) : null;
    } catch {
        parsed = null;
    }
    const list = Array.isArray(parsed?.layers) ? parsed.layers : [];
    const lines = raw
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*]|\d+[.、)）])\s*/, '').trim())
        .filter((line) => line && !line.startsWith('```') && line !== '{' && line !== '}');

    return Array.from({ length: count }, (_, index) => {
        const item = (list[index] && typeof list[index] === 'object' ? list[index] : {}) as {
            name?: unknown;
            description?: unknown;
            content?: unknown;
        };
        const line = lines[index] || '';
        const fallback = planFromLine(line, index);
        const name = sanitizeLayerName(item.name || fallback.name, `图层 ${index + 1}`);
        const description = String(item.description || item.content || line || name).trim() || name;
        return { id: index + 1, name, description };
    });
}

export function plansFromOptions(options: OneClickSplitOption[]): OneClickLayerPlan[] {
    return options
        .filter((option) => option.selected && option.label.trim())
        .map((option, index) => ({
            id: index + 1,
            name: sanitizeLayerName(option.label, `图层 ${index + 1}`),
            description: `提取图片中的${option.label.trim()}`,
        }));
}

export function plansFromRegions(count: number): OneClickLayerPlan[] {
    return Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        name: `框选 ${index + 1}`,
        description: `提取红色框 ${index + 1} 内的元素`,
    }));
}
