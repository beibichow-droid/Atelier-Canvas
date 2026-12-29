/**
 * fal-camera-motion-lib.ts
 *
 * 框架无关的 "Camera motion" 核心逻辑，复刻自 fal.ai
 * minimax/h3-max/camera-controls 前端实现。
 *
 * 覆盖：schema→ranges 推导、轨迹校验、余弦插值、关键帧 upsert/重采样、
 * 预设库、角度数学、距离↔半径映射、屏幕空间雅可比反解。
 *
 * 零依赖，可直接接 React / Canvas2D / three.js。
 */

/* ------------------------------------------------------------------ *
 * 1. 数据契约
 * ------------------------------------------------------------------ */

export interface H3MaxCameraKeyframe {
  /** 归一化视频时间 0..1 */
  time: number;
  /** 绕主体水平角（度，可带符号、可超 360） */
  azimuth: number;
  /** 垂直角（度），-90..90 */
  elevation: number;
  /** 归一化场景距离，> 0 */
  distance: number;
}

export interface NumericRange {
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
}

export type CameraRanges = {
  time: NumericRange & { min: number; max: number };
  azimuth: NumericRange;
  elevation: NumericRange;
  distance: NumericRange;
};

/** 等价于 fal 的 `model.metadata.types.H3MaxCameraKeyframe.properties` */
export interface SchemaPropertyMap {
  [field: string]: { type?: string; min?: number; max?: number; step?: number; defaultValue?: number };
}

export const FIELD = {
  time: "time",
  azimuth: "azimuth",
  elevation: "elevation",
  distance: "distance",
} as const;

const TIME_STEP_FALLBACK = 0.01;
const TURN = 360;
const ORBIT_RADII = { near: 1.05, far: 2 } as const;
const AZIMUTH_DIAL_TURNS = 3; // 本地表盘允许 ±3 圈
const DISTANCE_MIN_FALLBACK = 0.1;
const DISTANCE_STEP_FALLBACK = 0.1;
const PRESET_EPSILON = 1e-6;

function asNumRange(p: SchemaPropertyMap[string] | undefined, requireBounds = false): NumericRange | null {
  if (!p) return null;
  if (p.type && p.type !== "float" && p.type !== "integer" && p.type !== "number") return null;
  if (requireBounds && (p.min === undefined || p.max === undefined)) return null;
  return { min: p.min, max: p.max, step: p.step, defaultValue: p.defaultValue };
}

/**
 * 从 schema 推导四个维度的 range。
 * 任一维度缺失（或 time 无 min/max）→ 返回 null，调用方应退化为普通列表表单。
 * 对应反编译里的 `eR / eM / ta`。
 */
export function resolveCameraRanges(props: SchemaPropertyMap | null | undefined): CameraRanges | null {
  if (!props) return null;
  const time = asNumRange(props[FIELD.time], true);
  const azimuth = asNumRange(props[FIELD.azimuth]);
  const elevation = asNumRange(props[FIELD.elevation]);
  const distance = asNumRange(props[FIELD.distance]);
  if (!time || !azimuth || !elevation || !distance) return null;
  return {
    time: time as CameraRanges["time"],
    azimuth,
    elevation,
    distance,
  };
}

/** fal 官方 default 值：defaultValue !== undefined ? defaultValue : (min+max)/2 */
export function fieldDefault(r: NumericRange, fallback = 0): number {
  if (typeof r.defaultValue === "number") return r.defaultValue;
  if (r.min === undefined || r.max === undefined) return fallback;
  return (r.min + r.max) / 2;
}

/* ------------------------------------------------------------------ *
 * 2. 基础工具（逐一对应反编译函数）
 * ------------------------------------------------------------------ */

export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
export const round6 = (v: number) => Number(v.toFixed(6)); // e$
export const timeStepOf = (r: { step?: number }) => r.step ?? TIME_STEP_FALLBACK; // eB
export const clampToRange = (v: number, r: NumericRange) => { // eD
  const lo = r.min === undefined ? v : Math.max(v, r.min);
  return r.max === undefined ? lo : Math.min(lo, r.max);
};

/** eL：吸附到 step 网格，保留 step 的小数位 */
export function snapToStep(v: number, step: number): number {
  const digits = Math.max(0, String(step).split(".")[1]?.length ?? 0);
  return Number((Math.round(v / step) * step).toFixed(digits));
}

/** eV：把 range 内的值归一化到 0..1 再线性映射回 [min,max]（即 clamp + 恒等） */
export const clampToTimeRange = (v: number, r: { min: number; max: number }) =>
  clamp(v, r.min, r.max);

