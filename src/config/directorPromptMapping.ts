/**
 * 导演模式运镜配置映射
 * 用于 DirectorNode 节点，提供专业的摄像机运镜指令配置
 */

// ============================================
// 类型定义
// ============================================

export interface DirectorItemBase {
    label: string;
    labelEn: string;
    prompt: string;
}

export interface MovementItem extends DirectorItemBase {
    icon: string;
}

export interface CinemaItem extends DirectorItemBase {
    image?: string;
}

export type CameraMovementKey = string;
export type MovementDirectionKey = string;
export type CameraAngleKey = string;
export type FollowModeKey = string;
export type SignatureStyleKey = string;
export type DeviceSimulationKey = string;
export type CameraModelKey = string;
export type LensTypeKey = string;
export type FocalLengthKey = string;

export interface DirectorSettings {
    movements: CameraMovementKey[];
    directions: MovementDirectionKey[];
    angles: CameraAngleKey[];
    followModes: FollowModeKey[];
    styles: SignatureStyleKey[];
    devices: DeviceSimulationKey[];
    camera: CameraModelKey | null;
    lens: LensTypeKey | null;
    focalLength: FocalLengthKey | null;
}

// ============================================
// 机位运动 (Camera Movement)
// ============================================
export const CAMERA_MOVEMENTS: Record<CameraMovementKey, MovementItem> = {
    static: { label: '定', labelEn: 'Static', icon: 'Lock', prompt: 'stable static shot, no camera movement, fixed frame' },
    'dolly-in': { label: '推', labelEn: 'Dolly In', icon: 'ArrowRight', prompt: 'dolly in, camera moving closer to subject, dynamic push-in' },
    'dolly-out': { label: '拉', labelEn: 'Dolly Out', icon: 'ArrowLeft', prompt: 'dolly out, camera pulling back, expanding perspective' },
    pan: { label: '摇', labelEn: 'Pan', icon: 'RotateCw', prompt: 'smooth horizontal panning shot, rotating on X-axis' },
    truck: { label: '移', labelEn: 'Truck', icon: 'MoveHorizontal', prompt: 'lateral trucking shot, side-to-side tracking movement' },
    follow: { label: '跟', labelEn: 'Follow', icon: 'UserCheck', prompt: 'tracking shot, following the subject from behind or side' },
    orbit: { label: '绕', labelEn: 'Orbit', icon: 'ArrowLeftRight', prompt: '360-degree orbital shot, camera circling the subject' },
    'whip-pan': { label: '甩', labelEn: 'Whip Pan', icon: 'Activity', prompt: 'rapid whip pan, motion blur during transition' },
    crash: { label: '冲', labelEn: 'Crash Zoom', icon: 'ZoomIn', prompt: 'fast crash zoom, sudden dramatic focal length change' },
};

// ============================================
// 运动方向 (Movement Direction)
// ============================================
export const MOVEMENT_DIRECTIONS: Record<MovementDirectionKey, MovementItem> = {
    forward: { label: '向前', labelEn: 'Forward', icon: 'ArrowRight', prompt: 'moving forward' },
    backward: { label: '向后', labelEn: 'Backward', icon: 'ArrowLeft', prompt: 'retreating backward' },
    left: { label: '向左', labelEn: 'Left', icon: 'ArrowLeft', prompt: 'sliding left' },
    right: { label: '向右', labelEn: 'Right', icon: 'ArrowRight', prompt: 'sliding right' },
    up: { label: '向上', labelEn: 'Up', icon: 'ArrowUp', prompt: 'boom up, ascending' },
    down: { label: '向下', labelEn: 'Down', icon: 'ArrowDown', prompt: 'boom down, descending' },
};

// ============================================
// 机位角度 (Camera Angle)
// ============================================
export const CAMERA_ANGLES: Record<CameraAngleKey, MovementItem> = {
    'eye-level': { label: '平视', labelEn: 'Eye Level', icon: 'Eye', prompt: 'eye-level shot, neutral perspective' },
    'low-angle': { label: '低昂', labelEn: 'Low Angle', icon: 'TrendingUp', prompt: 'low angle shot, heroic perspective, looking up' },
    'high-angle': { label: '高俯', labelEn: 'High Angle', icon: 'TrendingDown', prompt: 'high angle shot, looking down at the subject' },
    overhead: { label: '上帝视角', labelEn: 'Overhead', icon: 'Maximize', prompt: 'top-down shot, overhead view, vertical down angle' },
    'birds-eye': { label: '鸟瞰', labelEn: "Bird's Eye", icon: 'Navigation', prompt: 'bird\'s eye view, high altitude aerial perspective' },
    pov: { label: 'POV', labelEn: 'POV', icon: 'UserCheck', prompt: 'first-person perspective, subjective camera, POV' },
    dutch: { label: '荷兰角', labelEn: 'Dutch Angle', icon: 'RotateCw', prompt: 'dutch angle, canted frame, tilted horizon line' },
};

