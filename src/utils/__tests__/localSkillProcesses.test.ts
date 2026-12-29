import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../localSkillCommand', () => ({ runLocalSkillCommand: vi.fn() }));
import { runLocalSkillCommand } from '../localSkillCommand';
import { startLocalSkillProcess, readLocalSkillProcess, waitLocalSkillProcess, stopLocalSkillProcess, localSkillProcessUrl, getLocalSkillProcesses, getBusyLocalSkillThreads } from '../localSkillProcesses';

it('keeps the sidebar busy snapshot stable across process logs and updates it on completion', async () => {
    let output: ((text: string) => void) | undefined;
    vi.mocked(runLocalSkillCommand).mockImplementation(async (_root, _command, _cwd, _timeout, signal, onOutput) => {
        output = onOutput;
        return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
    });
    const process = startLocalSkillProcess('log-owner', 'C:/project', 'npm run dev', 'C:/project');
    const busy = getBusyLocalSkillThreads();
    expect(busy.has('log-owner')).toBe(true);
    for (let index = 0; index < 100; index++) output?.(`log ${index}`);
    expect(getBusyLocalSkillThreads()).toBe(busy);
    expect(readLocalSkillProcess(process.id, 'log-owner').output).toBe('log 99');
    stopLocalSkillProcess(process.id, 'log-owner');
    await vi.waitFor(() => expect(getBusyLocalSkillThreads().has('log-owner')).toBe(false));
});

afterEach(() => {
    getLocalSkillProcesses().forEach(process => stopLocalSkillProcess(process.id, process.threadId));
    vi.useRealTimers();
});

it('keeps ownership, exposes real log URLs and cancels the native process signal', async () => {
    vi.mocked(runLocalSkillCommand).mockImplementation(async (_root, _command, _cwd, _timeout, signal, output) => {
        output?.('Local: http://localhost:5173/');
        return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
    });
    const process = startLocalSkillProcess('owner', 'C:/project', 'npm run dev', 'C:/project');
    expect(readLocalSkillProcess(process.id, 'owner')).toMatchObject({ status: 'running', url: 'http://localhost:5173/' });
    expect(() => stopLocalSkillProcess(process.id, 'other')).toThrow('本任务');
    stopLocalSkillProcess(process.id, 'owner');
    await vi.waitFor(() => expect(readLocalSkillProcess(process.id, 'owner').status).toBe('stopped'));
    expect(localSkillProcessUrl('https://example.com')).toBeUndefined();
    expect(localSkillProcessUrl('http://localhost@evil.example')).toBeUndefined();
});

it('waits for startup output without waiting for a persistent Python server to exit', async () => {
    vi.useFakeTimers();
    vi.mocked(runLocalSkillCommand).mockImplementation(async (_root, _command, _cwd, _timeout, signal, output) => {
        const timer = setTimeout(() => output?.('Serving HTTP on 127.0.0.1 port 8123 (http://127.0.0.1:8123/) ...'), 100);
        return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }));
    });
    const process = startLocalSkillProcess('python', 'C:/project', 'python -m http.server 8123', 'C:/project');
    const ready = vi.fn();
    const pending = waitLocalSkillProcess(process.id, 'python').then(ready);
    await vi.advanceTimersByTimeAsync(50);
    expect(ready).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    await pending;
    expect(ready).toHaveBeenCalledWith(expect.objectContaining({ status: 'running', url: 'http://127.0.0.1:8123/' }));
    expect(runLocalSkillCommand).toHaveBeenLastCalledWith('C:/project', 'python -u -m http.server 8123 --bind 127.0.0.1', 'C:/project', 600_000, expect.any(AbortSignal), expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
});

it('bounds silent startup checks and cancels only the wait when the agent is interrupted', async () => {
    vi.useFakeTimers();
    vi.mocked(runLocalSkillCommand).mockImplementation(async (_root, _command, _cwd, _timeout, signal) => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))));
    const process = startLocalSkillProcess('silent', 'C:/project', 'npm run dev', 'C:/project');
    const pending = waitLocalSkillProcess(process.id, 'silent');
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await pending).toMatchObject({ status: 'starting' });
    expect((await pending).url).toBeUndefined();
    const controller = new AbortController();
    const cancelled = waitLocalSkillProcess(process.id, 'silent', controller.signal);
    const assertion = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await assertion;
    expect(readLocalSkillProcess(process.id, 'silent').status).toBe('starting');
    expect(vi.getTimerCount()).toBe(0);
    await expect(waitLocalSkillProcess(process.id, 'other')).rejects.toThrow('本任务');
});

it('returns startup failures promptly instead of spending the startup wait budget', async () => {
    vi.mocked(runLocalSkillCommand).mockResolvedValue({ ok: false, code: 1, stdout: '', stderr: 'Address already in use', durationMs: 10, timedOut: false, cancelled: false });
    const process = startLocalSkillProcess('failure', 'C:/project', 'npm run dev', 'C:/project');
    expect(await waitLocalSkillProcess(process.id, 'failure')).toMatchObject({ status: 'error', code: 1, output: 'Address already in use' });
});
