import type { CharacterObject, PropObject, SceneObject, Vec3 } from '../director3d/types';

/**
 * 坐姿对齐用的实测数据（导演台里逐个模型射线测得，单位米，缩放为 1）。
 * 坐姿下角色原点仍在脚底，臀部最低点在原点上方 0.417，髋骨在原点后方 0.131、左侧 0.085；角色和座具都面向 +Z。
 */
const SIT_HIP_HEIGHT = 0.417;
const SIT_HIP_BACK = 0.131;
const SIT_HIP_SIDE = 0.085;

/** height：座面高度；hipZ：臀部落点相对座具中心向前的距离；width：可坐宽度，决定能并排坐几人。 */
type SeatSpec = { height: number; hipZ: number; width: number };

const SEATS: Record<string, SeatSpec> = {
    chair: { height: 0.47, hipZ: 0.02, width: 0.39 },
    'chair-cushion': { height: 0.48, hipZ: 0.02, width: 0.4 },
    'chair-desk': { height: 0.354, hipZ: 0.02, width: 0.5 },
    'chair-modern': { height: 0.47, hipZ: 0.02, width: 0.39 },
    'chair-modern-frame': { height: 0.47, hipZ: 0.02, width: 0.39 },
    'chair-rounded': { height: 0.425, hipZ: 0.02, width: 0.39 },
    'lounge-chair': { height: 0.475, hipZ: 0.06, width: 0.7 },
    'lounge-chair-relax': { height: 0.45, hipZ: 0.06, width: 0.7 },
    'design-chair': { height: 0.529, hipZ: 0.08, width: 1.2 },
    'stool-bar': { height: 0.78, hipZ: 0, width: 0.42 },
    'stool-bar-square': { height: 0.78, hipZ: 0, width: 0.42 },
    bench: { height: 0.281, hipZ: 0.02, width: 0.47 },
    'bench-cushion': { height: 0.3, hipZ: 0.02, width: 1.2 },
    'bench-cushion-low': { height: 0.26, hipZ: 0.02, width: 1.2 },
    sofa: { height: 0.44, hipZ: 0.06, width: 1.6 },
    'sofa-long': { height: 0.44, hipZ: 0.06, width: 2.2 },
    'sofa-corner': { height: 0.44, hipZ: 0.06, width: 1.6 },
    'sofa-ottoman': { height: 0.42, hipZ: 0, width: 0.6 },
    'design-sofa': { height: 0.46, hipZ: 0.06, width: 1.6 },
    'design-sofa-corner': { height: 0.46, hipZ: 0.06, width: 1.6 },
};
/** 没写 modelId 时按种类的默认模型取数据。 */
export const DEFAULT_SEAT_MODEL: Partial<Record<PropObject['prop'], string>> = { chair: 'chair', sofa: 'sofa' };
const SLOT_WIDTH = 0.55;

export function seatSpecOf(object: SceneObject | undefined): SeatSpec | null {
    if (!object || object.kind !== 'prop') return null;
    const key = object.modelId ?? DEFAULT_SEAT_MODEL[object.prop];
    return key ? SEATS[key] ?? null : null;
}

/** 座具能并排坐的人数，至少 1。 */
export const seatSlotCount = (spec: SeatSpec) => Math.max(1, Math.floor(spec.width / SLOT_WIDTH));

const yawOf = (object: SceneObject) => object.rotation[1] ?? 0;
const rotateY = (x: number, z: number, degrees: number): [number, number] => {
    const r = (degrees * Math.PI) / 180;
    return [x * Math.cos(r) + z * Math.sin(r), -x * Math.sin(r) + z * Math.cos(r)];
};
const round = (n: number) => Math.round(n * 1000) / 1000;

/** 角色坐到座具第 slot 个位置时应有的 position / rotation（朝向与座具一致）。 */
export function seatedTransform(character: CharacterObject, seat: PropObject, slot = 0): { position: Vec3; rotation: Vec3 } | null {
    const spec = seatSpecOf(seat);
    if (!spec) return null;
    const count = seatSlotCount(spec);
    const index = Math.min(Math.max(0, Math.round(slot)), count - 1);
    const [sx, sy, sz] = seat.scale ?? [1, 1, 1];
    const k = character.scale?.[1] ?? 1;
    // 座位中心沿座具 X 轴均分；髋骨偏移按角色缩放抵消，让臀部正好落在座位上。
    const slotX = (index - (count - 1) / 2) * (spec.width / count) * sx;
    const localX = slotX + SIT_HIP_SIDE * k;
    const localZ = spec.hipZ * sz + SIT_HIP_BACK * k;
    const yaw = yawOf(seat);
    const [dx, dz] = rotateY(localX, localZ, yaw);
    return {
        position: [round(seat.position[0] + dx), round(seat.position[1] + spec.height * sy - SIT_HIP_HEIGHT * k), round(seat.position[2] + dz)],
        rotation: [0, round(yaw), 0],
    };
}

/** 让座具正面（+Z）朝向目标点的偏航角。 */
export const yawToward = (from: Vec3, to: Vec3) => round((Math.atan2(to[0] - from[0], to[2] - from[2]) * 180) / Math.PI);

/** 座具上各座位在地面上的落点，用于判断是否已有人坐。 */
export function seatSlotPositions(seat: PropObject): Vec3[] {
    const spec = seatSpecOf(seat);
    if (!spec) return [];
    const probe = { kind: 'character', scale: [1, 1, 1] } as unknown as CharacterObject;
    return Array.from({ length: seatSlotCount(spec) }, (_, i) => seatedTransform(probe, seat, i)!.position);
}
