import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { apiConfigManager } from '../../config';
import {
    GOOGLE_OFFICIAL_BASE_URL,
    GOOGLE_OFFICIAL_CHAT_CONFIGS,
    GOOGLE_OFFICIAL_IMAGE_CONFIGS,
    GOOGLE_OFFICIAL_VIDEO_CONFIGS,
    isGoogleOfficialModel,
} from '../../config/googleOfficialModels';
import { resolveModelConfigApiKey } from '../../utils/savedApiKeys';
import { fetchWithTauriProxy, isTauriEnvironment } from '../../utils/tauriProxy';
import { useHideGoogleNavBalance } from '../../utils/platformBalanceVisibility';
import {
    disconnectGoogleWebsiteBilling,
    ensureGoogleBillingPushListener,
    extractGoogleBillingAccountId,
    formatGoogleCreditAmount,
    getGoogleBillingBridgeStatus,
    GOOGLE_AI_STUDIO_KEYS_URL,
    GOOGLE_WEBSITE_BILLING_EVENT,
    importGoogleCreditsFromCsv,
    isGoogleWebsiteBillingBusy,
    loadGoogleWebsiteBilling,
    openGoogleBillingLogin,
    prepareGoogleBalanceExtension,
    syncGoogleWebsiteBilling,
    type GoogleBillingBridgeStatus,
} from '../../utils/googleWebsiteBilling';
import { SettingsPreferenceRow } from '../settings/SettingsPreferenceRow';
import { SettingsToggle } from '../settings/SettingsToggle';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

const ALL_GOOGLE_OFFICIAL_IDS = [
    ...GOOGLE_OFFICIAL_CHAT_CONFIGS.map((c) => c.id),
    ...GOOGLE_OFFICIAL_IMAGE_CONFIGS.map((c) => c.id),
    ...GOOGLE_OFFICIAL_VIDEO_CONFIGS.map((c) => c.id),
];

function readGoogleOfficialKeySummary() {
    const configs = apiConfigManager.getConfigs().filter((c) => isGoogleOfficialModel(c.id) && !c.isCustom);
    let configured = 0;
    let firstKey = '';
    for (const cfg of configs) {
        const key = resolveModelConfigApiKey(cfg, '').trim();
        if (key) {
            configured += 1;
            if (!firstKey) firstKey = key;
        }
    }
    return {
        total: Math.max(configs.length, ALL_GOOGLE_OFFICIAL_IDS.length),
        configured,
        firstKey,
    };
}

