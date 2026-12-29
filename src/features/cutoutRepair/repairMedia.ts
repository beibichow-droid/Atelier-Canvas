import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { assetStore } from '../../utils/assetStore';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';
import { repairCrop, type RepairBox, type RepairMedia, type RepairProject, type RepairOffset } from './cutoutRepair';
import { blendRepairBackground, repairMask, repairSelectionAlpha } from './repairPixels';
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';

export function repairCanvas(width: number, height: number) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建图片画布');
    return { canvas, ctx };
}

export function repairBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG 导出失败')), 'image/png'));
}

export async function repairMediaUrl(media: RepairMedia): Promise<string> {
    if (media.assetId) {
        await assetStore.init();
        const url = await assetStore.getAssetUrl(media.assetId);
        if (!url) throw new Error('本地图片已不存在，请重新导入原图或重新生成这一层。');
        return url;
    }
    if (!media.url) throw new Error('图片地址为空');
    return media.url;
}

export async function loadRepairBlob(media: RepairMedia) {
    return getBlobFromUrl(await repairMediaUrl(media), { compressForApi: false });
}

export async function loadRepairImage(media: RepairMedia | Blob) {
    const bitmap = await createImageBitmap(media instanceof Blob ? media : await loadRepairBlob(media));
    const result = repairCanvas(bitmap.width, bitmap.height);
    result.ctx.drawImage(bitmap, 0, 0); bitmap.close();
    return result.canvas;
}

export async function saveRepairMedia(blob: Blob, name: string, id: string): Promise<RepairMedia> {
    const stored = await storeLayerSplitBlobs([blob], [name], id);
    return stored.usedOss ? { url: stored.remoteUrls[0] } : { url: '', assetId: stored.assetIds[0] };
}

export function repairAnnotation(source: HTMLCanvasElement, boxes: RepairBox[]) {
    const scale = Math.min(1, 1280 / Math.max(source.width, source.height));
    const { canvas, ctx } = repairCanvas(Math.round(source.width * scale), Math.round(source.height * scale));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    boxes.forEach((b, i) => {
        const x = b[0] * canvas.width, y = b[1] * canvas.height;
        ctx.strokeStyle = '#ff3636'; ctx.lineWidth = 3;
        ctx.strokeRect(x, y, (b[2] - b[0]) * canvas.width, (b[3] - b[1]) * canvas.height);
        ctx.fillStyle = '#e32636'; ctx.fillRect(x, y, 25, 24);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 17px sans-serif'; ctx.fillText(String(i + 1), x + 7, y + 18);
    });
    return canvas.toDataURL('image/png');
}

export function prepareRepairTarget(source: HTMLCanvasElement, box: RepairBox, protectVisible = false) {
    const crop = repairCrop(box, source.width, source.height);
    const size = Math.min(2048, Math.max(512, Math.ceil(crop.size / 16) * 16));
    const { canvas, ctx } = repairCanvas(size, size);
    if (!protectVisible) { ctx.fillStyle = '#eeeeee'; ctx.fillRect(0, 0, size, size); }
    ctx.drawImage(source, -crop.x * size / crop.size, -crop.y * size / crop.size, source.width * size / crop.size, source.height * size / crop.size);
    const mask = repairCanvas(size, size).canvas;
    if (protectVisible) mask.getContext('2d')!.drawImage(canvas, 0, 0);
    return { image: canvas.toDataURL('image/png'), mask: mask.toDataURL('image/png').split(',')[1], size, crop };
}

