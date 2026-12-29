import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { apiConfigManager } from '../../config';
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
import { resolveOpenAiCompatChatCompletionsUrl } from '../../utils/deepseekOfficial';
import { persistHistoryToStorage } from '../../utils/historyPersistence';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { requestCanvasAccountVision } from '../../utils/toolVisionModels';
import { fetchNativeChatOrCompatible } from '../apiAccess/nativeChatTransport';
import { blobToDataUrl, downscaleImageToMaxEdge, loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { resolveEditAspectRatio } from '../imageExtract/imageExtractService';
import { cropCanvasToAlpha, hasImageTransparency } from '../imageBrush/imageBrushEngine';
import {
    buildQueuedEditPrompt,
    cropSegmentRegionDataUrl,
    parseDetectedSegmentsJson,
    renderAnnotatedGuideDataUrl,
} from './smartObjectEngine';
import type { DetectedSegment, SegmentEditOp } from './smartObjectTypes';

const OBJECT_DETECT_PROMPT = [
    'Detect 1-10 distinct foreground objects in this image.',
    'Output ONLY a compact JSON array: [{"label":"黑猫","box_2d":[ymin,xmin,ymax,xmax]}]',
    'box_2d uses 0..1000 integers. Use short Chinese names (2-6 chars). Exclude full background.',
].join('\n');

/** 将图片快速压缩为 512px JPEG（体积缩小约 10 倍，大幅提升看图模型识别速度） */
async function buildFastDetectJpeg(imageUrl: string): Promise<string> {
    const img = await loadHtmlImage(imageUrl);
    const rawW = img.naturalWidth || img.width || 1;
    const rawH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, 512 / Math.max(rawW, rawH));
    const w = Math.max(64, Math.round(rawW * scale));
    const h = Math.max(64, Math.round(rawH * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return (await downscaleImageToMaxEdge(imageUrl, 512)).dataUrl;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.72);
}

function isRetryableGatewayError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err || '');
    return /503|502|504|429|authentication_unavailable|temporarily unavailable|please retry|gateway|timeout/i.test(msg);
}

async function runWithTransientRetry<T>(
    fn: () => Promise<T>,
    onStage?: (stage: string) => void,
    signal?: AbortSignal,
    maxRetries = 2,
): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        signal?.throwIfAborted();
        try {
            return await fn();
        } catch (err) {
            lastErr = err;
            if (signal?.aborted || attempt >= maxRetries || !isRetryableGatewayError(err)) {
                throw err;
            }
            const delayMs = 1200 * (attempt + 1);
            onStage?.(`渠道服务临时抖动 (503)，${(delayMs / 1000).toFixed(1)} 秒后自动重试 (${attempt + 1}/${maxRetries})…`);
            await new Promise<void>((resolve, reject) => {
                const timer = window.setTimeout(resolve, delayMs);
                signal?.addEventListener('abort', () => {
                    window.clearTimeout(timer);
                    reject(new DOMException('Aborted', 'AbortError'));
                }, { once: true });
            });
        }
    }
    throw lastErr;
}

