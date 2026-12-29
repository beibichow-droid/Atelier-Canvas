import { apiConfigManager } from '../../config';
import { runSoonLayerSplit } from '../../services/soonLayerSplitApi';
import {
    LAYER_SPLIT_API55_CREDENTIAL_MODEL_ID,
    LAYER_SPLIT_API55_MODEL,
    LAYER_SPLIT_FAL55_MAX_IMAGES,
    LAYER_SPLIT_FAL55_PATH,
    LAYER_SPLIT_FAL_MODEL_ID,
    LAYER_SPLIT_PROMPT_MAX,
    LAYER_SPLIT_SOON_API_MODEL,
    buildLayerSplitFalPayload,
    describeLayerSplitBadResponse,
    extractLayerSplitResultUrls,
    extractLayerSplitTaskId,
    isPublicHttpImageUrl,
    layerSplitErrorMessage,
    looksLikeHtmlBody,
    resolveLayerSplitApiRoot,
} from '../../utils/layerSplit';
import {
    getFalPrefix,
    pollFalUntilImages,
    resolveImageUrlForFalApi,
    throwIfFalTaskFailed,
} from '../../utils/falComflyApi';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { SEEDREAM_55_SOON_MODEL_ID } from '../../utils/seedreamSoonIds';
import { resolveSoonVideoApiKey, soonVideoApiOrigin, soonVideoRequestHeaders } from '../../utils/soonVideoApi';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { loadRepairImage, repairBlob, repairCanvas } from '../cutoutRepair/repairMedia';
import { alphaBounds, type Bounds, type CharacterPart, type CutLayer, type PartGroup, type Point } from './characterParts';
import { partReference, type PartImage } from './characterPartsRuntime';

export const QWEN_LAYERED_FAL_PATH = 'fal-ai/qwen-image-layered';
export const QWEN_LAYERED_MIN_LAYERS = 2;
export const QWEN_LAYERED_MAX_LAYERS = 10;
export const QWEN_LAYERED_DEFAULT_LAYERS = 6;

export type CharacterSplitChannel = 'fal55' | 'api55' | 'soon' | 'qwen_fal';

export const CHARACTER_SPLIT_CHANNELS: readonly { id: CharacterSplitChannel; label: string; shortLabel: string; modelName: string }[] = [
    { id: 'fal55', label: 'Seedream 5.5 · Fal', shortLabel: '5.5 Fal', modelName: LAYER_SPLIT_FAL55_PATH },
    { id: 'api55', label: 'Seedream 5.5 · API', shortLabel: '5.5 API', modelName: LAYER_SPLIT_API55_MODEL },
    { id: 'soon', label: 'Seedream 5.5 · Soon', shortLabel: '5.5 Soon', modelName: LAYER_SPLIT_SOON_API_MODEL },
    { id: 'qwen_fal', label: 'Qwen-Image-Layered · Fal', shortLabel: 'Qwen Fal', modelName: QWEN_LAYERED_FAL_PATH },
];

export function clampQwenLayerCount(value: unknown): number {
    const n = Math.round(Number(value) || QWEN_LAYERED_DEFAULT_LAYERS);
    return Math.min(QWEN_LAYERED_MAX_LAYERS, Math.max(QWEN_LAYERED_MIN_LAYERS, n));
}

export function buildQwenLayeredPayload(input: {
    imageUrl: string;
    numLayers: number;
    prompt?: string;
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        image_url: input.imageUrl,
        num_layers: clampQwenLayerCount(input.numLayers),
        num_inference_steps: 28,
        guidance_scale: 5.0,
        enable_safety_checker: true,
    };
    const prompt = String(input.prompt || '').trim();
    if (prompt) payload.prompt = prompt.slice(0, 1200);
    return payload;
}