export function prepareRepairBackground(source: HTMLCanvasElement, boxes: RepairBox[]) {
    const { width, height } = source;
    // Model-generated cutouts can move; never use their alpha to locate removal in the original.
    const alpha = repairSelectionAlpha(boxes, width, height);
    const padding = Math.max(4, Math.min(24, Math.round(Math.max(width, height) * .008)));
    const feather = Math.max(2, Math.round(padding / 2));
    const field = repairMask(alpha, width, height, padding, feather);
    const union: RepairBox = [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
    const bounds = repairCrop(union, width, height), side = Math.ceil(bounds.size * 1.35);
    const crop = { x: Math.floor(bounds.x - (side - bounds.size) / 2), y: Math.floor(bounds.y - (side - bounds.size) / 2), size: side };
    const size = Math.min(2048, Math.max(512, Math.ceil(side / 16) * 16));
    const fullMask = repairCanvas(width, height), maskPixels = fullMask.ctx.createImageData(width, height);
    for (let p = 0; p < alpha.length; p++) {
        maskPixels.data[p * 4 + 3] = 255 - field.mask[p];
    }
    fullMask.ctx.putImageData(maskPixels, 0, 0);
    const input = repairCanvas(size, size), mask = repairCanvas(size, size), scale = size / side;
    input.ctx.fillStyle = '#eeeeee'; input.ctx.fillRect(0, 0, size, size);
    input.ctx.drawImage(source, -crop.x * scale, -crop.y * scale, width * scale, height * scale);
    mask.ctx.fillStyle = '#000'; mask.ctx.fillRect(0, 0, size, size);
    mask.ctx.clearRect(-crop.x * scale, -crop.y * scale, width * scale, height * scale);
    mask.ctx.drawImage(fullMask.canvas, -crop.x * scale, -crop.y * scale, width * scale, height * scale);
    return { image: input.canvas.toDataURL('image/png'), mask: mask.canvas.toDataURL('image/png').split(',')[1],
        guide: repairAnnotation(input.canvas, boxes.map(b => [(b[0] * width - crop.x) / side, (b[1] * height - crop.y) / side,
            (b[2] * width - crop.x) / side, (b[3] * height - crop.y) / side])),
        size, crop, alpha, blendMask: field.mask, distance: field.distance, outer: padding + feather };
}

export function requireSquareOutput(image: HTMLCanvasElement) {
    if (Math.abs(image.width / image.height - 1) > .03) throw new Error('模型返回比例与请求不一致，请重试或切换 GPT 通道。');
}

export function hasRepairAlpha(image: HTMLCanvasElement): boolean {
    const data = image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data;
    let transparent = 0, visible = 0;
    for (let i = 3; i < data.length; i += 4) { if (data[i] < 16) transparent++; if (data[i] > 32) visible++; }
    return transparent > image.width * image.height * .001 && visible > image.width * image.height * .001;
}

/** Reuse layer split's local cutout only when the model did not return a native alpha channel. */
export async function ensureRepairTransparency(image: HTMLCanvasElement) {
    if (hasRepairAlpha(image)) return image;
    const blob = await transparentizeLayer(await repairBlob(image), 'subject'), url = URL.createObjectURL(blob);
    try {
        const cutout = await loadRepairImage({ url });
        if (!hasRepairAlpha(cutout)) throw new Error('未得到可用的透明图层，结果未保存，请调整目标描述后重做。');
        return cutout;
    } finally { URL.revokeObjectURL(url); }
}

export function placeRepairTarget(image: HTMLCanvasElement, width: number, height: number, crop: ReturnType<typeof repairCrop>) {
    requireSquareOutput(image);
    if (!hasRepairAlpha(image)) throw new Error('这次未得到有效透明图层。请重做，或换用支持透明 PNG 的 GPT 通道。');
    const { canvas, ctx } = repairCanvas(width, height);
    ctx.drawImage(image, crop.x, crop.y, crop.size, crop.size);
    return canvas;
}

/** Keep original visible pixels over the generated completion, including original edge alpha. */
export function mergeRepairCompletion(completed: HTMLCanvasElement, visible: HTMLCanvasElement) {
    const ctx = completed.getContext('2d')!, result = ctx.getImageData(0, 0, completed.width, completed.height);
    const original = visible.getContext('2d')!.getImageData(0, 0, visible.width, visible.height).data;
    for (let i = 0; i < original.length; i += 4) if (original[i + 3] > 0) result.data.set(original.subarray(i, i + 4), i);
    ctx.putImageData(result, 0, 0);
    return completed;
}

export function placeRepairBackground(source: HTMLCanvasElement, image: HTMLCanvasElement, prepared: ReturnType<typeof prepareRepairBackground>) {
    requireSquareOutput(image);
    const result = repairCanvas(source.width, source.height);
    const generated = repairCanvas(source.width, source.height);
    const { crop } = prepared;
    generated.ctx.drawImage(image, crop.x, crop.y, crop.size, crop.size);
    const original = source.getContext('2d')!.getImageData(0, 0, source.width, source.height);
    const changed = generated.ctx.getImageData(0, 0, source.width, source.height);
    original.data.set(blendRepairBackground(original.data, changed.data, prepared.alpha, prepared.blendMask, prepared.distance, prepared.outer));
    result.ctx.putImageData(original, 0, 0);
    return result.canvas;
}

export async function positionedRepairImage(media: RepairMedia, offset?: RepairOffset) {
    const image = await loadRepairImage(media);
    if (!offset || (!offset.x && !offset.y)) return image;
    const result = repairCanvas(image.width, image.height);
    result.ctx.drawImage(image, Math.round(offset.x), Math.round(offset.y));
    return result.canvas;
}

export async function exportRepairPsd(project: RepairProject): Promise<Blob> {
    const ready = project.layers.filter(l => l.enabled && l.output);
    if (!ready.length && !project.background) throw new Error('请先生成至少一个图层');
    // Full-frame RGBA plates: cap allocation before decoding, including the hidden source plate.
    if (project.width * project.height * (ready.length + 2) > 80_000_000) throw new Error('当前图层总像素过大，请减少导出图层，或使用较小原图。');
    const plates: { name: string; pixels: Uint8ClampedArray; opacity: number; visible: boolean }[] = [];
    for (const layer of ready) {
        const image = await positionedRepairImage(layer.output!, layer.offset);
        if (image.width !== project.width || image.height !== project.height) throw new Error('图层尺寸不匹配，请重新生成这一层');
        plates.push({ name: layer.name, pixels: image.getContext('2d')!.getImageData(0, 0, image.width, image.height).data, opacity: 1, visible: layer.visible });
    }
    if (project.background) {
        const image = await loadRepairImage(project.background);
        plates.push({ name: '修复背景', pixels: image.getContext('2d')!.getImageData(0, 0, project.width, project.height).data, opacity: 1, visible: project.backgroundVisible !== false });
    }
    const source = await loadRepairImage(project.source);
    plates.push({ name: '原图参考', pixels: source.getContext('2d')!.getImageData(0, 0, project.width, project.height).data, opacity: 1, visible: false });
    const composite = repairCanvas(project.width, project.height);
    for (const plate of [...plates].reverse()) {
        if (!plate.visible) continue;
        const temp = repairCanvas(project.width, project.height);
        const pixels = temp.ctx.createImageData(project.width, project.height);
        pixels.data.set(plate.pixels);
        temp.ctx.putImageData(pixels, 0, 0);
        composite.ctx.drawImage(temp.canvas, 0, 0);
    }
    // PSD records are bottom-to-top, opposite to the workspace's layer list.
    return encodeLayeredPsd(project.width, project.height, [...plates].reverse(), composite.ctx.getImageData(0, 0, project.width, project.height).data);
}
