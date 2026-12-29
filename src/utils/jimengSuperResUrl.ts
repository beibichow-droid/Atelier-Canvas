import { isElectronNativeShell } from './tauriProxy';

/** 火山引擎 Visual 官方接口域名 */
export const JIMENG_SUPER_RES_OFFICIAL_URL = 'https://visual.volcengineapi.com';

/** Electron 内置即梦智能超清代理（用户无需手动配置） */
export const JIMENG_SUPER_RES_BUILTIN_PROXY_URL = 'http://127.0.0.1:9529';

function normalizeBaseUrl(url: string): string {
    return (url || '').trim().replace(/\/+$/, '');
}

export function isJimengSuperResBuiltinProxyUrl(url: string): boolean {
    const u = normalizeBaseUrl(url).toLowerCase();
    return (
        u === JIMENG_SUPER_RES_BUILTIN_PROXY_URL.toLowerCase() ||
        u.includes('127.0.0.1:9529') ||
        u.includes('localhost:9529')
    );
}

export function isJimengSuperResOfficialUrl(url: string): boolean {
    const u = normalizeBaseUrl(url).toLowerCase();
    return !u || u.includes('visual.volcengineapi.com');
}

/** 设置页展示 / 默认保存的官方地址 */
export function getJimengSuperResConfiguredUrl(stored: string): string {
    const u = normalizeBaseUrl(stored);
    if (!u || isJimengSuperResBuiltinProxyUrl(u)) {
        return JIMENG_SUPER_RES_OFFICIAL_URL;
    }
    return u;
}

/**
 * 实际请求的 baseUrl。
 * 配置为官方地址时，Electron 自动走内置 9529 代理完成签名与 CORS 绕过。
 */
export function resolveJimengSuperResRequestBaseUrl(configuredUrl: string): string {
    const configured = normalizeBaseUrl(configuredUrl);
    const effective = getJimengSuperResConfiguredUrl(configured);

    if (isJimengSuperResOfficialUrl(effective)) {
        return JIMENG_SUPER_RES_BUILTIN_PROXY_URL;
    }

    if (isJimengSuperResBuiltinProxyUrl(configured)) {
        return JIMENG_SUPER_RES_BUILTIN_PROXY_URL;
    }

    return effective;
}

/** 工具 API Key 未填时回退全局 API Key */
export function resolveJimengSuperResEffectiveApiKey(toolKey: string, globalKey = ''): string {
    return (toolKey || globalKey || '').trim();
}

/** 校验火山访问控制 AK:SK 格式；通过返回 null */
export function validateJimengSuperResApiKeyFormat(apiKey: string): string | null {
    const raw = (apiKey || '').trim().replace(/[\r\n]/g, '');
    if (!raw) {
        return '请先填写 API KEY（本工具或全局，格式 AccessKeyId:SecretAccessKey）';
    }
    const colon = raw.indexOf(':');
    if (colon <= 0) {
        return 'API KEY 需为火山「访问控制」AK:SK（英文冒号连接），不能填第三方中转 Key 或方舟 API Key';
    }
    const ak = raw.slice(0, colon).trim();
    const sk = raw.slice(colon + 1).trim();
    if (!ak || !sk) {
        return 'AccessKeyId 与 SecretAccessKey 均不能为空';
    }
    if (!/^AK[A-Z0-9]/i.test(ak)) {
        return 'AccessKeyId 通常以 AKLT / AKTP 开头，请确认复制的是火山「访问控制 → API 密钥」中的完整 Access Key ID';
    }
    if (ak.length < 40) {
        return `AccessKeyId 过短（当前 ${ak.length} 字符），请完整复制火山控制台显示的 Access Key ID`;
    }
    if (sk.length < 30) {
        return `Secret Access Key 过短（当前 ${sk.length} 字符）。火山 SK 创建时只显示一次且通常 40 字符以上，请到控制台重新创建密钥并立即完整复制粘贴`;
    }
    return null;
}

export function parseVolcengineAuthErrorMessage(data: Record<string, unknown>, status: number): string | null {
    const meta = data.ResponseMetadata as { Error?: { Code?: string; Message?: string } } | undefined;
    const code = meta?.Error?.Code || '';
    const msg = meta?.Error?.Message || (typeof data.message === 'string' ? data.message : '');
    if (code === 'InvalidAccessKey' || /invalidaccesskey/i.test(code)) {
        return '火山返回 InvalidAccessKey：Access Key ID 或 Secret Access Key 不正确，或复制不完整（Secret 创建时只显示一次，需重新创建）';
    }
    if (code === 'SignatureDoesNotMatch' || /signaturedoesnotmatch/i.test(code)) {
        return '火山返回 SignatureDoesNotMatch：Secret Access Key 与 Access Key ID 不匹配，请重新创建 AK/SK 并完整复制';
    }
    if (status === 401 || code === 'Unauthorized' || /unauthorized/i.test(msg)) {
        return '火山返回 401 未授权：AK/SK 无效、已禁用，或账号未开通视觉智能（即梦）服务';
    }
    return msg ? `火山接口错误：${msg}` : null;
}

const JIMENG_SUPER_RES_REQ_KEY = 'jimeng_i2i_seed3_tilesr_cvtob';
/** 1×1 PNG，用于鉴权探测（不触发真实超清任务） */
const JIMENG_SUPER_RES_PROBE_PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9o5lH0QAAAAASUVORK5CYII=';

