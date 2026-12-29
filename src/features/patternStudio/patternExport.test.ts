import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCanvas, DOMMatrix, loadImage, Path2D } from '@napi-rs/canvas';
import { generators } from './engine';
import { renderPattern, restorePattern, serializePattern } from './patternRuntime';

beforeAll(() => {
    vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) });
    vi.stubGlobal('Path2D', Path2D);
    vi.stubGlobal('DOMMatrix', DOMMatrix);
});
afterAll(() => vi.unstubAllGlobals());

describe('transparent pattern PNG assets', () => {
    it.each(generators)('$meta.id excludes a saved preview background without erasing artwork', async generator => {
        // Reproduce existing SQL drafts with an opaque background, not only new defaults.
        const state = restorePattern(generator, JSON.stringify({ __transparent: false, __background: '#ed15cc' }));
        const drawing = renderPattern(generator, state);
        const saved = serializePattern(state);
        const canvas = drawing.toCanvas(.25);
        const png = canvas.toDataURL('image/png');
        expect(png.startsWith('data:image/png;base64,iVBOR')).toBe(true);
        const decoded = await loadImage(png);
        const pixels = createCanvas(decoded.width, decoded.height).getContext('2d');
        pixels.drawImage(decoded, 0, 0);
        const rgba = pixels.getImageData(0, 0, decoded.width, decoded.height).data;
        let transparent = 0, visible = 0;
        for (let i = 3; i < rgba.length; i += 4) {
            if (rgba[i] === 0) transparent++; else visible++;
        }
        expect(transparent).toBeGreaterThan(0);
        expect(visible).toBeGreaterThan(0);
        expect(decoded.width).toBe(Math.round(drawing.width * .25));
        expect(decoded.height).toBe(Math.round(drawing.height * .25));
        expect(serializePattern(state)).toBe(saved);
        expect(drawing.background).toBe('#ed15cc');
        // Preview still honors its backdrop; changing PNG output must not change the draft.
        const preview = createCanvas(decoded.width, decoded.height);
        drawing.renderTo(preview.getContext('2d') as unknown as CanvasRenderingContext2D, { scale: .25 });
        expect(preview.getContext('2d').getImageData(0, 0, 1, 1).data[3]).toBe(255);
    });
});
