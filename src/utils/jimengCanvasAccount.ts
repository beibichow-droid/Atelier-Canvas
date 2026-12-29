import { ensureJimengCliProxy, JIMENG_CLI_BUILTIN_PROXY_URL } from './jimengCliUrl';

export interface JimengCanvasAccountResult {
    userId?: number;
    displayName?: string;
    availableCredits?: string;
    credits?: { available: string; details?: Array<{ available: string; expiresAt: string }> };
    vipLevelStartsAt?: string;
    vipLevelExpiresAt?: string;
    isVip?: boolean;
    vipLevel?: string;
    version?: string;
    status?: string;
    loggedIn?: boolean;
    state?: { loggedIn?: boolean };
    challenge?: { deviceCode: string; verificationUri: string; verificationUriComplete?: string };
}

export const JIMENG_CANVAS_ACCOUNT_CHANGED = 'atelier:jimeng-canvas-account-changed';
let verifiedAccount: JimengCanvasAccountResult | undefined;
let accountRevision = 0;
let statusRequest: Promise<JimengCanvasAccountResult> | undefined;

export function getJimengCanvasAccountSnapshot() { return verifiedAccount; }

function publishAccount(account?: JimengCanvasAccountResult) {
    verifiedAccount = account;
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(JIMENG_CANVAS_ACCOUNT_CHANGED));
}

export function requestJimengCanvasAccount(
    action: 'status' | 'version' | 'login' | 'relogin' | 'wait' | 'logout', deviceCode?: string,
): Promise<JimengCanvasAccountResult> {
    if (action === 'status' && statusRequest) return statusRequest;
    if (action === 'logout' || action === 'relogin' || action === 'login') {
        accountRevision++;
        statusRequest = undefined;
        publishAccount();
    }
    const revision = accountRevision;
    const request = fetchJimengCanvasAccount(action, deviceCode).then(result => {
        if (action === 'status' && revision === accountRevision) publishAccount(result);
        return result;
    }).catch(error => {
        if (action === 'status' && revision === accountRevision) publishAccount();
        throw error;
    }).finally(() => { if (statusRequest === request) statusRequest = undefined; });
    if (action === 'status') statusRequest = request;
    return request;
}

async function fetchJimengCanvasAccount(
    action: 'status' | 'version' | 'login' | 'relogin' | 'wait' | 'logout', deviceCode?: string,
): Promise<JimengCanvasAccountResult> {
    await ensureJimengCliProxy();
    const response = await fetch(`${JIMENG_CLI_BUILTIN_PROXY_URL}/api/jimeng/canvas/auth/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_code: deviceCode }), signal: AbortSignal.timeout(35000),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.detail || result.error || '即梦画布账号查询失败');
    if (action === 'status' && !(typeof result.userId === 'number' && result.userId > 0)) {
        throw new Error('即梦画布未返回有效账号，请重新完成授权');
    }
    return result;
}
