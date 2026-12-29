import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { flowImageOptions, isFlowWebModel, type FlowImageSize, type FlowThinkingLevel } from '../../config/flowWebModels';
import { generateInFlow } from '../../app/workspaceBrowser/flowWebGeneration';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';
import { createHistoryTimeFields } from '../../utils/historySort';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import type { LayerSplitChannel } from '../../utils/layerSplit';
import type { Nb3ToolResolution } from '../../utils/nanoBanana3ToolsFal';
import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';
import {
    blobToDataUrl,
    detectCanvasAlpha,
    loadHtmlImage,
} from '../imageExtract/imageExtractEngine';
import { resolveEditAspectRatio, runImageExtractSlice } from '../imageExtract/imageExtractService';
import {
    assignInitialDepths,
    DEFAULT_LAYER_MOTION,
    type ParallaxLayer,
} from './parallaxTypes';

/** 将 2D 海报拆分为 2.5D 视差图层（复用画布 Fal NB3 / Soon Seedream 5.5 等全部拆层渠道） */
export async function decomposePosterToParallaxLayers(input: {
    imageUrl: string;
    imageName: string;
    channel: LayerSplitChannel;
    keyChoice?: string;
    nb3LayerCount?: number;
    nb3Resolution?: Nb3ToolResolution;
    prompt?: string;
    signal?: AbortSignal;
    onStatus?: (stage: string, progress: number) => void;
}): Promise<{ width: number; height: number; layers: ParallaxLayer[]; historyItem?: HistoryItem }> {
    const sliced = await runImageExtractSlice({
        imageUrl: input.imageUrl,
        imageName: input.imageName,
        channel: input.channel,
        keyChoice: input.keyChoice,
        nb3LayerCount: input.nb3LayerCount,
        nb3Resolution: input.nb3Resolution,
        prompt: input.prompt || 'Decompose this poster into back-to-front layers for 2.5D parallax: layer 0 is a clean inpainted opaque background plate; subsequent layers are isolated transparent PNG foreground subjects, typography, and decorative elements at their exact original canvas coordinates.',
        flowTool: 'parallax-poster',
        signal: input.signal,
        onStatus: input.onStatus,
    });

    // 注意：Three.js 视差平面需要每层与主海报同尺寸对齐，所以我们把紧致裁剪的层还原绘制到完整海报尺寸透明画布上
    const w = sliced.canvasWidth;
    const h = sliced.canvasHeight;
    const depths = assignInitialDepths(sliced.layers.length);
    const layers: ParallaxLayer[] = [];

    for (let i = 0; i < sliced.layers.length; i++) {
        const src = sliced.layers[i];
        const fullCanvas = document.createElement('canvas');
        fullCanvas.width = w;
        fullCanvas.height = h;
        const ctx = fullCanvas.getContext('2d');
        if (ctx) {
            const img = await loadHtmlImage(src.url);
            ctx.drawImage(img, src.x, src.y, src.width, src.height);
        }
        const fullUrl = fullCanvas.toDataURL('image/png');
        layers.push({
            id: `px-${crypto.randomUUID()}`,
            name: i === 0 ? '背景底板' : `前景层 ${i}`,
            url: fullUrl,
            depth: depths[i],
            x: 0,
            y: 0,
            scale: 1,
            rotation: 0,
            opacity: 1,
            blur: 0,
            blend: 'normal',
            visible: true,
            locked: i === 0,
            hasAlpha: i > 0,
            naturalWidth: w,
            naturalHeight: h,
            motion: {
                ...DEFAULT_LAYER_MOTION,
                inPreset: 'none',
                inDelay: Number((i * 0.12).toFixed(2)),
                loopPreset: 'none',
            },
        });
    }

    return { width: w, height: h, layers, historyItem: sliced.historyItem };
}

