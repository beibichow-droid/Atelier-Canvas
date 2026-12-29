import { button, choice, color, group, input, range, shapes, toggle } from './fields';
import { arc, clamp, fmt, mix, polar, polygon, polyline, rad, TAU } from './math';
import { mixColor, readColor } from './nested';
import type { Drawing } from './drawing';
import type { PatternEnvironment, PatternGenerator, PatternState, Point } from './types';

const square = { width: 2000, height: 2000 };
const wrap = (value: number, period = TAU) => (value % period + period) % period;
const starDefaults = () => ({ angle: -55, gap: 150, width: 180, height: 110, rotMode: 'tangent', rotation: 0, starColor: '#e6dfd2', satellite: false, satDistance: 130, satAngle: -30, satScale: .35 });
const starKeys = new Set(Object.keys(starDefaults()));
const current = (s: PatternState) => s.layers[s.selected];
const starValue = (key: string) => (s: PatternState) => current(s)[key];

function localPoint(x: number, y: number, center: Point, angle: number): Point {
    return { x: center.x + x * Math.cos(angle) - y * Math.sin(angle), y: center.y + x * Math.sin(angle) + y * Math.cos(angle) };
}
function orbit(s: PatternState, e: PatternEnvironment, angle: number) {
    return localPoint(s.a * Math.cos(angle), s.b * Math.sin(angle), { x: e.cx, y: e.cy }, rad(s.tilt));
}
function pointerAngle(s: PatternState, e: PatternEnvironment, p: Point) {
    const q = localPoint(p.x - e.cx, p.y - e.cy, { x: 0, y: 0 }, -rad(s.tilt));
    return Math.atan2(q.y / s.b, q.x / s.a);
}
function stamp(d: Drawing, image: HTMLImageElement | undefined, p: Point, width: number, height: number, angle: number, tint: string) {
    if (image) {
        const ratio = (image.naturalWidth || image.width) / (image.naturalHeight || image.height);
        const w = Math.min(width, height * ratio), h = w / ratio;
        d.image(image, p.x - w / 2, p.y - h / 2, w, h, angle);
        return;
    }
    // Four inward curves meet at the tips of the sparkle; bake rotation into the path.
    const at = (x: number, y: number) => { const q = localPoint(x * width / 2, y * height / 2, p, rad(angle)); return `${fmt(q.x)} ${fmt(q.y)}`; };
    d.path(`M${at(0, -1)}Q${at(0, 0)} ${at(1, 0)}Q${at(0, 0)} ${at(0, 1)}Q${at(0, 0)} ${at(-1, 0)}Q${at(0, 0)} ${at(0, -1)}Z`, { fill: tint });
}

function drawOrbit(d: Drawing, s: PatternState, e: PatternEnvironment) {
    // An arc-length table keeps gaps measured in pixels, including on a narrow ellipse.
    const lengths = [0], steps = 1024;
    for (let i = 1; i <= steps; i++) {
        const t = (i - .5) * TAU / steps;
        lengths.push(lengths[i - 1] + Math.hypot(s.a * Math.sin(t), s.b * Math.cos(t)) * TAU / steps);
    }
    const perimeter = lengths[steps];
    const cuts: [number, number][] = [];
    for (const star of s.layers) {
        if (star.gap >= perimeter) return;
        if (star.gap <= 0) continue;
        const index = wrap(rad(star.angle)) * steps / TAU, base = Math.floor(index);
        const center = mix(lengths[base], lengths[base + 1], index - base);
        const start = wrap(center - star.gap / 2, perimeter), end = start + star.gap;
        cuts.push([start, Math.min(end, perimeter)]);
        if (end > perimeter) cuts.push([0, end - perimeter]);
    }
    cuts.sort((a, b) => a[0] - b[0]);
    const angleAt = (length: number) => {
        let lo = 0, hi = steps;
        while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (lengths[mid] < length) lo = mid; else hi = mid; }
        return (lo + (length - lengths[lo]) / (lengths[hi] - lengths[lo])) * TAU / steps;
    };
    const segment = (start: number, end: number) => {
        if (end - start < .001) return;
        const a0 = angleAt(start), a1 = angleAt(end), n = Math.max(1, Math.ceil((a1 - a0) / Math.PI));
        const p = orbit(s, e, a0);
        let path = `M${fmt(p.x)} ${fmt(p.y)}`;
        for (let i = 1; i <= n; i++) {
            const q = orbit(s, e, mix(a0, a1, i / n));
            path += `A${s.a} ${s.b} ${s.tilt} 0 1 ${fmt(q.x)} ${fmt(q.y)}`;
        }
        d.path(path, { stroke: s.strokeColor, width: s.strokeWidth, cap: s.lineType === 'dot' ? 'round' : s.ringGapCap, dash: s.lineType === 'dash' ? [s.dashLength, s.gapLength] : s.lineType === 'dot' ? [.1, s.gapLength] : undefined });
    };
    let cursor = 0;
    for (const [start, end] of cuts) { if (start > cursor) segment(cursor, start); cursor = Math.max(cursor, end); }
    segment(cursor, perimeter);
}

