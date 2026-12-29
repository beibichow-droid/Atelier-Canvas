/**
 * 自动保存落盘队列。
 * 同一时刻只跑一笔读-合并-写；某一笔失败被影子链吞掉，下一笔仍会执行。
 * 调用方拿到的仍是会拒绝的那一笔。配额/磁盘满只降级一次，避免每次保存都走重异常路径。
 */

let shadow: Promise<void> = Promise.resolve();
let capacityDisabled = false;

export function isAutosaveCapacityError(error: unknown): boolean {
    const name = error && typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name || '') : '';
    const message = error instanceof Error ? error.message : String(error ?? '');
    return name === 'QuotaExceededError' || /quota|no space|enospc|disk full|not enough space/i.test(message);
}

export function isAutosaveCapacityDisabled(): boolean {
    return capacityDisabled;
}

export function disableAutosaveCapacity(): void {
    capacityDisabled = true;
}

export function clearAutosaveCapacityLatch(): void {
    capacityDisabled = false;
}

export function enqueueAutosaveWrite<T>(work: () => Promise<T>): Promise<T> {
    const task = shadow.then(work);
    shadow = task.then(() => undefined, () => undefined);
    return task;
}

export function resetAutosaveWriteQueueForTests(): void {
    shadow = Promise.resolve();
    capacityDisabled = false;
}
