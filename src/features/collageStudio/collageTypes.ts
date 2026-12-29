export type CollageRatioId = 'square' | 'portrait' | 'story' | 'landscape' | 'banner';

export type CollageBgMode = 'paper' | 'pegboard' | 'transparent' | 'ruled' | 'graph' | 'dots';

export type CollageSplitMode = 'cut' | 'tear';

export type CollageAnimMode = 'off' | 'wiggle' | 'staccato';

export type StaccatoStyle = 'slap' | 'fade' | 'slide';

export interface TearSeam {
    /** 归一化 [0..1] 空间下的切口折线 */
    points: Array<{ x: number; y: number }>;
    /** 保留侧：1 或 -1 */
    side: 1 | -1;
    /** 是否为闭合挖洞切口 */
    closed?: boolean;
}

export interface CollageItem {
    id: string;
    name: string;
    /** 原始透明或矩形图 URL（用于无损切换白边） */
    srcUrl: string;
    /** 渲染用图（含可选手撕棉纸白边） */
    displayUrl?: string;
    kind: 'photo' | 'cutout' | 'tape' | 'stamp';
    /** 画布逻辑中心坐标 */
    x: number;
    y: number;
    width: number;
    height: number;
    scale: number;
    /** 旋转角度（度） */
    rotation: number;
    zIndex: number;
    opacity: number;
    flipH: boolean;
    flipV: boolean;
    /** 是否开启手撕棉纸白边（仅 photo/cutout 有效） */
    hasBorder: boolean;
    borderSeed: number;
    /** 历史撕裂/裁剪边缘记忆 */
    tearSeams?: TearSeam[];
}

export interface CollagePhotoAsset {
    id: string;
    name: string;
    url: string;
    width: number;
    height: number;
    builtin?: boolean;
}

export interface CollageCutoutAsset {
    id: string;
    name: string;
    url: string;
    width: number;
    height: number;
    builtin?: boolean;
}

export interface CollageKitAsset {
    id: string;
    name: string;
    kind: 'tape' | 'stamp';
    url: string;
    width: number;
    height: number;
}

export interface CollageAnimationConfig {
    mode: CollageAnimMode;
    /** Wiggle 速度 1..50 -> 6..24 fps */
    wiggleSpeed: number;
    /** Wiggle 抖动幅度 1..15 */
    wiggleIntensity: number;
    /** Staccato 每个元素入场间隔（秒，0.2..1.2） */
    staccatoInterval: number;
    staccatoStyle: StaccatoStyle;
}

export interface CollageRatioPreset {
    id: CollageRatioId;
    label: string;
    width: number;
    height: number;
}

export const COLLAGE_RATIO_PRESETS: CollageRatioPreset[] = [
    { id: 'square', label: '1:1 方形', width: 800, height: 800 },
    { id: 'portrait', label: '4:5 竖版', width: 800, height: 1000 },
    { id: 'story', label: '9:16 竖屏', width: 720, height: 1280 },
    { id: 'landscape', label: '16:9 横屏', width: 1200, height: 675 },
    { id: 'banner', label: '3:1 横幅', width: 1200, height: 400 },
];

export const COLLAGE_BG_OPTIONS: Array<{ value: CollageBgMode; label: string }> = [
    { value: 'paper', label: '彩色棉纸' },
    { value: 'pegboard', label: '洞洞板' },
    { value: 'transparent', label: '透明背景' },
    { value: 'ruled', label: '横线笔记纸' },
    { value: 'graph', label: '蓝格方格纸' },
    { value: 'dots', label: '米色点阵纸' },
];

export const PAPER_COLOR_PRESETS = [
    '#F4F1EA',
    '#D4AE4B',
    '#D2483C',
    '#2E5A4C',
    '#233B6E',
    '#E8B4B8',
    '#1F1F23',
    '#FFFFFF',
];

export const PEGBOARD_COLOR_PRESETS = [
    '#C29467',
    '#D8C3A5',
    '#3B3D42',
    '#4A6B5D',
    '#E9E4DA',
];

export const DEFAULT_COLLAGE_ANIM: CollageAnimationConfig = {
    mode: 'off',
    wiggleSpeed: 18,
    wiggleIntensity: 6,
    staccatoInterval: 0.42,
    staccatoStyle: 'slap',
};

export const COLLAGE_MODEL_KEY = 'collage_studio_model_v1';
export const COLLAGE_FLOW_RES_KEY = 'collage_studio_flow_res_v1';
export const COLLAGE_FLOW_THINKING_KEY = 'collage_studio_flow_thinking_v1';
