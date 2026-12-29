import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';
import { getBlobFromUrl } from '../../hooks/useGeneration/helpers';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { requestCanvasAccountVision } from '../../utils/toolVisionModels';
import { loadChatApiProtocol } from '../../utils/webSearchChat';
import {
    analyzeRegionCoverage,
    applyLivePatchFeather,
    buildAutoAnalyzeMapPrompt,
    buildMapBorderPrompt,
    buildRegionGuideAndMask,
    buildSeamlessPatchPixels,
    buildSmartRefHarvestPrompt,
    buildVisionAssistantPrompt,
    computeNeighborhoodWindow,
    computeRegionContextWindow,
    computeSurroundingFallbackCrops,
    fitRegionRequestFrame,
    parseLlmRegionSuggestions,
    parseMapVisualProfile,
    parseSmartRefCrops,
    sampleBoundaryColorAnchors,
    writePngDpi,
    type MapBorderAutoRef,
    type MapBorderCanvasState,
    type MapBorderChatMessage,
    type MapBorderLlmSuggestion,
    type MapBorderPatchLayer,
    type MapBorderPresetId,
    type MapBorderRect,
    type MapBorderRegion,
    type MapBorderViewId,
    type MapVisualProfile,
} from './mapBorderExpand';

function makeCanvas(width: number, height: number, readback = false) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d', { willReadFrequently: readback });
    if (!ctx) throw new Error('无法创建 2D 画布上下文。');
    return { canvas, ctx };
}

export async function loadImageElement(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('图片解码失败，请重试。'));
        img.src = src;
    });
}

async function loadBitmapFromUrl(url: string): Promise<ImageBitmap> {
    if (url.startsWith('data:')) {
        const response = await fetch(url);
        return createImageBitmap(await response.blob());
    }
    const blob = await getBlobFromUrl(url, { compressForApi: false });
    return createImageBitmap(blob);
}

/** 将底图与所有可见补丁图层（含软橡皮擦蒙版与透明度）合成为完整像素画布。 */
export async function renderCompositeCanvas(
    baseCanvas: HTMLCanvasElement,
    canvasState: MapBorderCanvasState,
    patches: MapBorderPatchLayer[],
): Promise<HTMLCanvasElement> {
    const { canvas, ctx } = makeCanvas(canvasState.width, canvasState.height, true);
    ctx.drawImage(baseCanvas, canvasState.baseX, canvasState.baseY);

    for (const patch of patches) {
        if (!patch.visible || patch.opacity <= 0) continue;
        const patchImg = await loadImageElement(patch.dataUrl);
        if (patch.maskDataUrl) {
            const maskImg = await loadImageElement(patch.maskDataUrl);
            const temp = makeCanvas(patch.width, patch.height);
            temp.ctx.drawImage(patchImg, 0, 0, patch.width, patch.height);
            temp.ctx.globalCompositeOperation = 'destination-in';
            temp.ctx.drawImage(maskImg, 0, 0, patch.width, patch.height);
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
            ctx.drawImage(temp.canvas, patch.x, patch.y);
            ctx.restore();
            temp.canvas.width = temp.canvas.height = 1;
        } else {
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
            ctx.drawImage(patchImg, patch.x, patch.y, patch.width, patch.height);
            ctx.restore();
        }
    }
    return canvas;
}

/** 仅渲染指定局部窗口 winRect 内的合成像素（大图 8K/12K/16K 时避免分配整图临时画布与全图 getImageData）。 */
export async function renderCompositeWindow(
    baseCanvas: HTMLCanvasElement,
    canvasState: MapBorderCanvasState,
    patches: MapBorderPatchLayer[],
    winRect: { x: number; y: number; width: number; height: number },
): Promise<HTMLCanvasElement> {
    const { canvas, ctx } = makeCanvas(winRect.width, winRect.height, true);
    ctx.drawImage(baseCanvas, canvasState.baseX - winRect.x, canvasState.baseY - winRect.y);

    for (const patch of patches) {
        if (!patch.visible || patch.opacity <= 0) continue;
        // Skip patches that do not intersect winRect
        if (
            patch.x + patch.width <= winRect.x ||
            patch.y + patch.height <= winRect.y ||
            patch.x >= winRect.x + winRect.width ||
            patch.y >= winRect.y + winRect.height
        ) {
            continue;
        }
        const patchImg = await loadImageElement(patch.dataUrl);
        if (patch.maskDataUrl) {
            const maskImg = await loadImageElement(patch.maskDataUrl);
            const temp = makeCanvas(patch.width, patch.height);
            temp.ctx.drawImage(patchImg, 0, 0, patch.width, patch.height);
            temp.ctx.globalCompositeOperation = 'destination-in';
            temp.ctx.drawImage(maskImg, 0, 0, patch.width, patch.height);
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
            ctx.drawImage(temp.canvas, patch.x - winRect.x, patch.y - winRect.y);
            ctx.restore();
            temp.canvas.width = temp.canvas.height = 1;
        } else {
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
            ctx.drawImage(patchImg, patch.x - winRect.x, patch.y - winRect.y, patch.width, patch.height);
            ctx.restore();
        }
    }
    return canvas;
}

