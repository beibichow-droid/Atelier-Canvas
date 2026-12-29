import {
    PARALLAX_LENS_OPTIONS,
    type ParallaxCameraConfig,
    type ParallaxInOutPreset,
    type ParallaxLayer,
} from './parallaxTypes';

export interface EvaluatedCameraPose {
    posX: number;
    posY: number;
    posZ: number;
    lookX: number;
    lookY: number;
    lookZ: number;
    fov: number;
    baseDist: number;
}

export interface EvaluatedLayerTransform {
    dx: number;
    dy: number;
    dz: number;
    scaleMul: number;
    rotZ: number; // radians
    rotX: number; // radians (Pop-up 立体书翻折)
    opacityMul: number;
}

function easeOutCubic(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return 1 - Math.pow(1 - c, 3);
}

function easeInOutSine(t: number): number {
    const c = Math.max(0, Math.min(1, t));
    return -(Math.cos(Math.PI * c) - 1) / 2;
}

/** 计算镜头基础 FOV 与基准距离（使 height = 1 的海报在 Z=0 处正好填满视口） */
export function baseCameraDistanceForFov(fovDeg: number): number {
    const rad = (fovDeg * Math.PI) / 180;
    return 0.5 / Math.tan(rad / 2);
}

/** 根据时间戳 t 和运镜配置计算 Three.js 相机位置、目标点与实时 FOV */
export function evaluateCameraPose(
    camera: ParallaxCameraConfig,
    t: number,
    duration: number,
    viewMode: 'card' | 'framed' | 'exploded',
    pointer: { x: number; y: number },
    orbitOffset: { yaw: number; pitch: number; zoom: number } = { yaw: 0, pitch: 0, zoom: 1 },
): EvaluatedCameraPose {
    const lensMeta = PARALLAX_LENS_OPTIONS.find((l) => l.value === camera.lens) || PARALLAX_LENS_OPTIONS[1];
    let fov = lensMeta.fov;
    const baseDist = baseCameraDistanceForFov(fov);
    const dur = Math.max(0.5, duration);
    let u = ((t % dur) + dur) % dur / dur;
    if (camera.reverse) u = 1 - u;
    const wave = camera.pingPong ? easeInOutSine(u < 0.5 ? u * 2 : (1 - u) * 2) : easeInOutSine(u);
    const tau = u * Math.PI * 2;
    const s = camera.strength;

    if (viewMode === 'exploded') {
        const yaw = (38 * Math.PI) / 180 + orbitOffset.yaw;
        const pitch = (12 * Math.PI) / 180 + orbitOffset.pitch;
        const r = (baseDist * 1.45) / Math.max(0.4, Math.min(2.5, orbitOffset.zoom));
        const targetZ = -0.5 * camera.spacing * 0.6 * 2.4;
        return {
            posX: Math.sin(yaw) * Math.cos(pitch) * r,
            posY: Math.sin(pitch) * r,
            posZ: targetZ + Math.cos(yaw) * Math.cos(pitch) * r,
            lookX: 0,
            lookY: 0,
            lookZ: targetZ,
            fov,
            baseDist,
        };
    }

    let posX = 0;
    let posY = 0;
    let posZ = (baseDist * (viewMode === 'card' ? 1.2 : 1.0)) / Math.max(0.4, Math.min(2.5, orbitOffset.zoom));
    const focusZ = -camera.focusDepth * camera.spacing * 0.6;

    switch (camera.preset) {
        case 'orbit': {
            const angle = Math.sin(tau) * 0.24 * s;
            const pitch = Math.cos(tau) * 0.08 * s;
            posX = Math.sin(angle) * posZ;
            posY = Math.sin(pitch) * posZ * 0.5;
            posZ = Math.cos(angle) * posZ;
            break;
        }
        case 'push-in': {
            posZ = posZ * (1 - 0.22 * s * wave);
            break;
        }
        case 'pull-out': {
            posZ = posZ * (0.82 + 0.24 * s * wave);
            break;
        }
        case 'pan': {
            posX = Math.sin(tau) * 0.28 * s;
            posY = Math.sin(tau * 2) * 0.04 * s;
            break;
        }
        case 'spiral': {
            const rad = 0.2 * s * (0.4 + 0.6 * wave);
            posX = Math.cos(tau) * rad;
            posY = Math.sin(tau) * rad * 0.6;
            posZ = posZ * (1 - 0.14 * s * wave);
            break;
        }
        case 'vertigo': {
            const zoomFactor = 1 + 0.35 * s * (wave - 0.5) * 2;
            const dFocus = Math.max(0.4, (posZ - focusZ) / zoomFactor);
            const halfH = Math.tan((fov * Math.PI) / 360) * (posZ - focusZ);
            fov = Math.max(12, Math.min(72, (Math.atan(halfH / dFocus) * 360) / Math.PI));
            posZ = focusZ + dFocus;
            break;
        }
        case 'handheld': {
            posX = (Math.sin(tau * 2) * 0.05 + Math.sin(tau * 5 + 1.1) * 0.025) * s;
            posY = (Math.cos(tau * 3) * 0.04 + Math.cos(tau * 4 + 0.7) * 0.02) * s;
            break;
        }
        case 'still':
        default:
            break;
    }

    // 自由拖拽角度偏移（Front 视图也可按住自由倾斜观察 2.5D 厚度）
    if (Math.abs(orbitOffset.yaw) > 0.001 || Math.abs(orbitOffset.pitch) > 0.001) {
        const dist = Math.hypot(posX, posY, posZ);
        const curYaw = Math.atan2(posX, posZ) + orbitOffset.yaw;
        const curPitch = Math.max(-0.9, Math.min(0.9, Math.asin(Math.max(-1, Math.min(1, posY / Math.max(0.01, dist)))) + orbitOffset.pitch));
        posX = Math.sin(curYaw) * Math.cos(curPitch) * dist;
        posY = Math.sin(curPitch) * dist;
        posZ = Math.cos(curYaw) * Math.cos(curPitch) * dist;
    }

    if (camera.mouseParallax) {
        posX += pointer.x * 0.18;
        posY -= pointer.y * 0.14;
    }

    return {
        posX,
        posY,
        posZ,
        lookX: 0,
        lookY: 0,
        lookZ: focusZ * 0.25,
        fov,
        baseDist,
    };
}