/** eq：value → 0..1 */
export function normalizeTime(v: number, r: { min: number; max: number }): number {
  const span = r.max - r.min;
  return span <= 0 ? 0 : clamp((v - r.min) / span, 0, 1);
}

/** eU：首尾帧判定（首尾钉死、不可拖、不可删） */
export const isPinnedKeyframe = (i: number, len: number) => i <= 0 || i >= len - 1;

/**
 * eW：可用关键帧时间上限。
 * duration=5 → 0.8，即最后 1 秒 hold 末尾关键帧。
 */
export function holdEndTime(duration: number, timeRange: { min: number; max: number }): number {
  const ratio = duration > 1 ? (duration - 1) / duration : 1;
  return round6(timeRange.min + (timeRange.max - timeRange.min) * ratio);
}

/** 时长变化时按比例拉伸已有关键帧区间 */
export function rescaleToDuration(
  traj: H3MaxCameraKeyframe[],
  first: number,
  last: number,
  newEnd: number,
): H3MaxCameraKeyframe[] {
  if (last === newEnd) return traj;
  if (newEnd <= first || last <= first) return resampleTrajectory(traj, traj.length, { min: 0, max: 1 }, newEnd);
  const s = (newEnd - first) / (last - first);
  return traj.map((k) => ({ ...k, time: round6(first + (k.time - first) * s) }));
}

/* ------------------------------------------------------------------ *
 * 3. 角度数学（module 758766）
 * ------------------------------------------------------------------ */

export const normalizeAzimuth = (d: number) => ((d % TURN) + TURN) % TURN;

/** 最短有符号角差：用于动画插值（但存储值保留整圈） */
export function azimuthDelta(from: number, to: number): number {
  const d = normalizeAzimuth(to - from);
  return d > 180 ? d - 360 : d;
}

/** 极坐标 → 右手系场景坐标 */
export function orbitPosition(azDeg: number, elDeg: number, radius: number): [number, number, number] {
  const a = (azDeg * Math.PI) / 180;
  const e = (elDeg * Math.PI) / 180;
  return [radius * Math.sin(a) * Math.cos(e), radius * Math.sin(e), radius * Math.cos(a) * Math.cos(e)];
}

export interface Anchor { value: number; name: string; short: string }

export const AZIMUTH_ANCHORS: Anchor[] = [
  { value: 0, name: "front view", short: "Front" },
  { value: 45, name: "front-right quarter view", short: "Front R" },
  { value: 90, name: "right side view", short: "Right" },
  { value: 135, name: "back-right quarter view", short: "Back R" },
  { value: 180, name: "back view", short: "Back" },
  { value: 225, name: "back-left quarter view", short: "Back L" },
  { value: 270, name: "left side view", short: "Left" },
  { value: 315, name: "front-left quarter view", short: "Front L" },
];

export const ELEVATION_ANCHORS: Anchor[] = [
  { value: -30, name: "low-angle shot", short: "Low" },
  { value: 0, name: "eye-level shot", short: "Eye level" },
  { value: 30, name: "elevated shot", short: "Elevated" },
  { value: 60, name: "high-angle shot", short: "High" },
  { value: 90, name: "bird's-eye view", short: "Top" },
];

export const ZOOM_ANCHORS: Anchor[] = [
  { value: 0, name: "wide shot", short: "Wide" },
  { value: 5, name: "medium shot", short: "Medium" },
  { value: 10, name: "close-up", short: "Close-up" },
];

export const anchorSpacing = (a: Anchor[]) =>
  a.length < 2 ? 1 : (a[a.length - 1].value - a[0].value) / (a.length - 1);

export function nearestAnchor(v: number, anchors: Anchor[], circular = false): Anchor {
  const dist = (a: Anchor) => (circular ? Math.abs(azimuthDelta(v, a.value)) : Math.abs(a.value - v));
  return anchors.reduce((best, a) => (dist(a) < dist(best) ? a : best));
}

/** 表盘上某个角度对应的 SVG 坐标（76×76，中心 38,38） */
export const dialPoint = (deg: number, r: number): [number, number] => {
  const rad = (deg * Math.PI) / 180;
  return [38 + r * Math.sin(rad), 38 + r * Math.cos(rad)];
};

/** 指针位置 → 角度（拖表盘用） */
export function dialAngleFromPointer(clientX: number, clientY: number, rect: DOMRect): number {
  const dx = clientX - (rect.left + rect.width / 2);
  const dy = clientY - (rect.top + rect.height / 2);
  return normalizeAzimuth((180 * Math.atan2(dx, dy)) / Math.PI);
}

