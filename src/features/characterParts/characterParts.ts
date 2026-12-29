import { resolveEdgePixels, tracePartEdge } from './characterPartEdges';
import { fitOuterSilhouette, signedDoubleArea } from './characterPartSilhouette';

export type Point = [number, number];
export type PartPreset = 'auto' | 'spine_human' | 'spine_detailed' | 'spine_chibi';
export const PART_PRESETS: readonly { id: PartPreset; label: string; hint: string }[] = [
    { id: 'auto', label: '自动按图拆件', hint: '按画面中实际可动部位自由拆分' },
    { id: 'spine_human', label: 'Spine 标准人形（12–16件）', hint: '头/躯干/骨盆/四肢分段/后发，直接对齐骨骼绑骨' },
    { id: 'spine_detailed', label: 'Spine 精细立绘（18–28件）', hint: '细分前发/侧发/后发/五官/外套/飘带/武器与四肢' },
    { id: 'spine_chibi', label: 'Q版 / 像素风（8–11件）', hint: '精简大部件与圆头关节，避免小图拆得过碎' },
];
export type Live2dPartMeta = { group: string; zIndex: number; clipBy?: string; meshCols: number; meshRows: number; sheetId?: string };
export type CharacterPart = { id: string; name: string; parent: string | null; pivot: Point; polygon: Point[]; detail: string; manualOutline?: boolean; occlusionPolygon?: Point[]; editPoints?: number[]; live2d?: Live2dPartMeta };
export type PartGroup = { id: string; name: string; members: string[]; enabled: boolean; visible: boolean };
export type Bounds = { x: number; y: number; width: number; height: number };
export type CutLayer = Bounds & { id: string; rgba: Uint8ClampedArray; hidden: Uint8Array; missing: number; jointOverlap?: boolean; legacy?: Bounds & { overlap: Uint8Array } };
export const REMAINDER = '_remainder';
export const MAX_PART_PIXELS = 16_777_216;

const PRESET_GUIDE: Record<PartPreset, string> = {
    auto: '',
    spine_human: '\nSpine 标准人形拆件规范：优先按骨骼层级拆出骨盆(pelvis)、躯干(body)、头部(head)、后发或披风(hair_back)、左上臂(armL)、左前臂与手(forearmL)、右上臂(armR)、右前臂与手(forearmR)、左大腿(thighL)、左小腿与脚(shinL)、右大腿(thighR)、右小腿与脚(shinR)，以及独立的武器/飘带/尾巴配件。parent 严格按骨骼树连接（如 shinL->thighL->pelvis，forearmL->armL->body->pelvis，head->body）。所有被遮挡的后件多边形必须充分延入前件覆盖区域，关节连接处留出旋转重叠范围。',
    spine_detailed: '\nSpine 精细二次元立绘拆件规范：按动画层级细拆，尽量覆盖后发(hair_back)、披风/大裙摆、骨盆(pelvis)、左右大腿/小腿、躯干内衬(body)、外套/围巾、左右上臂/前臂/手、头部与脸(head)、左右眼/眉、嘴、侧发(hair_sideL/hair_sideR)、前发刘海(hair_front)、头饰与独立武器/飘带。明确标注被前发遮挡的脸部与眉眼、被手臂/外套遮挡的躯干，并将后件多边形充分延入被遮挡区域，确保拆后可完整补全。',
    spine_chibi: '\nQ版/像素风 Spine 拆件规范：保持 8 至 11 个核心大件（头部、躯干、骨盆、左右上臂、左右前臂、左右大腿、左右小腿、尾巴或标志性大配件），不要把小尺寸五官或衣服细纹拆碎。所有肢体 pivot 放在肩/肘/髋/膝关节圆心，并让后件在关节交界处适当延入前件背后。',
};

