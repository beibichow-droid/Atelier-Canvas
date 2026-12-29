import { encodeDualAlphaPng } from '../dualAlpha/dualAlphaCore';
import Zip from 'jszip';
import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';
import type { MapDraft } from './mapStitch';
import { packMapCollision, paintMapCollision } from './mapStitchPaint';

self.onmessage = async (event: MessageEvent<{ data?: Uint8ClampedArray; source?: Blob; width: number; height: number; draft: MapDraft; mode: 'image' | 'zip' | 'psd' }>) => {
    let bitmap: ImageBitmap | undefined;
    try {
        const { width, height, draft, mode } = event.data;
        if (width < 1 || height < 1 || width * height > 4096 * 4096) throw new Error('地图尺寸超过 1677 万像素。');
        const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        let data = event.data.data;
        if (!data) { bitmap = await createImageBitmap(event.data.source!); if (bitmap.width !== width || bitmap.height !== height) throw new Error('地图原图尺寸与工程不一致。'); ctx.drawImage(bitmap, 0, 0); data = ctx.getImageData(0, 0, width, height).data; }
        else ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
        const blob = await encodeDualAlphaPng(data, width, height);
        if (mode === 'image') {
            const scale = Math.min(1, 512 / Math.max(width, height)), preview = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))), previewCtx = preview.getContext('2d')!;
            previewCtx.imageSmoothingEnabled = draft.style !== 'pixel'; previewCtx.drawImage(canvas, 0, 0, preview.width, preview.height);
            self.postMessage({ blob, thumbnail: await preview.convertToBlob({ type: 'image/png' }), width, height }); return;
        }
        const mask = new OffscreenCanvas(width, height), maskCtx = mask.getContext('2d', { willReadFrequently: true })!;
        paintMapCollision(maskCtx, draft.document?.marks || []);
        const collision = maskCtx.getImageData(0, 0, width, height).data;
        for (let p = 0; p < collision.length; p += 4) { collision[p] = 230; collision[p + 1] = 100; collision[p + 2] = 85; collision[p + 3] = collision[p + 3] >= 128 ? 255 : 0; }
        if (mode === 'psd') { self.postMessage({ blob: encodeLayeredPsd(width, height, [{ name: 'Collision', pixels: collision, opacity: .5, visible: false }, { name: 'Map', pixels: data, opacity: 1, visible: true }], data) }); return; }
        const zip = new Zip();
        zip.file('map.png', await blob.arrayBuffer()); zip.file('collision.png', await (await encodeDualAlphaPng(collision, width, height)).arrayBuffer()); zip.file('collision.bin', packMapCollision(collision));
        const document = draft.document!;
        zip.file('map.json', JSON.stringify({ format: 'atelier-map-stitch', version: 1, width, height, collision: { file: 'collision.bin', bitOrder: 'lsb0', oneMeans: 'blocked' },
            draft: { ...draft, document: { ...document, media: undefined }, previous: undefined } }, null, 2));
        self.postMessage({ blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }) });
    } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : String(error) }); }
    finally { bitmap?.close(); }
};
