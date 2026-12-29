import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
import { isFlowWebModel } from '../../config/flowWebModels';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { storeLayerSplitBlobs } from '../../services/layerSplitApi';
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';
import { fetchNativeChatOrCompatible } from '../apiAccess/nativeChatTransport';
import { createHistoryTimeFields } from '../../utils/historySort';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import type { LayerSplitChannel } from '../../utils/layerSplit';
import type { Nb3ToolResolution } from '../../utils/nanoBanana3ToolsFal';
import { resolveOpenAiCompatChatCompletionsUrl } from '../../utils/deepseekOfficial';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import {
    blobToDataUrl,
    detectCanvasAlpha,
    extractTightLayerFromBlob,
    loadHtmlImage,
} from '../imageExtract/imageExtractEngine';
import { resolveEditAspectRatio, runImageExtractSlice } from '../imageExtract/imageExtractService';
import {
    compositeSvgSceneToBlob,
    ensureAlphaMaskForImage,
    parseExternalSvgToLayers,
} from './svgEditorEngine';
import {
    DEFAULT_SVG_FILTERS,
    type SvgLayerNode,
} from './svgEditorTypes';

/** 图转分层 SVG：复用画布 Fal（NB3 / Seedream 5.5）与 Soon（Seedream 5.5）拆层渠道 */
export async function decomposeImageToSvgLayers(input: {
    imageUrl: string;
    imageName: string;
    channel: LayerSplitChannel;
    keyChoice?: string;
    nb3LayerCount?: number;
    nb3Resolution?: Nb3ToolResolution;
    prompt?: string;
    signal?: AbortSignal;
    onStatus?: (stage: string, progress: number) => void;
}): Promise<{ width: number; height: number; layers: SvgLayerNode[]; historyItem?: HistoryItem }> {
    const sliced = await runImageExtractSlice({
        imageUrl: input.imageUrl,
        imageName: input.imageName,
        channel: input.channel,
        keyChoice: input.keyChoice,
        nb3LayerCount: input.nb3LayerCount,
        nb3Resolution: input.nb3Resolution,
        prompt: input.prompt || 'Split the image into layers: an inpainted clean background, then each person, object, and decorative element as its own separate transparent layer.',
        flowTool: 'svg-editor',
        signal: input.signal,
        onStatus: input.onStatus,
    });

    const layers: SvgLayerNode[] = sliced.layers.map((item, idx) => ({
        id: `svg-img-${crypto.randomUUID()}`,
        name: item.name,
        kind: 'image',
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: idx === 0, // 与 Google Flow SVG Editor 一致：背景层默认锁定防止误拖
        filters: { ...DEFAULT_SVG_FILTERS },
        imageUrl: item.url,
        hasAlpha: item.hasAlpha,
    }));

    // 预热 Alpha 穿透掩膜
    await Promise.all(layers.map((l) => (l.imageUrl ? ensureAlphaMaskForImage(l.imageUrl) : Promise.resolve(null))));

    return {
        width: sliced.canvasWidth,
        height: sliced.canvasHeight,
        layers,
        historyItem: sliced.historyItem,
    };
}

