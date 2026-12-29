import { button, choice, color, group, range } from './fields';
import { clamp, polygon, polyline, rad } from './math';
import type { PatternGenerator } from './types';

const square = { width: 2000, height: 2000 };

type Rgba = { r: number; g: number; b: number; a: number };

export function readColor(input: unknown): Rgba {
    const text = String(input || '').trim();
    const fn = text.match(/^rgba?\(([^)]+)\)$/i);
    if (fn) {
        const parts = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        if (parts.length >= 3) return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    }
    let hex = text.startsWith('#') ? text.slice(1) : '';
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map(char => char + char).join('');
    if (hex.length === 6 || hex.length === 8) {
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
        };
    }
    return { r: 170, g: 170, b: 170, a: 1 };
}

export function mixColor(start: Rgba, end: Rgba, t: number): string {
    const channel = (a: number, b: number) => Math.round(a + (b - a) * t);
    const alpha = Math.round((start.a + (end.a - start.a) * t) * 1000) / 1000;
    return `rgba(${channel(start.r, end.r)},${channel(start.g, end.g)},${channel(start.b, end.b)},${alpha})`;
}

export const nestedPolygons: PatternGenerator = {
    meta: { id: 'nested-polygons', label: '嵌套多边形', designSize: square, background: '#171a20' },
    groups: [
        group('嵌套', range('sides', '边数', 3, 12), range('maxRadius', '最大半径', 1, 2000), range('radiusStep', '半径步差', 1, 500), range('layers', '嵌套圈数', 1, 80), range('rotationStep', '逐圈旋转', -360, 360, .5, '°')),
        group('描边', range('strokeWidth', '描边宽度', .1, 30, .1), choice('colorMode', '颜色模式', [['solid', '纯色'], ['gradient', '逐圈过渡']]), color('strokeColor', '描边颜色'), color('gradientStart', '最外圈颜色'), color('gradientEnd', '最内圈颜色'), range('endAlpha', '最内圈不透明度', 0, 1, .01), button('randomize', '随机嵌套')),
    ],
    defaults: () => ({ sides: 5, maxRadius: 820, radiusStep: 48, layers: 16, rotationStep: -2.5, strokeWidth: 2.2, colorMode: 'gradient', strokeColor: '#d9d2c4', gradientStart: '#f4efe6', gradientEnd: '#9aa7a2', endAlpha: .08 }),
    render(d, s, e) {
        const step = Math.max(1, s.radiusStep);
        const limit = Math.max(1, Math.ceil(Math.max(1, s.maxRadius) / step));
        const count = clamp(Math.floor(s.layers) || 1, 1, limit);
        const outer = readColor(s.gradientStart);
        const inner = readColor(s.gradientEnd);
        inner.a *= clamp(s.endAlpha, 0, 1);
        const sides = clamp(Math.round(s.sides), 3, 12);
        for (let i = 0; i < count; i++) {
            const radius = s.maxRadius - step * i;
            if (radius <= 0) break;
            const tint = s.colorMode === 'gradient' ? mixColor(outer, inner, count <= 1 ? 0 : i / (count - 1)) : s.strokeColor;
            d.path(polyline(polygon(e.cx, e.cy, radius, sides, rad(i * s.rotationStep - 90)), true), { stroke: tint, width: s.strokeWidth });
        }
    },
    randomize(s) { s.sides = 3 + Math.floor(Math.random() * 6); s.rotationStep = Math.round((Math.random() * 16 - 8) * 2) / 2; s.layers = 8 + Math.floor(Math.random() * 14); },
};