/** 使用用户配置的视觉对话模型（支持画布账号视觉模型与 OpenAI 兼容视觉模型）快速识别画面对象 */
export async function detectImageObjectsWithVision(input: {
    imageUrl: string;
    chatConfig: ApiConfig;
    platformGroup?: string;
    signal?: AbortSignal;
}): Promise<DetectedSegment[]> {
    const fastJpeg = await buildFastDetectJpeg(input.imageUrl);

    // 1. 优先尝试画布账号内置视觉通道
    const accountText = await requestCanvasAccountVision(
        input.chatConfig,
        OBJECT_DETECT_PROMPT,
        [fastJpeg],
        input.signal,
    );
    if (accountText !== null) {
        return parseDetectedSegmentsJson(accountText);
    }

    // 2. 标准 OpenAI 兼容视觉对话接口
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
    if (!apiKey) throw new Error('请先在 API 设置中为看图模型填写 Key');
    if (!baseUrl) throw new Error('未配置看图模型 API 地址');

    const endpoint = resolveOpenAiCompatChatCompletionsUrl(baseUrl);
    const response = await fetchNativeChatOrCompatible(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model: input.chatConfig.modelName || input.chatConfig.id,
            temperature: 0.05,
            max_tokens: 700,
            messages: [
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: OBJECT_DETECT_PROMPT },
                        { type: 'image_url', image_url: { url: fastJpeg } },
                    ],
                },
            ],
        }),
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`对象识别失败（HTTP ${response.status}）${errText ? `: ${errText.slice(0, 120)}` : ''}`);
    }

    const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    };
    const raw = json.choices?.[0]?.message?.content;
    const text = typeof raw === 'string'
        ? raw
        : Array.isArray(raw)
            ? raw.map((p) => p?.text || '').join('')
            : '';

    return parseDetectedSegmentsJson(text);
}

export interface SmartEditImageContext {
    imageConfig: ApiConfig;
    resolution?: string;
    platformGroup?: string;
    flowResolution?: FlowImageSize;
    flowThinking?: FlowThinkingLevel;
    runEditImage: EditImageRunner;
    signal?: AbortSignal;
    onStage?: (stage: string) => void;
}

