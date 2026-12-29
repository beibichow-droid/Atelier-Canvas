import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCanvas, DOMMatrix, loadImage, Path2D } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { patternTools } from '../patternStudio/patternCatalog';
import { prepareToolboxRun, type ToolboxRunContext } from './toolboxService';

const outputs = vi.hoisted(() => new Map<string, Blob>());
vi.mock('../patternStudio/patternResult', () => ({ storePatternResult: async (blob: Blob, name: string, size: object) => { outputs.set(name, blob); return { url: `blob:${name}`, ...size }; } }));
beforeAll(() => {
    vi.stubGlobal('document', { createElement: () => {
        const canvas = createCanvas(1, 1);
        Object.assign(canvas, { toBlob: (done: (blob: Blob) => void) => done(new Blob([canvas.toBuffer('image/png')], { type: 'image/png' })) });
        return canvas;
    } });
    vi.stubGlobal('Path2D', Path2D); vi.stubGlobal('DOMMatrix', DOMMatrix);
});
afterAll(async () => {
    if (process.env.TOOLBOX_ACCEPTANCE_OUTPUT && outputs.size) {
        const canvas = createCanvas(1200, 5 * 240), ctx = canvas.getContext('2d');
        ctx.fillStyle = '#242427'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        for (const [index, [name, blob]] of [...outputs].entries()) {
            const image = await loadImage(Buffer.from(await blob.arrayBuffer())), x = index % 4 * 300, y = Math.floor(index / 4) * 240;
            const scale = Math.min(270 / image.width, 185 / image.height);
            ctx.fillStyle = '#ffffff'; ctx.font = '14px sans-serif'; ctx.fillText(patternTools.find(tool => tool.label === name)?.id || name, x + 15, y + 24);
            ctx.drawImage(image, x + 15, y + 36, image.width * scale, image.height * scale);
        }
        mkdirSync(process.env.TOOLBOX_ACCEPTANCE_OUTPUT, { recursive: true });
        writeFileSync(join(process.env.TOOLBOX_ACCEPTANCE_OUTPUT, 'toolbox-patterns.png'), canvas.toBuffer('image/png'));
    }
    vi.unstubAllGlobals();
});
describe('real toolbox PNG generation', () => {
    it.each(patternTools)('$id renders nonempty transparent pixels through the callable service', async tool => {
        const unused = vi.fn(() => { throw new Error('local tools must not call a provider'); });
        const context = { image: unused, video: unused, model: unused, editImage: unused, progress: unused, remoteTask: unused } as ToolboxRunContext;
        const prepared = await prepareToolboxRun(tool.id, {}, context);
        const output = await prepared.run(`test-${tool.id}`);
        const blob = outputs.get(tool.label)!;
        expect(blob.size).toBeGreaterThan(100);
        const image = await loadImage(Buffer.from(await blob.arrayBuffer()));
        expect(image.width).toBe(output.width); expect(image.height).toBe(output.height);
        const canvas = createCanvas(image.width, image.height), ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
        const data = ctx.getImageData(0, 0, image.width, image.height).data;
        let visible = 0, transparent = 0;
        for (let index = 3; index < data.length; index += 4) { if (data[index]) visible++; else transparent++; }
        expect(visible).toBeGreaterThan(0); expect(transparent).toBeGreaterThan(0); expect(unused).not.toHaveBeenCalled();
    });
});