export function GoogleBillingToolCard({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    const { hideGoogleNavBalance, setHideGoogleNavBalance } = useHideGoogleNavBalance();
    const [keySummary, setKeySummary] = useState(readGoogleOfficialKeySummary);
    const [apiKeyDraft, setApiKeyDraft] = useState(() => readGoogleOfficialKeySummary().firstKey);
    const [showKey, setShowKey] = useState(false);
    const [keyBusy, setKeyBusy] = useState(false);
    const [keyNotice, setKeyNotice] = useState('');
    const [keyError, setKeyError] = useState('');

    const [state, setState] = useState(loadGoogleWebsiteBilling);
    const [accountInput, setAccountInput] = useState(() => loadGoogleWebsiteBilling().billingAccountId || '');
    const [busy, setBusy] = useState(isGoogleWebsiteBillingBusy);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [extensionDirectory, setExtensionDirectory] = useState('');
    const [bridgeStatus, setBridgeStatus] = useState<GoogleBillingBridgeStatus | null>(null);
    const csvInputRef = useRef<HTMLInputElement>(null);

    const refreshBridgeStatus = useCallback(async () => {
        const status = await getGoogleBillingBridgeStatus();
        if (status) setBridgeStatus(status);
    }, []);

    useEffect(() => {
        const unsub = apiConfigManager.subscribe(() => {
            const next = readGoogleOfficialKeySummary();
            setKeySummary(next);
            setApiKeyDraft((prev) => (prev ? prev : next.firstKey));
        });
        return unsub;
    }, []);

    useEffect(() => {
        ensureGoogleBillingPushListener();
        const update = () => {
            const next = loadGoogleWebsiteBilling();
            setState(next);
            setBusy(isGoogleWebsiteBillingBusy());
            if (next.billingAccountId) {
                setAccountInput((current) => current || next.billingAccountId);
            }
        };
        const onFocus = () => {
            update();
            void refreshBridgeStatus();
        };
        window.addEventListener(GOOGLE_WEBSITE_BILLING_EVENT, update);
        window.addEventListener('storage', update);
        window.addEventListener('focus', onFocus);
        void refreshBridgeStatus();
        const interval = window.setInterval(() => {
            void refreshBridgeStatus();
        }, 10000);
        return () => {
            window.removeEventListener(GOOGLE_WEBSITE_BILLING_EVENT, update);
            window.removeEventListener('storage', update);
            window.removeEventListener('focus', onFocus);
            window.clearInterval(interval);
        };
    }, [refreshBridgeStatus]);

    const applyGoogleKeyToAll = () => {
        const trimmed = apiKeyDraft.trim();
        setKeyError('');
        setKeyNotice('');
        if (!trimmed) {
            setKeyError('请先填写 Google AI Studio API Key。');
            return;
        }
        const anchorId = GOOGLE_OFFICIAL_CHAT_CONFIGS[0]?.id || ALL_GOOGLE_OFFICIAL_IDS[0];
        apiConfigManager.updateConfig(anchorId, { key: trimmed, savedApiKeyId: undefined });
        const next = readGoogleOfficialKeySummary();
        setKeySummary(next);
        setKeyNotice(`已同步全部 ${next.configured}/${next.total} 款模型。`);
    };

    const clearGoogleKeyForAll = () => {
        setKeyError('');
        setKeyNotice('');
        const anchorId = GOOGLE_OFFICIAL_CHAT_CONFIGS[0]?.id || ALL_GOOGLE_OFFICIAL_IDS[0];
        apiConfigManager.updateConfig(anchorId, { key: '', savedApiKeyId: undefined });
        setApiKeyDraft('');
        setKeySummary(readGoogleOfficialKeySummary());
        setKeyNotice('已清空密钥。');
    };

    const testGoogleKey = async () => {
        const keyToTest = apiKeyDraft.trim() || keySummary.firstKey;
        setKeyError('');
        setKeyNotice('');
        if (!keyToTest) {
            setKeyError('请先填写 Google API Key。');
            return;
        }
        setKeyBusy(true);
        try {
            const resp = await fetchWithTauriProxy(`${GOOGLE_OFFICIAL_BASE_URL}/v1beta/models`, {
                method: 'GET',
                headers: { 'x-goog-api-key': keyToTest },
            });
            if (!resp.ok) {
                const bodyText = await resp.text().catch(() => '');
                throw new Error(bodyText?.slice(0, 160) || `鉴权失败（HTTP ${resp.status}）`);
            }
            if (keyToTest !== keySummary.firstKey || keySummary.configured < keySummary.total) {
                const anchorId = GOOGLE_OFFICIAL_CHAT_CONFIGS[0]?.id || ALL_GOOGLE_OFFICIAL_IDS[0];
                apiConfigManager.updateConfig(anchorId, { key: keyToTest, savedApiKeyId: undefined });
                setKeySummary(readGoogleOfficialKeySummary());
            }
            setKeyNotice(`连接成功，已同步全部 ${ALL_GOOGLE_OFFICIAL_IDS.length} 款模型。`);
        } catch (err) {
            setKeyError(err instanceof Error ? err.message : String(err));
        } finally {
            setKeyBusy(false);
        }
    };

    const runBilling = async (action: () => Promise<void>) => {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await action();
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            const latest = loadGoogleWebsiteBilling();
            setState(latest);
            if (latest.billingAccountId) setAccountInput(latest.billingAccountId);
            setBusy(isGoogleWebsiteBillingBusy());
            void refreshBridgeStatus();
        }
    };

    const handleCsvImport = async (file: File | undefined) => {
        if (!file) return;
        setError('');
        setNotice('');
        try {
            const text = await file.text();
            const snap = importGoogleCreditsFromCsv(text, accountInput);
            setState(loadGoogleWebsiteBilling());
            if (snap.billingAccountId) setAccountInput(snap.billingAccountId);
            setNotice(`已导入 ${snap.credits.length} 笔赠金，可用 ${formatGoogleCreditAmount(snap.balance, snap.currency)}。`);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
    };

    const snapshot = state.snapshot;
    const desktop = isTauriEnvironment();
    const canSync = desktop && (state.enabled || Boolean(bridgeStatus?.connected));
    const input = `w-full rounded-xl border px-3 py-2 text-sm outline-none ${isDark ? 'border-white/10 bg-white/5 text-zinc-100 focus:border-white/30' : 'border-zinc-200 bg-zinc-50 text-zinc-900 focus:border-zinc-400'}`;

    const connectionHint = !desktop
        ? null
        : bridgeStatus?.connected
          ? { color: 'text-emerald-500', text: tUi('扩展已在线，可直接同步。') }
          : bridgeStatus?.hasToken
            ? { color: 'text-zinc-400', text: tUi('已生成连接码，请确认浏览器运行并已刷新该扩展。') }
            : null;

    return (
        <div className="canvas-tool-sheet" aria-label={tUi('Google API 额度')}>
            <SettingsPreferenceRow
                title={tUi('API 密钥')}
                description={tUi('填写一次，自动同步至全部 {0} 款 Google 模型（对话 · 图像 · 视频）。', keySummary.total)}
                action={<span className="settings-stat-value">{keySummary.configured}/{keySummary.total}</span>}
            >
                <div className="mt-3 flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                        <input
                            className={`${input} pr-9`}
                            aria-label={tUi('Google 官方 API Key')}
                            type={showKey ? 'text' : 'password'}
                            autoComplete="off"
                            placeholder="AIzaSy…"
                            disabled={keyBusy}
                            value={apiKeyDraft}
                            onChange={(e) => {
                                setApiKeyDraft(e.target.value);
                                setKeyError('');
                                setKeyNotice('');
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') applyGoogleKeyToAll();
                            }}
                        />
                        <button
                            type="button"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100"
                            aria-label={showKey ? tUi('隐藏密钥') : tUi('显示密钥')}
                            onClick={() => setShowKey((v) => !v)}
                        >
                            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                    </div>
                    <button
                        type="button"
                        className="settings-pill-btn shrink-0"
                        disabled={keyBusy || !apiKeyDraft.trim()}
                        onClick={applyGoogleKeyToAll}
                    >
                        {tUi('一键同步')}
                    </button>
                    <button
                        type="button"
                        className="settings-pill-btn shrink-0"
                        disabled={keyBusy || !(apiKeyDraft.trim() || keySummary.firstKey)}
                        onClick={() => void testGoogleKey()}
                    >
                        {keyBusy ? tUi('测试中…') : tUi('测试')}
                    </button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-3 text-xs text-zinc-500">
                    <a
                        href={GOOGLE_AI_STUDIO_KEYS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                    >
                        {tUi('Google AI Studio 获取密钥')}
                    </a>
                    {keySummary.configured > 0 && (
                        <button
                            type="button"
                            className="hover:underline"
                            disabled={keyBusy}
                            onClick={clearGoogleKeyForAll}
                        >
                            {tUi('清空密钥')}
                        </button>
                    )}
                </div>
                {keyNotice && <p role="status" className="mt-2 text-xs text-zinc-400">{keyNotice}</p>}
                {keyError && <p role="alert" className="mt-2 text-xs text-red-500">{keyError}</p>}
            </SettingsPreferenceRow>

            <SettingsPreferenceRow
                title={tUi('显示顶栏 Google 余额')}
                description={tUi('在画布右上角显示赠金余额，点击可打开本设置。')}
                action={
                    <SettingsToggle
                        checked={!hideGoogleNavBalance}
                        onChange={(show) => setHideGoogleNavBalance(!show)}
                        label={tUi('显示顶栏 Google 余额')}
                    />
                }
            />

            <SettingsPreferenceRow
                title={tUi('赠金余额')}
                description={
                    snapshot
                        ? tUi('更新于 {0}。', new Date(snapshot.checkedAt).toLocaleString())
                        : tUi('通过浏览器扩展自动同步，或导入赠金页 CSV。')
                }
                action={
                    <span className="settings-stat-value">
                        {snapshot ? formatGoogleCreditAmount(snapshot.balance, snapshot.currency) : '—'}
                    </span>
                }
            >
                {snapshot && snapshot.credits.length > 0 && (
                    <div className={`mt-3 space-y-1.5 rounded-xl px-3 py-2 text-xs ${isDark ? 'bg-white/[0.03]' : 'bg-zinc-900/[0.03]'}`}>
                        {snapshot.credits.map((item, idx) => (
                            <div key={`${item.creditId || item.name}-${idx}`} className="flex items-center justify-between gap-3">
                                <span className="truncate opacity-75" title={item.name}>{item.name}</span>
                                <span className="shrink-0 tabular-nums opacity-90">
                                    {formatGoogleCreditAmount(item.remaining, snapshot.currency)}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </SettingsPreferenceRow>

            <SettingsPreferenceRow
                title={tUi('连接赠金同步扩展')}
                description={tUi('沿用当前浏览器登录读取赠金页，不读取密码、Cookie 或 API Key。')}
                action={
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            className="settings-pill-btn"
                            disabled={busy}
                            onClick={() => void runBilling(() => openGoogleBillingLogin(accountInput))}
                        >
                            {tUi('打开赠金页')}
                        </button>
                        <button
                            type="button"
                            className="settings-pill-btn"
                            disabled={busy || !desktop}
                            onClick={() =>
                                void runBilling(async () => {
                                    setExtensionDirectory(await prepareGoogleBalanceExtension(accountInput));
                                })
                            }
                        >
                            {tUi('准备扩展')}
                        </button>
                    </div>
                }
            >
                {connectionHint && <p className={`mt-2 text-xs ${connectionHint.color}`}>{connectionHint.text}</p>}
                {extensionDirectory && (
                    <div className="mt-2.5 text-xs text-zinc-500">
                        <p>{tUi('连接码已复制。浏览器扩展管理开启开发者模式后加载下方目录：')}</p>
                        <p className="mt-1 break-all select-text">{extensionDirectory}</p>
                    </div>
                )}
            </SettingsPreferenceRow>

            <SettingsPreferenceRow
                title={tUi('结算账号 ID')}
                description={tUi('留空自动识别，或直接粘贴赠金页链接 / 账号 ID。')}
            >
                <input
                    className={`${input} mt-3`}
                    aria-label={tUi('Google Cloud 结算账号 ID')}
                    type="text"
                    autoComplete="off"
                    placeholder="01128C-A8A803-E981CD"
                    disabled={busy}
                    value={accountInput}
                    onChange={(e) => {
                        const raw = e.target.value;
                        const extracted = extractGoogleBillingAccountId(raw);
                        setAccountInput(extracted || raw);
                    }}
                />
            </SettingsPreferenceRow>

            <SettingsPreferenceRow
                title={tUi('同步余额')}
                description={tUi('任务结束后自动延迟同步；也可随时导入赠金页 CSV。')}
                action={
                    <div className="flex items-center gap-2">
                        <input
                            ref={csvInputRef}
                            type="file"
                            accept=".csv,text/csv"
                            className="hidden"
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                void handleCsvImport(file);
                            }}
                        />
                        <button
                            type="button"
                            className="settings-pill-btn"
                            disabled={busy}
                            onClick={() => csvInputRef.current?.click()}
                        >
                            {tUi('导入 CSV')}
                        </button>
                        <button
                            type="button"
                            className="settings-pill-btn"
                            disabled={busy || !canSync}
                            onClick={() => void runBilling(() => syncGoogleWebsiteBilling(true, accountInput))}
                        >
                            {busy ? tUi('同步中…') : tUi('同步余额')}
                        </button>
                    </div>
                }
            />

            {state.enabled && (
                <button
                    type="button"
                    className="settings-pill-btn"
                    disabled={busy}
                    onClick={() =>
                        void runBilling(async () => {
                            await disconnectGoogleWebsiteBilling();
                            setAccountInput('');
                            setExtensionDirectory('');
                        })
                    }
                >
                    {tUi('断开浏览器连接')}
                </button>
            )}

            {notice && <p role="status" className="text-xs text-zinc-400">{notice}</p>}
            {(error || state.error) && <p role="alert" className="text-xs text-red-500">{error || state.error}</p>}
        </div>
    );
}