// ============================================
// 跟随模式 (Follow Mode)
// ============================================
export const FOLLOW_MODES: Record<FollowModeKey, MovementItem> = {
    lock: { label: '锁定', labelEn: 'Lock', icon: 'Lock', prompt: 'locked-on subject, fixed framing' },
    smooth: { label: '平滑', labelEn: 'Smooth', icon: 'Activity', prompt: 'smooth following, gentle motion' },
    reactive: { label: '响应', labelEn: 'Reactive', icon: 'RefreshCcw', prompt: 'reactive tracking, dynamic reframing' },
    manual: { label: '手动', labelEn: 'Manual', icon: 'Hand', prompt: 'manual following, operator-controlled' },
};

// ============================================
// 经典风格 (Signature Style)
// ============================================
export const SIGNATURE_STYLES: Record<SignatureStyleKey, MovementItem> = {
    'one-point': { label: '单点透视', labelEn: 'One-point', icon: 'Box', prompt: 'one-point perspective, symmetrical composition, Kubrick style' },
    'dolly-zoom': { label: '希区柯克变焦', labelEn: 'Dolly Zoom', icon: 'Maximize', prompt: 'Hitchcock zoom, vertigo effect, simultaneous track and zoom' },
    'snap-zoom': { label: '昆汀快速变焦', labelEn: 'Snap Zoom', icon: 'ZoomIn', prompt: 'snap zoom, sudden rapid zoom-in on subject' },
    inception: { label: '盗梦空间旋转', labelEn: 'Inception', icon: 'RefreshCcw', prompt: 'inception style roll, 360-degree barrel roll, rotating frame' },
    'bullet-time': { label: '子弹时间', labelEn: 'Bullet Time', icon: 'Clock', prompt: 'bullet time, frozen time, rotating around still subject' },
    'slow-motion': { label: '升格慢动作', labelEn: 'Slow Motion', icon: 'Timer', prompt: 'cinematic slow motion, high frame rate, overcranked' },
};

// ============================================
// 模拟设备 (Device Simulation)
// ============================================
export const DEVICE_SIMULATIONS: Record<DeviceSimulationKey, MovementItem> = {
    'fpv-drone': { label: 'FPV穿越机', labelEn: 'FPV Drone', icon: 'Navigation', prompt: 'FPV drone shot, fast low-altitude agile flight' },
    aerial: { label: '航拍', labelEn: 'Aerial', icon: 'Plane', prompt: 'wide aerial drone shot, high altitude sweeping view' },
    handheld: { label: '手持运镜', labelEn: 'Handheld', icon: 'Hand', prompt: 'handheld movement, organic camera shake, raw texture' },
    crane: { label: '摇臂', labelEn: 'Crane', icon: 'ChevronsUp', prompt: 'jib/crane shot, smooth vertical and sweeping movement' },
    'robot-arm': { label: '机械臂', labelEn: 'Robot Arm', icon: 'Box', prompt: 'robot arm shot, precise mechanical movement' },
    'action-cam': { label: '运动相机', labelEn: 'Action Cam', icon: 'Cable', prompt: 'GoPro style, wide-angle distortion, action-cam aesthetic' },
};

// ============================================
// 相机型号 (Camera Models)
// ============================================
export const CAMERA_MODELS: Record<CameraModelKey, CinemaItem> = {
    arri: { label: 'ARRI', labelEn: 'ARRI Alexa', prompt: 'ARRI Alexa cinematic look, film-like color science' },
    red: { label: 'RED', labelEn: 'RED Cinema', prompt: 'RED cinema camera, high dynamic range, sharp detail' },
    sony: { label: 'Sony', labelEn: 'Sony Venice', prompt: 'Sony Venice, natural skin tones, versatile color' },
    bmpcc: { label: 'BMPCC', labelEn: 'Blackmagic', prompt: 'Blackmagic Pocket Cinema, RAW flexibility, film emulation' },
};

// ============================================
// 镜头类型 (Lens Types)
// ============================================
export const LENS_TYPES: Record<LensTypeKey, CinemaItem> = {
    prime: { label: '定焦', labelEn: 'Prime', prompt: 'prime lens, shallow depth of field, crisp bokeh' },
    zoom: { label: '变焦', labelEn: 'Zoom', prompt: 'zoom lens, versatile focal range, smooth parfocal' },
    anamorphic: { label: '变形', labelEn: 'Anamorphic', prompt: 'anamorphic lens, cinematic 2.39:1 squeeze, horizontal flare' },
    vintage: { label: '复古', labelEn: 'Vintage', prompt: 'vintage lens character, soft edges, warm coating' },
};

