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

export interface CollageAiContext {
    imageConfig: ApiConfig;
    resolution?: string;
    platformGroup?: string;
    flowResolution?: FlowImageSize;
    flowThinking?: FlowThinkingLevel;
    runEditImage: EditImageRunner;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
}

/** 严格复用 Google Flow Collage 官方透明贴纸提取 Prompt 模板 */
export function buildCollageExtractPrompt(subjectClause: string): string {
    return `Isolated cutout of ${subjectClause}, preserving exact appearance, colors, lighting, and crisp edge details. Isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow, no cast shadow, no reflection, no other objects.`;
}

/** 自动匹配原图最接近比例 */
function pickClosestRatio(w: number, h: number): string {
    const r = w / Math.max(1, h);
    const candidates: Array<{ label: string; val: number }> = [
        { label: '1:1', val: 1 },
        { label: '4:3', val: 4 / 3 },
        { label: '3:4', val: 3 / 4 },
        { label: '16:9', val: 16 / 9 },
        { label: '9:16', val: 9 / 16 },
        { label: '3:2', val: 1.5 },
        { label: '2:3', val: 2 / 3 },
    ];
    let best = candidates[0];
    let bestDiff = Math.abs(r - best.val);
    for (const c of candidates) {
        const d = Math.abs(r - c.val);
        if (d < bestDiff) {
            best = c;
            bestDiff = d;
        }
    }
    return best.label;
}

/**
 * 通过 Flow 渠道或画布全生图模型提取透明前景贴纸：
 * - 若返回非透明图，自动执行 transparentizeLayer 去背 + Alpha 紧致裁切
 */
export async function extractCollageCutoutWithAi(input: {
    sourceUrl: string;
    subjectClause: string;
    ctx: CollageAiContext;
}): Promise<{ url: string; width: number; height: number }> {
    const { ctx } = input;
    const srcImg = await loadHtmlImage(input.sourceUrl);
    const ratio = pickClosestRatio(srcImg.naturalWidth || srcImg.width || 1, srcImg.naturalHeight || srcImg.height || 1);
    const prompt = buildCollageExtractPrompt(input.subjectClause);
    const resToken = ctx.resolution || ctx.flowResolution || '1K';

    let rawUrl = '';
    if (isFlowWebModel(ctx.imageConfig.id)) {
        ctx.onStage?.('正在通过 Flow 渠道提取透明贴纸…');
        const opts = flowImageOptions(ctx.imageConfig.id, {
            ratio,
            resolution: resToken,
            reasoningEffort: ctx.flowThinking || 'low',
        });
        rawUrl = await generateInFlow({
            scope: 'default',
            kind: 'image',
            prompt,
            image: opts,
            references: async () => [await getBlobFromUrl(input.sourceUrl, { compressForApi: false })],
            check: () => { ctx.signal?.throwIfAborted(); },
            progress: (msg) => ctx.onStage?.(`Flow 渠道：${msg}`),
        });
    } else {
        ctx.onStage?.(`正在通过 ${ctx.imageConfig.provider || ctx.imageConfig.id} 提取透明贴纸…`);
        const urls = await ctx.runEditImage(input.sourceUrl, prompt, ctx.imageConfig, ratio, resToken, {
            rawPrompt: true,
            platformGroup: ctx.platformGroup,
        });
        rawUrl = urls?.find((u) => Boolean(u)) || '';
    }

    if (!rawUrl) throw new Error('模型未返回有效贴纸图片');

    let workingUrl = rawUrl;
    const alphaCheck = await hasImageTransparency(workingUrl);
    if (!alphaCheck.hasAlpha) {
        ctx.onStage?.('模型返回非透明底，正在自动去背并提取 Alpha…');
        const blob = await getBlobFromUrl(workingUrl, { compressForApi: false });
        const transBlob = await transparentizeLayer(blob, 'subject');
        workingUrl = await blobToDataUrl(transBlob);
    }

    const finalImg = await loadHtmlImage(workingUrl);
    const c = document.createElement('canvas');
    c.width = finalImg.naturalWidth || finalImg.width || 1;
    c.height = finalImg.naturalHeight || finalImg.height || 1;
    c.getContext('2d')?.drawImage(finalImg, 0, 0, c.width, c.height);
    const cropped = cropCanvasToAlpha(c, 0.03);
    return {
        url: cropped.toDataURL('image/png'),
        width: cropped.width,
        height: cropped.height,
    };
}

/** 保存拼贴成品 PNG 到历史记录 */
export async function saveCollagePngAsHistory(blob: Blob, title: string): Promise<HistoryItem> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [title], `collage_${groupId.slice(0, 8)}`);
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
        id: `collage-${crypto.randomUUID()}`,
        type: 'image',
        url,
        originalUrl: saved.remoteUrls[0],
        _assetId: saved.assetIds[0] || undefined,
        prompt: `纸艺拼贴：${title}`,
        modelName: '纸艺拼贴',
        status: 'completed',
        progress: 100,
        width,
        height,
        studioTool: 'collage-studio',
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
