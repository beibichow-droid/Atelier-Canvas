/**
 * 角色迭代拆层（Nano Banana 3 · Fal / Flow）：
 * 首批最多 6 层 → 看图模型逐层评审 → 合格的保留，不合格的按部件清单二次拆分 → 子图层再评审，
 * 直到全部合格或达到轮数上限。
 */
import type { ApiConfig } from '../config/api.types';
import { apiConfigManager } from '../config';
import { requestCommerceVision } from '../features/commerce/commerceAnalysis';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import { blobToDataURL } from './imageGeneration';
import { getFalPrefix } from '../utils/falComflyApi';
import { GOOGLE_OFFICIAL_BASE_URL, normalizeGoogleOfficialBaseUrl } from '../config/googleOfficialModels';
import {
    extractGeminiImageOfficialOutput,
    toGeminiImageOfficialInlineData,
} from '../hooks/useGeneration/geminiImageOfficialRequestAdapter';
import { fetchWithTauriProxy } from '../utils/tauriProxy';
import { describeLayerSplitBadResponse, layerSplitErrorMessage, layerSplitMissingKeyMessage } from '../utils/layerSplit';
import { buildNb3LayerDecompositionInput, NB3_LAYER_COUNT_MAX, NB3_LAYER_DECOMPOSITION_API_PATH, runNb3FalImageTool } from '../utils/nanoBanana3ToolsFal';
import {
    buildLayerReviewPrompt, buildSubSplitRequest, clampIterativeRounds, parseLayerReview,
    ITERATIVE_REVIEW_BATCH, ITERATIVE_SPLIT_LAYER_CAP, type LayerVerdict,
} from '../utils/layerSplitReview';
import { resolveLayerSplitAuth } from './layerSplitApi';
import {
    blobThumb, blobToFullPng, canvasPng, imageSize, pieceThumb, pieceToFullPng, projectLayers, subSplitInput, type LayerPiece,
} from './layerSplitIterativeImage';

export type IterativeSplitChannel = 'nb3' | 'nb3-google' | 'flow';
/** 拆一次：返回背景在前的图层列表。 */
export type SplitOnce = (image: Blob, prompt: string, numLayers: number, signal?: AbortSignal) => Promise<Blob[]>;

export function isIterativeSplitChannel(channel: string): channel is IterativeSplitChannel {
    return channel === 'nb3' || channel === 'nb3-google' || channel === 'flow';
}