function isJimengSuperResUnauthorized(status: number, data: Record<string, unknown>): boolean {
    const meta = data.ResponseMetadata as { Error?: { Code?: string; Message?: string } } | undefined;
    const msg = String(data.message || meta?.Error?.Message || '');
    return status === 401 || meta?.Error?.Code === 'Unauthorized' || /unauthorized/i.test(msg);
}

/**
 * 测试即梦智能超清：代理可达 + AK/SK 鉴权（向火山发起最小 submit 探测）。
 */
export async function testJimengSuperResConnection(
    configuredUrl: string,
    apiKey: string,
): Promise<{ success: boolean; message?: string }> {
    const formatError = validateJimengSuperResApiKeyFormat(apiKey);
    if (formatError) {
        return { success: false, message: formatError };
    }

    const proxyReady = await ensureBuiltinJimengSuperResProxy();
    if (!proxyReady) {
        return {
            success: false,
            message: '内置即梦代理（127.0.0.1:9529）未响应，请完全退出桌面版后重新启动',
        };
    }

    const baseUrl = resolveJimengSuperResRequestBaseUrl(configuredUrl || '');
    try {
        const healthRes = await fetch(`${baseUrl}/health`, { method: 'GET' });
        if (!healthRes.ok) {
            return { success: false, message: `本地代理不可达 (${healthRes.status})` };
        }
        const healthData = (await healthRes.json().catch(() => null)) as { status?: string } | null;
        if (healthData?.status !== 'ok') {
            return { success: false, message: '本地代理健康检查异常' };
        }
    } catch (e) {
        const msg = e instanceof Error ? e.message : '连接失败';
        return { success: false, message: msg };
    }

    try {
        const submitRes = await fetch(`${baseUrl}/jimeng/visual/super-resolution/submit`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey.trim()}`,
            },
            body: JSON.stringify({
                req_key: JIMENG_SUPER_RES_REQ_KEY,
                binary_data_base64: [JIMENG_SUPER_RES_PROBE_PNG_BASE64],
                resolution: '4k',
                scale: 50,
            }),
        });
        const submitData = (await submitRes.json().catch(() => ({}))) as Record<string, unknown> & {
            code?: number;
            data?: { task_id?: string };
            message?: string;
        };

        if (isJimengSuperResUnauthorized(submitRes.status, submitData)) {
            const detail = parseVolcengineAuthErrorMessage(submitData, submitRes.status);
            return {
                success: false,
                message: detail || 'AK/SK 鉴权失败：请使用火山控制台「访问控制 → API 密钥」的 AccessKeyId:SecretAccessKey，并确认账号已开通视觉智能服务',
            };
        }

        if (submitData.code === 10000 && submitData.data?.task_id) {
            return { success: true, message: '代理可达，AK/SK 鉴权通过' };
        }

        // 非 401：签名已被火山接受，多为参数/配额类错误，视为鉴权通过
        if (!isJimengSuperResUnauthorized(submitRes.status, submitData)) {
            return {
                success: true,
                message: '代理可达，AK/SK 鉴权通过（接口已响应，非鉴权错误）',
            };
        }

        return {
            success: false,
            message: submitData.message || submitRes.statusText || '鉴权探测失败',
        };
    } catch (e) {
        const msg = e instanceof Error ? e.message : '鉴权探测失败';
        return { success: false, message: msg };
    }
}

/** 探测本机 9529 即梦智能超清代理是否已就绪 */
async function probeJimengSuperResBuiltinProxy(retries = 6): Promise<boolean> {
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const res = await fetch(`${JIMENG_SUPER_RES_BUILTIN_PROXY_URL}/health`, { method: 'GET' });
            if (!res.ok) continue;
            const data = (await res.json().catch(() => null)) as { status?: string; message?: string } | null;
            if (data?.status === 'ok' && String(data.message || '').includes('即梦智能超清')) {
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
 * 桌面版：确保内置 9529 即梦智能超清代理已启动。
 * - Electron：主进程 IPC 拉起
 * - Tauri：第一次使用智能超清时通过 invoke 拉起，再轮询 /health
 */
export async function ensureBuiltinJimengSuperResProxy(): Promise<boolean> {
    if (typeof window === 'undefined') return false;

    const ensureElectron = (
        window as unknown as {
            __LINGO_ELECTRON_ENSURE_BUILTIN_PROXIES__?: (kind?: 'jimeng' | 'seedance') => Promise<{ jimeng?: boolean; seedance?: boolean }>;
        }
    ).__LINGO_ELECTRON_ENSURE_BUILTIN_PROXIES__;
    if (typeof ensureElectron === 'function') {
        try {
            const r = await ensureElectron('jimeng');
            return Boolean(r?.jimeng);
        } catch (e) {
            console.warn('[jimengSuperResUrl] ensureBuiltinJimengSuperResProxy (Electron) failed:', e);
            return false;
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
            await invoke('ensure_jimeng_super_res_proxy');
        } catch (e) {
            console.warn('[jimengSuperResUrl] ensure_jimeng_super_res_proxy failed:', e);
            return false;
        }
        return probeJimengSuperResBuiltinProxy();
    }

    return false;
}
