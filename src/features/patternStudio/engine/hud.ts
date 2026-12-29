import { button, choice, color, group, input, range, toggle } from './fields';
import { arc, clamp, polar, rad, TAU } from './math';
import type { PatternGenerator, PatternState, Point } from './types';

const arcDefaults = (index = 0) => ({ name: `弧线 ${index + 1}`, enabled: true, radius: 690 - index * 170, sweepAngle: 228 - index * 37, rotation: -150 + index * 71, offsetX: 0, offsetY: 0, notchEnable: index < 2, notchType: index === 1 ? 'double' : 'single', notchWidth: 22, notchArc: 12, notchDepth: index === 1 ? 24 : -24, notchChamfer: 5, capStyle: 'perpTick', capLength: 20, capAngle: 20, lineWidth: index === 0 ? 5 : 2, strokeColor: ['#d7cfc1', '#ad9276', '#899c9d'][index % 3], dashPattern: index === 2 ? 9 : 0, subLineEnable: index === 0, subLineOffset: 18, subLineWidth: 1 });
const layerKeys = Object.keys(arcDefaults());
function pull(s: PatternState) {
    s.selected = clamp(Math.round(s.selected || 0), 0, Math.max(0, s.layers.length - 1));
    Object.assign(s, s.layers[s.selected] || arcDefaults());
}
function drag(s: PatternState, _e: unknown, p: Point) {
    const layer = s.layers[s.selected]; if (!layer || s.paused) return false;
    if (!s.__drag) { s.__drag = { ...p, ox: layer.offsetX, oy: layer.offsetY }; return false; }
    layer.offsetX = clamp(s.__drag.ox + p.x - s.__drag.x, -500, 500);
    layer.offsetY = clamp(s.__drag.oy + p.y - s.__drag.y, -500, 500); pull(s); return true;
}
export const hud: PatternGenerator = {
    meta: { id: 'hud-lines', label: 'HUD 线条', designSize: { width: 2000, height: 2000 }, background: '#171a1e' },
    groups: [
        group('弧线管理', { ...range('selected', '选中弧线', 1, 64), _oneBased: true }, button('addArc', '新增弧线'), button('duplicateArc', '复制当前'), button('deleteArc', '删除当前'), button('selectPrev', '上一条'), button('selectNext', '下一条')),
        group('当前弧线', input('name', '名称'), toggle('enabled', '显示弧线'), range('radius', '基础半径', 30, 1000), range('sweepAngle', '弧度跨度', 10, 360), range('rotation', '旋转角度', -180, 180), range('offsetX', '中心偏移 X', -500, 500), range('offsetY', '中心偏移 Y', -500, 500), color('strokeColor', '线条颜色'), range('lineWidth', '线宽', .5, 15, .5), range('dashPattern', '虚线间隔', 0, 30)),
        group('缺口与端点', toggle('notchEnable', '启用台阶'), choice('notchType', '台阶类型', [['single', '单台阶'], ['double', '双台阶'], ['band', '闭合带']]), range('notchWidth', '台阶宽度', 5, 120), range('notchArc', '台阶弧度', 1, 120), range('notchDepth', '台阶深度', -60, 60), range('notchChamfer', '过渡角度', -60, 60), choice('capStyle', '端点样式', [['none', '无'], ['angledTick', '斜角'], ['perpTick', '垂直短线'], ['dot', '圆点']]), range('capLength', '端点长度', 2, 40), range('capAngle', '出角角度', -90, 90), toggle('subLineEnable', '启用副线'), range('subLineOffset', '副线偏移', -200, 200), range('subLineWidth', '副线宽度', .5, 10, .5)),
        group('参考层', toggle('frameEnable', '方形外框'), color('frameColor', '外框颜色'), range('frameAlpha', '外框透明度', 0, 1, .01), toggle('crosshairEnable', '中心基准线'), toggle('tickEnable', '圆周刻度'), range('tickCount', '刻度数量', 4, 240), range('tickMajorEvery', '主刻度间隔', 1, 24), range('tickR0', '刻度内径', 100, 990, 5), range('tickR1', '刻度外径', 100, 990, 5), toggle('cornerEnable', '四角角标'), range('cornerLength', '角标长度', 20, 300, 5), color('gridColor', '参考层颜色'), range('gridWidth', '参考层线宽', .5, 6, .5)),
        group('标注与操作', toggle('textEnable', '状态文字'), color('textColor', '文字颜色'), choice('textFormat', '文字内容', [['degrees', '角度 / 半径'], ['percent', '跨度百分比']]), toggle('showSelection', '选中辅助环'), toggle('paused', '锁定弧线拖动'), button('resetArc', '重置此弧线'), button('deleteAbove', '删除上方弧线'), button('deleteBelow', '删除下方弧线'), button('deleteAll', '清空弧线'), button('resetAll', '恢复弧线组合'), button('randomize', '随机弧线组合')),
    ],
    defaults: () => ({ seed: 29, frameEnable: false, frameColor: '#b7b1a4', frameMargin: .16, frameAlpha: .35, crosshairEnable: true, tickEnable: true, tickCount: 48, tickMajorEvery: 4, tickR0: 792, tickR1: 817, cornerEnable: true, cornerLength: 42, gridColor: '#8c9292', gridWidth: 1, gridArm: 100, gridGap: 28, gridRing: 12, showSelection: false, textEnable: true, textColor: '#b1b3aa', textSize: 22, textFormat: 'degrees', selected: 0, paused: false, layers: [arcDefaults(0), arcDefaults(1), arcDefaults(2)] }),
    init(s) { if (!Array.isArray(s.layers)) s.layers = [arcDefaults()]; pull(s); },
    recompute(s, key) { if (layerKeys.includes(key) && s.layers[s.selected]) s.layers[s.selected][key] = s[key]; if (key === 'selected') pull(s); return true; },
    render(d, s, e) {
        const reference = { stroke: s.gridColor, width: s.gridWidth };
        if (s.frameEnable) { const margin = 160; d.rect(margin, margin, e.width - margin * 2, e.height - margin * 2, { stroke: s.frameColor, width: s.gridWidth, opacity: s.frameAlpha }); }
        if (s.cornerEnable) for (const x of [-1, 1]) for (const y of [-1, 1]) {
            const px = e.cx + x * 840, py = e.cy + y * 840;
            d.line([{ x: px - x * s.cornerLength, y: py }, { x: px, y: py }, { x: px, y: py - y * s.cornerLength }], reference);
        }
        if (s.crosshairEnable) {
            for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) d.line([polar(e.cx, e.cy, s.gridGap, angle), polar(e.cx, e.cy, s.gridArm, angle)], reference);
            d.circle(e.cx, e.cy, s.gridRing, reference);
        }
        if (s.tickEnable) for (let i = 0; i < s.tickCount; i++) {
            const a = i * TAU / s.tickCount, major = i % s.tickMajorEvery === 0;
            d.line([polar(e.cx, e.cy, major ? s.tickR0 : (s.tickR0 + s.tickR1) / 2, a), polar(e.cx, e.cy, s.tickR1, a)], reference);
        }
        s.layers.forEach((layer: PatternState, index: number) => {
            if (!layer.enabled) return;
            const cx = e.cx + layer.offsetX, cy = e.cy + layer.offsetY, start = rad(layer.rotation), sweep = rad(layer.sweepAngle);
            const style = { stroke: layer.strokeColor, width: layer.lineWidth, dash: layer.dashPattern > 0 ? [layer.dashPattern * 2, layer.dashPattern] : undefined };
            const points: Point[] = [], samples = Math.max(8, Math.ceil(layer.sweepAngle));
            for (let k = 0; k <= samples; k++) {
                const position = k / samples * layer.sweepAngle;
                const centers = layer.notchType === 'double' ? [layer.sweepAngle / 3, layer.sweepAngle * 2 / 3] : [layer.sweepAngle / 2];
                const distance = Math.min(...centers.map(c => Math.abs(position - c)));
                const transition = Math.max(1, Math.abs(layer.notchChamfer));
                const depth = layer.notchEnable ? layer.notchDepth * clamp((Math.max(layer.notchWidth, layer.notchArc) / 2 - distance) / transition) : 0;
                points.push(polar(cx, cy, layer.radius + depth, start + sweep * k / samples));
            }
            d.line(points, style);
            if (layer.notchEnable && layer.notchType === 'band') d.path(arc(cx, cy, Math.max(1, layer.radius + layer.notchDepth), start, sweep), style);
            if (layer.subLineEnable) d.path(arc(cx, cy, Math.max(1, layer.radius + layer.subLineOffset), start, sweep), { ...style, width: layer.subLineWidth, opacity: .55 });
            for (const a of [start, start + sweep]) {
                const p = polar(cx, cy, layer.radius, a);
                if (layer.capStyle === 'dot') d.circle(p.x, p.y, layer.capLength / 2, { fill: layer.strokeColor });
                else if (layer.capStyle !== 'none') { const direction = a + (layer.capStyle === 'angledTick' ? rad(layer.capAngle) : 0); d.line([polar(p.x, p.y, -layer.capLength / 2, direction), polar(p.x, p.y, layer.capLength / 2, direction)], style); }
            }
            if (s.showSelection && index === s.selected) d.circle(cx, cy, layer.radius + 10, { stroke: s.gridColor, width: 1, dash: [4, 8], opacity: .5 });
            if (s.textEnable) d.text(s.textFormat === 'percent' ? `${Math.round(layer.sweepAngle / 3.6)}%` : `R${Math.round(layer.radius)} / ${Math.round(layer.sweepAngle)}°`, e.cx, 1770 + index * s.textSize * 1.5, s.textSize, s.textColor);
        });
    },
    onClick(s, e, p) {
        let distance = 35, found = -1;
        s.layers.forEach((layer: PatternState, index: number) => { const delta = Math.abs(Math.hypot(p.x - e.cx - layer.offsetX, p.y - e.cy - layer.offsetY) - layer.radius); if (layer.enabled && delta < distance) { distance = delta; found = index; } });
        if (found < 0) return false; s.selected = found; pull(s); return true;
    },
    onDrag: drag,
    onDragEnd(s) { delete s.__drag; },
    onAction(s, action) {
        const index = s.selected;
        if (action === 'addArc' && s.layers.length < 64) { s.layers.push(arcDefaults(s.layers.length % 4)); s.selected = s.layers.length - 1; }
        if (action === 'duplicateArc' && s.layers[index] && s.layers.length < 64) { s.layers.splice(index + 1, 0, { ...s.layers[index], name: `${s.layers[index].name} 副本` }); s.selected++; }
        if (action === 'deleteArc') s.layers.splice(index, 1);
        if (action === 'deleteAbove') { s.layers = s.layers.slice(index); s.selected = 0; }
        if (action === 'deleteBelow') s.layers = s.layers.slice(0, index + 1);
        if (action === 'deleteAll') s.layers = [];
        if (action === 'resetArc' && s.layers[index]) s.layers[index] = arcDefaults(index % 4);
        if (action === 'resetAll') s.layers = [arcDefaults(0), arcDefaults(1), arcDefaults(2)];
        if (action === 'selectPrev') s.selected--;
        if (action === 'selectNext') s.selected++;
        pull(s);
    },
    randomize(s) { s.layers = Array.from({ length: 3 + Math.floor(Math.random() * 3) }, (_, i) => ({ ...arcDefaults(i % 4), radius: 170 + i * 115, rotation: Math.floor(Math.random() * 360) - 180, sweepAngle: 90 + Math.floor(Math.random() * 230) })); pull(s); },
};
