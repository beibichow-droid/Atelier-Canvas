import { loadOpenAiWebsiteBilling, scheduleOpenAiWebsiteBilling } from './openAiWebsiteBilling';

export const OPENAI_BILLING_URL = 'https://platform.openai.com/settings/organization/billing/overview';
export const OPENAI_ADMIN_KEYS_URL = 'https://platform.openai.com/settings/organization/admin-keys';
export const OPENAI_BILLING_CHANGED_EVENT = 'qiaodoumayi-openai-billing-changed';
const STORAGE_KEY = 'qiaodoumayi_openai_billing_v1';
const ADMIN_KEY_STORAGE_KEY = 'qiaodoumayi_openai_billing_admin_key';

export function loadOpenAiBillingAdminKey(): string {
    try { return localStorage.getItem(ADMIN_KEY_STORAGE_KEY) || ''; } catch { return ''; }
}

export function saveOpenAiBillingAdminKey(key: string): void {
    if (key.trim()) localStorage.setItem(ADMIN_KEY_STORAGE_KEY, key.trim());
    else localStorage.removeItem(ADMIN_KEY_STORAGE_KEY);
    refreshError = '';
}

export interface OpenAiBillingRecord {
    balance: number;
    expiresOn: string;
    organizationId: string;
    recordedAt: number;
    spent: number | null;
    checkedAt: number | null;
    refreshesRemaining?: number;
    refreshAfter?: number;
}

export function createOpenAiBillingRecord(balance: string, expiresOn: string, organizationId: string, now = Date.now()): OpenAiBillingRecord {
    if (!balance.trim() || !Number.isFinite(Number(balance)) || Number(balance) < 0) throw new Error('请输入有效的美元余额。');
    const expiry = new Date(`${expiresOn}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || !Number.isFinite(expiry.getTime()) || expiry.toISOString().slice(0, 10) !== expiresOn) throw new Error('请选择有效的到期日期。');
    if (new Date(`${expiresOn}T00:00:00`).getTime() <= now) throw new Error('到期日已到，请先核对官方账单。');
    const org = organizationId.trim();
    if (org && !/^org-[a-zA-Z0-9_-]+$/.test(org)) throw new Error('组织 ID 应以 org- 开头。');
    return { balance: Number(balance), expiresOn, organizationId: org, recordedAt: now, spent: null, checkedAt: null };
}

export function loadOpenAiBillingRecord(): OpenAiBillingRecord | null {
    try {
        const record = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (!record || !Number.isFinite(record.balance) || record.balance < 0 || !Number.isFinite(record.recordedAt)
            || typeof record.expiresOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.expiresOn)
            || !Number.isFinite(new Date(`${record.expiresOn}T00:00:00`).getTime()) || typeof record.organizationId !== 'string'
            || (record.spent !== null && !Number.isFinite(record.spent)) || (record.checkedAt !== null && !Number.isFinite(record.checkedAt))
            || (record.refreshesRemaining !== undefined && (!Number.isInteger(record.refreshesRemaining) || record.refreshesRemaining < 0 || record.refreshesRemaining > 3))
            || (record.refreshAfter !== undefined && !Number.isFinite(record.refreshAfter))) return null;
        return record;
    } catch { return null; }
}

export function saveOpenAiBillingRecord(record: OpenAiBillingRecord | null): void {
    if (record) localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    else localStorage.removeItem(STORAGE_KEY);
    refreshError = '';
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPENAI_BILLING_CHANGED_EVENT));
}

export function openAiEstimatedBalance(record: OpenAiBillingRecord, now = Date.now()): number | null {
    // A date alone cannot establish the grant's exact expiry time. Stop estimating on that date.
    if (now >= new Date(`${record.expiresOn}T00:00:00`).getTime() || record.spent === null) return null;
    return Math.max(0, record.balance - Math.max(0, record.spent));
}

export async function fetchOpenAiCosts(adminKey: string, organizationId: string, startMs: number, endMs = Date.now(), signal?: AbortSignal): Promise<number> {
    if (!adminKey.trim()) throw new Error('请填写单独的 Admin API Key，普通模型 Key 不适用于消费查询。');
    if (!/^org-[a-zA-Z0-9_-]+$/.test(organizationId)) throw new Error('请先填写赠金所属的组织 ID 并重新记录余额。');
    const start = Math.floor(startMs / 1000), end = Math.floor(endMs / 1000);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end <= start) throw new Error('请稍后再刷新消费。');
    const { fetchWithTauriProxy } = await import('./tauriProxy');
    let total = 0, page = '';
    const seen = new Set<string>();
    do {
        const params = new URLSearchParams({ start_time: String(start), end_time: String(end), bucket_width: '1d', limit: '180' });
        if (page) params.set('page', page);
        const response = await fetchWithTauriProxy(`https://api.openai.com/v1/organization/costs?${params}`, {
            method: 'GET', headers: { Authorization: `Bearer ${adminKey.trim()}`, 'OpenAI-Organization': organizationId }, signal,
        });
        if (!response.ok) {
            const payload = await response.json().catch(() => null);
            // Authentication errors can echo credentials. Never show an unredacted key.
            const detail = String(payload?.error?.message || '').split(adminKey.trim()).join('[已隐藏]')
                .replace(/\bsk-[A-Za-z0-9_*-]+/g, '[已隐藏]').slice(0, 400);
            const hint = response.status === 401
                ? 'Key 鉴权失败，请确认使用 Organization → Admin keys 创建的有效密钥。'
                : response.status === 403
                    ? '消费查询未获授权，请检查 Admin Key 的组织归属及消费读取权限。'
                    : '消费查询失败，请稍后重试。';
            throw new Error(`OpenAI（HTTP ${response.status}）：${hint}${detail ? ` 官方返回：${detail}` : ''}`);
        }
        const data = await response.json();
        if (!Array.isArray(data?.data) || typeof data.has_more !== 'boolean') throw new Error('OpenAI 消费数据不完整，未更新额度。');
        for (const bucket of data.data) {
            if (!Array.isArray(bucket?.results)) throw new Error('OpenAI 消费数据不完整，未更新额度。');
            for (const result of bucket.results) {
                if (result?.amount?.currency !== 'usd' || !Number.isFinite(result.amount.value)) throw new Error('OpenAI 未返回有效的美元消费金额，未更新额度。');
                total += result.amount.value;
            }
        }
        page = data.has_more ? data.next_page : '';
        if (data.has_more && (typeof page !== 'string' || !page || seen.has(page))) throw new Error('OpenAI 消费分页不完整，未更新额度。');
        seen.add(page);
    } while (page);
    if (!Number.isFinite(total)) throw new Error('OpenAI 消费金额无效，未更新额度。');
    return total;
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let refreshing = false;
let lastAttemptAt = 0;
let refreshError = '';
export const getOpenAiBillingRefreshError = () => refreshError;

