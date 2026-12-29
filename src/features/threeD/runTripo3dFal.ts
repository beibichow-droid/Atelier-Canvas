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
import { buildTripo3dFalPayload } from '../../utils/tripo3dFal';
import { extractFalRequestId, pickHunyuan3dFalResult } from '../../utils/hunyuan3dFal';
import { planTripo3dFalRequest } from '../../hooks/useGeneration/tripo3dFalRequestAdapter';
import type { ThreeDGenerationRequest, ThreedMeta } from './threeDModel';

export async function runTripo3dFalGeneration(
    request: ThreeDGenerationRequest,
    options: {
        apiKey: string;
        onQueued?: (info: { requestId: string; modelPath: string }) => void;
    },
): Promise<ThreedMeta> {
    const apiKey = String(options.apiKey || '').trim();
    if (!apiKey) throw new Error('请先在设置里填写 API Key');

    const baseUrl = apiConfigManager.getGlobalBaseUrl();
    const plan = planTripo3dFalRequest({
        currentModel: request.model,
        baseUrl,
        imageCount: request.imageUrls.length,
    });
    if (!plan) throw new Error('Tripo 3D 模型配置无效');

    const imageUrls = [];
    for (const url of request.imageUrls) {
        imageUrls.push(await resolveImageUrlForFalApi(url));
    }
    const prompt = [request.prompt, ...request.textContents].filter(Boolean).join('\n').trim();

    const falPayload = buildTripo3dFalPayload({
        mode: plan.mode,
        prompt,
        material: request.material,
        imageUrls,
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
        throw new Error('Tripo 3D 接口返回无效 JSON');
    }
    const requestId = extractFalRequestId(submitData);
    if (requestId) options.onQueued?.({ requestId, modelPath: plan.modelPath });
    if (!submitResp.ok) {
        throw new Error(
            parseFalErrorMessage(submitData) ||
                String(submitData.error || submitData.message || `Tripo 3D 提交失败（HTTP ${submitResp.status}）`),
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
        asset_source: 'generated',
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
