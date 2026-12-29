import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import {
    flowImageOptions,
    isFlowWebModel,
    type FlowImageSize,
    type FlowThinkingLevel,
} from '../../config/flowWebModels';
import { generateInFlow } from '../../app/workspaceBrowser/flowWebGeneration';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';
import { createHistoryTimeFields } from '../../utils/historySort';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import { blobToDataUrl, loadHtmlImage } from '../imageExtract/imageExtractEngine';
import {
    cropCanvasToAlpha,
    hasImageTransparency,
    sanitizeStampPrompt,
} from './imageBrushEngine';

export interface BrushAiChannelContext {
    imageConfig: ApiConfig;
    resolution?: string;
    platformGroup?: string;
    flowResolution?: FlowImageSize;
    flowThinking?: FlowThinkingLevel;
    runEditImage: EditImageRunner;
    runTextToImage?: (
        prompt: string,
        ratio: string,
        resolution: string,
        config: ApiConfig,
        platformGroup?: string,
    ) => Promise<string>;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
}

/** 统一把 AI 返回图片处理为干净紧致裁剪的透明底 PNG 印章 */
async function ensureTransparentCroppedStamp(
    rawUrl: string,
    onStage?: (stage: string) => void,
): Promise<{ url: string; width: number; height: number }> {
    let workingUrl = rawUrl;
    const check = await hasImageTransparency(workingUrl);
    if (!check.hasAlpha) {
        onStage?.('模型返回非透明底，正在自动去除背景并提取 Alpha…');
        const blob = await getBlobFromUrl(workingUrl, { compressForApi: false });
        const transparentBlob = await transparentizeLayer(blob, 'subject');
        workingUrl = await blobToDataUrl(transparentBlob);
    }

    const img = await loadHtmlImage(workingUrl);
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
    }
    const cropped = cropCanvasToAlpha(canvas, 0.04);
    return {
        url: cropped.toDataURL('image/png'),
        width: cropped.width,
        height: cropped.height,
    };
}

/** 统一执行透明印章生图/改图（自动路由 Flow 渠道 vs 非 Flow 渠道） */
async function runStampImageModel(
    prompt: string,
    refUrls: string[],
    ctx: BrushAiChannelContext,
): Promise<string> {
    const resToken = ctx.resolution || ctx.flowResolution || '1K';
    if (isFlowWebModel(ctx.imageConfig.id)) {
        ctx.onStage?.('正在通过 Flow 渠道生成透明印章…');
        const opts = flowImageOptions(ctx.imageConfig.id, {
            ratio: '1:1',
            resolution: resToken,
            reasoningEffort: ctx.flowThinking || 'low',
        });
        const resultUrl = await generateInFlow({
            scope: 'default',
            kind: 'image',
            prompt,
            image: opts,
            references: async () => {
                const out: Blob[] = [];
                for (const u of refUrls) {
                    out.push(await getBlobFromUrl(u, { compressForApi: false }));
                }
                return out;
            },
            check: () => { ctx.signal?.throwIfAborted(); },
            progress: (msg) => ctx.onStage?.(`Flow 渠道：${msg}`),
        });
        return resultUrl;
    }

    if (refUrls.length > 0) {
        ctx.onStage?.(`正在通过 ${ctx.imageConfig.provider || ctx.imageConfig.id} 处理透明印章…`);
        const urls = await ctx.runEditImage(refUrls[0], prompt, ctx.imageConfig, '1:1', resToken, {
            rawPrompt: true,
            refImages: refUrls.slice(1),
            platformGroup: ctx.platformGroup,
        });
        const url = urls?.find((u) => Boolean(u)) || '';
        if (!url) throw new Error('生图模型未返回有效图片');
        return url;
    }

    if (!ctx.runTextToImage) {
        throw new Error('当前非 Flow 模型未注入纯文生图通道');
    }
    ctx.onStage?.(`正在通过 ${ctx.imageConfig.provider || ctx.imageConfig.id} 生成透明印章…`);
    const url = await ctx.runTextToImage(prompt, '1:1', resToken, ctx.imageConfig, ctx.platformGroup);
    if (!url) throw new Error('文生图模型未返回有效图片');
    return url;
}

