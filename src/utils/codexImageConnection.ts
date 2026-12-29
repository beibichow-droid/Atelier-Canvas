import { invoke } from '@tauri-apps/api/core';
import { parseCodexImageWorkerResult } from './codexCanvasGeneration';
import { isTauriEnvironment } from './tauriProxy';

type NativeRunResult = {
    ok: boolean;
    code: number | null;
    timedOut: boolean;
    stdout: string;
    stderr: string;
    durationMs: number;
};

export type CodexImageConnectionStatus = {
    ok: boolean;
    probe: true;
    accountConnected: boolean;
    imagegenAvailable: boolean;
    authMode: string;
    message: string;
    checkedAt: number;
};

export const CODEX_IMAGE_CONNECTION_CHANGED_EVENT = 'codexImageConnectionChanged';

let cachedStatus: CodexImageConnectionStatus | null = null;
let pendingProbe: Promise<CodexImageConnectionStatus> | null = null;

export function getCachedCodexImageConnectionStatus(): CodexImageConnectionStatus | null {
    return cachedStatus;
}

function publishStatus(status: CodexImageConnectionStatus): CodexImageConnectionStatus {
    cachedStatus = status;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(CODEX_IMAGE_CONNECTION_CHANGED_EVENT, { detail: status }));
    }
    return status;
}

export async function probeCodexImageConnection(force = false): Promise<CodexImageConnectionStatus> {
    const now = Date.now();
    if (!force && cachedStatus && now - cachedStatus.checkedAt < 60_000) return cachedStatus;
    if (pendingProbe) return pendingProbe;
    if (!isTauriEnvironment()) {
        return publishStatus({
            ok: false,
            probe: true,
            accountConnected: false,
            imagegenAvailable: false,
            authMode: '',
            message: '请在桌面端检测 Codex 生图连接',
            checkedAt: now,
        });
    }

    pendingProbe = (async () => {
        try {
            const native = await invoke<NativeRunResult>('run_codex_image_generation', {
                request: { action: 'probe' },
                timeoutMs: 20_000,
            });
            const worker = parseCodexImageWorkerResult(native.stdout) as ReturnType<
                typeof parseCodexImageWorkerResult
            > & {
                probe?: boolean;
                accountConnected?: boolean;
                imagegenAvailable?: boolean;
                authMode?: string;
                message?: string;
            };
            const accountConnected = worker.accountConnected === true;
            const imagegenAvailable = worker.imagegenAvailable === true;
            return publishStatus({
                ok: native.ok && worker.ok && accountConnected && imagegenAvailable,
                probe: true,
                accountConnected,
                imagegenAvailable,
                authMode: String(worker.authMode || ''),
                message: String(
                    worker.message || native.stderr || (native.timedOut ? 'Codex 连接检测超时' : 'Codex 连接不可用'),
                ),
                checkedAt: Date.now(),
            });
        } catch (error) {
            return publishStatus({
                ok: false,
                probe: true,
                accountConnected: false,
                imagegenAvailable: false,
                authMode: '',
                message: error instanceof Error ? error.message : String(error),
                checkedAt: Date.now(),
            });
        } finally {
            pendingProbe = null;
        }
    })();
    return pendingProbe;
}