/** 直接按缩放尺寸渲染全图缩略合成（用于全局画风参考与 LLM 看图，避免大图内存暴涨）。 */
export async function renderScaledComposite(
    baseCanvas: HTMLCanvasElement,
    canvasState: MapBorderCanvasState,
    patches: MapBorderPatchLayer[],
    maxSide: number,
): Promise<{ canvas: HTMLCanvasElement; scale: number }> {
    const scale = Math.min(1, maxSide / Math.max(canvasState.width, canvasState.height));
    const w = Math.max(64, Math.round(canvasState.width * scale));
    const h = Math.max(64, Math.round(canvasState.height * scale));
    const { canvas, ctx } = makeCanvas(w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
        baseCanvas,
        canvasState.baseX * scale,
        canvasState.baseY * scale,
        canvasState.baseWidth * scale,
        canvasState.baseHeight * scale,
    );

    for (const patch of patches) {
        if (!patch.visible || patch.opacity <= 0) continue;
        const patchImg = await loadImageElement(patch.dataUrl);
        const dx = patch.x * scale;
        const dy = patch.y * scale;
        const dw = Math.max(1, patch.width * scale);
        const dh = Math.max(1, patch.height * scale);
        if (patch.maskDataUrl) {
            const maskImg = await loadImageElement(patch.maskDataUrl);
            const temp = makeCanvas(Math.max(1, Math.round(dw)), Math.max(1, Math.round(dh)));
            temp.ctx.drawImage(patchImg, 0, 0, temp.canvas.width, temp.canvas.height);
            temp.ctx.globalCompositeOperation = 'destination-in';
            temp.ctx.drawImage(maskImg, 0, 0, temp.canvas.width, temp.canvas.height);
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
            ctx.drawImage(temp.canvas, dx, dy, dw, dh);
            ctx.restore();
            temp.canvas.width = temp.canvas.height = 1;
        } else {
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
            ctx.drawImage(patchImg, dx, dy, dw, dh);
            ctx.restore();
        }
    }
    return { canvas, scale };
}

/** 生成带有编号红框、棋盘格空白区和原图边界标识的视觉标注图，供多模态 LLM 看图分析。 */
export async function renderAnnotatedMapForVision(
    baseCanvas: HTMLCanvasElement,
    canvasState: MapBorderCanvasState,
    patches: MapBorderPatchLayer[],
    regions: MapBorderRegion[],
    selectedRegionId: string,
): Promise<string> {
    const { canvas: scaledComp, scale } = await renderScaledComposite(baseCanvas, canvasState, patches, 1280);
    const w = scaledComp.width;
    const h = scaledComp.height;
    const { canvas, ctx } = makeCanvas(w, h);

    // Subtle checker background so vision LLM clearly distinguishes transparent outpaint margins
    const cell = 14;
    ctx.fillStyle = '#e4e4e7';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#cfcfd6';
    for (let y = 0; y < h; y += cell) {
        for (let x = ((y / cell) % 2) * cell; x < w; x += cell * 2) {
            ctx.fillRect(x, y, cell, cell);
        }
    }

    ctx.drawImage(scaledComp, 0, 0, w, h);
    scaledComp.width = scaledComp.height = 1;

    // Draw original base bounds outline if canvas was expanded
    if (
        canvasState.baseX !== 0 ||
        canvasState.baseY !== 0 ||
        canvasState.baseWidth !== canvasState.width ||
        canvasState.baseHeight !== canvasState.height
    ) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(
            canvasState.baseX * scale,
            canvasState.baseY * scale,
            canvasState.baseWidth * scale,
            canvasState.baseHeight * scale,
        );
        ctx.restore();
    }

    // Draw numbered red selection boxes or freeform pen polygons matching the user's workflow
    regions.forEach((region, index) => {
        const rx = region.x * scale;
        const ry = region.y * scale;
        const rw = region.width * scale;
        const rh = region.height * scale;
        const isSelected = region.id === selectedRegionId;
        const pts = region.points && region.points.length >= 3 ? region.points : null;

        ctx.save();
        ctx.fillStyle = isSelected ? 'rgba(239, 68, 68, 0.16)' : 'rgba(239, 68, 68, 0.08)';
        ctx.strokeStyle = isSelected ? '#ef4444' : '#f87171';
        ctx.lineWidth = isSelected ? 3 : 2;
        if (pts) {
            ctx.beginPath();
            ctx.moveTo(pts[0].x * scale, pts[0].y * scale);
            for (let k = 1; k < pts.length; k++) {
                ctx.lineTo(pts[k].x * scale, pts[k].y * scale);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else {
            ctx.fillRect(rx, ry, rw, rh);
            ctx.strokeRect(rx, ry, rw, rh);
        }

        const tag = `#${index + 1} ${pts ? '自由 ' : ''}${region.width}×${region.height}`;
        ctx.font = 'bold 13px sans-serif';
        const metrics = ctx.measureText(tag);
        const badgeW = metrics.width + 12;
        const badgeH = 20;
        const bx = Math.min(w - badgeW - 2, Math.max(2, rx));
        const by = ry >= badgeH + 4 ? ry - badgeH - 2 : ry + 4;
        ctx.fillStyle = isSelected ? '#dc2626' : '#18181b';
        ctx.fillRect(bx, by, badgeW, badgeH);
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, bx + 6, by + badgeH / 2);
        ctx.restore();
    });

    const url = canvas.toDataURL('image/jpeg', 0.88);
    canvas.width = canvas.height = 1;
    return url;
}

function callEditImageWithAbort(
    source: string,
    prompt: string,
    config: ApiConfig,
    ratio: string,
    resolution: string,
    options: {
        refImages: string[];
        maskBase64: string;
        maskWidth: number;
        maskHeight: number;
        platformGroup: string;
        savedApiKeyId?: string;
    },
    run: EditImageRunner,
    signal: AbortSignal,
    onProgress: (value: number) => void,
): Promise<string[] | null> {
    signal.throwIfAborted();
    return new Promise<string[] | null>((resolve, reject) => {
        let remoteTaskId = '';
        let receiving = true;
        const cancelRemote = () => {
            if (remoteTaskId) {
                window.dispatchEvent(new CustomEvent('cancelPolling', { detail: { taskId: remoteTaskId } }));
            }
        };
        const onAbort = () => {
            receiving = false;
            cancelRemote();
            reject(new DOMException('已停止地图延展生成。', 'AbortError'));
        };
        signal.addEventListener('abort', onAbort, { once: true });

        void Promise.resolve()
            .then(() => {
                signal.throwIfAborted();
                return run(source, prompt, { ...config }, ratio, resolution, {
                    rawPrompt: true,
                    preserveImageDimensions: true,
                    retrySchemaErrors: false,
                    platformGroup: options.platformGroup,
                    savedApiKeyId: options.savedApiKeyId || undefined,
                    refImages: options.refImages,
                    markerMasks: [
                        {
                            nodeId: `map-border-${crypto.randomUUID().slice(0, 8)}`,
                            mask: options.maskBase64,
                            width: options.maskWidth,
                            height: options.maskHeight,
                        },
                    ],
                    sourceSettings: {
                        batchSize: 1,
                        batchCount: 1,
                        imageCount: 1,
                        numImages: 1,
                        gptImageOutputFormat: 'png',
                    },
                    onProgress: (val) => {
                        if (receiving && !signal.aborted) onProgress(val);
                    },
                    onRemoteTaskId: (id) => {
                        remoteTaskId = id;
                        if (signal.aborted) cancelRemote();
                    },
                });
            })
            .then(resolve, reject)
            .finally(() => {
                receiving = false;
                signal.removeEventListener('abort', onAbort);
            });
    });
}

