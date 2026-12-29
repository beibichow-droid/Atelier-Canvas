import { button, choice, color, group, range, seed, toggle } from './fields';
import { blend, noise, rad } from './math';
import type { PatternEnvironment, PatternGenerator, Point } from './types';

const size = { width: 1920, height: 1080 };
const rotate = (x: number, y: number, angle: number, e: PatternEnvironment): Point => ({ x: e.cx + x * Math.cos(angle) - y * Math.sin(angle), y: e.cy + x * Math.sin(angle) + y * Math.cos(angle) });
export const wave: PatternGenerator = {
    meta: { id: 'waveTexture', label: '波浪纹理', designSize: size, background: '#e9e3d8' },
    groups: [
        group('波形与排列', range('angle', '整体旋转', -90, 90), range('spacing', '线条间距', 5, 80), range('amplitude', '波幅', 0, 100), range('frequency', '频率', .002, .05, .001), choice('waveType', '波形', [['sine', '正弦'], ['fbm', '自然起伏'], ['mix', '混合']]), toggle('mirror', '交替镜像')),
        group('笔触与色彩', range('lineWidth', '线宽', .5, 15, .5), color('lineColor', '线条颜色'), range('lineAlpha', '不透明度', .05, 1, .01), toggle('gradient', '逐线渐变'), color('color2', '终点颜色')),
        group('细节', range('noiseAmount', '噪声混合', 0, 1, .01), range('noiseScale', '噪声尺度', .0005, .02, .0005), range('noiseOctaves', '细节层数', 1, 6), seed(), range('sampling', '采样步长', 1, 20), range('maxLines', '线条上限（0 为铺满）', 0, 400), button('randomize', '随机波形')),
    ],
    defaults: () => ({ angle: -16, spacing: 32, amplitude: 54, frequency: .006, lineWidth: 2, lineColor: '#585c5c', waveType: 'mix', noiseAmount: .3, noiseScale: .003, noiseOctaves: 3, seed: 103, sampling: 5, maxLines: 0, lineAlpha: .9, gradient: true, color2: '#b79978', mirror: false }),
    render(d, s, e) {
        const extent = Math.hypot(e.width, e.height) / 2 + s.amplitude * 2, angle = rad(s.angle);
        const count = Math.min(s.maxLines || 400, Math.ceil(extent * 2 / s.spacing));
        for (let row = 0; row <= count; row++) {
            const y = (row - count / 2) * s.spacing, points: Point[] = [];
            for (let x = -extent; x <= extent; x += s.sampling) {
                const sine = Math.sin(x * s.frequency), n = noise(x * s.noiseScale + 40, row * .047, s.seed, s.noiseOctaves) * 2 - 1;
                const offset = s.amplitude * (s.waveType === 'fbm' ? n : s.waveType === 'mix' ? sine * (1 - s.noiseAmount) + n * s.noiseAmount : sine);
                points.push(rotate(x, y + offset * (s.mirror && row % 2 ? -1 : 1), angle, e));
            }
            d.line(points, { stroke: s.gradient ? blend(s.lineColor, s.color2, row / Math.max(1, count)) : s.lineColor, width: s.lineWidth, opacity: s.lineAlpha });
        }
    },
    randomize(s) { s.seed = 1 + Math.floor(Math.random() * 99999); s.angle = Math.floor(Math.random() * 90) - 45; s.amplitude = 20 + Math.floor(Math.random() * 60); },
};
export const lines: PatternGenerator = {
    meta: { id: 'linePattern', label: '重复线条', designSize: size, background: '#181b21' },
    groups: [
        group('线条排列', choice('direction', '排列方向', [['horizontal', '横向'], ['vertical', '纵向'], ['diagonal', '斜向'], ['dot', '点线']]), range('angle', '倾斜角度', 5, 85), range('spacing', '线条间距', 2, 300), range('lineWidth', '线宽', 1, 100)),
        group('笔触', color('lineColor', '线条颜色'), range('lineAlpha', '不透明度', .05, 1, .01), toggle('dashOn', '虚线'), range('dashLen', '虚线长度', 1, 60), range('dashGap', '虚线间隔', 1, 60), button('randomize', '随机排列')),
    ],
    defaults: () => ({ direction: 'diagonal', angle: 28, lineWidth: 2, spacing: 30, lineColor: '#c9c4b9', lineAlpha: .82, dashOn: true, dashLen: 38, dashGap: 9 }),
    render(d, s, e) {
        const extent = Math.hypot(e.width, e.height) / 2, angle = rad(s.direction === 'horizontal' ? 0 : s.direction === 'vertical' ? 90 : s.angle);
        const count = Math.ceil(extent * 2 / s.spacing);
        for (let i = 0; i <= count; i++) {
            const y = (i - count / 2) * s.spacing;
            d.line([rotate(-extent, y, angle, e), rotate(extent, y, angle, e)], { stroke: s.lineColor, width: s.lineWidth, opacity: s.lineAlpha, cap: s.direction === 'dot' ? 'round' : 'butt', dash: s.direction === 'dot' ? [.01, s.dashGap + s.lineWidth] : s.dashOn ? [s.dashLen, s.dashGap] : undefined });
        }
    },
    randomize(s) { s.angle = 15 + Math.floor(Math.random() * 60); s.spacing = 12 + Math.floor(Math.random() * 50); },
};