/** 文生纯矢量分层 SVG：调用画布 Chat 对话模型生成结构化 <svg> 并拆为独立可编辑图层 */
export async function generateVectorSvgWithChat(input: {
    prompt: string;
    width: number;
    height: number;
    chatConfig: ApiConfig;
    platformGroup?: string;
}): Promise<{ width: number; height: number; layers: SvgLayerNode[]; rawSvg: string }> {
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(input.chatConfig.id);
    const apiKey = resolveNodeApiKey(
        input.chatConfig.key,
        apiConfigManager.getGlobalApiKey(),
        input.chatConfig.savedApiKeyId,
        {
            platformGroup: input.platformGroup,
            modelId: input.chatConfig.id,
            modelName: input.chatConfig.modelName,
            baseUrl,
            modelSavedApiKeyId: input.chatConfig.savedApiKeyId,
        },
    );
    if (!apiKey) throw new Error('请先在 API 设置中为所选对话模型填写 Key');
    if (!baseUrl) throw new Error('未配置对话模型接口地址');

    const endpoint = resolveOpenAiCompatChatCompletionsUrl(baseUrl);
    const systemPrompt = [
        'You are an expert graphic designer and SVG architect.',
        `Output ONLY a valid, clean, standalone <svg xmlns="http://www.w3.org/2000/svg" width="${input.width}" height="${input.height}" viewBox="0 0 ${input.width} ${input.height}"> document.`,
        'Design requirements:',
        '- Build the poster/graphic in clean top-level semantic elements (each element becomes an editable layer in the editor).',
        '- Start with a full-canvas background <rect> or <g id="背景">.',
        '- Use crisp geometric shapes (<rect>, <circle>, <g id="..."> with <path> and gradients) for illustrations and decorative motifs.',
        '- Use native top-level <text x="..." y="..." font-size="..." font-weight="..." fill="..." text-anchor="..."> elements for all titles, subtitles, and labels so users can edit text live.',
        '- Never include <script>, <foreignObject>, or markdown explanation outside the SVG.',
    ].join('\n');

    const response = await fetchNativeChatOrCompatible(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model: input.chatConfig.modelName || input.chatConfig.id,
            temperature: 0.4,
            max_tokens: 4096,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: input.prompt.trim() },
            ],
        }),
    });

    if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`文生 SVG 请求失败（HTTP ${response.status}）${text ? `: ${text.slice(0, 140)}` : ''}`);
    }

    const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    };
    const rawContent = json.choices?.[0]?.message?.content;
    const text = typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
            ? rawContent.map((part) => part?.text || '').join('\n')
            : '';

    if (!text.includes('<svg')) {
        throw new Error('对话模型未返回有效的 <svg> 代码，请重试或更换模型');
    }

    const parsed = parseExternalSvgToLayers(text, input.width, input.height);
    return { ...parsed, rawSvg: text };
}

/** 一键融合（Harmonize）或 一键润色（Polish）—— 复用 Flow 渠道与画布全生图模型 */
export async function runSvgHarmonizeOrPolish(input: {
    mode: 'harmonize' | 'polish';
    guidance?: string;
    width: number;
    height: number;
    layers: SvgLayerNode[];
    imageConfig: ApiConfig;
    platformGroup?: string;
    runEditImage: EditImageRunner;
}): Promise<SvgLayerNode> {
    const flatBlob = await compositeSvgSceneToBlob({
        width: input.width,
        height: input.height,
        layers: input.layers,
        scale: 1,
        format: 'png',
    });
    const flatUrl = await blobToDataUrl(flatBlob);
    const cleanGuidance = (input.guidance || '').trim();

    const prompt = input.mode === 'polish'
        ? 'Polish IMAGE 1 into a finished, high-quality image. Make every element sit together naturally: consistent lighting and color, believable shadows and contact, clean edges with no seams or halos, and a cohesive finish. Keep the exact layout, framing, subjects, and every piece of text spelled exactly as shown. Do not add, remove, or move anything.'
        : cleanGuidance
            ? `Photorealistically harmonize IMAGE 1: ${cleanGuidance}. Preserve the exact layout, typography spelling, subjects, and framing while naturally integrating lighting, soft cast shadows, reflections, atmosphere, and surface texture across every element.`
            : 'Photorealistically harmonize IMAGE 1. Preserve the exact layout, typography spelling, subjects, and framing while unifying lighting direction, natural cast shadows, reflections, color grading, and surface texture so every layer blends seamlessly into one cohesive photograph/poster.';

    const ratio = resolveEditAspectRatio(input.width, input.height, input.imageConfig);
    const platformGroup = isFlowWebModel(input.imageConfig.id) ? undefined : input.platformGroup;
    const urls = await input.runEditImage(flatUrl, prompt, input.imageConfig, ratio, '2K', {
        rawPrompt: true,
        platformGroup,
    });
    const hit = urls?.find((u) => Boolean(u));
    if (!hit) throw new Error(input.mode === 'polish' ? '润色未返回图片' : '融合未返回图片');
    const outBlob = await getBlobFromUrl(hit, { compressForApi: false });
    const outUrl = await blobToDataUrl(outBlob);

    return {
        id: `svg-img-${crypto.randomUUID()}`,
        name: input.mode === 'polish' ? '一键润色层' : '光影融合层',
        kind: 'image',
        x: 0,
        y: 0,
        width: input.width,
        height: input.height,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        filters: { ...DEFAULT_SVG_FILTERS },
        imageUrl: outUrl,
        hasAlpha: false,
    };
}

