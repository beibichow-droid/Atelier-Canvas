import type { HistoryItem } from '../../types';
import { apiConfigManager } from '../../config/api.manager';
import { getFalPrefix, pollFalUntil3d } from '../../utils/falComflyApi';
import { resolveComflyFalTaskForHistory } from '../../utils/comflyFalTask';
import {
    isHunyuan3dFalTopologyModel,
    pickHunyuan3dFalResult,
    resolveHunyuan3dFalApiPath,
} from '../../utils/hunyuan3dFal';
import { isTripo3dFalModel, resolveTripo3dFalApiPath } from '../../utils/tripo3dFal';
import type { ThreedMeta } from './threeDModel';

export function recoverThreeDFalHistoryItem(
    item: HistoryItem,
    nodeSettings?: Record<string, unknown> | null,
): HistoryItem {
    const settings = nodeSettings && typeof nodeSettings === 'object' ? nodeSettings : {};
    const requestId = String(item.remoteTaskId || settings.threeDFalRequestId || '').trim();
    const falModelPath = String(item.falModelPath || settings.threeDFalModelPath || '').trim();
    const modelId = String(item.apiConfig?.modelId || settings.model || item.modelName || '').trim();
    return {
        ...item,
        remoteTaskId: requestId || item.remoteTaskId,
        falModelPath: falModelPath || item.falModelPath,
        apiConfig: item.apiConfig || (modelId
            ? {
                modelId,
                baseUrl: '',
                apiKey: '',
            }
            : item.apiConfig),
    };
}

export function resolveHunyuan3dFalHistoryModelPath(item: HistoryItem): string {
    const stored = String(item.falModelPath || '').trim();
    if (stored) return stored;
    const modelId = item.apiConfig?.modelId || item.modelName;
    if (isTripo3dFalModel(modelId)) {
        return resolveTripo3dFalApiPath({});
    }
    return resolveHunyuan3dFalApiPath({
        modelId,
    });
}

export async function refreshHunyuan3dFalHistory(
    item: HistoryItem,
    options: { apiKey: string; baseUrl?: string },
): Promise<ThreedMeta> {
    const apiKey = String(options.apiKey || '').trim();
    if (!apiKey) throw new Error('请先在设置里填写 API Key');
    const baseUrl = String(options.baseUrl || item.apiConfig?.baseUrl || apiConfigManager.getGlobalBaseUrl()).trim();
    let requestId = String(item.remoteTaskId || '').trim();
    let modelPath = resolveHunyuan3dFalHistoryModelPath(item);
    let result = null as ReturnType<typeof pickHunyuan3dFalResult>;

    if (!requestId || !modelPath) {
        const remote = await resolveComflyFalTaskForHistory(item, { apiKey, baseUrl });
        if (remote) {
            requestId = requestId || remote.requestId || remote.taskId;
            modelPath = modelPath || remote.modelPath;
            result = remote.model3d;
        }
    }
    if (!requestId) throw new Error('无法刷新：第三方未找到对应 Fal 任务');
    if (!modelPath) throw new Error('无法刷新：缺少 3D Fal 路径');

    if (!result) {
        result = await pollFalUntil3d({
            falPrefix: getFalPrefix(baseUrl),
            apiKey,
            modelPath,
            submitData: { request_id: requestId },
            pickResult: pickHunyuan3dFalResult,
        });
    }
    const prompt = String(item.prompt || '').trim();
    const modelId = item.apiConfig?.modelId || item.modelName;
    return {
        asset_source: isHunyuan3dFalTopologyModel(modelId) ? 'imported' : 'generated',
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
