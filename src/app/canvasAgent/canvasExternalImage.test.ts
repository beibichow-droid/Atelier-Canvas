import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { renderExternalImagePreview } from './canvasExternalImage.worker';
import { readCanvasExternalImage } from './canvasExternalImage';
import { resolveOriginalImageBlobForGenApi } from '../../utils/agentAliyunOssMedia';
import { downloadWithFallback } from '../../utils/tauriDownloader';
import type { CanvasNode } from '../../types';

vi.mock('../../utils/agentAliyunOssMedia', async importOriginal => ({
    ...await importOriginal<typeof import('../../utils/agentAliyunOssMedia')>(), resolveOriginalImageBlobForGenApi: vi.fn(),
}));
vi.mock('../../utils/tauriDownloader', () => ({ downloadWithFallback: vi.fn() }));
const close = vi.fn(), terminate = vi.fn();
beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => Object.assign(await loadImage(Buffer.from(await blob.arrayBuffer())), { close }));
    vi.stubGlobal('OffscreenCanvas', function (width: number, height: number) {
        const canvas = createCanvas(width, height);
        return Object.assign(canvas, { convertToBlob: async () => new Blob([await canvas.encode('png')], { type: 'image/png' }) });
    });
    vi.stubGlobal('Worker', class {
        onmessage?: (event: { data: { blob?: Blob; error?: string } }) => void;
        terminate = terminate;
        postMessage({ blob, maxEdge }: { blob: Blob; maxEdge: number }) {
            void renderExternalImagePreview(blob, maxEdge).then(blob => this.onmessage?.({ data: { blob } }),
                error => this.onmessage?.({ data: { error: error.message } }));
        }
    });
    vi.stubGlobal('FileReader', class {
        result = ''; onload?: () => void;
        readAsDataURL(blob: Blob) { void blob.arrayBuffer().then(bytes => { this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`; this.onload?.(); }); }
    });
});
afterEach(() => vi.unstubAllGlobals());
const nodes = [{ id: 'image', type: 'input-image', content: 'https://example.test/image' }] as CanvasNode[];
const source = async () => {
    const canvas = createCanvas(2048, 1024), context = canvas.getContext('2d');
    context.fillStyle = '#ff0000'; context.fillRect(0, 0, 2048, 1024);
    // Native downloads can have no MIME, or a wrong MIME despite valid image bytes.
    return new Blob([await canvas.encode('webp')], { type: 'image/png' });
};

it('reads one image without original resolution or persistent download caching and emits decodable bounded PNG', async () => {
    vi.mocked(downloadWithFallback).mockResolvedValue(await source());
    const image = await readCanvasExternalImage('image', nodes);
    expect(image.mimeType).toBe('image/png');
    const decoded = await loadImage(Buffer.from(image.data, 'base64'));
    expect([decoded.width, decoded.height]).toEqual([1024, 512]);
    expect(downloadWithFallback).toHaveBeenCalledWith(nodes[0].content, 15000, { cacheResult: false });
    expect(resolveOriginalImageBlobForGenApi).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce(); expect(terminate).toHaveBeenCalledOnce();
});

it('recovers an invalid displayed preview from the same node original, never returns broken bytes as success', async () => {
    vi.mocked(downloadWithFallback).mockResolvedValue(new Blob(['<html>expired</html>'], { type: 'image/png' }));
    vi.mocked(resolveOriginalImageBlobForGenApi).mockResolvedValue(await source());
    const result = await readCanvasExternalImage('image', nodes, 512);
    expect((await loadImage(Buffer.from(result.data, 'base64'))).width).toBe(512);
    expect(terminate).toHaveBeenCalledTimes(2);
    vi.mocked(resolveOriginalImageBlobForGenApi).mockResolvedValue(new Blob(['broken']));
    await expect(readCanvasExternalImage('image', nodes)).rejects.toThrow('image_decode_failed');
    expect(terminate).toHaveBeenCalledTimes(4);
});

it('preserves original bytes for saving and corrects the MIME from the actual signature', async () => {
    const original = await source();
    vi.mocked(resolveOriginalImageBlobForGenApi).mockResolvedValue(original);
    const result = await readCanvasExternalImage('image', nodes, 0);
    expect(result.mimeType).toBe('image/webp');
    expect(Buffer.from(result.data, 'base64')).toEqual(Buffer.from(await original.arrayBuffer()));
    expect(terminate).not.toHaveBeenCalled(); expect(downloadWithFallback).not.toHaveBeenCalled();
});
