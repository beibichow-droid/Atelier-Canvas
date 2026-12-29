const BASE = 'http://127.0.0.1:47328/openai-billing';
const HOME = 'https://platform.openai.com/settings/organization/billing/overview';
const GENERAL = 'https://platform.openai.com/settings/organization/general';
let busy = false;
let loopRunning = false;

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

async function waitForPageResult(tabId, expectedPrefix, deadline, fallbackError, accept) {
    let error = fallbackError;
    while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 500));
        const current = await chrome.tabs.get(tabId);
        if (current.status !== 'complete') continue;
        if (!current.url?.startsWith('https://platform.openai.com/')) {
            throw new Error('请在已打开的浏览器完成 OpenAI 登录，然后重新同步。');
        }
        if (!current.url.startsWith(expectedPrefix)) continue;
        const results = await chrome.scripting.executeScript({ target: { tabId }, files: ['read-balance.js'] });
        const result = results[0]?.result;
        if (accept(result)) return result;
        if (result?.error) error = result.error;
    }
    throw new Error(error);
}

async function readBalance() {
    // Use the existing browser profile; only close the background tab created by this request.
    const tab = await chrome.tabs.create({ url: HOME, active: false });
    try {
        const deadline = Date.now() + 25000;
        const result = await waitForPageResult(
            tab.id,
            HOME,
            deadline,
            '官网余额暂未显示，请打开官方账单完成登录或验证。',
            r => r && Number.isFinite(r.balance) && !r.error && (Boolean(r.organizationId) || Boolean(r.needsOrganizationCheck)),
        );
        if (result.organizationId) return result;
        // Billing overview did not expose org-... in DOM; read current Organization ID from Organization → General in the same tab.
        await chrome.tabs.update(tab.id, { url: GENERAL });
        const orgDeadline = Math.max(deadline, Date.now() + 12000);
        const orgResult = await waitForPageResult(
            tab.id,
            GENERAL,
            orgDeadline,
            '无法确认官网当前组织，余额未更新。请在账单页确认组织后重试。',
            r => r && typeof r.organizationId === 'string' && r.organizationId.startsWith('org-') && !r.error,
        );
        const { needsOrganizationCheck: _ignore, ...clean } = result;
        return { ...clean, organizationId: orgResult.organizationId };
    } finally {
        await chrome.tabs.remove(tab.id).catch(() => {});
    }
}

async function checkPending(options = {}) {
    if (busy) return false;
    busy = true;
    try {
        const { token } = await chrome.storage.local.get('token');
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
        if (!job) return true; // Idle heartbeats stay on localhost; they never reload the official website.
        let result;
        try { result = await readBalance(); }
        catch (error) { result = { error: error.message || '官网余额读取失败。' }; }
        await bridge('result', token, { id: job.id, ...result });
        return true;
    } catch {
        /* The app may be closed. Try only on the next local heartbeat. */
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
        // Long-poll once per alarm wake (up to 20s) so manual sync triggers in <10ms without busy spinning.
        const alive = await checkPending({ longPoll: true });
        if (alive) {
            await checkPending({ longPoll: false });
        }
    } finally {
        loopRunning = false;
    }
}

async function pushBalanceNow() {
    if (busy) throw new Error('余额正在同步，请稍候。');
    busy = true;
    try {
        const { token } = await chrome.storage.local.get('token');
        if (!token) throw new Error('请先粘贴画布连接码并连接画布。');
        const result = await readBalance();
        const response = await bridge('push', token, result, { timeoutMs: 6000 });
        return response;
    } finally {
        busy = false;
    }
}

async function ensureAlarm() {
    if (!(await chrome.alarms.get('atelier-balance'))) {
        await chrome.alarms.create('atelier-balance', { periodInMinutes: 0.5 });
    }
}

chrome.runtime.onInstalled.addListener(() => { void ensureAlarm(); void runPollLoop(); });
chrome.runtime.onStartup.addListener(() => { void ensureAlarm(); void runPollLoop(); });
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'atelier-balance') void runPollLoop(); });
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