/** 根据已识别的部件清单和轮廓坐标，拼装 Seedream 5.5 原生支持的 `<bbox>` 拆层指令。 */
export function buildPartListSplitPrompt(
    parts: CharacterPart[],
    groups: PartGroup[],
    instruction = '',
): string {
    const byId = new Map(parts.map(p => [p.id, p]));
    const active = groups.filter(g => g.enabled);
    if (!active.length) return instruction.trim().slice(0, LAYER_SPLIT_PROMPT_MAX);
    const lines: string[] = [];
    for (const [idx, g] of active.entries()) {
        const members = g.members.map(id => byId.get(id)).filter((p): p is CharacterPart => Boolean(p));
        if (!members.length) continue;
        let x1 = 1000, y1 = 1000, x2 = 0, y2 = 0;
        for (const m of members) {
            for (const [px, py] of m.polygon) {
                x1 = Math.min(x1, Math.round(px));
                y1 = Math.min(y1, Math.round(py));
                x2 = Math.max(x2, Math.round(px));
                y2 = Math.max(y2, Math.round(py));
            }
        }
        x1 = Math.max(0, Math.min(999, x1));
        y1 = Math.max(0, Math.min(999, y1));
        x2 = Math.max(x1 + 1, Math.min(1000, x2));
        y2 = Math.max(y1 + 1, Math.min(1000, y2));
        lines.push(`${idx + 1}. ${g.name} <bbox>${x1} ${y1} ${x2} ${y2}</bbox>`);
    }
    const extra = instruction.trim();
    const header = '将角色立绘按以下动画部件拆分为独立透明图层，每层严格保持原图位置、尺寸、角度和画风，并自然补全被遮挡的区域：';
    const joined = [header, lines.join('；'), extra ? `补充要求：${extra}` : ''].filter(Boolean).join('\n');
    return joined.slice(0, LAYER_SPLIT_PROMPT_MAX);
}

export function resolveCharacterSplitAuth(channel: CharacterSplitChannel, platformGroup = PLATFORM_GROUP_AUTO) {
    if (channel === 'soon') {
        const modelId = SEEDREAM_55_SOON_MODEL_ID;
        const config = apiConfigManager.getConfigById(modelId);
        const baseUrl = soonVideoApiOrigin();
        let apiKey = '';
        try {
            apiKey = resolveSoonVideoApiKey(
                resolveNodeApiKey(config?.key, apiConfigManager.getGlobalApiKey(), config?.savedApiKeyId, {
                    platformGroup,
                    modelId,
                    modelName: LAYER_SPLIT_SOON_API_MODEL,
                    baseUrl,
                    modelSavedApiKeyId: config?.savedApiKeyId,
                }),
                '请先在 API 设置中配置 Soon 渠道 Key',
            );
        } catch { /* 提交时再提示 */ }
        return { config, modelId, modelName: LAYER_SPLIT_SOON_API_MODEL, baseUrl, apiKey };
    }
    if (channel === 'api55') {
        const modelId = LAYER_SPLIT_API55_CREDENTIAL_MODEL_ID;
        const config = apiConfigManager.getConfigById(modelId);
        const baseUrl = resolveLayerSplitApiRoot(apiConfigManager.getResolvedModelBaseUrl(modelId) || apiConfigManager.getGlobalBaseUrl());
        const apiKey = resolveNodeApiKey(config?.key, apiConfigManager.getGlobalApiKey(), config?.savedApiKeyId, {
            platformGroup,
            modelId,
            modelName: LAYER_SPLIT_API55_MODEL,
            baseUrl,
            modelSavedApiKeyId: config?.savedApiKeyId,
        });
        return { config, modelId, modelName: LAYER_SPLIT_API55_MODEL, baseUrl, apiKey };
    }
    const config = apiConfigManager.getConfigById(LAYER_SPLIT_FAL_MODEL_ID)
        || apiConfigManager.getConfigs().find(c => c.enabled !== false && /-fal$/i.test(c.id));
    const modelId = config?.id || LAYER_SPLIT_FAL_MODEL_ID;
    const modelName = channel === 'fal55' ? LAYER_SPLIT_FAL55_PATH : QWEN_LAYERED_FAL_PATH;
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(modelId) || apiConfigManager.getGlobalBaseUrl();
    const apiKey = resolveNodeApiKey(config?.key, apiConfigManager.getGlobalApiKey(), config?.savedApiKeyId, {
        platformGroup,
        modelId,
        modelName,
        baseUrl,
        modelSavedApiKeyId: config?.savedApiKeyId,
    });
    return { config, modelId, modelName, baseUrl, apiKey };
}

export function resolveQwenLayeredFalAuth(platformGroup = PLATFORM_GROUP_AUTO) {
    return resolveCharacterSplitAuth('qwen_fal', platformGroup);
}

