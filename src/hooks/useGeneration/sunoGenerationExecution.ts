import type { ApiService } from '../../services/api.service';
import {
    filterSunoReadySongs, isSunoTaskStatusComplete, isSunoTaskStatusFailed,
    normalizeSunoTaskStatus, submitSunoGeneration, type SunoGenerationPlan,
} from './sunoGenerationAdapter';
import { getGenerationPollDelay, getGenerationPollInterval } from './generationPollingPolicy';

export interface SunoSong {
    id?: string;
    title?: string;
    status?: string;
    audio_url?: string;
    video_url?: string;
    metadata?: Record<string, unknown>;
    [key: string]: unknown;
}
export type SunoCompletedResult =
    | { kind: 'songs'; songs: SunoSong[] }
    | { kind: 'stems'; vocals: SunoSong; instrumental: SunoSong; source: 'feed' | 'record' };
type PollResult = { progress?: number } & (
    | { kind: 'pending' }
    | { kind: 'failed'; error: string }
    | SunoCompletedResult
);
export type SunoExecutionApi = Pick<ApiService,
    'generateMusic' | 'coverMusic' | 'extendMusic' | 'getMusicByClipIds' | 'getMusicTaskStatus' | 'getBackendTaskStatus'>;
export type SunoSubmittedTask = { taskId?: string; clipIds?: string[] };
export type SunoGenerationObserver = {
    scheduleKey: string;
    progress: (value: number) => void;
    completed: (result: SunoCompletedResult) => void;
    failed: (message: string) => void;
};
type Services = {
    request: <T>(request: () => Promise<T>) => Promise<T>;
    schedule: (key: string, delay: number, run: () => Promise<void>) => void;
    yieldToInteraction: () => Promise<void>;
    isHidden: () => boolean;
};

function isStemResult(songs: SunoSong[], splitTaskId?: string): boolean {
    return Boolean(splitTaskId || songs.some(song => song.metadata?.type === 'stem' ||
        song.metadata?.stem_from_id || song.title?.includes('Vocals') ||
        song.title?.includes('Instrumental') || song.title?.includes('人声') || song.title?.includes('伴奏')));
}

function selectStems(songs: SunoSong[], source: 'feed' | 'record'): SunoCompletedResult & { kind: 'stems' } {
    const vocals = songs.find(song => (source === 'record' && song.metadata?.stem_type_group_name === 'Vocals') ||
        song.title?.includes('Vocals') || song.title?.includes('人声') || song.title?.toLowerCase().includes('vocal'));
    const instrumental = songs.find(song => (source === 'record' && song.metadata?.stem_type_group_name === 'Instrumental') ||
        song.title?.includes('Instrumental') || song.title?.includes('伴奏') || song.title?.toLowerCase().includes('instrumental'));
    // 保留两种协议原有兜底：单条结果同时作为两路，feed 不额外解释 metadata 分组。
    return { kind: 'stems', vocals: vocals || songs[0], instrumental: instrumental || songs[1] || songs[0], source };
}

