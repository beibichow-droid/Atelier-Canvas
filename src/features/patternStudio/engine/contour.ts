import { button, choice, color, group, range, seed, toggle } from './fields';
import { clamp, mix, noise, polyline, rngFrom } from './math';
import type { PatternEnvironment, PatternGenerator, PatternState, Point } from './types';

type Level = { level: number; path: string; segments: [Point, Point][] };
const geometryKeys = ['seed', 'peakCount', 'noiseScale', 'gridStep', 'contourLevels', 'octaves', 'roughness'];
const styleKeys = ['lineColor', 'lineWidth', 'lineOpacity', 'isDashed', 'dashLength', 'dashGap', 'glowEffect', 'vignetteEffect', 'highlightColor', 'fillTarget', 'fillType', 'fillColor', 'fillOpacity', 'dotColor', 'dotRadius', 'dotSpacing', 'hatchColor', 'hatchAngle', 'hatchSpacing', 'hatchWidth'];

function trace(segments: [Point, Point][]) {
    const key = (p: Point) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
    const neighbors = new Map<string, number[]>(), used = new Set<number>(), paths: string[] = [];
    segments.forEach((segment, index) => segment.forEach(p => { const id = key(p); if (!neighbors.has(id)) neighbors.set(id, []); neighbors.get(id)!.push(index); }));
    segments.forEach((segment, index) => {
        if (used.has(index)) return;
        const points = [segment[0], segment[1]]; used.add(index);
        let tail = key(segment[1]);
        while (tail !== key(points[0])) {
            const next = neighbors.get(tail)?.find(i => !used.has(i)); if (next === undefined) break;
            used.add(next); const edge = segments[next], point = key(edge[0]) === tail ? edge[1] : edge[0]; points.push(point); tail = key(point);
        }
        paths.push(polyline(points, tail === key(points[0])));
    });
    return paths.join(' ');
}