/** AI 文生 2.5D 友好扁平海报（Flow 渠道直连 generateInFlow，支持纯文生图与可选风格参考图） */
export async function generateParallaxPosterWithAi(input: {
    description: string;
    ratio: string;
    resolution?: string;
    styleImageUrl?: string;
    imageConfig: ApiConfig;
    platformGroup?: string;
    flowResolution?: FlowImageSize;
    flowThinking?: FlowThinkingLevel;
    runEditImage: EditImageRunner;
    runTextToImage?: (prompt: string, ratio: string, resolution: string, config: ApiConfig, platformGroup?: string) => Promise<string>;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
}): Promise<{ url: string; width: number; height: number }> {
    const resToken = input.resolution || input.flowResolution || '2K';
    const styleNote = input.styleImageUrl
        ? 'Use IMAGE 1 strictly as a visual style reference (color palette, print medium texture, and typography style) while creating a brand-new composition.'
        : '';
    const prompt = [
        `Design a flat, print-ready graphic poster: ${input.description.trim()}.`,
        styleNote,
        'No mockup, no frame, no wall, no hands, no perspective tilt — full-bleed flat artwork only.',
        'Compose with a clean background, 2 to 4 clearly separated foreground visual elements with minimal overlap, and bold unobstructed typography so it decomposes cleanly into 2.5D parallax layers.',
    ].filter(Boolean).join(' ');

    let resultUrl = '';
    if (isFlowWebModel(input.imageConfig.id)) {
        const opts = flowImageOptions(input.imageConfig.id, {
            ratio: input.ratio,
            resolution: resToken,
            reasoningEffort: input.flowThinking || 'high',
        });
        input.onStage?.('正在通过 Flow 渠道生成 2.5D 扁平海报…');
        resultUrl = await generateInFlow({
            scope: 'default',
            kind: 'image',
            prompt,
            image: opts,
            references: async () => (input.styleImageUrl
                ? [await getBlobFromUrl(input.styleImageUrl, { compressForApi: false })]
                : []),
            check: () => { input.signal?.throwIfAborted(); },
            progress: (msg) => input.onStage?.(`Flow 渠道：${msg}`),
        });
    } else if (input.styleImageUrl) {
        input.onStage?.('正在参考风格图生成扁平海报…');
        const urls = await input.runEditImage(input.styleImageUrl, prompt, input.imageConfig, input.ratio, resToken, {
            rawPrompt: true,
            platformGroup: input.platformGroup,
        });
        resultUrl = urls?.find((u) => Boolean(u)) || '';
    } else if (input.runTextToImage) {
        input.onStage?.('正在通过所选生图模型生成扁平海报…');
        resultUrl = await input.runTextToImage(prompt, input.ratio, resToken, input.imageConfig, input.platformGroup);
    } else {
        throw new Error('当前生图模型不支持无参考图生成，请上传风格参考图或切换到 Flow 渠道模型');
    }

    if (!resultUrl) throw new Error('文生海报未返回图片');
    const blob = await getBlobFromUrl(resultUrl, { compressForApi: false });
    const dataUrl = await blobToDataUrl(blob);
    const img = await loadHtmlImage(dataUrl);
    return { url: dataUrl, width: img.naturalWidth || 1024, height: img.naturalHeight || 1280 };
}

/** 单层 AI 改图 / 生成新透明前景层（走 Flow 渠道及画布全生图模型） */
export async function editParallaxLayerWithAi(input: {
    layer: ParallaxLayer;
    instruction: string;
    resolution?: string;
    imageConfig: ApiConfig;
    platformGroup?: string;
    runEditImage: EditImageRunner;
}): Promise<string> {
    const prompt = input.layer.hasAlpha
        ? `${input.instruction.trim()}. Keep exact framing, scale, and position. Isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow.`
        : `${input.instruction.trim()}. Keep exact framing and composition.`;
    const ratio = resolveEditAspectRatio(input.layer.naturalWidth, input.layer.naturalHeight, input.imageConfig);
    const platformGroup = isFlowWebModel(input.imageConfig.id) ? undefined : input.platformGroup;
    const urls = await input.runEditImage(input.layer.url, prompt, input.imageConfig, ratio, input.resolution || '2K', {
        rawPrompt: true,
        platformGroup,
    });
    const hit = urls?.find((u) => Boolean(u));
    if (!hit) throw new Error('图层修改未返回图片');
    const rawBlob = await getBlobFromUrl(hit, { compressForApi: false });
    if (!input.layer.hasAlpha) return blobToDataUrl(rawBlob);

    const objUrl = URL.createObjectURL(rawBlob);
    let hasAlpha = false;
    try {
        const img = await loadHtmlImage(objUrl);
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || img.width || 1;
        c.height = img.naturalHeight || img.height || 1;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (ctx) {
            ctx.drawImage(img, 0, 0);
            hasAlpha = detectCanvasAlpha(ctx, c.width, c.height);
        }
    } finally {
        URL.revokeObjectURL(objUrl);
    }
    const finalBlob = hasAlpha ? rawBlob : await transparentizeLayer(rawBlob, 'subject');
    return blobToDataUrl(finalBlob);
}

