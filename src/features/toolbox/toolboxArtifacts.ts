import type { HistoryItem } from '../../types';
import type { ToolboxMedia } from './toolboxService';

export type ToolboxFile = { name: string; assetId?: string; url: string; bytes: number; mimeType: string; workspacePath?: string };
export type ToolboxOutput = Partial<HistoryItem> & { toolboxFiles?: ToolboxFile[]; details?: unknown };
export class ToolboxPartialError extends Error {
    constructor(message: string, readonly output: ToolboxOutput) { super(message); }
}
export const jsonBlob = (value: unknown) => new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
export async function originalBlob(media: ToolboxMedia) {
    return (await import('../imageMatte/imageMatteRuntime')).matteOriginalBlob(media);
}
export async function storeToolboxFiles(files: { name: string; blob: Blob }[], id: string): Promise<ToolboxFile[]> {
    const { storeModelMedia } = await import('../hd2dOptimize/hd2dOptimizeRuntime');
    const output: ToolboxFile[] = [];
    for (const [i, { name, blob }] of files.entries()) {
        const stored = await storeModelMedia(blob, name, `${id}-file-${i}`);
        output.push({ ...stored, mimeType: blob.type || 'application/octet-stream' });
    }
    return output;
}
export async function imageOutput(blob: Blob, id: string, files: { name: string; blob: Blob }[] = [], details?: unknown): Promise<ToolboxOutput> {
    const bitmap = await createImageBitmap(blob), { width, height } = bitmap; bitmap.close();
    const { storeMatteMedia } = await import('../imageMatte/imageMatteRuntime');
    const media = await storeMatteMedia(blob, `${id}.${blob.type === 'image/gif' ? 'gif' : 'png'}`, id, width, height);
    const url = (await import('../localEdit/localEditRuntime')).localMediaUrl;
    return { url: await url(media), originalUrl: media.url || undefined, _assetId: media.assetId, width, height, thumbnailUrl: media.thumbnailUrl,
        _ossRemoteUrl: media.assetId ? undefined : media.url, _globalOssUrlOnly: !media.assetId,
        toolboxFiles: await storeToolboxFiles(files, id), details };
}
export async function canvasOutput(canvas: HTMLCanvasElement, id: string, files: { name: string; blob: Blob }[] = [], details?: unknown) {
    try { return await imageOutput(await (await import('../localEdit/localEditRuntime')).localImageBlob(canvas), id, files, details); }
    finally { canvas.width = canvas.height = 1; }
}

export async function layersOutput(layers: { name: string; blob: Blob }[], id: string): Promise<ToolboxOutput> {
    if (!layers.length) throw new Error('工具没有返回图层');
    const { layerPixels } = await import('../seeThrough/seeThroughRuntime');
    const { encodeLayeredPsd } = await import('../../app/studioShell/toolboxPsd');
    const records = [];
    const composite = document.createElement('canvas');
    const files = layers.map((layer, i) => ({ name: `${i + 1}-${layer.name.replace(/[\\/:*?"<>|]/g, '-')}.png`, blob: layer.blob }));
    try {
        for (const layer of layers) {
            const record = await layerPixels(layer.blob);
            if (!records.length) { composite.width = record.canvas.width; composite.height = record.canvas.height; }
            if (record.canvas.width !== composite.width || record.canvas.height !== composite.height) throw new Error('图层画幅不一致，不能合成PSD');
            if (composite.width * composite.height * layers.length > 64 * 1024 * 1024) throw new Error('PSD图层总像素超过64M');
            records.push({ ...record, name: layer.name, opacity: 1, visible: true });
        }
        const ctx = composite.getContext('2d')!;
        for (const layer of [...records].reverse()) ctx.drawImage(layer.canvas, 0, 0);
        const psd = encodeLayeredPsd(composite.width, composite.height, records, ctx.getImageData(0, 0, composite.width, composite.height).data);
        return await canvasOutput(composite, id, [...files, { name: 'layers.psd', blob: psd }]);
    } catch (error) {
        const message = `图层PNG已生成，PSD未完成：${error instanceof Error ? error.message : String(error)}`;
        throw new ToolboxPartialError(message, await imageOutput(layers[0].blob, id, files, { warning: message }));
    } finally { records.forEach(record => { record.canvas.width = record.canvas.height = 1; }); composite.width = composite.height = 1; }
}
