import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCanvas, loadImage, ImageData as CpuImageData } from '@napi-rs/canvas';
import Zip from 'jszip';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import { parseSequenceDraft, sequencePlan } from './freeSequence';
import { renderFreeSequence, type SequenceOutput } from './freeSequence.worker';

// Exercise the production worker with real CPU PNG pixels; no browser or provider simulation is involved.
beforeAll(() => {
    vi.stubGlobal('OffscreenCanvas', function (width: number, height: number) { const canvas = createCanvas(width, height); return Object.assign(canvas, { convertToBlob: async () => new Blob([await canvas.encode('png')], { type: 'image/png' }) }); });
    vi.stubGlobal('ImageData', CpuImageData);
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close() {} }));
    vi.stubGlobal('FileReader', class { result: ArrayBuffer | null = null; onload: ((event: { target: unknown }) => void) | null = null; onerror: ((event: { target: unknown }) => void) | null = null; readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(result => { this.result = result; this.onload?.({ target: this }); }, () => this.onerror?.({ target: this })); } });
});
afterAll(() => vi.unstubAllGlobals());
const raw = async (duration: number) => {
    const width = 768, height = duration * 128, data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < data.length; p += 4) data.set([0, 255, 0, 255], p);
    for (let i = 0; i < duration * 6; i++) { const ox = i % 6 * 128, oy = Math.floor(i / 6) * 128, x = 14 + i * 3;
        for (let yy = 38; yy < 80; yy++) for (let xx = x; xx < x + 18; xx++) data.set([200, 35 + i * 3, 80, 255], ((oy + yy) * width + ox + xx) * 4);
        for (let yy = 47; yy < 55; yy++) for (let xx = x + 5; xx < x + 11; xx++) data.set([0, 255, 0, 255], ((oy + yy) * width + ox + xx) * 4);
    }
    return encodeDualAlphaPng(data, width, height);
};
const decode = async (blob: Blob) => { const image = await loadImage(Buffer.from(await blob.arrayBuffer())), canvas = createCanvas(image.width, image.height), context = canvas.getContext('2d'); context.drawImage(image, 0, 0); return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data }; };
const gifMetadata = async (blob: Blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer()), frames: { delay: number; disposal: number; transparent: boolean }[] = []; let offset = 13, extension = { delay: 0, disposal: 0, transparent: false }, loop = false;
    if (bytes[10] & 128) offset += 3 * (1 << ((bytes[10] & 7) + 1));
    const subBlocks = () => { while (bytes[offset]) offset += bytes[offset] + 1; offset++; };
    while (offset < bytes.length && bytes[offset] !== 0x3b) {
        const type = bytes[offset++];
        if (type === 0x21) { const kind = bytes[offset++]; if (kind === 0xf9) { extension = { delay: (bytes[offset + 2] | bytes[offset + 3] << 8) * 10, disposal: bytes[offset + 1] >> 2 & 7, transparent: !!(bytes[offset + 1] & 1) }; offset += 6; } else { if (kind === 0xff && new TextDecoder().decode(bytes.slice(offset + 1, offset + 12)) === 'NETSCAPE2.0') loop = true; subBlocks(); } }
        else if (type === 0x2c) { const packed = bytes[offset + 8]; offset += 9; if (packed & 128) offset += 3 * (1 << ((packed & 7) + 1)); offset++; subBlocks(); frames.push({ ...extension }); }
        else throw new Error(`Invalid GIF block ${type}`);
    }
    expect(offset).toBeLessThan(bytes.length); return { frames, loop };
};
describe('free sequence production worker exports', () => {
    it.each([2, 3, 4])('encodes actual PNG/GIF/ZIP for %i seconds with matching frame order, transparency and preserved originals', async duration => {
        const source = await raw(duration), sourceBytes = new Uint8Array(await source.arrayBuffer()), draft = parseSequenceDraft(JSON.stringify({ description: '技术验证动作', duration, post: { every: 5, radius: 1, scale: 50, columns: 3, colors: 16 } })), plan = sequencePlan(duration, draft.post);
        const output = await renderFreeSequence({ source, draft, mode: 'process' }) as SequenceOutput;
        expect(output.cells.map(({ sourceIndex, delayMs }) => ({ sourceIndex, delayMs }))).toEqual(plan); expect(output.previews).toHaveLength(plan.length); expect(output.digest).toMatch(/^[\da-f]{64}$/);
        const atlas = await decode(output.blob), thumb = await decode(output.thumbnail); expect(thumb.width).toBeLessThanOrEqual(512); expect(thumb.height).toBeLessThanOrEqual(512); expect(atlas.data[3]).toBe(0);
        for (const [i, cell] of output.cells.entries()) { const preview = await decode(output.previews[i]); expect(preview.width).toBeLessThanOrEqual(96); const x = Math.floor((14 + cell.sourceIndex * 3 + 8) / 2), y = 25; expect(atlas.data[((cell.y + y) * atlas.width + cell.x + x) * 4 + 3]).toBe(255); }
        const gif = await renderFreeSequence({ source, draft, mode: 'gif' }), meta = await gifMetadata(gif.blob); expect(meta.frames.map(f => f.delay)).toEqual(plan.map(f => f.delayMs)); expect(meta.frames.every(f => f.disposal === 2 && f.transparent)).toBe(true); expect(meta.loop).toBe(true);
        const zipped = await renderFreeSequence({ source, draft, mode: 'zip', prompt: '验证提示词', original: { blob: source, name: 'original.png' } }), zip = await Zip.loadAsync(await zipped.blob.arrayBuffer());
        const index = JSON.parse(await zip.file('index.json')!.async('string')), task = JSON.parse(await zip.file('task.json')!.async('string'));
        expect(index.durationMs).toBe(duration * 1000); expect(index.digest).toBe(output.digest); expect(index.frames.map((f: any) => f.sourceIndex)).toEqual(plan.map(f => f.sourceIndex));
        expect(task).toMatchObject({ description: draft.description, prompt: '验证提示词', post: draft.post }); expect(task).not.toHaveProperty('savedApiKeyId');
        expect(await zip.file('raw-atlas.png')!.async('uint8array')).toEqual(sourceBytes); expect(await zip.file('model-original/original.png')!.async('uint8array')).toEqual(sourceBytes);
        expect(await zip.file('atlas.png')!.async('uint8array')).toEqual(new Uint8Array(await output.blob.arrayBuffer()));
        for (const [i, cell] of output.cells.entries()) { const frame = await decode(new Blob([await zip.file(`frames/frame_${String(i + 1).padStart(4, '0')}.png`)!.async('uint8array')])); expect(frame.width).toBe(cell.width); for (let y = 0; y < frame.height; y++) expect(frame.data.slice(y * frame.width * 4, (y + 1) * frame.width * 4)).toEqual(atlas.data.slice(((cell.y + y) * atlas.width + cell.x) * 4, ((cell.y + y) * atlas.width + cell.x + cell.width) * 4)); }
        if (process.env.FREE_SEQUENCE_EVIDENCE_DIR) { const path = process.env.FREE_SEQUENCE_EVIDENCE_DIR; await mkdir(path, { recursive: true }); for (const [name, blob] of [[`sequence-${duration}s.png`, output.blob], [`sequence-${duration}s.gif`, gif.blob], [`sequence-${duration}s.zip`, zipped.blob]] as const) await writeFile(join(path, name), Buffer.from(await blob.arrayBuffer())); }
    }, 20000);
    it('can retain background and export once-only GIF without a repeat extension', async () => {
        const source = await raw(2), draft = parseSequenceDraft(JSON.stringify({ duration: 2, loop: false, post: { every: 6, skipCutout: true, radius: 0, colors: 0 } }));
        const output = await renderFreeSequence({ source, draft, mode: 'process' }) as SequenceOutput; expect((await decode(output.blob)).data[3]).toBe(255);
        expect((await gifMetadata((await renderFreeSequence({ source, draft, mode: 'gif' })).blob)).loop).toBe(false);
    });
    it('rejects mismatched raw dimensions before processing any frame', async () => {
        const source = await raw(2), draft = parseSequenceDraft(JSON.stringify({ duration: 4 })); await expect(renderFreeSequence({ source, draft, mode: 'process' })).rejects.toThrow('尺寸');
    });
});