/** 导出分层 PSD */
export async function exportParallaxScenePsd(width: number, height: number, layers: ParallaxLayer[]): Promise<Blob> {
    if (!layers.length) throw new Error('当前没有可导出的图层');
    const sortedTopToBottom = [...layers].sort((a, b) => a.depth - b.depth);
    const records: Array<{ name: string; pixels: Uint8ClampedArray; opacity: number; visible: boolean }> = [];
    const compCanvas = document.createElement('canvas');
    compCanvas.width = width;
    compCanvas.height = height;
    const compCtx = compCanvas.getContext('2d', { willReadFrequently: true });
    if (!compCtx) throw new Error('无法创建 PSD 合成画布');

    for (const layer of sortedTopToBottom) {
        const img = await loadHtmlImage(layer.url);
        const lc = document.createElement('canvas');
        lc.width = width;
        lc.height = height;
        const lctx = lc.getContext('2d', { willReadFrequently: true });
        if (!lctx) throw new Error('无法创建 PSD 图层画布');
        lctx.save();
        lctx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
        lctx.rotate((layer.rotation * Math.PI) / 180);
        lctx.scale(layer.scale, layer.scale);
        if (layer.blur > 0) lctx.filter = `blur(${layer.blur}px)`;
        lctx.drawImage(img, -width / 2, -height / 2, width, height);
        lctx.restore();
        records.push({
            name: layer.name,
            pixels: lctx.getImageData(0, 0, width, height).data,
            opacity: layer.opacity,
            visible: layer.visible,
        });
    }

    for (const layer of [...sortedTopToBottom].reverse()) {
        if (!layer.visible) continue;
        const img = await loadHtmlImage(layer.url);
        compCtx.save();
        compCtx.globalAlpha = layer.opacity;
        compCtx.translate(width / 2 + layer.x * width, height / 2 + layer.y * height);
        compCtx.rotate((layer.rotation * Math.PI) / 180);
        compCtx.scale(layer.scale, layer.scale);
        compCtx.drawImage(img, -width / 2, -height / 2, width, height);
        compCtx.restore();
    }

    return encodeLayeredPsd(width, height, records, compCtx.getImageData(0, 0, width, height).data);
}

/** 将静帧 PNG 保存到历史并供发送到画布使用 */
export async function saveParallaxFrameAsHistory(blob: Blob, name: string): Promise<HistoryItem[]> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [name], `parallax_${groupId.slice(0, 8)}`);
    let width = 0;
    let height = 0;
    try {
        const bmp = await createImageBitmap(blob);
        width = bmp.width;
        height = bmp.height;
        bmp.close();
    } catch { /* ignore */ }
    const item: HistoryItem = {
        id: crypto.randomUUID(),
        type: 'image',
        status: 'completed',
        progress: 100,
        modelName: '2.5D 视差海报',
        ...createHistoryTimeFields(Date.now()),
        prompt: `2.5D 视差海报 · ${name}`,
        studioTool: 'parallax-poster',
        layerSplitGroupId: groupId,
        layerSplitIndex: 0,
        width,
        height,
        url: saved.layerUrls[0],
        originalUrl: saved.remoteUrls[0],
        _assetId: saved.assetIds[0] || undefined,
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
    return [item];
}
