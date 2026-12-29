import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import type { PhotoCraftBridge, PhotoCraftRect, PhotoCraftSelection } from './persistence';

export type PhotoCraftFillPreview = { url: string; crop: PhotoCraftRect };

export function fillPreviewPosition(selection: PhotoCraftSelection, crop: PhotoCraftRect) {
    const [x0, y0, x1, y1] = selection.bounds, s = selection.screen;
    const sx = s.width / (x1 - x0), sy = s.height / (y1 - y0);
    return { left: s.x + (crop.x - x0) * sx - selection.viewport.x, top: s.y + (crop.y - y0) * sy - selection.viewport.y,
        width: crop.width * sx, height: crop.height * sy };
}

export function fillBarPosition(selection: PhotoCraftSelection, width: number, height: number) {
    const v = selection.viewport, s = selection.screen, gap = 8;
    const maxX = Math.max(v.x + gap, v.x + v.width - width - gap);
    const maxY = Math.max(v.y + gap, v.y + v.height - height - gap);
    return { left: Math.min(maxX, Math.max(v.x + gap, s.x + s.width / 2 - width / 2)),
        top: Math.min(maxY, Math.max(v.y + gap, s.y + s.height + height + gap <= v.y + v.height ? s.y + s.height + gap : s.y - height - gap)) };
}

export function fillPanelPosition(selection: PhotoCraftSelection, toolbar: { width: number; height: number }, panel: { width: number; height: number }) {
    const anchor = fillBarPosition(selection, toolbar.width, toolbar.height);
    return fillBarPosition({ ...selection, screen: { x: anchor.left, y: anchor.top, ...toolbar } }, panel.width, panel.height);
}

export function fillPrompt(prompt: string, referenceCount = 0) {
    return `在第一张原图中执行局部生成式填充。第二张是同一图片的选区定位参考，紫色半透明部分是唯一可修改区域；不要把紫色、边框或标记画入结果。\n${referenceCount ? `第三张起是用户参考图，按顺序对应参考图 1 至 ${referenceCount}，仅参考其主体、材质或风格来编辑选区，不改变选区外内容。\n` : ''}${prompt.trim() || '移除选区内原有内容，根据周围像素自然补全背景、纹理、线条和光影，不添加新物体。'}\n只修改选区内的内容，保持周围主体、构图、透视、颜色和光影不变。输出与第一张图片完全相同的正方形画幅和位置，不裁切、不移动、不缩放场景。`;
}

function canvas(width: number, height: number, readback = false) {
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const ctx = c.getContext('2d', { willReadFrequently: readback });
    if (!ctx) throw new Error('无法创建填充图像');
    return { c, ctx };
}

export function fillMaskPixels(coverage: Uint8ClampedArray, alphaMask = true) {
    const mask = new Uint8ClampedArray(coverage.length), guide = new Uint8ClampedArray(coverage.length);
    for (let i = 0; i < coverage.length; i += 4) {
        const value = Math.round(coverage[i] * coverage[i + 3] / 255);
        // Alpha=0 marks edits for OpenAI; RGB carries white=edit for compatible gateways.
        mask[i] = mask[i + 1] = mask[i + 2] = value; mask[i + 3] = alphaMask ? 255 - value : 255;
        guide[i] = 192; guide[i + 1] = 65; guide[i + 2] = 245; guide[i + 3] = Math.round(value * .42);
    }
    return { mask, guide };
}

export function fillPreviewMaskPixels(pixels: Uint8ClampedArray) {
    for (let i = 0; i < pixels.length; i += 4) pixels[i + 3] = Math.round(pixels[i] * pixels[i + 3] / 255);
    return pixels;
}

function fillPreview(source: ImageBitmap, selection: ImageBitmap, crop: PhotoCraftRect): PhotoCraftFillPreview {
    const scale = Math.min(1, 512 / Math.max(crop.width, crop.height));
    const width = Math.max(1, Math.round(crop.width * scale)), height = Math.max(1, Math.round(crop.height * scale));
    const preview = canvas(width, height), mask = canvas(width, height, true);
    // Bake a small blurred image once; progress updates never recapture or filter the editor.
    preview.ctx.filter = 'blur(6px)'; preview.ctx.drawImage(source, 0, 0, width, height); preview.ctx.filter = 'none';
    preview.ctx.fillStyle = '#ffffff18'; preview.ctx.fillRect(0, 0, width, height);
    mask.ctx.drawImage(selection, 0, 0, width, height);
    const pixels = mask.ctx.getImageData(0, 0, width, height);
    fillPreviewMaskPixels(pixels.data); mask.ctx.putImageData(pixels, 0, 0);
    preview.ctx.globalCompositeOperation = 'destination-in'; preview.ctx.drawImage(mask.c, 0, 0);
    return { url: preview.c.toDataURL('image/png'), crop };
}

