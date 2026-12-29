export type BlueprintCategory =
    | 'sofa'
    | 'armchair'
    | 'chair'
    | 'desk'
    | 'dining-table'
    | 'coffee-table'
    | 'bed'
    | 'cabinet'
    | 'rug'
    | 'plant'
    | 'lamp'
    | 'tv-stand'
    | 'art'
    | 'custom';

export type BlueprintCameraPreset = 'photo' | 'opposite' | 'left-corner' | 'right-corner' | 'overview';
export type BlueprintThemeId = 'dark-cad' | 'blueprint' | 'ivory' | 'bw';

export interface BlueprintOpening {
    id: string;
    kind: 'door' | 'window';
    wall: 'north' | 'south' | 'east' | 'west';
    /** 沿墙面中心归一化位置（0 ~ 1） */
    offset: number;
    /** 宽度（米） */
    width: number;
}

export interface BlueprintRoom {
    width: number;  // 米 (X 轴)
    depth: number;  // 米 (Z 轴)
    height: number; // 米 (Y 轴)
    openings: BlueprintOpening[];
}

export interface BlueprintItem {
    id: string;
    name: string;
    category: BlueprintCategory;
    /** 房间内中心坐标（米，0..room.width / 0..room.depth） */
    x: number;
    z: number;
    width: number;     // 米
    depth: number;     // 米
    height: number;    // 米
    elevation: number; // 离地高度（米）
    rotation: number;  // 角度（deg）
    visible: boolean;
    locked: boolean;
    /** 对应原实景照片上的归一化边界框 [x1, y1, x2, y2] (0~1000) */
    photoBbox?: [number, number, number, number];
}

export interface BlueprintCameraPose {
    x: number;
    z: number;
    /** 0° 朝向北墙(-Z)，90° 朝向东墙(+X)，180° 朝向南墙(+Z) */
    yawDeg: number;
    fovDeg: number;
    eyeHeight: number;
    preset: BlueprintCameraPreset;
}

export interface BlueprintScene {
    room: BlueprintRoom;
    camera: BlueprintCameraPose;
    items: BlueprintItem[];
}

export interface BlueprintRenderVersion {
    id: string;
    label: string;
    url: string;
    kind: 'render' | 'refine';
    cameraPreset: BlueprintCameraPreset;
    diffSummary: string;
    instruction: string;
    createdAt: number;
}

export interface BlueprintPalette {
    id: BlueprintThemeId;
    label: string;
    bg: string;
    gridMinor: string;
    gridMajor: string;
    line: string;
    fill: string;
    accent: string;
    muted: string;
}

export const BLUEPRINT_PALETTES: Record<BlueprintThemeId, BlueprintPalette> = {
    'dark-cad': {
        id: 'dark-cad',
        label: '暗黑 CAD',
        bg: '#0c0d11',
        gridMinor: 'rgba(255,255,255,0.045)',
        gridMajor: 'rgba(255,255,255,0.1)',
        line: '#e8eaef',
        fill: '#15171e',
        accent: '#60a5fa',
        muted: 'rgba(255,255,255,0.45)',
    },
    blueprint: {
        id: 'blueprint',
        label: '经典蓝图',
        bg: '#0d2240',
        gridMinor: 'rgba(147,197,253,0.08)',
        gridMajor: 'rgba(147,197,253,0.18)',
        line: '#e0f2fe',
        fill: '#13315c',
        accent: '#38bdf8',
        muted: 'rgba(186,230,253,0.6)',
    },
    ivory: {
        id: 'ivory',
        label: '象牙手绘纸',
        bg: '#f5f2e9',
        gridMinor: 'rgba(30,27,24,0.06)',
        gridMajor: 'rgba(30,27,24,0.14)',
        line: '#1f1d1a',
        fill: '#fbf9f3',
        accent: '#2563eb',
        muted: 'rgba(31,29,26,0.52)',
    },
    bw: {
        id: 'bw',
        label: '白底黑线',
        bg: '#ffffff',
        gridMinor: 'rgba(0,0,0,0.05)',
        gridMajor: 'rgba(0,0,0,0.12)',
        line: '#111111',
        fill: '#ffffff',
        accent: '#2563eb',
        muted: 'rgba(0,0,0,0.5)',
    },
};

export const BLUEPRINT_CAMERA_PRESETS: Array<{ value: BlueprintCameraPreset; label: string }> = [
    { value: 'photo', label: '原图机位（Photo）' },
    { value: 'opposite', label: '相反视角（Opposite）' },
    { value: 'left-corner', label: '左侧墙角（Left Corner）' },
    { value: 'right-corner', label: '右侧墙角（Right Corner）' },
    { value: 'overview', label: '3D 鸟瞰俯视（Overview）' },
];