export const starRing: PatternGenerator = {
    meta: { id: 'y2k-ring', label: '星环', designSize: square, background: '#171a20' },
    groups: [
        group('椭圆轨道', range('a', '横向半径', 10, 1500, 1, 'px'), range('b', '纵向半径', 10, 1500, 1, 'px'), range('tilt', '轨道倾斜', -180, 180, 1, '°'), range('strokeWidth', '轨道线宽', .5, 50, .5, 'px'), color('strokeColor', '轨道颜色')),
        group('星形管理', { ...range('selected', '选中星形', 1, 24), _oneBased: true }, button('addStar', '新增星形'), button('deleteStar', '删除当前星形'), { type: 'note', text: '点选星形进行编辑；从星形上按下并拖动，可沿轨道移动。' }),
        group('当前星形', range('angle', '星形位置', -180, 180, 1, '°'), range('gap', '轨道缺口长度', 0, 1200, 1, 'px'), range('width', '星形宽度', 10, 600, 1, 'px'), range('height', '星形高度', 10, 600, 1, 'px'), color('starColor', '星形颜色'), choice('rotMode', '星形朝向', [['tangent', '长轴沿切线'], ['bisector', '平分线沿切线'], ['manual', '手动旋转']]), { ...range('rotation', '星形旋转', -180, 180, 1, '°'), visible: s => starValue('rotMode')(s) === 'manual' }),
        group('轨道线型', choice('lineType', '轨道线型', [['solid', '实线'], ['dash', '虚线'], ['dot', '点线']]), { ...range('dashLength', '虚线长度', 1, 100, 1, 'px'), visible: s => s.lineType === 'dash' }, { ...range('gapLength', '线段间隔', 1, 100, 1, 'px'), visible: s => s.lineType !== 'solid' }, choice('ringGapCap', '缺口端点', [['round', '圆头'], ['butt', '平头']])),
        group('伴星', toggle('satellite', '显示伴星'), { ...range('satDistance', '伴星距离', 0, 600, 1, 'px'), visible: starValue('satellite') }, { ...range('satAngle', '伴星方位', -180, 180, 1, '°'), visible: starValue('satellite') }, { ...range('satScale', '伴星比例', .05, 1.5, .05, '×'), visible: starValue('satellite') }),
        group('自定义图章', input('shapeImage', '星形图章', 'image'), { ...range('customSize', '图章大小', 10, 600, 1, 'px'), visible: s => !!s.__shapeImageImg }, { type: 'note', text: '上传图片后替换星形与伴星，保留原图比例及颜色。' }, button('randomize', '随机星环')),
    ],
    defaults: () => ({ a: 700, b: 400, tilt: -24, strokeWidth: 4, strokeColor: '#d9d2c4', lineType: 'solid', dashLength: 24, gapLength: 18, ringGapCap: 'round', shapeImage: '', customSize: 180, selected: 0, layers: [-55, 35, 125, -145].map((angle, i) => ({ ...starDefaults(), angle, width: i % 2 ? 110 : 180, height: i % 2 ? 70 : 110 })) }),
    init(s) {
        const defaults = starDefaults();
        s.layers = (Array.isArray(s.layers) && s.layers.length ? s.layers : [defaults]).slice(0, 24).map((item: PatternState) => {
            const star = { ...defaults, ...item };
            for (const field of this.groups.flatMap(group => group.fields)) if (field.key && starKeys.has(field.key) && field.type === 'range') {
                const value = Number(star[field.key as keyof typeof star]);
                Object.assign(star, { [field.key]: Number.isFinite(value) ? clamp(value, field.min, field.max) : defaults[field.key as keyof typeof defaults] });
            }
            return star;
        });
        s.selected = clamp(Math.round(s.selected), 0, s.layers.length - 1);
    },
    readField: (s, key) => starKeys.has(key) ? current(s)[key] : s[key],
    changeField(s, key, value) {
        if (key === 'selected') { s.selected = clamp(Math.round(Number(value)), 0, s.layers.length - 1); delete s.__drag; }
        else if (starKeys.has(key)) current(s)[key] = value;
        else s[key] = value;
    },
    render(d, s, e) {
        drawOrbit(d, s, e);
        for (const star of s.layers) {
            const t = rad(star.angle), p = orbit(s, e, t);
            const angle = star.rotMode === 'manual' ? star.rotation : (Math.atan2(s.b * Math.cos(t), -s.a * Math.sin(t)) + rad(s.tilt)) * 180 / Math.PI + (star.rotMode === 'bisector' ? 45 : 0);
            const width = s.__shapeImageImg ? s.customSize : star.width, height = s.__shapeImageImg ? s.customSize : star.height;
            stamp(d, s.__shapeImageImg, p, width, height, angle, star.starColor);
            if (star.satellite) stamp(d, s.__shapeImageImg, polar(p.x, p.y, star.satDistance, rad(star.satAngle)), width * star.satScale, height * star.satScale, angle, star.starColor);
        }
    },
    onClick(s, e, p) {
        delete s.__drag;
        for (let i = s.layers.length - 1; i >= 0; i--) {
            const star = s.layers[i], center = orbit(s, e, rad(star.angle));
            const radius = (s.__shapeImageImg ? s.customSize : Math.max(star.width, star.height)) / 2 + 12;
            if (Math.hypot(p.x - center.x, p.y - center.y) > radius) continue;
            s.selected = i;
            s.__drag = { index: i, start: pointerAngle(s, e, p), angle: star.angle };
            return true;
        }
        return false;
    },
    onDrag(s, e, p) {
        const anchor = s.__drag;
        if (!anchor) return false;
        const delta = pointerAngle(s, e, p) - anchor.start;
        s.layers[anchor.index].angle = wrap(anchor.angle + delta * 180 / Math.PI + 180, 360) - 180;
        return true;
    },
    onDragEnd(s) { delete s.__drag; },
    onAction(s, action) {
        delete s.__drag;
        if (action === 'addStar' && s.layers.length < 24) { s.layers.push({ ...current(s), angle: wrap(current(s).angle + 240, 360) - 180 }); s.selected = s.layers.length - 1; }
        if (action === 'deleteStar' && s.layers.length > 1) { s.layers.splice(s.selected, 1); s.selected = Math.min(s.selected, s.layers.length - 1); }
    },
    randomize(s) { s.tilt = Math.round(Math.random() * 100 - 50); s.layers.forEach((star: PatternState, i: number) => { star.angle = wrap(i * 360 / s.layers.length + Math.random() * 40 + 180, 360) - 180; star.satellite = Math.random() < .35; }); },
};

