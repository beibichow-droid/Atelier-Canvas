import { button, choice, color, group, range, seed, toggle } from './fields';
import { arc, blend, ease, mix, polar, rad, rngFrom, TAU } from './math';
import type { PatternGenerator } from './types';

const square = { width: 2000, height: 2000 };
export const concentric: PatternGenerator = {
    meta: { id: 'concentric-circle', label: '同心圆', designSize: square, background: '#171a20' },
    groups: [
        group('圆环布局', range('count', '圆数量', 1, 100), range('minRadius', '最小半径', 0, 2000), range('maxRadius', '最大半径', 0, 2000), range('minStroke', '最内圈描边', .1, 30, .1), range('maxStroke', '最外圈描边', 0, 30, .1)),
        group('弧线节奏', range('arcAngle', '绘制角度', 0, 360), range('startAngle', '起始角度', 0, 360), range('angleStep', '逐圈旋转', -180, 180), range('spans', '扇区数量', 1, 36), range('sectorGap', '扇区间隔', 0, 90), choice('lineType', '线条类型', [['solid', '实线'], ['dash', '虚线'], ['dot', '点线']]), range('dashLength', '虚线长度', 1, 100), range('gapLength', '虚线间隔', 1, 100)),
        group('分布与色彩', choice('radiusMode', '半径分布', [['arithmetic', '均匀'], ['geometric', '等比'], ['eased', '缓动']]), choice('easeName', '缓动曲线', [['linear', '线性'], ['easeIn', '缓入'], ['easeOut', '缓出'], ['easeInOut', '缓入缓出'], ['easeInCubic', '三次缓入'], ['easeOutCubic', '三次缓出'], ['easeInOutCubic', '三次缓入缓出'], ['smoothstep', '平滑'], ['smootherstep', '柔和平滑'], ['expo', '指数']]), color('strokeColor', '描边颜色'), choice('gradientType', '渐变类型', [['none', '单色'], ['ramp', '逐圈色阶'], ['linear', '线性'], ['radial', '径向']]), color('colorEnd', '终点颜色'), range('gradientAngle', '渐变角度', 0, 360), toggle('gradientOneWay', '单向渐变'), toggle('cornerMarks', '四角标记'), range('markSize', '标记尺寸', 1, 40), button('randomize', '随机组合')),
    ],
    defaults: () => ({ count: 14, minRadius: 180, maxRadius: 735, minStroke: 7, maxStroke: 2, arcAngle: 292, startAngle: 35, angleStep: 3, spans: 2, sectorGap: 12, lineType: 'solid', dashLength: 14, gapLength: 8, strokeColor: '#ece5d8', colorEnd: '#ac9472', gradientType: 'ramp', gradientAngle: 35, gradientOneWay: true, radiusMode: 'eased', easeName: 'smoothstep', cornerMarks: false, markSize: 7 }),
    render(d, s, e) {
        for (let i = 0; i < s.count; i++) {
            const t = i / Math.max(1, s.count - 1), radius = s.radiusMode === 'geometric' ? Math.max(1, s.minRadius) * (Math.max(1, s.maxRadius) / Math.max(1, s.minRadius)) ** t : mix(s.minRadius, s.maxRadius, s.radiusMode === 'eased' ? ease(t, s.easeName) : t);
            const shade = s.gradientType === 'ramp' ? blend(s.strokeColor, s.colorEnd, s.gradientOneWay ? t : 1 - Math.abs(t * 2 - 1)) : ['linear', 'radial'].includes(s.gradientType) ? d.gradient(s.strokeColor, s.colorEnd, s.gradientType, s.gradientAngle) : s.strokeColor;
            const width = mix(s.minStroke, s.maxStroke, t), span = s.arcAngle / s.spans;
            for (let j = 0; j < s.spans; j++) d.path(arc(e.cx, e.cy, radius, rad(s.startAngle + i * s.angleStep + j * span), rad(Math.max(0, span - s.sectorGap))), { stroke: shade, width, cap: s.lineType === 'dot' ? 'round' : 'butt', dash: s.lineType === 'solid' ? undefined : [s.lineType === 'dot' ? .01 : s.dashLength, s.gapLength] });
        }
        if (s.cornerMarks) for (const x of [60, e.width - 60]) for (const y of [60, e.height - 60]) d.circle(x, y, s.markSize, { fill: s.colorEnd });
    },
    randomize(s) { s.count = 8 + Math.floor(Math.random() * 24); s.arcAngle = 210 + Math.floor(Math.random() * 150); s.angleStep = Math.floor(Math.random() * 17) - 8; },
};