export interface RunRegionBorderResult {
    patch: MapBorderPatchLayer;
    prompt: string;
    seamDelta: number;
    harvestedRefs: MapBorderAutoRef[];
    /** 单独选区对应的 API 生成图（含精确像素尺寸与 DPI，用于直接写入 SQLite 素材库）。 */
    regionAsset: {
        blob: Blob;
        thumbnail: Blob;
        width: number;
        height: number;
    };
}

const liveFeatherCache = new Map<
    string,
    { rawPixels: Uint8ClampedArray; baseOpaqueMask?: Uint8ClampedArray; width: number; height: number }
>();

/** 生成后实时拖动「边缘羽化」滑块时无损重算补丁图层的羽化 PNG（毫秒级缓存响应）。 */
export async function reapplyPatchFeatherRuntime(
    patch: MapBorderPatchLayer,
    nextFeatherPx: number,
): Promise<string> {
    if (!patch.rawDataUrl) return patch.dataUrl;
    let cached = liveFeatherCache.get(patch.rawDataUrl);
    if (!cached) {
        const rawImg = await loadImageElement(patch.rawDataUrl);
        const rawCanvas = makeCanvas(patch.width, patch.height, true);
        rawCanvas.ctx.drawImage(rawImg, 0, 0, patch.width, patch.height);
        const rawPixels = rawCanvas.ctx.getImageData(0, 0, patch.width, patch.height).data;
        rawCanvas.canvas.width = rawCanvas.canvas.height = 1;

        let baseOpaqueMask: Uint8ClampedArray | undefined;
        if (patch.baseOpaqueMaskUrl) {
            const maskImg = await loadImageElement(patch.baseOpaqueMaskUrl);
            const maskCanvas = makeCanvas(patch.width, patch.height, true);
            maskCanvas.ctx.drawImage(maskImg, 0, 0, patch.width, patch.height);
            baseOpaqueMask = maskCanvas.ctx.getImageData(0, 0, patch.width, patch.height).data;
            maskCanvas.canvas.width = maskCanvas.canvas.height = 1;
        }
        cached = { rawPixels, baseOpaqueMask, width: patch.width, height: patch.height };
        if (liveFeatherCache.size > 24) {
            const oldestKey = liveFeatherCache.keys().next().value;
            if (oldestKey) liveFeatherCache.delete(oldestKey);
        }
        liveFeatherCache.set(patch.rawDataUrl, cached);
    }

    const feathered = applyLivePatchFeather({
        rawPatchPixels: cached.rawPixels,
        width: cached.width,
        height: cached.height,
        featherPx: nextFeatherPx,
        patchLocalPolygon: patch.localPolygon,
        baseOpaqueMask: cached.baseOpaqueMask,
        featherSides: patch.featherSides,
    });
    const outCanvas = makeCanvas(cached.width, cached.height);
    outCanvas.ctx.putImageData(new ImageData(new Uint8ClampedArray(feathered), cached.width, cached.height), 0, 0);
    const dataUrl = outCanvas.canvas.toDataURL('image/png');
    outCanvas.canvas.width = outCanvas.canvas.height = 1;
    return dataUrl;
}

