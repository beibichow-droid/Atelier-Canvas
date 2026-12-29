import * as THREE from 'three';

/**
 * 分档白模（对齐 MiniMax 预演片场）：颜色、贴图、顶点色、透明度、金属度都不保留，
 * 统一换成白色哑光材质，只按“材质角色”显示 4 档低饱和灰。
 */
export const CLAY_TONES = ['light', 'body', 'secondary', 'detail'] as const;
export type ClayTone = typeof CLAY_TONES[number];

export const CLAY_TONE_LABELS: Record<ClayTone, string> = {
    light: '浅色',
    body: '主体',
    secondary: '次要',
    detail: '深色细节',
};

export const CLAY_BASE_COLOR = '#d4d5d3';
export const CLAY_ROUGHNESS = 0.85;
/** 各档相对白模底色的明度倍率 */
const CLAY_LIGHTNESS: Record<ClayTone, number> = { light: 1.05, body: 1, secondary: 0.91, detail: 0.76 };
/** 未声明角色但带颜色时，按亮度自动归档（越暗档位越深） */
const CLAY_LUMINANCE: Array<[number, ClayTone]> = [[0.75, 'light'], [0.45, 'body'], [0.22, 'secondary']];

export const isClayTone = (value: unknown): value is ClayTone =>
    typeof value === 'string' && (CLAY_TONES as readonly string[]).includes(value);

/** 颜色按相对亮度归到白模档位，色相一律不保留。 */
export const clayToneFromColor = (color: THREE.ColorRepresentation): ClayTone => {
    const c = new THREE.Color(color).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    const luminance = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    return CLAY_LUMINANCE.find(([min]) => luminance > min)?.[1] ?? 'detail';
};

const hsl = { h: 0, s: 0, l: 0 };
/** 档位颜色：按倍率调整明度，并保持底色的视觉饱和度。 */
export const clayToneColor = (tone: ClayTone, base: THREE.ColorRepresentation = CLAY_BASE_COLOR, target = new THREE.Color()) => {
    target.set(base);
    const factor = CLAY_LIGHTNESS[tone];
    if (factor === 1) return target;
    target.getHSL(hsl, THREE.SRGBColorSpace);
    const l = THREE.MathUtils.clamp(hsl.l * factor, 0, 1);
    const chroma = hsl.s * (1 - Math.abs(2 * hsl.l - 1));
    const room = 1 - Math.abs(2 * l - 1);
    return target.setHSL(hsl.h, room > 0 ? Math.min(1, chroma / room) : 0, l, THREE.SRGBColorSpace);
};

const clayMaterials = new Map<ClayTone, THREE.MeshStandardMaterial>();
/** 每档共用一份材质；标记 shared，移除物体时不 dispose。 */
export const clayToneMaterial = (tone: ClayTone) => {
    let material = clayMaterials.get(tone);
    if (!material) {
        material = new THREE.MeshStandardMaterial({ name: 'MAT_white_clay', color: clayToneColor(tone), roughness: CLAY_ROUGHNESS, metalness: 0 });
        material.userData.clayTone = tone;
        material.userData.sharedClay = true;
        clayMaterials.set(tone, material);
    }
    return material;
};

const toneOfMaterial = (material: THREE.Material | undefined, owner: THREE.Object3D): ClayTone => {
    const declared = owner.userData.clayTone ?? material?.userData.clayTone;
    if (isClayTone(declared)) return declared;
    // 已按物体颜色整体上色的模板部件看不出层次，归主体。
    if (material?.userData.tinted) return 'body';
    const color = (material as THREE.MeshStandardMaterial | undefined)?.color;
    return color ? clayToneFromColor(color) : 'body';
};

/**
 * 整棵物体换成分档白模。主体档（body）的部件改用 bodyTone，
 * 其余档位保持相对层次，让整体提亮/压暗时细节仍比主体深。
 */
export const applyClayTones = (root: THREE.Object3D, bodyTone: ClayTone = 'body') => {
    root.traverse((child) => {
        if (child.userData.isOutline || child.userData.isDirectorGizmo) return;
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        const swap = (material: THREE.Material | undefined) => {
            const tone = toneOfMaterial(material, mesh);
            return clayToneMaterial(tone === 'body' ? bodyTone : tone);
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
        const geometry = mesh.geometry as THREE.BufferGeometry | undefined;
        if (geometry?.getAttribute?.('color')) geometry.deleteAttribute('color');
        mesh.castShadow = true;
        mesh.receiveShadow = true;
    });
    root.userData.clayTone = bodyTone;
};
