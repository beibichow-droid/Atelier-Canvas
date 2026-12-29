import { generationPollScheduler } from '../../utils/pollScheduler';

export const API_POLL_TIMEOUT_MS = 20 * 60 * 1000;
/** 提交（读本地参考图 / POST）卡住时的看门狗；略长于代理 POST 300s */
export const GENERATION_CREATE_WATCHDOG_MS = 6.5 * 60 * 1000;
const MAX_CANCELLED_IDS = 2000;
const livePollTaskIds = new Set<string>();
const createWatchdogs = new Map<string, ReturnType<typeof setTimeout>>();
const PLATFORM_QUOTA_REFRESH_EVENT = 'qiaodoumayi_api_task_sent';
const pollingCancelledTaskIds = new Set<string>();
const pollingCancelledNodeIds = new Set<string>();
const nodeGenerationEpoch = new Map<string, number>();
const taskGenerationEpoch = new Map<string, number>();
let cancelPollingListenerInstalled = false;

export const generationPollScheduleKey = (taskId: string): string =>
    `generation:${String(taskId)}`;

function pruneBoundedIdSet(set: Set<string>): void {
    while (set.size > MAX_CANCELLED_IDS) {
        const oldest = set.keys().next().value;
        if (oldest === undefined) break;
        set.delete(oldest);
    }
}

export function beginLiveGenerationPoll(taskId: string): void {
    const id = String(taskId || '').trim();
    if (!id) return;
    clearGenerationCreateWatchdog(id);
    livePollTaskIds.add(id);
}

export function endLiveGenerationPoll(taskId: string): void {
    livePollTaskIds.delete(String(taskId || '').trim());
}

export function hasLiveGenerationPoll(taskId: string): boolean {
    return livePollTaskIds.has(String(taskId || '').trim());
}

export function clearGenerationCreateWatchdog(taskId: string): void {
    const id = String(taskId || '').trim();
    const timer = createWatchdogs.get(id);
    if (timer != null) {
        clearTimeout(timer);
        createWatchdogs.delete(id);
    }
}

export function hasGenerationCreateWatchdog(taskId: string): boolean {
    return createWatchdogs.has(String(taskId || '').trim());
}

export function armGenerationCreateWatchdog(taskId: string, onTimeout: () => void): void {
    const id = String(taskId || '').trim();
    if (!id) return;
    clearGenerationCreateWatchdog(id);
    createWatchdogs.set(
        id,
        setTimeout(() => {
            createWatchdogs.delete(id);
            if (hasLiveGenerationPoll(id)) return;
            onTimeout();
        }, GENERATION_CREATE_WATCHDOG_MS),
    );
}

export function isGenerationSessionAlive(taskId: string): boolean {
    const id = String(taskId || '').trim();
    if (!id) return false;
    return (
        hasLiveGenerationPoll(id) ||
        hasGenerationCreateWatchdog(id) ||
        generationPollScheduler.has(generationPollScheduleKey(id))
    );
}

export function markPollingCancelledForNode(nodeId: string): void {
    const id = String(nodeId || '').trim();
    if (!id) return;
    pollingCancelledNodeIds.add(id);
    pruneBoundedIdSet(pollingCancelledNodeIds);
}

export function isPollingCancelledForNode(nodeId: string): boolean {
    return pollingCancelledNodeIds.has(String(nodeId || ''));
}

export function clearPollingCancelledForNode(nodeId: string): void {
    pollingCancelledNodeIds.delete(String(nodeId || ''));
}

export function isPollingCancelledForTask(taskId: string): boolean {
    return pollingCancelledTaskIds.has(String(taskId || ''));
}

export function clearPollingCancelledForTask(taskId: string): void {
    pollingCancelledTaskIds.delete(String(taskId || ''));
}

export function ensureCancelPollingListenerInstalled(): void {
    if (cancelPollingListenerInstalled || typeof window === 'undefined') return;
    window.addEventListener('cancelPolling', (event: Event) => {
        const detail = (event as CustomEvent<{ taskId?: string; nodeId?: string }>).detail;
        if (detail?.taskId) {
            const taskId = String(detail.taskId);
            pollingCancelledTaskIds.add(taskId);
            pruneBoundedIdSet(pollingCancelledTaskIds);
            generationPollScheduler.wake(generationPollScheduleKey(taskId));
        }
        if (detail?.nodeId) markPollingCancelledForNode(detail.nodeId);
    });
    cancelPollingListenerInstalled = true;
}

export function notifyApiTaskSent(endpoint: string): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(PLATFORM_QUOTA_REFRESH_EVENT, { detail: { endpoint } }));
}

export function bumpNodeGenerationEpoch(nodeId: string): number {
    const next = (nodeGenerationEpoch.get(nodeId) ?? 0) + 1;
    nodeGenerationEpoch.set(nodeId, next);
    return next;
}

export function isCurrentNodeGenerationEpoch(nodeId: string, epoch: number): boolean {
    return nodeGenerationEpoch.get(nodeId) === epoch;
}

export function recordTaskGenerationEpoch(taskId: string, epoch: number): void {
    taskGenerationEpoch.set(taskId, epoch);
}

export function releaseTaskGenerationEpoch(taskId: string): void {
    taskGenerationEpoch.delete(taskId);
}

export function isStaleGenerationTask(nodeId: string, taskId: string | undefined): boolean {
    if (!taskId) return false;
    const taskEpoch = taskGenerationEpoch.get(taskId);
    if (taskEpoch == null) return false;
    return taskEpoch < (nodeGenerationEpoch.get(nodeId) ?? 0);
}
