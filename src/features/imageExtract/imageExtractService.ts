import type { ApiConfig } from '../../config/api.types';
import type { CanvasNode, HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { getRatiosForModel } from '../../config/api.constants';
import { isFlowWebModel } from '../../config/flowWebModels';
import type { FlowLayerTool } from '../../app/workspaceBrowser/flowWebLayerSplit';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { resolveLayerSplitAuth, runSeedreamLayerSplit, storeLayerSplitBlobs, storeLayerSplitHistoryFields } from '../../services/layerSplitApi';
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';
import { getFalPrefix, resolveImageUrlForFalApi } from '../../utils/falComflyApi';
import { createHistoryTimeFields } from '../../utils/historySort';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import {
    layerSplitHistoryModelName,
    layerSplitMissingKeyMessage,
    type LayerSplitChannel,
} from '../../utils/layerSplit';
import { LAYER_SPLIT_DEFAULT_KEY } from '../../utils/layerSplitKeys';
import {
    buildNb3LayerDecompositionInput,
    NB3_LAYER_DECOMPOSITION_API_PATH,
    runNb3FalImageTool,
    type Nb3ToolResolution,
} from '../../utils/nanoBanana3ToolsFal';
import {
    blobToDataUrl,
    buildLayerEditPrompt,
    buildLayerUpscalePrompt,
    buildSubSlicePrompt,
    detectCanvasAlpha,
    downscaleImageToMaxEdge,
    extractTightLayerFromBlob,
    loadHtmlImage,
    prepareLayerForUpscale,
} from './imageExtractEngine';
import {
    defaultLayerName,
    inferLayerKind,
    type ExtractLayer,
} from './imageExtractTypes';

function makeVirtualSourceNode(imageUrl: string, name: string, width: number, height: number): CanvasNode {
    return {
        id: `image-extract-virtual-${Date.now()}`,
        type: 'input-image',
        nodeName: name || '原图',
        x: 0,
        y: 0,
        width: width || 512,
        height: height || 512,
        content: imageUrl,
        prompt: '',
        settings: {},
    };
}

/** 为 Flow 渠道和普通生图渠道匹配最合适的比例参数（Flow 渠道不接受 Auto） */
export function resolveEditAspectRatio(width: number, height: number, config: ApiConfig): string {
    if (!isFlowWebModel(config.id)) return 'Auto';
    const allowed = getRatiosForModel(config.id);
    const ratio = width > 0 && height > 0 ? width / height : 1;
    let best = '16:9';
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const token of allowed) {
        const match = /^(\d+):(\d+)$/.exec(token.trim());
        if (!match) continue;
        const target = Number(match[1]) / Number(match[2]);
        const diff = Math.abs(Math.log(ratio / target));
        if (diff < bestDiff) {
            bestDiff = diff;
            best = token;
        }
    }
    return best;
}

/**
 * 检测某张返回层是否是拆层接口附带的「完整原图/合图预览」：
 * 若几乎完全不透明（透明像素 < 2%）且在 96px 缩略图上与原图平均 RGB 差 < 14，则判定为多余完整原图。
 */
async function isDuplicateOfOriginalImage(layerBlob: Blob, originalDataUrl: string): Promise<boolean> {
    if (!originalDataUrl) return false;
    const objUrl = URL.createObjectURL(layerBlob);
    try {
        const [origImg, layerImg] = await Promise.all([loadHtmlImage(originalDataUrl), loadHtmlImage(objUrl)]);
        const size = 96;
        const c1 = document.createElement('canvas');
        const c2 = document.createElement('canvas');
        c1.width = c2.width = size;
        c1.height = c2.height = size;
        const ctx1 = c1.getContext('2d', { willReadFrequently: true });
        const ctx2 = c2.getContext('2d', { willReadFrequently: true });
        if (!ctx1 || !ctx2) return false;
        ctx1.drawImage(origImg, 0, 0, size, size);
        ctx2.drawImage(layerImg, 0, 0, size, size);
        const d1 = ctx1.getImageData(0, 0, size, size).data;
        const d2 = ctx2.getImageData(0, 0, size, size).data;
        const total = size * size;
        let transparentCount = 0;
        let diffSum = 0;
        for (let i = 0; i < d1.length; i += 4) {
            if (d2[i + 3] < 240) transparentCount++;
            diffSum += Math.abs(d1[i] - d2[i]) + Math.abs(d1[i + 1] - d2[i + 1]) + Math.abs(d1[i + 2] - d2[i + 2]);
        }
        const transparentRatio = transparentCount / total;
        const meanChannelDiff = diffSum / (total * 3);
        return transparentRatio < 0.02 && meanChannelDiff < 14;
    } catch {
        return false;
    } finally {
        URL.revokeObjectURL(objUrl);
    }
}

