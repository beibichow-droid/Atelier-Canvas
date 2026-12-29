export type StampEdgeFinish = 'clean' | 'torn' | 'sticker';

export type BrushPresetId = 'ribbon' | 'scatter' | 'dense' | 'single';

export type BrushOrderMode = 'shuffle' | 'sequence' | 'random';

export type BrushBlendMode = 'normal' | 'multiply' | 'screen';

export type BrushToolMode = 'brush' | 'eraser';

export type CutoutToolMode = 'smart-whole' | 'smart-part' | 'lasso' | 'box';

export type BgPresetId = 'paper' | 'dark' | 'white' | 'transparent' | 'custom' | 'image';

export type CanvasRatioPresetId = '1:1' | '4:5' | '3:4' | '2:3' | '3:2' | '16:9';

export interface BrushStamp {
    id: string;
    name: string;
    /** 始终保留干净透明底 PNG/SVG 原图，切换边缘质感时无损重算 */
    baseUrl: string;
    /** 当前应用了 finish 后的渲染用图像 URL */
    displayUrl: string;
    finish: StampEdgeFinish;
    width: number;
    height: number;
    source: 'starter' | 'upload' | 'cutout' | 'ai-gen' | 'ai-variant';
    prompt?: string;
    createdAt: number;
}

export interface BrushParams {
    size: number;            // 24..1000 px (逻辑画布像素)
    spacing: number;         // 12..220 %
    scatter: number;         // 0..220 px
    followStroke: boolean;
    randomMirror: boolean;
    sizeJitter: number;      // 0..80 %
    angle: number;           // -180..180 deg
    rotationJitter: number;  // 0..180 deg
    paperShadow: boolean;
    opacity: number;         // 0.1..1
    opacityJitter: number;   // 0..70 %
    hueJitter: number;       // 0..180 deg
    blend: BrushBlendMode;
    order: BrushOrderMode;
}

export interface StampPlacement {
    id: string;
    stampId: string;
    x: number;
    y: number;
    width: number;
    height: number;
    /** 弧度 */
    rotation: number;
    flipX: boolean;
    opacity: number;
    hueShift: number;
    blend: BrushBlendMode;
    paperShadow: boolean;
}

export type BrushHistoryOp =
    | { kind: 'paint'; placements: StampPlacement[] }
    | { kind: 'remove-stamps'; removedIds: string[] };

export interface CanvasBgConfig {
    preset: BgPresetId;
    customColor: string;
    imageUrl?: string;
}

export interface CanvasRatioPreset {
    id: CanvasRatioPresetId;
    label: string;
    width: number;
    height: number;
}

export const CANVAS_RATIO_PRESETS: CanvasRatioPreset[] = [
    { id: '1:1', label: '1:1 正方', width: 1200, height: 1200 },
    { id: '4:5', label: '4:5 竖版', width: 1080, height: 1350 },
    { id: '3:4', label: '3:4 海报', width: 1080, height: 1440 },
    { id: '2:3', label: '2:3 画册', width: 1024, height: 1536 },
    { id: '3:2', label: '3:2 横版', width: 1536, height: 1024 },
    { id: '16:9', label: '16:9 宽屏', width: 1600, height: 900 },
];

export const BG_PRESETS: Array<{ id: BgPresetId; label: string; color?: string }> = [
    { id: 'paper', label: '暖纸', color: '#f2ede3' },
    { id: 'dark', label: '深黑', color: '#111112' },
    { id: 'white', label: '纯白', color: '#ffffff' },
    { id: 'transparent', label: '透明' },
];

export const STAMP_FINISH_OPTIONS: Array<{ value: StampEdgeFinish; label: string; shortLabel: string }> = [
    { value: 'clean', label: '无边（干净透明）', shortLabel: '无边' },
    { value: 'torn', label: '手撕纸边（纤维毛边）', shortLabel: '手撕' },
    { value: 'sticker', label: '贴纸白边（模切描边）', shortLabel: '白边' },
];

export const BRUSH_ORDER_OPTIONS: Array<{ value: BrushOrderMode; label: string }> = [
    { value: 'shuffle', label: '洗牌轮换（不连重）' },
    { value: 'sequence', label: '顺序循环（1→2→3）' },
    { value: 'random', label: '完全随机' },
];

export const BRUSH_BLEND_OPTIONS: Array<{ value: BrushBlendMode; label: string }> = [
    { value: 'normal', label: '正常 (Normal)' },
    { value: 'multiply', label: '正片叠底 (Multiply)' },
    { value: 'screen', label: '滤色 (Screen)' },
];

export const BRUSH_PRESETS: Record<BrushPresetId, { label: string; desc: string; patch: Partial<BrushParams> }> = {
    ribbon: {
        label: '丝带',
        desc: '沿笔迹顺滑排列',
        patch: {
            spacing: 42,
            scatter: 6,
            followStroke: true,
            randomMirror: false,
            sizeJitter: 8,
            rotationJitter: 8,
            opacityJitter: 0,
        },
    },
    scatter: {
        label: '散落',
        desc: '自然随机撒花',
        patch: {
            spacing: 78,
            scatter: 88,
            followStroke: false,
            randomMirror: true,
            sizeJitter: 34,
            rotationJitter: 180,
            opacityJitter: 10,
        },
    },
    dense: {
        label: '堆叠',
        desc: '密集拼贴覆盖',
        patch: {
            spacing: 28,
            scatter: 38,
            followStroke: false,
            randomMirror: true,
            sizeJitter: 26,
            rotationJitter: 55,
            opacityJitter: 0,
        },
    },
    single: {
        label: '单枚',
        desc: '点击精准盖章',
        patch: {
            spacing: 180,
            scatter: 0,
            followStroke: false,
            randomMirror: false,
            sizeJitter: 0,
            rotationJitter: 0,
            opacityJitter: 0,
        },
    },
};

export const DEFAULT_BRUSH_PARAMS: BrushParams = {
    size: 160,
    spacing: 48,
    scatter: 10,
    followStroke: true,
    randomMirror: false,
    sizeJitter: 12,
    angle: 0,
    rotationJitter: 12,
    paperShadow: true,
    opacity: 1,
    opacityJitter: 0,
    hueJitter: 0,
    blend: 'normal',
    order: 'shuffle',
};

export const IMAGE_BRUSH_MODEL_KEY = 'image_brush_model_v1';
export const IMAGE_BRUSH_FLOW_RES_KEY = 'image_brush_flow_res_v1';
export const IMAGE_BRUSH_FLOW_THINKING_KEY = 'image_brush_flow_thinking_v1';
