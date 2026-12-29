import type { ApiConfig } from '../../config/api.types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { loadLocalImage } from '../localEdit/localEditRuntime';
import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import { flowDrawInstruction, flowPromptLines, MAX_FLOW_OUTPUTS, MAX_FLOW_PIXELS, runLocalStep, type FlowDraft, type FlowPixels } from './assetFlow';

async function pixelsFromCanvas(canvas: HTMLCanvasElement): Promise<FlowPixels> {
    if (!canvas.width || !canvas.height || canvas.width * canvas.height > MAX_FLOW_PIXELS) throw new Error('图片超过 419 万像素，请缩小后再处理。');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('无法读取图片像素。');
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    return { data: frame.data, width: canvas.width, height: canvas.height };
}

async function readPixels(blob: Blob): Promise<FlowPixels> {
    const bitmap = await createImageBitmap(blob);
    try {
        if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_FLOW_PIXELS) throw new Error('图片超过 419 万像素，请缩小后再处理。');
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('无法读取图片像素。');
        context.drawImage(bitmap, 0, 0);
        const frame = context.getImageData(0, 0, bitmap.width, bitmap.height);
        return { data: frame.data, width: bitmap.width, height: bitmap.height };
    } finally { bitmap.close(); }
}

export async function pixelsToPng(image: FlowPixels): Promise<{ blob: Blob; thumbnail: Blob }> {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法写出 PNG。');
    context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG 导出失败。')), 'image/png'));
    const scale = Math.min(1, 256 / Math.max(image.width, image.height));
    const thumb = document.createElement('canvas');
    thumb.width = Math.max(1, Math.round(image.width * scale));
    thumb.height = Math.max(1, Math.round(image.height * scale));
    const thumbContext = thumb.getContext('2d');
    if (!thumbContext) throw new Error('无法写出缩略图。');
    thumbContext.imageSmoothingEnabled = false;
    thumbContext.drawImage(canvas, 0, 0, thumb.width, thumb.height);
    const thumbnail = await new Promise<Blob>((resolve, reject) => thumb.toBlob(value => value ? resolve(value) : reject(new Error('缩略图导出失败。')), 'image/png'));
    return { blob, thumbnail };
}

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('无法准备参考图。'));
    reader.readAsDataURL(blob);
});

const carrier = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#808080';
    context.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png');
};

export async function runAssetFlow(draft: FlowDraft, models: ApiConfig[], run: EditImageRunner, signal: AbortSignal, onProgress: (value: number) => void): Promise<FlowPixels[]> {
    let images: FlowPixels[] = [];
    if (draft.source) {
        images = [await readPixels(await matteOriginalBlob(draft.source))];
        signal.throwIfAborted();
    }
    const plain = carrier();
    for (let index = 0; index < draft.steps.length; index++) {
        signal.throwIfAborted();
        const step = draft.steps[index];
        if (step.kind === 'draw') {
            const notes = flowPromptLines(step.prompt, step.lineByLine);
            const config = models.find(model => model.id === step.modelId) || models[0];
            if (!config) throw new Error('请先在 API 接入中配置图像模型。');
            const bases = step.useUpstream ? images : [];
            if (step.useUpstream && !bases.length) throw new Error('参考上游需要上一步的图片。请先添加输入图，或关闭参考上游。');
            const produced: FlowPixels[] = [];
            const sources = bases.length ? await Promise.all(bases.map(async image => dataUrl((await pixelsToPng(image)).blob))) : [];
            for (let sourceIndex = 0; sourceIndex < Math.max(1, sources.length); sourceIndex++) {
                const sourceUrl = sources[sourceIndex] || plain;
                for (const note of notes) {
                    signal.throwIfAborted();
                    const urls = await run(sourceUrl, flowDrawInstruction(note, sources.length > 0), { ...config }, step.ratio, step.resolution, {
                        rawPrompt: true, platformGroup: step.group, savedApiKeyId: step.savedApiKeyId || undefined,
                        sourceSettings: { gptImageOutputFormat: 'png' },
                        onProgress: value => onProgress(Math.round((index + Math.max(0, Math.min(100, value)) / 100) / draft.steps.length * 100)),
                    });
                    signal.throwIfAborted();
                    if (!urls?.[0]) throw new Error('模型没有返回图片，当前设置已保留。');
                    produced.push(await pixelsFromCanvas(await loadLocalImage({ url: urls[0] })));
                    if (produced.length > MAX_FLOW_OUTPUTS) throw new Error('一次最多保留 32 张图，请减少提示词或上游图片。');
                }
            }
            images = produced;
        } else {
            images = runLocalStep(images, step);
            onProgress(Math.round((index + 1) / draft.steps.length * 100));
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    }
    if (!images.length) throw new Error('流程没有产生图片。');
    return images;
}