/** 洋红笔迹局部改图 / 消除（Marked Inpaint）—— 传原合成图 + 洋红标记图给模型 */
export async function runSvgMarkedInpaint(input: {
    instruction: string;
    strokes: Array<{ points: Array<{ x: number; y: number }>; size: number; color: string }>;
    width: number;
    height: number;
    layers: SvgLayerNode[];
    imageConfig: ApiConfig;
    platformGroup?: string;
    runEditImage: EditImageRunner;
}): Promise<SvgLayerNode> {
    if (!input.strokes.length) throw new Error('请先在画布上用洋红画笔涂抹需要修改或消除的区域');
    const cleanBlob = await compositeSvgSceneToBlob({
        width: input.width,
        height: input.height,
        layers: input.layers,
        scale: 1,
        format: 'png',
    });
    const markedBlob = await compositeSvgSceneToBlob({
        width: input.width,
        height: input.height,
        layers: input.layers,
        scale: 1,
        format: 'png',
        overlayStrokes: input.strokes,
    });
    const cleanUrl = await blobToDataUrl(cleanBlob);
    const markedUrl = await blobToDataUrl(markedBlob);

    const edit = input.instruction.trim() || 'Remove only the object the mark is drawn on, and fill in what is behind it.';
    const prompt = [
        'IMAGE 2 shows visual annotations (boxes, arrows, or strokes) marking exact spatial edits.',
        `Execute this edit on IMAGE 1 following the marks in IMAGE 2: ${edit}`,
        'Remove all drawn annotation markers from the rendered output and preserve all unedited regions of IMAGE 1.',
    ].join('\n');

    const ratio = resolveEditAspectRatio(input.width, input.height, input.imageConfig);
    const platformGroup = isFlowWebModel(input.imageConfig.id) ? undefined : input.platformGroup;
    const urls = await input.runEditImage(cleanUrl, prompt, input.imageConfig, ratio, '2K', {
        rawPrompt: true,
        platformGroup,
        refImages: [markedUrl],
    });
    const hit = urls?.find((u) => Boolean(u));
    if (!hit) throw new Error('局部改图未返回图片');
    const outBlob = await getBlobFromUrl(hit, { compressForApi: false });
    const outUrl = await blobToDataUrl(outBlob);

    return {
        id: `svg-img-${crypto.randomUUID()}`,
        name: input.instruction.trim() ? `局部改图 · ${input.instruction.trim().slice(0, 10)}` : '局部消除结果',
        kind: 'image',
        x: 0,
        y: 0,
        width: input.width,
        height: input.height,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        filters: { ...DEFAULT_SVG_FILTERS },
        imageUrl: outUrl,
        hasAlpha: false,
    };
}

/** 一键主体透明抠图（RGBA Cutout） */
export async function runSvgLayerCutout(input: {
    layer: SvgLayerNode;
    canvasWidth: number;
    canvasHeight: number;
    imageConfig: ApiConfig;
    platformGroup?: string;
    runEditImage: EditImageRunner;
}): Promise<{ imageUrl: string; x: number; y: number; width: number; height: number; hasAlpha: boolean }> {
    if (!input.layer.imageUrl) throw new Error('仅支持对图片贴图层执行透明抠图');
    const prompt = 'Extract ONLY the main foreground subject from IMAGE 1 as a clean standalone cutout. Keep the subject faithful to its exact pose, lighting, fine hair/fur edges, and texture with all edges intact. Remove the surrounding environment completely, isolated on a completely transparent background.';
    const ratio = resolveEditAspectRatio(input.layer.width, input.layer.height, input.imageConfig);
    const platformGroup = isFlowWebModel(input.imageConfig.id) ? undefined : input.platformGroup;
    const urls = await input.runEditImage(input.layer.imageUrl, prompt, input.imageConfig, ratio, '2K', {
        rawPrompt: true,
        platformGroup,
    });
    const hit = urls?.find((u) => Boolean(u));
    if (!hit) throw new Error('主体抠图未返回图片');

    const rawBlob = await getBlobFromUrl(hit, { compressForApi: false });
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

    const alphaBlob = hasAlpha ? rawBlob : await transparentizeLayer(rawBlob, 'subject');
    const tight = await extractTightLayerFromBlob(alphaBlob, input.layer.width, input.layer.height, { isBackground: false });
    await ensureAlphaMaskForImage(tight.url);
    return {
        imageUrl: tight.url,
        x: Math.round(input.layer.x + tight.x),
        y: Math.round(input.layer.y + tight.y),
        width: tight.width,
        height: tight.height,
        hasAlpha: true,
    };
}