export const scaleCircle: PatternGenerator = {
    meta: { id: 'scale-circle', label: '刻度圆', designSize: square, background: '#151a1c' },
    groups: [
        group('刻度布局', choice('count', '线段数量', [360, 180, 120, 72, 60, 40, 36, 24, 20].map(n => [n, `${n} 条`])), range('radius', '圆环半径', 1, 1000), range('rayLength', '线段长度', 1, 800), choice('alignment', '对齐基准', [['center', '居中'], ['inner', '向内'], ['outer', '向外']]), range('arcAngle', '圆弧跨度', 10, 360), range('rotation', '起始旋转', 0, 360)),
        group('线条样式', range('strokeWidth', '线宽', .5, 60, .5), color('color', '线条颜色'), range('opacity', '不透明度', 0, 1, .01), choice('lineCap', '端点', [['butt', '平头'], ['round', '圆头']]), range('dashGap', '虚线分割', 0, 20)),
        group('节奏与标注', range('majorInterval', '主刻度间隔', 0, 20), range('majorScale', '主刻度倍率', 1, 4, .1), range('waveFreq', '波浪频次', 0, 36), range('waveAmp', '波浪幅度', 0, 200), range('jitter', '长度扰动', 0, 1, .01), seed(), toggle('guideRings', '参考圆环'), toggle('centerDot', '中心圆点'), range('centerDotRadius', '圆点半径', 1, 50), range('labelInterval', '标注间隔', 0, 60), range('labelRadius', '标注半径', 1, 1000), range('labelSize', '标注字号', 8, 64), toggle('labelRotate', '标注随圆旋转'), toggle('cornerMarks', '四角标记'), button('randomize', '随机节奏')),
    ],
    defaults: () => ({ count: 72, radius: 610, rayLength: 66, alignment: 'inner', arcAngle: 300, rotation: 120, strokeWidth: 5, lineCap: 'round', dashGap: 0, color: '#bbcec4', opacity: 1, majorInterval: 6, majorScale: 2, waveFreq: 3, waveAmp: 14, jitter: 0, guideRings: true, centerDot: true, centerDotRadius: 8, labelInterval: 6, labelRadius: 680, labelSize: 22, labelRotate: false, cornerMarks: false, seed: 27 }),
    render(d, s, e) {
        const random = rngFrom(String(s.seed)), count = Number(s.count), step = s.arcAngle / (s.arcAngle === 360 ? count : Math.max(1, count - 1));
        for (let i = 0; i < count; i++) {
            const angle = rad(s.rotation + i * step), major = s.majorInterval > 0 && i % s.majorInterval === 0;
            const length = Math.max(1, s.rayLength * (major ? s.majorScale : 1) * (1 + s.jitter * (random() * 2 - 1)) + Math.sin(i / count * TAU * s.waveFreq) * s.waveAmp);
            const inner = s.radius - (s.alignment === 'inner' ? length : s.alignment === 'center' ? length / 2 : 0);
            d.line([polar(e.cx, e.cy, inner, angle), polar(e.cx, e.cy, inner + length, angle)], { stroke: s.color, width: s.strokeWidth, opacity: s.opacity, cap: s.lineCap, dash: s.dashGap > 0 ? [s.dashGap, s.dashGap] : undefined });
            if (s.labelInterval > 0 && i % s.labelInterval === 0) { const p = polar(e.cx, e.cy, s.labelRadius, angle); d.text(String(Math.round(i * step)), p.x, p.y, s.labelSize, s.color, s.labelRotate ? s.rotation + i * step + 90 : 0); }
        }
        if (s.guideRings) d.path(arc(e.cx, e.cy, Math.max(1, s.radius - s.rayLength * s.majorScale - 35), rad(s.rotation), rad(s.arcAngle)), { stroke: s.color, width: 1, opacity: .4 });
        if (s.centerDot) d.circle(e.cx, e.cy, s.centerDotRadius, { fill: s.color });
        if (s.cornerMarks) for (const x of [80, e.width - 80]) for (const y of [80, e.height - 80]) d.dot(x, y, 8, 'cross', { fill: s.color });
    },
    randomize(s) { s.seed = 1 + Math.floor(Math.random() * 99999); s.waveFreq = Math.floor(Math.random() * 8); s.arcAngle = 180 + Math.floor(Math.random() * 180); },
};