export const partPlanPrompt = (instruction: string, compact = false, preset: PartPreset = 'auto') => `为这张角色立绘规划可用于动画的透明部件。拆件要求：${instruction.trim() || '按图中实际可动的部位拆分'}。${PRESET_GUIDE[preset] || ''}
先看整张图的姿态、连接处和前后层次，再逐件辨认可见轮廓。优先单列用户指定或确实能独立活动的部位；随主体一起运动的纹样、明暗和小装饰可并入主体。以当前画面为准。
只返回紧凑的单行 JSON {"parts":[{"id":"body","name":"躯干","parent":null,"pivot":[500,550],"polygon":[[300,300],[650,270],[700,320],[680,720],[390,760],[310,730]],"detail":"浅色腹毛，被前爪遮挡"}]}。示例坐标只是格式。
数组按实际绘制顺序从后到前排列，最前面的部件最后。每个部件用唯一英文 id，parent 是父部件 id 或 null，不能循环。名称和细节用中文。最多 32 件。
所有点都是相对整张输入图的千分坐标 [横向 x,纵向 y]，用整数，左上 [0,0]，右下 [1000,1000]。pivot 位于转动关节。
polygon 用有序点沿真实边缘走一圈，通常 ${compact ? '6 至 12' : '6 至 28'} 点，可随形状增减，上限 96 点。直边少取点，在尖端、凹口、急转弯和遮挡交界按需加点，避免用宽松的框圈住邻件。沿可见描边的最外沿走，保留本件的黑线、彩色或逐段变色的描边和半透明抗锯齿边缘。无描边处结合轮廓转折、透明度和遮挡关系判断。
两件相贴时，顺着交界线辨认两侧各属哪件，前景件保留自己的整条描边。比如腰包贴着衣服时，沿包边转弯，把包上的高光留在包内，包外露出的衣色留给衣服。后件只在被前件遮住的区域内按可见走势延续。在 detail 中简记有关的描边颜色、粗细、遮挡走向，难以确定的交界也可注明。
像头发这样的锯齿轮廓，顺着每个可见发尖及两侧凹口走，不要用一条直线横跨几束头发。整头一起运动时把头发完整收进头部；需要独立摆动的发束可分件。头发被额饰等前件盖住时，按发束的连接和走向将后件延入遮挡区，并在 detail 标明要补哪一段。
输出前对照原图复查细小配件、轮廓转角和重叠处，检查是否误收邻件、背景或投影，是否漏掉自己的描边。${compact ? '本次精简输出：优先保留决定形状的转折和用户指定的活动部件，每件 detail 用一句短语。' : ''}`;

const planError = () => new Error('拆件清单格式有误，请重试识别，或选择支持图片和 JSON 输出的视觉模型。');
function point(value: unknown): Point {
    if (!Array.isArray(value) || value.length !== 2 || !value.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1000)) throw planError();
    return [value[0], value[1]];
}

export const hasPartArea = (polygon: Point[]) => Math.abs(signedDoubleArea(polygon)) >= 1;

function cross2d(a: Point, b: Point, c: Point): number {
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsProperlyIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
    const d1 = cross2d(a, b, c), d2 = cross2d(a, b, d);
    const d3 = cross2d(c, d, a), d4 = cross2d(c, d, b);
    return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6))
        && ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