/** 渲染选区周围的局部放大邻域图（带红框/多边形标注），供看图 LLM 精准识别紧邻的海水、礁石与地形。 */
async function renderNeighborhoodForHarvest(
    baseCanvas: HTMLCanvasElement,
    canvasState: MapBorderCanvasState,
    patches: MapBorderPatchLayer[],
    region: MapBorderRegion,
    neighborWindow: MapBorderRect,
): Promise<string> {
    const rawTile = await renderCompositeWindow(baseCanvas, canvasState, patches, neighborWindow);
    try {
        const scale = Math.min(1, 1024 / Math.max(neighborWindow.width, neighborWindow.height));
        const w = Math.max(64, Math.round(neighborWindow.width * scale));
        const h = Math.max(64, Math.round(neighborWindow.height * scale));
        const { canvas, ctx } = makeCanvas(w, h);
        ctx.fillStyle = '#d4d4d8';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(rawTile, 0, 0, neighborWindow.width, neighborWindow.height, 0, 0, w, h);

        // Draw target selection outline inside neighborhood coordinates
        ctx.save();
        ctx.fillStyle = 'rgba(239, 68, 68, 0.16)';
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        if (region.points && region.points.length >= 3) {
            ctx.beginPath();
            ctx.moveTo((region.points[0].x - neighborWindow.x) * scale, (region.points[0].y - neighborWindow.y) * scale);
            for (let i = 1; i < region.points.length; i++) {
                ctx.lineTo((region.points[i].x - neighborWindow.x) * scale, (region.points[i].y - neighborWindow.y) * scale);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else {
            ctx.fillRect(
                (region.x - neighborWindow.x) * scale,
                (region.y - neighborWindow.y) * scale,
                region.width * scale,
                region.height * scale,
            );
            ctx.strokeRect(
                (region.x - neighborWindow.x) * scale,
                (region.y - neighborWindow.y) * scale,
                region.width * scale,
                region.height * scale,
            );
        }
        ctx.restore();

        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        canvas.width = canvas.height = 1;
        return dataUrl;
    } finally {
        rawTile.width = rawTile.height = 1;
    }
}

/** 从高分辨率原图裁切单张无黑边周边参照图（跳过纯透明空白区）。 */
async function cropSingleSurroundingRef(
    baseCanvas: HTMLCanvasElement,
    canvasState: MapBorderCanvasState,
    patches: MapBorderPatchLayer[],
    rect: MapBorderRect,
    label: string,
    reason: string,
): Promise<MapBorderAutoRef | null> {
    const rx = Math.max(0, Math.min(canvasState.width - 32, Math.round(rect.x)));
    const ry = Math.max(0, Math.min(canvasState.height - 32, Math.round(rect.y)));
    const rw = Math.max(32, Math.min(canvasState.width - rx, Math.round(rect.width)));
    const rh = Math.max(32, Math.min(canvasState.height - ry, Math.round(rect.height)));
    const tile = await renderCompositeWindow(baseCanvas, canvasState, patches, { x: rx, y: ry, width: rw, height: rh });
    try {
        const ctx = tile.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        const pixels = ctx.getImageData(0, 0, rw, rh).data;
        let opaque = 0;
        let sampled = 0;
        const step = Math.max(1, Math.floor(Math.max(rw, rh) / 48));
        for (let y = 0; y < rh; y += step) {
            for (let x = 0; x < rw; x += step) {
                sampled++;
                if (pixels[(y * rw + x) * 4 + 3] >= 200) opaque++;
            }
        }
        // Skip mostly-transparent empty outpaint regions
        if (sampled === 0 || opaque / sampled < 0.35) return null;

        const maxSide = 512;
        const scale = Math.min(1, maxSide / Math.max(rw, rh));
        const outW = Math.max(64, Math.round(rw * scale));
        const outH = Math.max(64, Math.round(rh * scale));
        const out = makeCanvas(outW, outH);
        out.ctx.imageSmoothingEnabled = true;
        out.ctx.imageSmoothingQuality = 'high';
        out.ctx.drawImage(tile, 0, 0, rw, rh, 0, 0, outW, outH);
        const dataUrl = out.canvas.toDataURL('image/png');
        out.canvas.width = out.canvas.height = 1;
        return { id: crypto.randomUUID(), label, reason, dataUrl };
    } finally {
        tile.width = tile.height = 1;
    }
}

/**
 * 自动从选区紧邻周围截取 2~3 张高清无黑边实景参照图：
 * 1) 优先用局部放大邻域图让看图 LLM 精准挑出最关键的周围实景（如紧邻深蓝海水、同款礁石、沙滩过渡）；
 * 2) 若 LLM 未配置或返回不足 2 张有效实景，自动按四向紧邻兜底补齐，保证 100% 稳定交付真实周边参考图！
 */
export async function harvestSmartMapReferences(options: {
    baseCanvas: HTMLCanvasElement;
    patches: MapBorderPatchLayer[];
    canvasState: MapBorderCanvasState;
    region: MapBorderRegion;
    chatConfig?: ApiConfig;
    chatGroup?: string;
    signal: AbortSignal;
}): Promise<MapBorderAutoRef[]> {
    const { baseCanvas, patches, canvasState, region, chatConfig, chatGroup = '', signal } = options;
    const neighborWindow = computeNeighborhoodWindow(region, canvasState.width, canvasState.height);
    const harvested: MapBorderAutoRef[] = [];

    // 1. Try Vision LLM on zoomed-in neighborhood view
    if (chatConfig) {
        try {
            const neighborhoodUrl = await renderNeighborhoodForHarvest(
                baseCanvas,
                canvasState,
                patches,
                region,
                neighborWindow,
            );
            const prompt = buildSmartRefHarvestPrompt(region, neighborWindow);
            let replyText = '';
            const accountReply = await requestCanvasAccountVision(chatConfig, prompt, [neighborhoodUrl], signal);
            if (accountReply !== null) {
                replyText = accountReply;
            } else {
                const baseUrl = apiConfigManager.getResolvedModelBaseUrl(chatConfig.id);
                const apiKey = resolveNodeApiKey(
                    chatConfig.key,
                    apiConfigManager.getGlobalApiKey(),
                    chatConfig.savedApiKeyId,
                    {
                        platformGroup: chatGroup,
                        modelId: chatConfig.id,
                        modelName: chatConfig.modelName,
                        baseUrl,
                        modelSavedApiKeyId: chatConfig.savedApiKeyId,
                    },
                );
                if (baseUrl && (apiKey || chatConfig.localNoAuth)) {
                    const apiProtocol = chatConfig.chatProtocol || loadChatApiProtocol();
                    const response = await postAgentChatRequest({
                        format: 'openai',
                        apiProtocol,
                        baseUrl,
                        apiKey,
                        modelId: chatConfig.id,
                        modelName: chatConfig.modelName || chatConfig.id,
                        stream: true,
                        maxTokens: 1000,
                        temperature: 0.2,
                        signal,
                        messages: [
                            {
                                role: 'user',
                                content: [
                                    { type: 'text', text: prompt },
                                    { type: 'image_url', image_url: { url: neighborhoodUrl } },
                                ],
                            },
                        ],
                    });
                    if (response.ok) {
                        replyText = await readAgentChatStream({
                            response,
                            format: apiProtocol === 'responses' && !chatConfig.nativeChat ? 'openai-responses' : 'openai',
                            onDelta: () => {},
                        });
                    }
                }
            }
            signal.throwIfAborted();
            const crops = parseSmartRefCrops(replyText);
            for (const crop of crops) {
                if (harvested.length >= 3) break;
                const mappedRect: MapBorderRect = {
                    x: neighborWindow.x + crop.bbox.x * neighborWindow.width,
                    y: neighborWindow.y + crop.bbox.y * neighborWindow.height,
                    width: crop.bbox.width * neighborWindow.width,
                    height: crop.bbox.height * neighborWindow.height,
                };
                const item = await cropSingleSurroundingRef(
                    baseCanvas,
                    canvasState,
                    patches,
                    mappedRect,
                    crop.label,
                    crop.reason,
                );
                if (item) harvested.push(item);
            }
        } catch (err) {
            if (signal.aborted) throw err;
            // Gracefully fall back to deterministic surrounding edge crops below
        }
    }

    // 2. Deterministic surrounding perimeter fallback if LLM unavailable or returned fewer than 2 valid crops
    if (harvested.length < 2) {
        const fallbacks = computeSurroundingFallbackCrops(region, canvasState.width, canvasState.height);
        for (const fb of fallbacks) {
            if (harvested.length >= 2) break;
            signal.throwIfAborted();
            const item = await cropSingleSurroundingRef(
                baseCanvas,
                canvasState,
                patches,
                fb.rect,
                fb.label,
                fb.reason,
            );
            if (item) harvested.push(item);
        }
    }

    return harvested.slice(0, 3);
}

/**
 * 执行单个选区的无缝地图延展 / 局部重绘：
 * - 自适应加大高分辨率选区上下文窗口；
 * - 可选调用看图 LLM 智能裁取原图周边高清参照物拼板 + 采样选区外围真实色值；
 * - 携带用户选区参考图走画布统一 runEditImage API 任务；
 * - 精准 1:1 像素回填，保留未羽化原像素以支持生成后实时拖拽调整羽化程度！
 */
export async function runRegionBorderGenerate(options: {
    baseCanvas: HTMLCanvasElement;
    patches: MapBorderPatchLayer[];
    canvasState: MapBorderCanvasState;
    region: MapBorderRegion;
    view: MapBorderViewId;
    borderPreset: MapBorderPresetId;
    styleLock: string;
    visualProfile?: MapVisualProfile | null;
    useGlobalStyleRef: boolean;
    config: ApiConfig;
    chatConfig?: ApiConfig;
    chatGroup?: string;
    ratios: readonly string[];
    resolution: string;
    platformGroup: string;
    savedApiKeyId?: string;
    runEditImage: EditImageRunner;
    signal: AbortSignal;
    onStatus?: (message: string) => void;
    onProgress: (progress: number) => void;
}): Promise<RunRegionBorderResult> {
    const {
        baseCanvas,
        patches,
        canvasState,
        region,
        view,
        borderPreset,
        styleLock,
        visualProfile,
        useGlobalStyleRef,
        config,
        chatConfig,
        chatGroup,
        ratios,
        resolution,
        platformGroup,
        savedApiKeyId,
        runEditImage,
        signal,
        onStatus,
        onProgress,
    } = options;

    const allocated: HTMLCanvasElement[] = [];
    const track = (w: number, h: number, readback = false) => {
        const pair = makeCanvas(w, h, readback);
        allocated.push(pair.canvas);
        return pair;
    };

    try {
        signal.throwIfAborted();
        // Auto-scale context window proportionally on large high-res selections so the model clearly sees surrounding sea & rocks
        const effectiveContextPx = Math.max(
            region.contextPx,
            Math.min(640, Math.round(Math.max(region.width, region.height) * 0.28)),
        );
        const { window: winRect, localRegion } = computeRegionContextWindow(
            region,
            canvasState.width,
            canvasState.height,
            effectiveContextPx,
        );

        // Render ONLY the local context window (fast & low memory even for 8K/12K/16K maps!)
        const windowBaseCanvas = await renderCompositeWindow(baseCanvas, canvasState, patches, winRect);
        allocated.push(windowBaseCanvas);
        const winBaseCtx = windowBaseCanvas.getContext('2d', { willReadFrequently: true });
        if (!winBaseCtx) throw new Error('无法读取选区窗口像素。');
        const windowBaseData = winBaseCtx.getImageData(0, 0, winRect.width, winRect.height);
        const localPolygon =
            region.points && region.points.length >= 3
                ? region.points.map((p) => ({ x: p.x - winRect.x, y: p.y - winRect.y }))
                : undefined;
        const coverage = analyzeRegionCoverage(
            windowBaseData.data,
            winRect.width,
            winRect.height,
            localRegion,
            localPolygon,
        );
        const boundaryColors = sampleBoundaryColorAnchors(
            windowBaseData.data,
            winRect.width,
            winRect.height,
            localRegion,
            localPolygon,
        );
        const frame = fitRegionRequestFrame(winRect.width, winRect.height, ratios, 1536);

        // 1. Build input context canvas fitted into model's closest ratio frame
        const inputCanvas = track(frame.width, frame.height);
        inputCanvas.ctx.imageSmoothingEnabled = true;
        inputCanvas.ctx.imageSmoothingQuality = 'high';
        inputCanvas.ctx.clearRect(0, 0, frame.width, frame.height);
        inputCanvas.ctx.drawImage(
            windowBaseCanvas,
            0,
            0,
            winRect.width,
            winRect.height,
            frame.left,
            frame.top,
            frame.drawW,
            frame.drawH,
        );

        // 2. Build dual-format mask and translucent purple selection guide
        const mappedRegion = {
            x: frame.left + localRegion.x * frame.scale,
            y: frame.top + localRegion.y * frame.scale,
            width: Math.max(2, localRegion.width * frame.scale),
            height: Math.max(2, localRegion.height * frame.scale),
        };
        const alphaMask = /gpt-image|gpt-4o-image/i.test(
            `${config.id} ${config.modelName} ${config.templateId || ''}`,
        );
        const mappedPolygon = localPolygon?.map((p) => ({
            x: frame.left + p.x * frame.scale,
            y: frame.top + p.y * frame.scale,
        }));
        const { mask, guide } = buildRegionGuideAndMask(
            frame.width,
            frame.height,
            mappedRegion,
            alphaMask,
            mappedPolygon,
        );

        const maskCanvas = track(frame.width, frame.height);
        maskCanvas.ctx.putImageData(new ImageData(new Uint8ClampedArray(mask), frame.width, frame.height), 0, 0);

        const guideCanvas = track(frame.width, frame.height);
        guideCanvas.ctx.drawImage(inputCanvas.canvas, 0, 0);
        const guideOverlay = track(frame.width, frame.height);
        guideOverlay.ctx.putImageData(new ImageData(new Uint8ClampedArray(guide), frame.width, frame.height), 0, 0);
        guideCanvas.ctx.drawImage(guideOverlay.canvas, 0, 0);

        // 3. Assemble reference images: [guide, (optional global map), (optional AI smart nearby crops), (...user region refs)]
        const refImages: string[] = [guideCanvas.canvas.toDataURL('image/png')];
        if (useGlobalStyleRef) {
            const { canvas: styleCanvas } = await renderScaledComposite(baseCanvas, canvasState, patches, 1024);
            allocated.push(styleCanvas);
            refImages.push(styleCanvas.toDataURL('image/png'));
        }

        let harvestedRefs: MapBorderAutoRef[] = [];
        if (region.smartHarvestRefs !== false) {
            if (region.autoRefs && region.autoRefs.length > 0) {
                harvestedRefs = region.autoRefs.slice(0, 3);
            } else {
                onStatus?.('正在自动截取选区周围实景参照图…');
                onProgress(4);
                harvestedRefs = await harvestSmartMapReferences({
                    baseCanvas,
                    patches,
                    canvasState,
                    region,
                    chatConfig,
                    chatGroup: chatGroup || '',
                    signal,
                }).catch(() => []);
            }
            for (const autoRef of harvestedRefs) {
                refImages.push(autoRef.dataUrl);
            }
        }
        const harvestedRefLabels = harvestedRefs.map((r) => r.label);

        const userRefs = (region.references || []).slice(0, 4);
        for (const uRef of userRefs) {
            refImages.push(uRef.dataUrl);
        }

        const prompt = buildMapBorderPrompt({
            region,
            coverage,
            view,
            borderPreset,
            styleLock,
            visualProfile,
            hasGlobalStyleRef: useGlobalStyleRef,
            smartRefLabels: harvestedRefLabels,
            userRefCount: userRefs.length,
            boundaryColors,
            canvas: canvasState,
        });

        onStatus?.(`正在生成 ${region.label}…`);
        onProgress(10);
        const urls = await callEditImageWithAbort(
            inputCanvas.canvas.toDataURL('image/png'),
            prompt,
            config,
            frame.ratio,
            resolution,
            {
                refImages,
                maskBase64: maskCanvas.canvas.toDataURL('image/png').split(',')[1] || '',
                maskWidth: frame.width,
                maskHeight: frame.height,
                platformGroup,
                savedApiKeyId,
            },
            runEditImage,
            signal,
            (value) => onProgress(10 + Math.min(82, Math.max(0, value) * 0.82)),
        );
        signal.throwIfAborted();
        if (!urls?.[0]) throw new Error('图像模型未返回生成结果，原画布已保留。');

        // 4. Decode and resample back to exact windowRect pixel dimensions (1:1 pixel density)
        const bitmap = await loadBitmapFromUrl(urls[0]);
        try {
            signal.throwIfAborted();
            const expectedAspect = frame.width / frame.height;
            const actualAspect = bitmap.width / Math.max(1, bitmap.height);
            if (Math.abs(actualAspect / expectedAspect - 1) > 0.12) {
                throw new Error('模型返回的画幅比例与选区请求偏差过大，未强行拼回；建议更换支持自定义比例的模型或调整选区尺寸。');
            }

            const windowOut = track(winRect.width, winRect.height, true);
            windowOut.ctx.imageSmoothingEnabled = true;
            windowOut.ctx.imageSmoothingQuality = 'high';
            const sx = (frame.left / frame.width) * bitmap.width;
            const sy = (frame.top / frame.height) * bitmap.height;
            const sw = (frame.drawW / frame.width) * bitmap.width;
            const sh = (frame.drawH / frame.height) * bitmap.height;
            windowOut.ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, winRect.width, winRect.height);

            const generatedPixels = windowOut.ctx.getImageData(0, 0, winRect.width, winRect.height).data;
            const { patchPixels, rawPatchPixels, baseOpaqueMask, featherSides, seamDelta } = buildSeamlessPatchPixels({
                basePixels: windowBaseData.data,
                canvasW: winRect.width,
                canvasH: winRect.height,
                generatedWindowPixels: generatedPixels,
                windowRect: { x: 0, y: 0, width: winRect.width, height: winRect.height },
                localRegion,
                localPolygon,
                featherPx: region.featherPx,
                colorMatch: region.colorMatch,
            });

            const patchCanvas = track(localRegion.width, localRegion.height);
            patchCanvas.ctx.putImageData(
                new ImageData(new Uint8ClampedArray(patchPixels), localRegion.width, localRegion.height),
                0,
                0,
            );
            const rawCanvas = track(localRegion.width, localRegion.height);
            rawCanvas.ctx.putImageData(
                new ImageData(new Uint8ClampedArray(rawPatchPixels), localRegion.width, localRegion.height),
                0,
                0,
            );
            const baseMaskCanvas = track(localRegion.width, localRegion.height);
            baseMaskCanvas.ctx.putImageData(
                new ImageData(new Uint8ClampedArray(baseOpaqueMask), localRegion.width, localRegion.height),
                0,
                0,
            );

            const patchLocalPolygon = localPolygon?.map((p) => ({
                x: p.x - localRegion.x,
                y: p.y - localRegion.y,
            }));
            const rawDataUrl = rawCanvas.canvas.toDataURL('image/png');
            const baseOpaqueMaskUrl = baseMaskCanvas.canvas.toDataURL('image/png');
            // Seed live feather cache immediately so post-gen slider drag is instant!
            liveFeatherCache.set(rawDataUrl, {
                rawPixels: new Uint8ClampedArray(rawPatchPixels),
                baseOpaqueMask: new Uint8ClampedArray(baseOpaqueMask),
                width: localRegion.width,
                height: localRegion.height,
            });

            // Export standalone generated region image (exact selected region size + DPI) for SQLite material library
            const regionExportCanvas = track(localRegion.width, localRegion.height);
            regionExportCanvas.ctx.drawImage(
                windowOut.canvas,
                localRegion.x,
                localRegion.y,
                localRegion.width,
                localRegion.height,
                0,
                0,
                localRegion.width,
                localRegion.height,
            );
            regionExportCanvas.ctx.drawImage(rawCanvas.canvas, 0, 0, localRegion.width, localRegion.height);
            const { blob: regionBlob, thumbnail: regionThumb } = await exportCompositePngWithDpi(
                regionExportCanvas.canvas,
                canvasState.dpi,
            );

            onProgress(100);

            const patch: MapBorderPatchLayer = {
                id: crypto.randomUUID(),
                regionId: region.id,
                name: `${region.label} · ${region.prompt.trim().slice(0, 16) || '无缝延展'}`,
                x: region.x,
                y: region.y,
                width: region.width,
                height: region.height,
                opacity: 1,
                visible: true,
                dataUrl: patchCanvas.canvas.toDataURL('image/png'),
                rawDataUrl,
                baseOpaqueMaskUrl,
                localPolygon: patchLocalPolygon,
                featherSides,
                featherPx: region.featherPx,
                seamDelta,
                prompt: region.prompt.trim(),
            };
            return {
                patch,
                prompt,
                seamDelta,
                harvestedRefs,
                regionAsset: {
                    blob: regionBlob,
                    thumbnail: regionThumb,
                    width: localRegion.width,
                    height: localRegion.height,
                },
            };
        } finally {
            bitmap.close();
        }
    } finally {
        allocated.forEach((item) => {
            item.width = item.height = 1;
        });
    }
}

/** 自动调用画布看图 LLM，一次性识别整张游戏地图的角度、构图比例、色彩光影与自然边界特征。 */
export async function analyzeMapVisualProfile(options: {
    baseCanvas: HTMLCanvasElement;
    canvasState: MapBorderCanvasState;
    patches: MapBorderPatchLayer[];
    config: ApiConfig;
    chatGroup: string;
    signal: AbortSignal;
}): Promise<MapVisualProfile> {
    const { baseCanvas, canvasState, patches, config, chatGroup, signal } = options;
    const { canvas: scaled } = await renderScaledComposite(baseCanvas, canvasState, patches, 1024);
    let dataUrl = '';
    try {
        dataUrl = scaled.toDataURL('image/jpeg', 0.88);
    } finally {
        scaled.width = scaled.height = 1;
    }

    const prompt = buildAutoAnalyzeMapPrompt(canvasState);
    const accountReply = await requestCanvasAccountVision(config, prompt, [dataUrl], signal);
    let replyText = accountReply ?? '';

    if (accountReply === null) {
        const baseUrl = apiConfigManager.getResolvedModelBaseUrl(config.id);
        const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), config.savedApiKeyId, {
            platformGroup: chatGroup,
            modelId: config.id,
            modelName: config.modelName,
            baseUrl,
            modelSavedApiKeyId: config.savedApiKeyId,
        });
        if (!baseUrl || (!apiKey && !config.localNoAuth)) {
            throw new Error('未配置可用的看图模型 Key，请在设置中检查对话模型。');
        }
        const apiProtocol = config.chatProtocol || loadChatApiProtocol();
        const response = await postAgentChatRequest({
            format: 'openai',
            apiProtocol,
            baseUrl,
            apiKey,
            modelId: config.id,
            modelName: config.modelName || config.id,
            stream: true,
            maxTokens: 1600,
            temperature: 0.2,
            signal,
            messages: [
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: prompt },
                        { type: 'image_url', image_url: { url: dataUrl } },
                    ],
                },
            ],
        });
        if (!response.ok) {
            throw new Error(`自动识别地图角度失败（HTTP ${response.status}）。`);
        }
        replyText = await readAgentChatStream({
            response,
            format: apiProtocol === 'responses' && !config.nativeChat ? 'openai-responses' : 'openai',
            onDelta: () => {},
        });
    }

    signal.throwIfAborted();
    const parsed = parseMapVisualProfile(replyText);
    if (!parsed) {
        throw new Error('看图模型返回格式未能解析出角度与色彩，可点击重试或在「AI 对话」中交互调整。');
    }
    return parsed;
}