/** 复用现有 Fal（nano-banana-fal Key）、Google 官方直连与 Flow（内置浏览器）三条 NB3 拆层发送逻辑。 */
export function createNb3Splitter(channel: IterativeSplitChannel, options: { keyChoice?: string; browserScope?: string } = {}): SplitOnce {
    if (channel === 'flow') {
        return async (image, prompt, _numLayers, signal) => {
            const { splitLayersInFlow } = await import('../app/workspaceBrowser/flowWebLayerSplit');
            const { getStudioActiveCanvasId } = await import('../app/studioShell/studioShellStore');
            // Flow 不支持指定层数，部件数量写在提示词里。
            return splitLayersInFlow({ scope: options.browserScope || `canvas:${getStudioActiveCanvasId() || 'unassigned'}`, image, prompt, signal });
        };
    }
    if (channel === 'nb3-google') {
        return async (image, prompt, numLayers, signal) => {
            const { apiKey, baseUrl } = resolveLayerSplitAuth('nb3-google', options.keyChoice);
            if (!apiKey) throw new Error(layerSplitMissingKeyMessage('nb3-google'));
            const submitUrl = `${normalizeGoogleOfficialBaseUrl(baseUrl || GOOGLE_OFFICIAL_BASE_URL)}/v1beta/models/gemini-nano-banana-3:generateContent`;
            const srcInlinePart = toGeminiImageOfficialInlineData(await blobToDataURL(image));
            const targetCount = Math.max(2, Math.min(NB3_LAYER_COUNT_MAX, Math.round(numLayers || 4)));
            const fgCount = Math.max(1, targetCount - 1);
            const splitInstruction = prompt
                ? `Decompose this image into ${targetCount} clean, spatially aligned layers at the exact same aspect ratio and pixel positions: first output 1 reconstructed complete background image with all foreground subjects cleanly removed and inpainted, followed by ${fgCount} separate isolated transparent-background foreground PNG images (${prompt.slice(0, 1500)}). Keep each foreground element at its exact original position and scale.`
                : `Decompose this image into ${targetCount} clean, spatially aligned layers at the exact same aspect ratio and pixel positions: first output 1 reconstructed complete background image with all foreground subjects cleanly removed and inpainted, followed by ${fgCount} separate isolated transparent-background foreground PNG images for the primary subjects and distinct elements. Keep each foreground element at its exact original position and scale.`;
            const resp = await fetchWithTauriProxy(submitUrl, {
                method: 'POST',
                signal,
                headers: {
                    'x-goog-api-key': apiKey,
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [srcInlinePart, { text: splitInstruction }] }],
                    generationConfig: {
                        responseModalities: ['TEXT', 'IMAGE'],
                        thinkingConfig: { thinkingLevel: 'HIGH' },
                        imageConfig: { imageSize: '2K', background: 'TRANSPARENT' },
                    },
                }),
            });
            const respText = await resp.text();
            let respData: Record<string, unknown> = {};
            try {
                respData = respText ? (JSON.parse(respText) as Record<string, unknown>) : {};
            } catch {
                throw new Error(describeLayerSplitBadResponse(submitUrl, resp.status, respText));
            }
            if (!resp.ok) {
                throw new Error(
                    layerSplitErrorMessage(respData, describeLayerSplitBadResponse(submitUrl, resp.status, respText)),
                );
            }
            const extracted = extractGeminiImageOfficialOutput(respData, { preserveLayerOrder: true });
            if (!extracted.imageDataUrls.length) throw new Error('Nano Banana 3 · Google 图层分解完成但未返回图层图片');
            return Promise.all(extracted.imageDataUrls.map((url) => getBlobFromUrl(url, { compressForApi: false })));
        };
    }
    return async (image, prompt, numLayers, signal) => {
        const { apiKey, baseUrl } = resolveLayerSplitAuth('nb3', options.keyChoice);
        if (!apiKey) throw new Error(layerSplitMissingKeyMessage('nb3'));
        if (!baseUrl) throw new Error('未配置 Fal 渠道 API 地址');
        const body = buildNb3LayerDecompositionInput({ imageUrl: await blobToDataURL(image), numLayers, prompt });
        const urls = await runNb3FalImageTool({ falPrefix: getFalPrefix(baseUrl), apiKey, modelPath: NB3_LAYER_DECOMPOSITION_API_PATH, body, signal });
        return Promise.all(urls.map(url => getBlobFromUrl(url, { compressForApi: false })));
    };
}

export type IterativeSplitInput = {
    image: Blob;
    instruction?: string;
    splitOnce: SplitOnce;
    chat: ApiConfig;
    chatGroup: string;
    maxRounds?: number;
    signal?: AbortSignal;
    onProgress?: (progress: number, message: string) => void;
};
export type IterativeSplitResult = { blobs: Blob[]; names: string[]; rounds: number; splits: number; warnings: string[] };

const FIRST_PROMPT = '把这张角色立绘拆成独立的动画部件图层（如头部、头发、躯干、四肢、武器、披风），每层保持原位、尺寸和画风，自然补全被遮挡的部分。';

async function reviewPieces(pieces: LayerPiece[], sourceRef: string, input: IterativeSplitInput): Promise<LayerVerdict[]> {
    const config = { ...input.chat, url: apiConfigManager.getResolvedModelBaseUrl(input.chat.id) };
    const verdicts: LayerVerdict[] = [];
    for (let start = 0; start < pieces.length; start += ITERATIVE_REVIEW_BATCH) {
        input.signal?.throwIfAborted();
        const batch = pieces.slice(start, start + ITERATIVE_REVIEW_BATCH);
        try {
            const text = await requestCommerceVision(buildLayerReviewPrompt(batch.length, input.instruction), [sourceRef, ...batch.map(p => pieceThumb(p))],
                config, input.chatGroup, input.signal, { maxTokens: Math.min(input.chat.chatCapabilities?.maxOutputTokens || Infinity, 4096) });
            verdicts.push(...parseLayerReview(text, batch.length));
        } catch (error) {
            if (input.signal?.aborted || !(error instanceof Error && /评审返回格式/.test(error.message))) throw error;
            // 评审格式坏了就按合格保留这一批，避免整次任务失败。
            verdicts.push(...batch.map((_, i) => ({ index: i + 1, name: '', ok: true, discard: false, parts: [], reason: '' })));
        }
    }
    return verdicts;
}

