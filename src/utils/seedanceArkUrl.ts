import { isRunwareModel, resolveRunwareBaseUrl } from './runwareSoon';
import { isReplicateModel, KLING_45_REPLICATE } from './replicate';
import { isRunningHubModel, resolveRunningHubBaseUrl } from './runningHubApi';

/** 火山方舟官方接口域名 */
export const SEEDANCE_ARK_OFFICIAL_URL = 'https://ark.cn-beijing.volces.com';

/** Electron 内置 Seedance 方舟代理（用户无需手动配置） */
export const SEEDANCE_ARK_BUILTIN_PROXY_URL = 'http://127.0.0.1:9530';

/** 走内置 9530 代理的方舟官款模型 id（与 api.constants 默认配置一致） */
export const VOLC_ARK_BUILTIN_MODEL_IDS = new Set([
    'doubao-seed-2-0-pro-260215',
    'seedream-4.5',
    'seedream-4.0',
    'seedream-5.0-pro',
    'seedream-5.0-flash',
    'seedream-5.0-lite',
    'seedance-1.5-pro',
    'seedance-1-0-pro',
    'seedance-1-0-pro-fast',
    'seedance-2-0-260128',
    'seedance-2-0-fast-260128',
    'seedance-2-0-mini-260615',
    'seedance-2-5-260628',
]);

function normalizeBaseUrl(url: string): string {
    return (url || '').trim().replace(/\/+$/, '');
}

export function isVolcArkOfficialBuiltinModel(modelId: string | undefined): boolean {
    return !!modelId && VOLC_ARK_BUILTIN_MODEL_IDS.has(modelId);
}

export function isSeedanceArkBuiltinProxyUrl(url: string): boolean {
    return /^https?:\/\/(?:127\.0\.0\.1|localhost):9530(?:[/?#]|$)/i.test(normalizeBaseUrl(url));
}

export function isSeedanceArkOfficialUrl(url: string): boolean {
    const u = normalizeBaseUrl(url).toLowerCase();
    return !u || /^https?:\/\/ark\.cn-beijing\.volces\.com(?::\d+)?(?:[/?#]|$)/i.test(u);
}

/** 设置页展示 / 默认保存的官方地址 */
export function getSeedanceArkConfiguredUrl(stored: string): string {
    const u = normalizeBaseUrl(stored);
    if (!u || isSeedanceArkBuiltinProxyUrl(u)) {
        return SEEDANCE_ARK_OFFICIAL_URL;
    }
    return u;
}

/**
 * 实际请求的 baseUrl。
 * 配置为官方地址时，Electron 自动走内置 9530 代理完成 CORS 绕过。
 */
export function resolveSeedanceArkRequestBaseUrl(configuredUrl: string): string {
    const configured = normalizeBaseUrl(configuredUrl);
    const effective = getSeedanceArkConfiguredUrl(configured);

    if (isSeedanceArkOfficialUrl(effective)) {
        return SEEDANCE_ARK_BUILTIN_PROXY_URL;
    }

    if (isSeedanceArkBuiltinProxyUrl(configured)) {
        return SEEDANCE_ARK_BUILTIN_PROXY_URL;
    }

    return effective;
}

/** 探测本机 9530 方舟代理是否已就绪（Tauri / Electron 通用） */
async function probeSeedanceArkBuiltinProxy(retries = 6): Promise<boolean> {
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await fetch(`${SEEDANCE_ARK_BUILTIN_PROXY_URL}/health`, { method: 'GET' });
            if (!res.ok) continue;
            const data = (await res.json().catch(() => null)) as { status?: string; message?: string } | null;
            if (data?.status === 'ok' && String(data.message || '').includes('方舟代理')) {
                return true;
            }
        } catch {
            /* 代理可能仍在启动 */
        }
        if (attempt < retries) {
            await new Promise((r) => setTimeout(r, 400 + attempt * 300));
        }
    }
    return false;
}

/**
 * 桌面版：确保内置 9530 方舟代理已启动。
 * - Electron：主进程 IPC 拉起（主进程热更新无效时需先重启 Electron）
 * - Tauri：第一次使用方舟功能时通过 invoke 拉起，再轮询 /health
 */
export async function ensureBuiltinArkProxy(): Promise<{ jimeng?: boolean; seedance?: boolean } | null> {
    if (typeof window === 'undefined') return null;

    const ensureElectron = (
        window as unknown as {
            __LINGO_ELECTRON_ENSURE_BUILTIN_PROXIES__?: (kind?: 'jimeng' | 'seedance') => Promise<{ jimeng?: boolean; seedance?: boolean }>;
        }
    ).__LINGO_ELECTRON_ENSURE_BUILTIN_PROXIES__;
    if (typeof ensureElectron === 'function') {
        try {
            return await ensureElectron('seedance');
        } catch (e) {
            console.warn('[seedanceArkUrl] ensureBuiltinArkProxy (Electron) failed:', e);
            return null;
        }
    }

    const isTauri =
        '__TAURI__' in window ||
        Boolean(
            (window as unknown as { __TAURI_INTERNALS__?: { invoke?: unknown } }).__TAURI_INTERNALS__?.invoke,
        );
    if (isTauri) {
        try {
            const { invoke } = await import('@tauri-apps/api/core');
            await invoke('ensure_seedance_ark_proxy');
        } catch (e) {
            console.warn('[seedanceArkUrl] ensure_seedance_ark_proxy failed:', e);
            return { seedance: false };
        }
        const ok = await probeSeedanceArkBuiltinProxy();
        return { seedance: ok };
    }

    return null;
}

/** 按模型 id 解析实际请求 baseUrl（非方舟官款原样返回） */
export function resolveModelRequestBaseUrl(modelId: string | undefined, configuredUrl: string): string {
    if (isRunwareModel(modelId)) return resolveRunwareBaseUrl(configuredUrl);
    if (isReplicateModel(modelId)) return KLING_45_REPLICATE.url;
    if (isRunningHubModel(modelId)) return resolveRunningHubBaseUrl(modelId);
    const normalized = normalizeBaseUrl(configuredUrl);
    if (modelId && isVolcArkOfficialBuiltinModel(modelId)) {
        return resolveSeedanceArkRequestBaseUrl(normalized);
    }
    return normalized;
}
