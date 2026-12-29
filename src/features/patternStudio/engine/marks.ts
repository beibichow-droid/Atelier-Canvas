import { button, choice, color, group, range, toggle } from './fields';
import { clamp, fmt, rad, rngFrom, TAU } from './math';
import type { PatternGenerator, PatternState } from './types';

const board = { width: 2000, height: 2000 };
type Local = { x: number; y: number };
type Piece = { at: Local } | { arc: { cx: number; cy: number; r: number; a0: number; a1: number } };
type Stamp = { dx: number; dy: number; rot: number; flip: boolean; w: number; h: number; pieces: Piece[] };
const num = (value: unknown, fallback: number) => Number.isFinite(Number(value)) ? Number(value) : fallback;

function fillet(points: Local[], radius: number): Piece[] {
    if (radius <= 0 || points.length < 3) return points.map(at => ({ at }));
    let area = 0;
    for (let i = 0; i < points.length; i++) area += points[i].x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * points[i].y;
    const winding = area > 0 ? -1 : 1;
    const pieces: Piece[] = [];
    for (let i = 0; i < points.length; i++) {
        const prev = points[(i - 1 + points.length) % points.length], cur = points[i], next = points[(i + 1) % points.length];
        const inbound = { x: prev.x - cur.x, y: prev.y - cur.y }, outbound = { x: next.x - cur.x, y: next.y - cur.y };
        const inLen = Math.hypot(inbound.x, inbound.y) || 1, outLen = Math.hypot(outbound.x, outbound.y) || 1;
        const convex = Math.sign(inbound.x * outbound.y - inbound.y * outbound.x) === winding;
        const allowance = convex ? radius : Math.floor(radius / 2);
        const cosine = clamp((inbound.x * outbound.x + inbound.y * outbound.y) / (inLen * outLen), -1, 1);
        const half = Math.acos(cosine) / 2, tangent = Math.tan(half);
        if (!(allowance > 0) || !Number.isFinite(tangent) || Math.abs(tangent) < 1e-6) { pieces.push({ at: cur }); continue; }
        const reach = Math.min(allowance / tangent, inLen / 2, outLen / 2), used = reach * tangent;
        const enter = { x: cur.x + inbound.x / inLen * reach, y: cur.y + inbound.y / inLen * reach };
        const exit = { x: cur.x + outbound.x / outLen * reach, y: cur.y + outbound.y / outLen * reach };
        const bisector = { x: inbound.x / inLen + outbound.x / outLen, y: inbound.y / inLen + outbound.y / outLen };
        const bisectorLen = Math.hypot(bisector.x, bisector.y) || 1;
        const center = { x: cur.x + bisector.x / bisectorLen * (reach / Math.cos(half)), y: cur.y + bisector.y / bisectorLen * (reach / Math.cos(half)) };
        if (!(used > 1e-3) || !Number.isFinite(center.x)) { pieces.push({ at: cur }); continue; }
        pieces.push({ at: enter }, { arc: { cx: center.x, cy: center.y, r: used, a0: Math.atan2(enter.y - center.y, enter.x - center.x), a1: Math.atan2(exit.y - center.y, exit.x - center.x) } });
    }
    return pieces;
}
function arrow(size: number, thickness: number, shorten: number): Local[] {
    const shaft = Math.min(thickness, size * .45), nose = shaft / Math.SQRT2, cut = Math.max(0, Math.min(Math.round(shorten), size - nose - shaft));
    return [[0, 0], [shaft, 0], [shaft, size - nose - shaft], [size - cut - nose, cut], [size - cut, cut], [size - cut, cut + nose], [shaft + nose, size - shaft], [size, size - shaft], [size, size], [0, size]].map(([x, y]) => ({ x, y }));
}
function slant(height: number, thickness: number, angle: number): { points: Local[]; w: number; h: number } {
    const shift = height * Math.tan(rad(angle));
    return { points: [[shift, 0], [shift + thickness, 0], [thickness, height], [0, height]].map(([x, y]) => ({ x, y })), w: shift + thickness, h: height };
}
function chevron(height: number, thickness: number, angle: number) {
    const shift = (height / 2) * Math.tan(rad(angle));
    return { points: [[0, height / 2], [shift, 0], [shift + thickness, 0], [thickness, height / 2], [shift + thickness, height], [shift, height]].map(([x, y]) => ({ x, y })), w: shift + thickness, h: height };
}
function bracket(variant: string, width: number, height: number, thickness: number) {
    const span = variant === 'cornerSquare' ? height : width;
    const arm = Math.min(thickness, span, variant === 'square' ? height / 2 : height);
    const points = variant === 'square'
        ? [[0, 0], [span, 0], [span, arm], [arm, arm], [arm, height - arm], [span, height - arm], [span, height], [0, height]]
        : [[0, 0], [span, 0], [span, arm], [arm, arm], [arm, height], [0, height]];
    return { points: points.map(([x, y]) => ({ x, y })), w: span, h: height };
}
function crossBar(size: number, gap: number, thickness: number) {
    const open = clamp(gap, 0, size), length = (size - open) / 2, cut = Math.min(thickness * Math.SQRT2, length);
    return { points: [[0, 0], [cut, 0], [length, length - cut], [length, length], [length - cut, length], [0, cut]].map(([x, y]) => ({ x, y })), w: length, h: length };
}
function plusArm(size: number, gap: number, thickness: number) {
    const open = clamp(gap, 0, size), length = (size - open) / 2, width = Math.min(thickness, size);
    return { points: [[0, 0], [width, 0], [width, length], [0, length]].map(([x, y]) => ({ x, y })), w: width, h: length };
}
function star(size: number, radius: number): Piece[] {
    const curve = clamp(radius, 1, size / 2), turn = Math.PI / 2;
    return [
        { at: { x: curve, y: 0 } }, { at: { x: size - curve, y: 0 } },
        { arc: { cx: size, cy: 0, r: curve, a0: Math.PI, a1: turn } }, { at: { x: size, y: size - curve } },
        { arc: { cx: size, cy: size, r: curve, a0: -turn, a1: -Math.PI } }, { at: { x: curve, y: size } },
        { arc: { cx: 0, cy: size, r: curve, a0: 0, a1: -turn } }, { at: { x: 0, y: curve } },
        { arc: { cx: 0, cy: 0, r: curve, a0: turn, a1: 0 } },
    ];
}
function barWidth(s: PatternState, index: number) {
    if (!s.randThickness) return num(s.slantThickness, 28);
    const lo = Math.min(num(s.randMin, 8), num(s.randMax, 40)), hi = Math.max(num(s.randMin, 8), num(s.randMax, 40));
    return lo + (hi - lo) * rngFrom(`motif:${s.randSeed}:${index}`)();
}
function place(dx: number, dy: number, rot: number, flip: boolean, w: number, h: number, pieces: Piece[]): Stamp {
    return { dx, dy, rot, flip, w, h, pieces };
}
function motifStamps(s: PatternState): Stamp[] {
    const shape = s.shape;
    if (shape === 'cross') {
        const geo = crossBar(num(s.crossSize, 280), num(s.crossGap, 16), num(s.crossThickness, 14));
        const offset = (num(s.crossSize, 280) - geo.w) / 2, pieces = fillet(geo.points, 0);
        return [[-offset, -offset, 0, false], [offset, -offset, 0, true], [-offset, offset, 180, true], [offset, offset, 180, false]]
            .map(([dx, dy, rot, flip]) => place(Number(dx), Number(dy), Number(rot), Boolean(flip), geo.w, geo.h, pieces));
    }
    if (shape === 'plus') {
        const geo = plusArm(num(s.plusSize, 360), num(s.plusGap, 48), num(s.plusThickness, 48));
        const orbit = (num(s.plusSize, 360) + clamp(num(s.plusGap, 48), 0, num(s.plusSize, 360))) / 4;
        const pieces = fillet(geo.points, num(s.plusRadius, 16));
        return [[0, -orbit, 0], [0, orbit, 0], [-orbit, 0, 90], [orbit, 0, 90]].map(([dx, dy, rot]) => place(dx, dy, rot, false, geo.w, geo.h, pieces));
    }
    if (shape === 'star4') {
        const size = num(s.star4Size, 280);
        return [place(0, 0, 0, false, size, size, star(size, num(s.star4Radius, 90)))];
    }
    if (shape === 'bracket') {
        const geo = bracket(s.variant, num(s.width, 72), num(s.brHeight, 220), num(s.brThickness, 28));
        const pieces = fillet(geo.points, 0), hx = (geo.w + num(s.hGap, 48)) / 2, hy = (geo.h + num(s.vGap, 48)) / 2;
        if (!s.symmetric) return [place(0, 0, 0, false, geo.w, geo.h, pieces)];
        if (s.variant === 'square') return [place(-hx, 0, 0, false, geo.w, geo.h, pieces), place(hx, 0, 0, true, geo.w, geo.h, pieces)];
        if (s.variant === 'corner') return [place(-hx, -hy, 0, false, geo.w, geo.h, pieces), place(hx, hy, 180, false, geo.w, geo.h, pieces)];
        return [place(-hx, -hy, 0, false, geo.w, geo.h, pieces), place(hx, -hy, 0, true, geo.w, geo.h, pieces), place(-hx, hy, 180, true, geo.w, geo.h, pieces), place(hx, hy, 180, false, geo.w, geo.h, pieces)];
    }
    if (shape === 'slant' || shape === 'arrow2') {
        const count = clamp(Math.round(num(s.repeat, 8)), 1, 30), gap = num(s.slantGap, 18);
        const widths: number[] = [], left: number[] = [];
        let cursor = 0;
        for (let i = 0; i < count; i++) { widths.push(barWidth(s, i)); left.push(cursor); cursor += widths[i] + gap; }
        const lean = (shape === 'arrow2' ? num(s.height, 160) / 2 : num(s.height, 160)) * Math.tan(rad(num(s.angle, 28)));
        const total = left[count - 1] + widths[count - 1] + lean;
        return widths.map((thickness, index) => {
            const geo = shape === 'arrow2' ? chevron(num(s.height, 160), thickness, num(s.angle, 28)) : slant(num(s.height, 160), thickness, num(s.angle, 28));
            return place(left[index] + (thickness + lean) / 2 - total / 2, 0, 0, false, geo.w, geo.h, fillet(geo.points, num(s.slantRadius, 4)));
        });
    }
    const size = num(s.size, 180);
    const pieces = fillet(arrow(size, num(s.thickness, 32), num(s.shaftShorten, 0)), num(s.cornerRadius, 6));
    if (s.layout === 'single') return [place(0, 0, 0, false, size, size, pieces)];
    const gx = (size + num(s.gap, 36)) / 2, gy = gx;
    const slots = s.layout === 'cycle' ? [[gx, -gy, -90], [gx, gy, 0], [-gx, gy, 90], [-gx, -gy, 180]]
        : s.layout === 'diverge' ? [[-gx, -gy, 90], [gx, -gy, 180], [-gx, gy, 0], [gx, gy, 270]]
            : [[-gx, -gy, 270], [gx, -gy, 0], [-gx, gy, 180], [gx, gy, 90]];
    return slots.map(([dx, dy, rot]) => place(dx, dy, rot, false, size, size, pieces));
}
function trace(stamp: Stamp, ox: number, oy: number) {
    const turn = rad(stamp.rot), cosine = Math.cos(turn), sine = Math.sin(turn), mirror = stamp.flip ? -1 : 1;
    const a = cosine * mirror, b = sine * mirror, c = -sine, d = cosine;
    const e = ox + stamp.dx + a * (-stamp.w / 2) + c * (-stamp.h / 2);
    const f = oy + stamp.dy + b * (-stamp.w / 2) + d * (-stamp.h / 2);
    const map = (x: number, y: number) => ({ x: a * x + c * y + e, y: b * x + d * y + f });
    let path = '', open = false;
    const draw = (point: Local) => { path += `${open ? 'L' : 'M'}${fmt(point.x)} ${fmt(point.y)}`; open = true; };
    for (const piece of stamp.pieces) {
        if ('at' in piece) draw(map(piece.at.x, piece.at.y));
        else {
            let sweep = piece.arc.a1 - piece.arc.a0;
            while (sweep > Math.PI) sweep -= TAU;
            while (sweep < -Math.PI) sweep += TAU;
            const steps = Math.max(2, Math.ceil(Math.abs(sweep) / rad(8)));
            for (let i = open ? 1 : 0; i <= steps; i++) {
                const angle = piece.arc.a0 + sweep * i / steps;
                draw(map(piece.arc.cx + piece.arc.r * Math.cos(angle), piece.arc.cy + piece.arc.r * Math.sin(angle)));
            }
        }
    }
    return path ? path + 'Z' : '';
}
function spanOf(stamps: Stamp[], stroke: number) {
    const pad = stroke > 0 ? stroke / 2 : 0;
    let reach = 0;
    for (const stamp of stamps) {
        const turn = rad(stamp.rot), cosine = Math.abs(Math.cos(turn)), sine = Math.abs(Math.sin(turn));
        const hx = stamp.w / 2 * cosine + stamp.h / 2 * sine + pad, hy = stamp.w / 2 * sine + stamp.h / 2 * cosine + pad;
        reach = Math.max(reach, Math.abs(stamp.dx) + hx, Math.abs(stamp.dy) + hy);
    }
    return Math.max(1, Math.ceil(reach * 2));
}

