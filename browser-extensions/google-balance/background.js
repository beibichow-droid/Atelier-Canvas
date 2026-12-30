const BASE = 'http://127.0.0.1:47328/google-billing';
const BILLING_HOME = 'https://console.cloud.google.com/billing';
const ACCOUNT_ID_RE = /^[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/i;
let busy = false;
let loopRunning = false;

function normalizeAccountId(raw) {
    const text = String(raw || '').trim();
    const fromUrl = text.match(/\/billing\/([A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6})\b/i);
    const id = (fromUrl ? fromUrl[1] : text).trim().toUpperCase();
    return ACCOUNT_ID_RE.test(id) ? id : '';
}

function creditsUrlFor(accountId) {
    const id = normalizeAccountId(accountId);
    return id ? `${BILLING_HOME}/${id}/credits/all` : BILLING_HOME;
}

async function bridge(path, token, body, options = {}) {
    const timeoutMs = options.timeoutMs ?? 4000;
    const headers = {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
    };
    const response = await fetch(`${BASE}/${path}`, {
        method: body ? 'POST' : 'GET',
        headers,
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
        let message = '画布未连接或连接码已失效，请重新连接。';
        try {
            const payload = await response.json();
            if (payload?.error) message = payload.error;
        } catch { /* ignore */ }
        throw new Error(message);
    }
    return response.json();
}

async function waitForGoogleCreditsResult(tabId, deadline, requestedAccountId) {
    let error = 'Google Cloud 赠金列表尚未加载完成，请确认已在浏览器登录 Google 账号。';
    let navigatedToCredits = false;
    while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 700));
        const current = await chrome.tabs.get(tabId);
        if (current.status !== 'complete') continue;
        const url = String(current.url || '');
        if (/^https:\/\/accounts\.google\.com\//i.test(url)) {
            throw new Error('请先在当前浏览器中登录 Google Cloud 账号，再重新同步赠金余额。');
        }
        if (!url.startsWith('https://console.cloud.google.com/')) {
            continue;
        }
        let result;
        try {
            const results = await chrome.scripting.executeScript({ target: { tabId }, files: ['read-balance.js'] });
            result = results[0]?.result;
        } catch {
            continue;
        }
        if (!result) continue;
        if (result.needsCreditsPage && result.billingAccountId && !navigatedToCredits) {
            const targetId = normalizeAccountId(requestedAccountId) || normalizeAccountId(result.billingAccountId);
            if (targetId) {
                navigatedToCredits = true;
                await chrome.tabs.update(tabId, { url: creditsUrlFor(targetId) });
                continue;
            }
        }
        if (result.pending) continue;
        if (Number.isFinite(result.balance) && !result.error) {
            return result;
        }
        if (result.error) error = result.error;
    }
    throw new Error(error);
}

async function readBalance(billingAccountId) {
    const targetAccountId = normalizeAccountId(billingAccountId);
    // Prefer an already-open Google Cloud credits tab for the matching billing account so sync is instant.
    try {
        const existingTabs = await chrome.tabs.query({ url: 'https://console.cloud.google.com/billing/*' });
        const matchedTab = existingTabs.find(tab => {
            const url = String(tab.url || '');
            if (!/\/billing\/[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}\/credits/i.test(url)) return false;
            if (!targetAccountId) return true;
            return url.toUpperCase().includes(`/BILLING/${targetAccountId}/`);
        });
        if (matchedTab?.id != null) {
            try {
                const results = await chrome.scripting.executeScript({
                    target: { tabId: matchedTab.id },
                    files: ['read-balance.js'],
                });
                const direct = results[0]?.result;
                if (direct && Number.isFinite(direct.balance) && !direct.error && !direct.pending) {
                    return direct;
                }
            } catch { /* fallback to background tab */ }
        }
    } catch { /* fallback to background tab */ }

    const startUrl = creditsUrlFor(targetAccountId);
    const tab = await chrome.tabs.create({ url: startUrl, active: false });
    try {
        const deadline = Date.now() + 35000;
        return await waitForGoogleCreditsResult(tab.id, deadline, targetAccountId);
    } finally {
        await chrome.tabs.remove(tab.id).catch(() => {});
    }
}

