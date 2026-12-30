const connectBtn = document.querySelector('#connect');
const syncBtn = document.querySelector('#sync');
const tokenInput = document.querySelector('#token');
const statusEl = document.querySelector('#status');

async function refreshStatus() {
    try {
        const response = await chrome.runtime.sendMessage({ type: 'status' });
        if (response?.connected) {
            syncBtn.hidden = false;
            connectBtn.textContent = '更新连接码';
            statusEl.textContent = response.appOnline
                ? '已连接本机画布。可直接点“立即同步赠金”，或在画布中触发同步。'
                : '已保存连接码，当前未检测到画布运行。请先打开 Atelier。';
        }
    } catch { /* ignore */ }
}

connectBtn.addEventListener('click', async () => {
    connectBtn.disabled = true;
    syncBtn.disabled = true;
    try {
        const response = await chrome.runtime.sendMessage({ type: 'connect', token: tokenInput.value.trim() });
        statusEl.textContent = response?.ok ? '已连接。可直接点“立即同步赠金”或回画布同步。' : response?.error || '连接失败。';
        if (response?.ok) {
            tokenInput.value = '';
            syncBtn.hidden = false;
            connectBtn.textContent = '更新连接码';
        }
    } catch { statusEl.textContent = '请先打开 Atelier，再重新连接。'; }
    finally { connectBtn.disabled = false; syncBtn.disabled = false; }
});

syncBtn.addEventListener('click', async () => {
    connectBtn.disabled = true;
    syncBtn.disabled = true;
    statusEl.textContent = '正在读取 Google Cloud 赠金余额…';
    try {
        const response = await chrome.runtime.sendMessage({ type: 'sync' });
        if (response?.ok && response.snapshot) {
            const sym = response.snapshot.currency || '$';
            const amt = Number(response.snapshot.balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            statusEl.textContent = `已同步：${sym}${amt}（${response.snapshot.billingAccountId}）`;
        } else {
            statusEl.textContent = response?.error || '同步失败，请确认已登录 Google Cloud 控制台。';
        }
    } catch { statusEl.textContent = '同步失败，请确认 Atelier 正在运行。'; }
    finally { connectBtn.disabled = false; syncBtn.disabled = false; }
});

void refreshStatus();