/** 消除轮廓多边形的自交打结（2-opt 解结）与极锐折返毛刺，避免出现折来折去的交叉线。 */
export function sanitizePolygon(raw: Point[]): Point[] {
    if (raw.length < 4) return raw;
    const pts: Point[] = [];
    for (const p of raw) {
        const prev = pts[pts.length - 1];
        if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= 0.4) pts.push([p[0], p[1]]);
    }
    if (pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 0.4) {
        pts.pop();
    }
    if (pts.length < 4) return raw;

    // 2-opt untangling removes self-intersections cleanly while preserving overall winding.
    const maxPasses = Math.min(24, pts.length * 2);
    for (let pass = 0; pass < maxPasses; pass++) {
        let swapped = false;
        const n = pts.length;
        for (let i = 0; i < n - 1 && !swapped; i++) {
            const a = pts[i], b = pts[i + 1];
            for (let j = i + 2; j < n; j++) {
                if (i === 0 && j === n - 1) continue;
                const c = pts[j], d = pts[(j + 1) % n];
                if (segmentsProperlyIntersect(a, b, c, d)) {
                    let l = i + 1, r = j;
                    while (l < r) {
                        const tmp = pts[l];
                        pts[l] = pts[r];
                        pts[r] = tmp;
                        l++;
                        r--;
                    }
                    swapped = true;
                    break;
                }
            }
        }
        if (!swapped) break;
    }

    // Remove razor-thin folding spikes (near 180-degree hairpins with tiny width) while preserving real hair tips.
    let changed = true;
    for (let guard = 0; changed && guard < 4 && pts.length > 4; guard++) {
        changed = false;
        for (let i = 0; i < pts.length && pts.length > 4; i++) {
            const prev = pts[(i + pts.length - 1) % pts.length];
            const curr = pts[i];
            const next = pts[(i + 1) % pts.length];
            const vx1 = curr[0] - prev[0], vy1 = curr[1] - prev[1];
            const vx2 = next[0] - curr[0], vy2 = next[1] - curr[1];
            const l1 = Math.hypot(vx1, vy1), l2 = Math.hypot(vx2, vy2);
            if (l1 < 1e-4 || l2 < 1e-4) { pts.splice(i, 1); changed = true; i--; continue; }
            const cos = (vx1 * vx2 + vy1 * vy2) / (l1 * l2);
            const area2 = Math.abs(cross2d(prev, curr, next));
            const thickness = area2 / Math.max(l1, l2);
            if (cos < -0.96 && thickness < 2.5) {
                pts.splice(i, 1);
                changed = true;
                i--;
            }
        }
    }

    return hasPartArea(pts) ? pts : raw;
}

export function parsePartPlan(text: string): CharacterPart[] {
    let data;
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try {
        data = JSON.parse(cleaned);
    } catch {
        const start = cleaned.indexOf('{');
        const end = cleaned.lastIndexOf('}');
        if (start < 0 || end <= start) throw planError();
        try { data = JSON.parse(cleaned.slice(start, end + 1)); } catch { throw planError(); }
    }
    if (!Array.isArray(data?.parts) || !data.parts.length || data.parts.length > 32) throw planError();
    const parts: CharacterPart[] = data.parts.map((p: CharacterPart) => {
        if (!p || typeof p.id !== 'string' || !/^[a-zA-Z][\w-]{0,62}$/.test(p.id) || Object.hasOwn(Object.prototype, p.id) || typeof p.name !== 'string' || !p.name.trim()
            || !Array.isArray(p.polygon) || p.polygon.length < 3 || p.polygon.length > 96) throw planError();
        const polygon = p.polygon.map(point);
        if (!hasPartArea(polygon)) throw planError();
        return { id: p.id, name: p.name.trim().slice(0, 80), parent: p.parent ?? null, pivot: point(p.pivot), polygon,
            detail: typeof p.detail === 'string' ? p.detail.slice(0, 600) : '' };
    });
    const byId = new Map(parts.map(p => [p.id, p]));
    if (byId.size !== parts.length) throw planError();
    for (const p of parts) {
        const seen = new Set([p.id]);
        for (let parent = p.parent; parent !== null; parent = byId.get(parent)!.parent) {
            if (!byId.has(parent) || seen.has(parent)) throw planError();
            seen.add(parent);
        }
    }
    return parts;
}

export const partGroups = (parts: CharacterPart[]): PartGroup[] => parts.map(p => ({
    id: p.id, name: p.name, members: [p.id], enabled: true, visible: true,
}));

export function mergePartGroups(groups: PartGroup[], from: string, into: string): PartGroup[] {
    const source = groups.find(g => g.id === from);
    if (!source || from === into || !groups.some(g => g.id === into)) return groups;
    return groups.filter(g => g.id !== from).map(g => g.id === into ? { ...g, members: [...g.members, ...source.members] } : g);
}

