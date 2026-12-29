import { expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }));
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { runLocalSkillCommand } from '../localSkillCommand';
import { peekLocalSkillFileCache, putLocalSkillFileCache } from '../localSkillFileCache';
it('cancels the native command and invalidates cached source after cancellation', async () => {
    const controller = new AbortController();
    let finish!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementation(command => command === 'run_local_skill_command'
        ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(true));
    putLocalSkillFileCache('C:/project', 'C:/project/main.ts', 'old');
    const pending = runLocalSkillCommand('C:/project', 'npm test', 'C:/project', 1000, controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    finish({ ok: false, cancelled: true });
    await rejected;
    expect(invoke).toHaveBeenCalledWith('cancel_local_skill_command', expect.objectContaining({ requestId: expect.any(String) }));
    expect(peekLocalSkillFileCache('C:/project', 'C:/project/main.ts')).toBeUndefined();
});
it('streams output before completion and cleans up its event subscription', async () => {
    let receive!: (event: { payload: { stream: 'stdout'; text: string } }) => void;
    const unlisten = vi.fn(), onOutput = vi.fn();
    vi.mocked(listen).mockImplementation(async (_event, callback) => { receive = callback; return unlisten; });
    let finish!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const pending = runLocalSkillCommand('C:/project', 'echo hello', 'C:/project', 1000, undefined, onOutput);
    await vi.waitFor(() => expect(finish).toBeDefined());
    receive({ payload: { stream: 'stdout', text: 'hello' } });
    await vi.waitFor(() => expect(onOutput).toHaveBeenCalledWith('hello'));
    finish({ ok: true, stdout: 'hello\ncomplete', stderr: '', cancelled: false });
    await pending;
    expect(onOutput).toHaveBeenLastCalledWith('hello\ncomplete');
    expect(unlisten).toHaveBeenCalledOnce();
});
it('distinguishes an unavailable desktop command from a PowerShell failure', async () => {
    vi.mocked(invoke).mockRejectedValue('run_local_skill_command not allowed. Command not found');
    await expect(runLocalSkillCommand('C:/project', 'echo hello', 'C:/project', 1000)).rejects.toThrow('更换 PowerShell 命令无法修复');
});