export type ExtractedLayerDraft = {
    bounds: Bounds;
    canvas: HTMLCanvasElement;
    rgba: Uint8ClampedArray;
    png: Blob;
};

function boxIoU(a: Bounds, b: Bounds): number {
    const ix1 = Math.max(a.x, b.x);
    const iy1 = Math.max(a.y, b.y);
    const ix2 = Math.min(a.x + a.width, b.x + b.width);
    const iy2 = Math.min(a.y + a.height, b.y + b.height);
    if (ix2 <= ix1 || iy2 <= iy1) return 0;
    const inter = (ix2 - ix1) * (iy2 - iy1);
    const union = a.width * a.height + b.width * b.height - inter;
    return union > 0 ? inter / union : 0;
}

/** 将回图图层按原图位置与已识别的 Spine 部件清单进行最佳匹配，保留名称、骨骼父子关系与关节点。 */
export function matchLayersToPlannedParts(
    extracted: ExtractedLayerDraft[],
    srcW: number,
    srcH: number,
    plannedParts: CharacterPart[] = [],
    plannedGroups: PartGroup[] = [],
    sourceLabel = 'Seedream 5.5 拆层',
): { parts: CharacterPart[]; images: PartImage[] } {
    const byId = new Map(plannedParts.map(p => [p.id, p]));
    const activeGroups = plannedGroups.filter(g => g.enabled);
    const plannedBoxes = activeGroups.map((g, order) => {
        const members = g.members.map(id => byId.get(id)).filter((p): p is CharacterPart => Boolean(p));
        let minX = srcW, minY = srcH, maxX = 0, maxY = 0;
        for (const m of members) {
            for (const [px, py] of m.polygon) {
                minX = Math.min(minX, (px * srcW) / 1000);
                minY = Math.min(minY, (py * srcH) / 1000);
                maxX = Math.max(maxX, (px * srcW) / 1000);
                maxY = Math.max(maxY, (py * srcH) / 1000);
            }
        }
        const primary = byId.get(g.id) || members[0];
        return {
            group: g,
            primary,
            order,
            bounds: { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) },
        };
    });

    // Compute greedy best-match pairs (IoU >= 0.15) between extracted layers and planned Spine groups.
    const candidates: { layerIdx: number; planIdx: number; score: number }[] = [];
    for (let li = 0; li < extracted.length; li++) {
        for (let pi = 0; pi < plannedBoxes.length; pi++) {
            const iou = boxIoU(extracted[li].bounds, plannedBoxes[pi].bounds);
            if (iou >= 0.15) candidates.push({ layerIdx: li, planIdx: pi, score: iou });
        }
    }
    candidates.sort((a, b) => b.score - a.score);
    const matchedPlan = new Map<number, number>();
    const usedPlan = new Set<number>();
    for (const c of candidates) {
        if (matchedPlan.has(c.layerIdx) || usedPlan.has(c.planIdx)) continue;
        matchedPlan.set(c.layerIdx, c.planIdx);
        usedPlan.add(c.planIdx);
    }

    const combined: { sortKey: number; part: CharacterPart; image: PartImage }[] = [];
    let extraIndex = 1;
    for (let li = 0; li < extracted.length; li++) {
        const item = extracted[li];
        const b = item.bounds;
        const x1 = Math.round((b.x / srcW) * 1000);
        const y1 = Math.round((b.y / srcH) * 1000);
        const x2 = Math.min(1000, Math.max(x1 + 1, Math.round(((b.x + b.width) / srcW) * 1000)));
        const y2 = Math.min(1000, Math.max(y1 + 1, Math.round(((b.y + b.height) / srcH) * 1000)));
        const polygon: Point[] = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
        const planIdx = matchedPlan.get(li);
        const matched = planIdx !== undefined ? plannedBoxes[planIdx] : undefined;
        const id = matched ? matched.group.id : `split_layer_${extraIndex}`;
        const name = matched ? matched.group.name : `拆层 ${extraIndex++}`;
        const pivot: Point = matched?.primary?.pivot ?? [Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)];
        const cut: CutLayer = {
            id,
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
            rgba: item.rgba,
            hidden: new Uint8Array(b.width * b.height),
            missing: 0,
        };
        const part: CharacterPart = {
            id,
            name,
            parent: matched?.primary?.parent ?? null,
            pivot,
            polygon,
            detail: matched?.primary?.detail || sourceLabel,
        };
        const image: PartImage = { cut, bounds: b, canvas: item.canvas, png: item.png, filled: true };
        combined.push({ sortKey: matched ? matched.order : 1000 + li, part, image });
    }

    // Keep valid parent references only within surviving IDs (avoid dangling or cyclic parents).
    combined.sort((a, b) => a.sortKey - b.sortKey);
    const validIds = new Set(combined.map(c => c.part.id));
    for (const c of combined) {
        if (c.part.parent && !validIds.has(c.part.parent)) c.part.parent = null;
    }
    return {
        parts: combined.map(c => c.part),
        images: combined.map(c => c.image),
    };
}

