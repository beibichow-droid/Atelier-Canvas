import { button, choice, color, group, range } from './fields';
import { fmt } from './math';
import type { PatternGenerator } from './types';

const square = { width: 2000, height: 2000 };

function ellipse(cx: number, cy: number, rx: number, ry: number) {
    if (rx < .75) return `M${fmt(cx)} ${fmt(cy - ry)}L${fmt(cx)} ${fmt(cy + ry)}`;
    return `M${fmt(cx - rx)} ${fmt(cy)}A${fmt(rx)} ${fmt(ry)} 0 1 1 ${fmt(cx + rx)} ${fmt(cy)}A${fmt(rx)} ${fmt(ry)} 0 1 1 ${fmt(cx - rx)} ${fmt(cy)}`;
}

export const globe: PatternGenerator = {
    meta: { id: 'globe-sphere', label: '经纬球', designSize: square, background: '#15191d' },
    groups: [
        group('椭球', range('axisW', '短轴（水平）', 40, 1800), range('axisH', '长轴（垂直）', 40, 1800)),
        group('线框', range('meridians', '经线数量', 0, 24), range('parallels', '纬线数量', 0, 24), range('lineWidth', '线条粗细', 1, 40), color('lineColor', '线条颜色'), choice('lineCap', '端点', [['butt', '平头'], ['round', '圆头']]), range('dashGap', '虚线间距', 0, 40), range('opacity', '不透明度', .05, 1, .01), button('randomize', '随机线框')),
    ],
    defaults: () => ({ axisW: 1180, axisH: 1480, meridians: 5, parallels: 4, lineWidth: 3.5, lineColor: '#e4ddd0', lineCap: 'butt', dashGap: 0, opacity: 1 }),
    render(d, s, e) {
        const a = Math.max(1, s.axisW) / 2, b = Math.max(1, s.axisH) / 2;
        const meridians = Math.max(0, Math.round(s.meridians)), parallels = Math.max(0, Math.round(s.parallels));
        const curves = [ellipse(e.cx, e.cy, a, b)];
        for (let k = 0; k < meridians; k++) curves.push(ellipse(e.cx, e.cy, a * Math.sin((k * Math.PI) / (2 * meridians)), b));
        for (let k = 0; k < parallels; k++) {
            const latitude = (k - (parallels - 1) / 2) * (Math.PI / (parallels + 1));
            const y = e.cy + b * Math.sin(latitude), half = a * Math.cos(latitude);
            curves.push(`M${fmt(e.cx - half)} ${fmt(y)}L${fmt(e.cx + half)} ${fmt(y)}`);
        }
        d.path(curves.join(''), { stroke: s.lineColor, width: s.lineWidth, opacity: s.opacity, cap: s.lineCap, dash: s.dashGap > 0 ? [s.lineWidth, s.dashGap] : undefined });
    },
    randomize(s) { s.meridians = 2 + Math.floor(Math.random() * 8); s.parallels = 2 + Math.floor(Math.random() * 8); s.axisW = 700 + Math.floor(Math.random() * 700); },
};