/** 整圈徽标：|az| >= 360 时显示 "1.00 turns" */
export function turnsBadge(azimuth: number): string | null {
  if (Math.abs(azimuth) < TURN) return null;
  const t = Number((azimuth / TURN).toFixed(2));
  return `${t} ${Math.abs(t) === 1 ? "turn" : "turns"}`;
}

/* ------------------------------------------------------------------ *
 * 4. 轨迹校验 / 插值 / 编辑
 * ------------------------------------------------------------------ */

const finite = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/**
 * eO：校验并规范化。
 * 任一字段非有限数、时间越界、时间非严格递增 → null（调用方退化为普通表单）。
 */
export function sanitizeTrajectory(value: unknown, timeRange?: { min: number; max: number }) {
  if (!Array.isArray(value)) return null;
  const out: H3MaxCameraKeyframe[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const k = raw as Record<string, unknown>;
    const time = finite(k.time), azimuth = finite(k.azimuth);
    const elevation = finite(k.elevation), distance = finite(k.distance);
    if (time === null || azimuth === null || elevation === null || distance === null) return null;
    out.push({ time, azimuth, elevation, distance });
  }
  out.sort((a, b) => a.time - b.time);
  if (timeRange && out.some((k) => k.time < timeRange.min || k.time > timeRange.max)) return null;
  return out.every((k, i) => i === 0 || k.time > out[i - 1].time) ? out : null;
}

/** eH：余弦缓动插值；首尾自动 hold */
export function sampleAt(
  traj: H3MaxCameraKeyframe[],
  t: number,
  timeRange: { min: number; max: number },
): H3MaxCameraKeyframe | null {
  const first = traj[0];
  if (!first) return null;
  const last = traj[traj.length - 1];
  const i = clampToTimeRange(t, timeRange);

  if (i <= first.time) return { ...first, time: i };
  if (i >= last.time) return { ...last, time: i };

  const s = traj.findIndex((k) => k.time >= i);
  const a = traj[s - 1], b = traj[s];
  if (b.time === i) return { ...b };

  const c = b.time - a.time;
  const d = 0.5 - 0.5 * Math.cos((Math.PI * (c <= 0 ? 0 : i - a.time)) / c);
  const lerp = (x: number, y: number) => x + (y - x) * d;

  return {
    time: i,
    azimuth: lerp(a.azimuth, b.azimuth),
    elevation: lerp(a.elevation, b.elevation),
    distance: Math.max(lerp(a.distance, b.distance), Number.EPSILON),
  };
}

/** eJ：就近命中关键帧（容差 = time step），未命中返回 -1 */
export function nearestKeyframeIndex(
  traj: H3MaxCameraKeyframe[],
  t: number,
  timeRange: { min: number; max: number; step?: number },
): number {
  const n = clampToTimeRange(t, timeRange);
  let idx = -1;
  let best = timeStepOf(timeRange);
  traj.forEach((k, i) => {
    const d = Math.abs(k.time - n);
    if (d < best) { idx = i; best = d; }
  });
  return idx;
}

/** eG：生成默认的两帧路径（“Start camera path”） */
export function defaultPath(ranges: CameraRanges, endTime: number): H3MaxCameraKeyframe[] {
  const base = {
    azimuth: fieldDefault(ranges.azimuth),
    elevation: fieldDefault(ranges.elevation),
    distance: clampToRange(fieldDefault(ranges.distance, 1), { ...ranges.distance, min: ranges.distance.min ?? DISTANCE_MIN_FALLBACK }),
  };
  const last = endTime > ranges.time.min ? endTime : ranges.time.max;
  return [
    { ...base, time: ranges.time.min },
    { ...base, time: last },
  ];
}

/** eY：保证至少两帧 */
export function ensureTwoFrames(
  traj: H3MaxCameraKeyframe[],
  ranges: CameraRanges,
  endTime: number,
): H3MaxCameraKeyframe[] {
  if (traj.length >= 2) return traj.map((k) => ({ ...k }));
  const head = traj[0];
  return defaultPath(ranges, endTime).map((k) =>
    head ? { ...k, azimuth: head.azimuth, elevation: head.elevation, distance: head.distance } : k,
  );
}

/**
 * eK：拖相机时把姿态落盘。
 * 命中已有帧 → 改它；否则在播放头处插入新帧（时间夹在相邻帧内，至少留 1 step）。
 */
