export type ParallaxCameraPreset =
    | 'still'
    | 'push-in'
    | 'pull-out'
    | 'pan'
    | 'orbit'
    | 'spiral'
    | 'vertigo'
    | 'handheld';

export type ParallaxLensPreset = 'wide' | 'normal' | 'tele';

export type ParallaxInOutPreset =
    | 'none'
    | 'fade'
    | 'rise'
    | 'drop'
    | 'grow'
    | 'popup'
    | 'from-back'
    | 'spin';

export type ParallaxLoopPreset =
    | 'none'
    | 'parallax'
    | 'float'
    | 'sway'
    | 'breathe'
    | 'orbit'
    | 'glitch'
    | 'drift'
    | 'pulse'
    | 'depth-wave';

export type ParallaxBlendMode = 'normal' | 'multiply' | 'screen' | 'add';
export type ParallaxStageView = 'card' | 'framed' | 'exploded';

export interface ParallaxLayerMotion {
    inPreset: ParallaxInOutPreset;
    inDuration: number;   // seconds
    inDelay: number;      // seconds
    loopPreset: ParallaxLoopPreset;
    loopStrength: number; // 0 ~ 2
    loopSpeed: number;    // 0.25 ~ 3 (cycles per duration)
    outPreset: ParallaxInOutPreset;
    outDuration: number;  // seconds
}

export interface ParallaxLayer {
    id: string;
    name: string;
    url: string;
    /** 0 = 最前（贴近镜头），1 = 最后（背景最远） */
    depth: number;
    /** 归一化偏移（-1 ~ 1） */
    x: number;
    y: number;
    scale: number;
    rotation: number; // deg
    opacity: number;  // 0 ~ 1
    blur: number;     // 0 ~ 20 px
    blend: ParallaxBlendMode;
    visible: boolean;
    locked: boolean;
    hasAlpha: boolean;
    naturalWidth: number;
    naturalHeight: number;
    motion: ParallaxLayerMotion;
}

export interface ParallaxCameraConfig {
    preset: ParallaxCameraPreset;
    strength: number;     // 0 ~ 1
    lens: ParallaxLensPreset;
    spacing: number;      // 0 ~ 3 (1 = 100%)
    focusDepth: number;   // 0 ~ 1
    dofAperture: number;  // 0 ~ 1
    pingPong: boolean;
    reverse: boolean;
    mouseParallax: boolean;
    cardBgColor: string;
}

export interface ParallaxProjectState {
    width: number;
    height: number;
    duration: number; // 1 ~ 20 seconds
    viewMode: ParallaxStageView;
    camera: ParallaxCameraConfig;
    layers: ParallaxLayer[];
    sourceName: string;
}

export const DEFAULT_LAYER_MOTION: ParallaxLayerMotion = {
    inPreset: 'fade',
    inDuration: 0.7,
    inDelay: 0,
    loopPreset: 'float',
    loopStrength: 0.4,
    loopSpeed: 1,
    outPreset: 'none',
    outDuration: 0.6,
};

export const DEFAULT_PARALLAX_CAMERA: ParallaxCameraConfig = {
    preset: 'orbit',
    strength: 0.55,
    lens: 'normal',
    spacing: 1,
    focusDepth: 0.35,
    dofAperture: 0,
    pingPong: true,
    reverse: false,
    mouseParallax: true,
    cardBgColor: '#0e0f13',
};

export const PARALLAX_CAMERA_OPTIONS: Array<{ value: ParallaxCameraPreset; label: string }> = [
    { value: 'still', label: '静止镜头（Still）' },
    { value: 'orbit', label: '环绕视差（Orbit）' },
    { value: 'push-in', label: '推近镜头（Push in）' },
    { value: 'pull-out', label: '拉远镜头（Pull out）' },
    { value: 'pan', label: '横向摇移（Pan）' },
    { value: 'spiral', label: '螺旋推进（Spiral）' },
    { value: 'vertigo', label: '希区柯克变焦（Vertigo）' },
    { value: 'handheld', label: '手持微晃（Handheld）' },
];

export const PARALLAX_LENS_OPTIONS: Array<{ value: ParallaxLensPreset; label: string; fov: number }> = [
    { value: 'wide', label: '广角 50°', fov: 50 },
    { value: 'normal', label: '标准 30°', fov: 30 },
    { value: 'tele', label: '长焦 14°', fov: 14 },
];

export const PARALLAX_IN_OUT_OPTIONS: Array<{ value: ParallaxInOutPreset; label: string }> = [
    { value: 'none', label: '无' },
    { value: 'fade', label: '淡入 / 淡出' },
    { value: 'rise', label: '上浮入场' },
    { value: 'drop', label: '下落入场' },
    { value: 'grow', label: '缩放弹出' },
    { value: 'popup', label: '立体书翻折（Pop-up）' },
    { value: 'from-back', label: '景深飞入' },
    { value: 'spin', label: '旋转入场' },
];

export const PARALLAX_LOOP_OPTIONS: Array<{ value: ParallaxLoopPreset; label: string }> = [
    { value: 'none', label: '无' },
    { value: 'parallax', label: '视差微动' },
    { value: 'float', label: '轻盈漂浮' },
    { value: 'sway', label: '柔和摇摆' },
    { value: 'breathe', label: '呼吸缩放' },
    { value: 'orbit', label: '圆周微绕' },
    { value: 'glitch', label: '故障抖动' },
    { value: 'drift', label: '横向飘移' },
    { value: 'pulse', label: '节奏脉冲' },
    { value: 'depth-wave', label: '前后景深波浪' },
];

export const PARALLAX_BLEND_OPTIONS: Array<{ value: ParallaxBlendMode; label: string }> = [
    { value: 'normal', label: '正常（Normal）' },
    { value: 'multiply', label: '正片叠底（Multiply）' },
    { value: 'screen', label: '滤色（Screen）' },
    { value: 'add', label: '线性减淡（Glow）' },
];

export const PARALLAX_POSTER_RATIOS = ['2:3', '3:4', '4:5', '9:16', '1:1'] as const;

export const PARALLAX_SPLIT_CHANNEL_KEY = 'qiaodoumayi_parallax_split_channel';
export const PARALLAX_EDIT_MODEL_KEY = 'qiaodoumayi_parallax_edit_model';
export const PARALLAX_EDIT_GROUP_KEY = 'qiaodoumayi_parallax_edit_group';

/** 线性启发式深度赋值：第 0 层背景 = 1（最远），前景从 0.8 到 0 递近 */
export function assignInitialDepths(count: number): number[] {
    if (count <= 0) return [];
    if (count === 1) return [1];
    const depths: number[] = [1];
    const fg = count - 1;
    for (let i = 1; i < count; i++) {
        if (fg === 1) depths.push(0.3);
        else depths.push(Number((0.8 - (0.8 * (i - 1)) / (fg - 1)).toFixed(3)));
    }
    return depths;
}
