import { describe, expect, it } from 'vitest';
import { layoutMaterialRows, layoutMaterialWaterfall, materialAspectRatio } from './batchManageLayout';

describe('material waterfall layout', () => {
    it('uses real dimensions, ratio metadata and stable media fallbacks', () => {
        expect(materialAspectRatio({ type: 'image', width: 900, height: 600, ratio: '1:1' })).toBe(1.5);
        expect(materialAspectRatio({ type: 'image', ratio: '9:16' })).toBe(9 / 16);
        expect(materialAspectRatio({ type: 'image', mjRatio: '4:3' })).toBe(4 / 3);
        expect(materialAspectRatio({ type: 'image', width: NaN, height: 0, ratio: 'auto' })).toBe(1);
        expect(materialAspectRatio({ type: 'video' })).toBe(16 / 9);
        expect(materialAspectRatio({ type: 'audio' })).toBe(1);
        expect(materialAspectRatio({ type: 'image', ratio: '16:9', mjImages: ['a', 'b'] })).toBe(1);
    });

    it('keeps a large mixed catalog within bounds without overlapping tiles', () => {
        const items = Array.from({ length: 1500 }, (_, i) => ({ type: 'image' as const, ratio: ['3:4', '16:9', '1:1'][i % 3] }));
        const { tiles, height } = layoutMaterialWaterfall(items, 1000);
        const lastBottom = new Map<number, number>();
        expect(tiles).toHaveLength(items.length);
        for (const tile of tiles) {
            expect(tile.top).toBeGreaterThanOrEqual(lastBottom.get(tile.left) ?? 0);
            expect(tile.left + tile.width).toBeLessThanOrEqual(1000.001);
            expect(tile.top + tile.height).toBeLessThanOrEqual(height);
            lastBottom.set(tile.left, tile.top + tile.height + 8);
        }
        expect(new Set(tiles.map(tile => tile.height)).size).toBe(3);
    });

    it('handles empty, narrow and extreme-aspect catalogs', () => {
        expect(layoutMaterialWaterfall([], 600).height).toBe(0);
        const layout = layoutMaterialWaterfall([{ type: 'image', ratio: '1:100' }, { type: 'image', ratio: '100:1' }], 100);
        expect(layout.cols).toBe(1);
        expect(layout.tiles.map(tile => tile.height)).toEqual([300, 100 / 3]);
        expect(layout.tiles[1].top).toBe(308);
    });

    it('uses the requested column width and keeps mixed images with captions apart', () => {
        const items = Array.from({ length: 1500 }, (_, i) => ({ type: 'image' as const, ratio: ['3:4', '16:9', '1:1'][i % 3] }));
        const { tiles, height, cols } = layoutMaterialWaterfall(items, 1000, { columnWidth: 200, captionHeight: 28, preserveAspectRatio: true });
        expect(cols).toBe(4);
        expect(tiles[0].width).toBe(244);
        const lastBottom = new Map<number, number>();
        tiles.forEach((tile, index) => {
            expect(tile.height - 28).toBeCloseTo(tile.width / materialAspectRatio(items[index]));
            expect(tile.top).toBeGreaterThanOrEqual(lastBottom.get(tile.left) ?? 0);
            expect(tile.left + tile.width).toBeLessThanOrEqual(1000);
            expect(tile.top + tile.height).toBeLessThanOrEqual(height);
            lastBottom.set(tile.left, tile.top + tile.height + 8);
        });
    });

    it('preserves extreme image proportions when requested without changing defaults', () => {
        const items = [{ type: 'image' as const, ratio: '1:100' }, { type: 'image' as const, ratio: '100:1' }];
        const layout = layoutMaterialWaterfall(items, 100, { captionHeight: 28, preserveAspectRatio: true });
        expect(layout.tiles.map(tile => tile.height)).toEqual([10028, 29]);
        expect(layout.tiles[1].top).toBe(10036);
        expect(layout.height).toBe(10065);
        expect(layoutMaterialWaterfall(items, 100, {})).toEqual(layoutMaterialWaterfall(items, 100));
        expect(layoutMaterialWaterfall(items, 100).tiles.map(tile => tile.height)).toEqual([300, 100 / 3]);
    });

    it('supports custom gallery gaps without changing default spacing', () => {
        const items = [{ type: 'image' as const, ratio: '1:1' }, { type: 'image' as const, ratio: '1:1' }, { type: 'image' as const, ratio: '1:1' }];
        const layout = layoutMaterialWaterfall(items, 424, { columnWidth: 196, gap: 12 });
        expect(layout.cols).toBe(2);
        expect(layout.tiles[0]).toEqual({ left: 0, top: 0, width: 206, height: 206 });
        expect(layout.tiles[1]).toEqual({ left: 218, top: 0, width: 206, height: 206 });
        expect(layout.tiles[2]).toEqual({ left: 0, top: 218, width: 206, height: 206 });
        expect(layout.height).toBe(424);
    });
});

describe('material browser ordered rows', () => {
    it('reflows near-identical landscape thumbnails in order with a left-packed tail at every slider size', () => {
        const items = Array.from({ length: 13 }, (_, i) => ({ type: 'image' as const, width: 256, height: 143 + i % 3 }));
        for (const size of [112, 144, 200, 112]) {
            const { tiles, cols, height } = layoutMaterialRows(items, 1240, size);
            tiles.forEach((tile, i) => {
                expect(tile.left).toBeCloseTo((i % cols) * (tile.width + 8));
                expect(tile.top).toBe(tiles[i - i % cols].top);
                expect(tile.height - 32).toBeCloseTo(tile.width / materialAspectRatio(items[i]));
                expect(tile.left + tile.width).toBeLessThanOrEqual(1240.001);
                expect(tile.top + tile.height).toBeLessThanOrEqual(height);
                if (i >= cols) {
                    const previousRow = tiles.slice(i - i % cols - cols, i - i % cols);
                    expect(tile.top).toBeCloseTo(Math.max(...previousRow.map(t => t.top + t.height)) + 8);
                }
            });
        }
    });

    it('keeps empty, narrow and extreme-ratio rows bounded without changing image proportions', () => {
        expect(layoutMaterialRows([], 600, 144).height).toBe(0);
        const items = [{ type: 'image' as const, ratio: '1:100' }, { type: 'image' as const, ratio: '100:1' }];
        const { tiles, height, cols } = layoutMaterialRows(items, 100, 144);
        expect(cols).toBe(1);
        expect(tiles.map(tile => tile.height)).toEqual([10032, 33]);
        expect(tiles[1].top).toBe(10040);
        expect(height).toBe(10073);
    });
});