/** Persist a bounded settlement window: Costs may lag behind a completed model task. */
export function scheduleOpenAiBillingRefresh(): void {
    const record = loadOpenAiBillingRecord();
    if (!record?.organizationId || !loadOpenAiBillingAdminKey()
        || Date.now() >= new Date(`${record.expiresOn}T00:00:00`).getTime()) return;
    saveOpenAiBillingRecord({ ...record, refreshesRemaining: 3,
        refreshAfter: Math.max(Date.now() + 30000, record.refreshAfter || 0, (record.checkedAt || 0) + 300000, lastAttemptAt + 300000) });
    resumeOpenAiBillingRefresh();
}

/** Resume saved work; entering the canvas may also reconcile one stale balance. No perpetual idle polling. */
export function resumeOpenAiBillingRefresh(checkStale = false): void {
    let record = loadOpenAiBillingRecord();
    if (refreshTimer || refreshing || !record?.organizationId || !loadOpenAiBillingAdminKey()
        || Date.now() >= new Date(`${record.expiresOn}T00:00:00`).getTime()) return;
    if (!record.refreshesRemaining) {
        if (!checkStale || Date.now() < Math.max((record.checkedAt || 0) + 300000, record.refreshAfter || 0, lastAttemptAt + 300000)) return;
        record = { ...record, refreshesRemaining: 1, refreshAfter: Date.now() + 30000 };
        saveOpenAiBillingRecord(record);
    }
    const delay = Math.max(0, (record.refreshAfter || 0) - Date.now(), (record.checkedAt || 0) + 300000 - Date.now(), lastAttemptAt + 300000 - Date.now());
    refreshTimer = setTimeout(async () => {
        refreshTimer = null;
        const current = loadOpenAiBillingRecord(), key = loadOpenAiBillingAdminKey();
        if (!current?.organizationId || !current.refreshesRemaining || !key || Date.now() >= new Date(`${current.expiresOn}T00:00:00`).getTime()) return;
        if (Date.now() < Math.max(current.refreshAfter || 0, (current.checkedAt || 0) + 300000)) { resumeOpenAiBillingRefresh(); return; }
        const checkedAt = Date.now();
        lastAttemptAt = checkedAt;
        refreshing = true;
        // Consume the attempt before sending so restarting cannot reset the rate limit.
        saveOpenAiBillingRecord({ ...current, refreshesRemaining: current.refreshesRemaining - 1, refreshAfter: checkedAt + 300000 });
        const stillCurrent = () => {
            const latest = loadOpenAiBillingRecord();
            return latest?.recordedAt === current.recordedAt && latest.organizationId === current.organizationId
                && latest.checkedAt === current.checkedAt && loadOpenAiBillingAdminKey() === key;
        };
        try {
            const spent = await fetchOpenAiCosts(key, current.organizationId, current.recordedAt, checkedAt);
            if (stillCurrent()) { refreshError = ''; saveOpenAiBillingRecord({ ...loadOpenAiBillingRecord()!, spent, checkedAt }); }
        } catch (error) {
            if (stillCurrent()) {
                refreshError = error instanceof Error ? error.message : 'OpenAI 消费自动刷新失败。';
                if (typeof window !== 'undefined') window.dispatchEvent(new Event(OPENAI_BILLING_CHANGED_EVENT));
            }
        } finally { refreshing = false; resumeOpenAiBillingRefresh(); }
    }, delay);
}

/** Observe completion without buffering or changing the model response bytes. */
export function trackOpenAiBillingResponse(url: string, options: RequestInit, response: Response): Response {
    if ((options.method || 'GET').toUpperCase() !== 'POST' || !response.ok || !response.body) return response;
    let target: URL;
    try { target = new URL(url); } catch { return response; }
    if (target.origin !== 'https://api.openai.com' || !/^\/v1\/(responses|chat\/completions|images\/(generations|edits))\/?$/.test(target.pathname)
        || !loadOpenAiWebsiteBilling().enabled) return response;
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) { controller.enqueue(chunk); },
        flush() { scheduleOpenAiWebsiteBilling(); },
    }));
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
