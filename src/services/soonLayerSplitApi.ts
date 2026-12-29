import {
    API_POLL_TIMEOUT_MS,
    isPollingCancelledForTask,
} from '../hooks/useGeneration/generationTaskLifecycle';
import {
    extractLayerSplitResultUrls,
    extractLayerSplitTaskId,
    isLayerSplitFailStatus,
    isLayerSplitSuccessStatus,
    isPublicHttpImageUrl,
    layerSplitErrorMessage,
    layerSplitTaskStatus,
    LAYER_SPLIT_PROMPT_MAX,
    LAYER_SPLIT_SOON_API_MODEL,
} from '../utils/layerSplit';
import { generationPollScheduler } from '../utils/pollScheduler';
import { runGenerationPollRequestOrDemote, type GenerationPollLane } from '../utils/pollRequestGate';
import { fetchWithTauriProxy } from '../utils/tauriProxy';

/** Soon 图层拆分：JSON edits 提交，images/tasks 查询；不走 Fal layerize。 */
export async function runSoonLayerSplit(input: {
    imageUrl: string;
    prompt: string;
    apiKey: string;
    baseUrl: string;
    channelGroup?: string;
    historyId?: string;
    onTaskId?: (id: string) => void;
    onProgress?: (progress: number) => void;
}): Promise<{ urls: string[]; taskId: string }> {
    if (!/^https:\/\//i.test(input.imageUrl) || !isPublicHttpImageUrl(input.imageUrl)) {
        throw new Error('Soon 图层拆分需要公网 HTTPS 图片地址，请检查图片上传配置');
    }
    const headers = {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
        'x-studio-channel-group': input.channelGroup || 'default',
        'x-studio-request-model': LAYER_SPLIT_SOON_API_MODEL,
    };
    const origin = new URL(input.baseUrl).origin;
    const readResponse = async (response: Response): Promise<Record<string, unknown>> => {
        let data: Record<string, unknown>;
        try {
            data = await response.json();
            if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
        } catch {
            throw new Error(`Soon 图层拆分接口返回无效 JSON（HTTP ${response.status}）`);
        }
        // Soon 查询结果封装为 data: { status, data, fail_reason }。
        if (data.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
            data = { ...data, ...(data.data as Record<string, unknown>) };
        }
        const status = layerSplitTaskStatus(data);
        if (!response.ok || data.error || status === 'FAILURE' || isLayerSplitFailStatus(status)) {
            throw new Error(layerSplitErrorMessage({ ...data, errorMessage: data.fail_reason || data.errorMessage },
                typeof data.error === 'string' ? data.error : `Soon 图层拆分失败（HTTP ${response.status}）`));
        }
        return data;
    };
    let data = await readResponse(await fetchWithTauriProxy(`${origin}/v1/images/edits?async=true`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            model: LAYER_SPLIT_SOON_API_MODEL,
            mode: 'layer-decomposition',
            prompt: input.prompt.trim().slice(0, LAYER_SPLIT_PROMPT_MAX) || '将图片中的主要元素拆分为独立图层，保留原始位置、尺寸与外观。',
            image: input.imageUrl,
            imageUrl: input.imageUrl,
            resolution: 'auto',
            outputFormat: 'png',
            watermark: 'false',
            maxImages: 30,
            textRecognition: 'false',
            optimizePromptMode: 'standard',
            response_format: 'url',
        }),
    }));
    const taskId = extractLayerSplitTaskId(data) || (typeof data.data === 'string' ? data.data.trim() : '');
    if (taskId) input.onTaskId?.(taskId);
    const startedAt = Date.now();
    const lane = { current: 'fast' as GenerationPollLane };
    while (true) {
        if (isPollingCancelledForTask(input.historyId || taskId)) throw new Error('已停止查询图层拆分任务');
        const status = layerSplitTaskStatus(data);
        const urls = extractLayerSplitResultUrls(data);
        if (isLayerSplitSuccessStatus(status) || (!status && urls.length > 0)) {
            if (!urls.length) throw new Error('Soon 图层分解完成但未返回图片');
            return { urls, taskId };
        }
        if (!taskId) throw new Error('Soon 图层拆分未返回任务 ID 或图片');
        if (Date.now() - startedAt >= API_POLL_TIMEOUT_MS) {
            throw new Error(`Soon 图层拆分查询超时，任务 ${taskId} 可能仍在运行，请先查询任务状态`);
        }
        input.onProgress?.(Math.min(90, 15 + Math.floor((Date.now() - startedAt) / API_POLL_TIMEOUT_MS * 75)));
        await generationPollScheduler.wait(3000);
        if (isPollingCancelledForTask(input.historyId || taskId)) throw new Error('已停止查询图层拆分任务');
        const response = await runGenerationPollRequestOrDemote(lane, signal => fetchWithTauriProxy(
            `${origin}/v1/images/tasks/${encodeURIComponent(taskId)}`, { headers, signal },
        ));
        if (response) data = await readResponse(response);
    }
}