/** 统一提交已入队的局部编辑（编辑 / 改色 / 移除 / 移动缩放旋转）+ 可选全局指令 */
export async function applyQueuedObjectEditsWithAi(input: {
    sourceUrl: string;
    width: number;
    height: number;
    ops: SegmentEditOp[];
    globalPrompt: string;
    ctx: SmartEditImageContext;
}): Promise<{ url: string; width: number; height: number }> {
    const { ctx } = input;
    const prompt = buildQueuedEditPrompt(input.ops, input.globalPrompt);
    if (!prompt) throw new Error('请先添加至少一项对象修改或输入全局指令');

    const refUrls: string[] = [input.sourceUrl];
    if (input.ops.length > 0) {
        ctx.onStage?.('正在生成空间标注引导图…');
        const guideUrl = await renderAnnotatedGuideDataUrl(input.sourceUrl, input.ops);
        refUrls.push(guideUrl);
        for (const op of input.ops) {
            if (op.kind === 'prompt' && op.refImageUrl) {
                refUrls.push(op.refImageUrl);
            }
        }
    }

    const ratio = resolveEditAspectRatio(input.width, input.height, ctx.imageConfig);
    const resToken = ctx.resolution || ctx.flowResolution || '2K';
    let resultUrl = '';

    if (isFlowWebModel(ctx.imageConfig.id)) {
        ctx.onStage?.('正在通过 Flow 渠道执行智能对象重绘…');
        const opts = flowImageOptions(ctx.imageConfig.id, {
            ratio,
            resolution: resToken,
            reasoningEffort: ctx.flowThinking || 'low',
        });
        resultUrl = await generateInFlow({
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
    } else {
        ctx.onStage?.(`正在通过 ${ctx.imageConfig.provider || ctx.imageConfig.id} 执行智能对象重绘…`);
        resultUrl = await runWithTransientRetry(async () => {
            const urls = await ctx.runEditImage(refUrls[0], prompt, ctx.imageConfig, ratio, resToken, {
                rawPrompt: true,
                refImages: refUrls.slice(1),
                platformGroup: ctx.platformGroup,
            });
            const hit = urls?.find(Boolean) || '';
            if (!hit) throw new Error('生图模型未返回有效图片');
            return hit;
        }, ctx.onStage, ctx.signal, 2);
    }

    if (!resultUrl) throw new Error('生图模型未返回有效图片');
    const blob = await getBlobFromUrl(resultUrl, { compressForApi: false });
    const dataUrl = await blobToDataUrl(blob);
    const img = await loadHtmlImage(dataUrl);
    return { url: dataUrl, width: img.naturalWidth || input.width, height: img.naturalHeight || input.height };
}

/** 即时独立操作：提取透明物体（extract）或移除背景（remove-bg） */
export async function extractObjectOrRemoveBgWithAi(input: {
    sourceUrl: string;
    segment: DetectedSegment;
    mode: 'extract' | 'remove-bg';
    ctx: SmartEditImageContext;
}): Promise<{ url: string; width: number; height: number }> {
    const { ctx } = input;
    const refUrl = input.mode === 'extract'
        ? await cropSegmentRegionDataUrl(input.sourceUrl, input.segment.box)
        : input.sourceUrl;
    const prompt = input.mode === 'extract'
        ? `Extract ONLY the main object "${input.segment.label}" centered in IMAGE 1, preserving its exact appearance, colors, lighting, and crisp details. Render isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow, no other objects.`
        : `Remove the entire background from IMAGE 1 while keeping "${input.segment.label}" and the main foreground subjects completely intact with clean edges. Render isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow.`;

    const resToken = ctx.resolution || ctx.flowResolution || '1K';
    let rawUrl = '';
    if (isFlowWebModel(ctx.imageConfig.id)) {
        ctx.onStage?.(input.mode === 'extract' ? `正在通过 Flow 提取「${input.segment.label}」…` : '正在通过 Flow 移除背景…');
        const opts = flowImageOptions(ctx.imageConfig.id, {
            ratio: '1:1',
            resolution: resToken,
            reasoningEffort: ctx.flowThinking || 'low',
        });
        rawUrl = await generateInFlow({
            scope: 'default',
            kind: 'image',
            prompt,
            image: opts,
            references: async () => [await getBlobFromUrl(refUrl, { compressForApi: false })],
            check: () => { ctx.signal?.throwIfAborted(); },
            progress: (msg) => ctx.onStage?.(`Flow 渠道：${msg}`),
        });
    } else {
        ctx.onStage?.(input.mode === 'extract' ? `正在提取「${input.segment.label}」…` : '正在移除背景…');
        rawUrl = await runWithTransientRetry(async () => {
            const urls = await ctx.runEditImage(refUrl, prompt, ctx.imageConfig, '1:1', resToken, {
                rawPrompt: true,
                platformGroup: ctx.platformGroup,
            });
            const hit = urls?.find(Boolean) || '';
            if (!hit) throw new Error('模型未返回有效提取图片');
            return hit;
        }, ctx.onStage, ctx.signal, 2);
    }

    if (!rawUrl) throw new Error('模型未返回有效提取图片');
    let workingUrl = rawUrl;
    const check = await hasImageTransparency(workingUrl);
    if (!check.hasAlpha) {
        ctx.onStage?.('正在自动清理背景并提取透明 Alpha…');
        const blob = await getBlobFromUrl(workingUrl, { compressForApi: false });
        const trans = await transparentizeLayer(blob, 'subject');
        workingUrl = await blobToDataUrl(trans);
    }
    const img = await loadHtmlImage(workingUrl);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width || 1;
    c.height = img.naturalHeight || img.height || 1;
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    const cropped = cropCanvasToAlpha(c, 0.03);
    return {
        url: cropped.toDataURL('image/png'),
        width: cropped.width,
        height: cropped.height,
    };
}

/** 保存结果到历史记录 */
export async function saveSmartEditPngAsHistory(blob: Blob, title: string): Promise<HistoryItem> {
    const groupId = crypto.randomUUID();
    const saved = await storeLayerSplitBlobs([blob], [title], `smart_edit_${groupId.slice(0, 8)}`);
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
        id: `smart-object-edit-${crypto.randomUUID()}`,
        type: 'image',
        url,
        originalUrl: saved.remoteUrls[0],
        _assetId: saved.assetIds[0] || undefined,
        prompt: `智能对象编辑：${title}`,
        modelName: '智能对象编辑',
        status: 'completed',
        progress: 100,
        width,
        height,
        studioTool: 'smart-object-edit',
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