export const BLUEPRINT_FURNITURE_CATALOG: Array<{
    category: BlueprintCategory;
    name: string;
    width: number;
    depth: number;
    height: number;
    elevation?: number;
}> = [
    { category: 'sofa', name: '三人沙发', width: 2.2, depth: 0.95, height: 0.85 },
    { category: 'armchair', name: '单人扶手椅', width: 0.88, depth: 0.85, height: 0.82 },
    { category: 'coffee-table', name: '茶几', width: 1.2, depth: 0.7, height: 0.42 },
    { category: 'desk', name: '书桌', width: 1.6, depth: 0.75, height: 0.75 },
    { category: 'chair', name: '办公椅', width: 0.6, depth: 0.6, height: 0.9 },
    { category: 'dining-table', name: '餐桌', width: 1.8, depth: 0.9, height: 0.75 },
    { category: 'bed', name: '双人床', width: 1.8, depth: 2.1, height: 0.95 },
    { category: 'cabinet', name: '边柜 / 书柜', width: 1.4, depth: 0.45, height: 1.0 },
    { category: 'tv-stand', name: '电视柜', width: 1.8, depth: 0.45, height: 0.52 },
    { category: 'rug', name: '地毯', width: 2.6, depth: 1.8, height: 0.02 },
    { category: 'plant', name: '大型绿植', width: 0.55, depth: 0.55, height: 1.35 },
    { category: 'lamp', name: '落地灯 / 台灯', width: 0.42, depth: 0.42, height: 1.5 },
];

export const BLUEPRINT_CHAT_MODEL_KEY = 'qiaodoumayi_blueprint_chat_model';
export const BLUEPRINT_CHAT_GROUP_KEY = 'qiaodoumayi_blueprint_chat_group';
export const BLUEPRINT_IMAGE_MODEL_KEY = 'qiaodoumayi_blueprint_image_model';
export const BLUEPRINT_IMAGE_GROUP_KEY = 'qiaodoumayi_blueprint_image_group';

/** 内置离线示例蓝图（方便零消耗快速体验蓝图拖拽与 3D 线框视角联动） */
export const STARTER_BLUEPRINT_SCENES: Array<{ id: string; label: string; scene: BlueprintScene }> = [
    {
        id: 'study',
        label: '极简书房示例',
        scene: {
            room: {
                width: 4.4,
                depth: 4.4,
                height: 2.9,
                openings: [
                    { id: 'win-n', kind: 'window', wall: 'north', offset: 0.5, width: 1.3 },
                    { id: 'door-s', kind: 'door', wall: 'south', offset: 0.25, width: 0.9 },
                ],
            },
            camera: { x: 1.1, z: 3.9, yawDeg: 28, fovDeg: 54, eyeHeight: 1.35, preset: 'photo' },
            items: [
                { id: 'rug-1', name: '蓝色地毯', category: 'rug', x: 2.2, z: 2.3, width: 2.8, depth: 2.2, height: 0.02, elevation: 0, rotation: 0, visible: true, locked: false },
                { id: 'desk-1', name: '胡桃木书桌', category: 'desk', x: 1.85, z: 2.05, width: 1.55, depth: 0.72, height: 0.75, elevation: 0, rotation: 0, visible: true, locked: false },
                { id: 'chair-1', name: '白色扶手椅', category: 'armchair', x: 2.65, z: 2.75, width: 0.86, depth: 0.84, height: 0.82, elevation: 0, rotation: -38, visible: true, locked: false },
                { id: 'cab-1', name: '红木边柜', category: 'cabinet', x: 3.95, z: 2.1, width: 0.48, depth: 1.2, height: 0.85, elevation: 0, rotation: 0, visible: true, locked: false },
                { id: 'lamp-1', name: '蘑菇台灯', category: 'lamp', x: 3.95, z: 2.1, width: 0.36, depth: 0.36, height: 0.48, elevation: 0.85, rotation: 0, visible: true, locked: false },
            ],
        },
    },
    {
        id: 'living',
        label: '现代客厅示例',
        scene: {
            room: {
                width: 5.4,
                depth: 4.8,
                height: 3.0,
                openings: [
                    { id: 'win-e', kind: 'window', wall: 'east', offset: 0.5, width: 2.2 },
                    { id: 'door-w', kind: 'door', wall: 'west', offset: 0.8, width: 0.95 },
                ],
            },
            camera: { x: 2.7, z: 4.3, yawDeg: 0, fovDeg: 56, eyeHeight: 1.4, preset: 'photo' },
            items: [
                { id: 'rug-l', name: '编织地毯', category: 'rug', x: 2.7, z: 2.4, width: 3.0, depth: 2.2, height: 0.02, elevation: 0, rotation: 0, visible: true, locked: false },
                { id: 'sofa-l', name: '布艺三人沙发', category: 'sofa', x: 2.7, z: 1.55, width: 2.3, depth: 0.95, height: 0.85, elevation: 0, rotation: 0, visible: true, locked: false },
                { id: 'ct-l', name: '岩板茶几', category: 'coffee-table', x: 2.7, z: 2.55, width: 1.25, depth: 0.72, height: 0.42, elevation: 0, rotation: 0, visible: true, locked: false },
                { id: 'arm-l', name: '休闲单椅', category: 'armchair', x: 1.2, z: 2.6, width: 0.85, depth: 0.82, height: 0.82, elevation: 0, rotation: 55, visible: true, locked: false },
                { id: 'plant-l', name: '琴叶榕绿植', category: 'plant', x: 4.6, z: 1.0, width: 0.6, depth: 0.6, height: 1.55, elevation: 0, rotation: 0, visible: true, locked: false },
                { id: 'tv-l', name: '落地电视柜', category: 'tv-stand', x: 2.7, z: 4.25, width: 2.0, depth: 0.46, height: 0.5, elevation: 0, rotation: 0, visible: true, locked: false },
            ],
        },
    },
];
