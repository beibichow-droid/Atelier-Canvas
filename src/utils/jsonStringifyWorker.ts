/**
 * 【性能优化】把大对象的 JSON.stringify 放到 Web Worker 执行，避免阻塞主线程。
 *
 * 背景：图生视频/大图生成发送时，payload 里嵌着几 MB 的 base64 首帧图，
 * `JSON.stringify(payload)` 是同步执行，会卡住主线程几十毫秒，
 * 正好和画布平移(pan)的 rAF 抢线程 → 表现为「发送瞬间拖动画布厚重/弹性追赶」。
 *
 * 做法：主线程只做轻量的 postMessage(结构化克隆拷贝)，真正耗时的字符转义
 * 在 Worker 线程跑；主线程因此空闲，pan 的 rAF 不再被发送挤掉。
 *
 * 小对象(<256KB)走同步快路径，零额外开销，行为不变。
 */

/** 小于此体积直接主线程同步序列化（结构化克隆 + Worker 往返反而不划算） */
const WORKER_THRESHOLD_BYTES = 256 * 1024;

interface PendingItem {
    resolve: (s: string) => void;
    reject: (e: unknown) => void;
}

let worker: Worker | null = null;
let workerFailed = false;
let msgId = 0;
const pending = new Map<number, PendingItem>();

function getWorker(): Worker | null {
    if (worker || workerFailed) return worker;
    try {
        const src = `
            self.onmessage = function (e) {
                var id = e.data.id;
                try {
                    var result = JSON.stringify(e.data.value);
                    self.postMessage({ id: id, ok: true, result: result });
                } catch (err) {
                    self.postMessage({ id: id, ok: false, error: String((err && err.message) || err) });
                }
            };
        `;
        const blob = new Blob([src], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        worker = new Worker(url);
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
        worker.onmessage = (e: MessageEvent) => {
            const { id, ok, result, error } = e.data as {
                id: number;
                ok: boolean;
                result?: string;
                error?: string;
            };
            const item = pending.get(id);
            if (!item) return;
            pending.delete(id);
            if (ok && result !== undefined) item.resolve(result);
            else item.reject(new Error(error || 'JSON.stringify worker failed'));
        };
        worker.onerror = () => {
            // Worker 不可用（如 CSP 禁止 blob worker）：标记失败，并 reject 所有在途 Promise，
            // 避免调用方永久挂死；后续调用走同步快路径。
            workerFailed = true;
            worker = null;
            const err = new Error('JSON.stringify worker crashed');
            pending.forEach((item) => item.reject(err));
            pending.clear();
        };
    } catch {
        workerFailed = true;
        worker = null;
    }
    return worker;
}

/** 快速估算体积：只累加字符串长度（base64 图是主要体积来源），够用于阈值判断 */
function estimateSize(value: unknown): number {
    // 迭代 + seen：深层嵌套或循环引用不会递归爆栈（Maximum call stack size exceeded）
    let total = 0;
    const seen = new Set<object>();
    const stack: unknown[] = [value];
    while (stack.length && total <= WORKER_THRESHOLD_BYTES) {
        const v = stack.pop();
        if (typeof v === 'string') {
            total += v.length;
        } else if (v && typeof v === 'object') {
            if (seen.has(v)) continue;
            seen.add(v);
            if (Array.isArray(v)) {
                for (let i = 0; i < v.length; i++) stack.push(v[i]);
            } else {
                for (const k in v as Record<string, unknown>) {
                    stack.push((v as Record<string, unknown>)[k]);
                }
            }
        }
    }
    return total;
}

/**
 * 序列化 payload。返回值既可以是同步 string 也可以是 Promise<string>，
 * 调用处统一用 `await stringifyPayload(payload)` 即可。
 */
export function stringifyPayload(value: unknown): string | Promise<string> {
    // 小对象：直接同步，零开销
    if (estimateSize(value) < WORKER_THRESHOLD_BYTES) {
        return JSON.stringify(value);
    }
    const w = getWorker();
    if (!w) {
        return JSON.stringify(value);
    }
    const id = ++msgId;
    return new Promise<string>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        try {
            w.postMessage({ id, value });
        } catch {
            // 结构化克隆失败(含函数/循环/DOM 等不可克隆值) → 降级同步
            pending.delete(id);
            try {
                resolve(JSON.stringify(value));
            } catch (err) {
                reject(err);
            }
        }
    });
}
