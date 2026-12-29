import { invoke } from '@tauri-apps/api/core';
import { isTauriEnvironment } from './tauriProxy';

export const OPENAI_WEBSITE_BILLING_EVENT = 'qiaodoumayi-openai-website-billing-changed';
const STORAGE_KEY = 'qiaodoumayi_openai_website_billing_v1';
const INTERVAL = 300000;
const MANUAL_COOLDOWN = 30000;
const MANUAL_FAILURE_DEBOUNCE = 3000;

export interface WebsiteBalance {
    balance: number;
    organizationId: string;
    checkedAt: number;
    nextExpiresOn: string | null;
    nextExpiringBalance: number | null;
}

export interface OpenAiBillingBridgeStatus {
    hasToken: boolean;
    connected: boolean;
    lastSeenAgoSec: number | null;
    extensionDirectory: string;
}

interface WebsiteBillingState {
    enabled: boolean;
    organizationId: string;
    snapshot: WebsiteBalance | null;
    lastAttemptAt: number;
    remaining: number;
    dueAt: number;
    error: string;
}

const empty = (): WebsiteBillingState => ({ enabled: false, organizationId: '', snapshot: null, lastAttemptAt: 0, remaining: 0, dueAt: 0, error: '' });
const validSnapshot = (value: WebsiteBalance) => value && Number.isFinite(value.balance) && value.balance >= 0
    && /^org-[a-zA-Z0-9_-]+$/.test(value.organizationId) && Number.isFinite(value.checkedAt) && value.checkedAt > 0;

export function loadOpenAiWebsiteBilling(): WebsiteBillingState {
    try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
        if (!value || typeof value.enabled !== 'boolean' || typeof value.organizationId !== 'string'
            || !Number.isFinite(value.lastAttemptAt) || !Number.isFinite(value.dueAt)
            || !Number.isInteger(value.remaining) || value.remaining < 0 || value.remaining > 2
            || typeof value.error !== 'string' || (value.snapshot !== null && !validSnapshot(value.snapshot))) return empty();
        return value;
    } catch { return empty(); }
}

function save(state: WebsiteBillingState) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new Event(OPENAI_WEBSITE_BILLING_EVENT));
}

let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
let revision = 0;
let pushListenerBound = false;
export const isOpenAiWebsiteBillingBusy = () => inFlight !== null;

function activate(organizationId: string): void {
    const org = organizationId.trim();
    if (org && !/^org-[a-zA-Z0-9_-]+$/.test(org)) throw new Error('组织 ID 应以 org- 开头。');
    const state = loadOpenAiWebsiteBilling();
    if (state.organizationId !== org) {
        revision++;
        if (timer) clearTimeout(timer);
        timer = null;
        save({ ...empty(), enabled: true, organizationId: org });
    } else save({ ...state, enabled: true, error: '' });
}

export async function getOpenAiBillingBridgeStatus(): Promise<OpenAiBillingBridgeStatus | null> {
    if (!isTauriEnvironment()) return null;
    try {
        return await invoke<OpenAiBillingBridgeStatus>('openai_billing_status');
    } catch {
        return null;
    }
}

export function applyPushedOpenAiWebsiteBilling(snapshot: WebsiteBalance): void {
    if (!validSnapshot(snapshot)) return;
    const state = loadOpenAiWebsiteBilling();
    if (state.organizationId && snapshot.organizationId !== state.organizationId) {
        save({ ...state, enabled: true, error: '官网组织与画布配置不一致，余额未更新。' });
        return;
    }
    save({
        ...state,
        enabled: true,
        snapshot,
        organizationId: snapshot.organizationId,
        lastAttemptAt: Date.now(),
        error: '',
    });
}

export function ensureOpenAiBillingPushListener(): void {
    if (pushListenerBound || !isTauriEnvironment()) return;
    pushListenerBound = true;
    void import('@tauri-apps/api/event')
        .then(({ listen }) => listen<WebsiteBalance>('openai-billing-snapshot', event => {
            applyPushedOpenAiWebsiteBilling(event.payload);
        }))
        .catch(() => {
            pushListenerBound = false;
        });
}

export async function openOpenAiBillingLogin(organizationId: string): Promise<void> {
    activate(organizationId);
    await invoke('openai_billing_login');
}