/** 1. AI 智能抠图（Smart Cut）：传入原图 + 洋红 #ff2aa4 涂抹高亮图，提取整物或局部 */
export async function smartCutStampWithAi(input: {
    originalUrl: string;
    markedOverlayUrl: string;
    mode: 'whole' | 'part';
    ctx: BrushAiChannelContext;
}): Promise<{ url: string; width: number; height: number }> {
    const prompt = input.mode === 'whole'
        ? [
            'IMAGE 1 is the clean original photo. IMAGE 2 is the same photo with bright magenta (#ff2aa4) strokes highlighting the target object.',
            'Extract the COMPLETE object indicated by the magenta strokes from IMAGE 1, faithfully preserving its exact texture, colors, lighting, and proportions, without any magenta marks.',
            'Output as a single centered isolated object on a completely transparent background (PNG alpha channel), no backdrop, no cast ground shadow, crisp cutout edges.',
        ].join(' ')
        : [
            'IMAGE 1 is the clean original photo. IMAGE 2 is the same photo with bright magenta (#ff2aa4) strokes marking a specific part/detail.',
            'Extract ONLY the specific painted part/region indicated by the magenta strokes from IMAGE 1, faithfully preserving its exact texture and colors, without any magenta marks.',
            'Output as a single centered isolated cutout on a completely transparent background (PNG alpha channel), no backdrop, no cast ground shadow, clean crisp edges.',
        ].join(' ');

    const rawUrl = await runStampImageModel(prompt, [input.originalUrl, input.markedOverlayUrl], input.ctx);
    return ensureTransparentCroppedStamp(rawUrl, input.ctx.onStage);
}

/** 2. AI 同风格变体（Variant）：基于现有印章生成同系列、同光照、略有姿态/形态变化的姊妹印章 */
export async function generateStampVariantWithAi(input: {
    stampBaseUrl: string;
    stampName: string;
    ctx: BrushAiChannelContext;
}): Promise<{ url: string; width: number; height: number }> {
    const prompt = [
        `Create a natural sibling variation of the isolated object shown in IMAGE 1 ("${input.stampName}").`,
        'Keep the exact same art medium, material, color palette, lighting, and visual scale so both stamps look like they belong to the same sticker pack, while slightly varying its pose, angle, silhouette, or botanical/decorative details.',
        'Isolated single object centered with small margin on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow, crisp clean edges.',
    ].join(' ');

    const rawUrl = await runStampImageModel(prompt, [input.stampBaseUrl], input.ctx);
    return ensureTransparentCroppedStamp(rawUrl, input.ctx.onStage);
}

/** 3. AI 文生印章（Generate）：直接根据中文/英文提示词生成透明底贴纸印章 */
export async function generateDirectStampWithAi(input: {
    description: string;
    ctx: BrushAiChannelContext;
}): Promise<{ url: string; width: number; height: number }> {
    const prompt = sanitizeStampPrompt(input.description);
    const rawUrl = await runStampImageModel(prompt, [], input.ctx);
    return ensureTransparentCroppedStamp(rawUrl, input.ctx.onStage);
}

/** 保存贴图笔刷画布作品到历史记录 */
export async function saveBrushCanvasAsHistory(
    blob: Blob,
    title: string,
): Promise<HistoryItem> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [title], `image_brush_${groupId.slice(0, 8)}`);
    let width = 0;
    let height = 0;
    try {
        const bmp = await createImageBitmap(blob);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
    } catch { /* ignore */ }
    const url = saved.layerUrls[0] || (await blobToDataUrl(blob));
    const historyItem: HistoryItem = {
        id: `image-brush-${crypto.randomUUID()}`,
        type: 'image',
        url,
        originalUrl: saved.remoteUrls[0],
        _assetId: saved.assetIds[0] || undefined,
        prompt: `贴图笔刷：${title}`,
        modelName: '贴图笔刷',
        status: 'completed',
        progress: 100,
        width,
        height,
        studioTool: 'image-brush',
        ...createHistoryTimeFields(Date.now()),
        ...(saved.usedOss
            ? {
                _globalOssUrlOnly: true,
                ossUploaded: true,
                _ossRemoteUrl: saved.remoteUrls[0],
                _ossThumbnailUrl: saved.layerUrls[0],
            }
            : {}),
    };
    await persistHistoryToStorage([historyItem], { force: true });
    return historyItem;
}