export const motif: PatternGenerator = {
    meta: { id: 'normal-shape', label: '常见图形', designSize: board, background: '#171b1f' },
    groups: [
        group('图形', choice('shape', '图形', [['arrow', '箭头'], ['slant', '斜杆'], ['arrow2', '双箭头'], ['bracket', '括号'], ['cross', '交叉'], ['plus', '加号'], ['star4', '四角星']]), color('fillColor', '填充颜色'), range('strokeWidth', '描边', 0, 20, 1), color('strokeColor', '描边颜色'), toggle('tile', '铺满画布'), range('tileGap', '重复间距', 0, 240, 2)),
        group('箭头', range('size', '箭头尺寸', 40, 800), choice('layout', '排列模式', [['single', '单枚'], ['diverge', '发散'], ['focus', '聚焦'], ['cycle', '循环']]), range('gap', '间距', 0, 400, 2), range('thickness', '粗细', 8, 240), range('cornerRadius', '圆角', 0, 80), range('shaftShorten', '箭头缩短', 0, 400)),
        group('斜杆与括号', range('angle', '倾斜角度', 0, 80, 1, '°'), range('height', '高度', 8, 500), range('slantThickness', '斜杆粗细', 4, 200), range('slantRadius', '斜杆圆角', 0, 80), range('slantGap', '水平间距', 0, 200, 2), range('repeat', '重复次数', 1, 24), toggle('randThickness', '随机粗细'), range('randMin', '随机下限', 4, 200), range('randMax', '随机上限', 4, 200), range('randSeed', '随机种子', 1, 999999), choice('variant', '括号样式', [['square', '方括号'], ['corner', '直角括号'], ['cornerSquare', '直角角标']]), range('brThickness', '括号粗细', 4, 200), range('brHeight', '括号高度', 20, 800), range('width', '括号宽度', 8, 400), toggle('symmetric', '对称'), range('hGap', '水平间距', 0, 400, 2), range('vGap', '垂直间距', -300, 400, 2), toggle('clip', '裁切斜杆'), range('clipInset', '裁切收缩', 0, 200, 2)),
        group('符号', range('crossSize', '交叉尺寸', 40, 800), range('crossThickness', '交叉粗细', 2, 160), range('crossGap', '交叉间距', 0, 300, 2), range('plusSize', '加号尺寸', 40, 800), range('plusThickness', '加号粗细', 2, 240), range('plusGap', '加号间距', 0, 400, 2), range('plusRadius', '加号圆角', 0, 80), range('star4Size', '四角星尺寸', 40, 800), range('star4Radius', '切圆半径', 1, 400), button('randomize', '换一种排列')),
    ],
    defaults: () => ({ shape: 'arrow', fillColor: '#e7e0d4', strokeWidth: 0, strokeColor: '#1c1f22', tile: true, tileGap: 28, size: 180, layout: 'cycle', gap: 36, thickness: 32, cornerRadius: 6, shaftShorten: 0, angle: 28, height: 160, slantThickness: 24, slantRadius: 4, slantGap: 18, repeat: 8, randThickness: false, randMin: 10, randMax: 42, randSeed: 3, clip: false, clipInset: 0, variant: 'square', brThickness: 28, brHeight: 220, width: 72, symmetric: true, hGap: 48, vGap: 36, crossSize: 280, crossThickness: 14, crossGap: 16, plusSize: 360, plusThickness: 48, plusGap: 48, plusRadius: 16, star4Size: 280, star4Radius: 90 }),
    render(d, s, e) {
        const stamps = motifStamps(s);
        if (!stamps.length) return;
        const stroke = clamp(num(s.strokeWidth, 0), 0, 20);
        const style = { fill: s.fillColor, stroke: stroke > 0 ? s.strokeColor : undefined, width: stroke };
        const slanted = s.shape === 'slant' || s.shape === 'arrow2';
        let clip: { x: number; y: number; w: number; h: number } | null = null;
        if (slanted && s.clip) {
            const lean = (s.shape === 'arrow2' ? num(s.height, 160) / 2 : num(s.height, 160)) * Math.tan(rad(num(s.angle, 28)));
            const widths = stamps.map((_, index) => barWidth(s, index));
            let total = lean;
            widths.forEach(width => { total += width + num(s.slantGap, 18); });
            total -= num(s.slantGap, 18);
            const inset = lean + num(s.clipInset, 0);
            if (inset * 2 < total) clip = { x: -total / 2 + inset, y: -num(s.height, 160) / 2, w: total - inset * 2, h: num(s.height, 160) };
        }
        const gap = slanted ? num(s.slantGap, 18) : s.shape === 'cross' ? num(s.crossGap, 16) : s.shape === 'plus' ? num(s.plusGap, 48) : num(s.gap, 36);
        let cell = Math.max(1, spanOf(stamps, stroke) + gap + num(s.tileGap, 0));
        let cols = s.tile ? Math.ceil(e.width / cell) : 1, rows = s.tile ? Math.ceil(e.height / cell) : 1;
        while (s.tile && cols * rows * stamps.length > 2400 && cell < 1e6) { cell *= 1.25; cols = Math.ceil(e.width / cell); rows = Math.ceil(e.height / cell); }
        for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
            const ox = e.cx + (col - (cols - 1) / 2) * cell, oy = e.cy + (row - (rows - 1) / 2) * cell;
            const crop = clip ? `M${fmt(ox + clip.x)} ${fmt(oy + clip.y)}h${fmt(clip.w)}v${fmt(clip.h)}h${fmt(-clip.w)}Z` : undefined;
            for (const stamp of stamps) d.path(trace(stamp, ox, oy), crop ? { ...style, clip: crop } : style);
        }
    },
    randomize(s) {
        s.layout = ['single', 'diverge', 'focus', 'cycle'][Math.floor(Math.random() * 4)];
        s.shape = ['arrow', 'slant', 'arrow2', 'bracket', 'cross', 'plus', 'star4'][Math.floor(Math.random() * 7)];
        s.randSeed = 1 + Math.floor(Math.random() * 999999);
    },
};