/** 调用画布 LLM / 多模态看图对话模型，支持流式输出并返回结构化选区提示词建议（自动附带当前选区的用户参考图）。 */
export async function runMapBorderVisionChat(options: {
    config: ApiConfig;
    chatGroup: string;
    userMessage: string;
    attachImage: boolean;
    annotatedImageUrl: string;
    userRefImageUrls?: string[];
    canvasState: MapBorderCanvasState;
    regions: MapBorderRegion[];
    selectedRegionId: string;
    view: MapBorderViewId;
    borderPreset: MapBorderPresetId;
    styleLock: string;
    visualProfile?: MapVisualProfile | null;
    history: MapBorderChatMessage[];
    signal: AbortSignal;
    onDelta: (text: string) => void;
}): Promise<{ text: string; suggestions: MapBorderLlmSuggestion[] }> {
    const {
        config,
        chatGroup,
        userMessage,
        attachImage,
        annotatedImageUrl,
        userRefImageUrls = [],
        canvasState,
        regions,
        selectedRegionId,
        view,
        borderPreset,
        styleLock,
        visualProfile,
        history,
        signal,
        onDelta,
    } = options;

    const fullPrompt = buildVisionAssistantPrompt({
        userMessage,
        canvas: canvasState,
        regions,
        selectedRegionId,
        view,
        borderPreset,
        styleLock,
        visualProfile,
        selectedUserRefCount: userRefImageUrls.length,
        history,
    });

    const images = [
        ...(attachImage && annotatedImageUrl ? [annotatedImageUrl] : []),
        ...userRefImageUrls,
    ];

    // 1. Try canvas built-in desktop account vision channels (Antigravity / Gemini Web)
    const accountReply = await requestCanvasAccountVision(config, fullPrompt, images, signal, onDelta);
    if (accountReply !== null) {
        signal.throwIfAborted();
        return { text: accountReply, suggestions: parseLlmRegionSuggestions(accountReply) };
    }

    // 2. Fallback to standard OpenAI / Responses API configured on the canvas
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(config.id);
    const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), config.savedApiKeyId, {
        platformGroup: chatGroup,
        modelId: config.id,
        modelName: config.modelName,
        baseUrl,
        modelSavedApiKeyId: config.savedApiKeyId,
    });
    if (!baseUrl || (!apiKey && !config.localNoAuth)) {
        throw new Error('请先在设置中配置可用的对话 / 看图模型 API Key。');
    }

    const apiProtocol = config.chatProtocol || loadChatApiProtocol();
    const content =
        images.length > 0
            ? [
                  { type: 'text' as const, text: fullPrompt },
                  ...images.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
              ]
            : fullPrompt;

    const response = await postAgentChatRequest({
        format: 'openai',
        apiProtocol,
        baseUrl,
        apiKey,
        modelId: config.id,
        modelName: config.modelName || config.id,
        stream: true,
        maxTokens: 4096,
        temperature: 0.45,
        signal,
        messages: [{ role: 'user', content }],
    });
    if (!response.ok) {
        throw new Error(`LLM 对话请求失败（HTTP ${response.status}），请检查所选对话模型配置。`);
    }

    let accumulated = '';
    const text = await readAgentChatStream({
        response,
        format: apiProtocol === 'responses' && !config.nativeChat ? 'openai-responses' : 'openai',
        onDelta: (delta) => {
            accumulated += delta;
            onDelta(accumulated);
        },
    });
    signal.throwIfAborted();
    const finalText = text || accumulated;
    return { text: finalText, suggestions: parseLlmRegionSuggestions(finalText) };
}

