import type { HistoryItem } from '../../types';
import { apiConfigManager } from '../../config/api.manager';
import { getFalPrefix, pollFalUntilImages } from '../../utils/falComflyApi';
import { resolveComflyFalTaskForHistory } from '../../utils/comflyFalTask';
import { recoverFalImageHistoryItem, resolveFalImageHistoryModelPath } from '../../utils/falImageHistory';

export { recoverFalImageHistoryItem, resolveFalImageHistoryModelPath };

export async function refreshFalImageHistory(
    item: HistoryItem,
    options: { apiKey: string; baseUrl?: string },
): Promise<{ urls: string[]; requestId?: string; falModelPath?: string }> {
    const apiKey = String(options.apiKey || '').trim();
    if (!apiKey) throw new Error('请先在设置里填写 API Key');
    const baseUrl = String(options.baseUrl || item.apiConfig?.baseUrl || apiConfigManager.getGlobalBaseUrl()).trim();
    let requestId = String(item.remoteTaskId || '').trim();
    let modelPath = resolveFalImageHistoryModelPath(item);

    if (!requestId || !modelPath) {
        const remote = await resolveComflyFalTaskForHistory(item, { apiKey, baseUrl });
        if (remote) {
            requestId = requestId || remote.requestId || remote.taskId;
            modelPath = modelPath || remote.modelPath;
            if (remote.imageUrls.length > 0) {
                return { urls: remote.imageUrls, requestId, falModelPath: modelPath };
            }
        }
    }
    if (!requestId) throw new Error('无法刷新：第三方未找到对应 Fal 任务');
    if (!modelPath) throw new Error('无法刷新：缺少 Fal 图片路径');

    const urls = await pollFalUntilImages({
        falPrefix: getFalPrefix(baseUrl),
        apiKey,
        modelPath,
        submitData: { request_id: requestId },
    });
    return { urls, requestId, falModelPath: modelPath };
}
