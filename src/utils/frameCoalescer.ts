type FrameRequest = (callback: () => void) => number;
type FrameCancel = (handle: number) => void;

const requestFrame: FrameRequest = typeof requestAnimationFrame === 'function'
    ? (callback) => requestAnimationFrame(() => callback())
    : (callback) => setTimeout(callback, 16) as unknown as number;

const cancelFrame: FrameCancel = typeof cancelAnimationFrame === 'function'
    ? (handle) => cancelAnimationFrame(handle)
    : (handle) => clearTimeout(handle as unknown as ReturnType<typeof setTimeout>);

export type FrameCoalescer = {
    /** 本帧之后执行一次；已排队时重复调用是空操作。 */
    schedule: () => void;
    /** 丢弃尚未执行的排队。 */
    cancel: () => void;
};

/**
 * 把高频调用合并为每帧最多一次。流式输出每个 token 都触发一次时，
 * 用它把「每个 token 一次通知」降到「每帧一次通知」。
 * 立即执行由调用方负责（先 cancel 再直接跑），保证同一帧内不会重复。
 */
export function createFrameCoalescer(run: () => void): FrameCoalescer {
    let handle: number | null = null;
    const cancel = () => {
        if (handle === null) return;
        cancelFrame(handle);
        handle = null;
    };
    const schedule = () => {
        if (handle !== null) return;
        handle = requestFrame(() => {
            handle = null;
            run();
        });
    };
    return { schedule, cancel };
}