// Sample pixel centers. Adjacent contours share an edge without double-owning edge pixels.
function polygonSpans(points: Point[], width: number, height: number, span: (y: number, left: number, end: number) => void) {
    const polygon = points.map(([x, y]) => [x * width / 1000, y * height / 1000]);
    const rows: number[][] = [];
    for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i], b = polygon[(i + 1) % polygon.length];
        const first = Math.max(0, Math.ceil(Math.min(a[1], b[1]) - .5)), end = Math.min(height, Math.ceil(Math.max(a[1], b[1]) - .5));
        for (let y = first; y < end; y++) (rows[y] ??= []).push(a[0] + (y + .5 - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
    }
    rows.forEach((intersections, y) => {
        intersections.sort((a, b) => a - b);
        for (let i = 0; i + 1 < intersections.length; i += 2) {
            const left = Math.max(0, Math.ceil(intersections[i] - .5)), end = Math.min(width, Math.ceil(intersections[i + 1] - .5));
            if (end > left) span(y, left, end);
        }
    });
}

/** Refine freshly recognized visible boundaries in image space, leaving occluded geometry and user edits alone. */
export function fitPartOutlines(parts: CharacterPart[], image: Pick<ImageData, 'width' | 'height' | 'data'>, exteriorId?: string): CharacterPart[] {
    const { width, height, data } = image;
    const transparent = hasTransparentBorder(data, width, height);
    const front = new Uint8Array(width * height);
    parts.forEach((part, i) => {
        const outline = part.id === exteriorId ? part.occlusionPolygon ?? part.polygon : part.polygon;
        polygonSpans(outline, width, height, (y, left, end) => front.fill(i + 1, y * width + left, y * width + end));
    });
    const radius = Math.max(5, Math.min(16, Math.round(Math.max(width, height) / 85)));
    const pixel = (x: number, y: number) => Math.min(height - 1, Math.max(0, Math.floor(y))) * width + Math.min(width - 1, Math.max(0, Math.floor(x)));
    function contrast(a: number, b: number) {
        const i = a * 4, j = b * 4, alpha = data[i + 3] / 255, other = data[j + 3] / 255;
        let distance = Math.abs(data[i + 3] - data[j + 3]);
        for (let c = 0; c < 3; c++) distance = Math.max(distance, Math.abs(data[i + c] * alpha - data[j + c] * other));
        return distance;
    }
    return parts.map((part, index) => {
        if (exteriorId) {
            if (part.id !== exteriorId || !transparent) return part;
            // The unedited occlusion geometry also anchors paint from drafts saved before per-layer bounds.
            const original = part.occlusionPolygon ?? part.polygon;
            const fitted = fitOuterSilhouette(original, index + 1, front, image);
            const polygon = fitted === original ? original : sanitizePolygon(fitted);
            return polygon === original ? part : { ...part, polygon, occlusionPolygon: original, editPoints: undefined };
        }
        if (part.manualOutline) return part;
        const points = part.polygon.map(([x, y]): Point => [x * width / 1000, y * height / 1000]);
        const lengths = points.map(([x, y], i) => Math.hypot(points[(i + 1) % points.length][0] - x, points[(i + 1) % points.length][1] - y));
        const signed = signedDoubleArea(points), winding = Math.sign(signed);
        const spacing = Math.max(radius * 2, Math.max(width, height) / 32, lengths.reduce((a, b) => a + b, 0) / (96 - points.length || 1));
        let moved = false;
        function fit(x: number, y: number, nx: number, ny: number): Point {
            const at = (offset: number) => pixel(x + offset * nx, y + offset * ny);
            if (front[at(0)] > index + 1 || front[at(-2)] > index + 1) return [x, y];
            const outside = at(radius + 2);
            // Only snap against a locally stable exterior. A later part owns the edge in front of us.
            if (front[outside] > index + 1 || contrast(outside, at(radius + 1)) > 16 || contrast(outside, at(radius)) > 20) return [x, y];
            const threshold = data[outside * 4 + 3] ? 12 : 1;
            // Stop at a gap before a separate strand or accessory along the same ray.
            let limit = 0;
            while (limit < radius && contrast(outside, at(limit)) >= threshold) limit++;
            for (let d = Math.min(limit, radius - 1); d >= -radius; d--) {
                const p = at(d);
                if (front[p] > index + 1) break;
                if (contrast(outside, p) < threshold || Math.max(contrast(outside, at(d - 1)), contrast(outside, at(d - 2))) < 36) continue;
                const offset = (p % width + .5 - x) * nx + (Math.floor(p / width) + .5 - y) * ny + .5;
                if (Math.abs(offset) < .25) return [x, y];
                moved = true;
                return [Math.max(0, Math.min(width, x + offset * nx)), Math.max(0, Math.min(height, y + offset * ny))];
            }
            return [x, y];
        }
        const refined: Point[] = [];
        for (let i = 0; i < points.length; i++) {
            const a = points[i], b = points[(i + 1) % points.length], prev = (i + points.length - 1) % points.length;
            const nx = winding * (b[1] - a[1]) / (lengths[i] || 1), ny = -winding * (b[0] - a[0]) / (lengths[i] || 1);
            const vx = nx + winding * (a[1] - points[prev][1]) / (lengths[prev] || 1), vy = ny - winding * (a[0] - points[prev][0]) / (lengths[prev] || 1);
            const norm = Math.hypot(vx, vy) || 1;
            refined.push(fit(a[0], a[1], vx / norm, vy / norm));
            const segments = 1 + Math.floor(lengths[i] / spacing);
            for (let j = 1; j < segments; j++) refined.push(fit(a[0] + (b[0] - a[0]) * j / segments, a[1] + (b[1] - a[1]) * j / segments, nx, ny));
        }
        const ratio = signedDoubleArea(refined) / signed;
        let polygon = part.polygon;
        if (moved && ratio > .5 && ratio < 2 && refined.length <= 96) polygon = refined.map(([x, y]) => [x * 1000 / width, y * 1000 / height]);
        if (transparent) polygon = fitOuterSilhouette(polygon, index + 1, front, image);
        if (polygon !== part.polygon) polygon = sanitizePolygon(polygon);
        return polygon === part.polygon ? part : { ...part, polygon };
    });
}