async function checkPending(options = {}) {
    if (busy) return false;
    busy = true;
    try {
        const { token, billingAccountId } = await chrome.storage.local.get(['token', 'billingAccountId']);
        if (!token) return false;
        const waitSeconds = options.longPoll ? 20 : 0;
        const { job } = await bridge(
            'pending',
            token,
            undefined,
            waitSeconds > 0
                ? { timeoutMs: (waitSeconds + 5) * 1000, headers: { 'X-Atelier-Wait': String(waitSeconds) } }
                : { timeoutMs: 4000 },
        );
        if (!job) return true;
        const targetId = normalizeAccountId(job.billingAccountId || billingAccountId || '');
        if (targetId && targetId !== billingAccountId) {
            await chrome.storage.local.set({ billingAccountId: targetId }).catch(() => {});
        }
        let result;
        try { result = await readBalance(targetId); }
        catch (error) { result = { error: error.message || 'Google Cloud 赠金余额读取失败。' }; }
        if (result?.billingAccountId) {
            await chrome.storage.local.set({ billingAccountId: result.billingAccountId }).catch(() => {});
        }
        await bridge('result', token, { id: job.id, ...result });
        return true;
    } catch {
        return false;
    } finally {
        busy = false;
    }
}

async function runPollLoop() {
    if (loopRunning) return;
    loopRunning = true;
    try {
        const { token } = await chrome.storage.local.get('token');
        if (!token) return;
        const alive = await checkPending({ longPoll: true });
        if (alive) {
            await checkPending({ longPoll: false });
        }
    } finally {
        loopRunning = false;
    }
}

async function pushBalanceNow() {
    if (busy) throw new Error('赠金余额正在同步，请稍候。');
    busy = true;
    try {
        const { token, billingAccountId } = await chrome.storage.local.get(['token', 'billingAccountId']);
        if (!token) throw new Error('请先粘贴画布连接码并连接画布。');
        const result = await readBalance(billingAccountId);
        if (result?.billingAccountId) {
            await chrome.storage.local.set({ billingAccountId: result.billingAccountId }).catch(() => {});
        }
        const response = await bridge('push', token, result, { timeoutMs: 6000 });
        return response;
    } finally {
        busy = false;
    }
}

async function ensureAlarm() {
    if (!(await chrome.alarms.get('atelier-google-balance'))) {
        await chrome.alarms.create('atelier-google-balance', { periodInMinutes: 0.5 });
    }
}

chrome.runtime.onInstalled.addListener(() => { void ensureAlarm(); void runPollLoop(); });
chrome.runtime.onStartup.addListener(() => { void ensureAlarm(); void runPollLoop(); });
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'atelier-google-balance') void runPollLoop(); });
chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === 'status') {
        (async () => {
            const { token } = await chrome.storage.local.get('token');
            if (!token) { reply({ ok: true, connected: false, appOnline: false }); return; }
            try {
                await bridge('status', token);
                reply({ ok: true, connected: true, appOnline: true });
            } catch {
                reply({ ok: true, connected: true, appOnline: false });
            }
        })().catch(error => reply({ ok: false, error: error.message }));
        return true;
    }
    if (message?.type === 'sync') {
        (async () => {
            const response = await pushBalanceNow();
            reply({ ok: true, snapshot: response?.snapshot || null });
        })().catch(error => reply({ ok: false, error: error.message }));
        return true;
    }
    if (message?.type === 'connect') {
        (async () => {
            if (!/^[a-f0-9]{64}$/.test(message.token || '')) throw new Error('请粘贴画布中复制的连接码。');
            await bridge('status', message.token);
            await chrome.storage.local.set({ token: message.token });
            await ensureAlarm();
            reply({ ok: true });
            void runPollLoop();
        })().catch(error => reply({ ok: false, error: error.message }));
        return true;
    }
});
