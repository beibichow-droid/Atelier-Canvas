import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { documentDir, join } from '@tauri-apps/api/path';

type Action = 'init' | 'get' | 'plan' | 'submit' | 'review' | 'preview' | 'export';

export async function makeSketchWorkdir() {
    return join(await documentDir(), 'Atelier', 'UI草图精绘', crypto.randomUUID());
}

export function sketchJob(action: Action, workdir: string, payload: Record<string, unknown> = {}) {
    return invoke<{ ok: true; job: any; workdir: string; psdPath?: string; previewPath?: string }>(
        'sketch_ui_job', { action, workdir, payload },
    );
}

export async function runSketchAgent(workdir: string, options: {
    stage: 'plan' | 'paint'; layerId?: string; signal?: AbortSignal; onStatus?: (text: string) => void;
}) {
    const requestId = crypto.randomUUID();
    const { signal } = options;
    const cancel = () => { void invoke('sketch_ui_cancel', { requestId }).catch(() => {}); };
    const unlisten = await listen<{ started?: boolean; message: string }>(`sketch-ui-${requestId}`, ({ payload }) => {
        if (signal?.aborted && payload.started) cancel();
        else if (!signal?.aborted) options.onStatus?.(payload.message);
    });
    signal?.addEventListener('abort', cancel, { once: true });
    try {
        signal?.throwIfAborted();
        return await invoke<string>('sketch_ui_agent', { requestId, workdir, stage: options.stage, layerId: options.layerId ?? null });
    } finally {
        signal?.removeEventListener('abort', cancel);
        unlisten();
    }
}
