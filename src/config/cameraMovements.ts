/**
 * 镜头运镜配置数据
 * 参考专业电影摄影术语
 */

// ============================================
// 第一排：机位运动 (Camera Movement) - 核心动作
// ============================================
export const CAMERA_MOVEMENTS = [
    { id: 'static', name: '定', nameEn: 'Static', icon: 'pause', prompt: 'stable static shot, no camera movement, fixed frame' },
    { id: 'dolly-in', name: '推', nameEn: 'Dolly In', icon: 'move-right', prompt: 'dolly in, camera moving closer to subject, dynamic push-in' },
    { id: 'dolly-out', name: '拉', nameEn: 'Dolly Out', icon: 'move-left', prompt: 'dolly out, camera pulling back, expanding perspective' },
    { id: 'pan', name: '摇', nameEn: 'Pan', icon: 'rotate-cw', prompt: 'smooth horizontal panning shot, rotating on X-axis' },
    { id: 'truck', name: '移', nameEn: 'Truck', icon: 'move-horizontal', prompt: 'lateral trucking shot, side-to-side tracking movement' },
    { id: 'follow', name: '跟', nameEn: 'Follow', icon: 'user', prompt: 'tracking shot, following the subject from behind or side' },
    { id: 'orbit', name: '绕', nameEn: 'Orbit', icon: 'circle', prompt: '360-degree orbital shot, camera circling the subject' },
    { id: 'whip-pan', name: '甩', nameEn: 'Whip Pan', icon: 'zap', prompt: 'rapid whip pan, motion blur during transition' },
    { id: 'crash', name: '冲', nameEn: 'Crash Zoom', icon: 'target', prompt: 'fast crash zoom, sudden dramatic focal length change' },
];

// ============================================
// 第二排：运动方向 (Movement Direction)
// ============================================
export const MOVEMENT_DIRECTIONS = [
    { id: 'forward', name: '向前', nameEn: 'Forward', icon: 'arrow-right', prompt: 'moving forward, retreating backward' },
    { id: 'backward', name: '向后', nameEn: 'Backward', icon: 'arrow-left', prompt: 'retreating backward' },
    { id: 'left', name: '向左', nameEn: 'Left', icon: 'arrow-left', prompt: 'sliding left' },
    { id: 'right', name: '向右', nameEn: 'Right', icon: 'arrow-right', prompt: 'sliding right' },
    { id: 'up', name: '向上', nameEn: 'Up', icon: 'arrow-up', prompt: 'boom up, ascending' },
    { id: 'down', name: '向下', nameEn: 'Down', icon: 'arrow-down', prompt: 'boom down, descending' },
];

// ============================================
// 第三排：机位角度 (Camera Angle)
// ============================================
export const CAMERA_ANGLES = [
    { id: 'eye-level', name: '平视', nameEn: 'Eye Level', icon: 'eye', prompt: 'eye-level shot, neutral perspective' },
    { id: 'low-angle', name: '低昂', nameEn: 'Low Angle', icon: 'trending-up', prompt: 'low angle shot, heroic perspective, looking up' },
    { id: 'high-angle', name: '高俯', nameEn: 'High Angle', icon: 'trending-down', prompt: 'high angle shot, looking down at the subject' },
    { id: 'overhead', name: '上帝视角', nameEn: 'Overhead', icon: 'maximize', prompt: 'top-down shot, overhead view, vertical down angle' },
    { id: 'birds-eye', name: '鸟瞰', nameEn: 'Bird\'s Eye', icon: 'navigation', prompt: 'bird\'s eye view, high altitude aerial perspective' },
    { id: 'pov', name: 'POV', nameEn: 'POV', icon: 'user', prompt: 'first-person perspective, subjective camera, POV' },
    { id: 'dutch', name: '荷兰角', nameEn: 'Dutch Angle', icon: 'rotate-ccw', prompt: 'dutch angle, canted frame, tilted horizon line' },
];