/** 单层快速 AI 改图 */
export async function runSvgLayerQuickEdit(input: {
    layer: SvgLayerNode;
    instruction: string;
    imageConfig: ApiConfig;
    platformGroup?: string;
    runEditImage: EditImageRunner;
}): Promise<{ imageUrl: string; hasAlpha: boolean }> {
    if (!input.layer.imageUrl) throw new Error('仅支持对图片贴图层执行 AI 改图');
    const prompt = input.layer.hasAlpha
        ? `${input.instruction.trim()}\nChange only what this asks for and keep the rest of the subject the same. Isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow.`
        : `${input.instruction.trim()}\nChange only what this asks for and keep the rest of the picture the same.`;
    const ratio = resolveEditAspectRatio(input.layer.width, input.layer.height, input.imageConfig);
    const platformGroup = isFlowWebModel(input.imageConfig.id) ? undefined : input.platformGroup;
    const urls = await input.runEditImage(input.layer.imageUrl, prompt, input.imageConfig, ratio, '2K', {
        rawPrompt: true,
        platformGroup,
    });
    const hit = urls?.find((u) => Boolean(u));
    if (!hit) throw new Error('单层改图未返回图片');
    const rawBlob = await getBlobFromUrl(hit, { compressForApi: false });
    if (input.layer.hasAlpha) {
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
        const url = await blobToDataUrl(finalBlob);
        await ensureAlphaMaskForImage(url);
        return { imageUrl: url, hasAlpha: true };
    }
    const url = await blobToDataUrl(rawBlob);
    return { imageUrl: url, hasAlpha: false };
}

/** 保存结果到历史并供发送到画布使用 */
export async function saveSvgBlobsAsHistoryItems(options: {
    blobs: Blob[];
    names: string[];
    modelName: string;
}): Promise<HistoryItem[]> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs(options.blobs, options.names, `svg_editor_${groupId.slice(0, 8)}`);
    const now = Date.now();
    const items: HistoryItem[] = [];
    for (let i = 0; i < options.blobs.length; i++) {
        let width = 0;
        let height = 0;
        try {
            const bmp = await createImageBitmap(options.blobs[i]);
            width = bmp.width;
            height = bmp.height;
            bmp.close();
        } catch { /* ignore */ }
        const name = options.names[i] || `SVG 作品 ${i + 1}`;
        items.push({
            id: crypto.randomUUID(),
            type: 'image',
            status: 'completed',
            progress: 100,
            modelName: options.modelName,
            ...createHistoryTimeFields(now + i),
            prompt: `SVG 图层编辑器 · ${name}`,
            studioTool: 'svg-editor',
            layerSplitGroupId: groupId,
            layerSplitIndex: i,
            width,
            height,
            url: saved.layerUrls[i],
            originalUrl: saved.remoteUrls[i],
            _assetId: saved.assetIds[i] || undefined,
            ...(saved.usedOss
                ? {
                    _globalOssUrlOnly: true,
                    ossUploaded: true,
                    _ossRemoteUrl: saved.remoteUrls[i],
                    _ossThumbnailUrl: saved.layerUrls[i],
                }
                : {}),
        });
    }
    await persistHistoryToStorage(items, { force: true });
    return items;
}