function hasTransparentBorder(rgba: Uint8ClampedArray, w: number, h: number) {
    let clear = 0;
    for (let x = 0; x < w; x++) { if (!rgba[x * 4 + 3]) clear++; if (!rgba[((h - 1) * w + x) * 4 + 3]) clear++; }
    for (let y = 0; y < h; y++) { if (!rgba[(y * w) * 4 + 3]) clear++; if (!rgba[(y * w + w - 1) * 4 + 3]) clear++; }
    return clear >= (w + h) * 1.5;
}

/** For cutout PNGs, assign connected, unclaimed outline pixels to their closest visible part. */
function claimSilhouette(owner: Uint8Array, rgba: Uint8ClampedArray, w: number, h: number, manual: boolean[] = []) {
    if (!hasTransparentBorder(rgba, w, h)) return;
    const queue = new Int32Array(owner.length);
    let head = 0, tail = 0;
    for (let p = 0; p < owner.length; p++) {
        if (!owner[p] || manual[owner[p]] || !rgba[p * 4 + 3]) continue;
        const x = p % w;
        if ((x > 0 && !owner[p - 1]) || (x + 1 < w && !owner[p + 1]) || (p >= w && !owner[p - w]) || (p + w < owner.length && !owner[p + w])) queue[tail++] = p;
    }
    const claim = (p: number, id: number) => { if (!owner[p] && rgba[p * 4 + 3]) { owner[p] = id; queue[tail++] = p; } };
    while (head < tail) {
        const p = queue[head++], id = owner[p], x = p % w;
        if (x > 0) claim(p - 1, id);
        if (x + 1 < w) claim(p + 1, id);
        if (p >= w) claim(p - w, id);
        if (p + w < owner.length) claim(p + w, id);
    }
}

