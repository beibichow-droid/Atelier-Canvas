/**
 * 图层分解：Seedream 5.0 Pro（API / Fal / RunningHub）与 Seedream 5.5（Soon / Fal）。
 */
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../types';
import { apiConfigManager } from '../config';
import {
    LAYER_SPLIT_API55_MODEL,
    LAYER_SPLIT_RH_MODEL_ID,
    buildLayerSplitFalPayload,
    extractLayerSplitResultUrls,
    describeLayerSplitBadResponse,
    extractLayerSplitTaskId,
    isLayerSplitFalChannel,
    isPublicHttpImageUrl,
    layerSplitCredentialModelId,
    layerSplitErrorMessage,
    layerSplitFalPath,
    layerSplitMissingKeyMessage,
    looksLikeHtmlBody,
    normalizeLayerSplitChannel,
    resolveLayerSplitApiRoot,
    type LayerSplitChannel,
} from '../utils/layerSplit';
import { fetchWithTauriProxy } from '../utils/tauriProxy';
import { runRunningHubTask } from '../utils/runningHubTask';
import { resolveModelConfigApiKey } from '../utils/savedApiKeys';
import { blobToDataURL, getBlobFromUrl } from '../hooks/useGeneration/helpers';
import {
    extractGeminiImageOfficialOutput,
    toGeminiImageOfficialInlineData,
} from '../hooks/useGeneration/geminiImageOfficialRequestAdapter';
import { GOOGLE_OFFICIAL_BASE_URL, normalizeGoogleOfficialBaseUrl } from '../config/googleOfficialModels';
import { getImageDimensionsFromBlob } from '../utils/helpers';
import { calcInputImageNodeDisplaySize } from '../utils/imageOptimizer';
import { patchInputImageAssetSettings } from '../utils/editImageHistoryLocalCache';
import {
    getInputImageOssRemoteUrl,
    getGenNodeOssOriginalUrl,
    isOssPublicHttpUrl,
    resolveInputImageNodeContentForCrop,
    buildUrlOnlyNodePatch,
    isGlobalOssUploadEnabled,
    uploadBlobUrlToGlobalMaterialImage,
} from '../utils/globalOssMaterial';
import {
    getFalPrefix,
    pollFalUntilImages,
    resolveImageUrlForFalApi,
    throwIfFalTaskFailed,
} from '../utils/falComflyApi';
import { ensureCancelPollingListenerInstalled } from '../hooks/useGeneration/generationTaskLifecycle';
import { resolveSoonVideoApiKey, soonVideoApiOrigin, soonVideoRequestHeaders } from '../utils/soonVideoApi';
import { runSoonLayerSplit } from './soonLayerSplitApi';
import { LAYER_SPLIT_DEFAULT_KEY, listLayerSplitKeys } from '../utils/layerSplitKeys';

export type LayerSplitRunInput = {
    imageUrl: string;
    prompt: string;
    sourceNode: CanvasNode;
    channel?: LayerSplitChannel;
    keyChoice?: string;
    historyId?: string;
    naturalWidth?: number;
    naturalHeight?: number;
    onTaskId?: (id: string) => void;
    onProgress?: (progress: number) => void;
    /** Flow 渠道：内置浏览器会话，默认当前画布。 */
    browserScope?: string;
    /** Flow 渠道：打开哪个 Flow 工具（默认 Image Extract）。 */
    flowTool?: import('../app/workspaceBrowser/flowWebLayerSplit').FlowLayerTool;
    signal?: AbortSignal;
};

