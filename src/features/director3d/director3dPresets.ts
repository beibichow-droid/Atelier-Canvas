import type { CameraObject, CharacterObject, PropKind } from './types';

export interface CharacterPreset {
    id: string;
    label: string;
    tone: string;
    patch?: Partial<CharacterObject>;
    kind?: 'character' | 'crowd' | 'geometry' | 'upload';
}

export const CHARACTER_PRESETS: CharacterPreset[] = [
    { id: 'upload', label: '本地上传', tone: '#202226', kind: 'upload' },
    { id: 'male', label: '标准男性', tone: '#3f82db', patch: { color: '#4d91ed' } },
    { id: 'female', label: '标准女性', tone: '#b15ec9', patch: { color: '#b76fd3', scale: [0.94, 0.96, 0.94] } },
    { id: 'strong', label: '健硕', tone: '#c57945', patch: { color: '#d18b58', scale: [1.16, 1.05, 1.08] } },
    { id: 'slim', label: '纤细', tone: '#4da29a', patch: { color: '#64b9af', scale: [0.84, 1.05, 0.84] } },
    { id: 'teen', label: '少年', tone: '#6484d4', patch: { color: '#7899e8', scale: [0.82, 0.86, 0.82] } },
    { id: 'child', label: '儿童', tone: '#d29d45', patch: { color: '#e3ad55', scale: [0.7, 0.68, 0.7] } },
    { id: 'broad', label: '宽厚', tone: '#8c7163', patch: { color: '#9f8070', scale: [1.28, 1, 1.15] } },
    { id: 'chibi', label: '二头身', tone: '#d85c73', patch: { color: '#e76d84', scale: [0.82, 0.52, 0.82] } },
    { id: 'crowd', label: '群众 (3x3)', tone: '#4f7762', kind: 'crowd' },
    { id: 'geometry', label: '几何模型', tone: '#595d66', kind: 'geometry' },
];

export interface CameraPreset {
    id: string;
    label: string;
    patch: Partial<CameraObject>;
}

export const CAMERA_PRESETS: CameraPreset[] = [
    { id: 'current', label: '当前视角', patch: {} },
    { id: 'front-medium', label: '正面中景', patch: { position: [0, 1.8, 4.8], lookAt: [0, 1.15, 0], fov: 44 } },
    { id: 'front-close', label: '正面特写', patch: { position: [0, 1.75, 2.4], lookAt: [0, 1.45, 0], fov: 38 } },
    { id: 'front-wide', label: '正面全景', patch: { position: [0, 2.2, 7.8], lookAt: [0, 1, 0], fov: 52 } },
    { id: 'side-track', label: '侧面跟拍', patch: { position: [5.4, 1.6, 0.4], lookAt: [0, 1.15, 0], fov: 46 } },
    { id: 'side-close', label: '侧面近景', patch: { position: [2.7, 1.7, 0.2], lookAt: [0, 1.4, 0], fov: 40 } },
    { id: 'back-medium', label: '背面中景', patch: { position: [0, 1.8, -4.8], lookAt: [0, 1.15, 0], fov: 44 } },
    { id: 'top-wide', label: '俯拍全景', patch: { position: [0, 8.5, 4.2], lookAt: [0, 0.4, 0], fov: 55 } },
    { id: 'top-45', label: '45° 俯拍', patch: { position: [4.8, 5.4, 5.2], lookAt: [0, 0.8, 0], fov: 48 } },
    { id: 'low', label: '低角度仰拍', patch: { position: [0, 0.35, 3.5], lookAt: [0, 1.55, 0], fov: 44 } },
    { id: 'low-wide', label: '低角度广角', patch: { position: [0, 0.28, 3.1], lookAt: [0, 1.35, 0], fov: 68 } },
    { id: 'ots-left', label: '过肩镜头', patch: { position: [-1.25, 1.65, 2.4], lookAt: [0.4, 1.35, 0], fov: 42 } },
    { id: 'ots-right', label: '过肩镜头（右）', patch: { position: [1.25, 1.65, 2.4], lookAt: [-0.4, 1.35, 0], fov: 42 } },
    { id: 'bird', label: '鸟瞰', patch: { position: [0, 10, 0.01], lookAt: [0, 0, 0], fov: 58 } },
    { id: 'dutch', label: '荷兰角', patch: { position: [3.6, 2.2, 4.8], lookAt: [0, 1.1, 0], rotation: [0, 0, -18], fov: 48 } },
];

export interface PropPreset { kind: PropKind; label: string; color: string; }
export const PROP_PRESETS: PropPreset[] = [
    { kind: 'chair', label: '椅子', color: '#8b7b68' },
    { kind: 'table', label: '桌子', color: '#7c6a58' },
    { kind: 'sofa', label: '沙发', color: '#5f6c7b' },
    { kind: 'arch', label: '拱门', color: '#cbb08a' },
    { kind: 'stairs', label: '楼梯', color: '#a8987e' },
    { kind: 'door', label: '门', color: '#8a7358' },
    { kind: 'window', label: '窗', color: '#b7ccd8' },
    { kind: 'tree', label: '树', color: '#4f7d46' },
    { kind: 'car', label: '车辆', color: '#7a8a9a' },
    { kind: 'plant', label: '植物', color: '#6f9d5a' },
    { kind: 'building', label: '建筑', color: '#9a8f7e' },
    { kind: 'road', label: '道路', color: '#6b7280' },
];

export const ASPECT_PRESETS = [
    { value: 'auto', label: '自适应' },
    { value: '2.39:1', label: '21:9' },
    { value: '16:9', label: '16:9' },
    { value: '4:3', label: '4:3' },
    { value: '1:1', label: '1:1' },
    { value: '3:4', label: '3:4' },
    { value: '9:16', label: '9:16' },
] as const;
