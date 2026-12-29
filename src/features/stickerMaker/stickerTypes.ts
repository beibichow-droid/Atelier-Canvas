export type StickerMaterial =
    | 'flat'
    | 'glossy'
    | 'matte'
    | 'puffy'
    | 'holographic'
    | 'gold'
    | 'chrome'
    | 'glitter';

export type StickerStylePresetId =
    | 'none'
    | 'vinyl'
    | 'riso'
    | 'patch'
    | 'clay'
    | 'badge';

export type StickerViewMode = '2d' | '3d';

export type SheetPaperId = 'a4' | 'letter';

export interface StickerBorderConfig {
    enabled: boolean;
    /** 0.5..10 mm */
    widthMm: number;
    /** 0..10 mm */
    smoothMm: number;
    color: string;
}

export interface StickerFinishConfig {
    material: StickerMaterial;
    view: StickerViewMode;
    /** 光照方向 -1..1 */
    lightX: number;
    lightY: number;
    /** 3D 视角 -35..35 度 */
    yawDeg: number;
    pitchDeg: number;
}

export interface StickerItem {
    id: string;
    name: string;
    /** 原图（用于重绘） */
    sourceUrl: string;
    /** 干净透明前景 RGBA 图 */
    cutoutUrl: string;
    origin: 'starter' | 'upload' | 'prompt' | 'restyle';
    styleId: StickerStylePresetId;
    prompt: string;
    /** 物理长边尺寸（mm，10..300，默认 60） */
    sizeMm: number;
    border: StickerBorderConfig;
    finish: StickerFinishConfig;
    createdAt: number;
}

export interface StickerMaterialOption {
    id: StickerMaterial;
    label: string;
    swatchCss: string;
}

export const STICKER_MATERIALS: StickerMaterialOption[] = [
    { id: 'flat', label: '平面', swatchCss: 'linear-gradient(135deg, #d4d4d8, #a1a1aa)' },
    { id: 'glossy', label: '亮面', swatchCss: 'linear-gradient(135deg, #ffffff 0%, #93c5fd 45%, #3b82f6 100%)' },
    { id: 'matte', label: '哑光', swatchCss: 'linear-gradient(135deg, #e7e5e4, #a8a29e)' },
    { id: 'puffy', label: '立体泡棉', swatchCss: 'radial-gradient(circle at 35% 30%, #fef08a, #f59e0b 65%, #b45309 100%)' },
    { id: 'holographic', label: '镭射全息', swatchCss: 'linear-gradient(135deg, #f472b6, #a78bfa, #38bdf8, #4ade80, #facc15)' },
    { id: 'gold', label: '烫金', swatchCss: 'linear-gradient(135deg, #fef3c7, #f59e0b 48%, #92400e 100%)' },
    { id: 'chrome', label: '镀铬银', swatchCss: 'linear-gradient(180deg, #f8fafc 0%, #cbd5e1 44%, #334155 52%, #e2e8f0 100%)' },
    { id: 'glitter', label: '闪粉亮片', swatchCss: 'radial-gradient(circle at 30% 30%, #ffffff, #f9a8d4 40%, #818cf8 100%)' },
];

export interface StickerStylePreset {
    id: StickerStylePresetId;
    label: string;
    ownEdge?: boolean;
    cue: string;
}

export const STICKER_STYLE_PRESETS: StickerStylePreset[] = [
    { id: 'none', label: '原风格', cue: '' },
    {
        id: 'vinyl',
        label: '乙烯基贴纸',
        cue: 'Style: tactile vinyl sticker illustration, bold clean ink linework, vibrant screen-printed spot colors, cohesive silhouette, zero background clutter.',
    },
    {
        id: 'riso',
        label: '孔版印刷',
        cue: 'Style: artisanal risograph print sticker, tactile halftone ink grain, limited vermilion/cobalt/mustard ink palette, clean silhouette.',
    },
    {
        id: 'patch',
        label: '刺绣布贴',
        ownEdge: true,
        cue: 'Style: macro studio photograph of an embroidered merit patch sticker, realistic satin thread stitching, raised merrowed border stitch, isolated on transparent alpha.',
    },
    {
        id: 'clay',
        label: '软陶粘土',
        cue: 'Style: handcrafted matte polymer clay miniature sticker, subtle fingerprint craft texture, soft diffused tabletop studio lighting, clean silhouette.',
    },
    {
        id: 'badge',
        label: '复古徽章',
        ownEdge: true,
        cue: 'Style: cohesive vintage craft club emblem badge sticker with integrated crisp lettering and framing border, sharp readable typography, isolated silhouette.',
    },
];

export const BORDER_COLOR_PRESETS = [
    { label: '纯白', hex: '#ffffff' },
    { label: '纯黑', hex: '#111113' },
    { label: '亮黄', hex: '#ffd23f' },
    { label: '珊瑚红', hex: '#ff5a5f' },
    { label: '钴蓝', hex: '#3d8bfd' },
    { label: '翠绿', hex: '#2ec27e' },
];

export const SHEET_PAPERS: Record<SheetPaperId, { label: string; widthMm: number; heightMm: number }> = {
    a4: { label: 'A4 (210 × 297 mm)', widthMm: 210, heightMm: 297 },
    letter: { label: 'US Letter (215.9 × 279.4 mm)', widthMm: 215.9, heightMm: 279.4 },
};

export const PEEL_CYCLE_MS = 3400;

export const DEFAULT_STICKER_BORDER: StickerBorderConfig = {
    enabled: true,
    widthMm: 3,
    smoothMm: 2,
    color: '#ffffff',
};

export const DEFAULT_STICKER_FINISH: StickerFinishConfig = {
    material: 'holographic',
    view: '3d',
    lightX: -0.35,
    lightY: -0.35,
    yawDeg: -16,
    pitchDeg: -10,
};

export const STICKER_MODEL_KEY = 'sticker_maker_model_v1';
export const STICKER_FLOW_RES_KEY = 'sticker_maker_flow_res_v1';
export const STICKER_FLOW_THINKING_KEY = 'sticker_maker_flow_thinking_v1';
