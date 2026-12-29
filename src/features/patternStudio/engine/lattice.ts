import { button, choice, color, group, range } from './fields';
import { fmt } from './math';
import type { PatternEnvironment, PatternGenerator, PatternState, Point } from './types';

const square = { width: 2000, height: 2000 };
const samples: [string, string][] = [['0_0', 'dots'], ['0_1', 'dots'], ['-1_-1', 'dots'], ['0_3', 'dots'], ['1_1', 'dots'], ['2_-1', 'dots'], ['0_2', 'lines'], ['2_0', 'lines'], ['-2_0', 'lines'], ['0_-2', 'lines']];

function fills(s: PatternState): Map<string, string> {
    if (!(s.__fills instanceof Map)) s.__fills = new Map(s.__fills || []);
    return s.__fills;
}
function axis(lo: number, hi: number, center: number, cell: number) {
    const marks: number[] = [];
    for (let k = Math.floor((lo - center) / cell - .5); ; k++) {
        const pos = center + (k + .5) * cell;
        if (pos > hi) break;
        if (pos >= lo) marks.push(pos);
    }
    return marks;
}
function blocks(e: PatternEnvironment, cell: number) {
    const list: { key: string; x: number; y: number; x2: number; y2: number }[] = [];
    const c0 = Math.floor((0 - e.cx) / cell - .5), c1 = Math.ceil((e.width - e.cx) / cell + .5);
    const r0 = Math.floor((0 - e.cy) / cell - .5), r1 = Math.ceil((e.height - e.cy) / cell + .5);
    for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
        const x = e.cx + (col - .5) * cell, y = e.cy + (row - .5) * cell;
        if (x + cell < 0 || y + cell < 0 || x > e.width || y > e.height) continue;
        list.push({ key: `${row}_${col}`, x, y, x2: x + cell, y2: y + cell });
    }
    return list;
}
function segment(x: number, y: number, x2: number, y2: number) {
    return `M${fmt(x)} ${fmt(y)}L${fmt(x2)} ${fmt(y2)}`;
}
function trimmed(x: number, y: number, x2: number, y2: number, corner: number, centerGap: number) {
    const len = Math.hypot(x2 - x, y2 - y) || 1, ux = (x2 - x) / len, uy = (y2 - y) / len;
    const start = Math.min(Math.max(0, corner), len / 2), end = len - start;
    const gap0 = Math.max(len / 2 - centerGap, start), gap1 = Math.min(len / 2 + centerGap, end);
    const at = (t: number) => [x + ux * t, y + uy * t];
    const parts: string[] = [];
    if (gap0 > start) parts.push(segment(at(start)[0], at(start)[1], at(gap0)[0], at(gap0)[1]));
    if (end > gap1) parts.push(segment(at(gap1)[0], at(gap1)[1], at(end)[0], at(end)[1]));
    return parts;
}
function editCell(s: PatternState, e: PatternEnvironment, p: Point, moving: boolean) {
    const cell = Math.max(8, s.cellSize);
    const key = `${Math.round((p.y - e.cy) / cell)}_${Math.round((p.x - e.cx) / cell)}`;
    if (moving && s.__lastEdited === key) return false;
    s.__lastEdited = key;
    const paint = fills(s);
    if (e.mode === 'erase') { if (!paint.has(key)) return false; paint.delete(key); return true; }
    if (e.mode === 'select' && paint.get(key) === s.fillKind) { paint.delete(key); return true; }
    if (paint.get(key) === s.fillKind) return false;
    paint.set(key, s.fillKind);
    return true;
}

