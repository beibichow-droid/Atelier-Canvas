const RELOAD_DIAG_KEY = 'qiaodoumayi_emergency_reload_last';
const LAST_SAVE_PATH_KEY = 'qiaodoumayi.emergency.lastSavePath';
let reloadInProgress = false;

type ReloadPhase = 'save-start' | 'save-ok' | 'save-timeout-or-failed' | 'reload';

function readHeapSnapshot() {
    try {
        const m: any = (performance as any).memory;
        if (!m || !m.jsHeapSizeLimit) return null;
        const usedMB = Math.round((m.usedJSHeapSize || 0) / 1024 / 1024);
        const limitMB = Math.round((m.jsHeapSizeLimit || 0) / 1024 / 1024);
        const ratio = m.jsHeapSizeLimit ? m.usedJSHeapSize / m.jsHeapSizeLimit : 0;
        return { usedMB, limitMB, ratio };
    } catch {
        return null;
    }
}

export function writeReloadDiag(reason: string, phase: ReloadPhase) {
    try {
        const w = window as any;
        localStorage.setItem(
            RELOAD_DIAG_KEY,
            JSON.stringify({
                reason,
                phase,
                at: new Date().toISOString(),
                memory: readHeapSnapshot(),
                systemMemory: w.__qdmSystemMemoryInfo || null,
                systemMemoryGB: w.__qdmSystemMemoryGB || null,
                policy: {
                    emergencySaveTimeoutMs: 8000,
                },
                state: {
                    visibility: typeof document !== 'undefined' ? document.visibilityState : 'unknown',
                    href: typeof location !== 'undefined' ? location.href : '',
                },
            })
        );
    } catch {
        /* ignore storage failures */
    }
}

export async function emergencySaveBeforeReload(reason: string): Promise<string | null> {
    writeReloadDiag(reason, 'save-start');

    let savePath: string | null = null;
    try {
        const save = (window as any).__qdmEmergencySave;
        if (typeof save === 'function') {
            const result = await Promise.race([
                Promise.resolve(save(reason)),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
            ]);
            if (typeof result === 'string' && result.trim()) {
                savePath = result;
            }
        }
    } catch (err) {
        console.error('[QDM EmergencySave] reload save failed', err);
    }

    try {
        sessionStorage.setItem(LAST_SAVE_PATH_KEY, savePath || '');
    } catch {
        /* ignore storage failures */
    }
    writeReloadDiag(reason, savePath ? 'save-ok' : 'save-timeout-or-failed');
    return savePath;
}

export function safeReload(reason: string): void {
    if (reloadInProgress) {
        writeReloadDiag(reason, 'reload');
        return;
    }
    reloadInProgress = true;
    void emergencySaveBeforeReload(reason).finally(() => {
        writeReloadDiag(reason, 'reload');
        try {
            window.location.reload();
        } catch {
            /* noop */
        }
    });
}