// ============================================
// 第四排：运动速度/幅度 (Speed & Range)
// ============================================
export const MOVEMENT_SPEEDS = [
    { id: 'fast', name: '快速', nameEn: 'Fast', icon: 'fast-forward', prompt: 'cinematic fast motion' },
    { id: 'slow', name: '慢速', nameEn: 'Slow', icon: 'rewind', prompt: 'slow gentle camera drift' },
    { id: 'turn-30', name: '30°', nameEn: 'Subtle', icon: 'corner-up-right', prompt: 'subtle 30-degree turn' },
    { id: 'turn-90', name: '90°', nameEn: 'Quarter', icon: 'corner-right-down', prompt: '90-degree quarter turn' },
    { id: 'turn-180', name: '180°', nameEn: 'Half', icon: 'refresh-cw', prompt: '180-degree half rotation' },
    { id: 'turn-360', name: '360°', nameEn: 'Full', icon: 'rotate-cw', prompt: 'full 360-degree circular rotation' },
];

// ============================================
// 第五排：经典视觉风格 (Signature Style)
// ============================================
export const SIGNATURE_STYLES = [
    { id: 'one-point', name: '单点透视', nameEn: 'One-point', icon: 'box', prompt: 'one-point perspective, symmetrical composition, Kubrick style' },
    { id: 'dolly-zoom', name: '希区柯克变焦', nameEn: 'Dolly Zoom', icon: 'maximize-2', prompt: 'Hitchcock zoom, vertigo effect, simultaneous track and zoom' },
    { id: 'snap-zoom', name: '昆汀快速变焦', nameEn: 'Snap Zoom', icon: 'zoom-in', prompt: 'snap zoom, sudden rapid zoom-in on subject' },
    { id: 'inception', name: '盗梦空间旋转', nameEn: 'Inception', icon: 'refresh-ccw', prompt: 'inception style roll, 360-degree barrel roll, rotating frame' },
    { id: 'bullet-time', name: '子弹时间', nameEn: 'Bullet Time', icon: 'clock', prompt: 'bullet time, frozen time, rotating around still subject' },
    { id: 'slow-motion', name: '升格慢动作', nameEn: 'Slow Motion', icon: 'clock', prompt: 'cinematic slow motion, high frame rate, overcranked' },
];

// ============================================
// 第六排：模拟设备 (Device Simulation)
// ============================================
export const DEVICE_SIMULATIONS = [
    { id: 'fpv-drone', name: 'FPV穿越机', nameEn: 'FPV Drone', icon: 'navigation-2', prompt: 'FPV drone shot, fast low-altitude agile flight' },
    { id: 'aerial', name: '航拍', nameEn: 'Aerial', icon: 'plane', prompt: 'wide aerial drone shot, high altitude sweeping view' },
    { id: 'handheld', name: '手持运镜', nameEn: 'Handheld', icon: 'smartphone', prompt: 'handheld movement, organic camera shake, raw texture' },
    { id: 'crane', name: '摇臂', nameEn: 'Crane', icon: 'git-branch', prompt: 'jib/crane shot, smooth vertical and sweeping movement' },
    { id: 'robot-arm', name: '机械臂', nameEn: 'Robot Arm', icon: 'cpu', prompt: 'robot arm shot, precise mechanical movement' },
    { id: 'action-cam', name: '运动相机', nameEn: 'Action Cam', icon: 'video', prompt: 'GoPro style, wide-angle distortion, action-cam aesthetic' },
];

// ============================================
// 类型定义
// ============================================
/** 运镜节点支持单选或多选（string[]） */
export type MovementIdValue = string | string[] | null;

export interface CameraMovementConfig {
    movementId: MovementIdValue;
    directionId: MovementIdValue;
    angleId: MovementIdValue;
    speedId: MovementIdValue;
    styleId: MovementIdValue;
    deviceId: MovementIdValue;
}

const collectMovementIds = (v: MovementIdValue): string[] => {
    if (v == null) return [];
    return Array.isArray(v) ? v : [v];
};

