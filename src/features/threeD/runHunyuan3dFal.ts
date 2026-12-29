import { apiConfigManager } from '../../config/api.manager';
import {
    getFalPrefix,
    parseFalErrorMessage,
    pollFalUntil3d,
    resolveImageUrlForFalApi,
    throwIfFalTaskFailed,
} from '../../utils/falComflyApi';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { stringifyPayload } from '../../utils/jsonStringifyWorker';
import {
    buildHunyuan3dFalPayload,
    extractFalRequestId,
    isHunyuan3dFalTopologyModel,
    pickHunyuan3dFalResult,
} from '../../utils/hunyuan3dFal';
import { planHunyuan3dFalRequest } from '../../hooks/useGeneration/hunyuan3dFalRequestAdapter';
import type { ThreeDGenerationRequest, ThreedMeta } from './threeDModel';

async function resolve3dFileUrlForFalApi(raw: string): Promise<string> {
    const url = String(raw || '').trim();
    if (!url) throw new Error('没有可优化的 3D 文件');
    if (/^https?:\/\//i.test(url) || url.startsWith('data:')) return url;
    return resolveImageUrlForFalApi(url);
}

export async function runHunyuan3dFalGeneration(
    request: ThreeDGenerationRequest,
    options: {
        apiKey: string;
        onQueued?: (info: { requestId: string; modelPath: string }) => void;
    },
): Promise<ThreedMeta> {
    const apiKey = String(options.apiKey || '').trim();
    if (!apiKey) throw new Error('请先在设置里填写 API Key');

    const baseUrl = apiConfigManager.getGlobalBaseUrl();
    const plan = planHunyuan3dFalRequest({
        currentModel: request.model,
        baseUrl,
        imageCount: request.imageUrls.length,
    });
    if (!plan) throw new Error('Hunyuan 3D 模型配置无效');

    const imageUrls = [];
    for (const url of request.imageUrls) {
        imageUrls.push(await resolveImageUrlForFalApi(url));
    }
    const sourceFileUrl = request.sourceFileUrl
        ? await resolve3dFileUrlForFalApi(request.sourceFileUrl)
        : '';
    const prompt = [request.prompt, ...request.textContents].filter(Boolean).join('\n').trim();

    const falPayload = buildHunyuan3dFalPayload({
        modelId: request.model,
        mode: plan.mode,
        prompt,
        material: request.material,
        imageUrls,
        sourceFileUrl,
    });

    const submitResp = await fetchWithTauriProxy(plan.endpoint, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: await stringifyPayload(falPayload),
    });
    let submitData: Record<string, unknown> = {};
    try {
        submitData = (await submitResp.json()) as Record<string, unknown>;
    } catch {
        throw new Error('Hunyuan 3D 接口返回无效 JSON');
    }
    const requestId = extractFalRequestId(submitData);
    if (requestId) options.onQueued?.({ requestId, modelPath: plan.modelPath });
    if (!submitResp.ok) {
        throw new Error(
            parseFalErrorMessage(submitData) ||
                String(submitData.error || submitData.message || `Hunyuan 3D 提交失败（HTTP ${submitResp.status}）`),
        );
    }
    throwIfFalTaskFailed(submitData);

    const result = await pollFalUntil3d({
        falPrefix: getFalPrefix(baseUrl),
        apiKey,
        modelPath: plan.modelPath,
        submitData,
        pickResult: pickHunyuan3dFalResult,
    });

    return {
        asset_source: isHunyuan3dFalTopologyModel(request.model) ? 'imported' : 'generated',
        imported_asset_kind: 'object',
        display_name: prompt.slice(0, 48) || '3D',
        source_url: result.sourceUrl,
        source_format: result.format,
        rendered_image_url: result.thumbnailUrl || undefined,
        src_thumbnail_url: result.thumbnailUrl || undefined,
        caption: prompt || undefined,
        lod_assets: result.extras?.map((item) => ({
            format: item.format,
            level: item.fileName || item.format,
            url: item.url,
        })),
    };
}
