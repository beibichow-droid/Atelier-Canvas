import { describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import type { HistoryItem } from '../../types';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { planHistoryWrite } from '../../app/history/historyWritePlan';
import { planHistoryPersistence } from '../../app/history/historyPersistencePlan';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { applyMatte, MATTE_DEFAULTS, matteInputProblem, parseMatteDraft } from './imageMatte';

const defaults = { ...MATTE_DEFAULTS, spill: 0 };
const pixels = (...rgba: number[][]) => new Uint8ClampedArray(rgba.flat());
describe('image matte', () => {
    it('removes a selected colour, preserves unrelated RGBA and never changes the input', () => {
        const source = pixels([0, 255, 0, 255], [180, 40, 70, 137], [0, 255, 0, 0]);
        const before = source.slice(), output = applyMatte(source, 3, 1, 'chroma', defaults).data;
        expect(output[3]).toBe(0); expect([...output.slice(4, 8)]).toEqual([180, 40, 70, 137]); expect(output[11]).toBe(0);
        expect(source).toEqual(before);
    });
    it('supports arbitrary keyed colours and a gradual transition rather than a hard alpha cut', () => {
        const source = pixels([255, 0, 255, 255], [255, 0, 155, 255], [10, 40, 60, 255]);
        const output = applyMatte(source, 3, 1, 'chroma', { ...defaults, color: '#ff00ff' }).data;
        expect(output[3]).toBe(0); expect(output[7]).toBeGreaterThan(0); expect(output[7]).toBeLessThan(255); expect(output[11]).toBe(255);
    });
    it('suppresses green spill only on soft keyed edges and leaves opaque subject colours intact', () => {
        const source = pixels([50, 180, 40, 255], [190, 30, 70, 255]);
        const disabled = applyMatte(source, 2, 1, 'chroma', { ...defaults, softness: 80 }).data;
        const enabled = applyMatte(source, 2, 1, 'chroma', { ...defaults, softness: 80, spill: 100 }).data;
        expect(enabled[1]).toBeLessThan(disabled[1]); expect(enabled[3]).toBe(disabled[3]); expect(enabled.slice(4)).toEqual(disabled.slice(4));
    });
    it('white removal is monotonic in strength and does not key white-looking saturated colour', () => {
        const source = pixels([255, 255, 255, 255], [240, 20, 240, 160], [225, 225, 225, 255]);
        const weak = applyMatte(source, 3, 1, 'white', { ...defaults, tolerance: 20 }).data;
        const strong = applyMatte(source, 3, 1, 'white', { ...defaults, tolerance: 70 }).data;
        expect(strong[3]).toBe(0); expect([...strong.slice(4, 8)]).toEqual([240, 20, 240, 160]); expect(strong[11]).toBeLessThan(weak[11]);
    });
    it('recovers alpha and straight foreground colour from black and white composites', () => {
        const white = pixels([255, 255, 255, 255], [227, 177, 152, 255], [200, 100, 50, 255]);
        const black = pixels([0, 0, 0, 255], [100, 50, 25, 255], [200, 100, 50, 255]);
        const output = applyMatte(white, 3, 1, 'dual', defaults, black).data;
        expect(output[3]).toBe(0); expect(output[7]).toBe(128); expect(output[4]).toBeCloseTo(199, 0); expect([...output.slice(8)]).toEqual([200, 100, 50, 255]);
    });
    it('rejects malformed buffers and mismatched width or height before processing', () => {
        expect(() => applyMatte(pixels([0, 0, 0, 255]), 2, 1, 'white', defaults)).toThrow('尺寸');
        expect(() => applyMatte(pixels([0, 0, 0, 255]), 1, 1, 'dual', defaults)).toThrow('黑白');
        const draft = parseMatteDraft(null); draft.mode = 'dual';
        draft.inputs = { white: { url: '', assetId: 'white', width: 100, height: 200 }, black: { url: '', assetId: 'black', width: 200, height: 100 } };
        expect(matteInputProblem(draft)).toContain('宽、高');
    });
    it('shrinks alpha without multiplying or darkening straight RGB', () => {
        const source = pixels(...Array.from({ length: 25 }, (_, n) => [180, 40, 80, n === 12 ? 0 : 180]));
        const output = applyMatte(source, 5, 5, 'chroma', { ...defaults, erosion: 1, trim: 50 }).data;
        expect(output[7 * 4 + 3]).toBe(0); expect([...output.slice(0, 3)]).toEqual([180, 40, 80]); expect(output[3]).toBeLessThan(180);
    });
    it('removes isolated speckles but preserves connected subject details and faint larger components', () => {
        const source = new Uint8ClampedArray(10 * 10 * 4);
        for (let y = 1; y <= 4; y++) for (let x = 1; x <= 4; x++) source.set([180, 20, 80, 40], (y * 10 + x) * 4);
        source.set([180, 20, 80, 255], (8 * 10 + 8) * 4);
        const output = applyMatte(source, 10, 10, 'chroma', { ...defaults, clean: true }).data;
        expect(output[(8 * 10 + 8) * 4 + 3]).toBe(0); expect(output[(2 * 10 + 2) * 4 + 3]).toBe(40);
    });
    it('normalizes drafts, retains stable assets and excludes expired URLs or arbitrary extra fields', () => {
        const draft = parseMatteDraft(JSON.stringify({ mode: 'wrong', inputs: { source: { url: 'blob:expired', width: 1, height: 1 } }, options: { color: 'invalid', tolerance: 200, erosion: -3, spill: 20 }, key: 'secret' }));
        expect(draft.mode).toBe('chroma'); expect(draft.inputs.source).toBeUndefined(); expect(draft.options).toMatchObject({ color: '#00ff00', tolerance: 100, erosion: 0, spill: 20 });
        expect(JSON.stringify(draft)).not.toContain('secret'); expect(parseMatteDraft('{')).toEqual(parseMatteDraft(null));
    });
    it('keeps exact low-alpha RGB bytes in the exported original PNG', async () => {
        const data = pixels([237, 79, 43, 1], [170, 53, 91, 127]);
        const png = Buffer.from(await (await encodeDualAlphaPng(data, 2, 1)).arrayBuffer()), chunks: Buffer[] = [];
        for (let offset = 8; offset < png.length;) {
            const length = png.readUInt32BE(offset), type = png.toString('ascii', offset + 4, offset + 8);
            if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
            offset += length + 12;
        }
        expect([...inflateSync(Buffer.concat(chunks))]).toEqual([0, ...data]);
    });
    it('preserves original input ids, options and result through cold history and SQL payload updates', () => {
        const draft = parseMatteDraft(JSON.stringify({ mode: 'dual', inputs: { white: { assetId: 'white-original', width: 100, height: 100 }, black: { assetId: 'black-original', width: 100, height: 100 } }, options: { opacity: 62 } }));
        const item: HistoryItem = { id: 'matte-sql', type: 'image', url: '', _assetId: 'transparent-original', thumbnailUrl: 'asset://localhost/thumbnails/matte.webp', status: 'completed', modelName: '本地', time: '', studioTool: 'image-matte', imageMatte: { draft } };
        const [cold] = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(JSON.parse(JSON.stringify(toHistoryUpsertItem(cold)))).toMatchObject({ assetId: 'transparent-original', payload: { studioTool: 'image-matte', imageMatte: { draft: JSON.parse(JSON.stringify(draft)) } } });
        expect(planHistoryPersistence([item], [{ ...item, imageMatte: { draft: { ...draft, options: { ...draft.options, opacity: 70 } } } }]).changed).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_image_matte_v1')).toBe(true);
    });
});