/** feed 与 record 的完成条件分别解释，不能把中间态或残留 URL 当成成功。 */
export async function pollSunoGeneration(api: SunoExecutionApi, task: SunoSubmittedTask & {
    model: string; splitTaskId?: string;
}): Promise<PollResult> {
    if (task.clipIds?.length) {
        const response = await api.getMusicByClipIds(task.clipIds, task.model);
        if (!response.success || !response.data) return { kind: 'pending' };
        const raw = response.data;
        const songs: SunoSong[] = Array.isArray(raw) ? raw : Array.isArray(raw.data) ? raw.data : [];
        if (!songs.length) return { kind: 'pending' };
        if (isStemResult(songs, task.splitTaskId)) {
            const result = selectStems(songs, 'feed');
            const ready = (song: SunoSong) => song.status === 'complete' && Boolean(song.audio_url || song.video_url);
            return ready(result.vocals) && ready(result.instrumental) ? result : { kind: 'pending' };
        }
        const ready: SunoSong[] = filterSunoReadySongs(songs);
        return ready.length ? { kind: 'songs', songs: ready } : { kind: 'pending' };
    }
    if (!task.taskId) return { kind: 'pending' };
    const split = Boolean(task.splitTaskId && task.splitTaskId === task.taskId);
    const response = split
        ? await api.getBackendTaskStatus(task.taskId, task.model)
        : await api.getMusicTaskStatus(task.taskId, task.model);
    if (!response.success || !response.data) return { kind: 'pending' };
    const { progress, songsData, status, taskData, responseData } = normalizeSunoTaskStatus(response.data, split);
    if (isSunoTaskStatusComplete(status, split) && Array.isArray(songsData) && songsData.length) {
        const songs: SunoSong[] = filterSunoReadySongs(songsData, { splitTask: split, taskComplete: true });
        if (songs.length) return {
            ...(isStemResult(songs, task.splitTaskId) ? selectStems(songs, 'record') : { kind: 'songs' as const, songs }),
            progress,
        };
    }
    if (isSunoTaskStatusFailed(status)) return { kind: 'failed', progress,
        error: taskData?.fail_reason || taskData?.errorMessage || responseData?.message || responseData?.msg || '生成失败' };
    return { kind: 'pending', progress };
}

/** 仅执行协议；任务观察者负责历史与画布发布，调度及限流由现有服务提供。 */
export async function executeSunoGeneration(options: {
    api: SunoExecutionApi;
    plan: SunoGenerationPlan;
    existingRemoteTaskId: string;
    clipIds?: string[];
    splitTaskId?: string;
    canSubmit: () => boolean;
    submitted: (task: SunoSubmittedTask) => SunoGenerationObserver;
    services: Services;
}): Promise<void> {
    const { api, services } = options;
    const plan = { ...options.plan };
    const clipIds = options.clipIds?.slice();
    const splitTaskId = options.splitTaskId;
    if (!options.canSubmit()) return;
    // 创建请求只派发一次；网络错误交回编排层，绝不通过轮询重发收费 POST。
    const response = await submitSunoGeneration(api, plan, options.existingRemoteTaskId);
    if (!response.success) throw new Error(response.error || '生成失败');
    if (!response.data) throw new Error('API 响应中没有数据');
    const task: SunoSubmittedTask = response.data.task_id ? { taskId: response.data.task_id }
        : response.data.clip_ids?.length ? { clipIds: response.data.clip_ids.slice() } : {};
    if (!task.taskId && !task.clipIds?.length) throw new Error(`无法获取任务 ID 或 clip IDs。响应数据: ${JSON.stringify(response.data)}`);
    // 已派发任务继续采集历史；切项目、取消或重试后的画布保护由捕获时的 writer 负责。
    const observer = options.submitted(task);
    const pollingTask = { ...task, clipIds: clipIds || task.clipIds, model: plan.model, splitTaskId };
    let finished = false, polling = false;
    const next = (attempt: number) => {
        if (finished) return;
        const delay = getGenerationPollDelay({ attempt,
            baseInterval: getGenerationPollInterval('suno', Math.max(0, attempt - 1)),
            isDocumentHidden: services.isHidden(), scheduleKey: observer.scheduleKey });
        services.schedule(observer.scheduleKey, delay, () => poll(attempt));
    };
    const poll = async (attempt: number): Promise<void> => {
        if (finished || polling) return;
        polling = true;
        try {
            await services.yieldToInteraction();
            if (attempt >= 120) {
                await services.yieldToInteraction();
                finished = true; observer.failed('生成超时'); return;
            }
            const { progress, ...result } = await services.request(() => pollSunoGeneration(api, pollingTask));
            await services.yieldToInteraction();
            if (progress !== undefined) observer.progress(progress);
            // 发布同步完成后才结束轮询；保留原有发布异常时重查 GET 的恢复路径。
            if (result.kind === 'failed') { observer.failed(result.error); finished = true; }
            else if (result.kind === 'songs' || result.kind === 'stems') { observer.completed(result); finished = true; }
            else next(attempt + 1);
        } catch (error) {
            console.error('[Music Generation] Poll error:', error);
            next(attempt + 1);
        } finally { polling = false; }
    };
    void poll(0);
}
