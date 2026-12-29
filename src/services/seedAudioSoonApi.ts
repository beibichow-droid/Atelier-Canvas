import { isPollingCancelledForTask } from '../hooks/useGeneration/generationTaskLifecycle';
import {
    SEED_AUDIO_SOON_API_MODEL,
    extractSeedAudioSoonTaskId,
    isSeedAudioSoonFailure,
    isSeedAudioSoonSuccess,
    pickSeedAudioSoonResult,
    readSeedAudioSoonError,
    readSeedAudioSoonStatus,
    type SeedAudioSoonResult,
} from '../utils/seedAudioSoon';
import { generationPollScheduler } from '../utils/pollScheduler';
import { runGenerationPollRequestOrDemote, type GenerationPollLane } from '../utils/pollRequestGate';
import { fetchWithTauriProxy } from '../utils/tauriProxy';

/** 最长 6 分钟素材，处理时间按 30 分钟上限 */
const SEED_AUDIO_SOON_POLL_TIMEOUT_MS = 30 * 60 * 1000;

/** Soon Seed Audio 1.5：POST /v1/audio/speech 提交，GET /v1/audio/tasks/{id} 查询。 */
export async function runSeedAudioSoon(input: {
    payload: Record<string, unknown>;
    apiKey: string;
    origin: string;
    channelGroup?: string;
    historyId?: string;
    onTaskId?: (id: string) => void;
    onProgress?: (progress: number) => void;
}): Promise<SeedAudioSoonResult & { taskId: string }> {
    const headers = {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
        'x-studio-channel-group': input.channelGroup || 'default',
        'x-studio-request-model': SEED_AUDIO_SOON_API_MODEL,
    };
    const origin = input.origin.replace(/\/+$/, '');
    const readResponse = async (response: Response): Promise<Record<string, unknown>> => {
        let data: Record<string, unknown>;
        try {
            data = await response.json();
            if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
        } catch {
            throw new Error(`Seed Audio Soon 接口返回无效 JSON（HTTP ${response.status}）`);
        }
        if (!response.ok || isSeedAudioSoonFailure(readSeedAudioSoonStatus(data))) {
            throw new Error(readSeedAudioSoonError(data, `Seed Audio Soon 请求失败（HTTP ${response.status}）`));
        }
        return data;
    };

    let data = await readResponse(await fetchWithTauriProxy(`${origin}/v1/audio/speech`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input.payload),
    }));
    const taskId = extractSeedAudioSoonTaskId(data);
    if (taskId) input.onTaskId?.(taskId);

    const startedAt = Date.now();
    const lane = { current: 'fast' as GenerationPollLane };
    while (true) {
        const status = readSeedAudioSoonStatus(data);
        const result = pickSeedAudioSoonResult(data);
        // 文档要求看终态和实际结果，不能只看 progress
        if (isSeedAudioSoonSuccess(status) || (!status && result.audioUrl)) {
            if (!result.audioUrl && !result.videoUrl) throw new Error('Seed Audio Soon 任务完成但未返回音频');
            return { ...result, taskId };
        }
        if (!taskId) throw new Error('Seed Audio Soon 未返回任务 ID');
        if (isPollingCancelledForTask(input.historyId || taskId)) throw new Error('已停止查询 Seed Audio 任务');
        if (Date.now() - startedAt >= SEED_AUDIO_SOON_POLL_TIMEOUT_MS) {
            throw new Error(`Seed Audio Soon 查询超时，任务 ${taskId} 可能仍在运行，请稍后在历史中刷新，不要重复提交`);
        }
        input.onProgress?.(Math.min(90, 10 + Math.floor(((Date.now() - startedAt) / SEED_AUDIO_SOON_POLL_TIMEOUT_MS) * 80)));
        await generationPollScheduler.wait(4000);
        if (isPollingCancelledForTask(input.historyId || taskId)) throw new Error('已停止查询 Seed Audio 任务');
        const response = await runGenerationPollRequestOrDemote(lane, (signal) => fetchWithTauriProxy(
            `${origin}/v1/audio/tasks/${encodeURIComponent(taskId)}`,
            { method: 'GET', headers: { Authorization: headers.Authorization, 'x-studio-channel-group': headers['x-studio-channel-group'], 'x-studio-request-model': SEED_AUDIO_SOON_API_MODEL }, signal },
        ));
        // 单次查询失败不重新提交，下一轮继续查
        if (response) {
            try {
                data = await readResponse(response);
            } catch (e) {
                if (response.status >= 500 || response.status === 429) continue;
                throw e;
            }
        }
    }
}
