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
import { cropCanvasToAlpha, hasImageTransparency } from '../imageBrush/imageBrushEngine';
import { STICKER_STYLE_PRESETS, type StickerStylePresetId } from './stickerTypes';

export interface StickerAiContext {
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

const BG_TRANSPARENT = 'Render the sticker subject isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow.';
const NO_BORDER = 'Do not add any outline, border, backing shape or shadow around the subject; keep its edges clean.';
const NO_EXTRA_BORDER = 'Do not add any extra white die-cut outline beyond the style itself.';

function stripConflictingBg(raw: string): string {
    return raw
        .replace(/\b(on|with|against)\s+(a\s+)?(white|black|dark|green|solid|colored|studio|gradient)\s+(background|backdrop)\b/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/** 构造贴纸 Prompt（支持 5 种官方风格预设、纯文生贴纸、重绘与风格参考图） */
export function buildStickerPrompt(input: {
    mode: 'prompt' | 'restyle' | 'cutout';
    text?: string;
    styleId?: StickerStylePresetId;
    hasStyleRef?: boolean;
}): string {
    if (input.mode === 'cutout') {
        return [
            'Isolate the main foreground subject from the reference image on a completely transparent background (PNG alpha channel) as a clean cutout. Keep exact colors, proportions, lighting, and fine edge details faithful to the reference image, and remove the entire background cleanly.',
            NO_BORDER,
            BG_TRANSPARENT,
        ].join(' ');
    }

    const preset = STICKER_STYLE_PRESETS.find((p) => p.id === (input.styleId || 'none'));
    const borderRule = preset?.ownEdge ? NO_EXTRA_BORDER : NO_BORDER;
    const cleaned = stripConflictingBg(input.text || '');

    if (input.mode === 'prompt') {
        return [
            cleaned || 'a cute tactile die-cut sticker character',
            preset?.cue || '',
            borderRule,
            BG_TRANSPARENT,
        ].filter(Boolean).join(' ');
    }

    // restyle
    const parts: string[] = [];
    if (input.hasStyleRef) {
        parts.push('Restyle the subject from IMAGE 1 using the exact artistic medium, texture, palette, and illustration style of IMAGE 2, preserving the subject identity and silhouette.');
        if (cleaned) parts.push(`Additional instruction: ${cleaned}.`);
    } else if (preset && preset.cue) {
        parts.push('Restyle the main subject from IMAGE 1 into the target sticker style while preserving its recognizable identity and silhouette.');
        parts.push(preset.cue);
        if (cleaned) parts.push(`Additional instruction: ${cleaned}.`);
    } else {
        parts.push('Transform the main subject from IMAGE 1 according to the instruction while keeping it clean and recognizable as a sticker.');
        if (cleaned) parts.push(`Instruction: ${cleaned}.`);
    }
    parts.push(borderRule, BG_TRANSPARENT);
    return parts.join(' ');
}

async function ensureTransparentStickerResult(
    rawUrl: string,
    onStage?: (stage: string) => void,
): Promise<string> {
    let working = rawUrl;
    const check = await hasImageTransparency(working);
    if (!check.hasAlpha) {
        onStage?.('模型返回非透明底，正在自动去除背景并提取透明 Alpha…');
        const blob = await getBlobFromUrl(working, { compressForApi: false });
        const trans = await transparentizeLayer(blob, 'subject');
        working = await blobToDataUrl(trans);
    }
    const img = await loadHtmlImage(working);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width || 1;
    c.height = img.naturalHeight || img.height || 1;
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    const cropped = cropCanvasToAlpha(c, 0.03);
    return cropped.toDataURL('image/png');
}

async function runStickerModel(
    prompt: string,
    refUrls: string[],
    ctx: StickerAiContext,
): Promise<string> {
    const resToken = ctx.resolution || ctx.flowResolution || '1K';
    if (isFlowWebModel(ctx.imageConfig.id)) {
        ctx.onStage?.('正在通过 Flow 渠道生成透明贴纸…');
        const opts = flowImageOptions(ctx.imageConfig.id, {
            ratio: '1:1',
            resolution: resToken,
            reasoningEffort: ctx.flowThinking || 'low',
        });
        const url = await generateInFlow({
            scope: 'default',
            kind: 'image',
            prompt,
            image: opts,
            references: async () => {
                const blobs: Blob[] = [];
                for (const u of refUrls) {
                    blobs.push(await getBlobFromUrl(u, { compressForApi: false }));
                }
                return blobs;
            },
            check: () => { ctx.signal?.throwIfAborted(); },
            progress: (msg) => ctx.onStage?.(`Flow 渠道：${msg}`),
        });
        if (!url) throw new Error('Flow 渠道未返回图片');
        return ensureTransparentStickerResult(url, ctx.onStage);
    }

    if (refUrls.length > 0) {
        ctx.onStage?.(`正在通过 ${ctx.imageConfig.provider || ctx.imageConfig.id} 生成透明贴纸…`);
        const urls = await ctx.runEditImage(refUrls[0], prompt, ctx.imageConfig, '1:1', resToken, {
            rawPrompt: true,
            refImages: refUrls.slice(1),
            platformGroup: ctx.platformGroup,
        });
        const hit = urls?.find((u) => Boolean(u)) || '';
        if (!hit) throw new Error('生图模型未返回有效图片');
        return ensureTransparentStickerResult(hit, ctx.onStage);
    }

    if (!ctx.runTextToImage) {
        throw new Error('当前非 Flow 模型未配置文生图通道，请切换到 Flow 渠道模型');
    }
    ctx.onStage?.(`正在通过 ${ctx.imageConfig.provider || ctx.imageConfig.id} 文生透明贴纸…`);
    const hit = await ctx.runTextToImage(prompt, '1:1', resToken, ctx.imageConfig, ctx.platformGroup);
    if (!hit) throw new Error('文生图模型未返回有效图片');
    return ensureTransparentStickerResult(hit, ctx.onStage);
}

/** 1. 照片自动抠图转透明贴纸 */
export async function cutoutStickerWithAi(sourceUrl: string, ctx: StickerAiContext): Promise<string> {
    const prompt = buildStickerPrompt({ mode: 'cutout' });
    return runStickerModel(prompt, [sourceUrl], ctx);
}

/** 2. 文生透明贴纸 */
export async function generateStickerFromPromptWithAi(
    text: string,
    styleId: StickerStylePresetId,
    ctx: StickerAiContext,
): Promise<string> {
    const prompt = buildStickerPrompt({ mode: 'prompt', text, styleId });
    return runStickerModel(prompt, [], ctx);
}

/** 3. 贴纸风格重绘（支持风格预设 / 文字修改 / 风格参考图） */
export async function restyleStickerWithAi(input: {
    sourceUrl: string;
    styleId: StickerStylePresetId;
    text?: string;
    styleRefUrl?: string;
    ctx: StickerAiContext;
}): Promise<string> {
    const refs = input.styleRefUrl ? [input.sourceUrl, input.styleRefUrl] : [input.sourceUrl];
    const prompt = buildStickerPrompt({
        mode: 'restyle',
        text: input.text,
        styleId: input.styleId,
        hasStyleRef: Boolean(input.styleRefUrl),
    });
    return runStickerModel(prompt, refs, input.ctx);
}

/** 保存贴纸透明 PNG 到历史记录 */
export async function saveStickerPngAsHistory(blob: Blob, title: string): Promise<HistoryItem> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [title], `sticker_${groupId.slice(0, 8)}`);
    let width = 0;
    let height = 0;
    try {
        const bmp = await createImageBitmap(blob);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
    } catch { /* ignore */ }
    const url = saved.layerUrls[0] || (await blobToDataUrl(blob));
    const item: HistoryItem = {
        id: `sticker-${crypto.randomUUID()}`,
        type: 'image',
        url,
        originalUrl: saved.remoteUrls[0],
        _assetId: saved.assetIds[0] || undefined,
        prompt: `贴纸工坊：${title}`,
        modelName: '贴纸工坊',
        status: 'completed',
        progress: 100,
        width,
        height,
        studioTool: 'sticker-maker',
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
    await persistHistoryToStorage([item], { force: true });
    return item;
}
