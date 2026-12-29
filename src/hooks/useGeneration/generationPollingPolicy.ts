import { getStablePollDelay, type GenerationPollLane } from '../../utils/pollRequestGate';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';

export type GenerationPollCadence =
    | 'fast-image'
    | 'media'
    | 'slow-video'
    | 'suno'
    | 'wan30';

export type { GenerationPollLane };

export function nextGenerationPollLane(params: {
    lane: GenerationPollLane;
    queryTimedOut?: boolean;
    consecutiveErrors?: number;
    recovered?: boolean;
}): GenerationPollLane {
    if (params.recovered) return 'fast';
    if (params.lane === 'slow' || params.queryTimedOut || (params.consecutiveErrors ?? 0) >= 2) {
        return 'slow';
    }
    return 'fast';
}

const MAX_BACKGROUND_POLL_DELAY_MS = 30_000;

/** qiaodomayi 批量轮询 5s / 7.5s：并发越多，单任务轮询越让出主线程。 */
export function getGenerationPollConcurrencyFloor(pendingCount: number): number {
    const n = Number.isFinite(pendingCount) ? pendingCount : 0;
    if (n >= 8) return 7_500;
    if (n >= 4) return 5_000;
    if (n >= 2) return 2_500;
    return 0;
}

/** 统一生成任务的轮询节奏，供应商流程不再各自维护退避分支。 */
export function getGenerationPollInterval(cadence: GenerationPollCadence, attempt: number): number {
    const safeAttempt = Math.max(0, attempt);
    switch (cadence) {
        case 'suno':
            return safeAttempt < 30 ? 1_000 : safeAttempt < 60 ? 2_000 : 3_000;
        case 'fast-image':
            return safeAttempt < 20 ? 800 : safeAttempt < 50 ? 1_500 : 3_000;
        case 'slow-video':
            return safeAttempt < 6 ? 5_000 : safeAttempt < 24 ? 8_000 : 12_000;
        case 'wan30':
            return 15_000;
        case 'media':
            return safeAttempt < 15 ? 2_000 : safeAttempt < 45 ? 3_000 : 5_000;
    }
}

/** 后台页签降低轮询频率，并为并发任务加入稳定抖动，避免同帧唤醒。 */
export function getGenerationPollDelay(params: {
    attempt: number;
    baseInterval: number;
    isDocumentHidden: boolean;
    scheduleKey: string;
    lane?: GenerationPollLane;
    pendingCount?: number;
}): number {
    const visibilityAdjusted = params.isDocumentHidden
        ? Math.min(params.baseInterval * 4, MAX_BACKGROUND_POLL_DELAY_MS)
        : params.baseInterval;
    const laneAdjusted = params.lane === 'slow'
        ? Math.max(visibilityAdjusted * 2, 3_000)
        : visibilityAdjusted;
    const pendingCount = params.pendingCount ?? taskRuntimeStore.getActiveGeneratingCount();
    const concurrencyFloor = getGenerationPollConcurrencyFloor(pendingCount);
    return Math.min(
        Math.max(
            getStablePollDelay(laneAdjusted, params.scheduleKey, params.attempt),
            concurrencyFloor,
        ),
        MAX_BACKGROUND_POLL_DELAY_MS,
    );
}