// ============================================
// 构建运镜提示词
// ============================================
export const buildMovementPrompt = (config: CameraMovementConfig): string => {
    const parts: string[] = [];

    collectMovementIds(config.movementId).forEach((id) => {
        const movement = CAMERA_MOVEMENTS.find((m) => m.id === id);
        if (movement) parts.push(movement.prompt);
    });
    collectMovementIds(config.directionId).forEach((id) => {
        const direction = MOVEMENT_DIRECTIONS.find((d) => d.id === id);
        if (direction) parts.push(direction.prompt);
    });
    collectMovementIds(config.angleId).forEach((id) => {
        const angle = CAMERA_ANGLES.find((a) => a.id === id);
        if (angle) parts.push(angle.prompt);
    });
    collectMovementIds(config.speedId).forEach((id) => {
        const speed = MOVEMENT_SPEEDS.find((s) => s.id === id);
        if (speed) parts.push(speed.prompt);
    });
    collectMovementIds(config.styleId).forEach((id) => {
        const style = SIGNATURE_STYLES.find((s) => s.id === id);
        if (style) parts.push(style.prompt);
    });
    collectMovementIds(config.deviceId).forEach((id) => {
        const device = DEVICE_SIMULATIONS.find((d) => d.id === id);
        if (device) parts.push(device.prompt);
    });

    return parts.join(', ');
};

// ============================================
// 根据中文名称查找对应的英文提示词（支持带分类前缀的格式）
// ============================================
export const getMovementPromptByName = (tagContent: string): string | null => {
    // 合并所有运镜选项
    const allMovements = [
        ...CAMERA_MOVEMENTS,
        ...MOVEMENT_DIRECTIONS,
        ...CAMERA_ANGLES,
        ...MOVEMENT_SPEEDS,
        ...SIGNATURE_STYLES,
        ...DEVICE_SIMULATIONS
    ];
    
    // 处理带分类前缀的格式，如 "机位运动：定"
    let name = tagContent;
    if (tagContent.includes('：')) {
        name = tagContent.split('：')[1];
    }
    
    const found = allMovements.find(m => m.name === name);
    return found ? found.prompt : null;
};

// ============================================
// 替换提示词中的【xxx】标签为实际英文运镜描述
// ============================================
export const replaceMovementTags = (prompt: string): string => {
    // 匹配所有【xxx】标签
    const tagRegex = /【([^】]+)】/g;
    
    return prompt.replace(tagRegex, (match, tagContent) => {
        const movementPrompt = getMovementPromptByName(tagContent);
        if (movementPrompt) {
            return movementPrompt;
        }
        // 如果找不到对应的运镜，保留原标签
        return match;
    });
};

// ============================================
// 构建简短显示文本 - 格式: [定] + [向后] + [顶视] + [FPV穿越机]
// ============================================
export const buildMovementDisplayText = (config: CameraMovementConfig): string => {
    const parts: string[] = [];

    collectMovementIds(config.movementId).forEach((id) => {
        const movement = CAMERA_MOVEMENTS.find((m) => m.id === id);
        if (movement) parts.push(`[${movement.name}]`);
    });
    collectMovementIds(config.directionId).forEach((id) => {
        const direction = MOVEMENT_DIRECTIONS.find((d) => d.id === id);
        if (direction) parts.push(`[${direction.name}]`);
    });
    collectMovementIds(config.angleId).forEach((id) => {
        const angle = CAMERA_ANGLES.find((a) => a.id === id);
        if (angle) parts.push(`[${angle.name}]`);
    });
    collectMovementIds(config.speedId).forEach((id) => {
        const speed = MOVEMENT_SPEEDS.find((s) => s.id === id);
        if (speed) parts.push(`[${speed.name}]`);
    });
    collectMovementIds(config.styleId).forEach((id) => {
        const style = SIGNATURE_STYLES.find((s) => s.id === id);
        if (style) parts.push(`[${style.name}]`);
    });
    collectMovementIds(config.deviceId).forEach((id) => {
        const device = DEVICE_SIMULATIONS.find((d) => d.id === id);
        if (device) parts.push(`[${device.name}]`);
    });

    return parts.join(' + ');
};

/** 统计运镜配置中选中的项数（支持多选数组） */
export const countMovementSelections = (config: CameraMovementConfig | null | undefined): number => {
    if (!config) return 0;
    let n = 0;
    (['movementId', 'directionId', 'angleId', 'speedId', 'styleId', 'deviceId'] as const).forEach((k) => {
        const v = config[k];
        if (v == null) return;
        n += Array.isArray(v) ? v.length : 1;
    });
    return n;
};