export async function prepareOpenAiBalanceExtension(organizationId: string): Promise<string> {
    const org = organizationId.trim();
    if (org && !/^org-[a-zA-Z0-9_-]+$/.test(org)) throw new Error('组织 ID 应以 org- 开头。');
    const result = await invoke<{ directory: string; token: string }>('openai_billing_extension_setup');
    await navigator.clipboard.writeText(result.token);
    activate(org);
    await invoke('open_folder_in_explorer', { path: result.directory });
    return result.directory;
}

export async function disconnectOpenAiWebsiteBilling(): Promise<void> {
    revision++;
    if (timer) clearTimeout(timer);
    timer = null;
    // Disable pending work immediately; a response already in flight cannot restore the account.
    save({ ...loadOpenAiWebsiteBilling(), enabled: false, remaining: 0 });
    await invoke('openai_billing_logout');
    save(empty());
}

export function syncOpenAiWebsiteBilling(manual = true, organizationIdOverride?: string): Promise<void> {
    if (inFlight) return inFlight;
    if (manual && organizationIdOverride !== undefined) {
        try { activate(organizationIdOverride); }
        catch (error) { return Promise.reject(error); }
    }
    const state = loadOpenAiWebsiteBilling();
    if (!state.enabled) return Promise.reject(new Error('请先打开 OpenAI 登录窗口。'));
    const wait = (manual ? MANUAL_COOLDOWN : INTERVAL) - (Date.now() - state.lastAttemptAt);
    if (wait > 0) return Promise.reject(new Error(`刚刚已同步，请在 ${Math.ceil(wait / 1000)} 秒后重试。`));
    const currentRevision = revision;
    const startedAt = Date.now();
    save({ ...state, lastAttemptAt: startedAt, error: '',
        remaining: manual ? 0 : Math.max(0, state.remaining - 1), dueAt: startedAt + INTERVAL });
    inFlight = (async () => {
        try {
            const snapshot = await invoke<WebsiteBalance>('openai_billing_sync', { organizationId: state.organizationId, manual });
            if (!validSnapshot(snapshot)) throw new Error('官网没有返回有效余额，保留上次记录。');
            if (state.organizationId && snapshot.organizationId !== state.organizationId) throw new Error('官网组织与画布配置不一致，余额未更新。');
            if (currentRevision !== revision) return;
            save({ ...loadOpenAiWebsiteBilling(), snapshot, organizationId: snapshot.organizationId, error: '' });
        } catch (error) {
            if (currentRevision === revision) {
                const latest = loadOpenAiWebsiteBilling();
                // Do not lock out manual retries for 30s when the attempt failed; keep a short 3s debounce.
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
            window.dispatchEvent(new Event(OPENAI_WEBSITE_BILLING_EVENT));
            resumeOpenAiWebsiteBilling();
        }
    })();
    window.dispatchEvent(new Event(OPENAI_WEBSITE_BILLING_EVENT));
    return inFlight;
}

/** One delayed read plus one settlement follow-up; idle time never starts new work. */
export function scheduleOpenAiWebsiteBilling(): void {
    const state = loadOpenAiWebsiteBilling();
    if (!state.enabled) return;
    save({ ...state, remaining: 2, dueAt: Math.max(Date.now() + 30000, state.lastAttemptAt + INTERVAL) });
    resumeOpenAiWebsiteBilling();
}

export function resumeOpenAiWebsiteBilling(): void {
    ensureOpenAiBillingPushListener();
    const state = loadOpenAiWebsiteBilling();
    if (timer || inFlight || !state.enabled || !state.remaining) return;
    timer = setTimeout(() => {
        timer = null;
        const current = loadOpenAiWebsiteBilling();
        if (!current.enabled || !current.remaining) return;
        if (Date.now() < Math.max(current.dueAt, current.lastAttemptAt + INTERVAL)) { resumeOpenAiWebsiteBilling(); return; }
        void syncOpenAiWebsiteBilling(false).catch(() => { /* Error is shown in the balance settings. */ });
    }, Math.max(0, state.dueAt - Date.now(), state.lastAttemptAt + INTERVAL - Date.now()));
}
