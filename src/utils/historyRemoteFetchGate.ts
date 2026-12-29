/**
 * 生成历史 / 批量素材列表：限制并发远程下载，并在面板关闭时停掉排队中的媒体 I/O。
 * 避免打开历史时数十张图同时出网，以及关面板后 cover ensure / 冷读仍继续占带宽与编码队列。
 */

const MAX_CONCURRENT = 2;
let active = 0;
const waitQueue: Array<() => void> = [];

/** 持有者：HistoryPanel / BatchManageModal 打开时 acquire，关闭时 release */
let mediaIoHolders = 0;
/** 每次归零时递增，已排队的 acquire 醒来后发现 epoch 变化则放弃 */
let mediaIoEpoch = 0;

function releaseSlot(): void {
    active = Math.max(0, active - 1);
    const next = waitQueue.shift();
    if (next) next();
}

function acquireSlot(): Promise<void> {
    if (active < MAX_CONCURRENT) {
        active += 1;
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        waitQueue.push(() => {
            active += 1;
            resolve();
        });
    });
}

/** 列表媒体 UI 是否仍应继续远程/补建 I/O */
export function isHistoryListMediaIoActive(): boolean {
    return mediaIoHolders > 0;
}

export function getHistoryListMediaIoEpoch(): number {
    return mediaIoEpoch;
}

/**
 * 面板/弹窗打开时调用；返回 release。
 * 全部 holder 释放后清空等待队列并 bump epoch，进行中的 gated 任务在下一检查点退出。
 */
export function acquireHistoryListMediaIo(): () => void {
    mediaIoHolders += 1;
    let released = false;
    return () => {
        if (released) return;
        released = true;
        mediaIoHolders = Math.max(0, mediaIoHolders - 1);
        if (mediaIoHolders === 0) {
            mediaIoEpoch += 1;
            const pending = waitQueue.splice(0);
            // 唤醒排队者，让它们发现 epoch 变化后立刻 releaseSlot 退出
            for (const resume of pending) resume();
        }
    };
}

export class HistoryListMediaIoCancelledError extends Error {
    constructor() {
        super('history-list-media-io-cancelled');
        this.name = 'HistoryListMediaIoCancelledError';
    }
}

export function isHistoryListMediaIoCancelledError(e: unknown): boolean {
    return e instanceof HistoryListMediaIoCancelledError ||
        (e instanceof Error && e.name === 'HistoryListMediaIoCancelledError');
}

export async function withHistoryRemoteFetchGate<T>(work: () => Promise<T>): Promise<T> {
    if (!isHistoryListMediaIoActive()) {
        throw new HistoryListMediaIoCancelledError();
    }
    const epochAtStart = mediaIoEpoch;
    await acquireSlot();
    try {
        if (!isHistoryListMediaIoActive() || epochAtStart !== mediaIoEpoch) {
            throw new HistoryListMediaIoCancelledError();
        }
        return await work();
    } finally {
        releaseSlot();
    }
}