export const ringArray: PatternGenerator = {
    meta: { id: 'ring-array', label: '环形排列', designSize: square, background: '#171a20' },
    groups: [
        group('图形与布局', choice('shape', '排列图形', [...shapes, ['star', '五角星']]), range('count', '排列数量', 1, 300), range('ringRadius', '排列半径', 10, 1500, 1, 'px'), range('itemSize', '图形半径', 2, 300, 1, 'px'), range('startAngle', '起始角度', -180, 180, 1, '°')),
        group('排列方式', choice('stepMode', '排列方式', [['equal', '均分一圈'], ['angle', '固定夹角'], ['spacing', '固定弧长']]), { ...range('fixedStep', '相邻夹角', .5, 360, .5, '°'), visible: s => s.stepMode === 'angle' }, { ...range('spacing', '相邻弧长', 1, 600, 1, 'px'), visible: s => s.stepMode === 'spacing' }, range('radiusOffset', '逐项半径变化', -10, 10, .1, 'px'), range('sizeOffset', '逐项大小变化', -2, 2, .1, 'px'), choice('rotateMode', '图形朝向', [['radial', '朝向外侧'], ['tangent', '沿圆周切线'], ['fixed', '固定角度']]), { ...range('itemAngle', '固定旋转角', -180, 180, 1, '°'), visible: s => s.rotateMode === 'fixed' }),
        group('颜色', toggle('gradient', '首尾渐变'), { ...color('fillColor', '图形颜色'), visible: s => !s.gradient }, { ...color('gradColorA', '渐变起色'), visible: s => !!s.gradient }, { ...color('gradColorB', '渐变终色'), visible: s => !!s.gradient }),
        group('自定义图形', input('customShape', '排列图章', 'image'), { type: 'note', text: '上传图片替换内置图形，保留原图比例及颜色；半径变化可形成螺旋排列。' }),
    ],
    defaults: () => ({ shape: 'triangle', count: 64, ringRadius: 650, itemSize: 26, startAngle: -90, stepMode: 'equal', fixedStep: 6, spacing: 64, radiusOffset: 0, sizeOffset: 0, rotateMode: 'radial', itemAngle: 0, gradient: true, fillColor: '#d9d2c4', gradColorA: '#eee4d2', gradColorB: '#829d9b', customShape: '' }),
    recompute(s, key) {
        if (key !== 'stepMode') return false;
        if (s.stepMode === 'angle') s.fixedStep = Math.max(.5, Math.round(720 / s.count) / 2);
        if (s.stepMode === 'spacing') s.spacing = clamp(Math.round(TAU * s.ringRadius / s.count), 1, 600);
        return true;
    },
    render(d, s, e) {
        const count = Math.round(s.count), image = s.__customShapeImg;
        const from = readColor(s.gradColorA), to = readColor(s.gradColorB);
        let angle = rad(s.startAngle);
        for (let i = 0; i < count; i++) {
            const radius = Math.max(1, s.ringRadius + i * s.radiusOffset), size = Math.max(1, s.itemSize + i * s.sizeOffset);
            const p = polar(e.cx, e.cy, radius, angle), degrees = angle * 180 / Math.PI;
            const rotation = s.rotateMode === 'fixed' ? s.itemAngle : degrees + (s.rotateMode === 'radial' ? 90 : 0);
            const t = count > 1 ? i / (count - 1) : 0;
            const tint = s.gradient ? mixColor(from, to, t) : s.fillColor;
            if (image) stamp(d, image, p, size * 2, size * 2, rotation, tint);
            else if (s.shape === 'circle') d.path(arc(p.x, p.y, size, 0, TAU) + 'Z', { fill: tint });
            else {
                const points = s.shape === 'star' ? Array.from({ length: 10 }, (_, j) => polar(p.x, p.y, size * (j % 2 ? .45 : 1), rad(rotation - 90 + j * 36))) : polygon(p.x, p.y, size * (s.shape === 'square' ? Math.SQRT2 : 1), s.shape === 'triangle' ? 3 : s.shape === 'hexagon' ? 6 : 4, rad(rotation - (s.shape === 'square' ? 135 : 90)));
                d.path(polyline(points, true), { fill: tint });
            }
            angle += s.stepMode === 'spacing' ? s.spacing / radius : s.stepMode === 'angle' ? rad(s.fixedStep) : TAU / count;
        }
    },
};
