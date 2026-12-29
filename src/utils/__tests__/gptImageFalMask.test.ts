import { afterEach, expect, it, vi } from 'vitest';
import { prepareGptImageFalMask } from '../gptImage2Fal';
import { buildGptImageFalPayload } from '../../hooks/useGeneration/gptImageFalRequestAdapter';

afterEach(() => vi.unstubAllGlobals());

it.each([
    { name: 'background and completion alpha', input: [50, 80, 90, 255, 0, 0, 0, 0, 50, 80, 90, 128], output: [0, 0, 0, 255, 255, 255, 255, 255, 127, 127, 127, 255] },
    { name: 'whole-image extraction alpha', input: [0, 0, 0, 0], output: [255, 255, 255, 255] },
    { name: 'existing opaque marker mask', input: [0, 0, 0, 255, 255, 255, 255, 255], output: null },
])('sends a correctly oriented opaque Fal mask for $name', async ({ input, output }) => {
    const pixels = { data: new Uint8ClampedArray(input) };
    const ctx = { drawImage: vi.fn(), getImageData: () => pixels, putImageData: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: vi.fn(() => 'data:image/png;base64,converted') };
    const bitmap = { width: input.length / 4, height: 1, close: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['png']))));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    vi.stubGlobal('document', { createElement: () => canvas });
    const original = 'data:image/png;base64,original';
    const maskBase64 = await prepareGptImageFalMask(original);
    expect(canvas.width).toBe(bitmap.width); expect(canvas.height).toBe(bitmap.height);
    expect([...pixels.data]).toEqual(output || input);
    expect(maskBase64).toBe(output ? 'converted' : original);
    expect(bitmap.close).toHaveBeenCalledOnce();
    const payload = buildGptImageFalPayload({ prompt: '修复背景', imageSize: 'auto', quality: 'high', numImages: 1,
        outputFormat: 'png', syncMode: false, imageUrls: ['source'], maskBase64 });
    expect(payload.mask_url).toBe(output ? 'data:image/png;base64,converted' : original);
    expect(payload.image_urls).toEqual(['source']);
});