// ============================================
// 焦段范围 (Focal Lengths)
// ============================================
export const FOCAL_LENGTHS: Record<FocalLengthKey, CinemaItem> = {
    '14mm': { label: '14mm', labelEn: '14mm Ultra Wide', prompt: '14mm ultra wide, dramatic distortion, environmental context' },
    '24mm': { label: '24mm', labelEn: '24mm Wide', prompt: '24mm wide angle, natural perspective, establishing shot' },
    '35mm': { label: '35mm', labelEn: '35mm', prompt: '35mm cinematic standard, versatile storytelling' },
    '50mm': { label: '50mm', labelEn: '50mm Normal', prompt: '50mm normal lens, human eye perspective' },
    '85mm': { label: '85mm', labelEn: '85mm Portrait', prompt: '85mm portrait, flattering compression, shallow DOF' },
    '135mm': { label: '135mm', labelEn: '135mm Tele', prompt: '135mm telephoto, compressed perspective, intimate close-up' },
};

// ============================================
// 运动控制分组 (用于扩展)
// ============================================
export const MOVEMENT_CONTROL_GROUPS: Record<string, string[]> = {
    movements: Object.keys(CAMERA_MOVEMENTS),
    directions: Object.keys(MOVEMENT_DIRECTIONS),
    angles: Object.keys(CAMERA_ANGLES),
    followModes: Object.keys(FOLLOW_MODES),
    styles: Object.keys(SIGNATURE_STYLES),
    devices: Object.keys(DEVICE_SIMULATIONS),
};

// ============================================
// 默认设置
// ============================================
export const DEFAULT_DIRECTOR_SETTINGS: DirectorSettings = {
    movements: [],
    directions: [],
    angles: [],
    followModes: [],
    styles: [],
    devices: [],
    camera: null,
    lens: null,
    focalLength: null,
};

// ============================================
// 构建导演提示词
// ============================================
export function buildDirectorPrompt(settings: DirectorSettings): string {
    const parts: string[] = [];

    settings.movements.forEach(key => {
        const item = CAMERA_MOVEMENTS[key];
        if (item) parts.push(item.prompt);
    });
    settings.directions.forEach(key => {
        const item = MOVEMENT_DIRECTIONS[key];
        if (item) parts.push(item.prompt);
    });
    settings.angles.forEach(key => {
        const item = CAMERA_ANGLES[key];
        if (item) parts.push(item.prompt);
    });
    settings.followModes.forEach(key => {
        const item = FOLLOW_MODES[key];
        if (item) parts.push(item.prompt);
    });
    settings.styles.forEach(key => {
        const item = SIGNATURE_STYLES[key];
        if (item) parts.push(item.prompt);
    });
    settings.devices.forEach(key => {
        const item = DEVICE_SIMULATIONS[key];
        if (item) parts.push(item.prompt);
    });
    if (settings.camera) {
        const item = CAMERA_MODELS[settings.camera];
        if (item) parts.push(item.prompt);
    }
    if (settings.lens) {
        const item = LENS_TYPES[settings.lens];
        if (item) parts.push(item.prompt);
    }
    if (settings.focalLength) {
        const item = FOCAL_LENGTHS[settings.focalLength];
        if (item) parts.push(item.prompt);
    }

    return parts.join(', ');
}

// ============================================
// 构建简短显示标签
// ============================================
export function buildDirectorLabel(settings: DirectorSettings): string {
    const parts: string[] = [];

    settings.movements.forEach(key => {
        const item = CAMERA_MOVEMENTS[key];
        if (item) parts.push(`[${item.label}]`);
    });
    settings.directions.forEach(key => {
        const item = MOVEMENT_DIRECTIONS[key];
        if (item) parts.push(`[${item.label}]`);
    });
    settings.angles.forEach(key => {
        const item = CAMERA_ANGLES[key];
        if (item) parts.push(`[${item.label}]`);
    });
    settings.followModes.forEach(key => {
        const item = FOLLOW_MODES[key];
        if (item) parts.push(`[${item.label}]`);
    });
    settings.styles.forEach(key => {
        const item = SIGNATURE_STYLES[key];
        if (item) parts.push(`[${item.label}]`);
    });
    settings.devices.forEach(key => {
        const item = DEVICE_SIMULATIONS[key];
        if (item) parts.push(`[${item.label}]`);
    });
    if (settings.camera) {
        const item = CAMERA_MODELS[settings.camera];
        if (item) parts.push(`[${item.label}]`);
    }
    if (settings.lens) {
        const item = LENS_TYPES[settings.lens];
        if (item) parts.push(`[${item.label}]`);
    }
    if (settings.focalLength) {
        const item = FOCAL_LENGTHS[settings.focalLength];
        if (item) parts.push(`[${item.label}]`);
    }

    return parts.join(' ');
}

// ============================================
// 判断设置是否为空
// ============================================
export function isDirectorSettingsEmpty(settings: DirectorSettings): boolean {
    return (
        settings.movements.length === 0 &&
        settings.directions.length === 0 &&
        settings.angles.length === 0 &&
        settings.followModes.length === 0 &&
        settings.styles.length === 0 &&
        settings.devices.length === 0 &&
        !settings.camera &&
        !settings.lens &&
        !settings.focalLength
    );
}
