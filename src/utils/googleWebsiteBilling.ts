import { invoke } from '@tauri-apps/api/core';
import { isGoogleOfficialUrl } from '../config/googleOfficialModels';
import { isTauriEnvironment } from './tauriProxy';

export const GOOGLE_WEBSITE_BILLING_EVENT = 'qiaodoumayi-google-website-billing-changed';
export const GOOGLE_CLOUD_BILLING_HOME = 'https://console.cloud.google.com/billing';
export const GOOGLE_AI_STUDIO_KEYS_URL = 'https://aistudio.google.com/api-keys';

const STORAGE_KEY = 'qiaodoumayi_google_website_billing_v1';
const INTERVAL = 300000;
const MANUAL_COOLDOWN = 30000;
const MANUAL_FAILURE_DEBOUNCE = 3000;
const BILLING_ACCOUNT_RE = /^[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/;

export interface GoogleCreditItem {
    name: string;
    remaining: number;
    original: number | null;
    creditId: string | null;
}

export interface GoogleWebsiteBalance {
    balance: number;
    originalTotal: number | null;
    currency: string;
    billingAccountId: string;
    credits: GoogleCreditItem[];
    source?: 'extension' | 'csv';
    checkedAt: number;
}

export interface GoogleBillingBridgeStatus {
    hasToken: boolean;
    connected: boolean;
    lastSeenAgoSec: number | null;
    extensionDirectory: string;
}

export interface GoogleWebsiteBillingState {
    enabled: boolean;
    billingAccountId: string;
    snapshot: GoogleWebsiteBalance | null;
    lastAttemptAt: number;
    remaining: number;
    dueAt: number;
    error: string;
}

const empty = (): GoogleWebsiteBillingState => ({
    enabled: false,
    billingAccountId: '',
    snapshot: null,
    lastAttemptAt: 0,
    remaining: 0,
    dueAt: 0,
    error: '',
});

export function extractGoogleBillingAccountId(raw: string | null | undefined): string {
    const text = String(raw || '').trim();
    if (!text) return '';
    const fromUrl = text.match(/\/billing\/([A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6})\b/i);
    const candidate = (fromUrl ? fromUrl[1] : text).trim().toUpperCase();
    return BILLING_ACCOUNT_RE.test(candidate) ? candidate : '';
}

export function googleCreditsPageUrl(rawAccountId?: string | null): string {
    const id = extractGoogleBillingAccountId(rawAccountId);
    return id ? `${GOOGLE_CLOUD_BILLING_HOME}/${id}/credits/all` : GOOGLE_CLOUD_BILLING_HOME;
}

export function formatGoogleCreditAmount(balance: number, currency = '$'): string {
    const cur = String(currency || '$').trim() || '$';
    const num = Number.isFinite(balance) ? balance : 0;
    return `${cur}${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function validCreditItem(item: unknown): item is GoogleCreditItem {
    if (!item || typeof item !== 'object') return false;
    const c = item as GoogleCreditItem;
    return (
        typeof c.name === 'string' &&
        Number.isFinite(c.remaining) &&
        c.remaining >= 0 &&
        (c.original === null || c.original === undefined || (Number.isFinite(c.original) && c.original >= 0))
    );
}

function validSnapshot(value: unknown): value is GoogleWebsiteBalance {
    if (!value || typeof value !== 'object') return false;
    const v = value as GoogleWebsiteBalance;
    return (
        Number.isFinite(v.balance) &&
        v.balance >= 0 &&
        (v.originalTotal === null || v.originalTotal === undefined || (Number.isFinite(v.originalTotal) && v.originalTotal >= 0)) &&
        typeof v.currency === 'string' &&
        typeof v.billingAccountId === 'string' &&
        (!v.billingAccountId || BILLING_ACCOUNT_RE.test(v.billingAccountId)) &&
        Array.isArray(v.credits) &&
        v.credits.every(validCreditItem) &&
        Number.isFinite(v.checkedAt) &&
        v.checkedAt > 0
    );
}

export function loadGoogleWebsiteBilling(): GoogleWebsiteBillingState {
    try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (
            !value ||
            typeof value.enabled !== 'boolean' ||
            typeof value.billingAccountId !== 'string' ||
            !Number.isFinite(value.lastAttemptAt) ||
            !Number.isFinite(value.dueAt) ||
            !Number.isInteger(value.remaining) ||
            value.remaining < 0 ||
            value.remaining > 2 ||
            typeof value.error !== 'string' ||
            (value.snapshot !== null && !validSnapshot(value.snapshot))
        ) {
            return empty();
        }
        return value;
    } catch {
        return empty();
    }
}

function save(state: GoogleWebsiteBillingState): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        /* ignore */
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(GOOGLE_WEBSITE_BILLING_EVENT));
    }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let revision = 0;
let pushListenerBound = false;
export const isGoogleWebsiteBillingBusy = () => inFlight !== null;

function normalizeAndValidateAccountInput(raw: string): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    const id = extractGoogleBillingAccountId(trimmed);
    if (!id) {
        throw new Error('结算账号 ID 格式无效，请填写形如 01128C-A8A803-E981CD 的 ID，或直接粘贴 Google Cloud 赠金页完整网址。');
    }
    return id;
}

function activate(rawAccountId: string): string {
    const accountId = normalizeAndValidateAccountInput(rawAccountId);
    const state = loadGoogleWebsiteBilling();
    if (state.billingAccountId !== accountId) {
        revision++;
        if (timer) clearTimeout(timer);
        timer = null;
        save({ ...state, enabled: true, billingAccountId: accountId, error: '' });
    } else {
        save({ ...state, enabled: true, error: '' });
    }
    return accountId;
}

export async function getGoogleBillingBridgeStatus(): Promise<GoogleBillingBridgeStatus | null> {
    if (!isTauriEnvironment()) return null;
    try {
        return await invoke<GoogleBillingBridgeStatus>('google_billing_status');
    } catch {
        return null;
    }
}

export function applyPushedGoogleWebsiteBilling(snapshot: GoogleWebsiteBalance): void {
    if (!validSnapshot(snapshot)) return;
    const state = loadGoogleWebsiteBilling();
    if (state.billingAccountId && snapshot.billingAccountId && snapshot.billingAccountId !== state.billingAccountId) {
        save({ ...state, enabled: true, error: '当前浏览器打开的 Google Cloud 结算账号与画布配置不一致，赠金余额未更新。' });
        return;
    }
    save({
        ...state,
        enabled: true,
        snapshot,
        billingAccountId: snapshot.billingAccountId || state.billingAccountId,
        lastAttemptAt: Date.now(),
        error: '',
    });
}

export function ensureGoogleBillingPushListener(): void {
    if (pushListenerBound || !isTauriEnvironment()) return;
    pushListenerBound = true;
    void import('@tauri-apps/api/event')
        .then(({ listen }) =>
            listen<GoogleWebsiteBalance>('google-billing-snapshot', (event) => {
                applyPushedGoogleWebsiteBilling(event.payload);
            }),
        )
        .catch(() => {
            pushListenerBound = false;
        });
}

export async function openGoogleBillingLogin(rawAccountId = ''): Promise<void> {
    const accountId = activate(rawAccountId);
    if (isTauriEnvironment()) {
        try {
            await invoke('google_billing_login', { billingAccountId: accountId || null });
            return;
        } catch {
            /* fallback to window.open */
        }
    }
    window.open(googleCreditsPageUrl(accountId), '_blank', 'noopener,noreferrer');
}

export async function prepareGoogleBalanceExtension(rawAccountId = ''): Promise<string> {
    const accountId = normalizeAndValidateAccountInput(rawAccountId);
    const result = await invoke<{ directory: string; token: string }>('google_billing_extension_setup');
    await navigator.clipboard.writeText(result.token);
    activate(accountId);
    await invoke('open_folder_in_explorer', { path: result.directory });
    return result.directory;
}

export async function disconnectGoogleWebsiteBilling(): Promise<void> {
    revision++;
    if (timer) clearTimeout(timer);
    timer = null;
    save({ ...loadGoogleWebsiteBilling(), enabled: false, remaining: 0 });
    if (isTauriEnvironment()) {
        try {
            await invoke('google_billing_logout');
        } catch {
            /* ignore if older backend */
        }
    }
    save(empty());
}

export function syncGoogleWebsiteBilling(manual = true, accountIdOverride?: string): Promise<void> {
    if (inFlight) return inFlight;
    if (manual && accountIdOverride !== undefined) {
        try {
            activate(accountIdOverride);
        } catch (error) {
            return Promise.reject(error);
        }
    }
    const state = loadGoogleWebsiteBilling();
    if (!state.enabled && !manual) return Promise.reject(new Error('请先连接 Google 赠金同步扩展。'));
    const wait = (manual ? MANUAL_COOLDOWN : INTERVAL) - (Date.now() - state.lastAttemptAt);
    if (wait > 0) return Promise.reject(new Error(`刚刚已同步，请在 ${Math.ceil(wait / 1000)} 秒后重试。`));

    const currentRevision = revision;
    const startedAt = Date.now();
    save({
        ...state,
        enabled: true,
        lastAttemptAt: startedAt,
        error: '',
        remaining: manual ? 0 : Math.max(0, state.remaining - 1),
        dueAt: startedAt + INTERVAL,
    });

    inFlight = (async () => {
        try {
            const snapshot = await invoke<GoogleWebsiteBalance>('google_billing_sync', {
                billingAccountId: state.billingAccountId,
                manual,
            });
            if (!validSnapshot(snapshot)) throw new Error('Google Cloud 未返回有效赠金余额，已保留上次记录。');
            if (state.billingAccountId && snapshot.billingAccountId && snapshot.billingAccountId !== state.billingAccountId) {
                throw new Error('当前浏览器打开的 Google Cloud 结算账号与画布配置不一致，赠金余额未更新。');
            }
            if (currentRevision !== revision) return;
            save({
                ...loadGoogleWebsiteBilling(),
                enabled: true,
                snapshot,
                billingAccountId: snapshot.billingAccountId || state.billingAccountId,
                error: '',
            });
        } catch (error) {
            if (currentRevision === revision) {
                const latest = loadGoogleWebsiteBilling();
                const nextLastAttemptAt = manual
                    ? Math.max(0, Date.now() - (MANUAL_COOLDOWN - MANUAL_FAILURE_DEBOUNCE))
                    : latest.lastAttemptAt;
                save({
                    ...latest,
                    lastAttemptAt: nextLastAttemptAt,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            throw error;
        } finally {
            inFlight = null;
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event(GOOGLE_WEBSITE_BILLING_EVENT));
            }
            resumeGoogleWebsiteBilling();
        }
    })();

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(GOOGLE_WEBSITE_BILLING_EVENT));
    }
    return inFlight;
}

export function scheduleGoogleWebsiteBilling(): void {
    const state = loadGoogleWebsiteBilling();
    if (!state.enabled) return;
    save({
        ...state,
        remaining: 2,
        dueAt: Math.max(Date.now() + 30000, state.lastAttemptAt + INTERVAL),
    });
    resumeGoogleWebsiteBilling();
}

export function resumeGoogleWebsiteBilling(): void {
    ensureGoogleBillingPushListener();
    const state = loadGoogleWebsiteBilling();
    if (timer || inFlight || !state.enabled || !state.remaining) return;
    timer = setTimeout(() => {
        timer = null;
        const current = loadGoogleWebsiteBilling();
        if (!current.enabled || !current.remaining) return;
        if (Date.now() < Math.max(current.dueAt, current.lastAttemptAt + INTERVAL)) {
            resumeGoogleWebsiteBilling();
            return;
        }
        void syncGoogleWebsiteBilling(false).catch(() => {
            /* Error is displayed inside the Google settings panel. */
        });
    }, Math.max(0, state.dueAt - Date.now(), state.lastAttemptAt + INTERVAL - Date.now()));
}

/** Observe completion of Google official Gemini API POST calls without buffering response bytes. */
export function trackGoogleBillingResponse(url: string, options: RequestInit, response: Response): Response {
    if ((options.method || 'GET').toUpperCase() !== 'POST' || !response.ok || !response.body) return response;
    if (!isGoogleOfficialUrl(url) || !loadGoogleWebsiteBilling().enabled) return response;
    let pathname = '';
    try {
        pathname = new URL(url).pathname;
    } catch {
        return response;
    }
    if (!/^\/v1beta\/(?:models\/[^/]+:(?:generateContent|streamGenerateContent|predictLongRunning)|interactions)/i.test(pathname)) {
        return response;
    }
    const body = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
                controller.enqueue(chunk);
            },
            flush() {
                scheduleGoogleWebsiteBilling();
            },
        }),
    );
    return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
    });
}

function parseCsvRows(text: string): string[][] {
    const clean = text.replace(/^\uFEFF/, '');
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (inQuotes) {
            if (ch === '"' && clean[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                cell += ch;
            }
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(cell.trim());
            cell = '';
        } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && clean[i + 1] === '\n') i++;
            row.push(cell.trim());
            if (row.some((v) => v.length > 0)) rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += ch;
        }
    }
    row.push(cell.trim());
    if (row.some((v) => v.length > 0)) rows.push(row);
    return rows;
}

const CSV_MONEY_RE =
    /(US\$|HK\$|NT\$|CA\$|AU\$|S\$|CN¥|JP¥|[¥$€£]|USD|HKD|CNY|EUR|GBP|SGD|TWD)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)/i;
const CSV_INACTIVE_RE =
    /已过期|已用完|已失效|已停用|已取消|已结束|expired|depleted|exhausted|inactive|canceled|cancelled|used\s*up/i;

function parseCsvMoney(raw: string): { currency: string; amount: number } | null {
    const cleaned = String(raw || '').replace(/\u00a0/g, ' ').trim();
    if (!cleaned || /%$/.test(cleaned)) return null;
    const match = cleaned.match(CSV_MONEY_RE);
    if (!match) return null;
    const amount = Number(match[2].replaceAll(',', ''));
    if (!Number.isFinite(amount) || amount < 0) return null;
    const rawCur = (match[1] || '').trim();
    const currency = rawCur ? (/^[A-Z]{3}$/i.test(rawCur) ? `${rawCur.toUpperCase()} ` : rawCur) : '';
    return { currency, amount };
}

/**
 * 解析 Google Cloud 控制台「结算 → 赠金 → 下载 CSV 文件」导出的 CSV（支持中英文表头）。
 */
export function parseGoogleCloudCreditsCsv(
    csvText: string,
    fallbackBillingAccountId = '',
    now = Date.now(),
): GoogleWebsiteBalance {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
        throw new Error('CSV 内容为空，请先在 Google Cloud「结算 → 赠金」页面点击“下载 CSV 文件”。');
    }
    const headers = rows[0].map((h) => h.trim());
    const remIdx = headers.findIndex(
        (h) => /剩余金额|剩余值|remaining\s*(?:value|amount|balance)|^remaining$/i.test(h) && !/%|百分比|percent/i.test(h),
    );
    if (remIdx < 0) {
        throw new Error('未在 CSV 表头中找到“剩余金额 / Remaining value”列，请确认导入的是 Google Cloud 赠金 CSV。');
    }
    const origIdx = headers.findIndex((h) => /原始值|原始金额|original\s*(?:value|amount)/i.test(h));
    const statusIdx = headers.findIndex((h) => /状态|status|state/i.test(h));
    const nameIdx = headers.findIndex((h) => /赠金名称|credit\s*name|^名称$|^name$/i.test(h));
    const idIdx = headers.findIndex((h) => /赠金\s*id|credit\s*id/i.test(h));
    const currencyIdx = headers.findIndex((h) => /币种|货币|currency/i.test(h));

    let currency = '$';
    let detectedAccountId = extractGoogleBillingAccountId(fallbackBillingAccountId);
    const credits: GoogleCreditItem[] = [];

    for (let i = 1; i < rows.length; i++) {
        const cols = rows[i];
        const status = statusIdx >= 0 ? cols[statusIdx] || '' : '';
        if (status && CSV_INACTIVE_RE.test(status)) continue;
        const rem = parseCsvMoney(cols[remIdx] || '');
        if (!rem) continue;
        const orig = origIdx >= 0 ? parseCsvMoney(cols[origIdx] || '') : null;
        const creditId = idIdx >= 0 ? (cols[idIdx] || '').trim() || null : null;
        const name = (nameIdx >= 0 ? cols[nameIdx] : '') || creditId || `赠金 ${credits.length + 1}`;

        if (!detectedAccountId && creditId) {
            const embedded = creditId.match(/\b([0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6})\b/i);
            if (embedded) detectedAccountId = embedded[1].toUpperCase();
        }
        if (rem.currency) currency = rem.currency;
        else if (currencyIdx >= 0 && cols[currencyIdx]) {
            const c = cols[currencyIdx].trim().toUpperCase();
            if (c === 'USD') currency = '$';
            else if (c === 'HKD') currency = 'HK$';
            else if (c === 'CNY') currency = '¥';
            else if (c) currency = `${c} `;
        }

        credits.push({
            name: name.slice(0, 120),
            remaining: Math.round(rem.amount * 100) / 100,
            original: orig ? Math.round(orig.amount * 100) / 100 : null,
            creditId: creditId ? creditId.slice(0, 80) : null,
        });
    }

    const balance = Math.round(credits.reduce((sum, item) => sum + item.remaining, 0) * 100) / 100;
    const hasOriginal = credits.some((item) => typeof item.original === 'number');
    const originalTotal = hasOriginal
        ? Math.round(credits.reduce((sum, item) => sum + (item.original ?? item.remaining), 0) * 100) / 100
        : null;

    return {
        balance,
        originalTotal,
        currency,
        billingAccountId: detectedAccountId,
        credits: credits.slice(0, 20),
        source: 'csv',
        checkedAt: now,
    };
}

export function importGoogleCreditsFromCsv(csvText: string, rawAccountId = ''): GoogleWebsiteBalance {
    const accountId = rawAccountId.trim() ? normalizeAndValidateAccountInput(rawAccountId) : loadGoogleWebsiteBilling().billingAccountId;
    const snapshot = parseGoogleCloudCreditsCsv(csvText, accountId);
    const current = loadGoogleWebsiteBilling();
    save({
        ...current,
        snapshot,
        billingAccountId: snapshot.billingAccountId || accountId || current.billingAccountId,
        lastAttemptAt: Date.now(),
        error: '',
    });
    return snapshot;
}
