import { getJimengCanvasModel, JIMENG_CANVAS_MODELS, RETIRED_JIMENG_CANVAS_VIDEO_MODEL_IDS } from './jimengCanvasModels';

export const JIMENG_CLI_BUILTIN_PROXY_URL = 'http://127.0.0.1:9531';

export async function openJimengCliAuthPage(uri: string): Promise<void> {
    const url = new URL(uri);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('授权链接必须为 HTTPS 网页');
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url.href);
}

export const JIMENG_CLI_IMAGE_MODEL_IDS = JIMENG_CANVAS_MODELS.filter(model => model.type === 'Image').map(model => model.id);
export const JIMENG_CLI_VIDEO_MODEL_IDS = JIMENG_CANVAS_MODELS.filter(model => model.type === 'Video').map(model => model.id);

export function isJimengCliBuiltinProxyUrl(url: string): boolean {
    return /(?:127\.0\.0\.1|localhost):9531(?:[/?]|$)/i.test(url.trim());
}
export function isJimengCliModel(id: string | null | undefined): boolean { return !!id?.startsWith('jimeng-cli-'); }
// Recognize retired IDs as CLI models so saved nodes fail clearly instead of falling through to another provider.
export function isJimengCliVideoModel(id: string | null | undefined): boolean {
    return getJimengCanvasModel(id)?.type === 'Video' || RETIRED_JIMENG_CANVAS_VIDEO_MODEL_IDS.includes(id || '') || /^jimeng-cli-(seedance|video-)/.test(id || '');
}
export function isJimengCliImageModel(id: string | null | undefined): boolean {
    return isJimengCliModel(id) && !id?.startsWith('jimeng-cli-3d-') && !isJimengCliVideoModel(id);
}
export function normalizeJimengCliVideoModelId(id: string | null | undefined): string {
    return getJimengCanvasModel(id)?.id || String(id || '').trim();
}
export function jimengCliModelVersion(id: string): string {
    const model = getJimengCanvasModel(id);
    if (!model) throw new Error('此旧型号未在官方画布 CLI 当前目录中提供，请重新选择即梦模型');
    return `canvas:${model.model}`;
}
export function getJimengCliProviderLabel(id: string | null | undefined): string | null {
    return getJimengCanvasModel(id)?.provider || null;
}
export function getJimengCliRatiosForModel(id: string | null | undefined): string[] | null {
    const model = getJimengCanvasModel(id); return model ? [...model.ratios] : null;
}
export function getJimengCliResolutionsForModel(id: string | null | undefined): string[] | null {
    const model = getJimengCanvasModel(id); return model ? [...model.resolutions] : null;
}
export const getJimengCliVideoResolutionsForModel = getJimengCliResolutionsForModel;

export function canUseJimengCli(): boolean {
    return typeof window !== 'undefined' && '__TAURI__' in window;
}

export async function probeJimengCliProxy(retries = 8): Promise<boolean> {
    for (let i = 0; i <= retries; i++) {
        try {
            const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/health`, { signal: AbortSignal.timeout(3000) });
            if (!res.ok) continue;
            const data = (await res.json()) as { status?: string; message?: string; engine?: string };
            if (data?.status === 'ok' && data.engine === 'dreamina-canvas') {
                return true;
            }
        } catch {
            /* 代理可能仍在启动 */
        }
        if (i < retries) {
            await new Promise((r) => setTimeout(r, 400));
        }
    }
    return false;
}

export async function ensureJimengCliProxy(): Promise<void> {
    if (!canUseJimengCli()) {
        throw new Error('即梦 CLI 仅支持 Tauri 桌面版');
    }
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('ensure_jimeng_cli_proxy');
    const ok = await probeJimengCliProxy();
    if (!ok) {
        throw new Error('即梦画布服务尚未就绪或旧版服务仍在运行，请完全退出旧应用窗口并重新启动应用');
    }
}

export function resolveJimengCliMediaUrl(path: string): string {
    const p = String(path || '').trim();
    if (!p) return p;
    if (p.startsWith('http://') || p.startsWith('https://') || p.startsWith('data:') || p.startsWith('blob:')) {
        return p;
    }
    if (p.startsWith('/output/')) {
        return `${JIMENG_CLI_BUILTIN_PROXY_URL}${p}`;
    }
    return p;
}

export interface JimengCliQueryResult {
    status: 'succeeded' | 'pending' | 'failed';
    submit_id?: string;
    kind?: string;
    urls?: string[];
    queue_info?: Record<string, unknown>;
    message?: string;
    error?: string;
}

const activeQueries = new Map<string, Promise<JimengCliQueryResult>>();

export async function queryJimengCliMedia(submitId: string, kind: 'image' | 'video' | 'audio' | 'model3d' = 'image'): Promise<JimengCliQueryResult> {
    const key = `${kind}:${submitId}`;
    const active = activeQueries.get(key);
    if (active) return active;
    const query = (async () => {
        await ensureJimengCliProxy();
        if (typeof localStorage !== 'undefined' && localStorage.getItem(`jimeng-canvas-confirmation:${submitId}`)) {
            const { resumeJimengCliConfirmation } = await import('../services/jimengCliGeneration');
            const resumed = await resumeJimengCliConfirmation(submitId);
            if (resumed) return resumed;
        }
        const res = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/query-media`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ submit_id: submitId, kind }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(String(data.detail || data.error || `即梦查询失败 HTTP ${res.status}`));
        return data as JimengCliQueryResult;
    })();
    activeQueries.set(key, query);
    try { return await query; }
    finally { activeQueries.delete(key); }
}