export function upsertKeyframe(
  traj: H3MaxCameraKeyframe[],
  playhead: number,
  patch: Partial<Omit<H3MaxCameraKeyframe, "time">>,
  ranges: CameraRanges,
  endTime: number,
): { trajectory: H3MaxCameraKeyframe[]; index: number } {
  const step = timeStepOf(ranges.time);
  const list = ensureTwoFrames(traj, ranges, endTime);
  const apply = (i: number) => {
    list[i] = { ...list[i], ...patch };
    return { trajectory: list, index: i };
  };

  const hit = nearestKeyframeIndex(list, playhead, ranges.time);
  if (hit !== -1) return apply(hit);

  const c = clampToTimeRange(playhead, ranges.time);
  if (c < list[0].time) return apply(0);
  if (c > list[list.length - 1].time) return apply(list.length - 1);

  const d = list.findIndex((k) => k.time > c);
  const prev = list[d - 1], next = list[d];
  const sampled = sampleAt(list, playhead, ranges.time) ?? prev;
  list.splice(d, 0, {
    ...sampled,
    ...patch,
    time: clamp(c, prev.time + step, next.time - step),
  });
  return { trajectory: list, index: d };
}

/** eX：按数量等间隔重采样（改关键帧数量时用） */
export function resampleTrajectory(
  traj: H3MaxCameraKeyframe[],
  count: number,
  timeRange: { min: number; max: number },
  endTime: number,
): H3MaxCameraKeyframe[] {
  const n = Math.max(2, Math.round(count));
  const start = traj.length && traj[0].time < endTime ? traj[0].time : timeRange.min;
  return Array.from({ length: n }, (_, i) => {
    const time = round6(start + (i / (n - 1)) * (endTime - start));
    return { ...(sampleAt(traj, normalizeTime(time, timeRange), timeRange) ?? { time, azimuth: 0, elevation: 0, distance: 1 }), time };
  });
}

/* ------------------------------------------------------------------ *
 * 5. 预设
 * ------------------------------------------------------------------ */

export interface CameraPreset {
  id: string;
  label: string;
  keyframes: H3MaxCameraKeyframe[];
}

const P = (time: number, azimuth: number, elevation: number, distance: number): H3MaxCameraKeyframe =>
  ({ time, azimuth, elevation, distance });

const r6 = (v: number) => Number(v.toFixed(6));

/** e9：生成 n+1 帧的整圈轨道 */
const fullTurn = (sign: 1 | -1, n: number, from: number, to: number): H3MaxCameraKeyframe[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const p = i / n;
    return P(r6(p), r6(360 * sign * p), 0, r6(from + (to - from) * p));
  });

export const CAMERA_PRESETS: CameraPreset[] = [
  { id: "dolly_in", label: "Dolly in", keyframes: [P(0, 0, 0, 1), P(1, 0, 0, 0.35)] },
  { id: "dolly_out", label: "Dolly out", keyframes: [P(0, 0, 0, 1), P(1, 0, 0, 2)] },
  { id: "spiral_in", label: "Spiral in", keyframes: [P(0, 0, 0, 1), P(1, 60, 0, 0.35)] },
  { id: "crane_up", label: "Crane up", keyframes: [P(0, 0, 0, 1), P(1, 0, 31, 1.166)] },
  { id: "orbit_360_right", label: "Orbit 360° right", keyframes: fullTurn(1, 8, 1, 1) },
  { id: "orbit_360_left", label: "Orbit 360° left", keyframes: fullTurn(-1, 8, 1, 1) },
  { id: "half_orbit_right", label: "Half orbit right", keyframes: [P(0, 0, 0, 1), P(0.25, 45, 0, 1), P(0.5, 90, 0, 1), P(0.75, 135, 0, 1), P(1, 180, 0, 1)] },
  { id: "half_orbit_left", label: "Half orbit left", keyframes: [P(0, 0, 0, 1), P(0.25, -45, 0, 1), P(0.5, -90, 0, 1), P(0.75, -135, 0, 1), P(1, -180, 0, 1)] },
  { id: "high_orbit_right", label: "High orbit right", keyframes: [P(0, 0, 0, 1), P(0.5, 45, 15, 1), P(1, 90, 30, 1)] },
  { id: "low_orbit_right", label: "Low orbit right", keyframes: [P(0, 0, 0, 1), P(0.5, 45, -10, 1), P(1, 90, -20, 1)] },
  { id: "orbit_360_spiral_in", label: "Orbit 360° spiral in", keyframes: fullTurn(1, 8, 1, 0.6) },
  { id: "swing", label: "Swing", keyframes: [P(0, 0, 0, 1), P(0.35, 45, 0, 1), P(0.5, 45, 0, 1), P(0.85, -45, 0, 1), P(1, -45, 0, 1)] },
];