function applyInOutDelta(preset: ParallaxInOutPreset, p: number): Partial<EvaluatedLayerTransform> {
    // p: 0 = 完全未入场/已出场，1 = 完全就位
    const inv = 1 - easeOutCubic(p);
    switch (preset) {
        case 'fade':
            return { opacityMul: easeOutCubic(p) };
        case 'rise':
            return { dy: -0.22 * inv, opacityMul: easeOutCubic(p) };
        case 'drop':
            return { dy: 0.22 * inv, opacityMul: easeOutCubic(p) };
        case 'grow':
            return { scaleMul: 0.55 + 0.45 * easeOutCubic(p), opacityMul: easeOutCubic(p) };
        case 'popup':
            return { rotX: (88 * Math.PI * inv) / 180, opacityMul: Math.min(1, p * 2.5) };
        case 'from-back':
            return { dz: -0.45 * inv, opacityMul: easeOutCubic(p) };
        case 'spin':
            return { rotZ: -0.6 * inv, scaleMul: 0.7 + 0.3 * easeOutCubic(p), opacityMul: easeOutCubic(p) };
        case 'none':
        default:
            return {};
    }
}

/** 计算单层在时间 t 的入场 / 循环 / 出场叠加变换 */
export function evaluateLayerMotion(layer: ParallaxLayer, t: number, duration: number): EvaluatedLayerTransform {
    const m = layer.motion;
    const dur = Math.max(0.5, duration);
    const localT = ((t % dur) + dur) % dur;

    let dx = 0;
    let dy = 0;
    let dz = 0;
    let scaleMul = 1;
    let rotZ = 0;
    let rotX = 0;
    let opacityMul = 1;

    // 1. 入场（In）
    if (m.inPreset !== 'none' && m.inDuration > 0.01) {
        const p = Math.max(0, Math.min(1, (localT - m.inDelay) / m.inDuration));
        const d = applyInOutDelta(m.inPreset, p);
        dx += d.dx ?? 0;
        dy += d.dy ?? 0;
        dz += d.dz ?? 0;
        scaleMul *= d.scaleMul ?? 1;
        rotZ += d.rotZ ?? 0;
        rotX += d.rotX ?? 0;
        opacityMul *= d.opacityMul ?? 1;
    }

    // 2. 出场（Out）
    if (m.outPreset !== 'none' && m.outDuration > 0.01) {
        const outStart = Math.max(0, dur - m.outDuration);
        if (localT > outStart) {
            const p = 1 - Math.max(0, Math.min(1, (localT - outStart) / m.outDuration));
            const d = applyInOutDelta(m.outPreset, p);
            dx += d.dx ?? 0;
            dy += d.dy ?? 0;
            dz += d.dz ?? 0;
            scaleMul *= d.scaleMul ?? 1;
            rotZ += d.rotZ ?? 0;
            rotX += d.rotX ?? 0;
            opacityMul *= d.opacityMul ?? 1;
        }
    }

    // 3. 循环动效（Loop）
    const s = m.loopStrength;
    if (m.loopPreset !== 'none' && s > 0.001) {
        const phase = (localT / dur) * Math.PI * 2 * Math.max(1, Math.round(m.loopSpeed));
        const depthPhase = phase + layer.depth * 2.2;
        switch (m.loopPreset) {
            case 'parallax':
                dx += Math.sin(phase) * 0.03 * (1 - layer.depth * 0.7) * s;
                break;
            case 'float':
                dy += Math.sin(depthPhase) * 0.03 * s;
                break;
            case 'sway':
                rotZ += Math.sin(depthPhase) * 0.08 * s;
                break;
            case 'breathe':
                scaleMul *= 1 + Math.sin(depthPhase) * 0.055 * s;
                break;
            case 'orbit':
                dx += Math.cos(depthPhase) * 0.028 * s;
                dy += Math.sin(depthPhase) * 0.022 * s;
                break;
            case 'glitch': {
                const tick = Math.sin(phase * 7 + layer.depth * 9);
                if (tick > 0.88) {
                    dx += (Math.sin(phase * 23) * 0.035) * s;
                    opacityMul *= 0.82;
                }
                break;
            }
            case 'drift':
                dx += Math.sin(phase) * 0.045 * s;
                break;
            case 'pulse':
                scaleMul *= 1 + Math.pow(Math.max(0, Math.sin(depthPhase * 2)), 4) * 0.08 * s;
                break;
            case 'depth-wave':
                dz += Math.sin(depthPhase) * 0.09 * s;
                break;
            default:
                break;
        }
    }

    return { dx, dy, dz, scaleMul, rotZ, rotX, opacityMul };
}

/** PS 式拖拽图层排序（视觉顶部=最近 depth 最小，底层=最远 depth 最大）并同步重算平滑深度 */
export function moveParallaxLayerInVisualList(
    layers: ParallaxLayer[],
    draggedId: string,
    targetId: string,
    placement: 'above' | 'below',
): ParallaxLayer[] {
    if (draggedId === targetId) return layers;
    // 视觉上 depth 越小越靠上（前面），先按 depth 升序排列
    const visual = [...layers].sort((a, b) => a.depth - b.depth);
    const fromIdx = visual.findIndex((l) => l.id === draggedId);
    const targetIdx = visual.findIndex((l) => l.id === targetId);
    if (fromIdx < 0 || targetIdx < 0) return layers;
    const [dragged] = visual.splice(fromIdx, 1);
    const nextTargetIdx = visual.findIndex((l) => l.id === targetId);
    visual.splice(placement === 'above' ? nextTargetIdx : nextTargetIdx + 1, 0, dragged);

    // 重新按新次序平滑分配 0 ~ 1 深度（底部最后一层为 1）
    const total = visual.length;
    return visual.map((layer, idx) => ({
        ...layer,
        depth: total <= 1 ? 1 : Number((idx / (total - 1)).toFixed(3)),
    }));
}