/** 将拆层返回的多张 Blob 转为紧致 ExtractLayer 数组 */
async function hydrateLayersFromBlobs(
    blobs: Blob[],
    canvasWidth: number,
    canvasHeight: number,
    options?: {
        subSliceParent?: ExtractLayer;
        namePrefix?: string;
        originalDataUrl?: string;
    },
): Promise<ExtractLayer[]> {
    // 若拆层渠道附带了未拆分的完整原图预览（>=3 层时），自动过滤掉该张多余原图
    let filteredBlobs = blobs;
    if (!options?.subSliceParent && options?.originalDataUrl && blobs.length >= 3) {
        const flags = await Promise.all(blobs.map((b) => isDuplicateOfOriginalImage(b, options.originalDataUrl!)));
        const kept = blobs.filter((_, idx) => !flags[idx]);
        if (kept.length >= 2) {
            filteredBlobs = kept;
        }
    }

    const layers: ExtractLayer[] = [];
    const total = filteredBlobs.length;
    const parent = options?.subSliceParent;

    for (let index = 0; index < total; index++) {
        const isBackground = !parent && index === 0;
        const targetW = parent ? parent.width : canvasWidth;
        const targetH = parent ? parent.height : canvasHeight;
        const tight = await extractTightLayerFromBlob(filteredBlobs[index], targetW, targetH, { isBackground });
        const versionId = `v-${crypto.randomUUID()}`;
        const kind = parent ? parent.kind : inferLayerKind(index, total, tight.hasAlpha);
        const name = parent
            ? `${options?.namePrefix || parent.name} · 子层 ${index + 1}`
            : defaultLayerName(index, tight.hasAlpha);

        layers.push({
            id: `layer-${crypto.randomUUID()}`,
            name,
            kind,
            x: parent ? Math.round(parent.x + tight.x) : tight.x,
            y: parent ? Math.round(parent.y + tight.y) : tight.y,
            width: tight.width,
            height: tight.height,
            naturalWidth: tight.naturalWidth,
            naturalHeight: tight.naturalHeight,
            scale: parent ? parent.scale : 1,
            opacity: parent ? parent.opacity : 1,
            feather: 0,
            visible: true,
            locked: false,
            hasAlpha: tight.hasAlpha,
            url: tight.url,
            versions: [
                {
                    id: versionId,
                    label: 'v1',
                    url: tight.url,
                    width: tight.naturalWidth,
                    height: tight.naturalHeight,
                    hasAlpha: tight.hasAlpha,
                    createdAt: Date.now(),
                    note: parent ? '子层拆分' : '初始拆层',
                },
            ],
            activeVersionId: versionId,
            groupId: parent?.groupId ?? null,
        });
    }
    return layers;
}

/**
 * 执行一键自动分层（或对单层执行再拆分）。
 * 支持 Fal（Nano Banana 3 / Seedream 5.5 / Seedream 5.0 Pro）、Soon（Seedream 5.5）及其他画布已配置拆层渠道。
 */