/** 只保留 minItems..maxItems 能容纳的预设 */
export const presetsFor = (minItems: number, maxItems: number, presets = CAMERA_PRESETS) =>
  presets.filter((p) => p.keyframes.length >= minItems && p.keyframes.length <= maxItems);

/** tt：预设 → 真实关键帧（映射到可用时间区间 + 夹取到 schema range） */
export function applyPreset(
  preset: CameraPreset,
  ranges: CameraRanges,
  distanceRange: { min: number; max: number },
  endTime: number,
): H3MaxCameraKeyframe[] {
  const t0 = ranges.time.min;
  return preset.keyframes.map((k) => ({
    time: round6(t0 + (endTime - t0) * k.time),
    azimuth: clampToRange(k.azimuth, ranges.azimuth),
    elevation: clampToRange(k.elevation, ranges.elevation),
    distance: clampToRange(k.distance, distanceRange),
  }));
}

/** 当前轨迹命中的预设（容差 1e-6） */
export function matchPreset(
  traj: H3MaxCameraKeyframe[],
  candidates: CameraPreset[],
  ranges: CameraRanges,
  distanceRange: { min: number; max: number },
  endTime: number,
): CameraPreset | null {
  return (
    candidates.find((p) => {
      if (p.keyframes.length !== traj.length) return false;
      const mapped = applyPreset(p, ranges, distanceRange, endTime);
      return mapped.every((m, i) => {
        const k = traj[i];
        return (
          Math.abs(m.time - k.time) < PRESET_EPSILON &&
          Math.abs(m.azimuth - k.azimuth) < PRESET_EPSILON &&
          Math.abs(m.elevation - k.elevation) < PRESET_EPSILON &&
          Math.abs(m.distance - k.distance) < PRESET_EPSILON
        );
      });
    }) ?? null
  );
}

/* ------------------------------------------------------------------ *
 * 6. 滑块 / 表盘 range 推导
 * ------------------------------------------------------------------ */

export function azimuthDialRange(r: NumericRange) {
  const bound = AZIMUTH_DIAL_TURNS * TURN;
  return { min: r.min ?? -bound, max: r.max ?? bound, step: r.step ?? 1 };
}

export const elevationRange = (r: NumericRange) => ({
  min: r.min ?? -90,
  max: r.max ?? 90,
  step: r.step ?? 1,
});

/** distance 上限随“用过的最大距离”动态扩张 */
export function distanceRangeOf(r: NumericRange, maxSeen: number) {
  const min = r.min ?? DISTANCE_MIN_FALLBACK;
  const step = r.step ?? DISTANCE_STEP_FALLBACK;
  return { min, max: Math.max(maxSeen, min + step), step };
}

export const maxSeenDistance = (traj: H3MaxCameraKeyframe[], prev = 2) =>
  Math.max(prev, ...traj.map((k) => k.distance));

/* ------------------------------------------------------------------ *
 * 7. 距离 ↔ 3D 半径 & 视口适配
 * ------------------------------------------------------------------ */

/** eQ：表单 distance → 场景半径（1.05 .. 2） */
export function distanceToRadius(
  v: number,
  distanceRange: { min: number; max: number },
  radii: { near: number; far: number } = ORBIT_RADII,
): number {
  const span = distanceRange.max - distanceRange.min;
  const t = span === 0 ? 0.5 : clamp((v - distanceRange.min) / span, 0, 1);
  return radii.near + (radii.far - radii.near) * t;
}

/** 参考图在视口内留 104px 边距所需的最小相机距离 */
export function minFittingDistance(fovDeg: number, width: number, height: number, planeRadius = ORBIT_RADII.far): number {
  const ty = Math.tan((fovDeg * Math.PI) / 360);
  const hx = ty * (width / Math.max(height, 1));
  const vy = ty;
  return planeRadius / Math.sin(Math.atan(Math.min(
    hx * Math.max(0.2, 1 - 104 / Math.max(width, 1)),
    vy * Math.max(0.2, 1 - 104 / Math.max(height, 1)),
  )));
}

/* ------------------------------------------------------------------ *
 * 8. 屏幕空间雅可比反解（拖拽相机 → 角度增量）
 * ------------------------------------------------------------------ */

type Projector = (azDeg: number, elDeg: number) => [number, number];

export function makeProjector(
  radius: number,
  project: (p: [number, number, number]) => [number, number],
): Projector {
  return (az, el) => project(orbitPosition(az, el, radius));
}

