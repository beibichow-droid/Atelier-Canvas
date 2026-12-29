import { button, choice, color, group, input, range, shapes, toggle } from './fields';
import { dotBrush } from './brush';
import { clamp, ease, inPolygon, mix, polar, polygon, rad, TAU } from './math';
import type { PatternEnvironment, PatternGenerator, PatternState, Point } from './types';

function polygonDistance(p: Point, vertices: Point[]) {
    let distance = Infinity;
    vertices.forEach((a, i) => {
        const b = vertices[(i + 1) % vertices.length], dx = b.x - a.x, dy = b.y - a.y;
        const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1));
        distance = Math.min(distance, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
    });
    return distance * (inPolygon(p, vertices) ? -1 : 1);
}
function imageAlpha(s: PatternState, x: number, y: number) {
    const image = s.__outlineImageImg as HTMLImageElement | undefined;
    if (!image) return 0;
    if (s.__sample?.image !== image) {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(image, 0, 0, 256, 256); s.__sample = { image, data: ctx.getImageData(0, 0, 256, 256).data };
    }
    const scale = 1024 * s.imageScale / 100 / Math.max(image.naturalWidth, image.naturalHeight);
    const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
    const col = Math.floor((x / width + .5) * 256), row = Math.floor((y / height + .5) * 256);
    return col < 0 || row < 0 || col > 255 || row > 255 ? 0 : s.__sample.data[(row * 256 + col) * 4 + 3] / 255;
}
function mask(s: PatternState, x: number, y: number): number {
    let distance = -1024;
    if (s.maskShape === 'circle') distance = Math.hypot(x, y) - s.maskRadius;
    if (s.maskShape === 'rect') {
        const corner = Math.min(s.rectRadius, s.rectWidth / 2, s.rectHeight / 2), qx = Math.abs(x) - s.rectWidth / 2 + corner, qy = Math.abs(y) - s.rectHeight / 2 + corner;
        distance = Math.hypot(Math.max(0, qx), Math.max(0, qy)) + Math.min(0, Math.max(qx, qy)) - corner;
    }
    if (s.maskShape === 'polygon') { const corner = Math.min(s.polyCornerRadius, s.polyRadius * .8); distance = polygonDistance({ x, y }, polygon(0, 0, s.polyRadius - corner, s.polySides, rad(s.polyAngle - 90))) - corner; }
    if (s.maskShape === 'star') distance = polygonDistance({ x, y }, Array.from({ length: s.starPoints * 2 }, (_, i) => polar(0, 0, i % 2 ? s.starInner : s.starOuter, rad(s.starAngle - 90) + i * Math.PI / s.starPoints)));
    if (s.maskShape === 'heart') {
        const nx = x / (s.heartSize * 18), ny = -y / (s.heartSize * 18);
        distance = ((nx * nx + ny * ny - 1) ** 3 - nx * nx * ny ** 3) * s.heartSize * 10;
    }
    if (s.maskShape === 'image') { const alpha = imageAlpha(s, x, y); return s.maskInvert ? 1 - alpha : alpha; }
    if (s.maskInvert) distance = -distance;
    return s.edgeZero ? clamp(-distance / Math.max(1, s.spacing)) : distance <= 0 ? 1 : 0;
}
function edit(s: PatternState, e: PatternEnvironment, p: Point, moving: boolean) {
    const mode = e.mode;
    if (mode === 'erase' || mode === 'paint') {
        const brush = dotBrush(s, p), rowHeight = s.spacing * (s.pattern === 'hex' ? Math.sqrt(3) / 2 : 1);
        const minRow = Math.max(0, Math.ceil((Math.min(brush.from.y, p.y) - brush.radius) / rowHeight));
        const maxRow = Math.min(Math.floor(e.height / rowHeight), Math.floor((Math.max(brush.from.y, p.y) + brush.radius) / rowHeight));
        let changed = false;
        for (let row = minRow; row <= maxRow; row++) {
            const offset = s.pattern === 'hex' && row % 2 ? s.spacing / 2 : 0;
            const minCol = Math.max(0, Math.ceil((Math.min(brush.from.x, p.x) - brush.radius - offset) / s.spacing));
            const maxCol = Math.min(Math.floor((e.width - offset) / s.spacing), Math.floor((Math.max(brush.from.x, p.x) + brush.radius - offset) / s.spacing));
            for (let col = minCol; col <= maxCol; col++) {
                if (!brush.contains(col * s.spacing + offset, row * rowHeight)) continue;
                const key = `${row}_${col}`;
                if (s.__hidden.has(key) === (mode === 'erase')) continue;
                if (mode === 'erase') s.__hidden.add(key); else s.__hidden.delete(key);
                changed = true;
            }
        }
        return changed;
    }
    const row = Math.round(p.y / (s.spacing * (s.pattern === 'hex' ? Math.sqrt(3) / 2 : 1)));
    const col = Math.round((p.x - (s.pattern === 'hex' && row % 2 ? s.spacing / 2 : 0)) / s.spacing), key = `${row}_${col}`;
    if (moving && s.__lastEdited === key) return false;
    s.__lastEdited = key;
    if (s.__hidden.has(key)) s.__hidden.delete(key); else s.__hidden.add(key);
    return true;
}
export const halftone: PatternGenerator = {
    meta: { id: 'halftone-dots', label: '半调波点', designSize: { width: 1024, height: 1024 }, background: '#e9e3d8' },
    groups: [
        group('波点', range('spacing', '波点间距', 10, 150), range('maxRadius', '最大半径', 4, 100), range('minRadius', '最小半径', 0, 30), color('dotColor', '波点颜色'), choice('shape', '波点形状', shapes), input('dotShapeImage', '自定义波点图片', 'image')),
        group('渐变', choice('gradientType', '渐变类型', [['linear', '单向'], ['radial', '中心放射']]), choice('pattern', '排列模式', [['grid', '网格'], ['hex', '蜂窝交错']]), choice('ease', '渐变曲线', [['linear', '线性'], ['exp', '指数'], ['sin', '柔和']]), range('angle', '渐变角度', 0, 360), toggle('reverse', '反向渐变')),
        group('轮廓遮罩', choice('maskShape', '整体轮廓', [['full', '全画布'], ['circle', '圆形'], ['rect', '圆角矩形'], ['polygon', '多边形'], ['star', '星形'], ['heart', '心形'], ['image', '图片轮廓']]), input('outlineImage', '轮廓图片', 'image'), range('imageScale', '图片缩放', 10, 150), range('maskRadius', '圆形半径', 50, 1000), range('rectWidth', '矩形宽度', 100, 2000), range('rectHeight', '矩形高度', 100, 2000), range('rectRadius', '矩形圆角', 0, 1000), range('polySides', '多边形边数', 3, 12), range('polyRadius', '多边形半径', 50, 1000), range('polyCornerRadius', '多边形圆角', 0, 1000), range('polyAngle', '多边形旋转', 0, 360), range('starPoints', '星形角数', 3, 12), range('starOuter', '星形外半径', 50, 1000), range('starInner', '星形内半径', 10, 1000), range('starAngle', '星形旋转', 0, 360), range('heartSize', '心形尺寸', 5, 64), toggle('maskInvert', '反转遮罩'), toggle('edgeZero', '柔化边缘'), button('randomize', '随机波点')),
    ],
    defaults: () => ({ spacing: 26, maxRadius: 10, minRadius: 1, angle: 135, reverse: false, dotColor: '#465b60', shape: 'circle', pattern: 'hex', ease: 'sin', gradientType: 'radial', maskShape: 'circle', imageScale: 80, maskRadius: 390, rectWidth: 700, rectHeight: 640, rectRadius: 90, polySides: 6, polyRadius: 380, polyCornerRadius: 20, polyAngle: 30, starPoints: 5, starOuter: 390, starInner: 180, starAngle: 0, heartSize: 22, maskInvert: false, edgeZero: true, dotShapeImage: '', outlineImage: '' }),
    init(s) { if (!(s.__hidden instanceof Set)) s.__hidden = new Set(); },
    render(d, s, e) {
        const rowHeight = s.spacing * (s.pattern === 'hex' ? Math.sqrt(3) / 2 : 1), angle = rad(s.angle);
        const image = s.__dotShapeImageImg as HTMLImageElement | undefined;
        for (let row = 0; row <= Math.ceil(e.height / rowHeight); row++) for (let col = 0; col <= Math.ceil(e.width / s.spacing); col++) {
            if (s.__hidden.has(`${row}_${col}`)) continue;
            const x = col * s.spacing + (s.pattern === 'hex' && row % 2 ? s.spacing / 2 : 0), y = row * rowHeight, mx = x - e.cx, my = y - e.cy;
            let t = s.gradientType === 'radial' ? 1 - Math.hypot(mx, my) / (e.width / 2) : .5 + (mx * Math.cos(angle) + my * Math.sin(angle)) / e.width;
            t = ease(clamp(s.reverse ? 1 - t : t), s.ease);
            const radius = mix(s.minRadius, s.maxRadius, t) * mask(s, mx, my);
            if (radius < .1) continue;
            if (image) { const scale = radius * 2 / Math.max(image.naturalWidth, image.naturalHeight); const w = image.naturalWidth * scale, h = image.naturalHeight * scale; d.image(image, x - w / 2, y - h / 2, w, h); }
            else d.dot(x, y, radius, s.shape, { fill: s.dotColor });
        }
    },
    onClick: (s, e, p) => edit(s, e, p, false),
    onDrag: (s, e, p) => edit(s, e, p, true),
    onDragEnd(s) { delete s.__lastEdited; delete s.__brushPoint; },
    randomize(s) { s.angle = Math.floor(Math.random() * 360); s.spacing = 18 + Math.floor(Math.random() * 34); s.__hidden = new Set(); },
};