export async function runImageExtractSlice(input: {
    imageUrl: string;
    imageName: string;
    channel: LayerSplitChannel;
    keyChoice?: string;
    nb3LayerCount?: number;
    nb3Resolution?: Nb3ToolResolution;
    prompt?: string;
    subSliceParent?: ExtractLayer;
    /** Flow 渠道：调用方工具，决定打开哪个 Flow 工具并记到历史的 studioTool。 */
    flowTool?: FlowLayerTool;
    signal?: AbortSignal;
    onStatus?: (stage: string, progress: number) => void;
}): Promise<{
    layers: ExtractLayer[];
    canvasWidth: number;
    canvasHeight: number;
    preparedSourceUrl: string;
    /** Flow 渠道：已写入生成历史（SQL）的记录，交给页面放进历史列表。 */
    historyItem?: HistoryItem;
}> {
    const startTime = Date.now();
    input.onStatus?.('正在预处理图片…', 8);
    const prepared = await downscaleImageToMaxEdge(input.imageUrl, 1200);
    input.signal?.throwIfAborted();

    const prompt = (input.prompt || '').trim() || (
        input.subSliceParent ? buildSubSlicePrompt(input.subSliceParent.hasAlpha) : ''
    );

    let blobs: Blob[] = [];
    if (input.channel === 'nb3') {
        const auth = resolveLayerSplitAuth('nb3', input.keyChoice || LAYER_SPLIT_DEFAULT_KEY);
        if (!auth.apiKey) {
            throw new Error(
                input.keyChoice && input.keyChoice !== LAYER_SPLIT_DEFAULT_KEY
                    ? '所选 Key 已失效或不属于当前渠道，请重新选择 Key'
                    : layerSplitMissingKeyMessage('nb3'),
            );
        }
        if (!auth.baseUrl) throw new Error('未配置 Fal 渠道 API 地址');
        input.onStatus?.('正在上传图片到 Fal…', 16);
        const remoteUrl = await resolveImageUrlForFalApi(prepared.dataUrl);
        input.signal?.throwIfAborted();
        const falPrefix = getFalPrefix(auth.baseUrl);
        const body = buildNb3LayerDecompositionInput({
            imageUrl: remoteUrl,
            numLayers: input.subSliceParent ? 3 : (input.nb3LayerCount ?? 4),
            resolution: input.nb3Resolution ?? '2K',
            prompt,
        });
        input.onStatus?.('正在调用 Nano Banana 3 · Fal 分层拆解…', 28);
        const urls = await runNb3FalImageTool({
            falPrefix,
            apiKey: auth.apiKey,
            modelPath: NB3_LAYER_DECOMPOSITION_API_PATH,
            body,
            signal: input.signal,
            onProgress: (p) => input.onStatus?.('正在生成独立透明图层…', Math.max(28, Math.min(88, p))),
        });
        input.signal?.throwIfAborted();
        input.onStatus?.('正在下载并扫描透明边界…', 90);
        blobs = await Promise.all(urls.map((url) => getBlobFromUrl(url, { compressForApi: false })));
    } else {
        input.onStatus?.('正在提交图层分解任务…', 20);
        const virtualNode = makeVirtualSourceNode(prepared.dataUrl, input.imageName, prepared.width, prepared.height);
        const result = await runSeedreamLayerSplit({
            imageUrl: prepared.dataUrl,
            prompt,
            sourceNode: virtualNode,
            channel: input.channel,
            keyChoice: input.keyChoice || LAYER_SPLIT_DEFAULT_KEY,
            naturalWidth: prepared.width,
            naturalHeight: prepared.height,
            flowTool: input.flowTool,
            signal: input.signal,
            onProgress: (p) => input.onStatus?.('正在生成独立图层…', Math.max(20, Math.min(88, p))),
        });
        input.signal?.throwIfAborted();
        blobs = result.blobs;
    }

    if (!blobs.length) throw new Error('模型未返回有效图层');
    input.onStatus?.('正在裁紧透明边界并构建 3D 场景…', 94);
    const layers = await hydrateLayersFromBlobs(blobs, prepared.width, prepared.height, {
        subSliceParent: input.subSliceParent,
        originalDataUrl: prepared.dataUrl,
    });
    let historyItem: HistoryItem | undefined;
    if (input.channel === 'flow') {
        input.onStatus?.('正在写入生成历史…', 97);
        historyItem = await saveFlowSliceHistoryItem(blobs, prompt, startTime, input.flowTool ?? 'image-extract');
    }
    input.onStatus?.('图层拆解完成', 100);

    return {
        layers,
        canvasWidth: prepared.width,
        canvasHeight: prepared.height,
        preparedSourceUrl: prepared.dataUrl,
        historyItem,
    };
}

async function ensureLayerResultBlob(
    resultUrl: string,
    preserveAlpha: boolean,
): Promise<{ url: string; width: number; height: number; hasAlpha: boolean }> {
    const rawBlob = await getBlobFromUrl(resultUrl, { compressForApi: false });
    const objectUrl = URL.createObjectURL(rawBlob);
    let hasAlpha = false;
    let width = 0;
    let height = 0;
    try {
        const img = await loadHtmlImage(objectUrl);
        width = img.naturalWidth || img.width || 1;
        height = img.naturalHeight || img.height || 1;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            hasAlpha = detectCanvasAlpha(ctx, width, height);
        }
    } finally {
        URL.revokeObjectURL(objectUrl);
    }

    if (preserveAlpha && !hasAlpha) {
        const transparentBlob = await transparentizeLayer(rawBlob, 'subject');
        const tight = await extractTightLayerFromBlob(transparentBlob, width, height, { isBackground: false });
        return {
            url: tight.url,
            width: tight.naturalWidth,
            height: tight.naturalHeight,
            hasAlpha: tight.hasAlpha,
        };
    }

    if (preserveAlpha && hasAlpha) {
        const tight = await extractTightLayerFromBlob(rawBlob, width, height, { isBackground: false });
        return {
            url: tight.url,
            width: tight.naturalWidth,
            height: tight.naturalHeight,
            hasAlpha: true,
        };
    }

    return {
        url: await blobToDataUrl(rawBlob),
        width,
        height,
        hasAlpha,
    };
}

