import type { Point } from './types';

export const TAU = Math.PI * 2;
export const rad = (degrees: number) => degrees * Math.PI / 180;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));
export const polar = (x: number, y: number, radius: number, angle: number): Point => ({ x: x + radius * Math.cos(angle), y: y + radius * Math.sin(angle) });
export const fmt = (n: number) => String(Math.round(n * 1000) / 1000);
export const polyline = (points: Point[], close = false) => points.length ? points.map((p, i) => `${i ? 'L' : 'M'}${fmt(p.x)} ${fmt(p.y)}`).join(' ') + (close ? 'Z' : '') : '';
export const polygon = (x: number, y: number, r: number, count: number, angle = -Math.PI / 2) => Array.from({ length: count }, (_, i) => polar(x, y, r, angle + i * TAU / count));
export function arc(x: number, y: number, radius: number, start: number, sweep: number) {
    if (radius <= 0 || sweep === 0) return '';
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI));
    const first = polar(x, y, radius, start);
    let path = `M${fmt(first.x)} ${fmt(first.y)}`;
    for (let i = 1; i <= steps; i++) {
        const p = polar(x, y, radius, start + sweep * i / steps);
        path += ` A${fmt(radius)} ${fmt(radius)} 0 0 ${sweep > 0 ? 1 : 0} ${fmt(p.x)} ${fmt(p.y)}`;
    }
    return path;
}
export function inPolygon(point: Point, vertices: Point[]) {
    let inside = false;
    for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
        const a = vertices[i], b = vertices[j];
        if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}
export function rngFrom(seed: string) {
    let value = 0;
    for (let i = 0; i < seed.length; i++) value = (Math.imul(value, 31) + seed.charCodeAt(i)) >>> 0;
    return () => { value = (Math.imul(value, 1664525) + 1013904223) >>> 0; return value / 4294967296; };
}
const hash = (x: number, y: number, seed: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
export function noise(x: number, y: number, seed: number, octaves = 3, roughness = .5) {
    let result = 0, weight = 1, total = 0;
    for (let i = 0; i < octaves; i++) {
        const ix = Math.floor(x), iy = Math.floor(y);
        const fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        result += weight * mix(mix(hash(ix, iy, seed), hash(ix + 1, iy, seed), u), mix(hash(ix, iy + 1, seed), hash(ix + 1, iy + 1, seed), u), v);
        total += weight; weight *= roughness; x *= 2; y *= 2;
    }
    return result / total;
}
export function blend(a: string, b: string, t: number) {
    const rgb = (hex: string) => { const h = hex.replace('#', ''); return [0, 1, 2].map(i => parseInt(h.length === 3 ? h[i] + h[i] : h.slice(i * 2, i * 2 + 2), 16) || 0); };
    const start = rgb(a), end = rgb(b);
    return '#' + start.map((v, i) => Math.round(mix(v, end[i], clamp(t))).toString(16).padStart(2, '0')).join('');
}
export function ease(t: number, kind: string) {
    if (kind === 'easeIn' || kind === 'exp') return t * t;
    if (kind === 'easeOut') return 1 - (1 - t) ** 2;
    if (kind === 'easeInCubic') return t ** 3;
    if (kind === 'easeOutCubic' || kind === 'expo') return 1 - (1 - t) ** 3;
    if (kind === 'easeInOutCubic') return t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    if (kind === 'easeInOut' || kind === 'smoothstep') return t * t * (3 - 2 * t);
    if (kind === 'smootherstep') return t ** 3 * (t * (6 * t - 15) + 10);
    if (kind === 'sin') return (1 - Math.cos(t * Math.PI)) / 2;
    return t;
}