/** 导出携带真实 pHYs DPI 元数据的无损 PNG。 */
export async function exportCompositePngWithDpi(
    compositeCanvas: HTMLCanvasElement,
    dpi: number,
): Promise<{ blob: Blob; thumbnail: Blob }> {
    const rawBlob = await new Promise<Blob>((resolve, reject) =>
        compositeCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png'),
    );
    const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
    const withDpi = writePngDpi(rawBytes, dpi);
    const dpiCopy = new Uint8Array(withDpi.byteLength);
    dpiCopy.set(withDpi);
    const blob = new Blob([dpiCopy.buffer], { type: 'image/png' });

    const scale = Math.min(1, 512 / Math.max(compositeCanvas.width, compositeCanvas.height));
    const thumb = makeCanvas(
        Math.max(1, Math.round(compositeCanvas.width * scale)),
        Math.max(1, Math.round(compositeCanvas.height * scale)),
    );
    thumb.ctx.imageSmoothingQuality = 'high';
    thumb.ctx.drawImage(compositeCanvas, 0, 0, thumb.canvas.width, thumb.canvas.height);
    const thumbnail = await new Promise<Blob>((resolve, reject) =>
        thumb.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('缩略图编码失败'))), 'image/png'),
    );
    thumb.canvas.width = thumb.canvas.height = 1;
    return { blob, thumbnail };
}

