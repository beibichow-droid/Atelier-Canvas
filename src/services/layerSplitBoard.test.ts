import { afterEach, expect, it, vi } from 'vitest';
import { prepareSplitBoard, composeSplitBoard, renderDetachedSplitLayer } from './layerSplitBoard';
import { storeLayerSplitBlobs } from './layerSplitApi';
import { mergeEditImageLayersToContentRef } from '../utils/mergeEditImageLayers';

vi.mock('./layerSplitApi', () => ({ storeLayerSplitBlobs: vi.fn(async () => ({ assetIds: ['base', 'object'], remoteUrls: ['blob:old-base', 'blob:old-object'], layerUrls: ['blob:old-base', 'blob:old-object'] })) }));
vi.mock('../utils/mergeEditImageLayers', () => ({ mergeEditImageLayersToContentRef: vi.fn(async () => ({ contentRef: 'content_ref:composite' })) }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('stores cropped layers with their original coordinates and durable local handles', async () => {
    let image = 0;
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 4, close }));
    vi.stubGlobal('document', { createElement: () => {
        const index = image++, pixels = new Uint8ClampedArray(4 * 4 * 4);
        if (index === 0) pixels.fill(255);
        else { pixels[(1 * 4 + 2) * 4 + 3] = 255; pixels[(2 * 4 + 3) * 4 + 3] = 255; }
        return { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn(), getImageData: () => ({ data: pixels }) }), toBlob: (resolve: (blob: Blob) => void) => resolve(new Blob(['png'])) };
    } });
    const result = await prepareSplitBoard([new Blob(), new Blob()], 'board');
    expect(result.board.layers[1]).toMatchObject({ content: 'local-asset://object', bounds: { x: 2, y: 1, width: 2, height: 2 }, locked: false });
    expect(result.board.layers[0]).toMatchObject({ content: 'local-asset://base', locked: true });
    expect(result.board.originalLayers).toEqual(result.board.layers);
    expect(result.content).toBe('content_ref:composite');
    expect(JSON.stringify(result.board)).not.toContain('blob:');
    expect(storeLayerSplitBlobs).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledTimes(2);
    const edited = { ...result.board, layers: result.board.layers.map(layer => ({ ...layer, rotation: 90, flipX: true, visible: false })) };
    await composeSplitBoard(edited);
    expect(mergeEditImageLayersToContentRef).toHaveBeenLastCalledWith('local-asset://base', 4, 4, 0,
        expect.arrayContaining([expect.objectContaining({ visible: false, rotation: 90, flipX: true, fit: 'fill' })]));
});

it('rejects an empty response before saving or composing anything', async () => {
    await expect(prepareSplitBoard([], 'empty')).rejects.toThrow('未返回图片');
    expect(storeLayerSplitBlobs).not.toHaveBeenCalled();
});

it.each([[2, 4, { x: 1, y: 1, width: 2, height: 2 }], [8, 8, { x: 1, y: 1, width: 2, height: 2 }]])(
    'preserves pixel aspect and the alpha crop position for a %s × %s result', async (w, h, bounds) => {
        let image = 0;
        const sizes = [{ width: 4, height: 4 }, { width: Number(w), height: Number(h) }];
        vi.stubGlobal('createImageBitmap', async () => ({ ...sizes[image], close: vi.fn() }));
        const draws: ReturnType<typeof vi.fn>[] = [];
        vi.stubGlobal('document', { createElement: () => {
            const { width, height } = sizes[image++], data = new Uint8ClampedArray(width * height * 4);
            const full = image === 1;
            for (let y = full ? 0 : height / 4; y < (full ? height : height * 3 / 4); y++) {
                for (let x = full || width === 2 ? 0 : width / 4; x < (full || width === 2 ? width : width * 3 / 4); x++) data[(y * width + x) * 4 + 3] = 255;
            }
            const drawImage = vi.fn(); draws.push(drawImage);
            return { width: 0, height: 0, getContext: () => ({ drawImage, getImageData: () => ({ data }) }), toBlob: (resolve: (blob: Blob) => void) => resolve(new Blob(['png'])) };
        } });
        const { board } = await prepareSplitBoard([new Blob(), new Blob()], 'sizes');
        const layer = board.layers[1];
        expect(layer.bounds).toEqual(bounds);
        expect(layer.bounds.width / layer.bounds.height).toBe(layer.resultWidth! / layer.resultHeight!);
        // Cropping stores the returned pixels at their native resolution, with no resize or JPEG conversion.
        const [, , , sw, sh, , , dw, dh] = draws[1].mock.calls[1];
        expect([dw, dh]).toEqual([sw, sh]);
    },
);

it('bakes a rotated and flipped detached layer into a transparent image without changing its return coordinates', async () => {
    const layer = { id: 'cat', name: 'cat', content: 'local-asset://cat', bounds: { x: 180, y: 240, width: 80, height: 60 },
        opacity: 70, visible: true, locked: false, rotation: 90, flipX: true, flipY: false };
    await renderDetachedSplitLayer(layer);
    expect(mergeEditImageLayersToContentRef).toHaveBeenCalledWith(layer.content, 60, 80, 0,
        [expect.objectContaining({ bounds: { x: -10, y: 10, width: 80, height: 60 }, opacity: 70, rotation: 90, flipX: true, fit: 'fill' })]);
    expect(layer.bounds).toEqual({ x: 180, y: 240, width: 80, height: 60 });
});
