export interface LatestPointFrameScheduler {
    schedule: (x: number, y: number) => void;
    flush: () => void;
    cancel: () => void;
    hasPending: () => boolean;
}

interface LatestPointFrameSchedulerOptions {
    requestFrame?: (callback: FrameRequestCallback) => number;
    cancelFrame?: (id: number) => void;
}

/**
 * 高频指针事件只保留最新坐标，每个显示帧最多执行一次写入。
 * 坐标保存在闭包数字槽位中，schedule 热路径不创建临时 point 对象。
 */
export function createLatestPointFrameScheduler(
    apply: (x: number, y: number) => void,
    options: LatestPointFrameSchedulerOptions = {},
): LatestPointFrameScheduler {
    const requestFrame = options.requestFrame ?? ((callback) => requestAnimationFrame(callback));
    const cancelFrame = options.cancelFrame ?? ((id) => cancelAnimationFrame(id));
    let frameId: number | null = null;
    let pending = false;
    let latestX = 0;
    let latestY = 0;

    const applyPending = () => {
        if (!pending) return;
        pending = false;
        apply(latestX, latestY);
    };

    const schedule = (x: number, y: number) => {
        latestX = x;
        latestY = y;
        pending = true;
        if (frameId !== null) return;
        frameId = requestFrame(() => {
            frameId = null;
            applyPending();
        });
    };

    const flush = () => {
        if (frameId !== null) {
            cancelFrame(frameId);
            frameId = null;
        }
        applyPending();
    };

    const cancel = () => {
        if (frameId !== null) {
            cancelFrame(frameId);
            frameId = null;
        }
        pending = false;
    };

    return {
        schedule,
        flush,
        cancel,
        hasPending: () => pending,
    };
}