async function prepareFill(image: Uint8Array, mask: Uint8Array, crop: PhotoCraftRect, alphaMask: boolean, onPreview?: (preview: PhotoCraftFillPreview) => void) {
    const source = await createImageBitmap(new Blob([new Uint8Array(image)], { type: 'image/png' }));
    let selection: ImageBitmap | undefined;
    try {
        selection = await createImageBitmap(new Blob([new Uint8Array(mask)], { type: 'image/png' }));
        if (source.width !== crop.width || source.height !== crop.height || selection.width !== source.width || selection.height !== source.height) throw new Error('填充图像与选区尺寸不一致');
        if (onPreview) onPreview(fillPreview(source, selection, crop));
        const side = Math.max(crop.width, crop.height), size = Math.min(2048, Math.max(512, Math.ceil(side / 16) * 16));
        const scale = size / side, x = (size - crop.width * scale) / 2, y = (size - crop.height * scale) / 2;
        const input = canvas(size, size), field = canvas(size, size, true), guide = canvas(size, size);
        input.ctx.fillStyle = '#eeeeee'; input.ctx.fillRect(0, 0, size, size);
        input.ctx.drawImage(source, x, y, crop.width * scale, crop.height * scale);
        field.ctx.drawImage(selection, x, y, crop.width * scale, crop.height * scale);
        const pixels = field.ctx.getImageData(0, 0, size, size), converted = fillMaskPixels(pixels.data, alphaMask);
        pixels.data.set(converted.mask); field.ctx.putImageData(pixels, 0, 0);
        guide.ctx.drawImage(input.c, 0, 0);
        const overlay = canvas(size, size); pixels.data.set(converted.guide); overlay.ctx.putImageData(pixels, 0, 0); guide.ctx.drawImage(overlay.c, 0, 0);
        return { image: input.c.toDataURL('image/png'), mask: field.c.toDataURL('image/png').split(',')[1], guide: guide.c.toDataURL('image/png'), size, side, x, y };
    } finally { source.close(); selection?.close(); }
}

async function resultPixels(url: string, crop: PhotoCraftRect, prepared: Awaited<ReturnType<typeof prepareFill>>) {
    const blob = await getBlobFromUrl(url, { compressForApi: false });
    const image = await createImageBitmap(blob);
    try {
        if (Math.abs(image.width / image.height - 1) > .03) throw new Error('模型返回的画幅与填充请求不一致，未写入文档');
        const out = canvas(crop.width, crop.height), kx = image.width / prepared.size, ky = image.height / prepared.size;
        out.ctx.imageSmoothingQuality = 'high';
        out.ctx.drawImage(image, prepared.x * kx, prepared.y * ky, crop.width / prepared.side * image.width,
            crop.height / prepared.side * image.height, 0, 0, crop.width, crop.height);
        const png = await new Promise<Blob>((resolve, reject) => out.c.toBlob(b => b ? resolve(b) : reject(new Error('填充结果编码失败')), 'image/png'));
        return new Uint8Array(await png.arrayBuffer());
    } finally { image.close(); }
}

export async function runPhotoCraftFill(input: {
    api: PhotoCraftBridge; run: EditImageRunner; config: ApiConfig; prompt: string; resolution: string;
    platformGroup?: string; settings: Record<string, unknown>; valid: () => boolean; onProgress: (value: number) => void;
    references?: string[]; connected?: () => boolean;
    onPreview?: (preview: PhotoCraftFillPreview) => void;
}) {
    const check = () => { if (!input.valid()) throw new Error('PS 文档会话已改变，已停止写入'); };
    const references = [...(input.references || [])];
    check();
    const snapshot = await input.api.request('fillSnapshot');
    try {
        check();
        if (snapshot.fillToken == null || !snapshot.crop || !snapshot.mask?.length || !snapshot.image.length) throw new Error('没有可用于填充的选区');
        const alphaMask = /gpt-image|gpt-4o-image/i.test(`${input.config.id} ${input.config.modelName} ${input.config.templateId || ''}`);
        const prepared = await prepareFill(snapshot.image, snapshot.mask, snapshot.crop, alphaMask, input.onPreview ? preview => { check(); input.onPreview!(preview); } : undefined);
        check();
        const urls = await input.run(prepared.image, fillPrompt(input.prompt, references.length), { ...input.config }, '1:1', input.resolution, {
            rawPrompt: true, preserveImageDimensions: true, retrySchemaErrors: false, platformGroup: input.platformGroup,
            refImages: [prepared.guide, ...references], markerMasks: [{ nodeId: `ps-fill-${snapshot.fillToken}`, mask: prepared.mask, width: prepared.size, height: prepared.size }],
            sourceSettings: { ...input.settings, batchSize: 1, batchCount: 1, imageCount: 1, numImages: 1, gptImageOutputFormat: 'png' },
            onProgress: value => { if (input.valid()) input.onProgress(value); },
        });
        check();
        if (!urls?.[0]) throw new Error('模型未返回填充图片，原图和选区已保留');
        const pixels = await resultPixels(urls[0], snapshot.crop, prepared);
        check();
        await input.api.request('applyFill', { fillToken: snapshot.fillToken, name: input.prompt.trim() ? `生成式填充 · ${input.prompt.trim().slice(0, 60)}` : '生成式填充 · 背景补全' }, pixels);
    } finally {
        // Release only this request's lock, even when preprocessing/provider/result validation fails.
        if (snapshot.fillToken != null && (input.connected || input.valid)()) await input.api.request('fillFinish', { fillToken: snapshot.fillToken });
    }
}
