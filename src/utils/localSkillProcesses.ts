import { useSyncExternalStore } from 'react';
import { runLocalSkillCommand } from './localSkillCommand';

export type LocalSkillProcess = { id: string; threadId: string; rootPath: string; command: string; output: string; status: 'starting' | 'running' | 'done' | 'error' | 'stopped'; code?: number | null; url?: string };
const processes = new Map<string, { view: LocalSkillProcess; controller: AbortController }>();
const listeners = new Set<() => void>();
let snapshot: LocalSkillProcess[] = [];
const empty: LocalSkillProcess[] = [];
let busyThreads: ReadonlySet<string> = new Set();
export function getLocalSkillProcesses(): readonly LocalSkillProcess[] { return snapshot; }
export function getBusyLocalSkillThreads(): ReadonlySet<string> { return busyThreads; }
function emit() {
    snapshot = [...processes.values()].map(item => item.view);
    const next = new Set(snapshot.filter(item => item.status === 'starting' || item.status === 'running').map(item => item.threadId));
    if (next.size !== busyThreads.size || [...next].some(id => !busyThreads.has(id))) busyThreads = next;
    listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function useLocalSkillProcesses() { return useSyncExternalStore(subscribe, () => snapshot, () => empty); }
export function useBusyLocalSkillThreads() { return useSyncExternalStore(subscribe, getBusyLocalSkillThreads, getBusyLocalSkillThreads); }
export function localSkillProcessUrl(raw: string): string | undefined {
    try {
        const url = new URL(raw);
        return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password ? url.href : undefined;
    } catch { return undefined; }
}
export function readLocalSkillProcess(id: string, threadId: string): LocalSkillProcess {
    const item = processes.get(id);
    if (!item || item.view.threadId !== threadId) throw new Error('找不到本任务的进程；重启应用后的旧进程不能自动续接。');
    return item.view;
}
export async function waitLocalSkillProcess(id: string, threadId: string, signal?: AbortSignal): Promise<LocalSkillProcess> {
    signal?.throwIfAborted();
    const pending = (item: LocalSkillProcess) => ['starting', 'running'].includes(item.status) && !item.url;
    const current = readLocalSkillProcess(id, threadId);
    if (!pending(current)) return current;
    return new Promise((resolve, reject) => {
        const cleanup = () => { clearTimeout(timer); listeners.delete(update); signal?.removeEventListener('abort', abort); };
        const finish = () => { cleanup(); resolve(readLocalSkillProcess(id, threadId)); };
        const update = () => { if (!pending(readLocalSkillProcess(id, threadId))) finish(); };
        const abort = () => { cleanup(); reject(signal!.reason); };
        const timer = setTimeout(finish, 3_000);
        listeners.add(update);
        signal?.addEventListener('abort', abort, { once: true });
    });
}
export function stopLocalSkillProcess(id: string, threadId: string): void {
    readLocalSkillProcess(id, threadId);
    processes.get(id)!.controller.abort();
}
export function stopLocalSkillThreadProcesses(threadId: string): void {
    processes.forEach(item => { if (item.view.threadId === threadId) item.controller.abort(); });
}
export function startLocalSkillProcess(threadId: string, rootPath: string, command: string, cwd: string): LocalSkillProcess {
    const active = snapshot.filter(item => item.threadId === threadId && ['starting', 'running'].includes(item.status));
    if (active.length >= 3) throw new Error('本任务已有 3 个后台进程，请先停止不用的服务。');
    // Python otherwise buffers its startup URL when stdout is piped.
    command = command.replace(/^((?:python3?|py)(?:\.exe)?)\s+(?=-m\s+http\.server\b)/i, '$1 -u ');
    // An unspecified bind address prints [::] on Windows. Give a plain preview command a usable loopback URL.
    if (/^(?:python3?|py)(?:\.exe)?\s+-u\s+-m\s+http\.server(?:\s+\d+)?\s*$/i.test(command)) {
        command = command.trimEnd() + ' --bind 127.0.0.1';
    }
    const id = crypto.randomUUID();
    const item: { view: LocalSkillProcess; controller: AbortController } = { view: { id, threadId, rootPath, command, output: '', status: 'starting' as LocalSkillProcess['status'] }, controller: new AbortController() };
    processes.set(id, item);
    emit();
    void runLocalSkillCommand(rootPath, command, cwd, 600_000, item.controller.signal, output => {
        const match = output.match(/http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d+(?:\/[^\s<>"'()]*)?/);
        item.view = { ...item.view, output, status: 'running', ...(match ? { url: localSkillProcessUrl(match[0]) } : {}) };
        emit();
    }).then(result => {
        item.view = { ...item.view, status: result.ok ? 'done' : 'error', code: result.code, output: [result.stdout, result.stderr, result.timedOut ? '后台进程已达到 10 分钟运行上限。' : ''].filter(Boolean).join('\n').slice(-16000) };
    }).catch(error => {
        item.view = { ...item.view, status: item.controller.signal.aborted ? 'stopped' : 'error', output: `${item.view.output}\n${String(error)}`.slice(-16000) };
    }).finally(emit);
    return item.view;
}
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => processes.forEach(item => item.controller.abort()));