/** Each visible source pixel has one owner. Only a fully opaque foreground can hide new paint. */
export function cutCharacter(
    width: number,
    height: number,
    rgba: Uint8ClampedArray,
    parts: CharacterPart[],
    groups: PartGroup[],
    legacyFills: string[] = [],
    options?: { jointOverlap?: boolean },
): CutLayer[] {
    if (width * height > MAX_PART_PIXELS || rgba.length !== width * height * 4) throw new Error('请使用 1677 万像素以内的角色图。');
    const groupFor = [0, ...parts.map(p => groups.findIndex(g => g.members.includes(p.id)) + 1)];
    function rasterOwners(polygons: Point[][]) {
        const map = new Uint8Array(width * height);
        polygons.forEach((p, i) => polygonSpans(p, width, height, (y, x, end) => map.fill(i + 1, y * width + x, y * width + end)));
        return map;
    }
    const plan = rasterOwners(parts.map(p => p.polygon));
    const traced = rasterOwners(parts.map((p, i) => p.manualOutline ? p.polygon : tracePartEdge(p.polygon, i + 1, plan, rgba, width, height)));
    const manual = [false, ...parts.map(p => !!p.manualOutline)];
    claimSilhouette(traced, rgba, width, height, manual);
    const owner = resolveEdgePixels(traced, rgba, width, height, manual);
    function visitHidden(map: Uint8Array, visit: (group: number, x: number, y: number) => void) {
        parts.forEach((part, i) => {
            const group = groupFor[i + 1];
            if (!groups[group - 1].enabled) return;
            polygonSpans(part.occlusionPolygon ?? part.polygon, width, height, (y, left, end) => {
                for (let x = left; x < end; x++) {
                    const p = y * width + x, front = groupFor[map[p]];
                    if (map[p] > i + 1 && front !== group && (front > group || !groups[front - 1].enabled) && rgba[p * 4 + 3] === 255) visit(group, x, y);
                }
            });
        });
    }
    type JointCircle = { group: number; cx: number; cy: number; r: number };
    function computeJointCaps(map: Uint8Array, visibleBoxes: { left: number; right: number; top: number; bottom: number }[]): JointCircle[] {
        if (!options?.jointOverlap) return [];
        const circles: JointCircle[] = [];
        parts.forEach((part, i) => {
            if (!part.parent) return;
            const group = groupFor[i + 1];
            if (!group || !groups[group - 1].enabled) return;
            const b = visibleBoxes[group];
            if (b.right < b.left) return;
            const cx = Math.round(part.pivot[0] * width / 1000);
            const cy = Math.round(part.pivot[1] * height / 1000);
            const shortSide = Math.min(b.right - b.left + 1, b.bottom - b.top + 1);
            const r = Math.max(8, Math.min(56, Math.round(shortSide * 0.30)));
            // Keep joint caps anchored to the part's visible area so we never create disconnected islands.
            const clampX = Math.max(b.left, Math.min(b.right, cx));
            const clampY = Math.max(b.top, Math.min(b.bottom, cy));
            if (Math.hypot(cx - clampX, cy - clampY) > r * 1.15) return;
            // Ensure at least one visible pixel of this group is inside the joint cap.
            let touches = false;
            const y0 = Math.max(0, cy - r), y1 = Math.min(height - 1, cy + r);
            const x0 = Math.max(0, cx - r), x1 = Math.min(width - 1, cx + r);
            for (let y = y0; y <= y1 && !touches; y++) {
                for (let x = x0; x <= x1; x++) {
                    if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
                    const p = y * width + x;
                    if (groupFor[map[p]] === group && rgba[p * 4 + 3] >= 128) { touches = true; break; }
                }
            }
            if (touches) circles.push({ group, cx, cy, r });
        });
        return circles;
    }
    function visitJointCaps(map: Uint8Array, circles: JointCircle[], visit: (group: number, x: number, y: number) => void) {
        for (const { group, cx, cy, r } of circles) {
            const y0 = Math.max(0, cy - r), y1 = Math.min(height - 1, cy + r);
            const x0 = Math.max(0, cx - r), x1 = Math.min(width - 1, cx + r);
            const r2 = r * r;
            for (let y = y0; y <= y1; y++) {
                for (let x = x0; x <= x1; x++) {
                    if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r2) continue;
                    const p = y * width + x;
                    // Mark pixels owned by another opaque part (i.e. parent/neighbor body) as joint-overlap fill region.
                    if (groupFor[map[p]] !== group && rgba[p * 4 + 3] >= 200) visit(group, x, y);
                }
            }
        }
    }
    function measure(map: Uint8Array, includeJoints = false) {
        const boxes = Array.from({ length: groups.length + 1 }, () => ({ left: width, right: -1, top: height, bottom: -1 }));
        const include = (i: number, x: number, y: number) => {
            const b = boxes[i]; b.left = Math.min(b.left, x); b.right = Math.max(b.right, x); b.top = Math.min(b.top, y); b.bottom = Math.max(b.bottom, y);
        };
        for (let p = 0; p < map.length; p++) if (rgba[p * 4 + 3]) include(groupFor[map[p]], p % width, Math.floor(p / width));
        const circles = includeJoints ? computeJointCaps(map, boxes) : [];
        visitHidden(map, include);
        if (circles.length) visitJointCaps(map, circles, include);
        return { boxes, circles };
    }
    let totalPixels = 0;
    const { boxes, circles } = measure(owner, true);
    const layers = boxes.map((b, i): CutLayer | null => {
        if ((i && !groups[i - 1].enabled) || b.right < b.left) return null;
        const w = b.right - b.left + 1, h = b.bottom - b.top + 1;
        totalPixels += w * h;
        if (totalPixels > MAX_PART_PIXELS * 3) throw new Error('重叠部件的像素过多，请减少部件或缩小原图。');
        return { id: i ? groups[i - 1].id : REMAINDER, x: b.left, y: b.top, width: w, height: h, rgba: new Uint8ClampedArray(w * h * 4), hidden: new Uint8Array(w * h), missing: 0 };
    });
    for (let p = 0; p < owner.length; p++) {
        const layer = layers[groupFor[owner[p]]];
        if (!layer || !rgba[p * 4 + 3]) continue;
        const dst = ((Math.floor(p / width) - layer.y) * layer.width + p % width - layer.x) * 4;
        for (let c = 0; c < 4; c++) layer.rgba[dst + c] = rgba[p * 4 + c];
    }
    visitHidden(owner, (group, x, y) => {
        const layer = layers[group]!, p = (y - layer.y) * layer.width + x - layer.x;
        if (!layer.hidden[p]) { layer.hidden[p] = 1; layer.missing++; }
    });
    if (circles.length) {
        visitJointCaps(owner, circles, (group, x, y) => {
            const layer = layers[group]!, p = (y - layer.y) * layer.width + x - layer.x;
            if (!layer.hidden[p]) { layer.hidden[p] = 1; layer.missing++; layer.jointOverlap = true; }
        });
    }
    // Older saves are full crops without placement metadata. Recover only paint that was hidden in both cuts.
    if (legacyFills.length) {
        const oldPlan = parts.some(p => p.occlusionPolygon) ? rasterOwners(parts.map(p => p.occlusionPolygon ?? p.polygon)) : plan;
        claimSilhouette(oldPlan, rgba, width, height);
        const { boxes: oldBoxes } = measure(oldPlan, false);
        layers.forEach((layer, i) => {
            if (!layer || !legacyFills.includes(layer.id)) return;
            const b = oldBoxes[i];
            layer.legacy = { x: b.left, y: b.top, width: b.right - b.left + 1, height: b.bottom - b.top + 1, overlap: new Uint8Array(layer.hidden.length) };
        });
        visitHidden(oldPlan, (group, x, y) => {
            const layer = layers[group];
            if (!layer?.legacy || x < layer.x || y < layer.y || x >= layer.x + layer.width || y >= layer.y + layer.height) return;
            const p = (y - layer.y) * layer.width + x - layer.x;
            layer.legacy.overlap[p] = layer.hidden[p];
        });
    }
    for (const g of groups.filter(g => g.enabled)) {
        if (!layers.some(l => l?.id === g.id && l.rgba.some((v, i) => i % 4 === 3 && v > 0))) throw new Error(`「${g.name}」没有可见像素，请取消勾选、合并或重新识别。`);
    }
    return layers.filter((l): l is CutLayer => !!l);
}