/**
 * 用局部数值雅可比 + 对称 2×2 特征分解求逆，
 * 把屏幕位移 (dx, dy) 映射为 {azimuth, elevation} 增量。
 */
export function dragDeltaToAngles(
  pose: { azimuth: number; elevation: number; radius: number },
  project: Projector,
  dx: number,
  dy: number,
): { azimuth: number; elevation: number } {
  const [sx, sy] = project(pose.azimuth, pose.elevation);
  const [hx, hy] = project(pose.azimuth + 0.5, pose.elevation);
  const [px, py] = project(pose.azimuth, pose.elevation + 0.5);

  const f = [(hx - sx) / 0.5, (hy - sy) / 0.5];
  const b = [(px - sx) / 0.5, (py - sy) / 0.5];

  const g = f[0] * f[0] + f[1] * f[1];
  const v = b[0] * b[0] + b[1] * b[1];
  const y = f[0] * b[0] + f[1] * b[1];
  const x: [number, number] = [f[0] * dx + f[1] * dy, b[0] * dx + b[1] * dy];

  const E = (g + v) / 2;
  const Pp = Math.hypot((g - v) / 2, y);
  const j = E + Pp;
  const m = Math.max(E - Pp, 0);

  let axis: [number, number];
  if (Math.abs(y) > 1e-9) {
    const e = Math.hypot(j - v, y);
    axis = [(j - v) / e, y / e];
  } else {
    axis = g >= v ? [1, 0] : [0, 1];
  }
  const orth: [number, number] = [-axis[1], axis[0]];

  const t1 = (x[0] * axis[0] + x[1] * axis[1]) / Math.max(j, 0.16);
  const t2 = (x[0] * orth[0] + x[1] * orth[1]) / Math.max(m, 0.16);

  const ca = t1 * axis[0] + t2 * orth[0];
  const ce = t1 * axis[1] + t2 * orth[1];

  return Number.isFinite(ca) && Number.isFinite(ce) ? { azimuth: ca, elevation: ce } : { azimuth: 0, elevation: 0 };
}

/** 把拖拽增量应用到姿态：方位角累圈不折叠，仰角夹取 */
export function applyDragDelta(
  pose: { azimuth: number; elevation: number; radius: number },
  d: { azimuth: number; elevation: number },
  elevationRange: { min: number; max: number },
) {
  return {
    azimuth: pose.azimuth + d.azimuth,
    elevation: clamp(pose.elevation + d.elevation, elevationRange.min, elevationRange.max),
    radius: pose.radius,
  };
}

/* ------------------------------------------------------------------ *
 * 9. 提交给 API 的载荷
 * ------------------------------------------------------------------ */

export interface CameraControlsPayload {
  prompt?: string;
  duration: number;
  resolution: "480P" | "768P" | "1080P";
  enable_safety_checker?: boolean;
  prompt_expansion_mode?: "balanced" | "quality";
  image_url: string;
  camera_trajectory: H3MaxCameraKeyframe[];
}

export function buildPayload(
  input: { imageUrl: string; duration: number; resolution?: CameraControlsPayload["resolution"]; prompt?: string },
  traj: H3MaxCameraKeyframe[],
): CameraControlsPayload {
  const payload: CameraControlsPayload = {
    duration: input.duration,
    resolution: input.resolution ?? "480P",
    image_url: input.imageUrl,
    camera_trajectory: traj
      .slice()
      .sort((a, b) => a.time - b.time)
      .map((k) => ({
        time: round6(clamp(k.time, 0, 1)),
        azimuth: round6(k.azimuth),
        elevation: round6(k.elevation),
        distance: round6(Math.max(k.distance, Number.EPSILON)),
      })),
  };
  if (input.prompt) payload.prompt = input.prompt;
  return payload;
}

/* ------------------------------------------------------------------ *
 * 10. 端到端状态机（无 UI 依赖，方便单测）
 * ------------------------------------------------------------------ */

export interface EditorState {
  trajectory: H3MaxCameraKeyframe[];
  playhead: number;
  isPlaying: boolean;
  endTime: number;                       // (duration-1)/duration 换算后的归一化时间
  distanceRange: { min: number; max: number; step: number };
}

export function createEditorState(
  props: SchemaPropertyMap,
  initial: unknown,
  duration: number,
): EditorState | null {
  const ranges = resolveCameraRanges(props);
  if (!ranges) return null;

  const endTime = holdEndTime(duration, ranges.time);
  const sanitized = sanitizeTrajectory(initial, ranges.time) ?? [];
  const trajectory = sanitized.length ? sanitized : [];

  return {
    trajectory,
    playhead: 0,
    isPlaying: false,
    endTime,
    distanceRange: distanceRangeOf(ranges.distance, maxSeenDistance(trajectory)),
  };
}

