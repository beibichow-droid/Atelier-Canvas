import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '../../types';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { cropProcessImage, extendProcessImage, parseProcessDraft, processInnerStroke, processInputProblem, processOutputSize, resizeProcessImage, runGameImageProcess, type ProcessImage } from './gameImageProcess';

function image(width: number, height: number, pixel: (x: number, y: number) => number[]): ProcessImage {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
    return { data, width, height };
}
const at = (value: ProcessImage, x: number, y: number) => [...value.data.slice((y * value.width + x) * 4, (y * value.width + x) * 4 + 4)];
const settings = () => parseProcessDraft(null);

describe('game image quick and fine processing', () => {
    it('defaults to 144x192 and uses the exact requested extension height, including zero', () => {
        const source = image(5, 7, () => [40, 60, 80, 255]), draft = settings(); draft.options.quickMatte = false;
        expect(processOutputSize(draft)).toEqual({ width: 144, height: 192 });
        for (const extra of [0, 24, 48, 73]) {
            draft.options.quickExtend = extra; const result = runGameImageProcess(source, draft);
            expect([result.width, result.height]).toEqual([144, 144 + extra]);
            expect(result.steps.at(-1)?.label).toBe(extra ? '镜像条带扩展' : '缩放');
        }
    });
    it('keeps every source row when inserting a mirrored strip into a non-multiple-of-three height', () => {
        const source = image(3, 5, (x, y) => [x * 60, y * 40, 20, 255]), before = source.data.slice(), result = extendProcessImage(source, 2);
        expect(result.height).toBe(7);
        for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) expect(at(result, x, y < 3 ? y : y + 2)).toEqual(at(source, x, y));
        expect(at(result, 0, 3)).toEqual(at(source, 2, 1)); expect(at(result, 2, 4)).toEqual(at(source, 0, 2));
        expect(source.data).toEqual(before); expect(extendProcessImage(source, 0)).toBe(source);
        expect(() => extendProcessImage(source, -1)).toThrow('无效');
    });
    it('removes only edge-connected background, retains enclosed green and never mutates input', () => {
        const source = image(7, 7, (x, y) => x >= 1 && x <= 5 && y >= 1 && y <= 5 && !(x === 3 && y === 3) ? [120, 40, 60, 255] : [0, 255, 0, 255]);
        const draft = settings(), before = source.data.slice(); draft.options.quickSize = 35; draft.options.quickExtend = 0;
        const result = runGameImageProcess(source, draft);
        expect(at(result, 0, 0)[3]).toBe(0); expect(at(result, 17, 17)).toEqual([0, 255, 0, 255]); expect(at(result, 7, 7)[3]).toBe(255); expect(source.data).toEqual(before);
    });
    it('skips automatic removal on an already transparent corner so black clothes remain opaque', () => {
        const source = image(4, 4, (x, y) => [0, 0, 0, x && y ? 255 : 0]), draft = settings();
        draft.options.quickSize = 32; draft.options.quickExtend = 0;
        const result = runGameImageProcess(source, draft); expect(at(result, 20, 20)[3]).toBe(255); expect(result.steps[0].label).toBe('已有透明背景');
    });
    it('crops exact margins and rejects ranges that remove every pixel', () => {
        const source = image(6, 5, (x, y) => [x, y, 90, 255]), result = cropProcessImage(source, { left: 2, top: 1, right: 1, bottom: 2 });
        expect([result.width, result.height]).toEqual([3, 2]); expect(at(result, 0, 0)).toEqual([2, 1, 90, 255]); expect(at(result, 2, 1)).toEqual([4, 2, 90, 255]);
        expect(() => cropProcessImage(source, { left: 3, right: 3, top: 0, bottom: 0 })).toThrow('保留');
        const draft = settings(); draft.mode = 'fine'; draft.source = { url: '', assetId: 'source', width: 6, height: 5 }; draft.options.left = 6;
        expect(processInputProblem(draft)).toContain('保留');
    });
    it('centres a proportional resize on transparent padding, while stretch fills the requested canvas', () => {
        const source = image(2, 1, x => [x * 200, 50, 20, 255]);
        const contain = resizeProcessImage(source, 4, 4, true, true), stretch = resizeProcessImage(source, 4, 4, false, true);
        expect(at(contain, 0, 0)[3]).toBe(0); expect(at(contain, 0, 1)).toEqual(at(source, 0, 0)); expect(at(contain, 3, 2)).toEqual(at(source, 1, 0)); expect(at(contain, 0, 3)[3]).toBe(0);
        expect(at(stretch, 3, 3)).toEqual(at(source, 1, 0));
        expect(() => resizeProcessImage(source, 5000, 5000, false, true)).toThrow('尺寸');
    });
    it('uses alpha-weighted smooth sampling without black fringes from transparent neighbours', () => {
        const source = image(2, 1, x => x ? [0, 0, 0, 0] : [240, 100, 40, 255]);
        const result = resizeProcessImage(source, 4, 1, false, false);
        expect(at(result, 1, 0)).toEqual([240, 100, 40, 191]); expect(at(result, 2, 0)).toEqual([240, 100, 40, 64]); expect(at(result, 3, 0)[3]).toBe(0);
    });
    it('applies crop before automatic key selection and all later processing', () => {
        const source = image(8, 8, (x, y) => x < 2 || y < 2 ? [255, 255, 255, 255] : x === 2 || y === 2 ? [0, 255, 0, 255] : [180, 30, 50, 255]);
        const draft = settings(); draft.mode = 'fine'; draft.options = { ...draft.options, left: 2, top: 2, width: 6, height: 6, keepRatio: false, tolerance: 0 };
        const result = runGameImageProcess(source, draft);
        expect(result.steps.map(step => step.label)).toEqual(['裁剪', '连通去底', '缩放']); expect(at(result, 0, 0)[3]).toBe(0); expect(at(result, 2, 2)[3]).toBe(255);
    });
    it('soft matte preserves existing partial alpha and honours a specified background colour', () => {
        const source = image(3, 1, x => [[0, 255, 0, 128], [15, 255, 0, 128], [220, 20, 20, 128]][x]);
        const draft = settings(); draft.mode = 'fine'; draft.options = { ...draft.options, width: 3, height: 1, matte: 'soft', keyMode: 'color', color: '#00ff00', tolerance: 10, softness: 10 };
        const result = runGameImageProcess(source, draft); expect(result.data[3]).toBe(0); expect(result.data[7]).toBe(64); expect(result.data[11]).toBe(128);
    });
    it('paints an eight-neighbour inner ring, keeps original alpha and never expands into empty pixels', () => {
        const source = image(7, 7, (x, y) => [200, 160, 120, x >= 1 && x <= 5 && y >= 1 && y <= 5 ? 200 : 0]), before = source.data.slice();
        const result = processInnerStroke(source, 1, '#123456', false);
        expect(at(result, 1, 1)).toEqual([18, 52, 86, 200]); expect(at(result, 3, 3)).toEqual([200, 160, 120, 200]);
        for (let p = 3; p < before.length; p += 4) expect(result.data[p]).toBe(before[p]);
        expect(source.data).toEqual(before); expect(processInnerStroke(source, 0, '#123456', true)).toBe(source);
    });
    it('repairs only non-zero low-alpha fragments immediately beside the inner ring when requested', () => {
        const source = image(7, 7, (x, y) => [200, 160, 120, x >= 2 && x <= 4 && y >= 2 && y <= 4 ? 255 : x === 1 && y === 3 ? 3 : 0]);
        expect(at(processInnerStroke(source, 1, '#123456', true), 1, 3)).toEqual([18, 52, 86, 255]);
        expect(at(processInnerStroke(source, 1, '#123456', false), 1, 3)[3]).toBe(3);
        expect(at(processInnerStroke(source, 1, '#123456', true), 0, 3)[3]).toBe(0);
    });
    it('normalizes drafts and retains inputs, settings and pipeline through cold memory and SQLite payloads', () => {
        const draft = parseProcessDraft(JSON.stringify({ mode: 'fine', source: { url: '', assetId: 'input-original', width: 1024, height: 768 }, options: { quickSize: 999, left: -10, stroke: 99, color: 'invalid', nearest: false }, key: 'secret' }));
        expect(draft.options).toMatchObject({ quickSize: 512, left: 0, stroke: 16, color: '#00ff00', nearest: false }); expect(JSON.stringify(draft)).not.toContain('secret');
        expect(parseProcessDraft(JSON.stringify({ source: { url: 'blob:expired', width: 10, height: 10 } })).source).toBeUndefined(); expect(parseProcessDraft('{')).toEqual(settings());
        const item: HistoryItem = { id: 'image-process-sql', type: 'image', status: 'completed', url: '', _assetId: 'output-original', thumbnailUrl: 'asset://localhost/thumbnails/process.webp', modelName: '本地', time: '', studioTool: 'image-process', imageProcess: { draft, steps: [{ label: '内描边', width: 256, height: 256 }] } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'output-original', payload: { studioTool: 'image-process', imageProcess: JSON.parse(JSON.stringify(item.imageProcess)) } });
        expect(planHistoryPersistence([item], [{ ...item, imageProcess: { ...item.imageProcess!, steps: [] } }]).changed).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_image_process_v1')).toBe(true);
    });
    it('rejects invalid pixel buffers before processing begins', () => {
        expect(() => runGameImageProcess({ width: 4, height: 4, data: new Uint8ClampedArray(3) }, settings())).toThrow('无效');
        expect(processInputProblem(settings())).toContain('图片');
    });
});
