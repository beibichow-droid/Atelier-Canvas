import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { QdmCliRunResult } from './qdmCli';
import { invalidateLocalSkillFileCache } from './localSkillFileCache';

export async function runLocalSkillCommand(
    rootPath: string,
    command: string,
    cwd: string,
    timeoutMs: number,
    signal?: AbortSignal,
    onOutput?: (output: string) => void,
): Promise<QdmCliRunResult & { cancelled: boolean }> {
    signal?.throwIfAborted();
    const requestId = crypto.randomUUID();
    let cancelTimer: ReturnType<typeof setInterval> | undefined;
    let outputTimer: ReturnType<typeof setTimeout> | undefined;
    let unlisten: (() => void) | undefined;
    const output = { stdout: '', stderr: '' };
    const cancel = () => {
        const send = () => void invoke('cancel_local_skill_command', { requestId }).catch(() => undefined);
        send();
        // Cancellation can arrive before the native invocation has registered its process.
        cancelTimer ??= setInterval(send, 250);
    };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
        if (onOutput) {
            unlisten = await listen<{ stream: 'stdout' | 'stderr'; text: string }>(`local-skill-command-${requestId}`, ({ payload }) => {
                if (signal?.aborted || !['stdout', 'stderr'].includes(payload.stream)) return;
                output[payload.stream] = payload.text;
                outputTimer ??= setTimeout(() => {
                    outputTimer = undefined;
                    onOutput([output.stdout, output.stderr].filter(Boolean).join('\n').slice(-16000));
                }, 80);
            }).catch(() => undefined);
        }
        signal?.throwIfAborted();
        const result = await invoke<QdmCliRunResult & { cancelled: boolean }>('run_local_skill_command', {
            requestId, command, cwd, timeoutMs, streamOutput: Boolean(unlisten),
        });
        signal?.throwIfAborted();
        onOutput?.([result.stdout, result.stderr].filter(Boolean).join('\n').slice(-16000));
        return result;
    } catch (error) {
        if (/run_local_skill_command.*(?:not allowed|not found)|command.*run_local_skill_command.*not found/i.test(String(error))) {
            throw Object.assign(new Error('本地命令执行器未加载或未获桌面许可。请重新启动更新后的桌面程序；开发环境需重启 npm run tauri dev。更换 PowerShell 命令无法修复此问题，请勿重复尝试执行。'), { name: 'LocalSkillCommandUnavailableError' });
        }
        throw error;
    } finally {
        signal?.removeEventListener('abort', cancel);
        clearInterval(cancelTimer);
        clearTimeout(outputTimer);
        unlisten?.();
        invalidateLocalSkillFileCache(rootPath);
    }
}

export type WinBashResult = QdmCliRunResult & {
    cancelled: boolean;
    stdoutTruncated: boolean;
    stderrTruncated: boolean;
    freshShell: boolean;
    shellReset: boolean;
};

/** Runs one command in the conversation's persistent bash (see src-tauri/src/win_bash.rs). */
export async function runWinBashCommand(
    rootPath: string,
    sessionId: string,
    command: string,
    timeoutMs: number,
    signal?: AbortSignal,
): Promise<WinBashResult> {
    signal?.throwIfAborted();
    const requestId = crypto.randomUUID();
    let cancelTimer: ReturnType<typeof setInterval> | undefined;
    const cancel = () => {
        const send = () => void invoke('cancel_win_bash', { requestId }).catch(() => undefined);
        send();
        cancelTimer ??= setInterval(send, 250);
    };
    signal?.addEventListener('abort', cancel, { once: true });
    try {
        const result = await invoke<WinBashResult>('run_win_bash', { requestId, sessionId, command, cwd: rootPath, timeoutMs });
        signal?.throwIfAborted();
        return result;
    } catch (error) {
        if (/run_win_bash.*(?:not allowed|not found)|command.*run_win_bash.*not found/i.test(String(error))) {
            throw Object.assign(new Error('win_bash 执行器未加载。请重新启动更新后的桌面程序；开发环境需重启 npm run tauri dev。'), { name: 'LocalSkillCommandUnavailableError' });
        }
        throw error;
    } finally {
        signal?.removeEventListener('abort', cancel);
        clearInterval(cancelTimer);
        invalidateLocalSkillFileCache(rootPath);
    }
}