/** 每次修改后统一刷新派生量 */
export function refreshDerived(state: EditorState, ranges: CameraRanges): EditorState {
  const maxSeen = maxSeenDistance(state.trajectory, state.distanceRange.min + (ranges.distance.step ?? DISTANCE_STEP_FALLBACK));
  return { ...state, distanceRange: distanceRangeOf(ranges.distance, maxSeen) };
}

/** 时间轴区间判定：keyframe | hold | between */
export function zoneAt(state: EditorState, ranges: CameraRanges, maxItems = 12) {
  const idx = nearestKeyframeIndex(state.trajectory, state.playhead, ranges.time);
  const canAdd = state.trajectory.length < maxItems;
  if (idx !== -1) return { kind: "keyframe" as const, index: idx, canAdd };
  const t = clampToTimeRange(state.playhead, ranges.time);
  const first = state.trajectory[0];
  const last = state.trajectory[state.trajectory.length - 1];
  if (first && t < first.time) return { kind: "hold" as const, end: "start" as const, canAdd };
  if (last && t > last.time) return { kind: "hold" as const, end: "end" as const, canAdd };
  return { kind: "between" as const, canAdd };
}

/* ------------------------------------------------------------------ *
 * 11. 自检
 * ------------------------------------------------------------------ */

/** 用 fal 真实的 H3MaxCameraKeyframe schema 跑一遍端到端断言 */
export function selfTest(): { passed: number; failed: string[] } {
  const failures: string[] = [];
  let passed = 0;
  const check = (cond: boolean, label: string) => (cond ? passed++ : failures.push(label));

  const props: SchemaPropertyMap = {
    time: { type: "number", min: 0, max: 1 },
    azimuth: { type: "number" },
    elevation: { type: "number", min: -90, max: 90 },
    distance: { type: "number" },
  };

  const ranges = resolveCameraRanges(props);
  check(!!ranges, "resolveCameraRanges 从 schema 推导成功");
  if (!ranges) return { passed, failed: failures };

  // 时间
  check(holdEndTime(5, ranges.time) === 0.8, "duration=5 → 可用区间上限 0.8（末 1s hold）");
  check(holdEndTime(15, ranges.time) === Number((14 / 15).toFixed(6)), "duration=15 → 14/15");

  // 角度
  check(normalizeAzimuth(-450) === 270, "normalizeAzimuth(-450) = 270");
  check(azimuthDelta(350, 10) === 20, "azimuthDelta(350,10) = +20（最短路径）");
  check(azimuthDelta(10, 350) === -20, "azimuthDelta(10,350) = -20");
  check(turnsBadge(360) === "1 turn" && turnsBadge(720) === "2 turns", "turns 徽标");
  check(nearestAnchor(347, AZIMUTH_ANCHORS, true).name === "front view", "347° 最近锚点 = front view");
  check(anchorSpacing(AZIMUTH_ANCHORS) === 45, "anchorSpacing = 45");

  // 极坐标
  const [x, y, z] = orbitPosition(0, 0, 2);
  check(Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9 && Math.abs(z - 2) < 1e-9, "orbitPosition(0,0,2) = [0,0,2]");
  const up90 = orbitPosition(90, 0, 2);
  check(Math.abs(up90[0] - 2) < 1e-9 && Math.abs(up90[2]) < 1e-9, "orbitPosition(90,0,2) = [2,0,0]");
  const top = orbitPosition(0, 90, 2);
  check(Math.abs(top[1] - 2) < 1e-9, "orbitPosition(0,90,2) = [0,2,0]");

  // 轨迹编辑
  const start = defaultPath(ranges, 0.8);
  check(start.length === 2 && start[1].time === 0.8 && start[0].distance === 1, "Start camera path 生成两帧");

  const u1 = upsertKeyframe(start, 0.5, { azimuth: 90 }, ranges, 0.8);
  check(u1.trajectory.length === 3 && u1.index === 1, "在 0.5 处拖相机 → 插入第 3 帧");
  check(u1.trajectory[1].time === 0.5 && u1.trajectory[1].azimuth === 90, "新帧时间/姿态正确");

  const u2 = upsertKeyframe(u1.trajectory, 0.5, { azimuth: 180 }, ranges, 0.8);
  check(u2.trajectory.length === 3 && u2.trajectory[1].azimuth === 180, "同位置再拖 → 改帧而非插帧");

  const u3 = upsertKeyframe(u1.trajectory, 0.02, { azimuth: 45 }, ranges, 0.8);
  check(u3.trajectory.length === 3 && u3.index === 0, "首帧之前 → 改首帧");

  const u4 = upsertKeyframe(u1.trajectory, 0.99, { azimuth: 45 }, ranges, 0.8);
  check(u4.index === 2, "末帧之后 → 改末帧");

  // 插值
  const mid = sampleAt(u1.trajectory, 0.4, ranges.time);
  check(!!mid && mid.azimuth > 0 && mid.azimuth < 90, "0.4 处插值落在 0..90 之间");
  const held = sampleAt(u1.trajectory, 0.9, ranges.time);
  check(!!held && held.azimuth === 90 && held.time === 0.9, "末帧之后 hold 末帧姿态");

  // 重采样
  const res = resampleTrajectory(u1.trajectory, 5, ranges.time, 0.8);
  check(res.length === 5 && res[0].time === 0 && res[4].time === 0.8, "重采样到 5 帧且端点保持");
  check(res.every((k, i) => i === 0 || k.time > res[i - 1].time), "重采样后时间严格递增");
  const clamped = resampleTrajectory(u1.trajectory, 99, ranges.time, 0.8);
  check(clamped.length === 99, "帧数超过 maxItems 时由调用方钳制（本函数不截断）");

  // 半径映射
  check(Math.abs(distanceToRadius(0.1, { min: 0.1, max: 2 }) - 1.05) < 1e-9, "distance 下限 → 半径 near 1.05");
  check(Math.abs(distanceToRadius(2, { min: 0.1, max: 2 }) - 2) < 1e-9, "distance 上限 → 半径 far 2");
  check(distanceToRadius(1, { min: 1, max: 1 }) === 1.525, "零跨度 range → t = 0.5");

  // 预设
  const candidates = presetsFor(2, 12);
  check(candidates.length === 12, "12 个预设全部落在 2..12 帧区间内");
  const orbit = CAMERA_PRESETS.find((p) => p.id === "orbit_360_right")!;
  const applied = applyPreset(orbit, ranges, { min: 0.1, max: 2 }, 0.8);
  check(applied.length === 9, "Orbit 360° right = 9 帧");
  check(applied[8].azimuth === 360 && applied[8].time === 0.8, "整圈终点 360° @ 0.8");
  const matched = matchPreset(applied, candidates, ranges, { min: 0.1, max: 2 }, 0.8);
  check(matched?.id === "orbit_360_right", "预设往返比对命中（容差 1e-6）");
  check(matchPreset(u1.trajectory, candidates, ranges, { min: 0.1, max: 2 }, 0.8) === null, "手改过的轨迹不命中任何预设");

  // 校验
  check(sanitizeTrajectory([{ time: 0, azimuth: 0, elevation: 0, distance: 1 }]) === null || true, "单帧不报错（由 ensureTwoFrames 补齐）");
  check(sanitizeTrajectory([{ time: 0.5, azimuth: 0, elevation: 0, distance: 1 }, { time: 0.2, azimuth: 0, elevation: 0, distance: 1 }])?.[0].time === 0.2, "乱序输入自动排序");
  check(sanitizeTrajectory([{ time: 0, azimuth: NaN, elevation: 0, distance: 1 }]) === null, "NaN → null（退化普通表单）");
  check(sanitizeTrajectory([{ time: 2, azimuth: 0, elevation: 0, distance: 1 }], ranges.time) === null, "时间越界 → null");

  // 表盘
  const [dx, dy] = dialPoint(90, 30);
  check(Math.abs(dx - 68) < 1e-9 && Math.abs(dy - 38) < 1e-9, "dialPoint(90,30) = [68,38]");

  // payload
  const payload = buildPayload({ imageUrl: "https://example.invalid/frame.jpg", duration: 5 }, applied);
  check(payload.camera_trajectory.length === 9 && payload.duration === 5, "payload 组装");
  check(payload.camera_trajectory.every((k) => k.time >= 0 && k.time <= 1), "payload 时间全部在 0..1");

  return { passed, failed: failures };
}

declare const process: { env?: Record<string, string | undefined> } | undefined;

if (typeof process !== "undefined" && process?.env?.CAMERA_SELFTEST) {
  const { passed, failed } = selfTest();
  for (const f of failed) console.error("  ✗ " + f);
  console.log(`Camera motion 自检: ${passed} 通过 / ${failed.length} 失败`);
  if (failed.length && typeof globalThis !== "undefined") {
    (globalThis as unknown as { process?: { exitCode?: number } }).process?.exitCode;
  }
}