/** 导出包含底图与各生成补丁图层的分层 PSD，可直接拖入 PS 或画布内置 PhotoCraft 继续编辑。 */
export async function exportMapBorderLayeredPsd(
    baseCanvas: HTMLCanvasElement,
    canvasState: MapBorderCanvasState,
    patches: MapBorderPatchLayer[],
    compositeCanvas: HTMLCanvasElement,
): Promise<Blob> {
    const w = canvasState.width;
    const h = canvasState.height;
    const compCtx = compositeCanvas.getContext('2d', { willReadFrequently: true });
    if (!compCtx) throw new Error('无法读取合成画布像素。');
    const compositePixels = compCtx.getImageData(0, 0, w, h).data;

    // Base map layer aligned to canvas coordinates
    const baseLayerCanvas = makeCanvas(w, h, true);
    baseLayerCanvas.ctx.drawImage(baseCanvas, canvasState.baseX, canvasState.baseY);
    const basePixels = baseLayerCanvas.ctx.getImageData(0, 0, w, h).data;
    baseLayerCanvas.canvas.width = baseLayerCanvas.canvas.height = 1;

    const layers: Array<{
        name: string;
        pixels: Uint8ClampedArray;
        opacity: number;
        visible: boolean;
        bounds?: { x: number; y: number; width: number; height: number };
    }> = [
        {
            name: 'Base Map (原图底图)',
            pixels: basePixels,
            opacity: 1,
            visible: true,
        },
    ];

    for (const patch of patches) {
        const temp = makeCanvas(patch.width, patch.height, true);
        const img = await loadImageElement(patch.dataUrl);
        temp.ctx.drawImage(img, 0, 0, patch.width, patch.height);
        if (patch.maskDataUrl) {
            const maskImg = await loadImageElement(patch.maskDataUrl);
            temp.ctx.globalCompositeOperation = 'destination-in';
            temp.ctx.drawImage(maskImg, 0, 0, patch.width, patch.height);
        }
        // Clip patch bounds safely inside document bounds for PSD spec compliance
        const cx0 = Math.max(0, patch.x);
        const cy0 = Math.max(0, patch.y);
        const cx1 = Math.min(w, patch.x + patch.width);
        const cy1 = Math.min(h, patch.y + patch.height);
        if (cx1 > cx0 && cy1 > cy0) {
            const bw = cx1 - cx0;
            const bh = cy1 - cy0;
            const pixels = temp.ctx.getImageData(cx0 - patch.x, cy0 - patch.y, bw, bh).data;
            layers.push({
                name: patch.name || 'Map Patch',
                pixels,
                opacity: patch.opacity,
                visible: patch.visible,
                bounds: { x: cx0, y: cy0, width: bw, height: bh },
            });
        }
        temp.canvas.width = temp.canvas.height = 1;
    }

    return encodeLayeredPsd(w, h, layers, compositePixels);
}