function resolveLayerSplitDefaultAuth(channel: LayerSplitChannel = 'api'): {
    channel: LayerSplitChannel;
    modelId: string;
    apiKey: string;
    baseUrl: string;
} {
    const next = normalizeLayerSplitChannel(channel);
    const modelId = layerSplitCredentialModelId(next);
    if (next === 'soon') {
        let apiKey = '';
        try {
            apiKey = resolveSoonVideoApiKey(apiConfigManager.getEffectiveApiKey(modelId), layerSplitMissingKeyMessage(next));
        } catch { /* 提交时统一提示缺少密钥，允许用户先选择模型。 */ }
        return { channel: next, modelId, apiKey, baseUrl: soonVideoApiOrigin() };
    }
    if (next === 'runninghub' || next === 'nb3-google') {
        return {
            channel: next,
            modelId,
            apiKey: resolveModelConfigApiKey(apiConfigManager.getConfigById(modelId), ''),
            baseUrl:
                next === 'nb3-google'
                    ? normalizeGoogleOfficialBaseUrl(
                          apiConfigManager.getResolvedModelBaseUrl(modelId) || GOOGLE_OFFICIAL_BASE_URL,
                      )
                    : apiConfigManager.getResolvedModelBaseUrl(modelId),
        };
    }
    return {
        channel: next,
        modelId,
        apiKey: apiConfigManager.getEffectiveApiKey(modelId),
        baseUrl: resolveLayerSplitApiRoot(apiConfigManager.getResolvedModelBaseUrl(modelId)),
    };
}

export function resolveLayerSplitAuth(channel: LayerSplitChannel = 'api', keyChoice = LAYER_SPLIT_DEFAULT_KEY) {
    const auth = resolveLayerSplitDefaultAuth(channel);
    const keys = listLayerSplitKeys(auth.channel, auth.baseUrl, auth.apiKey);
    if (keyChoice === LAYER_SPLIT_DEFAULT_KEY) {
        const matched = keys.find(item => item.apiKey && item.apiKey === auth.apiKey) || keys.find(item => item.apiKey);
        return { ...auth, apiKey: matched?.apiKey || '' };
    }
    const selected = keys.find(item => item.value === keyChoice);
    // 显式选中的 Key 被删除或属于其它端点时，不静默改用默认 Key。
    return { ...auth, apiKey: selected?.apiKey || '' };
}

async function resolveSourceImageUrl(sourceNode: CanvasNode, fallbackUrl: string): Promise<string> {
    const oss =
        sourceNode.type === 'input-image'
            ? getInputImageOssRemoteUrl(sourceNode)
            : getGenNodeOssOriginalUrl(sourceNode);
    if (oss && (isOssPublicHttpUrl(oss) || isPublicHttpImageUrl(oss))) {
        return resolveImageUrlForFalApi(oss);
    }

    let local = fallbackUrl;
    if (sourceNode.type === 'input-image') {
        local = (await resolveInputImageNodeContentForCrop(sourceNode)) || fallbackUrl;
    } else {
        try {
            const { resolveGenMediaToolOriginalUrl } = await import(
                '../components/nodes/genImageVideo/resolveGenMediaToolOriginalUrl'
            );
            const resolved = await resolveGenMediaToolOriginalUrl(sourceNode, fallbackUrl);
            local = String(resolved.url || '').trim() || fallbackUrl;
        } catch {
            /* keep fallback */
        }
    }
    return resolveImageUrlForFalApi(local);
}

