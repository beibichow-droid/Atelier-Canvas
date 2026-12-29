import { useCallback, useEffect, useState } from 'react';
import { SettingsPreferenceRow } from '../settings/SettingsPreferenceRow';
import { SettingsToggle } from '../settings/SettingsToggle';
import { useHideOpenAiNavBalance } from '../../utils/platformBalanceVisibility';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { loadOpenAiBillingRecord } from '../../utils/openAiBilling';
import {
    disconnectOpenAiWebsiteBilling,
    ensureOpenAiBillingPushListener,
    getOpenAiBillingBridgeStatus,
    isOpenAiWebsiteBillingBusy,
    loadOpenAiWebsiteBilling,
    OPENAI_WEBSITE_BILLING_EVENT,
    openOpenAiBillingLogin,
    prepareOpenAiBalanceExtension,
    syncOpenAiWebsiteBilling,
    type OpenAiBillingBridgeStatus,
} from '../../utils/openAiWebsiteBilling';

export function OpenAiBillingToolCard({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    const { hideOpenAiNavBalance, setHideOpenAiNavBalance } = useHideOpenAiNavBalance();
    const [state, setState] = useState(loadOpenAiWebsiteBilling);
    const [organizationId, setOrganizationId] = useState(() => state.organizationId || loadOpenAiBillingRecord()?.organizationId || '');
    const [busy, setBusy] = useState(isOpenAiWebsiteBillingBusy);
    const [error, setError] = useState('');
    const [extensionDirectory, setExtensionDirectory] = useState('');
    const [bridgeStatus, setBridgeStatus] = useState<OpenAiBillingBridgeStatus | null>(null);

    const refreshBridgeStatus = useCallback(async () => {
        const status = await getOpenAiBillingBridgeStatus();
        if (status) setBridgeStatus(status);
    }, []);

    useEffect(() => {
        ensureOpenAiBillingPushListener();
        const update = () => {
            const next = loadOpenAiWebsiteBilling();
            setState(next); setBusy(isOpenAiWebsiteBillingBusy());
            setOrganizationId(current => current || next.organizationId);
        };
        const onFocus = () => { update(); void refreshBridgeStatus(); };
        window.addEventListener(OPENAI_WEBSITE_BILLING_EVENT, update);
        window.addEventListener('storage', update);
        window.addEventListener('focus', onFocus);
        void refreshBridgeStatus();
        const interval = window.setInterval(() => { void refreshBridgeStatus(); }, 10000);
        return () => {
            window.removeEventListener(OPENAI_WEBSITE_BILLING_EVENT, update);
            window.removeEventListener('storage', update);
            window.removeEventListener('focus', onFocus);
            window.clearInterval(interval);
        };
    }, [refreshBridgeStatus]);

    const run = async (action: () => Promise<void>) => {
        setBusy(true); setError('');
        try { await action(); }
        catch (e) { setError(e instanceof Error ? e.message : String(e)); }
        finally {
            setState(loadOpenAiWebsiteBilling());
            setBusy(isOpenAiWebsiteBillingBusy());
            void refreshBridgeStatus();
        }
    };

    const snapshot = state.snapshot;
    const desktop = isTauriEnvironment();
    const canSync = desktop && (state.enabled || Boolean(bridgeStatus?.connected));
    const input = `w-full rounded-xl border px-3 py-2 text-sm outline-none ${isDark ? 'border-white/10 bg-white/5 text-zinc-100 focus:border-white/30' : 'border-zinc-200 bg-zinc-50 text-zinc-900 focus:border-zinc-400'}`;

    const connectionHint = !desktop
        ? null
        : bridgeStatus?.connected
            ? { color: 'text-emerald-500', text: tUi('扩展已连接（浏览器在线），可直接点击“同步余额”或在扩展弹窗中立即同步。') }
            : bridgeStatus?.hasToken
                ? { color: 'text-amber-500', text: tUi('已生成连接码，但暂未检测到扩展在线。请确认浏览器正在运行，并在扩展管理中刷新该扩展。') }
                : { color: 'text-zinc-500', text: tUi('尚未连接浏览器扩展。') };

    return <div className="canvas-tool-sheet" aria-label={tUi('OpenAI API 额度')}>
        <SettingsPreferenceRow title={tUi('显示顶栏 OpenAI 余额')}
            description={tUi('在画布右上角显示 OpenAI 余额，点击可打开额度设置。')}
            action={<SettingsToggle checked={!hideOpenAiNavBalance} onChange={show => setHideOpenAiNavBalance(!show)} label={tUi('显示顶栏 OpenAI 余额')} />} />
        <SettingsPreferenceRow title={tUi('官方账单余额')}
            description={snapshot ? tUi('同步于 {0}；显示官网 API credit balance。', new Date(snapshot.checkedAt).toLocaleString()) : tUi('连接浏览器扩展后，点击同步余额。')}
            action={<span className="settings-stat-value">{snapshot ? `$${snapshot.balance.toFixed(2)}` : '—'}</span>} />
        <SettingsPreferenceRow title={tUi('使用已登录的浏览器')}
            description={tUi('在现有默认浏览器中打开官网，沿用该浏览器的登录状态。密码和 Cookie 由浏览器保管，不写入画布、EXE 或安装包。无需 Admin API Key。')}
            action={<button type="button" className="settings-pill-btn" disabled={busy || !desktop}
                onClick={() => void run(() => openOpenAiBillingLogin(organizationId))}>{tUi('打开官方账单')}</button>} />
        <SettingsPreferenceRow title={tUi('连接余额同步扩展')}
            description={tUi('一次性在已登录 OpenAI 的 Chrome / Edge 中加载扩展。扩展只读取账单金额并回传本机画布，不读取密码、Cookie 或 API Key。')}
            action={<button type="button" className="settings-pill-btn" disabled={busy || !desktop}
                onClick={() => void run(async () => setExtensionDirectory(await prepareOpenAiBalanceExtension(organizationId)))}>{tUi('准备扩展并复制连接码')}</button>}>
            {connectionHint && <p className={`mt-2 text-xs ${connectionHint.color}`}>{connectionHint.text}</p>}
            {extensionDirectory && <div className="mt-3 text-sm text-zinc-500">
                <p>{tUi('连接码已复制。浏览器扩展管理 → 开发者模式 → 加载已解压的扩展程序，选择下方目录。若已加载过扩展，点击该扩展的“刷新”按钮即可生效。')}</p>
                <p className="mt-2 break-all select-text">{extensionDirectory}</p>
            </div>}
        </SettingsPreferenceRow>
        <SettingsPreferenceRow title={tUi('额度所属组织')}
            description={tUi('沿用当前组织 ID；留空时首次成功同步会绑定官网当前组织。更换组织后可直接点击“同步余额”生效。')}>
            <input className={`${input} mt-3`} aria-label={tUi('额度所属组织 ID')} type="text" autoComplete="off" placeholder="org-…" disabled={busy}
                value={organizationId} onChange={e => setOrganizationId(e.target.value)} />
            {snapshot && <p className="mt-2 text-sm text-zinc-500">{tUi('已核对组织')}：{snapshot.organizationId}</p>}
        </SettingsPreferenceRow>
        {snapshot?.nextExpiresOn && <SettingsPreferenceRow title={tUi('下一笔额度到期')}
            description={snapshot.nextExpiresOn}
            action={<span className="settings-stat-value">{snapshot.nextExpiringBalance == null ? '—' : `$${snapshot.nextExpiringBalance.toFixed(2)}`}</span>} />}
        <SettingsPreferenceRow title={tUi('任务结束后自动同步')}
            description={tUi('任务结束后延迟合并同步，自动刷新官网间隔至少 5 分钟，补查一次后停止。空闲时不刷新官网；浏览器需保持运行。官网入账可能延迟，失败时保留上次余额。')}
            action={<button type="button" className="settings-pill-btn" disabled={busy || !canSync}
                onClick={() => void run(() => syncOpenAiWebsiteBilling(true, organizationId))}>{busy ? tUi('同步中…') : tUi('同步余额')}</button>} />
        {state.enabled && <button type="button" className="settings-pill-btn" disabled={busy}
            onClick={() => void run(async () => { await disconnectOpenAiWebsiteBilling(); setOrganizationId(''); setExtensionDirectory(''); })}>{tUi('断开浏览器连接')}</button>}
        {!desktop && <p className="text-sm text-zinc-500">{tUi('请在 Windows 桌面版中登录并同步官网余额。')}</p>}
        {(error || state.error) && <p role="alert" className="text-sm text-red-500">{error || state.error}</p>}
    </div>;
}
