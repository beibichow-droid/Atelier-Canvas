import { memo, useEffect, useState } from 'react';
import { getChatModelLogoUrl } from '../../utils/chatModelLogo';
import { useHideGoogleNavBalance } from '../../utils/platformBalanceVisibility';
import {
    formatGoogleCreditAmount,
    GOOGLE_WEBSITE_BILLING_EVENT,
    loadGoogleWebsiteBilling,
    resumeGoogleWebsiteBilling,
} from '../../utils/googleWebsiteBilling';
import { openCanvasFeatureSettings } from '../canvasFeatures/canvasFeatureTools';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export const GoogleBalanceBadge = memo(function GoogleBalanceBadge({
    isDark,
    compact = false,
}: {
    isDark: boolean;
    compact?: boolean;
}) {
    useUiLanguage();
    const { hideGoogleNavBalance } = useHideGoogleNavBalance();
    const [state, setState] = useState(loadGoogleWebsiteBilling);

    useEffect(() => {
        const update = () => setState(loadGoogleWebsiteBilling());
        const resume = () => {
            resumeGoogleWebsiteBilling();
            update();
        };
        window.addEventListener(GOOGLE_WEBSITE_BILLING_EVENT, update);
        window.addEventListener('storage', resume);
        window.addEventListener('focus', resume);
        resume();
        return () => {
            window.removeEventListener(GOOGLE_WEBSITE_BILLING_EVENT, update);
            window.removeEventListener('storage', resume);
            window.removeEventListener('focus', resume);
        };
    }, []);

    if (hideGoogleNavBalance) return null;

    const snapshot = state.snapshot;
    const amount = snapshot ? formatGoogleCreditAmount(snapshot.balance, snapshot.currency) : '—';
    const breakdown = snapshot?.credits?.length
        ? snapshot.credits
              .slice(0, 5)
              .map((item) => `· ${item.name}: ${formatGoogleCreditAmount(item.remaining, snapshot.currency)}`)
              .join('\n')
        : '';
    const detail = snapshot
        ? `${tUi('Google 赠金余额')} · ${new Date(snapshot.checkedAt).toLocaleString()}`
        : tUi('点击配置 Google API Key 或同步 Google Cloud 赠金余额');
    const hint = state.error || (state.remaining ? tUi('等待 Google 赠金余额同步') : '');
    const title = [detail, breakdown, hint].filter(Boolean).join('\n');

    return (
        <button
            type="button"
            data-google-balance=""
            onClick={(e) => {
                e.stopPropagation();
                openCanvasFeatureSettings('google');
            }}
            aria-label={`Google ${amount}，${tUi('打开 Google 密钥与赠金设置')}`}
            title={title}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg ${compact ? 'px-1.5 py-0.5' : 'px-2 py-1'} text-xs transition-colors ${
                isDark
                    ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                    : 'text-zinc-600 hover:text-zinc-800 hover:bg-zinc-900/[0.04]'
            }`}
        >
            <span
                className="model-brand-logo shrink-0"
                aria-hidden
                style={{
                    width: 15,
                    height: 15,
                    backgroundColor: 'currentColor',
                    ['--model-brand-logo' as string]: `url("${getChatModelLogoUrl('gemini', false)}")`,
                }}
            />
            <span className="tabular-nums">{amount}</span>
        </button>
    );
});