/**
 * 单层 AI 指令改图（支持 Flow 渠道 Nano Banana 3 / Pro / 2.1 以及画布内所有 Fal / Soon / 通用生图模型）。
 */
export async function runImageExtractLayerEdit(input: {
    layer: ExtractLayer;
    userPrompt: string;
    imageConfig: ApiConfig;
    platformGroup?: string;
    runEditImage: EditImageRunner;
}): Promise<{ url: string; width: number; height: number; hasAlpha: boolean }> {
    const prompt = buildLayerEditPrompt({
        userPrompt: input.userPrompt,
        layerName: input.layer.name,
        kind: input.layer.kind,
        hasAlpha: input.layer.hasAlpha,
    });
    const ratio = resolveEditAspectRatio(input.layer.naturalWidth, input.layer.naturalHeight, input.imageConfig);
    const platformGroup = isFlowWebModel(input.imageConfig.id) ? undefined : input.platformGroup;
    const urls = await input.runEditImage(input.layer.url, prompt, input.imageConfig, ratio, '2K', {
        rawPrompt: true,
        platformGroup,
    });
    const hit = urls?.find((url) => Boolean(url));
    if (!hit) throw new Error('模型未返回修改后的图层图片');
    return ensureLayerResultBlob(hit, input.layer.hasAlpha);
}

/**
 * 单层 AI 高清放大（支持 Flow 渠道与画布内所有生图模型）。
 */
export async function runImageExtractLayerUpscale(input: {
    layer: ExtractLayer;
    imageConfig: ApiConfig;
    platformGroup?: string;
    runEditImage: EditImageRunner;
}): Promise<{ url: string; width: number; height: number; hasAlpha: boolean }> {
    const refUrl = await prepareLayerForUpscale(input.layer);
    const prompt = buildLayerUpscalePrompt(input.layer.name, input.layer.hasAlpha);
    const ratio = resolveEditAspectRatio(input.layer.naturalWidth, input.layer.naturalHeight, input.imageConfig);
    const platformGroup = isFlowWebModel(input.imageConfig.id) ? undefined : input.platformGroup;
    const urls = await input.runEditImage(refUrl, prompt, input.imageConfig, ratio, '2K', {
        rawPrompt: true,
        platformGroup,
    });
    const hit = urls?.find((url) => Boolean(url));
    if (!hit) throw new Error('模型未返回放大后的图层图片');
    return ensureLayerResultBlob(hit, input.layer.hasAlpha);
}

/**
 * 将一个或多个 Blob 保存为历史记录项（studioTool: 'image-extract'），可用于直接发送到画布。
 */
/** Flow 拆图完成后按画布拆分图层的格式写一条生成历史：首图 + 全部图层（mjImages）。 */
async function saveFlowSliceHistoryItem(blobs: Blob[], prompt: string, startTime: number, tool: FlowLayerTool): Promise<HistoryItem> {
    const id = crypto.randomUUID();
    const durationMs = Math.max(0, Date.now() - startTime);
    const item: HistoryItem = {
        id,
        type: 'image',
        url: '',
        prompt: prompt || '图层分解',
        ...createHistoryTimeFields(startTime),
        status: 'completed',
        progress: 100,
        modelName: layerSplitHistoryModelName('flow'),
        studioTool: tool,
        layerSplitCount: blobs.length,
        durationMs,
        generationTime: `${(durationMs / 1000).toFixed(1)}s`,
        ...(await storeLayerSplitHistoryFields(blobs, `flow_${id.slice(0, 8)}`)),
    };
    await persistHistoryToStorage([item], { force: true });
    return item;
}

export async function saveExtractBlobsAsHistoryItems(options: {
    blobs: Blob[];
    names: string[];
    modelName: string;
}): Promise<HistoryItem[]> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs(options.blobs, options.names, `extract_${groupId.slice(0, 8)}`);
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
        const name = options.names[i] || `图层 ${i + 1}`;
        items.push({
            id: crypto.randomUUID(),
            type: 'image',
            status: 'completed',
            progress: 100,
            modelName: options.modelName,
            ...createHistoryTimeFields(now + i),
            prompt: `3D 图层拆解 · ${name}`,
            studioTool: 'image-extract',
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
