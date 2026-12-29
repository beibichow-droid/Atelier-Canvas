import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { detectPixelGrid, extractPixelPalette, mapPixelPalette, optimizePixels, parsePixelDraft, pixelGridLines, pixelInputProblem, pixelLab, type PixelImage } from './pixelOptimize';

function image(width: number, height: number, pixel: (x: number, y: number) => number[]): PixelImage {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
    return { data, width, height };
}
const draft = () => parsePixelDraft(null);
const colors = (value: PixelImage) => new Set(Array.from({ length: value.width * value.height }, (_, p) => value.data[p * 4 + 3] ? [...value.data.slice(p * 4, p * 4 + 3)].join(',') : '').filter(Boolean));
const palette = [[40, 55, 80], [210, 130, 90], [80, 130, 150], [180, 190, 140], [130, 70, 110]];

describe('pixel conversion and optimization', () => {
    it('detects an 8x enlarged sprite and restores its exact logical pixels without touching the source', () => {
        const logical = image(24, 24, (x, y) => [...palette[(x + y * 2) % palette.length], x < 3 && y < 3 ? 0 : 255]);
        const source = image(192, 192, (x, y) => [...logical.data.slice((Math.floor(y / 8) * 24 + Math.floor(x / 8)) * 4, (Math.floor(y / 8) * 24 + Math.floor(x / 8)) * 4 + 4)]);
        const before = source.data.slice();
        expect(detectPixelGrid(source)).toMatchObject({ columns: 24, rows: 24 });
        const result = optimizePixels(source, draft());
        expect(result.width).toBe(24); expect(result.height).toBe(24); expect(result.data).toEqual(logical.data); expect(source.data).toEqual(before);
    });
    it('recovers a fractional grid with an offset rather than treating each physical pixel as a cell', () => {
        const source = image(224, 224, (x, y) => [...palette[(Math.floor((x + 7) / 8.56) + Math.floor((y + 7) / 8.56) * 2) % 5], 255]);
        expect(detectPixelGrid(source)).toMatchObject({ columns: 26, rows: 26 });
    });
    it('reports undetectable images and provides an explicit manual grid fallback', () => {
        const source = image(16, 12, () => [90, 120, 160, 128]);
        expect(() => optimizePixels(source, draft())).toThrow('手动');
        const settings = draft(); settings.options = { ...settings.options, manual: true, columns: 4, rows: 3, snap: 0 };
        const result = optimizePixels(source, settings);
        expect([result.width, result.height]).toEqual([4, 3]); expect(result.data[3]).toBe(128);
        settings.source = { url: '', assetId: 'source', width: 16, height: 12 }; settings.options.columns = 20;
        expect(pixelInputProblem(settings)).toContain('超过'); expect(() => optimizePixels(source, settings)).toThrow('超过');
    });
    it('keeps grid boundaries ordered and retains equal divisions when no edges exist', () => {
        expect(pixelGridLines(new Float64Array(20), 5, 25)).toEqual([0, 4, 8, 12, 16, 20]);
        const profile = new Float64Array(20); profile[3] = profile[9] = profile[15] = 100;
        const lines = pixelGridLines(profile, 5, 50);
        expect(lines[0]).toBe(0); expect(lines.at(-1)).toBe(20); expect(lines.every((n, i) => !i || n > lines[i - 1])).toBe(true);
    });
    it('median and majority sampling resist noise, while majority respects transparent cell coverage', () => {
        const source = image(16, 8, (x, y) => x < 8 ? x === 4 && y === 4 ? [255, 0, 0, 255] : [40, 80, 150, 255] : x < 11 ? [40, 80, 150, 255] : [0, 0, 0, 0]);
        const settings = draft(); settings.options = { ...settings.options, manual: true, columns: 2, rows: 1, snap: 0, sample: 'median' };
        expect([...optimizePixels(source, settings).data.slice(0, 4)]).toEqual([40, 80, 150, 255]);
        settings.options.sample = 'majority'; const result = optimizePixels(source, settings);
        expect([...result.data.slice(0, 4)]).toEqual([40, 80, 150, 255]); expect(result.data[7]).toBe(0);
    });
    it('only crops the last row or column when square correction is explicitly enabled', () => {
        const source = image(8, 12, (x, y) => [x, y, 20, 255]), settings = draft();
        settings.options = { ...settings.options, manual: true, columns: 2, rows: 3, snap: 0 };
        expect(optimizePixels(source, settings).height).toBe(3);
        settings.options.square = true; const result = optimizePixels(source, settings);
        expect([result.width, result.height]).toEqual([2, 2]); expect([...result.data.slice(-4)]).toEqual([6, 6, 20, 255]);
    });
    it('bounds quantized colours and preserves every original alpha value and image dimension', () => {
        const source = image(48, 40, (x, y) => [x * 5, y * 6, (x + y) * 2, (x * 7 + y * 3) % 256]), settings = draft();
        settings.mode = 'colors'; settings.options.colors = 8;
        const result = optimizePixels(source, settings);
        expect([result.width, result.height]).toEqual([48, 40]); expect(colors(result).size).toBeLessThanOrEqual(8);
        for (let p = 3; p < source.data.length; p += 4) expect(result.data[p]).toBe(source.data[p]);
        expect(optimizePixels(source, settings).data).toEqual(result.data);
    });
    it('does not recolour an image already within the selected palette budget', () => {
        const source = image(5, 1, x => [...palette[x], x * 50 + 1]), settings = draft(); settings.mode = 'colors';
        expect(optimizePixels(source, settings).data).toEqual(source.data);
    });
    it('matches visible pixels exclusively to real template colours and rejects a transparent template', () => {
        const template = image(8, 8, (x, y) => [...palette[(x + y) % 5], x === 0 ? 0 : 255]);
        const source = image(24, 24, (x, y) => [x * 10, y * 10, 90, x * 10 + 1]), settings = draft(); settings.mode = 'palette';
        for (const metric of ['lab', 'rgb'] as const) {
            settings.options.metric = metric; const result = optimizePixels(source, settings, template);
            for (const value of colors(result)) expect(new Set(palette.map(rgb => rgb.join(','))).has(value)).toBe(true);
        }
        expect(extractPixelPalette(template, 3)).toHaveLength(3);
        expect(() => optimizePixels(source, settings, image(8, 8, () => [255, 0, 255, 0]))).toThrow('完全透明');
    });
    it('dithering changes distribution while keeping both transparency and the palette intact', () => {
        const source = image(32, 16, (x, y) => [x * 8, x * 8, x * 8, y === 0 ? 0 : 180]), table = [[0, 0, 0], [255, 255, 255]];
        const plain = mapPixelPalette(source, table, 'rgb', false), dithered = mapPixelPalette(source, table, 'rgb', true);
        expect(dithered.data).not.toEqual(plain.data); expect(colors(dithered)).toEqual(new Set(['0,0,0', '255,255,255']));
        for (let p = 3; p < source.data.length; p += 4) expect(dithered.data[p]).toBe(source.data[p]);
    });
    it('covers partially filled edge blocks and can limit the resulting colours', () => {
        const source = image(17, 11, (x, y) => [x * 12, y * 20, 90, 255]), settings = draft(); settings.mode = 'blocks';
        settings.options = { ...settings.options, blockSize: 4, blockSample: 'center' };
        const result = optimizePixels(source, settings); expect([result.width, result.height]).toEqual([5, 3]); expect(result.data.at(-4)).toBe(192);
        settings.options.blockColors = 3; expect(colors(optimizePixels(source, settings)).size).toBeLessThanOrEqual(3);
    });
    it('handles fully transparent inputs without losing dimensions or invoking an empty quantizer', () => {
        const source = image(20, 14, () => [0, 0, 0, 0]), settings = draft(); settings.mode = 'colors';
        const result = optimizePixels(source, settings); expect(result.data).toEqual(source.data); expect(result.palette).toEqual([]);
        expect(() => optimizePixels({ ...source, data: source.data.slice(4) }, settings)).toThrow('无效');
        expect(pixelLab([255, 255, 255])[0]).toBeCloseTo(100, 2); expect(pixelLab([0, 0, 0])[0]).toBeCloseTo(0, 2);
    });
    it('normalizes drafts and retains both inputs, palette and grid through cold history and SQL payloads', () => {
        const settings = parsePixelDraft(JSON.stringify({ mode: 'palette', source: { url: '', assetId: 'source-original', width: 1024, height: 768 }, template: { url: 'blob:expired', width: 1, height: 1 }, options: { colors: 200, columns: -4 }, key: 'secret' }));
        expect(settings.options).toMatchObject({ colors: 64, columns: 1 }); expect(settings.template).toBeUndefined(); expect(pixelInputProblem(settings)).toContain('参考图'); expect(JSON.stringify(settings)).not.toContain('secret');
        settings.template = { url: '', assetId: 'palette-original', width: 32, height: 32 };
        const item: HistoryItem = { id: 'pixel-optimize-sql', type: 'image', status: 'completed', url: '', _assetId: 'result-original', thumbnailUrl: 'asset://localhost/thumbnails/pixels.webp', modelName: '本地', time: '', studioTool: 'pixel-optimize', pixelOptimize: { draft: settings, palette, grid: { columns: 32, rows: 24, automatic: true } } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'result-original', payload: { studioTool: 'pixel-optimize', pixelOptimize: JSON.parse(JSON.stringify(item.pixelOptimize)) } });
        expect(planHistoryPersistence([item], [{ ...item, pixelOptimize: { ...item.pixelOptimize!, palette: [] } }]).changed).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_pixel_optimize_v1')).toBe(true); expect(parsePixelDraft('{')).toEqual(draft());
    });
});