export async function runIterativeLayerSplit(input: IterativeSplitInput): Promise<IterativeSplitResult> {
    const { signal, splitOnce } = input;
    const maxRounds = clampIterativeRounds(input.maxRounds);
    const instruction = (input.instruction || '').trim();
    const report = (progress: number, message: string) => input.onProgress?.(Math.min(98, Math.round(progress)), message);
    const warnings: string[] = [];
    const { width, height } = await imageSize(input.image);

    report(4, '首批拆分（最多 6 层）');
    const first = await splitOnce(input.image, instruction || FIRST_PROMPT, NB3_LAYER_COUNT_MAX, signal);
    signal?.throwIfAborted();
    if (first.length < 2) throw new Error('首批拆分没有拆出前景图层，请换一张图重试。');
    let pieces = await projectLayers(first.slice(1), { x: 0, y: 0, width, height });
    if (!pieces.length) throw new Error('首批拆分的前景图层都是空白，请重试。');
    const sourceRef = await blobThumb(input.image);

    let round = 0, splits = 0, failures = 0;
    for (;;) {
        const todo = pieces.filter(p => !p.done);
        if (!todo.length) break;
        report(30 + (60 * round) / (maxRounds + 1), `第 ${round + 1} 轮评审：${todo.length} 个图层`);
        const verdicts = await reviewPieces(todo, sourceRef, input);
        const bad: { piece: LayerPiece; parts: string[] }[] = [];
        todo.forEach((piece, i) => {
            const v = verdicts[i];
            if (v.name && !piece.name) piece.name = v.name;
            if (v.discard) piece.discard = true;
            else if (v.ok) piece.done = true;
            else bad.push({ piece, parts: v.parts });
        });
        pieces = pieces.filter(p => !p.discard);
        if (!bad.length || round >= maxRounds || failures >= 2) { pieces.forEach(p => { p.done = true; }); break; }
        round++;
        for (const [k, { piece, parts }] of bad.entries()) {
            signal?.throwIfAborted();
            if (failures >= 2 || pieces.length + parts.length - 1 > ITERATIVE_SPLIT_LAYER_CAP) { piece.done = true; continue; }
            report(30 + (60 * (round - 1 + (k + 0.5) / bad.length)) / (maxRounds + 1) + 60 / (maxRounds + 1) / 2,
                `第 ${round} 轮二次拆分「${piece.name || '部件'}」→ ${parts.join('、')}`);
            const request = buildSubSplitRequest(piece.name, parts, instruction);
            let children: LayerPiece[] = [];
            try {
                const sub = subSplitInput(piece);
                const blobs = await splitOnce(await canvasPng(sub.canvas), request.prompt, request.numLayers, signal);
                // 二次拆分的第 0 层是补全后的背景，丢弃。
                children = await projectLayers(blobs.slice(1), sub.region, sub.mask);
                failures = 0;
            } catch (error) {
                if (signal?.aborted) throw error;
                failures++;
                warnings.push(`「${piece.name || '部件'}」二次拆分失败：${error instanceof Error ? error.message : String(error)}`);
            }
            if (children.length < 2) { piece.done = true; continue; }
            children.forEach((child, i) => { child.name = children.length === parts.length ? parts[i] : `${piece.name || '部件'}-${i + 1}`; });
            pieces.splice(pieces.indexOf(piece), 1, ...children);
            splits++;
        }
        if (failures >= 2) warnings.push('二次拆分连续失败，已停止继续拆分并保留当前结果。');
    }

    report(94, `整理 ${pieces.length + 1} 个图层`);
    const blobs = [await blobToFullPng(first[0], width, height)];
    for (const piece of pieces) blobs.push(await pieceToFullPng(piece, width, height));
    const names = ['背景', ...pieces.map((p, i) => p.name || `部件 ${i + 1}`)];
    input.onProgress?.(100, '迭代拆分完成');
    return { blobs, names, rounds: round, splits, warnings };
}