/** Marching squares samples a scalar terrain once; styling never regenerates it. */
function terrain(s: PatternState, e: PatternEnvironment): Level[] {
    const { width, height } = e;
    const signature = [width, height, ...geometryKeys.map(key => s[key])].join(':');
    if (s.__terrain?.signature === signature) return s.__terrain.levels;
    const cols = Math.ceil(width / s.gridStep), rows = Math.ceil(height / s.gridStep), side = cols + 1, random = rngFrom(String(s.seed));
    const dx = width / cols, dy = height / rows;
    const peaks = Array.from({ length: s.peakCount }, () => ({ x: width * (.25 + random() * .5), y: height * (.25 + random() * .5), radius: Math.min(width, height) * (.12 + random() * .16), weight: .7 + random() * .4 }));
    const field = new Float32Array(side * (rows + 1)); let highest = 0;
    for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
        const x = col * dx, y = row * dy;
        const mountain = peaks.reduce((sum, p) => sum + Math.exp(-((x - p.x) ** 2 + (y - p.y) ** 2) / (2 * p.radius ** 2)) * p.weight, 0) / Math.sqrt(s.peakCount);
        const fade = Math.sqrt(Math.max(0, Math.sin(Math.PI * x / width) * Math.sin(Math.PI * y / height)));
        const value = Math.max(0, mountain + (noise(x * s.noiseScale, y * s.noiseScale, s.seed, s.octaves, s.roughness) - .5) * .48) * fade;
        field[row * side + col] = value; highest = Math.max(highest, value);
    }
    const levels: Level[] = [];
    for (let level = 1; level <= s.contourLevels; level++) {
        const threshold = highest * mix(.12, .94, (level - 1) / Math.max(1, s.contourLevels - 1)), segments: [Point, Point][] = [];
        for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
            const offset = row * side + col, values = [field[offset], field[offset + 1], field[offset + side + 1], field[offset + side]], points = [{ x: col * dx, y: row * dy }, { x: (col + 1) * dx, y: row * dy }, { x: (col + 1) * dx, y: (row + 1) * dy }, { x: col * dx, y: (row + 1) * dy }];
            const cuts: Point[] = [];
            for (let edge = 0; edge < 4; edge++) { const next = (edge + 1) % 4; if ((values[edge] >= threshold) === (values[next] >= threshold)) continue; const t = (threshold - values[edge]) / (values[next] - values[edge]); cuts.push({ x: mix(points[edge].x, points[next].x, t), y: mix(points[edge].y, points[next].y, t) }); }
            if (cuts.length === 2) segments.push([cuts[0], cuts[1]]);
            if (cuts.length === 4) {
                const join = (values.reduce((a, b) => a + b, 0) / 4 >= threshold) === (values[0] >= threshold);
                segments.push(join ? [cuts[0], cuts[1]] : [cuts[0], cuts[3]], join ? [cuts[2], cuts[3]] : [cuts[1], cuts[2]]);
            }
        }
        levels.push({ level, path: trace(segments), segments });
    }
    s.__terrain = { signature, levels }; return levels;
}
export const contour: PatternGenerator = {
    meta: { id: 'contour', label: '等高线', designSize: { width: 2000, height: 2000 }, background: '#e6e2d8' },
    groups: [
        group('地形', seed(), range('peakCount', '峰数', 1, 10), range('noiseScale', '地形尺度', .0008, .008, .0002), range('gridStep', '采样步长', 4, 16), range('contourLevels', '等高层数', 6, 35), range('octaves', '细节层数', 1, 5), range('roughness', '粗糙度', .1, .8, .05)),
        group('线条', color('lineColor', '线条颜色'), range('lineWidth', '线宽', .5, 3.5, .1), range('lineOpacity', '不透明度', .1, 1, .05), toggle('isDashed', '虚线'), range('dashLength', '虚线长度', 1, 30), range('dashGap', '虚线间距', 1, 30), toggle('glowEffect', '柔光描边'), toggle('vignetteEffect', '外层渐隐'), color('highlightColor', '柔光颜色')),
        group('相邻层填充', choice('fillTarget', '填充方向', [['higher', '至更高一层'], ['lower', '至更低一层']]), choice('fillType', '填充类型', [['none', '无'], ['solid', '纯色'], ['dots', '波点'], ['hatch', '斜线']]), color('fillColor', '填充颜色'), range('fillOpacity', '填充不透明度', .05, 1, .05), color('dotColor', '波点颜色'), range('dotRadius', '波点半径', 1, 6), range('dotSpacing', '波点间距', 6, 30), color('hatchColor', '斜线颜色'), range('hatchAngle', '斜线角度', 0, 180), range('hatchSpacing', '斜线间距', 4, 30), range('hatchWidth', '斜线宽度', .5, 4, .1)),
        group('分层编辑', { type: 'note', text: '点选等高线后，样式仅影响该层。取消选中后可调整整体样式。' }, range('hitTolerance', '点选范围', 8, 60), button('contour:clearSelection', '取消选中'), button('contour:resetLine', '恢复此层样式'), button('contour:deleteLine', '删除此层'), button('contour:deleteBelow', '删除更低层'), button('contour:deleteAbove', '删除更高层'), button('randomize', '随机地形')),
    ],
    defaults: () => ({ seed: 2718, peakCount: 3, noiseScale: .002, gridStep: 8, contourLevels: 13, octaves: 3, roughness: .35, lineColor: '#697570', lineWidth: 2.2, lineOpacity: .95, isDashed: false, dashLength: 8, dashGap: 6, glowEffect: false, vignetteEffect: true, highlightColor: '#afac97', fillTarget: 'higher', fillType: 'none', fillColor: '#9caa98', fillOpacity: .22, dotColor: '#89917f', dotRadius: 2, dotSpacing: 18, hatchColor: '#89917f', hatchAngle: 35, hatchSpacing: 18, hatchWidth: 1, hitTolerance: 28, lineStyles: {}, hiddenLevels: [] }),
    init(s) { s.lineStyles ||= {}; if (!Array.isArray(s.hiddenLevels)) s.hiddenLevels = []; },
    readField(s, key) { return s.__selected != null && styleKeys.includes(key) ? s.lineStyles[s.__selected]?.[key] ?? s[key] : s[key]; },
    changeField(s, key, value) {
        if (s.__selected != null && styleKeys.includes(key)) s.lineStyles[s.__selected] = { ...s.lineStyles[s.__selected], [key]: value };
        else { s[key] = value; if (geometryKeys.includes(key)) s.__selected = null; }
    },
    render(d, s, e) {
        const levels = terrain(s, e);
        for (const level of levels) {
            if (s.hiddenLevels.includes(level.level)) continue;
            const style = { ...s, ...s.lineStyles[level.level] }, neighbor = levels[level.level - 1 + (style.fillTarget === 'higher' ? 1 : -1)];
            if (style.fillType !== 'none' && neighbor) {
                const band = `${level.path} ${neighbor.path}`;
                if (style.fillType === 'solid') d.path(band, { fill: style.fillColor, opacity: style.fillOpacity });
                if (style.fillType === 'dots') {
                    d.path(band, { fill: d.texture('dots', style.dotColor, style.dotSpacing, style.dotRadius), opacity: style.fillOpacity });
                }
                if (style.fillType === 'hatch') {
                    d.path(band, { fill: d.texture('hatch', style.hatchColor, style.hatchSpacing, style.hatchWidth, style.hatchAngle), opacity: style.fillOpacity });
                }
            }
            const opacity = style.lineOpacity * (style.vignetteEffect ? mix(.35, 1, level.level / s.contourLevels) : 1);
            if (style.glowEffect) d.path(level.path, { stroke: style.highlightColor, width: style.lineWidth * 5, opacity: opacity * .16 });
            d.path(level.path, { stroke: style.lineColor, width: style.lineWidth, opacity, dash: style.isDashed ? [style.dashLength, style.dashGap] : undefined });
        }
    },
    onClick(s, e, p) {
        let nearest = s.hitTolerance, selected: number | null = null;
        for (const level of terrain(s, e)) {
            if (s.hiddenLevels.includes(level.level)) continue;
            for (const [a, b] of level.segments) {
                const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1));
                const distance = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
                if (distance < nearest) { nearest = distance; selected = level.level; }
            }
        }
        s.__selected = selected; return true;
    },
    onAction(s, action) {
        const selected = s.__selected;
        if (action === 'contour:clearSelection') s.__selected = null;
        if (selected == null) return;
        if (action === 'contour:resetLine') delete s.lineStyles[selected];
        if (action.startsWith('contour:delete')) {
            const hidden = new Set<number>(s.hiddenLevels);
            for (let i = 1; i <= s.contourLevels; i++) if (action === 'contour:deleteLine' && i === selected || action === 'contour:deleteBelow' && i < selected || action === 'contour:deleteAbove' && i > selected) hidden.add(i);
            s.hiddenLevels = [...hidden]; if (hidden.has(selected)) s.__selected = null;
        }
    },
    randomize(s) { s.seed = 1 + Math.floor(Math.random() * 99999999); s.__selected = null; s.lineStyles = {}; s.hiddenLevels = []; },
};
