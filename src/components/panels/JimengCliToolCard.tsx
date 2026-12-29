import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, Coins, Crown, LogOut, RefreshCw, Sparkles } from 'lucide-react';
import { canUseJimengCli, openJimengCliAuthPage } from '../../utils/jimengCliUrl';
import { getJimengCanvasAccountSnapshot, JIMENG_CANVAS_ACCOUNT_CHANGED, requestJimengCanvasAccount, type JimengCanvasAccountResult } from '../../utils/jimengCanvasAccount';
import { SettingsPreferenceRow } from '../settings/SettingsPreferenceRow';
import { SettingsToggle } from '../settings/SettingsToggle';
import { useHideJimengNavBalance } from '../../utils/platformBalanceVisibility';
import './jimengCli.css';
import { getUiLocale, tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function JimengCliToolCard({ isDark, layout = 'card' }: { isDark: boolean; layout?: 'card' | 'sheet' }) {
    useUiLanguage();
    const { hideJimengNavBalance, setHideJimengNavBalance } = useHideJimengNavBalance();
    const [account, setAccount] = useState<JimengCanvasAccountResult>();
    const [version, setVersion] = useState('');
    const [message, setMessage] = useState('正在验证画布账号…');
    const [busy, setBusy] = useState(true);
    const [checkedAt, setCheckedAt] = useState<number>();
    const [challenge, setChallenge] = useState<JimengCanvasAccountResult['challenge']>();

    useEffect(() => {
        const update = () => { setAccount(getJimengCanvasAccountSnapshot()); setCheckedAt(Date.now()); };
        window.addEventListener(JIMENG_CANVAS_ACCOUNT_CHANGED, update);
        return () => window.removeEventListener(JIMENG_CANVAS_ACCOUNT_CHANGED, update);
    }, []);

    useEffect(() => {
        let active = true;
        // Old dreamina balances and OAuth flags never stand in for canvas account verification.
        for (const key of ['qiaodoumayi_jimeng_cli_login_ok', 'qiaodoumayi_jimeng_cli_credit_cache', 'qiaodoumayi_jimeng_cli_credit_cache_time']) localStorage.removeItem(key);
        if (!canUseJimengCli()) { setMessage('即梦画布 CLI 仅支持桌面版'); setBusy(false); return; }
        void requestJimengCanvasAccount('version').then(result => { if (active) setVersion(result.version || ''); }).catch(() => {});
        void requestJimengCanvasAccount('status').then(result => {
            if (active) { setAccount(result); setCheckedAt(Date.now()); setMessage('账号已连接，图片和视频共用此授权'); }
        }).catch(error => { if (active) setMessage(error.message); })
            .finally(() => { if (active) setBusy(false); });
        return () => { active = false; };
    }, []);

    const act = async (action: 'status' | 'login' | 'relogin' | 'wait' | 'logout') => {
        setBusy(true);
        try {
            if (action === 'relogin' || action === 'logout') setAccount(undefined);
            const result = await requestJimengCanvasAccount(action, challenge?.deviceCode);
            if (action === 'logout') { setAccount(undefined); setChallenge(undefined); setMessage('已退出画布账号'); return; }
            if (result.challenge) {
                setChallenge(result.challenge);
                setMessage('请完成网页授权，再点击「我已完成授权」');
                await openJimengCliAuthPage(result.challenge.verificationUriComplete || result.challenge.verificationUri);
                return;
            }
            if (action === 'wait' && !(result.loggedIn || result.state?.loggedIn || result.status === 'logged_in')) {
                setMessage('正在等待网页授权完成'); return;
            }
            const verified = action === 'status' ? result : await requestJimengCanvasAccount('status');
            setAccount(verified); setCheckedAt(Date.now()); setChallenge(undefined); setMessage('账号已连接，图片和视频共用此授权');
        } catch (error) {
            setAccount(undefined);
            setMessage(error instanceof Error ? error.message : String(error));
        } finally { setBusy(false); }
    };
    const btn = `sketch-button sketch-button-muted sketch-button-xs${isDark ? ' sketch-button-dark' : ''}`;
    const membership = !account ? '等待连接' : account.isVip === true
        ? account.vipLevel === 'standard' ? '标准会员' : `会员${account.vipLevel ? ` · ${account.vipLevel}` : ''}`
        : account.isVip === false ? '普通账号' : '暂未返回';
    const balance = account?.credits?.available ?? account?.availableCredits ?? '暂未返回';
    const creditDetails = account?.credits?.details?.map(item => `${item.available} 积分 · ${item.expiresAt} 到期`).join('；') || '扣费前按官方报价确认';
    const expiry = account?.vipLevelExpiresAt ? `有效期至 ${account.vipLevelExpiresAt}` : '会员有效期暂未返回';
    const statusLabel = busy ? '验证中' : account ? '已连接' : '未连接';
    if (layout === 'sheet') {
        return (
            <div className="canvas-tool-sheet" aria-label={tUi("即梦画布账号")}>
                <SettingsPreferenceRow
                    title="显示顶栏即梦积分"
                    description="在画布右上角显示即梦积分，点击可刷新。"
                    action={<SettingsToggle checked={!hideJimengNavBalance} onChange={show => setHideJimengNavBalance(!show)} label="显示顶栏即梦积分" />}
                />
                <SettingsPreferenceRow
                    title={tUi("连接状态")}
                    description={message}
                    action={<span className="settings-stat-value">{tUi(statusLabel)}</span>}
                />
                <SettingsPreferenceRow
                    title={tUi("账号权益")}
                    description={account ? expiry : tUi("连接后查询会员身份。")}
                    action={<span className="settings-stat-value">{tUi(membership)}</span>}
                />
                <SettingsPreferenceRow
                    title={tUi("积分余额")}
                    description={creditDetails}
                    action={<span className="settings-stat-value">{balance}</span>}
                />
                <div className="canvas-tool-actions">
                    <button type="button" className="settings-pill-btn" disabled={busy} onClick={() => void act('status')}>{tUi("刷新状态")}</button>
                    <button type="button" className="settings-pill-btn" disabled={busy} onClick={() => void act(account ? 'relogin' : 'login')}>{account ? tUi("切换账号") : tUi("授权登录")}</button>
                    {account ? <button type="button" className="settings-pill-btn" disabled={busy} onClick={() => void act('logout')}>{tUi("退出登录")}</button> : null}
                    {challenge ? (
                        <>
                            <button type="button" className="settings-pill-btn" disabled={busy} onClick={() => void openJimengCliAuthPage(challenge.verificationUriComplete || challenge.verificationUri)}>{tUi("打开授权页")}</button>
                            <button type="button" className="settings-pill-btn" disabled={busy} onClick={() => void act('wait')}>{busy ? tUi("正在确认…") : tUi("我已完成授权")}</button>
                        </>
                    ) : null}
                </div>
            </div>
        );
    }
    return <section aria-label={tUi("即梦画布账号")} className={`sketch-section-card jimeng-cli-card ${isDark ? 'sketch-section-card-dark jimeng-cli-dark' : ''}`}>
        <header className="jimeng-cli-header">
            <span className="jimeng-cli-icon"><Sparkles size={19} aria-hidden /></span>
            <div className="jimeng-cli-heading"><h3>{tUi("即梦画布 CLI")}</h3><span>{tUi("图片 · 视频 · 智能超清")}{version ? `　v${version}` : ''}</span></div>
            <span className={`jimeng-cli-status${account ? ' is-connected' : ''}`}><i />{busy ? tUi("验证中") : account ? tUi("已连接") : tUi("未连接")}</span>
        </header>
        <div className="jimeng-cli-metrics">
            <div><span className="jimeng-cli-label"><Crown size={13} aria-hidden />{tUi("账号权益")}</span><strong>{tUi(membership)}</strong><small>{account ? expiry : tUi("连接后查询会员身份")}</small></div>
            <div><span className="jimeng-cli-label"><Coins size={13} aria-hidden />{tUi("积分余额")}</span>
                <strong>{balance}</strong>
                <small>{creditDetails}</small>
            </div>
        </div>
        <p className="jimeng-cli-message" role="status">{message}</p>
        <div className="jimeng-cli-footer">
            <span className="jimeng-cli-note">{checkedAt && account ? tUi("验证于 {0} · ", new Date(checkedAt).toLocaleTimeString(getUiLocale(), { hour12: false })) : ''}{tUi("扣费前按官方报价确认")}</span>
            <div className="jimeng-cli-actions">
            <button type="button" className={btn} disabled={busy} onClick={() => void act('status')}><RefreshCw size={12} className={busy ? 'jimeng-cli-spin' : ''} aria-hidden />{tUi("刷新状态")}</button>
            <button type="button" className={btn} disabled={busy} onClick={() => void act(account ? 'relogin' : 'login')}><ArrowRightLeft size={12} aria-hidden />{account ? tUi("切换账号") : tUi("授权登录")}</button>
            {account && <button type="button" className={btn} disabled={busy} onClick={() => void act('logout')}><LogOut size={12} aria-hidden />{tUi("退出登录")}</button>}
            {challenge && <>
                <button type="button" className={btn} disabled={busy} onClick={() => void openJimengCliAuthPage(challenge.verificationUriComplete || challenge.verificationUri)}>{tUi("打开授权页")}</button>
                <button type="button" className={btn} disabled={busy} onClick={() => void act('wait')}>{busy ? tUi("正在确认…") : tUi("我已完成授权")}</button>
            </>}
            </div>
        </div>
    </section>;
}