/** Use current source pixels for visible edges and saved paint only for the shared occluded area. */
export function restorePartFill(cut: CutLayer, saved: Uint8ClampedArray, placement: Bounds & { overlap?: Uint8Array } = cut): Uint8ClampedArray {
    if (saved.length !== placement.width * placement.height * 4) throw new Error('已保存的补图尺寸不一致，请重补这一件。');
    const pixels = cut.rgba.slice(), overlap = placement.overlap, bridge = overlap && new Uint8Array(cut.hidden.length);
    let gaps = 0;
    for (let p = 0; p < cut.hidden.length; p++) if (cut.hidden[p]) {
        const x = cut.x + p % cut.width - placement.x, y = cut.y + Math.floor(p / cut.width) - placement.y;
        if (x < 0 || y < 0 || x >= placement.width || y >= placement.height) continue;
        const i = (y * placement.width + x) * 4;
        if (!saved[i + 3]) continue;
        if (bridge && !overlap[p]) { bridge[p] = 1; gaps++; }
        else pixels.set(saved.subarray(i, i + 4), p * 4);
    }
    if (bridge && gaps) {
        // The new cut can expose a strip between two segments of old underpaint. Continue only this
        // previously occupied strip, from trusted colors on this part, without reusing a neighbor's old visible pixels.
        const queue = new Int32Array(bridge.length), pending = bridge;
        for (const matchColor of [true, false]) {
            if (!gaps) break;
            let head = 0, tail = 0;
            for (let p = 0; p < pending.length; p++) if (pixels[p * 4 + 3]) queue[tail++] = p;
            function extend(p: number, from: number) {
                if (!pending[p]) return;
                const source = from * 4;
                if (matchColor) {
                    const x = cut.x + p % cut.width - placement.x, y = cut.y + Math.floor(p / cut.width) - placement.y;
                    const i = (y * placement.width + x) * 4;
                    if (Math.max(Math.abs(saved[i] - pixels[source]), Math.abs(saved[i + 1] - pixels[source + 1]), Math.abs(saved[i + 2] - pixels[source + 2])) > 18) return;
                    pixels.set(saved.subarray(i, i + 4), p * 4);
                } else pixels.set(pixels.subarray(source, source + 4), p * 4);
                pending[p] = 0; gaps--; queue[tail++] = p;
            }
            while (head < tail) {
                const p = queue[head++], x = p % cut.width;
                if (x) extend(p - 1, p);
                if (x + 1 < cut.width) extend(p + 1, p);
                if (p >= cut.width) extend(p - cut.width, p);
                if (p + cut.width < pending.length) extend(p + cut.width, p);
            }
        }
    }
    return pixels;
}

export function alphaBounds(rgba: Uint8ClampedArray, width: number, height: number): Bounds {
    let left = width, right = -1, top = height, bottom = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (rgba[(y * width + x) * 4 + 3]) {
        left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    if (right < left) throw new Error('部件没有可见像素。');
    return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

