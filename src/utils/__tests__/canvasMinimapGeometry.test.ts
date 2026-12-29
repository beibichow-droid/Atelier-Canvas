import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { createMinimapProjection, getMinimapContentBounds, minimapMaskPath } from '../canvasMinimapGeometry';

describe('compact minimap projection', () => {
    const nodes = [{ id: 'a', x: -400, y: 200, width: 240, height: 160 }] as CanvasNode[];
    const bounds = getMinimapContentBounds(nodes);
    it('contains both content and viewport, including an empty or distant canvas', () => {
        for (const content of [bounds, null]) for (const zoom of [0.05, 0.56, 1, 4]) {
            const view = { x: 30000, y: -10000, zoom };
            const p = createMinimapProjection(content, 260, 190, 5, view, 1200, 800);
            for (const [x, y] of [[-view.x / zoom, -view.y / zoom], [(1200 - view.x) / zoom, (800 - view.y) / zoom],
                ...(content ? [[content.minX, content.minY], [content.maxX, content.maxY]] : [])]) {
                expect(p.toMinimapX(x)).toBeGreaterThan(0);
                expect(p.toMinimapX(x)).toBeLessThan(260);
                expect(p.toMinimapY(y)).toBeGreaterThan(0);
                expect(p.toMinimapY(y)).toBeLessThan(190);
            }
        }
    });
    it('matches the supplied reference viewBox formula and preserves aspect ratio', () => {
        const p = createMinimapProjection(bounds, 156, 114, 5, { x: 0, y: 0, zoom: 1 }, 1200, 800);
        const b = Math.max(1600 / 156, 800 / 114);
        expect(p.scale).toBeCloseTo(Math.min(156 / (b * 166), 114 / (b * 124)));
        expect(p.toMinimapX(240) - p.toMinimapX(0)).toBeCloseTo(p.toMinimapY(240) - p.toMinimapY(0));
        expect(p.toWorldX(p.toMinimapX(-240))).toBeCloseTo(-240);
        expect(p.toWorldY(p.toMinimapY(470))).toBeCloseTo(470);
    });
    it('transforms a cached node bitmap into the same live world coordinates', () => {
        const base = createMinimapProjection(bounds, 260, 190);
        for (const x of [-50000, 0, 1000]) {
            const p = createMinimapProjection(bounds, 260, 190, 5, { x, y: -200, zoom: 0.56 }, 1200, 800);
            const scale = p.scale / base.scale;
            expect(base.toMinimapX(-400) * scale + p.offsetX - base.offsetX * scale).toBeCloseTo(p.toMinimapX(-400));
            expect(base.toMinimapY(200) * scale + p.offsetY - base.offsetY * scale).toBeCloseTo(p.toMinimapY(200));
            expect(scale).toBeLessThanOrEqual(1);
        }
    });
    it('updates bounds on node move, resize, addition and deletion', () => {
        expect(bounds).toEqual({ minX: -400, minY: 200, maxX: -160, maxY: 360 });
        expect(getMinimapContentBounds([{ ...nodes[0], x: 40, width: 400 }, { ...nodes[0], id: 'b', y: -200 }])).toEqual({ minX: -400, minY: -200, maxX: 440, maxY: 360 });
        expect(getMinimapContentBounds([])).toBeNull();
        expect(getMinimapContentBounds([{ ...nodes[0], x: NaN, y: Infinity, width: Infinity, height: 0 }])).toEqual({ minX: 0, minY: 0, maxX: 200, maxY: 120 });
    });
    it('preserves rectangular corners even for tiny viewports', () => {
        const path = minimapMaskPath(260, 190, { x: 10, y: 20, width: 4, height: 6 });
        expect(path).toBe('M0 0H260V190H0Z M10 20h4v6h-4Z');
        expect(path).not.toMatch(/NaN|Infinity/);
    });
});
