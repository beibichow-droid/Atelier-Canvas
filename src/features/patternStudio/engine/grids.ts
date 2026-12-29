import { button, choice, color, group, range, seed, shapes, toggle } from './fields';
import { dotBrush } from './brush';
import { blend, clamp, inPolygon, polar, polygon, polyline, rad, rngFrom, TAU } from './math';
import type { PatternEnvironment, PatternGenerator, PatternState, Point } from './types';

type Dot = Point & { key: string; radius: number };
function dotPositions(s: PatternState, e: PatternEnvironment): Dot[] {
    const list: Dot[] = [], random = rngFrom(String(s.seed));
    const add = (x: number, y: number, key: string) => {
        const radius = s.dotSize / 2 * (1 + (random() * 2 - 1) * s.sizeJitter);
        if (random() < s.sparsity || x < s.edgeMargin || y < s.edgeMargin || x > e.width - s.edgeMargin || y > e.height - s.edgeMargin || s.radius > 0 && Math.hypot(x - e.cx, y - e.cy) > s.radius) return;
        list.push({ x, y, key, radius });
    };
    if (s.layout === 'radial') {
        const rings = s.range === 'finite' ? s.rows : Math.ceil(Math.hypot(e.cx, e.cy) / s.spacing);
        for (let row = 0; row < rings; row++) {
            const radius = row * s.spacing, count = row === 0 ? 1 : s.range === 'finite' ? s.cols : Math.max(6, Math.round(TAU * radius / s.spacing));
            for (let col = 0; col < count; col++) { const p = polar(e.cx, e.cy, radius, col * TAU / count); add(p.x, p.y, `${col}_${row}`); }
        }
    } else {
        const rows = s.range === 'finite' ? s.rows : Math.ceil(e.height / s.spacing) + 1, cols = s.range === 'finite' ? s.cols : Math.ceil(e.width / s.spacing) + 1;
        for (let row = -Math.floor(rows / 2); row < Math.ceil(rows / 2); row++) for (let col = -Math.floor(cols / 2); col < Math.ceil(cols / 2); col++) {
            if (s.layout === 'diagonal' && (col + row) % 2) continue;
            add(e.cx + (col + (s.layout === 'honeycomb' && row % 2 ? .5 : 0)) * s.spacing, e.cy + row * s.spacing * (s.layout === 'honeycomb' ? Math.sqrt(3) / 2 : 1), `${col}_${row}`);
        }
    }
    return list;
}
function hidden(s: PatternState): Set<string> {
    if (!(s.__hidden instanceof Map)) s.__hidden = new Map();
    const key = `${s.range}_${s.layout}`;
    if (!s.__hidden.has(key)) s.__hidden.set(key, new Set());
    return s.__hidden.get(key);
}
function editDot(s: PatternState, e: PatternEnvironment, p: Point, moving: boolean) {
    const dots = s.__dots || dotPositions(s, e); let best: Dot | undefined, distance = s.spacing;
    if (e.mode === 'erase' || e.mode === 'paint') {
        const brush = dotBrush(s, p), set = hidden(s);
        let changed = false;
        for (const dot of dots) {
            if (!brush.contains(dot.x, dot.y) || set.has(dot.key) === (e.mode === 'erase')) continue;
            if (e.mode === 'erase') set.add(dot.key); else set.delete(dot.key);
            changed = true;
        }
        return changed;
    }
    for (const dot of dots) { const delta = Math.hypot(dot.x - p.x, dot.y - p.y); if (delta < distance) { distance = delta; best = dot; } }
    if (!best || moving && s.__lastEdited === best.key) return false;
    s.__lastEdited = best.key;
    const set = hidden(s);
    if (set.has(best.key)) set.delete(best.key); else set.add(best.key);
    return true;
}
export const dots: PatternGenerator = {
    meta: { id: 'dot-matrix', label: '点阵', designSize: { width: 2000, height: 2000 }, background: '#171c20' },
    groups: [
        group('点与排列', choice('shape', '点的形状', [...shapes.filter(([v]) => !['hexagon', 'triangle'].includes(String(v))), ['cross', '十字']]), choice('layout', '排列方式', [['grid', '矩阵'], ['diagonal', '交错'], ['honeycomb', '蜂窝'], ['radial', '放射']]), range('dotSize', '点的大小', 1, 100), range('spacing', '点的间距', 4, 200), color('dotColor', '点的颜色')),
        group('范围', choice('range', '绘制范围', [['infinite', '铺满画面'], ['finite', '指定行列']]), range('rows', '行数 / 圈数', 1, 50), range('cols', '列数 / 每圈点数', 1, 50), range('radius', '圆形边界（0 为不限）', 0, 1400), range('edgeMargin', '边缘留白', 0, 300)),
        group('变化与色彩', range('opacity', '不透明度', 0, 1, .01), range('sizeJitter', '大小扰动', 0, 1, .01), range('sparsity', '随机留空', 0, 1, .01), range('complexity', '随机变化幅度', 1, 6), seed(9999), choice('gradientType', '渐变类型', [['none', '单色'], ['ramp', '离心色阶'], ['linear', '线性'], ['radial', '径向']]), color('colorEnd', '终点颜色'), range('gradientAngle', '渐变角度', 0, 360), button('randomize', '随机点阵')),
    ],
    defaults: () => ({ shape: 'diamond', drawMode: 'click', layout: 'honeycomb', range: 'finite', rows: 29, cols: 27, dotSize: 13, spacing: 44, dotColor: '#b8c9c4', opacity: .92, radius: 650, edgeMargin: 180, sizeJitter: .18, sparsity: 0, complexity: 3, seed: 53, gradientType: 'ramp', colorEnd: '#525f65', gradientAngle: 45 }),
    init(s) { hidden(s); },
    render(d, s, e) {
        const list = dotPositions(s, e), missing = hidden(s); s.__dots = list;
        const paint = ['linear', 'radial'].includes(s.gradientType) ? d.gradient(s.dotColor, s.colorEnd, s.gradientType, s.gradientAngle) : s.dotColor;
        for (const dot of list) if (!missing.has(dot.key)) d.dot(dot.x, dot.y, dot.radius, s.shape, { fill: s.gradientType === 'ramp' ? blend(s.dotColor, s.colorEnd, Math.hypot(dot.x - e.cx, dot.y - e.cy) / (s.radius || 1000)) : paint, opacity: s.opacity });
    },
    onClick: (s, e, p) => editDot(s, e, p, false), onDrag: (s, e, p) => editDot(s, e, p, true), onDragEnd(s) { delete s.__lastEdited; delete s.__brushPoint; },
    randomize(s) { s.seed = 1 + Math.floor(Math.random() * 9999); s.sizeJitter = clamp(s.complexity / 8); s.sparsity = Math.random() * s.complexity / 10; },
};

