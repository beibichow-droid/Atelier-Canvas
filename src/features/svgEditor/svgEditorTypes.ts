export type SvgLayerKind = 'image' | 'text' | 'rect' | 'circle' | 'raw-svg';

export interface SvgLayerFilters {
    brightness: number; // 0 ~ 200, default 100
    contrast: number;   // 0 ~ 200, default 100
    saturate: number;   // 0 ~ 200, default 100
    blur: number;       // 0 ~ 24 px, default 0
}

export interface SvgLayerNode {
    id: string;
    name: string;
    kind: SvgLayerKind;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    opacity: number;
    visible: boolean;
    locked: boolean;
    filters: SvgLayerFilters;
    /** image 类型专属 */
    imageUrl?: string;
    hasAlpha?: boolean;
    /** text 类型专属 */
    text?: string;
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: number;
    textAlign?: 'left' | 'center' | 'right';
    lineHeight?: number;
    /** text / rect / circle 通用样式 */
    fill?: string;
    stroke?: string;
    strokeWidth?: number;
    /** rect 专属圆角 */
    rx?: number;
    /** raw-svg 专属：内联矢量片段（位于 <g> 内） */
    rawSvgMarkup?: string;
    rawViewBox?: { width: number; height: number };
    /** AI 局部处理中状态 */
    pendingLabel?: string;
}

export interface SvgSceneVersion {
    id: string;
    label: string;
    createdAt: number;
    note: string;
    width: number;
    height: number;
    layers: SvgLayerNode[];
}

export interface SvgSceneState {
    width: number;
    height: number;
    layers: SvgLayerNode[];
    sourcePrompt: string;
    versions: SvgSceneVersion[];
}

export interface SvgCanvasPreset {
    id: string;
    label: string;
    width: number;
    height: number;
    ratio: string;
}

export const SVG_CANVAS_PRESETS: SvgCanvasPreset[] = [
    { id: '4:5', label: '4:5 海报 (1024×1280)', width: 1024, height: 1280, ratio: '4:5' },
    { id: '1:1', label: '1:1 方形 (1024×1024)', width: 1024, height: 1024, ratio: '1:1' },
    { id: '16:9', label: '16:9 横版 (1280×720)', width: 1280, height: 720, ratio: '16:9' },
    { id: '9:16', label: '9:16 竖版 (720×1280)', width: 720, height: 1280, ratio: '9:16' },
    { id: '4:3', label: '4:3 标准 (1200×900)', width: 1200, height: 900, ratio: '4:3' },
    { id: '3:4', label: '3:4 竖版 (900×1200)', width: 900, height: 1200, ratio: '3:4' },
    { id: '3:2', label: '3:2 摄影 (1200×800)', width: 1200, height: 800, ratio: '3:2' },
];

export const SVG_FONT_OPTIONS: Array<{ value: string; label: string }> = [
    { value: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif', label: '思源黑体 / 默认无衬线' },
    { value: '"Noto Serif SC", "Songti SC", Georgia, serif', label: '思源宋体 / 衬线' },
    { value: 'Inter, system-ui, sans-serif', label: 'Inter 现代无衬线' },
    { value: '"Playfair Display", Georgia, serif', label: 'Playfair Display 复古衬线' },
    { value: 'Montserrat, sans-serif', label: 'Montserrat 几何标题' },
    { value: 'Oswald, Impact, sans-serif', label: 'Oswald 窄体海报' },
    { value: '"Space Grotesk", sans-serif', label: 'Space Grotesk 科技感' },
    { value: '"JetBrains Mono", ui-monospace, monospace', label: 'JetBrains Mono 等宽' },
];

export const DEFAULT_SVG_FILTERS: SvgLayerFilters = {
    brightness: 100,
    contrast: 100,
    saturate: 100,
    blur: 0,
};

export const SVG_LAYER_KIND_LABELS: Record<SvgLayerKind, string> = {
    image: '贴图',
    text: '文字',
    rect: '矩形',
    circle: '圆形',
    'raw-svg': '矢量',
};

export const SVG_SPLIT_CHANNEL_STORAGE_KEY = 'qiaodoumayi_svg_editor_split_channel';
export const SVG_EDIT_MODEL_STORAGE_KEY = 'qiaodoumayi_svg_editor_edit_model';
export const SVG_EDIT_GROUP_STORAGE_KEY = 'qiaodoumayi_svg_editor_edit_group';
export const SVG_CHAT_MODEL_STORAGE_KEY = 'qiaodoumayi_svg_editor_chat_model';
export const SVG_CHAT_GROUP_STORAGE_KEY = 'qiaodoumayi_svg_editor_chat_group';
