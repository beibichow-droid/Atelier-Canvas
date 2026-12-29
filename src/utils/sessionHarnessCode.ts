import { globLocalSkillFiles, grepLocalSkillFiles, listLocalSkillDir, readLocalSkillText } from './localSkillWorkspace';

type CodeTool = (...args: unknown[]) => Promise<unknown>;
export async function runSessionCode(rootPath: string, code: string, signal?: AbortSignal, handlers?: Record<string, CodeTool>, cancelTools?: () => void): Promise<{ result: unknown; logs: string[] }> {
    const source = String(code || '').trim();
    if (!source || source.length > 24_000) throw new Error('run_code 需为 1 至 24000 字符');
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (typeof Worker === 'undefined') throw new Error('run_code 需要桌面或浏览器的 Worker 运行环境');
    const tools = handlers || {
        list_dir: async (path: unknown = '.') => listLocalSkillDir(rootPath, String(path), 'workspace', { coding: true }),
        glob: async (pattern: unknown) => globLocalSkillFiles(rootPath, String(pattern), 80, { coding: true }),
        grep: async (pattern: unknown, glob?: unknown) => grepLocalSkillFiles(rootPath, String(pattern), glob ? String(glob) : undefined, { coding: true }),
        read_file: async (path: unknown, offset?: unknown, limit?: unknown) => readLocalSkillText(rootPath, String(path), { offset: Number(offset) || 0, limit: Number(limit) || 200, coding: true }),
    };
    const worker = new Worker(new URL('./sessionHarnessWorker.js', import.meta.url), { type: 'module' });
    const logs: string[] = [];
    let calls = 0, finished = false;
    const active = new Set<Promise<unknown>>();
    return new Promise((resolve, reject) => {
        const finish = (error?: Error, result?: unknown) => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
            worker.terminate();
            if (error || active.size) cancelTools?.();
            // A result is final only after started host operations have settled and checkpointed.
            void Promise.allSettled([...active]).then(() => { if (error) reject(error); else resolve({ result, logs }); });
        };
        const abort = () => finish(new DOMException('Aborted', 'AbortError'));
        const timer = setTimeout(() => finish(new Error('run_code 超过 120 秒，已终止运行')), 120_000);
        signal?.addEventListener('abort', abort, { once: true });
        worker.onerror = event => { event.preventDefault?.(); finish(new Error(event.message || 'run_code Worker 执行失败')); };
        worker.onmessage = event => {
            if (finished || signal?.aborted) return;
            const data = event.data;
            if (data.kind === 'done') finish(undefined, data.result);
            else if (data.kind === 'error') finish(new Error(data.error));
            else if (data.kind === 'log') { if (logs.length < 100) logs.push(String(data.value).slice(0, 2000)); }
            else if (data.kind === 'tool') {
                const tool = tools[data.name];
                if (!tool || ++calls > 64) { worker.postMessage({ kind: 'result', id: data.id, error: '工具未启用或超出每次 64 次调用的限制' }); return; }
                const operation = Promise.resolve().then(() => { if (finished || signal?.aborted) throw new DOMException('Aborted', 'AbortError'); return tool(...data.args); }).then(
                    value => { if (!finished && !signal?.aborted) worker.postMessage({ kind: 'result', id: data.id, value }); },
                    error => { if (!finished) worker.postMessage({ kind: 'result', id: data.id, error: error instanceof Error ? error.message : String(error) }); },
                );
                active.add(operation);
                void operation.finally(() => active.delete(operation));
            }
        };
        worker.postMessage({ kind: 'run', code: source, names: Object.keys(tools) });
    });
}
