import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { JimengCliToolCard } from '../../components/panels/JimengCliToolCard';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface AccountStatus { loggedIn: boolean; displayName?: string; loginPending: boolean }

export function AccountProviderCard({ presetId, isDark }: { presetId: string; isDark: boolean }) {
    useUiLanguage();
    if (presetId === 'preset-jimeng') return <div className="api-account-card"><JimengCliToolCard isDark={isDark} /><p className="api-access-caption">{tUi("与画布「即梦 CLI」共用账号、积分和授权状态；登录后继续在原来的即梦 CLI 模型入口创作。")}</p></div>;
    return <XiaoyunqueAccountCard />;
}

function XiaoyunqueAccountCard() {
    useUiLanguage();
    const [status, setStatus] = useState<AccountStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [pollExpired, setPollExpired] = useState(false);
    const epoch = useRef(0);
    const pollingUntil = useRef(0);
    const inFlight = useRef<symbol | null>(null);
    const desktop = '__TAURI__' in window && !(window as any).__LINGO_ELECTRON_NATIVE_SHELL__;
    const refresh = async () => {
        if (inFlight.current) return;
        const request = Symbol();
        inFlight.current = request;
        const current = epoch.current;
        try {
            const next = await invoke<AccountStatus>('xyq_account_status');
            if (current === epoch.current) {
                setStatus(next); setError(''); setPollExpired(false);
                if (next.loginPending && !next.loggedIn && !pollingUntil.current) pollingUntil.current = Date.now() + 300000;
            }
        } catch (error) { if (current === epoch.current) { setStatus(null); setError(typeof error === 'string' ? error : '无法确认登录状态，请稍后刷新重试。'); } }
        finally { if (inFlight.current === request) inFlight.current = null; }
    };
    useEffect(() => {
        if (!desktop) return;
        void refresh();
        const timer = setInterval(() => {
            if (pollingUntil.current > Date.now()) void refresh();
            else if (pollingUntil.current) { pollingUntil.current = 0; setPollExpired(true); }
        }, 2000);
        const checkOnReturn = () => { if (document.visibilityState === 'visible') void refresh(); };
        window.addEventListener('focus', checkOnReturn);
        document.addEventListener('visibilitychange', checkOnReturn);
        return () => { epoch.current++; inFlight.current = null; clearInterval(timer); window.removeEventListener('focus', checkOnReturn); document.removeEventListener('visibilitychange', checkOnReturn); };

    }, [desktop]);
    useEffect(() => { if (status?.loggedIn || status?.loginPending === false) pollingUntil.current = 0; }, [status]);
    const run = async (action: 'login' | 'logout', force = false) => {
        if (busy) return;
        const current = ++epoch.current;
        pollingUntil.current = 0; setPollExpired(false); setBusy(true); setError('');
        try {
            if (action === 'login') {
                await invoke('xyq_account_login', { force });
                if (current !== epoch.current) return;
                setStatus({ loggedIn: false, loginPending: true });
                pollingUntil.current = Date.now() + 300000;
            } else {
                await invoke('xyq_account_logout');
                if (current !== epoch.current) return;
                setStatus({ loggedIn: false, loginPending: false });
            }
        } catch { if (current === epoch.current) { setStatus(null); setError('账号操作未完成，请重试；桌面后端更新后需重启应用。'); } }
        finally { if (current === epoch.current) setBusy(false); }
    };
    return <section className="api-access-card api-account-card">
        <h4>{tUi("小云雀账号")}</h4>
        <p role="status">{!desktop ? tUi("请在 Tauri 桌面版登录小云雀") : status?.loggedIn ? tUi("已登录{0}", status.displayName ? ` · ${status.displayName}` : '') : pollExpired ? tUi("自动检查已暂停，完成授权后点击刷新状态") : status?.loginPending ? tUi("等待网页授权，完成后自动检查；也可点击刷新状态") : status ? tUi("未登录") : error ? tUi("登录状态未确认") : tUi("正在检查登录状态…")}</p>
        <div className="api-access-actions">
            <button type="button" disabled={!desktop || busy} onClick={() => void run('login', status?.loggedIn === true)}>{busy ? tUi("处理中…") : status?.loggedIn ? tUi("切换账号") : tUi("登录账号")}</button>
            <button type="button" disabled={!desktop || busy} onClick={() => void refresh()}>{tUi("刷新状态")}</button>
            {(status?.loggedIn || status?.loginPending) && <button type="button" disabled={busy} onClick={() => void run('logout')}>{tUi("退出登录")}</button>}
        </div>
        <p className="api-access-caption">{tUi("在独立窗口完成网页登录，登录状态保留在本机。此处管理账号；小云雀图片、视频生成尚未接入画布。")}</p>
        {error && <p role="alert" className="api-access-error">{error}</p>}
    </section>;
}
