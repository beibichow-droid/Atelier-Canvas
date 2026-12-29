/**
 * 轻量 async 信号量（并发上限 1 的串行闸）。
 *
 * 用于串行化会在主线程创建巨型字符串的 FileReader.readAsDataURL（base64 编码）：
 * 多个 API 任务 / 上传并发时，若各自编码各自的参考图，会在主线程叠加多份几十 MB 的
 * base64 字符串 → 主线程饱和（FPS 砍半）+ V8 堆尖峰。串行后同一时刻最多 1 份巨型字符串在途。
 * 本闸是叶子级（work 内不再回调本闸），无死锁风险。
 */
const MAX_INFLIGHT = 1;
let inflight = 0;
const waiters: Array<() => void> = [];

export function withAsyncSemaphore<T>(work: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
        inflight += 1;
        try {
            return await work();
        } finally {
            inflight -= 1;
            const next = waiters.shift();
            if (next) next();
        }
    };
    if (inflight < MAX_INFLIGHT) return run();
    return new Promise<T>((resolve, reject) => {
        waiters.push(() => {
            run().then(resolve, reject);
        });
    });
}