export async function runSeedreamLayerSplit(
    input: LayerSplitRunInput,
): Promise<{ blobs: Blob[]; urls: string[]; taskId: string }> {
    ensureCancelPollingListenerInstalled();
    if (normalizeLayerSplitChannel(input.channel) === 'flow') {
        // Flow 渠道用内置浏览器里已登录的 Flow 项目，不需要 API Key。
        const { splitLayersInFlow } = await import('../app/workspaceBrowser/flowWebLayerSplit');
        const { getStudioActiveCanvasId } = await import('../app/studioShell/studioShellStore');
        const image = await getBlobFromUrl(input.imageUrl, { compressForApi: false });
        const blobs = await splitLayersInFlow({
            scope: input.browserScope || `canvas:${getStudioActiveCanvasId() || 'unassigned'}`,
            image,
            prompt: input.prompt,
            tool: input.flowTool,
            signal: input.signal,
            onProgress: (progress) => input.onProgress?.(progress),
        });
        return { blobs, urls: [], taskId: '' };
    }
    const { channel, apiKey, baseUrl } = resolveLayerSplitAuth(input.channel, input.keyChoice);
    if (!apiKey) throw new Error(input.keyChoice && input.keyChoice !== LAYER_SPLIT_DEFAULT_KEY
        ? '所选 Key 已失效或不属于当前渠道，请重新选择 Key'
        : layerSplitMissingKeyMessage(channel));
    if (!baseUrl) throw new Error(isLayerSplitFalChannel(channel) ? '未配置 Fal 渠道 API 地址' : '未配置 Seedream 5.0 Pro API 地址');

    const imageUrl = await resolveSourceImageUrl(input.sourceNode, input.imageUrl);
    const prompt = (input.prompt || '').trim();
    if (channel === 'soon') {
        const { resolveFalMediaUrl } = await import('../utils/agentAliyunOssMedia');
        const publicUrl = /^https:\/\//i.test(imageUrl) && isPublicHttpImageUrl(imageUrl)
            ? imageUrl
            : await resolveFalMediaUrl(imageUrl, {
                apiKey, baseUrl, mediaType: 'image',
            });
        const keys = listLayerSplitKeys(channel, baseUrl);
        const selected = !input.keyChoice || input.keyChoice === LAYER_SPLIT_DEFAULT_KEY
            ? keys.find(item => item.apiKey === apiKey) : keys.find(item => item.value === input.keyChoice);
        const channelGroup = selected?.channelGroup || soonVideoRequestHeaders('', apiKey)['x-studio-channel-group'];
        const { urls, taskId } = await runSoonLayerSplit({ ...input, imageUrl: publicUrl, prompt, apiKey, baseUrl, channelGroup });
        const blobs = await Promise.all(urls.map((url) => getBlobFromUrl(url, { compressForApi: false })));
        input.onProgress?.(100);
        return { blobs, urls, taskId };
    }
    if (channel === 'runninghub') {
        let rhTaskId = '';
        const results = await runRunningHubTask({ modelId: LAYER_SPLIT_RH_MODEL_ID, apiKey, prompt: prompt.slice(0, 2000), images: [imageUrl],
            resolution: 'auto', onQueued: (id) => { rhTaskId = id; input.onTaskId?.(id); }, onProgress: input.onProgress });
        const urls = results.filter((item) => !/^(json|txt|zip)$/i.test(item.outputType || '')).map((item) => item.url);
        if (!urls.length) throw new Error('图层分解完成但未返回图片');
        input.onProgress?.(100);
        const blobs = await Promise.all(urls.map((u) => getBlobFromUrl(u, { compressForApi: false })));
        return { blobs, urls, taskId: rhTaskId };
    }

    if (channel === 'nb3-google') {
        const submitUrl = `${normalizeGoogleOfficialBaseUrl(baseUrl)}/v1beta/models/gemini-nano-banana-3:generateContent`;
        const srcBlob = await getBlobFromUrl(imageUrl, { compressForApi: true });
        const srcDataUrl = await blobToDataURL(srcBlob);
        const srcInlinePart = toGeminiImageOfficialInlineData(srcDataUrl);
        const splitInstruction = prompt
            ? `Decompose this image into 4 to 6 clean, spatially aligned layers at the exact same aspect ratio and pixel positions: first output 1 reconstructed complete background image with all foreground subjects cleanly removed and inpainted, followed by separate isolated transparent-background foreground PNG images for each requested element (${prompt.slice(0, 1500)}). Keep each foreground element at its exact original position and scale.`
            : 'Decompose this image into 4 clean, spatially aligned layers at the exact same aspect ratio and pixel positions: first output 1 reconstructed complete background image with all foreground subjects cleanly removed and inpainted, followed by 3 separate isolated transparent-background foreground PNG images for the primary subjects and distinct elements. Keep each foreground element at its exact original position and scale.';
        const body: Record<string, unknown> = {
            contents: [
                {
                    role: 'user',
                    parts: [srcInlinePart, { text: splitInstruction }],
                },
            ],
            generationConfig: {
                responseModalities: ['TEXT', 'IMAGE'],
                thinkingConfig: { thinkingLevel: 'HIGH' },
                imageConfig: {
                    imageSize: '2K',
                    background: 'TRANSPARENT',
                },
            },
        };
        input.onProgress?.(20);
        const resp = await fetchWithTauriProxy(submitUrl, {
            method: 'POST',
            signal: input.signal,
            headers: {
                'x-goog-api-key': apiKey,
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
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
        const layerUrls = extracted.imageDataUrls;
        if (!layerUrls.length) throw new Error('Nano Banana 3 · Google 图层分解完成但未返回图层图片');
        input.onProgress?.(100);
        const layerBlobs = await Promise.all(
            layerUrls.map((u) => getBlobFromUrl(u, { compressForApi: false })),
        );
        return { blobs: layerBlobs, urls: layerUrls, taskId: '' };
    }

    if (channel === 'api55') {
        const submitUrl = `${baseUrl}/v1/images/generations`;
        const body: Record<string, unknown> = { model: LAYER_SPLIT_API55_MODEL, image: imageUrl, size: '2K', output_format: 'png', response_format: 'url' };
        if (prompt) body.prompt = prompt.slice(0, 2000);
        input.onProgress?.(20);
        const resp = await fetchWithTauriProxy(submitUrl, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const respText = await resp.text();
        if (looksLikeHtmlBody(respText)) throw new Error(describeLayerSplitBadResponse(submitUrl, resp.status, respText));
        let respData: Record<string, unknown> = {};
        try {
            respData = respText ? (JSON.parse(respText) as Record<string, unknown>) : {};
        } catch {
            throw new Error(describeLayerSplitBadResponse(submitUrl, resp.status, respText));
        }
        if (!resp.ok) throw new Error(layerSplitErrorMessage(respData, describeLayerSplitBadResponse(submitUrl, resp.status, respText)));
        const layerUrls = extractLayerSplitResultUrls(respData);
        if (!layerUrls.length) throw new Error('图层分解完成但未返回图片');
        input.onProgress?.(100);
        const layerBlobs = await Promise.all(layerUrls.map((u) => getBlobFromUrl(u, { compressForApi: false })));
        return { blobs: layerBlobs, urls: layerUrls, taskId: '' };
    }

    const falPrefix = getFalPrefix(baseUrl);
    const falPath = layerSplitFalPath(channel);
    const payload = buildLayerSplitFalPayload(channel, prompt, imageUrl);

    const submitUrl = `${falPrefix}/${falPath}`;
    const submitResp = await fetchWithTauriProxy(submitUrl, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });
    const text = await submitResp.text();
    if (looksLikeHtmlBody(text) || (!submitResp.ok && /^\s*</.test(text))) {
        throw new Error(describeLayerSplitBadResponse(submitUrl, submitResp.status, text));
    }
    let submitted: Record<string, unknown> = {};
    try {
        submitted = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
        throw new Error(describeLayerSplitBadResponse(submitUrl, submitResp.status, text));
    }
    if (!submitResp.ok) {
        throw new Error(layerSplitErrorMessage(submitted, describeLayerSplitBadResponse(submitUrl, submitResp.status, text)));
    }
    throwIfFalTaskFailed(submitted);

    const taskId = extractLayerSplitTaskId(submitted);
    if (taskId) input.onTaskId?.(taskId);
    input.onProgress?.(35);

    const urls = await pollFalUntilImages({
        falPrefix,
        apiKey,
        modelPath: falPath,
        submitData: submitted,
        onProgress: input.onProgress,
    });
    if (!urls.length) throw new Error('图层分解完成但未返回图片');

    input.onProgress?.(100);
    const blobs = await Promise.all(urls.map((u) => getBlobFromUrl(u, { compressForApi: false })));
    if (!blobs.length) throw new Error('图层分解未得到有效图片');
    return { blobs, urls, taskId };
}

const LAYER_TILE_GAP = 24;

function baseNameOf(node: CanvasNode): string {
    let base = node.nodeName?.trim();
    if (!base || base === '未命名节点') {
        const prompt = node.prompt && typeof node.prompt === 'string' ? node.prompt : '';
        base = prompt.replace(/\.[^/.]+$/, '').trim();
    }
    return base || '图片';
}

export async function placeLayerSplitBlobs(options: {
    blobs: Blob[];
    sourceNode: CanvasNode;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    names?: string[];
}): Promise<{
    count: number;
    primaryUrl: string;
    primaryAssetId: string;
    layerUrls: string[];
    remoteUrls: string[];
    usedOss: boolean;
}> {
    const { blobs, sourceNode, setNodes, generateId, names } = options;
    const { assetStore } = await import('../utils/assetStore');
    await assetStore.init();
    const useOss = isGlobalOssUploadEnabled();
    const baseName = baseNameOf(sourceNode);
    const originY = sourceNode.y;
    let cursorX = sourceNode.x + sourceNode.width + LAYER_TILE_GAP;
    const created: CanvasNode[] = [];
    const layerUrls: string[] = [];
    const remoteUrls: string[] = [];
    let primaryUrl = '';
    let primaryAssetId = '';
    for (let index = 0; index < blobs.length; index++) {
        const blob = blobs[index];
        const dims = await getImageDimensionsFromBlob(blob);
        const size = calcInputImageNodeDisplaySize(dims.width || 1, dims.height || 1);
        const layerName = names?.[index]?.trim() || (index === 0 ? `${baseName}_底图` : `${baseName}_图层${index}`);
        let content = '';
        let settings: Record<string, unknown> = {};
        let assetId = '';
        if (useOss) {
            const tempUrl = URL.createObjectURL(blob);
            try {
                const uploaded = await uploadBlobUrlToGlobalMaterialImage(tempUrl, `${layerName}.png`);
                if (!uploaded?.displayUrl || !uploaded.remoteUrl) {
                    throw new Error(`「${layerName}」上传 OSS 失败`);
                }
                const patch = buildUrlOnlyNodePatch(uploaded, { mediaType: 'image' });
                content = String(patch.content || uploaded.displayUrl);
                settings = (patch.settings || {}) as Record<string, unknown>;
                remoteUrls.push(uploaded.remoteUrl);
            } finally {
                URL.revokeObjectURL(tempUrl);
            }
        } else {
            assetId = `layer_split_${sourceNode.id}_${Date.now()}_${index}`;
            await assetStore.saveBlobAsset(assetId, blob, 'file://layer-split-local');
            content = (await assetStore.getAssetUrl(assetId)) || '';
            if (!content) throw new Error('保存图层到资源缓存失败');
            settings = patchInputImageAssetSettings({}, assetId, content);
            remoteUrls.push(content);
        }
        layerUrls.push(content);
        if (index === 0) {
            primaryUrl = content;
            primaryAssetId = assetId;
        }
        created.push({
            id: generateId(),
            type: 'input-image',
            nodeName: layerName,
            x: cursorX,
            y: originY,
            width: size.width,
            height: size.height,
            content,
            prompt: '',
            settings,
        });
        cursorX += size.width + LAYER_TILE_GAP;
    }
    setNodes((prev) => [...prev, ...created]);
    return { count: created.length, primaryUrl, primaryAssetId, layerUrls, remoteUrls, usedOss: useOss };
}

/** 工具箱图层拆分：只把透明 PNG 写入资源缓存或 OSS，不往画布加节点。 */
/**
 * Flow 渠道没有远程结果链接：把图层存进本地资源缓存或全局 OSS，返回写入生成历史（SQL）用的字段，
 * 与其它渠道的历史条目结构一致（首图 + mjImages 多图 + 资源 ID）。
 */
export async function storeLayerSplitHistoryFields(blobs: Blob[], idPrefix: string): Promise<Partial<HistoryItem>> {
    const names = blobs.map((_, index) => (index ? `图层 ${index + 1}` : '背景'));
    const saved = await storeLayerSplitBlobs(blobs, names, idPrefix);
    const { width, height } = await getImageDimensionsFromBlob(blobs[0]).catch(() => ({ width: 0, height: 0 }));
    const many = blobs.length > 1;
    if (saved.usedOss) {
        return {
            url: saved.layerUrls[0],
            thumbnailUrl: saved.thumbnailUrls[0] || saved.layerUrls[0],
            originalUrl: saved.remoteUrls[0],
            mjImages: many ? saved.remoteUrls : undefined,
            mjThumbnails: many ? saved.layerUrls : undefined,
            width: width || undefined,
            height: height || undefined,
            _globalOssUrlOnly: true,
            ossUploaded: true,
            _ossRemoteUrl: saved.remoteUrls[0],
            _ossThumbnailUrl: saved.layerUrls[0],
        };
    }
    return {
        url: saved.layerUrls[0],
        thumbnailUrl: saved.layerUrls[0],
        originalUrl: saved.remoteUrls[0],
        mjImages: many ? saved.layerUrls : undefined,
        width: width || undefined,
        height: height || undefined,
        _assetId: saved.assetIds[0] || undefined,
        _mjAssetIds: many ? saved.assetIds : undefined,
        _localCacheReady: true,
    };
}

export async function storeLayerSplitBlobs(
    blobs: Blob[],
    names: string[],
    idPrefix: string,
    options?: { resolveLocalUrls?: boolean },
): Promise<{ layerUrls: string[]; remoteUrls: string[]; thumbnailUrls: string[]; assetIds: string[]; usedOss: boolean }> {
    const { assetStore } = await import('../utils/assetStore');
    await assetStore.init();
    const useOss = isGlobalOssUploadEnabled();
    const layerUrls: string[] = [];
    const remoteUrls: string[] = [];
    const thumbnailUrls: string[] = [];
    const assetIds: string[] = [];
    for (let index = 0; index < blobs.length; index++) {
        const blob = blobs[index];
        const layerName = names[index]?.trim() || `图层${index + 1}`;
        let content = '';
        let assetId = '';
        if (useOss) {
            const tempUrl = URL.createObjectURL(blob);
            try {
                const uploaded = await uploadBlobUrlToGlobalMaterialImage(tempUrl, `${layerName}.png`);
                if (!uploaded?.displayUrl || !uploaded.remoteUrl) throw new Error(`「${layerName}」上传 OSS 失败`);
                content = uploaded.displayUrl;
                remoteUrls.push(uploaded.remoteUrl);
                thumbnailUrls.push(uploaded.displayUrl);
            } finally {
                URL.revokeObjectURL(tempUrl);
            }
        } else {
            assetId = `layer_split_${idPrefix}_${Date.now()}_${index}`;
            const saved = await assetStore.saveBlobAsset(assetId, blob, 'file://layer-split-local');
            if (!saved) throw new Error('保存图层到资源缓存失败');
            if (options?.resolveLocalUrls !== false) {
                content = (await assetStore.getAssetUrl(assetId)) || '';
                if (!content) throw new Error('保存图层到资源缓存失败');
            }
            thumbnailUrls.push('');
            remoteUrls.push(content);
        }
        layerUrls.push(content);
        assetIds.push(assetId);
    }
    return { layerUrls, remoteUrls, thumbnailUrls, assetIds, usedOss: useOss };
}