export type CharacterSplitResult = {
    parts: CharacterPart[];
    images: PartImage[];
    taskId: string;
};

export async function runCharacterLayerSplit(input: {
    channel: CharacterSplitChannel;
    source: HTMLCanvasElement;
    originalBlob?: Blob;
    numLayers?: number;
    instruction?: string;
    plannedParts?: CharacterPart[];
    plannedGroups?: PartGroup[];
    platformGroup?: string;
    historyId?: string;
    signal: AbortSignal;
    onTaskId?: (taskId: string) => void;
    onProgress?: (progress: number) => void;
}): Promise<CharacterSplitResult> {
    input.signal.throwIfAborted();
    const { channel } = input;
    const platformGroup = input.platformGroup || PLATFORM_GROUP_AUTO;
    const { apiKey, baseUrl } = resolveCharacterSplitAuth(channel, platformGroup);
    if (!apiKey) {
        throw new Error(channel === 'soon'
            ? '请先在画布 API 设置中填写 Soon 渠道 Key'
            : channel === 'api55'
                ? '请先在画布 API 设置中填写 Seedream 5.5 API Key 或当前分组 Key'
                : '请先在画布 API 设置中填写当前分组或 Fal 渠道 Key');
    }
    if (!baseUrl) throw new Error('未配置拆层渠道 API 地址');

    const prompt = input.plannedParts?.length && input.plannedGroups?.some(g => g.enabled)
        ? buildPartListSplitPrompt(input.plannedParts, input.plannedGroups, input.instruction)
        : String(input.instruction || '').trim().slice(0, LAYER_SPLIT_PROMPT_MAX);

    input.onProgress?.(6);
    const dataUrl = await partReference(input.source, input.originalBlob);
    input.signal.throwIfAborted();
    const imageUrl = await resolveImageUrlForFalApi(dataUrl);
    input.signal.throwIfAborted();

    let urls: string[] = [];
    let taskId = '';

    if (channel === 'soon') {
        const { resolveFalMediaUrl } = await import('../../utils/agentAliyunOssMedia');
        const publicUrl = /^https:\/\//i.test(imageUrl) && isPublicHttpImageUrl(imageUrl)
            ? imageUrl
            : await resolveFalMediaUrl(imageUrl, { apiKey, baseUrl, mediaType: 'image' });
        input.signal.throwIfAborted();
        const channelGroup = platformGroup && platformGroup !== PLATFORM_GROUP_AUTO
            ? platformGroup
            : soonVideoRequestHeaders('', apiKey)['x-studio-channel-group'];
        const res = await runSoonLayerSplit({
            imageUrl: publicUrl,
            prompt,
            apiKey,
            baseUrl,
            channelGroup,
            historyId: input.historyId,
            onTaskId: input.onTaskId,
            onProgress: p => input.onProgress?.(Math.min(86, Math.max(12, Math.round(12 + p * 0.74)))),
        });
        urls = res.urls;
        taskId = res.taskId;
    } else if (channel === 'api55') {
        const submitUrl = `${baseUrl}/v1/images/generations`;
        const body: Record<string, unknown> = {
            model: LAYER_SPLIT_API55_MODEL,
            image: imageUrl,
            size: '2K',
            output_format: 'png',
            response_format: 'url',
        };
        if (prompt) body.prompt = prompt;
        input.onProgress?.(20);
        const resp = await fetchWithTauriProxy(submitUrl, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
            signal: input.signal,
        });
        const respText = await resp.text();
        if (looksLikeHtmlBody(respText)) throw new Error(describeLayerSplitBadResponse(submitUrl, resp.status, respText));
        let respData: Record<string, unknown> = {};
        try { respData = respText ? (JSON.parse(respText) as Record<string, unknown>) : {}; }
        catch { throw new Error(describeLayerSplitBadResponse(submitUrl, resp.status, respText)); }
        if (!resp.ok) throw new Error(layerSplitErrorMessage(respData, describeLayerSplitBadResponse(submitUrl, resp.status, respText)));
        urls = extractLayerSplitResultUrls(respData);
    } else {
        const falPrefix = getFalPrefix(baseUrl);
        const falPath = channel === 'fal55' ? LAYER_SPLIT_FAL55_PATH : QWEN_LAYERED_FAL_PATH;
        const payload = channel === 'fal55'
            ? {
                ...buildLayerSplitFalPayload('fal55', prompt, imageUrl),
                max_images: Math.min(LAYER_SPLIT_FAL55_MAX_IMAGES, Math.max(6, (input.plannedGroups?.filter(g => g.enabled).length || 12) + 4)),
            }
            : buildQwenLayeredPayload({ imageUrl, numLayers: input.numLayers ?? QWEN_LAYERED_DEFAULT_LAYERS, prompt });
        const submitUrl = `${falPrefix}/${falPath}`;
        input.onProgress?.(12);
        const submitResp = await fetchWithTauriProxy(submitUrl, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: input.signal,
        });
        const text = await submitResp.text();
        if (looksLikeHtmlBody(text) || (!submitResp.ok && /^\s*</.test(text))) {
            throw new Error(describeLayerSplitBadResponse(submitUrl, submitResp.status, text));
        }
        let submitted: Record<string, unknown> = {};
        try { submitted = text ? (JSON.parse(text) as Record<string, unknown>) : {}; }
        catch { throw new Error(describeLayerSplitBadResponse(submitUrl, submitResp.status, text)); }
        if (!submitResp.ok) throw new Error(layerSplitErrorMessage(submitted, describeLayerSplitBadResponse(submitUrl, submitResp.status, text)));
        throwIfFalTaskFailed(submitted);
        taskId = extractLayerSplitTaskId(submitted);
        if (taskId) input.onTaskId?.(taskId);
        input.onProgress?.(25);
        urls = await pollFalUntilImages({
            falPrefix,
            apiKey,
            modelPath: falPath,
            submitData: submitted,
            onProgress: p => input.onProgress?.(Math.min(86, Math.max(25, Math.round(25 + p * 0.61)))),
            signal: input.signal,
        });
    }

    input.signal.throwIfAborted();
    if (!urls.length) throw new Error('拆层完成但未返回透明图层');

    const { width: srcW, height: srcH } = input.source;
    const extracted: ExtractedLayerDraft[] = [];

    for (let i = 0; i < urls.length; i++) {
        input.signal.throwIfAborted();
        input.onProgress?.(Math.min(98, 86 + Math.round(((i + 1) / urls.length) * 12)));
        const raw = await loadRepairImage({ url: urls[i] });
        input.signal.throwIfAborted();

        // Always project returned layer onto original canvas dimensions to keep exact PSD in-place alignment.
        const full = repairCanvas(srcW, srcH);
        full.ctx.drawImage(raw, 0, 0, srcW, srcH);
        const fullRgba = full.ctx.getImageData(0, 0, srcW, srcH).data;
        const b: Bounds = alphaBounds(fullRgba, srcW, srcH);
        if (b.width <= 0 || b.height <= 0) continue;

        const crop = repairCanvas(b.width, b.height);
        crop.ctx.drawImage(full.canvas, -b.x, -b.y);
        const cropRgba = crop.ctx.getImageData(0, 0, b.width, b.height).data;
        if (!cropRgba.some((v, idx) => idx % 4 === 3 && v > 8)) continue;

        extracted.push({ bounds: b, canvas: crop.canvas, rgba: cropRgba, png: await repairBlob(crop.canvas) });
    }

    if (!extracted.length) throw new Error('返回的图层均为空白，请重试或更换拆层渠道。');
    const channelMeta = CHARACTER_SPLIT_CHANNELS.find(c => c.id === channel);
    const matched = matchLayersToPlannedParts(
        extracted,
        srcW,
        srcH,
        input.plannedParts,
        input.plannedGroups,
        channelMeta?.label || 'AI 拆层',
    );
    input.onProgress?.(100);
    return { ...matched, taskId };
}