export const squareGrid: PatternGenerator = {
    meta: { id: 'square-grid', label: '方形网格', designSize: square, background: '#171b1f' },
    modes: [['select', '点选'], ['paint', '绘制'], ['erase', '擦除']],
    groups: [
        group('网格', range('cellSize', '边长', 40, 400), range('lineWidth', '边框粗细', .5, 24, .5), choice('lineStyle', '边框样式', [['solid', '实线'], ['dashed', '虚线']]), range('lineDash', '虚线段长', 1, 80), range('lineGap', '虚线间隔', 1, 80), color('color', '网格颜色'), range('opacity', '网格不透明度', .05, 1, .01)),
        group('对角线', choice('diagonals', '对角线数量', [[0, '无'], [1, '一条'], [2, '双向']]), range('diagWidth', '对角线粗细', .5, 24, .5), color('diagColor', '对角线颜色'), range('diagOpacity', '对角线不透明度', .05, 1, .01), choice('diagStyle', '对角线样式', [['solid', '实线'], ['dashed', '虚线']]), range('diagTrimCorner', '两端内缩', 0, 200), range('diagTrimCenter', '中心留白', 0, 200)),
        group('交点与四角', choice('nodeStyle', '衔接点', [['none', '无'], ['plus', '十字'], ['x', '斜叉']]), range('nodeLength', '装饰长度', 1, 160), range('nodeWidth', '装饰粗细', .5, 24, .5), range('nodeTrim', '中心留空', 0, 80), choice('nodeCap', '端点', [['butt', '方'], ['round', '圆']]), color('nodeColor', '装饰颜色'), choice('cornerStyle', '四角装饰', [['none', '无'], ['tri', '三角'], ['square', '方块'], ['circle', '圆点'], ['ring', '圆环'], ['fold', '折角']]), choice('cornerPos', '四角位置', [['d1', '对角 1'], ['d2', '对角 2'], ['all', '四角']]), range('cornerSize', '四角大小', 1, 80), range('cornerGap', '离边框距离', 0, 80)),
        group('格内填充', choice('fillKind', '点选填充', [['dots', '点阵'], ['lines', '斜线'], ['solid', '色块']]), choice('fillDotShape', '点形状', [['square', '方点'], ['circle', '圆点']]), range('fillDotSize', '点大小', 1, 40), range('fillDotGap', '点阵间距', 4, 80), color('fillDotColor', '点阵颜色'), range('fillLineWidth', '斜线粗细', .5, 16, .5), range('fillLineGap', '斜线间距', 4, 80), color('fillLineColor', '斜线颜色'), color('solidColor', '色块颜色'), range('solidAlpha', '色块不透明度', .05, 1, .01), { type: 'note', text: '在预览里点选单元格。点阵、斜线和色块会分别保留。' }, button('clearFills', '清空填充'), button('seedFills', '恢复示例')),
    ],
    defaults: () => ({ cellSize: 160, lineWidth: 2, lineStyle: 'solid', lineDash: 10, lineGap: 6, color: '#f3eee6', opacity: .72, diagonals: 2, diagWidth: 1, diagColor: '#ffffff', diagOpacity: .55, diagStyle: 'dashed', diagTrimCorner: 20, diagTrimCenter: 20, nodeStyle: 'plus', nodeLength: 36, nodeWidth: 3, nodeTrim: 0, nodeCap: 'butt', nodeColor: '#f7f3ea', cornerStyle: 'tri', cornerPos: 'd2', cornerSize: 8, cornerGap: 8, fillKind: 'dots', fillDotShape: 'square', fillDotSize: 6, fillDotGap: 24, fillDotColor: '#f4efe6', fillLineWidth: 1, fillLineGap: 16, fillLineColor: '#f4efe6', solidColor: '#8ea39a', solidAlpha: .85 }),
    init(s) { fills(s); if (!s.__seeded) { for (const [key, kind] of samples) fills(s).set(key, kind); s.__seeded = true; } },
    render(d, s, e) {
        const cell = Math.max(8, s.cellSize);
        const vertical = axis(0, e.width, e.cx, cell), horizontal = axis(0, e.height, e.cy, cell);
        const grid = [...vertical.map(x => segment(x, 0, x, e.height)), ...horizontal.map(y => segment(0, y, e.width, y))].join('');
        d.path(grid, { stroke: s.color, width: s.lineWidth, opacity: s.opacity, dash: s.lineStyle === 'dashed' ? [s.lineDash, s.lineGap] : undefined });
        const panes = blocks(e, cell), paint = fills(s);
        if (Number(s.diagonals) > 0) {
            const diagonals = panes.flatMap(pane => {
                const parts = trimmed(pane.x, pane.y, pane.x2, pane.y2, s.diagTrimCorner, s.diagTrimCenter);
                if (Number(s.diagonals) > 1) parts.push(...trimmed(pane.x2, pane.y, pane.x, pane.y2, s.diagTrimCorner, s.diagTrimCenter));
                return parts;
            }).join('');
            d.path(diagonals, { stroke: s.diagColor, width: s.diagWidth, opacity: s.diagOpacity, dash: s.diagStyle === 'dashed' ? [s.lineDash, s.lineGap] : undefined });
        }
        if (s.nodeStyle !== 'none') {
            const half = s.nodeLength / 2, trim = Math.min(s.nodeTrim, half), arms: string[] = [];
            const arm = (x: number, y: number, dx: number, dy: number) => {
                if (half <= trim) return;
                arms.push(segment(x + dx * trim, y + dy * trim, x + dx * half, y + dy * half));
                arms.push(segment(x - dx * half, y - dy * half, x - dx * trim, y - dy * trim));
            };
            for (const x of vertical) for (const y of horizontal) {
                if (s.nodeStyle === 'x') { arm(x, y, Math.SQRT1_2, Math.SQRT1_2); arm(x, y, Math.SQRT1_2, -Math.SQRT1_2); }
                else { arm(x, y, 1, 0); arm(x, y, 0, 1); }
            }
            d.path(arms.join(''), { stroke: s.nodeColor, width: s.nodeWidth, cap: s.nodeCap === 'round' ? 'round' : 'butt' });
        }
        const dots: string[] = [], lines: string[] = [], solids: string[] = [];
        for (const pane of panes) {
            const kind = paint.get(pane.key);
            if (kind === 'solid') solids.push(`M${fmt(pane.x)} ${fmt(pane.y)}H${fmt(pane.x2)}V${fmt(pane.y2)}H${fmt(pane.x)}Z`);
            if (kind === 'dots') {
                const n = Math.max(1, Math.floor(cell / Math.max(1, s.fillDotGap)));
                const inset = (cell - (n - 1) * s.fillDotGap) / 2, r = s.fillDotSize / 2;
                for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
                    const x = pane.x + inset + col * s.fillDotGap, y = pane.y + inset + row * s.fillDotGap;
                    dots.push(s.fillDotShape === 'circle' ? `M${fmt(x - r)} ${fmt(y)}a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(r * 2)} 0a${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(-r * 2)} 0` : `M${fmt(x - r)} ${fmt(y - r)}h${fmt(r * 2)}v${fmt(r * 2)}h${fmt(-r * 2)}Z`);
                }
            }
            if (kind === 'lines') {
                const span = Math.max(0, Math.floor((cell - .001) / Math.max(1, s.fillLineGap)));
                const base = pane.x - pane.y;
                for (let step = -span; step <= span; step++) {
                    const offset = base + step * s.fillLineGap;
                    const x1 = Math.max(pane.x, pane.y + offset), x2 = Math.min(pane.x2, pane.y2 + offset);
                    if (x2 > x1) lines.push(segment(x1, x1 - offset, x2, x2 - offset));
                }
            }
        }
        if (lines.length) d.path(lines.join(''), { stroke: s.fillLineColor, width: s.fillLineWidth });
        if (dots.length) d.path(dots.join(''), { fill: s.fillDotColor });
        if (solids.length) d.path(solids.join(''), { fill: s.solidColor, opacity: s.solidAlpha });
        if (s.cornerStyle !== 'none') {
            const filled: string[] = [], stroked: string[] = [];
            const places = s.cornerPos === 'all'
                ? [[0, 0, 1, 1], [1, 0, -1, 1], [0, 1, 1, -1], [1, 1, -1, -1]]
                : s.cornerPos === 'd1' ? [[0, 0, 1, 1], [1, 1, -1, -1]] : [[1, 0, -1, 1], [0, 1, 1, -1]];
            for (const pane of panes) for (const [px, py, sx, sy] of places) {
                const x = (px ? pane.x2 : pane.x) + sx * s.cornerGap, y = (py ? pane.y2 : pane.y) + sy * s.cornerGap, size = s.cornerSize;
                const disk = (cx: number, cy: number, radius: number) => `M${fmt(cx - radius)} ${fmt(cy)}a${fmt(radius)} ${fmt(radius)} 0 1 0 ${fmt(radius * 2)} 0a${fmt(radius)} ${fmt(radius)} 0 1 0 ${fmt(-radius * 2)} 0`;
                if (s.cornerStyle === 'tri') filled.push(`M${fmt(x)} ${fmt(y)}L${fmt(x + sx * size)} ${fmt(y)}L${fmt(x)} ${fmt(y + sy * size)}Z`);
                else if (s.cornerStyle === 'square') filled.push(`M${fmt(x)} ${fmt(y)}h${fmt(sx * size)}v${fmt(sy * size)}h${fmt(-sx * size)}Z`);
                else if (s.cornerStyle === 'circle' || s.cornerStyle === 'ring') {
                    const mark = disk(x + sx * size / 2, y + sy * size / 2, size / 2);
                    if (s.cornerStyle === 'circle') filled.push(mark); else stroked.push(mark);
                } else stroked.push(`M${fmt(x + sx * size)} ${fmt(y)}L${fmt(x)} ${fmt(y)}L${fmt(x)} ${fmt(y + sy * size)}`);
            }
            if (filled.length) d.path(filled.join(''), { fill: s.nodeColor });
            if (stroked.length) d.path(stroked.join(''), { stroke: s.nodeColor, width: Math.max(1, Math.round(s.cornerSize / 6)) });
        }
    },
    onClick: (s, e, p) => editCell(s, e, p, false),
    onDrag: (s, e, p) => editCell(s, e, p, true),
    onDragEnd(s) { delete s.__lastEdited; },
    onAction(s, action) {
        if (action === 'clearFills') fills(s).clear();
        if (action === 'seedFills') { fills(s).clear(); for (const [key, kind] of samples) fills(s).set(key, kind); }
    },
};