type Cell = { key: string; points: Point[]; center: Point };
function cells(s: PatternState, e: PatternEnvironment): Cell[] {
    const result: Cell[] = [], side = s.side, h = side * Math.sqrt(3) / 2;
    const limit = Math.ceil(Math.max(e.width, e.height) / side) + 2;
    for (let row = -limit; row <= limit; row++) for (let col = -limit; col <= limit; col++) {
        let points: Point[], center: Point;
        if (s.shape === 'triangle') {
            const x = e.cx + col * side / 2, y = e.cy + row * h, up = Math.abs(col + row) % 2 === 0;
            points = [{ x, y: up ? y : y + h }, { x: x + side / 2, y: up ? y + h : y }, { x: x - side / 2, y: up ? y + h : y }];
            center = { x, y: y + (up ? 2 : 1) * h / 3 };
        } else if (s.shape === 'hexagon') {
            center = { x: e.cx + col * side * 1.5, y: e.cy + (row * 2 + Math.abs(col % 2)) * h }; points = polygon(center.x, center.y, side, 6, 0);
        } else {
            center = { x: e.cx + col * side, y: e.cy + row * side }; points = polygon(center.x, center.y, side / Math.sqrt(2), 4, s.shape === 'diamond' ? 0 : Math.PI / 4);
        }
        if (center.x < -side || center.x > e.width + side || center.y < -side || center.y > e.height + side) continue;
        result.push({ key: s.shape === 'triangle' ? `${row}_${col}` : `${col}_${row}`, points, center });
    }
    return result;
}
function cellSet(s: PatternState): Set<string> {
    s.__cells ||= {};
    if (!(s.__cells[s.shape] instanceof Set)) s.__cells[s.shape] = new Set(s.__cells[s.shape] || []);
    return s.__cells[s.shape];
}
function seedCells(s: PatternState) {
    const set = cellSet(s); set.clear();
    for (let row = -6; row <= 6; row++) for (let col = -6; col <= 6; col++) if (Math.abs(row) + Math.abs(col) <= 7 && (col - row + 20) % 4 !== 0) set.add(s.shape === 'triangle' ? `${row}_${col}` : `${col}_${row}`);
}
function editCell(s: PatternState, e: PatternEnvironment, p: Point, moving: boolean) {
    const cell = (s.__geometry || cells(s, e)).find((item: Cell) => inPolygon(p, item.points)) as Cell | undefined;
    if (!cell || moving && s.__lastEdited === cell.key) return false;
    s.__lastEdited = cell.key;
    const set = cellSet(s);
    if (e.mode === 'erase') set.delete(cell.key); else if (e.mode === 'paint') set.add(cell.key); else if (set.has(cell.key)) set.delete(cell.key); else set.add(cell.key);
    return true;
}
export const grid: PatternGenerator = {
    meta: { id: 'polygon-grid', label: '多边形网格', designSize: { width: 2000, height: 2000 }, background: '#e9e4db' },
    groups: [
        group('单元形状', choice('shape', '单元形状', [['triangle', '三角形'], ['hexagon', '六边形'], ['square', '正方形'], ['diamond', '菱形']]), range('side', '单元边长', 20, 160), range('cellScale', '填充比例', 20, 200)),
        group('填充与网格', color('fillColor', '填充颜色'), range('fillAlpha', '填充不透明度', 0, 1, .01), toggle('gradientFill', '渐变填充'), color('gradientTo', '终点颜色'), range('gradientAngle', '渐变角度', 0, 360), color('strokeColor', '描边颜色'), range('strokeWidth', '描边宽度', 0, 20), toggle('showGrid', '显示网格'), color('gridColor', '网格颜色')),
        group('编辑', { type: 'note', text: '在预览中点选单元，或使用下方的绘制与擦除模式。每种形状分别保留填色记录。' }, button('clearCells', '清空填色'), button('seedCells', '恢复示例填色')),
    ],
    modes: [['select', '点选'], ['paint', '绘制'], ['erase', '擦除']],
    defaults: () => ({ shape: 'hexagon', side: 64, cellScale: 82, fillColor: '#5b7776', strokeColor: '#5b7776', strokeWidth: 0, gridColor: '#ccc6b9', showGrid: true, fillAlpha: 1, gradientFill: true, gradientTo: '#b7b5a0', gradientAngle: 35 }),
    init(s) { cellSet(s); if (!s.__seeded) { seedCells(s); s.__seeded = true; } },
    render(d, s, e) {
        const geometry = cells(s, e), selected = cellSet(s); s.__geometry = geometry;
        const fill = s.gradientFill ? d.gradient(s.fillColor, s.gradientTo, 'linear', s.gradientAngle) : s.fillColor;
        for (const cell of geometry) {
            if (s.showGrid) d.path(polyline(cell.points, true), { stroke: s.gridColor, width: .7 });
            if (selected.has(cell.key)) d.path(polyline(cell.points.map(p => ({ x: cell.center.x + (p.x - cell.center.x) * s.cellScale / 100, y: cell.center.y + (p.y - cell.center.y) * s.cellScale / 100 })), true), { fill, stroke: s.strokeColor, width: s.strokeWidth, opacity: s.fillAlpha });
        }
    },
    onClick: (s, e, p) => editCell(s, e, p, false), onDrag: (s, e, p) => editCell(s, e, p, true), onDragEnd(s) { delete s.__lastEdited; },
    onAction(s, action) { if (action === 'clearCells') cellSet(s).clear(); if (action === 'seedCells') seedCells(s); },
};
